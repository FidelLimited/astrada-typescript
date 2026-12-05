/*
 * Recipe 15: spend over a date range, by subaccount and by card.
 *
 * Totals per currency, never added across currencies, with settled spend and pending spend
 * kept apart. Amounts are the card's billing amounts (`cardholderBilling*`, in
 * `cardholderBillingCurrency`): what the cardholder's statement shows, whatever currency the
 * merchant charged in.
 *
 * Which transactions count, and why (from the transaction schema and the use-cases guide):
 * - Settled spend is each transaction's `cardholderBillingSettledAmount`. Astrada keeps that amount
 *   up to date as clearings, reversals and refunds arrive, so adding it up nets them: a refund
 *   counts against spend, and a reversed hold counts nothing. A `SETTLED` transaction is final.
 * - Pending spend is the `cardholderBillingHoldAmount` of `PENDING` transactions only: money on
 *   hold, not yet charged, kept apart because it can still change or go away. A pending refund
 *   holds a negative amount, so it lowers pending spend.
 * - `DECLINED` transactions count nothing. `VOIDED` ones count nothing now (their hold is released),
 *   but VOIDED is not final: a clearing can still arrive and move the transaction to SETTLED,
 *   so run the report again later rather than treating a past one as closed.
 * - A status newer than this code counts its settled amount, like any other non-declined one.
 *
 * Filters: the transaction list filters by `subaccountId` and `cardId` (used here), and sorts by
 * `createdAt` (`order`), but has no date filter. So the date range is applied here, to
 * `transactionOccurrenceDate` (the network's date of the transaction; Mastercard sends its
 * settlement date, which can be a day after the purchase), and the reading stops once
 * transactions were created more than `lookbackDays` before `from`, newest first. A transaction can
 * be created before its occurrence date (an authorization that settles later), so keep a margin;
 * pass `lookbackDays: null` to read every transaction.
 *
 * Money: TypeScript has no decimal type, so each amount is turned into whole minor units
 * (toMinorUnits: cents for USD, none for JPY) and added as integers; the totals are exact.
 *
 * Scopes: transactions:read.
 * Environment: sandbox or production.
 *
 * Run it:  npx tsx examples/15-spend-by-subaccount-and-card.ts
 * Needs:   ASTRADA_ACCOUNT_ID, ASTRADA_CLIENT_ID, ASTRADA_CLIENT_SECRET, ASTRADA_ENVIRONMENT
 *          (sandbox or production, default sandbox), ASTRADA_SUBACCOUNT_IDS (comma-separated),
 *          SPEND_FROM and SPEND_TO (YYYY-MM-DD, both days included).
 */
import { pathToFileURL } from 'node:url';
import { Astrada, fromMinorUnits, toMinorUnits } from '@astrada.co/ts-astrada-sdk';
import type { Transaction } from '@astrada.co/ts-astrada-sdk/types';

// cookbook:start report-types
/** The spend of one group in one currency. */
export interface SpendTotals {
  /** Settled spend in minor units (cents for USD): exact. */
  settledMinor: number;
  /** Pending spend (holds of PENDING transactions) in minor units. */
  pendingMinor: number;
  /** The transactions counted. */
  transactions: number;
}

/** Totals by group id, then by currency. */
export type SpendByGroup = Record<string, Record<string, SpendTotals>>;

export interface SpendReport {
  bySubaccount: SpendByGroup;
  /** By card id; bank-sourced transactions with no card are under NO_CARD. */
  byCard: SpendByGroup;
}

export interface SpendOptions {
  /** First day, YYYY-MM-DD, included. */
  from: string;
  /** Last day, YYYY-MM-DD, included. */
  to: string;
  /** Only this card's transactions (the list's `cardId` filter). */
  cardId?: string;
  /** Stop reading once transactions were created this many days before `from`; null reads all. Default 31. */
  lookbackDays?: number | null;
}

export const NO_CARD = 'no-card';

// cookbook:end report-types
// cookbook:start totals
/** A missing amount counts as zero, so one incomplete transaction cannot stop the report. */
function orZero(amount: number | null | undefined): number {
  return amount ?? 0;
}

function add(group: Record<string, SpendTotals>, transaction: Transaction): void {
  const currency = transaction.cardholderBillingCurrency;
  const totals = (group[currency] ??= { settledMinor: 0, pendingMinor: 0, transactions: 0 });
  totals.settledMinor += toMinorUnits(orZero(transaction.cardholderBillingSettledAmount), currency);
  if (transaction.status === 'PENDING') {
    totals.pendingMinor += toMinorUnits(orZero(transaction.cardholderBillingHoldAmount), currency);
  }
  totals.transactions += 1;
}

// cookbook:end totals
// cookbook:start spend-report
/** Spend of each subaccount, and of each card in them, over the date range. */
export async function spendReport(astrada: Astrada, subaccountIds: string[], options: SpendOptions): Promise<SpendReport> {
  const lookbackDays = options.lookbackDays === undefined ? 31 : options.lookbackDays;
  const stopBefore = lookbackDays === null ? undefined : Date.parse(`${options.from}T00:00:00Z`) - lookbackDays * 86_400_000;
  const report: SpendReport = { bySubaccount: {}, byCard: {} };
  for (const subaccountId of subaccountIds) {
    const bySubaccount = (report.bySubaccount[subaccountId] ??= {});
    for await (const transaction of astrada.transactions.listAll({
      subaccountId,
      cardId: options.cardId,
      order: 'desc',
      limit: 100,
    })) {
      if (stopBefore !== undefined && Date.parse(transaction.createdAt) < stopBefore) break; // stops reading pages
      const day = transaction.transactionOccurrenceDate ?? transaction.createdAt.slice(0, 10);
      if (day < options.from || day > options.to) continue;
      if (transaction.status === 'DECLINED') continue;
      add(bySubaccount, transaction);
      add((report.byCard[transaction.cardId ?? NO_CARD] ??= {}), transaction);
    }
  }
  return report;
}
// cookbook:end spend-report

/** One total as text in major units, such as "USD 12.34". */
export function formatTotal(currency: string, minor: number): string {
  return `${currency} ${fromMinorUnits(minor, currency)}`;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}`);
  return value;
}

function clientFromEnv(): Astrada {
  const environment = process.env.ASTRADA_ENVIRONMENT ?? 'sandbox';
  if (environment !== 'sandbox' && environment !== 'production') {
    throw new Error('ASTRADA_ENVIRONMENT must be sandbox or production');
  }
  return new Astrada({
    environment,
    accountId: requireEnv('ASTRADA_ACCOUNT_ID'),
    clientId: requireEnv('ASTRADA_CLIENT_ID'),
    clientSecret: requireEnv('ASTRADA_CLIENT_SECRET'),
  });
}

async function main(): Promise<void> {
  const report = await spendReport(clientFromEnv(), requireEnv('ASTRADA_SUBACCOUNT_IDS').split(','), {
    from: requireEnv('SPEND_FROM'),
    to: requireEnv('SPEND_TO'),
  });
  for (const [title, groups] of [['subaccount', report.bySubaccount], ['card', report.byCard]] as const) {
    for (const [id, currencies] of Object.entries(groups)) {
      for (const [currency, totals] of Object.entries(currencies)) {
        console.log(title, id, 'settled', formatTotal(currency, totals.settledMinor), 'pending',
          formatTotal(currency, totals.pendingMinor), `(${totals.transactions} transactions)`);
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

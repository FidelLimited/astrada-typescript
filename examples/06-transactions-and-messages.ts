/*
 * Recipe 6: page through a subaccount's transactions and read each one's messages.
 *
 * A transaction is the summary (status, amounts, merchant). Its messages are what the card
 * network sent: the authorization, then the clearing, a reversal or a refund. This reads every
 * transaction of a subaccount, page by page (newest first: `order: 'desc'`, by `createdAt`), and
 * for each one fetches the messages its `_links.messages` lists, in the order Astrada recorded
 * them (`createdDateTime`).
 *
 * A message's `dateTime` is the network's own value: Mastercard sends the merchant's local time
 * with no time zone, and clearings often carry 23:59:59 on their date. Read it with
 * TransactionDateTime.parse, and use the transaction's transactionOccurrenceDate for the day of
 * the purchase.
 *
 * Scopes: transactions:read, transaction-messages:read.
 * Environment: sandbox or production.
 *
 * Run it:  npx tsx examples/06-transactions-and-messages.ts
 * Needs:   ASTRADA_ACCOUNT_ID, ASTRADA_CLIENT_ID, ASTRADA_CLIENT_SECRET, ASTRADA_ENVIRONMENT
 *          (sandbox or production, default sandbox), ASTRADA_SUBACCOUNT_ID, and optionally
 *          MAX_TRANSACTIONS (default 20).
 */
import { pathToFileURL } from 'node:url';
import { Astrada, TransactionDateTime } from '@astrada.co/ts-astrada-sdk';
import type { Transaction, TransactionMessage } from '@astrada.co/ts-astrada-sdk/types';

// cookbook:start message-ids
/** One transaction and its messages. */
export interface TransactionWithMessages {
  transaction: Transaction;
  messages: TransactionMessage[];
}

/** The message id at the end of a link. A link is `{ href }`; a bare path string is read too. */
export function messageIdOf(link: { href: string } | string): string {
  const href = typeof link === 'string' ? link : link.href;
  const id = href.split('?')[0]!.split('/').filter(Boolean).pop();
  if (!id) throw new Error(`No message id in link ${href}`);
  return id;
}

// cookbook:end message-ids
// cookbook:start transactions-with-messages
/**
 * Yields each transaction of the subaccount with its messages. Pages are fetched as you read:
 * stop the loop and no more pages are read. `maxTransactions` caps the total.
 */
export async function* transactionsWithMessages(
  astrada: Astrada,
  subaccountId: string,
  maxTransactions?: number,
): AsyncGenerator<TransactionWithMessages> {
  for await (const transaction of astrada.transactions.listAll({ subaccountId, order: 'desc', limit: 50 }, { maxItems: maxTransactions })) {
    const messages: TransactionMessage[] = [];
    // One call per message, one at a time, which stays well clear of rate limits.
    for (const link of transaction._links?.messages ?? []) {
      messages.push(await astrada.transactionMessages.get(messageIdOf(link)));
    }
    // A message without a readable createdDateTime goes last rather than upsetting the sort.
    const time = (message: TransactionMessage) => {
      const parsed = Date.parse(message.createdDateTime);
      return Number.isNaN(parsed) ? Number.MAX_SAFE_INTEGER : parsed;
    };
    messages.sort((a, b) => time(a) - time(b));
    yield { transaction, messages };
  }
}
// cookbook:end transactions-with-messages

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
  const astrada = clientFromEnv();
  const max = Number(process.env.MAX_TRANSACTIONS ?? 20);
  // cookbook:start message-times
  for await (const { transaction, messages } of transactionsWithMessages(astrada, requireEnv('ASTRADA_SUBACCOUNT_ID'), max)) {
    console.log(transaction.transactionOccurrenceDate, transaction.status, transaction.transactionHoldAmount,
      transaction.transactionCurrency, transaction.descriptor);
    for (const message of messages) {
      const when = TransactionDateTime.parse(message.dateTime);
      console.log('  ', message.messageType, message.result, message.transactionAmount,
        when.hasOffset ? when.toDate()!.toISOString() : `${when.raw} (local time)`);
    }
  }
  // cookbook:end message-times
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

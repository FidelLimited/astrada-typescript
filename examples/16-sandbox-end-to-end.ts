/*
 * Recipe 16: a whole sandbox run, from a new subaccount to bank-settled card spend, with a
 * receiver that prints every webhook the run causes.
 *
 * It starts recipe 1's receiver (check the signature, skip repeats, keep a signed body the SDK
 * cannot read, answer at once and do the work after), then:
 *   1. creates a subaccount and registers one webhook on it for every event type;
 *   2. enrolls a sandbox test card: a Visa bulk feed and one simulated feed delivery;
 *   3. simulates card activity on that card: an authorization, then its clearing;
 *   4. creates a Plaid bank link, which you complete in a browser with Plaid's test bank;
 *   5. authorizes 200.00 on the card the bank link created, pulls the bank postings with the
 *      sandbox-only backfill, and asks for the match webhook;
 *   6. waits for each expected webhook, prints a table of everything that arrived, in arrival
 *      order, with what each one joins to, and deletes what it created.
 * The steps follow Testing Bank Linking (https://docs.astrada.co/docs/sandbox-bank-linking) and
 * Testing Bulk Enrollment (https://docs.astrada.co/docs/sandbox-bulk-enrollment).
 *
 * Why a bulk feed for the card: the API call that enrolls a card from its number is open only to
 * partners Astrada has approved for it, so this client has no such call. A bulk feed is a public
 * way to enroll, and its sandbox simulation enrolls a card from the sandbox test-card pool.
 *
 * The browser enrollment SDK can do steps 2 and 4 from a page instead of these API calls: Unified
 * Enrollment SDK v2 loaded from the sandbox host (https://docs.astrada.co/docs/unified-enrollment-sdk-v2),
 * with the token route of recipe 4 (04-browser-token-for-enrollment.ts). The receiver below gets
 * similar webhooks. A bank link completed in the SDK ends in the same webhooks as one completed at
 * the hosted link. A card enrolled in the SDK is a single card: it sends cardsubscription.created
 * (state reqSCA) and then cardsubscription.updated (state active), where the bulk-feed card here
 * sends cardsubscription.created and networkbulkfeed.statechanged.
 *
 * Scopes: the sandbox client holds them all. This run uses subaccounts:write, webhooks:write,
 * network bulk feeds, simulation:write with cards:read, transactions:read and
 * transaction-messages:read, banking:read and banking:write, and banking:admin for the backfill,
 * the match webhook and the bank link delete.
 * Environment: sandbox only. Every call under astrada.sandbox refuses any other host.
 *
 * Run it:  npx tsx examples/16-sandbox-end-to-end.ts
 * Needs:   ASTRADA_ACCOUNT_ID, ASTRADA_CLIENT_ID, ASTRADA_CLIENT_SECRET (a sandbox client),
 *          WEBHOOK_BASE_URL (an https address that Astrada can reach and that ends up at this
 *          process, such as https://hooks.northwind.example), PORT (default 3000).
 *          Optional: E2E_TIMEOUT_SECONDS (wait per webhook, default 180),
 *          BANK_LINK_TIMEOUT_SECONDS (time to finish the bank window, default 900),
 *          KEEP_SANDBOX_DATA=1 (skip the clean-up, to look at what the run made).
 * The webhook secret stays in this process's memory and is never printed or saved.
 */
import { createServer, type IncomingHttpHeaders, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomInt, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import {
  Astrada,
  WebhookEventTypeMismatchError,
  WebhookPayloadError,
  WebhookVerificationError,
  type AstradaWebhookEvent,
} from '@astrada.co/ts-astrada-sdk';
import type { WebhookEventTypes } from '@astrada.co/ts-astrada-sdk/types';

/** Every event type a webhook can subscribe to today. */
export const ALL_EVENT_TYPES: WebhookEventTypes = [
  'cardsubscription.created',
  'cardsubscription.updated',
  'cardholder.updated',
  'transaction.created',
  'transaction.updated',
  'transactionmessage.created',
  'networkbulkfeed.statechanged',
  'enrichment.merchant.created',
  'banklink.completed',
  'bankaccount.state_changed',
  'banktransaction.created',
  'banktransaction.deleted',
  'transaction.match.created',
];

// ---------------------------------------------------------------------------------------------
// The receiver: recipe 1's, with an in-memory log where recipe 1 has your queue.

/** One verified delivery, in the order it arrived. */
export interface Delivery {
  seq: number;
  receivedAt: Date;
  type: string;
  /** The delivery id (`webhook-id`): a retry keeps it. */
  id: string;
  subaccountId: string;
  data: Record<string, unknown>;
}

/** A wait that is still open: a test on deliveries, and what to do when one passes. */
interface Waiter {
  test: (delivery: Delivery) => boolean;
  resolve: (delivery: Delivery) => void;
}

/** Every verified delivery of the run, each once, and the waits on them. */
export class DeliveryLog {
  readonly deliveries: Delivery[] = [];
  /** Deliveries signed by Astrada that the SDK could not read, kept for a person to look at. */
  readonly kept: { body: string; reason: string }[] = [];
  private readonly seen = new Set<string>();
  private readonly waiters = new Set<Waiter>();

  /** Called for each delivery after it is recorded (the demo prints it). */
  onDelivery: (delivery: Delivery) => void = () => {};

  /** Records a delivery once; returns false for a repeat of one already recorded. */
  record(event: AstradaWebhookEvent, subaccountId: string): boolean {
    if (this.seen.has(event.id)) return false;
    this.seen.add(event.id);
    const delivery: Delivery = {
      seq: this.deliveries.length + 1,
      receivedAt: new Date(),
      type: event.type,
      id: event.id,
      subaccountId,
      data: event.data as Record<string, unknown>,
    };
    this.deliveries.push(delivery);
    // The work happens after the answer, like recipe 1's worker.
    setImmediate(() => {
      this.onDelivery(delivery);
      for (const waiter of this.waiters) {
        if (waiter.test(delivery)) {
          this.waiters.delete(waiter);
          waiter.resolve(delivery);
        }
      }
    });
    return true;
  }

  /**
   * The first delivery that passes `test`, already here or still to come. Delivery order is not
   * guaranteed, so this looks at everything that arrived, not only what arrives next. Resolves
   * undefined after `timeoutMs`, or at once when `signal` is aborted.
   */
  waitFor(test: (delivery: Delivery) => boolean, timeoutMs: number, signal?: AbortSignal): Promise<Delivery | undefined> {
    const found = this.deliveries.find(test);
    if (found !== undefined || signal?.aborted) return Promise.resolve(found);
    return new Promise((resolve) => {
      const finish = (delivery: Delivery | undefined) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        this.waiters.delete(waiter);
        resolve(delivery);
      };
      const waiter: Waiter = { test, resolve: finish };
      const onAbort = () => finish(undefined);
      const timer = setTimeout(() => finish(undefined), timeoutMs);
      signal?.addEventListener('abort', onAbort);
      this.waiters.add(waiter);
    });
  }
}

/** Checks one delivery against the webhook's secret and records it. Returns the status to answer. */
export function receiveDelivery(
  astrada: Astrada,
  secretFor: (subaccountId: string) => string | undefined,
  log: DeliveryLog,
  subaccountId: string,
  body: Buffer,
  headers: IncomingHttpHeaders,
): number {
  const secret = secretFor(subaccountId);
  if (secret === undefined) return 404; // not a webhook this run registered
  let event: AstradaWebhookEvent;
  try {
    // The signature is checked on the raw bytes, before anything parses them.
    event = astrada.webhooks.verify(body, headers, secret);
  } catch (error) {
    if (error instanceof WebhookEventTypeMismatchError || error instanceof WebhookPayloadError) {
      // Signed by Astrada but not readable by this SDK: keep it and answer 2xx (a retry would
      // send the same bytes).
      log.kept.push({ body: body.toString('utf8'), reason: error.message });
      return 204;
    }
    if (error instanceof WebhookVerificationError) return 400; // bad signature or stale timestamp
    throw error;
  }
  log.record(event, subaccountId); // a repeat is answered 204 and not recorded again
  return 204;
}

/**
 * The path the webhook is registered at: the subaccount id picks the secret (recipe 2).
 * Reads `/astrada/webhooks/{subaccountId}` and returns the subaccount id (letters, digits and
 * hyphens), or undefined for any other request target: a query string, or a path the URL parser
 * would rewrite (dot segments, backslashes, a full URL), is refused too.
 */
export function deliverySubaccountId(requestUrl: string): string | undefined {
  let pathname: string;
  try {
    pathname = new URL(requestUrl, 'http://receiver.invalid').pathname;
  } catch {
    return undefined;
  }
  if (pathname !== requestUrl) return undefined;
  const [empty, astrada, webhooks, id, ...rest] = pathname.split('/');
  if (empty !== '' || astrada !== 'astrada' || webhooks !== 'webhooks' || !id || rest.length > 0) return undefined;
  const allowed = (c: string) => (c >= '0' && c <= '9') || (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || c === '-';
  return Array.from(id).every(allowed) ? id : undefined;
}

/**
 * The largest body read. Anyone can call this URL, and the body is held in memory until its
 * signature is checked, so stop at a cap (answered 413) instead of holding whatever is sent.
 */
export const MAX_BODY_BYTES = 1024 * 1024;

/** Reads the request body, or returns undefined once it passes `limit` bytes (as recipe 1). */
function readBody(req: IncomingMessage, limit = MAX_BODY_BYTES): Promise<Buffer | undefined> {
  return new Promise((resolve, reject) => {
    if (Number(req.headers['content-length']) > limit) {
      req.resume(); // drop the body unread
      resolve(undefined);
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    const onData = (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        req.off('data', onData);
        req.resume(); // drop the rest unread
        resolve(undefined);
        return;
      }
      chunks.push(chunk);
    };
    req.on('data', onData);
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/** Waits `ms`, or less when `signal` is aborted (Ctrl-C). */
export function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });
}

/** The webhook's URL under your public base address. */
export function webhookUrlFor(receiverBaseUrl: string, subaccountId: string): string {
  let end = receiverBaseUrl.length;
  while (receiverBaseUrl[end - 1] === '/') end--; // drop trailing slashes
  return `${receiverBaseUrl.slice(0, end)}/astrada/webhooks/${encodeURIComponent(subaccountId)}`;
}

/** The HTTP handler: every delivery gets an answer straight away. */
export function webhookEndpoint(astrada: Astrada, secretFor: (subaccountId: string) => string | undefined, log: DeliveryLog) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const subaccountId = req.method === 'POST' ? deliverySubaccountId(req.url ?? '') : undefined;
    if (subaccountId === undefined) {
      res.writeHead(404).end();
      return;
    }
    try {
      const body = await readBody(req);
      if (body === undefined) {
        res.writeHead(413).end(); // the rest of the body is read and dropped, never held
        return;
      }
      res.writeHead(receiveDelivery(astrada, secretFor, log, subaccountId, body, req.headers)).end();
    } catch (error) {
      console.error('webhook delivery not taken', error);
      res.writeHead(500).end(); // Astrada sends it again
    }
  };
}

// ---------------------------------------------------------------------------------------------
// The run.

/** What the run made, so each webhook can be joined to it and the clean-up knows what to delete. */
export interface RunState {
  subaccountId?: string;
  webhookId?: string;
  feedId?: string;
  networkReference?: string;
  /** The card the bulk feed enrolled. */
  testCardId?: string;
  /** The transaction of the authorization and clearing on the test card. */
  cardTransactionId?: string;
  bankLinkId?: string;
  bankAccountId?: string;
  bankAccountMask?: string;
  /** The card the bank link created for the credit account (or linked, when one matched). */
  bankCardId?: string;
  /** The 200.00 authorization on the bank card, which the bank posting settles. */
  bankAuthTransactionId?: string;
  /** The bank posting that matched it. */
  matchedBankTransactionId?: string;
}

/** One webhook the run waits for, with the page line that says it fires. */
export interface Expectation {
  label: string;
  source: string;
  test: (delivery: Delivery) => boolean;
  seen?: Delivery;
}

export interface RunOptions {
  /** Your receiver's public base address; the webhook is registered under it. */
  receiverBaseUrl: string;
  log: DeliveryLog;
  /** Where the run puts the webhook's secret for the receiver. */
  secrets: Map<string, string>;
  /** Wait per expected webhook. */
  timeoutMs?: number;
  /** Time for the person to finish the bank window. */
  bankLinkTimeoutMs?: number;
  /** How often to read the bank link while the person is in the bank window. */
  pollMs?: number;
  /** How long to listen for the clean-up's own webhooks before the subaccount goes. */
  cleanupListenMs?: number;
  /** Leave everything in place (no clean-up). */
  keep?: boolean;
  /** Shown to the person: the bank window's address and the test login to use there. */
  showBankWindow?: (hostedLink: string, username: string, password: string) => void;
  /** Progress lines. */
  say?: (line: string) => void;
  /** Today, for the bank fixture's dates. */
  now?: () => Date;
  signal?: AbortSignal;
}

export interface RunResult {
  state: RunState;
  expectations: Expectation[];
  missing: string[];
  cleanup: string[];
}

/** The day before `now`, as YYYY-MM-DD in UTC. */
export function yesterday(now: Date): string {
  return new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * The password for Plaid's `user_custom` test login: one credit-card account (last 4 `4545`)
 * with two postings dated yesterday, a 200.00 hotel charge that will match the card authorization
 * and a 12.75 parking fee with no card behind it. Yesterday matters: the sync at completion skips
 * postings dated before the link, so the backfill brings these in after the card exists.
 */
export function plaidTestPassword(now: Date): string {
  const date = yesterday(now);
  return JSON.stringify({
    override_accounts: [
      {
        type: 'credit',
        subtype: 'credit card',
        meta: { mask: '4545' }, // Plaid ignores a top-level mask
        starting_balance: 500,
        transactions: [
          { date_transacted: date, date_posted: date, amount: 200.0, description: 'MARRIOTT', currency: 'USD' },
          { date_transacted: date, date_posted: date, amount: 12.75, description: 'CITY PARKING GARAGE', currency: 'USD' },
        ],
      },
    ],
  });
}

/** A Visa reference that no other feed on the account is likely to have. */
export function newVisaReference(): string {
  return `1_${randomInt(100, 1000)}_${randomInt(10, 100)}_${randomInt(1000, 10000)}`;
}

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/** The messages a transaction webhook embeds. */
function messagesOf(data: Record<string, unknown>): Record<string, unknown>[] {
  const embedded = data._embedded as { messages?: Record<string, unknown>[] } | undefined;
  return embedded?.messages ?? [];
}

/** Says, in a few words, which part of the run a delivery belongs to. */
export function joinOf(delivery: Delivery, state: RunState): string {
  const d = delivery.data;
  const card = (id: unknown): string =>
    id === undefined || id === null ? 'no card'
      : id === state.testCardId ? 'test card'
        : id === state.bankCardId ? `bank card ****${state.bankAccountMask ?? ''}`
          : `card ${String(id)}`;
  switch (delivery.type) {
    case 'cardsubscription.created':
    case 'cardsubscription.updated':
      return `${card(d.cardId)}, subscription ${text(d.state) ?? '?'}${d.enrollmentType ? `, ${String(d.enrollmentType)}` : ''}`;
    case 'networkbulkfeed.statechanged':
      return `${d.id === state.feedId ? 'the bulk feed' : `feed ${String(d.id)}`}: ${String(d.oldState)} to ${String(d.newState)}`;
    case 'transaction.created':
    case 'transaction.updated': {
      const which = d.id === state.cardTransactionId ? 'test card purchase'
        : d.id === state.bankAuthTransactionId ? '200.00 authorization'
          : d.network === 'OPEN_BANKING' ? 'bank-only movement' : 'transaction';
      const settledBy = messagesOf(d).find((m) => m.bankData);
      const bank = settledBy ? `, bank posting ${String((settledBy.bankData as Record<string, unknown>).bankTransactionId)}` : '';
      return `${which} on ${card(d.cardId)}, ${String(d.status)}${bank}`;
    }
    case 'transactionmessage.created': {
      const bankData = d.bankData as Record<string, unknown> | null | undefined;
      return `${String(d.messageType)} on ${card(d.cardId)}${bankData ? `, from bank posting ${String(bankData.bankTransactionId)}` : ''}`;
    }
    case 'banklink.completed': {
      const accounts = (d.bankAccounts as unknown[] | undefined) ?? [];
      return `${d.bankLinkId === state.bankLinkId ? 'the bank link' : `bank link ${String(d.bankLinkId)}`}, ${accounts.length} account(s)`;
    }
    case 'bankaccount.state_changed':
      return `bank account ${d.bankAccountId === state.bankAccountId ? `****${state.bankAccountMask ?? ''}` : String(d.bankAccountId)}: ${String(d.previousState)} to ${String(d.state)} (${String(d.reason)})`;
    case 'banktransaction.created':
      return `posting ${String(d.amount)} ${String(d.currency)} "${String(d.description)}" on ${d.bankAccountId === state.bankAccountId ? `account ****${state.bankAccountMask ?? ''}` : `account ${String(d.bankAccountId)}`}`;
    case 'transaction.match.created': {
      const cardTransaction = (d.cardTransaction ?? {}) as Record<string, unknown>;
      const matches = (d.matches as Record<string, unknown>[] | undefined) ?? [];
      return `${String(d.confidence)} match: card message ${String(cardTransaction.id)} to bank posting ${matches.map((m) => String(m.id)).join(', ')}`;
    }
    default:
      return delivery.subaccountId === state.subaccountId ? 'this subaccount' : `subaccount ${delivery.subaccountId}`;
  }
}

/** The arrival-order table: event type, delivery id, time, and what it joins to. */
export function summaryTable(log: DeliveryLog, state: RunState): string {
  const rows = log.deliveries.map((d) => [
    String(d.seq),
    d.receivedAt.toISOString().slice(11, 23),
    d.type,
    d.id,
    text(d.data.id) ?? text(d.data.bankLinkId) ?? text(d.data.bankAccountId) ?? text(d.data.matchId) ?? '',
    joinOf(d, state),
  ]);
  const head = ['#', 'time (UTC)', 'event type', 'delivery id', 'resource id', 'joins to'];
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i]!.length)));
  const line = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i]!)).join('  ').trimEnd();
  return [line(head), line(widths.map((w) => '-'.repeat(w))), ...rows.map(line)].join('\n');
}

/** Runs the whole walkthrough. Never throws for a missing webhook: it is listed in `missing`. */
export async function runSandboxEndToEnd(astrada: Astrada, options: RunOptions): Promise<RunResult> {
  const { log, secrets } = options;
  const timeoutMs = options.timeoutMs ?? 180_000;
  const say = options.say ?? (() => {});
  const now = options.now ?? (() => new Date());
  const state: RunState = {};
  const expectations: Expectation[] = [];
  const missing: string[] = [];
  const runId = randomUUID().slice(0, 8);

  /** Waits for one expected webhook and records it; a timeout is noted and the run goes on. */
  const expect = async (label: string, source: string, test: (d: Delivery) => boolean): Promise<Delivery | undefined> => {
    const expectation: Expectation = { label, source, test };
    expectations.push(expectation);
    expectation.seen = await log.waitFor(test, timeoutMs, options.signal);
    if (!expectation.seen) missing.push(label);
    return expectation.seen;
  };
  const ofType = (type: string, test: (data: Record<string, unknown>) => boolean = () => true) =>
    (d: Delivery) => d.type === type && d.subaccountId === state.subaccountId && test(d.data);
  const aborted = () => options.signal?.aborted === true;

  try {
    // 1. A fresh subaccount, and its webhook before anything happens on it: an event from before
    // the subaccount's first webhook is never delivered.
    const subaccount = await astrada.subaccounts.create({
      name: `northwind-sandbox-walkthrough-${runId}`,
      configurations: { VISA: { countries: '*' }, MASTERCARD: { countries: '*' } },
    });
    state.subaccountId = subaccount.id;
    say(`subaccount ${subaccount.id}`);
    const webhook = await astrada.webhooks.create({
      url: webhookUrlFor(options.receiverBaseUrl, subaccount.id),
      subaccountId: subaccount.id,
      eventTypes: ALL_EVENT_TYPES,
      enabled: true,
      description: 'Northwind sandbox walkthrough',
    });
    state.webhookId = webhook.id;
    secrets.set(subaccount.id, webhook.secret); // shown once, kept in memory only

    // 2. Enroll one test card: a Visa file feed, then one simulated delivery with one new card.
    state.networkReference = newVisaReference();
    const feed = await astrada.networkBulkFeeds.create({
      network: 'VISA',
      type: 'VCF',
      networkReference: state.networkReference,
      subaccountId: subaccount.id,
    });
    state.feedId = feed.id;
    await astrada.sandbox.simulateBulkFeedFile({
      type: 'VCF',
      networkReference: state.networkReference,
      cardCount: 0,
      newCardCount: 1,
      transactionsPerCard: 0,
    });
    say('bulk feed delivery sent; waiting for the card');
    const enrolled = await expect('cardsubscription.created (test card)', 'sandbox-bulk-enrollment.mdx:162',
      ofType('cardsubscription.created'));
    await expect('networkbulkfeed.statechanged (submitted to active)', 'sandbox-bulk-enrollment.mdx:162',
      ofType('networkbulkfeed.statechanged', (d) => d.id === state.feedId && d.newState === 'active'));
    state.testCardId = text(enrolled?.data.cardId);

    // 3. Card activity on the test card: an authorization, then its clearing. Each step waits for
    // the webhook of the one before (the clearing needs the transaction id).
    if (state.testCardId && !aborted()) {
      const auth = await astrada.sandbox.simulateTransaction({
        cardId: state.testCardId,
        type: 'authorization',
        amount: 4500, // minor units: 45.00 USD
        currency: 'USD',
        merchant: { name: 'NORTHWIND CAFE', mcc: '5814', city: 'SEATTLE', country: 'USA' },
      });
      const created = await expect('transaction.created (PENDING, test card)', 'sandbox-api.mdx:198',
        ofType('transaction.created', (d) =>
          messagesOf(d).some((m) => m.id === auth.messageId) || (d.cardId === state.testCardId && d.status === 'PENDING')));
      await expect('transactionmessage.created (authorization, test card)', 'sandbox-api.mdx:122',
        ofType('transactionmessage.created', (d) => d.id === auth.messageId));
      state.cardTransactionId = text(created?.data.id);
      if (state.cardTransactionId && !aborted()) {
        const clearing = await astrada.sandbox.simulateTransactionMessage(state.cardTransactionId, { type: 'settlement' });
        await expect('transaction.updated (SETTLED, test card)', 'sandbox-api.mdx:198',
          ofType('transaction.updated', (d) => d.id === state.cardTransactionId && d.status === 'SETTLED'));
        await expect('transactionmessage.created (clearing, test card)', 'sandbox-api.mdx:122',
          ofType('transactionmessage.created', (d) => d.id === clearing.messageId));
      }
    }

    // 4. A Plaid bank link. A person completes it in the bank window; the link then reads
    // `completed` with no call from us.
    if (aborted()) return { state, expectations, missing, cleanup: await cleanUp() };
    state.bankLinkId = `northwind-walkthrough-${runId}`;
    const link = await astrada.bankLinks.create({ id: state.bankLinkId, subaccountId: subaccount.id, provider: 'plaid', countryCode: 'USA' });
    options.showBankWindow?.(link.hostedLink ?? '(no hosted link returned)', 'user_custom', plaidTestPassword(now()));
    const deadline = Date.now() + (options.bankLinkTimeoutMs ?? 900_000);
    let linkState = link.state;
    while (linkState === 'pending' && Date.now() < deadline && !aborted()) {
      await pause(options.pollMs ?? 5_000, options.signal);
      linkState = (await astrada.bankLinks.get(state.bankLinkId)).state;
    }
    say(`bank link ${linkState}`);
    if (linkState === 'completed') {
      for await (const account of astrada.bankAccounts.listAll({ subaccountId: subaccount.id })) {
        if (account.type === 'credit' && account.cardIds.length > 0) {
          state.bankAccountId = account.id;
          state.bankAccountMask = account.mask ?? undefined;
          state.bankCardId = account.cards[0]?.id ?? account.cardIds[0];
          break;
        }
      }
      await expect('banklink.completed', 'sandbox-bank-linking.mdx:556',
        ofType('banklink.completed', (d) => d.bankLinkId === state.bankLinkId));
      if (state.bankCardId !== undefined && state.bankCardId !== state.testCardId) {
        await expect('cardsubscription.created (bank-feed card)', 'sandbox-bank-linking.mdx:555',
          ofType('cardsubscription.created', (d) => d.cardId === state.bankCardId));
      }
    } else {
      missing.push(`bank link completed (it is ${linkState})`);
    }

    // 5. Authorize 200.00 on the bank card, then pull the bank postings.
    if (state.bankCardId && state.bankAccountId && !aborted()) {
      const scenario = await astrada.sandbox.simulateTransactionScenario({
        scenario: 'expired_auth', // one Visa authorization at MARRIOTT that never clears
        subaccountId: subaccount.id,
        cardId: state.bankCardId,
        amount: 20000, // minor units: 200.00, the hotel posting's amount
      });
      const authMessageIds = scenario.transactions.flatMap((t) => t.messageIds);
      const pending = await expect('transaction.created (PENDING, 200.00 on bank card)', 'sandbox-bank-linking.mdx:557',
        ofType('transaction.created', (d) => d.cardId === state.bankCardId && d.status === 'PENDING'));
      await expect('transactionmessage.created (AUTH_REQU, bank card)', 'sandbox-bank-linking.mdx:557',
        ofType('transactionmessage.created', (d) => authMessageIds.includes(String(d.id))));
      state.bankAuthTransactionId = text(pending?.data.id);

      // SANDBOX ONLY: sandbox clients hold banking:admin, which this backfill needs. In production
      // your client cannot call it; a history backfill like this one is on request from Astrada.
      // The `backfill` on PATCH /bank-accounts/{id} would not help here: it covers only cards that
      // the same request adds, and the bank card was linked when the link completed.
      await astrada.bankAccounts.backfill(state.bankAccountId, {});
      say('backfill sent; waiting for the bank side');
      await expect('banktransaction.created (MARRIOTT 200.00)', 'sandbox-bank-linking.mdx:558',
        ofType('banktransaction.created', (d) => d.amount === 200));
      await expect('banktransaction.created (parking 12.75)', 'sandbox-bank-linking.mdx:558',
        ofType('banktransaction.created', (d) => d.amount === 12.75));
      const settled = await expect('transaction.updated (SETTLED early by the bank posting)', 'sandbox-bank-linking.mdx:560',
        ofType('transaction.updated', (d) => d.id === state.bankAuthTransactionId && d.status === 'SETTLED'));
      await expect('transaction.created (SETTLED, OPEN_BANKING, bank-only)', 'sandbox-bank-linking.mdx:561',
        ofType('transaction.created', (d) => d.network === 'OPEN_BANKING' && d.status === 'SETTLED'));
      await expect('transactionmessage.created (FINL_ADVC with bankData, early settlement)', 'sandbox-bank-linking.mdx:559',
        ofType('transactionmessage.created', (d) => d.messageType === 'FINL_ADVC' && Boolean(d.bankData) && d.approvalCode != null));
      await expect('transactionmessage.created (FINL_ADVC with bankData, bank-only)', 'sandbox-bank-linking.mdx:559',
        ofType('transactionmessage.created', (d) => d.messageType === 'FINL_ADVC' && Boolean(d.bankData) && d.approvalCode == null));

      // The match as a webhook: ask for it for the posting that settled the authorization.
      const fromWebhook = messagesOf(settled?.data ?? {}).find((m) => m.bankData);
      state.matchedBankTransactionId = text((fromWebhook?.bankData as Record<string, unknown> | undefined)?.bankTransactionId);
      if (state.matchedBankTransactionId === undefined) {
        for await (const posting of astrada.bankTransactions.listAll(subaccount.id)) {
          if (posting.matchId) {
            state.matchedBankTransactionId = posting.id;
            break;
          }
        }
      }
      if (state.matchedBankTransactionId && !aborted()) {
        await astrada.bankTransactions.triggerWebhooks(subaccount.id, {
          ids: [state.matchedBankTransactionId],
          webhooks: ['transaction.match.created'],
        });
        await expect('transaction.match.created (on request)', 'sandbox-bank-linking.mdx:562',
          ofType('transaction.match.created', (d) =>
            ((d.matches as Record<string, unknown>[] | undefined) ?? []).some((m) => m.id === state.matchedBankTransactionId)));
      }
    }
    return { state, expectations, missing, cleanup: await cleanUp() };
  } catch (error) {
    // A failed call: still delete what was made, then report the failure.
    const cleanup = await cleanUp();
    throw Object.assign(error instanceof Error ? error : new Error(String(error)), { cleanup, state });
  }

  /** Deletes what the run made, and says what it did. Never throws. */
  async function cleanUp(): Promise<string[]> {
    const done: string[] = [];
    if (options.keep) {
      done.push(`kept everything (subaccount ${state.subaccountId ?? 'none'}, bank link ${state.bankLinkId ?? 'none'})`);
      return done;
    }
    const attempt = async (what: string, call: () => Promise<unknown>) => {
      try {
        await call();
        done.push(`deleted ${what}`);
      } catch (error) {
        done.push(`could not delete ${what}: ${error instanceof Error ? error.message : String(error)}`);
      }
    };
    if (state.bankLinkId) {
      // Ends the connection at the provider and deletes its accounts and postings. Its own
      // webhooks (each account disconnected, the bank card's subscription deactivated) still reach
      // the receiver while the subaccount's webhook exists, so listen for a moment.
      const linkId = state.bankLinkId;
      await attempt(`bank link ${linkId}`, () => astrada.bankLinks.delete(linkId));
      await pause(options.cleanupListenMs ?? 15_000, options.signal);
    }
    if (state.subaccountId) {
      // Sandbox only: removes the subaccount and everything under it, the webhook, the feed and
      // the cards included.
      const subaccountId = state.subaccountId;
      await attempt(`subaccount ${subaccountId} and everything under it`, () => astrada.sandbox.deleteSubaccount(subaccountId));
    }
    return done;
  }
}

// ---------------------------------------------------------------------------------------------
// The demo.

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}`);
  return value;
}

async function main(): Promise<void> {
  const astrada = new Astrada({
    environment: 'sandbox',
    accountId: requireEnv('ASTRADA_ACCOUNT_ID'),
    clientId: requireEnv('ASTRADA_CLIENT_ID'),
    clientSecret: requireEnv('ASTRADA_CLIENT_SECRET'),
  });
  const receiverBaseUrl = requireEnv('WEBHOOK_BASE_URL');
  const secrets = new Map<string, string>();
  const log = new DeliveryLog();
  const state: RunState = {};
  log.onDelivery = (d) => console.log(`webhook #${d.seq} ${d.receivedAt.toISOString().slice(11, 23)} ${d.type} ${d.id}`);

  const port = Number(process.env.PORT ?? 3000);
  const server: Server = createServer(webhookEndpoint(astrada, (id) => secrets.get(id), log));
  await new Promise<void>((resolve) => server.listen(port, resolve));
  console.log(`Receiver on http://localhost:${port}/astrada/webhooks/<subaccountId>, public at ${receiverBaseUrl}`);

  // Ctrl-C stops the waits and still runs the clean-up.
  const stop = new AbortController();
  process.once('SIGINT', () => stop.abort());

  const seconds = (name: string, fallback: number) => Number(process.env[name] ?? fallback) * 1000;
  try {
    const result = await runSandboxEndToEnd(astrada, {
      receiverBaseUrl,
      log,
      secrets,
      timeoutMs: seconds('E2E_TIMEOUT_SECONDS', 180),
      bankLinkTimeoutMs: seconds('BANK_LINK_TIMEOUT_SECONDS', 900),
      keep: process.env.KEEP_SANDBOX_DATA === '1',
      signal: stop.signal,
      say: (line) => console.log(line),
      showBankWindow: (hostedLink, username, password) => {
        console.log('\nOpen the bank window and link the test bank:');
        console.log(`  ${hostedLink}`);
        console.log('  Search for First Platypus Bank. Username:', username);
        console.log('  Password (one line):', password, '\n');
      },
    });
    Object.assign(state, result.state);
    console.log(`\n${summaryTable(log, state)}\n`);
    for (const e of result.expectations) console.log(`${e.seen ? 'seen   ' : 'MISSING'}  ${e.label}  (${e.source})`);
    for (const line of result.cleanup) console.log(line);
    if (log.kept.length > 0) console.log(`${log.kept.length} signed deliveries the SDK could not read were kept`);
    if (result.missing.length > 0) {
      console.log(`Missing: ${result.missing.join('; ')}`);
      process.exitCode = 1;
    }
  } finally {
    server.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

/*
 * Recipe 14: submit a network bulk feed, hear when its state changes, and read its results.
 *
 * With bulk enrollment the card network sends Astrada a company's cards on a schedule. You
 * register the company's program as a network bulk feed on a subaccount; the feed starts
 * `submitted`, and Astrada sends `networkbulkfeed.statechanged` when it moves on: `active` once
 * cards arrive, `failed` (Visa only) with an `errorReason`, or later `deactivated`. This:
 * - submits the feed, and on a 409 (the feed exists already) finds the existing one and uses it,
 *   so submitting again is safe. The SDK sends an Idempotency-Key with the create and retries it
 *   under that key, so do not wrap it in a retry loop of your own. A 409 with code
 *   IDEMPOTENCY_KEY_IN_FLIGHT is not a duplicate feed: the first attempt may still be running, so
 *   it is thrown for you to try again later;
 * - handles `networkbulkfeed.statechanged` as a step of recipe 1's worker: recipe 1 receives,
 *   checks and queues the delivery, then this reads the feed again and its cards. Add
 *   `networkbulkfeed.statechanged` to the event types of recipe 2's webhook;
 * - reads the results: the feed's state now (the event says what changed; a later event may
 *   have moved it on) and its card subscriptions counted by state.
 *
 * In the sandbox, play the network with the bulk feed simulation: see "Test bulk enrollment in
 * sandbox" and the sandbox test recipes page. This recipe uses only calls that also work in
 * production.
 *
 * Scopes: network-bulk-feeds:write (submit), network-bulk-feeds:read, card-subscriptions:read.
 * Environment: sandbox or production.
 *
 * Run it:  npx tsx examples/14-bulk-feed-submit-and-webhook.ts
 * Needs:   ASTRADA_ACCOUNT_ID, ASTRADA_CLIENT_ID, ASTRADA_CLIENT_SECRET, ASTRADA_ENVIRONMENT
 *          (sandbox or production, default sandbox), ASTRADA_SUBACCOUNT_ID, FEED_NETWORK (VISA,
 *          MASTERCARD or AMEX) and FEED_NETWORK_REFERENCE (the company's reference at that
 *          network: a Visa RPIC such as 1_123_45_6789, a Mastercard Delivery ID such as
 *          G1234567, an Amex Recipient ID such as R123456).
 */
import { pathToFileURL } from 'node:url';
import {
  Astrada, ConflictError, IDEMPOTENCY_KEY_IN_FLIGHT, type AstradaWebhookEvent,
} from '@astrada.co/ts-astrada-sdk';
import type { NetworkBulkFeedCreateParams, NetworkBulkFeeds } from '@astrada.co/ts-astrada-sdk/types';

// cookbook:start submit
/** Creates the feed, or finds the one that exists already (409). */
export async function submitBulkFeed(
  astrada: Astrada,
  params: NetworkBulkFeedCreateParams,
): Promise<{ feed: NetworkBulkFeeds; created: boolean }> {
  try {
    return { feed: await astrada.networkBulkFeeds.create(params), created: true };
  } catch (error) {
    if (!(error instanceof ConflictError)) throw error;
    // Still running after the SDK's retries: not a duplicate feed. Try again later.
    if (error.code === IDEMPOTENCY_KEY_IN_FLIGHT) throw error;
    // 409: a feed for this network reference exists. Use it when it is on this subaccount.
    for await (const feed of astrada.networkBulkFeeds.listAll({
      networkReference: params.networkReference,
      subaccountId: params.subaccountId,
    })) {
      if (feed.network === params.network) return { feed, created: false };
    }
    throw error; // it exists, but not on this subaccount: a person needs to look
  }
}
// cookbook:end submit

// cookbook:start feed-results
/** What a feed has done so far. */
export interface FeedResults {
  feedId: string;
  state: string;
  type: string | null;
  /** Why it failed, when `state` is `failed` (Visa only). */
  errorReason: string | null;
  /** The card subscriptions the feed made, counted by their state. */
  subscriptionsByState: Record<string, number>;
}

// cookbook:end feed-results
// cookbook:start results
/** Reads the feed as it is now, and counts its card subscriptions by state. */
export async function readFeedResults(astrada: Astrada, feedId: string): Promise<FeedResults> {
  const feed = await astrada.networkBulkFeeds.get(feedId);
  const subscriptionsByState: Record<string, number> = {};
  for await (const subscription of astrada.cardSubscriptions.listAll({ networkBulkFeedId: feedId, limit: 100 })) {
    subscriptionsByState[subscription.state] = (subscriptionsByState[subscription.state] ?? 0) + 1;
  }
  return {
    feedId: feed.id,
    state: feed.state,
    type: feed.type ?? null,
    errorReason: feed.errorReason ?? null,
    subscriptionsByState,
  };
}
// cookbook:end results

/** One event from recipe 1's queue. */
export interface WebhookJob {
  subaccountId: string;
  event: AstradaWebhookEvent;
}

// cookbook:start on-event
/**
 * The worker step for `networkbulkfeed.statechanged`: call it from recipe 1's `work`. Returns the
 * feed's results, or undefined for another event type. Safe to repeat.
 */
export async function onBulkFeedEvent(
  astrada: Astrada,
  job: WebhookJob,
  report: (results: FeedResults, change: { oldState: string; newState: string }) => Promise<void>,
): Promise<FeedResults | undefined> {
  if (job.event.type !== 'networkbulkfeed.statechanged') return undefined;
  const data = job.event.data as { id?: unknown; oldState?: unknown; newState?: unknown };
  if (typeof data.id !== 'string') return undefined;
  const results = await readFeedResults(astrada, data.id);
  await report(results, { oldState: String(data.oldState), newState: String(data.newState) });
  return results;
}
// cookbook:end on-event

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
  const network = requireEnv('FEED_NETWORK');
  if (network !== 'VISA' && network !== 'MASTERCARD' && network !== 'AMEX') {
    throw new Error('FEED_NETWORK must be VISA, MASTERCARD or AMEX');
  }
  const { feed, created } = await submitBulkFeed(astrada, {
    network,
    networkReference: requireEnv('FEED_NETWORK_REFERENCE'),
    subaccountId: requireEnv('ASTRADA_SUBACCOUNT_ID'),
  });
  console.log(created ? 'submitted' : 'already there', feed.id, feed.state);
  // The state changes later; recipe 1 receives the event and onBulkFeedEvent reads the results.
  console.log(await readFeedResults(astrada, feed.id));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

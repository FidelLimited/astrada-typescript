/*
 * Recipe 1: receive Astrada webhooks, check they come from Astrada, and skip repeats.
 *
 * An HTTP endpoint for webhook deliveries. Each delivery is checked against the secret of the
 * webhook it was sent for, put on your queue unless its delivery id was seen before, recorded by
 * that id, and answered with 204 straight away. A worker takes the events off the queue and does
 * the work after the answer.
 *
 * Scopes: none. Receiving a delivery makes no API call. (Registering the webhook needs
 * webhooks:write: see 02-register-webhook-per-subaccount.ts.)
 * Environment: sandbox or production. A delivery does not say which; the secret it was signed with
 * does, so use the secrets of the environment you registered in.
 *
 * Run it:  npx tsx examples/01-receive-webhooks.ts
 * Needs:   ASTRADA_ACCOUNT_ID, ASTRADA_CLIENT_ID, ASTRADA_CLIENT_SECRET (the client your app
 *          shares), ASTRADA_ENVIRONMENT (sandbox or production, default sandbox), PORT (default
 *          3000). The demo reads the webhook secrets from .astrada-webhooks.json, the file recipe
 *          2's demo writes; your app reads them from where it saved them.
 */
import { createServer, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import {
  Astrada,
  WebhookEventTypeMismatchError,
  WebhookPayloadError,
  WebhookVerificationError,
  type AstradaWebhookEvent,
} from '@astrada.co/ts-astrada-sdk';
import type { TransactionWebhookData } from '@astrada.co/ts-astrada-sdk/types';

// cookbook:start job-types
/** One verified event, as it waits on your queue. */
export interface WebhookJob {
  subaccountId: string;
  event: AstradaWebhookEvent;
}

/** A delivery signed by Astrada that the SDK could not read. Kept for a person to look at. */
export interface KeptDelivery {
  subaccountId: string;
  body: string;
  headers: IncomingHttpHeaders;
  reason: string;
}

// cookbook:end job-types
// cookbook:start stores
/** What the receiver needs from your app. Replace each with your database, cache or queue. */
export interface ReceiverStores {
  /** The secret of the webhook you registered for this subaccount (recipe 2 saves it). */
  secretFor(subaccountId: string): Promise<string | undefined>;
  /** Whether this delivery id was recorded before (by `remember`). */
  seen(deliveryId: string): Promise<boolean>;
  /**
   * Records a delivery id, after its event is on your queue. Keep ids for 2 days: Astrada stops
   * retrying a delivery a little over a day after the first attempt.
   */
  remember(deliveryId: string): Promise<void>;
  /** Puts a verified event on your queue. */
  enqueue(job: WebhookJob): Promise<void>;
  /** Keeps a signed delivery the SDK could not read. */
  keep(kept: KeptDelivery): Promise<void>;
}
// cookbook:end stores

/**
 * The path each webhook is registered at: one per subaccount, so the path picks the secret.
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

/** Reads the request body, or returns undefined once it passes `limit` bytes. */
export function readBody(req: IncomingMessage, limit = MAX_BODY_BYTES): Promise<Buffer | undefined> {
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

// cookbook:start receive
/**
 * Checks one delivery and returns the status to answer with. Rejects when the delivery should be
 * sent again (your store or queue failed): answer 500 then.
 */
export async function receiveDelivery(
  astrada: Astrada,
  stores: ReceiverStores,
  subaccountId: string,
  body: Buffer,
  headers: IncomingHttpHeaders,
): Promise<number> {
  const secret = await stores.secretFor(subaccountId);
  if (secret === undefined) {
    // Not a webhook you registered (or its secret is missing from your store). Any answer outside
    // 2xx makes Astrada send a real delivery again later, after you fix the store.
    return 404;
  }

  let event: AstradaWebhookEvent;
  try {
    // The signature is checked on the raw bytes, before anything parses them.
    event = astrada.webhooks.verify(body, headers, secret);
  } catch (error) {
    if (error instanceof WebhookEventTypeMismatchError || error instanceof WebhookPayloadError) {
      // Signed by Astrada, but its body does not fit its type, or is not JSON. A retry would send
      // the same bytes, so keep it and answer 2xx. After the 2xx Astrada will not send it again:
      // if keeping it fails, this rejects and the delivery gets a 500 instead.
      await stores.keep({ subaccountId, body: body.toString('utf8'), headers, reason: error.message });
      return 204;
    }
    if (error instanceof WebhookVerificationError) {
      // Cannot be trusted: a bad or missing signature, or a timestamp outside five minutes.
      return 400;
    }
    throw error;
  }

  // A delivery that is retried keeps its id. Skip one you have already queued.
  if (await stores.seen(event.id)) {
    return 204;
  }
  // Queue first, then record the id. A crash between the two queues the retry again: an
  // occasional duplicate job, which the worker handles (each write is safe to repeat). The other
  // order would lose the event: the retry would find the id recorded and be skipped. To have no
  // duplicates at all, record the id and the job in one database transaction (an outbox).
  // If either step throws, the delivery gets a 500 and Astrada sends it again.
  await stores.enqueue({ subaccountId, event });
  await stores.remember(event.id);
  // Answer now. The work happens in the worker, after this answer.
  return 204;
}
// cookbook:end receive

/** The request handler for your HTTP server. Every delivery gets an answer. */
export function webhookEndpoint(astrada: Astrada, stores: ReceiverStores) {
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
      res.writeHead(await receiveDelivery(astrada, stores, subaccountId, body, req.headers)).end();
    } catch (error) {
      // Your store or queue failed, or the client went away mid-body: 500, so Astrada sends it again.
      console.error('webhook delivery not taken', error);
      res.writeHead(500).end();
    }
  };
}

// cookbook:start transaction-table
/** The newest copy of each transaction your app has seen, by transaction id. */
export type TransactionTable = Map<string, { status: string; amount: number; currency: string; updatedAt: string }>;

// cookbook:end transaction-table
// cookbook:start worker
/**
 * The worker: does the work for one event, after the delivery was answered. Events can arrive in
 * any order, and an event can be queued again after a crash, so each write here is safe to repeat.
 */
export async function work(job: WebhookJob, transactions: TransactionTable): Promise<void> {
  const { event } = job;
  if (event.type === 'transaction.created' || event.type === 'transaction.updated') {
    // `type` does not narrow `data` here (the list of types stays open for newer ones), so name it.
    const transaction = event.data as TransactionWebhookData;
    const known = transactions.get(transaction.id);
    // Keep the newest copy: an older update that arrives late must not overwrite a newer one.
    if (known && Date.parse(known.updatedAt) >= Date.parse(transaction.updatedAt)) return;
    transactions.set(transaction.id, {
      status: transaction.status,
      amount: transaction.transactionHoldAmount,
      currency: transaction.transactionCurrency,
      updatedAt: transaction.updatedAt,
    });
    return;
  }
  if (event.type === 'cardsubscription.created') {
    console.log('card enrolled on subaccount', job.subaccountId, event.data);
    return;
  }
  // Every other type, including types newer than this SDK: log it, or route it to its own worker.
  console.log('event', event.type, event.id);
}
// cookbook:end worker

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

/** Runs the receiver with in-memory stores. In production, each store is your database or queue. */
function main(): void {
  const astrada = clientFromEnv();
  const seen = new Set<string>();
  const transactions: TransactionTable = new Map();
  const stores: ReceiverStores = {
    // Reads the file on every delivery to keep the demo short. Your app keeps the secrets in its
    // database or a cache, not a file read per request.
    secretFor: async (id) => {
      const saved = JSON.parse(await readFile('.astrada-webhooks.json', 'utf8').catch(() => '{}'));
      return saved[id]?.secret;
    },
    seen: async (id) => seen.has(id),
    remember: async (id) => {
      seen.add(id);
    },
    enqueue: async (job) => {
      // A real queue runs the worker in another process. Here it runs after the answer is sent.
      setImmediate(() => work(job, transactions).catch((error) => console.error('worker failed', error)));
    },
    keep: async (kept) => console.error('kept a delivery the SDK could not read', kept.reason),
  };
  const port = Number(process.env.PORT ?? 3000);
  createServer(webhookEndpoint(astrada, stores)).listen(port, () => {
    console.log(`Listening on http://localhost:${port}/astrada/webhooks/<subaccountId>`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}

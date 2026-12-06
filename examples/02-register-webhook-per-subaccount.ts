/*
 * Recipe 2: register one webhook per subaccount, before anything happens on it.
 *
 * Each subaccount gets its own webhook, at a URL with the subaccount id in its path, so your
 * receiver (recipe 1) knows which secret to check a delivery with. Astrada returns a webhook's
 * secret only once, when the webhook is created, so this saves it at once. Run it right after you
 * create a subaccount (recipe 3), before any card is enrolled on it: an event that happens while
 * a subaccount has no webhook is not delivered later.
 *
 * Running it again is safe. It keeps the webhook whose secret you hold, updates its event types
 * if they changed, makes a new one if you hold no secret (say a crash came between the create
 * and the save), and deletes any other webhook at the same URL, since your receiver would refuse
 * that webhook's deliveries. Webhooks of the subaccount at other URLs are left alone.
 *
 * Scopes: webhooks:read, webhooks:write.
 * Environment: sandbox or production.
 *
 * Run it:  npx tsx examples/02-register-webhook-per-subaccount.ts
 * Needs:   ASTRADA_ACCOUNT_ID, ASTRADA_CLIENT_ID, ASTRADA_CLIENT_SECRET, ASTRADA_ENVIRONMENT
 *          (sandbox or production, default sandbox), ASTRADA_SUBACCOUNT_ID, and
 *          WEBHOOK_BASE_URL (your receiver's public https address, such as
 *          https://hooks.northwind.example).
 */
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { Astrada } from '@astrada.co/ts-astrada-sdk';
import type { Webhook, WebhookEventTypes } from '@astrada.co/ts-astrada-sdk/types';

// cookbook:start registrations
/** The events this app wants. Add the ones you handle; the worker in recipe 1 logs the rest. */
export const EVENT_TYPES: WebhookEventTypes = [
  'cardsubscription.created',
  'cardsubscription.updated',
  'transaction.created',
  'transaction.updated',
];

/** Where you keep each subaccount's webhook id and secret (a table in your database). */
export interface WebhookRegistrations {
  get(subaccountId: string): Promise<{ webhookId: string; secret: string } | undefined>;
  save(subaccountId: string, registration: { webhookId: string; secret: string }): Promise<void>;
}

/** The URL of a subaccount's webhook: recipe 1 reads the subaccount id back from the path. */
export function webhookUrlFor(receiverBaseUrl: string, subaccountId: string): string {
  let end = receiverBaseUrl.length;
  while (receiverBaseUrl[end - 1] === '/') end--; // drop trailing slashes
  return `${receiverBaseUrl.slice(0, end)}/astrada/webhooks/${encodeURIComponent(subaccountId)}`;
}

function sameEventTypes(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && [...a].sort().join() === [...b].sort().join();
}

/** What ensureWebhook did. */
export interface EnsureWebhookResult {
  webhookId: string;
  created: boolean;
  updated: boolean;
  deleted: string[];
}

// cookbook:end registrations
// cookbook:start ensure-webhook
/** Makes sure the subaccount has exactly one webhook at your URL, and that you hold its secret. */
export async function ensureWebhook(
  astrada: Astrada,
  registrations: WebhookRegistrations,
  subaccountId: string,
  receiverBaseUrl: string,
  eventTypes: WebhookEventTypes = EVENT_TYPES,
): Promise<EnsureWebhookResult> {
  const url = webhookUrlFor(receiverBaseUrl, subaccountId);
  const saved = await registrations.get(subaccountId);

  // Every webhook of this subaccount at your URL, across all pages.
  const atOurUrl: Webhook[] = [];
  for await (const webhook of astrada.webhooks.listAll({ subaccountId })) {
    if (webhook.url === url) atOurUrl.push(webhook);
  }

  const result: EnsureWebhookResult = { webhookId: '', created: false, updated: false, deleted: [] };
  const kept = saved === undefined ? undefined : atOurUrl.find((webhook) => webhook.id === saved.webhookId);
  if (kept === undefined) {
    // No webhook whose secret you hold: make one, and save its secret before anything else.
    // The SDK retries this create under one Idempotency-Key, so a lost answer does not make two.
    const created = await astrada.webhooks.create({
      url,
      subaccountId,
      eventTypes,
      enabled: true,
      description: 'Northwind Travel receiver',
    });
    await registrations.save(subaccountId, { webhookId: created.id, secret: created.secret });
    result.webhookId = created.id;
    result.created = true;
  } else {
    result.webhookId = kept.id;
    if (!sameEventTypes(kept.eventTypes, eventTypes)) {
      await astrada.webhooks.update(kept.id, { eventTypes });
      result.updated = true;
    }
  }

  // Any other webhook at your URL signs with a secret you do not hold, so recipe 1 would answer
  // its deliveries with 400. Delete it, after the one you keep exists.
  for (const webhook of atOurUrl) {
    if (webhook.id !== result.webhookId) {
      await astrada.webhooks.delete(webhook.id);
      result.deleted.push(webhook.id);
    }
  }
  return result;
}
// cookbook:end ensure-webhook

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

/** The demo's store: a local file that only you can read (recipe 1's demo reads it too). */
export const DEMO_REGISTRATIONS_FILE = '.astrada-webhooks.json';

async function main(): Promise<void> {
  const astrada = clientFromEnv();
  // A file for the demo, so a second run finds the webhook it made. It holds secrets: keep it out
  // of git. Your app keeps these in its database, next to the subaccount.
  const read = async (): Promise<Record<string, { webhookId: string; secret: string }>> =>
    JSON.parse(await readFile(DEMO_REGISTRATIONS_FILE, 'utf8').catch(() => '{}'));
  const registrations: WebhookRegistrations = {
    get: async (id) => (await read())[id],
    save: async (id, registration) => {
      const all = await read();
      all[id] = registration;
      await writeFile(DEMO_REGISTRATIONS_FILE, JSON.stringify(all, null, 2), { mode: 0o600 });
    },
  };
  const result = await ensureWebhook(astrada, registrations, requireEnv('ASTRADA_SUBACCOUNT_ID'), requireEnv('WEBHOOK_BASE_URL'));
  console.log(result); // never the secret: it is a credential
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

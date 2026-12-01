// Real API responses (recorded from sandbox on 2026-11-28, scrubbed; api-spec test/recorded/) go through the
// SDK's own calls with a fetch that answers with the recording, so the generated readers parse what the API
// really sends. Why: the other tests answer with bodies built from the API definition, so a server that
// disagrees with the definition passes them. GET /transaction-messages/{id} sent `_links.self` as a bare
// string, and 2.0.1 read it as { href: undefined }.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const sdk = require('../dist/index.js');
const dir = new URL('./recorded/', import.meta.url);
const load = (name) => JSON.parse(readFileSync(new URL(name, dir), 'utf8'));

function config(name) {
  const { status, body } = load(name);
  const fetchApi = async (url) => String(url).includes('/openid-connect/token')
    ? new Response(JSON.stringify({ access_token: 't', token_type: 'Bearer', expires_in: 300 }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    : new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/hal+json' } });
  return new sdk.Configuration({ accountId: 'a', clientId: 'b', clientSecret: 'c', environment: 'sandbox', fetchApi, maxRetries: 0 });
}
const id = '00000000-0000-4000-8000-000000000001';

// Recording -> the SDK call that receives it, and one field the reader must fill (a reader that parsed the
// body but dropped its fields, like the { href: undefined } one, still returns an object).
const filled = (value) => typeof value === 'string' && value.length > 0;
const self = (result) => filled(result._links?.self?.href);
const CALLS = {
  'GET_subaccounts.200.json': [(c) => new sdk.SubaccountsApi(c).listSubaccounts({ limit: 2 }), (r) => filled(r._embedded.subaccounts[0]?.id)],
  'GET_subaccounts_id.200.json': [(c) => new sdk.SubaccountsApi(c).getSubaccount({ subaccountId: id }), self],
  'GET_card-subscriptions.200.json': [(c) => new sdk.CardSubscriptionApi(c).listCardSubscriptions({}), (r) => filled(r._embedded.cardSubscriptions[0]?.cardId)],
  'GET_cards_id.200.json': [(c) => new sdk.CardApi(c).getCard({ cardId: id }), self],
  'POST_webhooks.201.json': [(c) => new sdk.WebhooksApi(c).createWebhook({ webhookCreateParams: { url: 'https://example.com', eventTypes: ['transaction.created'], subaccountId: id } }), (r) => filled(r.secret)],
  'GET_webhooks.200.json': [(c) => new sdk.WebhooksApi(c).listWebhooks({}), (r) => filled(r._embedded.items[0]?.id)],
  'GET_webhooks_id.200.json': [(c) => new sdk.WebhooksApi(c).getWebhook({ webhookId: id }), self],
  'POST_enrollment-links.201.json': [(c) => new sdk.EnrollmentLinksApi(c).createEnrollmentLink({ enrollmentLinkCreateParams: { subaccountId: id, kind: 'cardholder' } }), self],
  'GET_enrollment-links_id.200.json': [(c) => new sdk.EnrollmentLinksApi(c).getEnrollmentLink({ linkId: id }), self],
  'POST_enrollment-links_id_revoke.200.json': [(c) => new sdk.EnrollmentLinksApi(c).revokeEnrollmentLink({ linkId: id }), (r) => r.revokedAt instanceof Date && !Number.isNaN(r.revokedAt.getTime())],
  // The recorded list is empty (no transaction matched the filter); its self link must still be read.
  'GET_transactions.200.json': [(c) => new sdk.TransactionsApi(c).listTransactions({}), (r) => Array.isArray(r._embedded.transactions) && self(r)],
  'GET_transactions_id.200.json': [(c) => new sdk.TransactionsApi(c).getTransaction({ transactionId: id }), self],
  'GET_transaction-messages_id.200.json': [(c) => new sdk.TransactionMessagesApi(c).getTransactionMessage({ transactionMessageId: id }), self],
  'POST_simulate_transactions.202.json': [(c) => new sdk.sandbox.SandboxSimulationApi(c).simulateTransaction({ simulateTransactionRequest: { cardId: id, type: 'authorization', amount: 100 } }), (r) => filled(r.messageId)],
  'GET_bank-links.200.json': [(c) => new sdk.banking.BankLinksApi(c).listBankLinks({ subaccountId: id }), (r) => filled(r.items[0]?.id)],
};

test('every success recording has a call', () => {
  const successes = readdirSync(dir).filter((f) => f.endsWith('.json') && load(f).status < 300 && load(f).body !== null);
  assert.deepEqual(successes.sort(), Object.keys(CALLS).sort());
});

for (const [name, [call, check]] of Object.entries(CALLS)) {
  test(`reads ${name}`, async () => {
    const result = await call(config(name));
    assert.ok(check(result), `${name}: the expected field is missing or empty`);
  });
}

test('a link sent as a bare path is read as its href', async () => {
  const message = await CALLS['GET_transaction-messages_id.200.json'][0](config('GET_transaction-messages_id.200.json'));
  assert.match(message._links.self.href, /^\/transaction-messages\//);
});

test('the webhook list has its items', async () => {
  const page = await CALLS['GET_webhooks.200.json'][0](config('GET_webhooks.200.json'));
  assert.ok(page._embedded.items.length > 0);
});

test('error responses become the SDK error classes', async () => {
  const notFound = await new sdk.SubaccountsApi(config('GET_subaccounts_id.404.json')).getSubaccount({ subaccountId: id }).catch((e) => e);
  assert.ok(notFound instanceof sdk.NotFoundError);
  const invalid = await CALLS['POST_webhooks.201.json'][0](config('POST_webhooks.400.json')).catch((e) => e);
  assert.ok(invalid instanceof sdk.ValidationError);
});

test('a method passed on its own keeps its instance (paginate)', async () => {
  const api = new sdk.SubaccountsApi(config('GET_subaccounts.200.json'));
  const page = await sdk.paginate(api.listSubaccounts, { limit: 2 }, { maxItems: 1 }).next();
  assert.equal(page.done, false);
});

async function conflict(body) {
  const fetchApi = async (url) => String(url).includes('/token')
    ? new Response(JSON.stringify({ access_token: 't', token_type: 'Bearer', expires_in: 300 }), { status: 200 })
    : new Response(JSON.stringify(body), { status: 409, headers: { 'Content-Type': 'application/problem+json' } });
  const cfg = new sdk.Configuration({ accountId: 'a', clientId: 'b', clientSecret: 'c', environment: 'sandbox', fetchApi, maxRetries: 0 });
  return new sdk.SubaccountsApi(cfg).getSubaccount({ subaccountId: id }).catch((e) => e);
}

test('an error code sent as errorCode is read as code', async () => {
  const error = await conflict({ title: 'Conflict', detail: 'off', errorCode: 'CARD_ENROLLMENT_OFF' });
  assert.equal(error.code, 'CARD_ENROLLMENT_OFF');
});

test('code wins over errorCode when the body has both', async () => {
  const error = await conflict({ title: 'Conflict', detail: 'off', code: 'CONFLICT', errorCode: 'CARD_ENROLLMENT_OFF' });
  assert.equal(error.code, 'CONFLICT');
});

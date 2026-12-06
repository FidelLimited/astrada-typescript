// Strict mode checks every event type against its webhook payload schema (src/client/webhooks.ts
// PAYLOAD_SCHEMAS). The bodies are the Event Types page's samples (api-spec reference/event-types.md,
// copied into test/webhook-samples.json), signed with signTestWebhook like a real delivery.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const sdk = require('../dist/index.js');
const samples = JSON.parse(readFileSync(new URL('./webhook-samples.json', import.meta.url), 'utf8'));
// A made-up test secret, built at run time (the same value as the other webhook tests).
const SECRET = 'whsec_' + Buffer.from('standin webhook secret, 32 bytes').toString('base64');
const options = { environment: 'sandbox', accessToken: 't', webhookSecret: SECRET };
const strict = new sdk.Astrada({ ...options, strict: true });
const lenient = new sdk.Astrada(options);

/** The first whole docs sample of an event type, as a fresh copy. */
function sample(type) {
  const found = samples.find((s) => s.event === type && !s.abridged);
  assert.ok(found, `no whole ${type} sample in test/webhook-samples.json`);
  return structuredClone(found.body);
}

const signed = (type, body) => {
  const text = JSON.stringify(body);
  return [text, sdk.signTestWebhook(SECRET, text, { type })];
};

/** Strict mode refuses the body naming `field`; the default client hands it over as sent. */
function refusedNaming(type, body, field) {
  const [text, headers] = signed(type, body);
  assert.throws(
    () => strict.webhooks.verify(text, headers),
    (e) => e instanceof sdk.WebhookPayloadError && e instanceof sdk.WebhookVerificationError
      && e.message.includes(`is not a ${type} event: ${field} is not`),
    `${type} without ${field}`,
  );
  assert.deepEqual(lenient.webhooks.verify(text, headers).data, body);
}

const accepted = (type, body) => {
  const [text, headers] = signed(type, body);
  const event = strict.webhooks.verify(text, headers);
  assert.equal(event.type, type);
  assert.deepEqual(event.data, body);
};

test('banklink.completed: the docs sample passes strict mode; a bank account without its id does not', () => {
  const body = sample('banklink.completed');
  accepted('banklink.completed', body);
  delete body.bankAccounts[0].id;
  refusedNaming('banklink.completed', body, '$.bankAccounts[0].id');
  refusedNaming('banklink.completed', { ...sample('banklink.completed'), bankAccounts: 'none' }, '$.bankAccounts');
});

test('bankaccount.state_changed: the docs sample passes; a missing expiresAt does not; a new state value does', () => {
  const body = sample('bankaccount.state_changed');
  accepted('bankaccount.state_changed', body);
  // A null reason and expiresAt are allowed (no reason, no known expiry).
  accepted('bankaccount.state_changed', { ...body, reason: null, expiresAt: null });
  // An enum value newer than this SDK never throws (src/client/validate.ts).
  accepted('bankaccount.state_changed', { ...body, state: 'paused' });
  const { expiresAt: _e, ...noExpiry } = body;
  refusedNaming('bankaccount.state_changed', noExpiry, '$.expiresAt');
});

test('networkbulkfeed.statechanged: every docs sample passes; a null or missing type does too', () => {
  const all = samples.filter((s) => s.event === 'networkbulkfeed.statechanged' && !s.abridged);
  assert.ok(all.length >= 2);
  for (const s of all) accepted('networkbulkfeed.statechanged', s.body);
  const body = sample('networkbulkfeed.statechanged');
  // A VISA feed still finding its rail has type null.
  accepted('networkbulkfeed.statechanged', { ...body, type: null });
  // A delivery from before late September 2026 may have no type at all, for example when it is resent.
  const { type: _t, ...noType } = body;
  accepted('networkbulkfeed.statechanged', noType);
  refusedNaming('networkbulkfeed.statechanged', { ...body, createdAt: 'yesterday' }, '$.createdAt');
});

test('enrichment.merchant.created: the docs sample passes; a missing location or merchant category does not', () => {
  const body = sample('enrichment.merchant.created');
  accepted('enrichment.merchant.created', body);
  const { location: _l, ...noLocation } = body;
  refusedNaming('enrichment.merchant.created', noLocation, '$.location');
  const noCategory = sample('enrichment.merchant.created');
  delete noCategory.merchant.category;
  refusedNaming('enrichment.merchant.created', noCategory, '$.merchant.category');
});

test('the other events are checked against their payload schemas too', () => {
  const missing = [
    ['cardsubscription.created', 'subaccountId'],
    ['cardsubscription.updated', 'state'],
    ['cardholder.updated', 'corporate'],
    ['banktransaction.created', 'currency'],
    ['banktransaction.deleted', 'deletedAt'],
    ['transaction.match.created', 'cardTransaction'],
  ];
  for (const [type, field] of missing) {
    const body = sample(type);
    accepted(type, body);
    delete body[field];
    refusedNaming(type, body, `$.${field}`);
  }
  // transaction.match.deleted has no docs sample (test/webhook-samples.test.mjs UNDOCUMENTED).
  const deleted = { matchId: 'b9f1c2d3-4e5f-4a6b-8c7d-9e0f1a2b3c4d', bankTransactionId: 'c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f', cardTransactionId: 'd2e3f4a5-b6c7-4d8e-9f0a-1b2c3d4e5f6a', reason: 'rematch_superseded' };
  accepted('transaction.match.deleted', deleted);
  const { cardTransactionId: _c, ...noCard } = deleted;
  refusedNaming('transaction.match.deleted', noCard, '$.cardTransactionId');
});

test('a field the API adds later passes strict mode and stays in data', () => {
  for (const type of ['banklink.completed', 'bankaccount.state_changed', 'networkbulkfeed.statechanged', 'enrichment.merchant.created']) {
    accepted(type, { ...sample(type), addedLater: { any: 'value' } });
  }
});

test('every event type a webhook can subscribe to has a payload schema in the API definition', () => {
  const { SCHEMAS } = require('../dist/client/schemas.js');
  const { webhookSchema } = require('../dist/client/webhooks.js');
  for (const type of Object.values(sdk.EventType)) {
    const schema = webhookSchema(type);
    const ref = schema.$ref;
    if (ref !== undefined) assert.ok(SCHEMAS.main[ref.split('/').pop()], `${type}: ${ref} is missing`);
    else assert.ok(Array.isArray(schema.required), type);
  }
});

test('a strict client refuses to start when a webhook payload schema is missing from the build', (t) => {
  const { SCHEMAS } = require('../dist/client/schemas.js');
  const saved = SCHEMAS.main['bank-link-completed-webhook-payload'];
  t.after(() => { SCHEMAS.main['bank-link-completed-webhook-payload'] = saved; });
  delete SCHEMAS.main['bank-link-completed-webhook-payload'];
  assert.throws(() => new sdk.Astrada({ ...options, strict: true }), (e) => e.message.includes('missing schemas: bank-link-completed-webhook-payload;'));
  assert.doesNotThrow(() => new sdk.Astrada(options));
});

test('the missing-schemas error names a schema shared by two events once', (t) => {
  const { SCHEMAS } = require('../dist/client/schemas.js');
  const saved = SCHEMAS.main.transaction;
  t.after(() => { SCHEMAS.main.transaction = saved; });
  delete SCHEMAS.main.transaction;
  assert.throws(() => new sdk.Astrada({ ...options, strict: true }), (e) => e.message.includes('missing schemas: transaction;'));
});

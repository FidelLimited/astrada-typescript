// Every webhook sample of the docs (api-spec reference/event-types.md, copied into
// test/webhook-samples.json on each API definition update) goes through the SDK's webhook readers,
// signed with signTestWebhook like a real delivery (D8).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const sdk = require('../dist/index.js');
const samples = JSON.parse(readFileSync(new URL('./webhook-samples.json', import.meta.url), 'utf8'));
// A made-up test secret, built at run time (the same value as the Python SDK's tests).
const SECRET = 'whsec_' + Buffer.from('standin webhook secret, 32 bytes').toString('base64');
// The events the 2.x reader (constructWebhookEvent) types. The client types every event type.
const TYPED = new Set(['transactionmessage.created', 'transaction.created', 'transaction.updated']);

const label = (s) => `${s.event} / ${s.note ?? '(main sample)'}`;

// Event types the docs leave out on purpose: transaction.match.deleted is sent and stays in the SDK,
// but the docs do not describe it (Peter, 2026-12-01); its body is tested in astrada-client.test.mjs.
const UNDOCUMENTED = new Set(['transaction.match.deleted']);

test('the docs have samples of every event type a webhook can subscribe to', () => {
  const documented = new Set(samples.map((s) => s.event));
  for (const type of Object.values(sdk.EventType)) {
    if (UNDOCUMENTED.has(type)) assert.ok(!documented.has(type), `${type} is documented now: drop it from UNDOCUMENTED`);
    else assert.ok(documented.has(type), type);
  }
});

for (const sample of samples) {
  test(`docs sample: ${label(sample)} (line ${sample.line})`, () => {
    const body = JSON.stringify(sample.body);
    const headers = sdk.signTestWebhook(SECRET, body, { type: sample.event });
    // An excerpt (a fence titled "(abridged)", or one the text calls abridged) only has to be valid
    // JSON, which it is, being in this file: it is part of a body, not a delivery.
    if (sample.abridged) return;
    // The client hands every whole sample over as sent, recognised as its own type.
    const loose = new sdk.Astrada({ environment: 'sandbox', accessToken: 't', webhookSecret: SECRET });
    const event = loose.webhooks.verify(body, headers);
    assert.deepEqual(event.data, sample.body);
    assert.equal(event.type, sample.event);
    // A whole payload is its event's schema shape: strict mode reads every one, and
    // constructWebhookEvent the events it types.
    const strict = new sdk.Astrada({ environment: 'sandbox', accessToken: 't', webhookSecret: SECRET, strict: true });
    assert.equal(strict.webhooks.verify(body, headers).type, sample.event);
    if (!TYPED.has(sample.event)) return;
    assert.equal(sdk.constructWebhookEvent(body, headers, SECRET).type, sample.event);
  });
}

test('an excerpt is marked abridged and is not a whole payload', () => {
  const excerpts = samples.filter((s) => s.abridged);
  assert.ok(excerpts.some((s) => /\(abridged\)/i.test(s.title ?? '')), 'no fence titled (abridged) in the docs samples');
  for (const sample of excerpts.filter((s) => TYPED.has(s.event))) {
    // Read as a whole payload it fails, which is why the excerpt rule exists: if it parsed, the
    // docs could show it whole.
    const body = JSON.stringify(sample.body);
    const headers = sdk.signTestWebhook(SECRET, body, { type: sample.event });
    // (A body missing fields, or missing the self link that says which resource it is.)
    assert.throws(() => sdk.constructWebhookEvent(body, headers, SECRET), sdk.WebhookVerificationError, label(sample));
  }
});

// The created-versus-deleted rule (src/webhook-body-type.ts BY_FIELDS) refuses a created bank
// transaction with a `deletedAt` value and a created match with a top-level `reason` value. If the
// docs' created samples ever gain those, the rule would refuse real deliveries: this fails first,
// loudly. A key with null passes the rule, so it does not fail here either.
test('the docs\' created bank-transaction and match samples carry no deletedAt and no top-level reason', () => {
  for (const [event, field] of [['banktransaction.created', 'deletedAt'], ['transaction.match.created', 'reason']]) {
    const created = samples.filter((s) => s.event === event && !s.abridged);
    assert.ok(created.length > 0, `no whole ${event} sample in the docs`);
    for (const sample of created) {
      assert.ok(sample.body[field] === undefined || sample.body[field] === null, `${label(sample)} now has ${field}: change the ${event} rule in src/webhook-body-type.ts (BY_FIELDS) before releasing, or every such delivery is refused`);
    }
  }
});

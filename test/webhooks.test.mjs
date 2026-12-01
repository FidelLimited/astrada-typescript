// Checks verifyWebhook (src/webhooks.ts) against two known deliveries:
// - SVIX: the test vector published with the Svix and Standard Webhooks libraries;
// - ASTRADA: a delivery signed by the svix library 1.36.0 (the version service-webhooks-platform
//   uses) with a secret made the way Astrada makes them, base64 of a UUID with no whsec_ prefix.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { verifyWebhook, WebhookVerificationError } = require('../dist/index.js');

const SVIX = {
  secret: 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw', // gitleaks:allow (published Svix test vector / made-up test secret)
  id: 'msg_p5jXN8AQM9LWM0D4loKWxJek',
  timestamp: 1614265330,
  body: '{"test": 2432232314}',
  signature: 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=',
};

const ASTRADA = {
  secret: 'OGYxNGU0NWYtY2VlYS00NjdhLTlkMmItMWEyYjNjNGQ1ZTZm', // gitleaks:allow (published Svix test vector / made-up test secret)
  id: 'msg_2Qh7Yx0Example',
  timestamp: 1764000000,
  body: '{"type":"transaction.created","data":{"id":"txn-1"}}',
  signature: 'v1,ugIbG2sIrsoxOkgpZ737QRM1NgtSDpGCDnpIVrDPAtE=',
};

const headersOf = (v, prefix = 'webhook') => ({
  [`${prefix}-id`]: v.id,
  [`${prefix}-timestamp`]: String(v.timestamp),
  [`${prefix}-signature`]: v.signature,
});
const at = (v, offsetSeconds = 0) => ({ now: new Date((v.timestamp + offsetSeconds) * 1000) });
const rejects = (fn) => assert.throws(fn, (err) => err instanceof WebhookVerificationError);

test('accepts the published Svix vector', () => {
  assert.deepEqual(verifyWebhook(SVIX.body, headersOf(SVIX), SVIX.secret, at(SVIX)), { test: 2432232314 });
});

test('accepts an Astrada-format secret, with webhook-* or svix-* headers', () => {
  const expected = { type: 'transaction.created', data: { id: 'txn-1' } };
  assert.deepEqual(verifyWebhook(ASTRADA.body, headersOf(ASTRADA), ASTRADA.secret, at(ASTRADA)), expected);
  assert.deepEqual(verifyWebhook(Buffer.from(ASTRADA.body), headersOf(ASTRADA, 'svix'), ASTRADA.secret, at(ASTRADA)), expected);
  assert.deepEqual(verifyWebhook(ASTRADA.body, new Headers(headersOf(ASTRADA)), ASTRADA.secret, at(ASTRADA)), expected);
});

test('accepts any matching entry in a multi-signature header', () => {
  const headers = { ...headersOf(ASTRADA), 'webhook-signature': `v1,bm90IHRoZSBzaWduYXR1cmU= ${ASTRADA.signature}` };
  assert.ok(verifyWebhook(ASTRADA.body, headers, ASTRADA.secret, at(ASTRADA)));
});

test('rejects a changed body, a wrong secret and a missing header', () => {
  rejects(() => verifyWebhook(ASTRADA.body.replace('txn-1', 'txn-2'), headersOf(ASTRADA), ASTRADA.secret, at(ASTRADA)));
  rejects(() => verifyWebhook(ASTRADA.body, headersOf(ASTRADA), SVIX.secret, at(ASTRADA)));
  const { 'webhook-signature': _, ...missing } = headersOf(ASTRADA);
  rejects(() => verifyWebhook(ASTRADA.body, missing, ASTRADA.secret, at(ASTRADA)));
});

test('rejects a delivery older or newer than five minutes', () => {
  assert.ok(verifyWebhook(ASTRADA.body, headersOf(ASTRADA), ASTRADA.secret, at(ASTRADA, 300)));
  rejects(() => verifyWebhook(ASTRADA.body, headersOf(ASTRADA), ASTRADA.secret, at(ASTRADA, 301)));
  rejects(() => verifyWebhook(ASTRADA.body, headersOf(ASTRADA), ASTRADA.secret, at(ASTRADA, -301)));
});

test('refuses a missing secret as a configuration mistake', () => {
  for (const secret of [undefined, '']) {
    assert.throws(() => verifyWebhook(ASTRADA.body, headersOf(ASTRADA), secret, at(ASTRADA)), RangeError);
  }
});

test('refuses a tolerance that would turn off the timestamp check', () => {
  for (const toleranceSeconds of [Number.NaN, Number.POSITIVE_INFINITY, -1, Number('unset')]) {
    assert.throws(() => verifyWebhook(ASTRADA.body, headersOf(ASTRADA), ASTRADA.secret,
      { ...at(ASTRADA, 3600), toleranceSeconds }), RangeError);
  }
  assert.ok(verifyWebhook(ASTRADA.body, headersOf(ASTRADA), ASTRADA.secret, { ...at(ASTRADA, 10), toleranceSeconds: 10 }));
});

test('accepts the body as a Uint8Array', () => {
  const bytes = new TextEncoder().encode(ASTRADA.body);
  assert.ok(verifyWebhook(bytes, headersOf(ASTRADA), ASTRADA.secret, at(ASTRADA)));
});

test('rejects a secret that is not base64 before checking the signature', () => {
  for (const secret of ['whsec_', `${ASTRADA.secret}!`, 'whsec_MfKQ9r8GKYqr-TwjUPD8']) {
    assert.throws(
      () => verifyWebhook(ASTRADA.body, headersOf(ASTRADA), secret, at(ASTRADA)),
      (err) => err instanceof RangeError && /not base64/.test(err.message),
    );
  }
});

test('a body that is not valid UTF-8 is signed and checked over its raw bytes', () => {
  const { signTestWebhook, WebhookPayloadError } = require('../dist/index.js');
  const { createHmac } = require('node:crypto');
  // `{`, a lone 0xff byte (never valid UTF-8), `}`.
  const bytes = Uint8Array.from([0x7b, 0xff, 0x7d]);
  const at = new Date(ASTRADA.timestamp * 1000);
  const headers = signTestWebhook(ASTRADA.secret, bytes, { id: ASTRADA.id, timestamp: at });
  const key = Buffer.from(ASTRADA.secret, 'base64');
  const overBytes = createHmac('sha256', key).update(`${ASTRADA.id}.${ASTRADA.timestamp}.`).update(bytes).digest('base64');
  assert.equal(headers['webhook-signature'], `v1,${overBytes}`, 'signTestWebhook signs the bytes, not a UTF-8 decode');
  // verifyWebhook checks the same bytes: the signature passes, and only the JSON read fails.
  assert.throws(() => verifyWebhook(bytes, headers, ASTRADA.secret, { now: at }), (e) => e instanceof WebhookPayloadError && /not JSON/.test(e.message));
  // A signature made over the replacement characters (what a decode would give) does not pass.
  const decoded = new TextDecoder().decode(bytes);
  const overDecoded = createHmac('sha256', key).update(`${ASTRADA.id}.${ASTRADA.timestamp}.${decoded}`).digest('base64');
  assert.throws(() => verifyWebhook(bytes, { ...headers, 'webhook-signature': `v1,${overDecoded}` }, ASTRADA.secret, { now: at }), /No matching webhook signature/);
});

test('a signed body that is not JSON raises WebhookPayloadError; a bad signature or missing headers do not', () => {
  const { signTestWebhook, WebhookPayloadError, Astrada, constructWebhookEvent } = require('../dist/index.js');
  const SECRET = 'whsec_' + Buffer.from('standin webhook secret, 32 bytes').toString('base64');
  const astrada = new Astrada({ environment: 'sandbox', accessToken: 't', webhookSecret: SECRET });
  const signed = signTestWebhook(SECRET, 'not json', { type: 'transaction.created' });
  // Signed by Astrada, so a receiver keeps it and answers 2xx: it must be told apart from a bad signature.
  for (const read of [() => astrada.webhooks.verify('not json', signed), () => constructWebhookEvent('not json', signed, SECRET), () => verifyWebhook('not json', signed, SECRET)]) {
    assert.throws(read, (e) => e instanceof WebhookPayloadError && /not JSON/.test(e.message));
  }
  const notPayload = (e) => e instanceof WebhookVerificationError && !(e instanceof WebhookPayloadError);
  const wrongSecret = signTestWebhook('whsec_' + Buffer.from('some other secret, not this one').toString('base64'), 'not json', { type: 'transaction.created' });
  assert.throws(() => astrada.webhooks.verify('not json', wrongSecret), notPayload);
  assert.throws(() => astrada.webhooks.verify('{}', { 'webhook-event-type': 'transaction.created' }), notPayload);
  const stale = signTestWebhook(SECRET, '{}', { type: 'transaction.created', timestamp: new Date(Date.now() - 3600_000) });
  assert.throws(() => astrada.webhooks.verify('{}', stale), notPayload);
});

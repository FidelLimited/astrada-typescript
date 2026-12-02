// Real transactionmessage.created bodies, recorded in the sandbox on 2026-12-01 and anonymised
// (test/recorded/webhooks/): AUTH_REQU and FINL_ADVC, VISA and OPEN_BANKING, with and without
// bankData. None has `_links`, so the type check must recognise them by their fields (src/
// webhook-body-type.ts LINKLESS_FIELDS); 3.0.2 refused every one as a type mismatch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const sdk = require('../dist/index.js');
const { eventTypesOfBody, eventTypeMismatch, RECOGNISED_EVENT_TYPES } = require('../dist/webhook-body-type.js');

const SECRET = 'whsec_' + Buffer.from('standin webhook secret, 32 bytes').toString('base64');
const dir = new URL('./recorded/webhooks/', import.meta.url);
const files = readdirSync(dir).filter((f) => /^transactionmessage-created-\d+\.json$/.test(f)).sort();
const TYPE = 'transactionmessage.created';

test('the five recorded transaction messages are there, without _links', () => {
  assert.equal(files.length, 5);
  for (const file of files) assert.equal('_links' in JSON.parse(readFileSync(new URL(file, dir), 'utf8')), false, file);
});

for (const file of files) {
  const raw = readFileSync(new URL(file, dir), 'utf8');
  const body = JSON.parse(raw);

  test(`${file} fits transactionmessage.created and no other type`, () => {
    assert.deepEqual(eventTypesOfBody(body), [TYPE]);
    assert.equal(eventTypeMismatch(body, TYPE), undefined);
    for (const other of RECOGNISED_EVENT_TYPES) {
      if (other !== TYPE) assert.ok(eventTypeMismatch(body, other), `${file} must not pass as ${other}`);
    }
  });

  test(`${file} goes through verify and handle to a typed handler, strict mode included`, async () => {
    for (const strict of [false, true]) {
      const astrada = new sdk.Astrada({ environment: 'sandbox', accessToken: 't', webhookSecret: SECRET, strict });
      const seen = [];
      astrada.webhooks.on(TYPE, (event) => {
        // Typed data: TransactionMessage fields, as sent.
        seen.push([event.data.id, event.data.messageType, event.data.dateTime, event.data.bankData]);
      });
      const headers = sdk.signTestWebhook(SECRET, raw, { type: TYPE });
      const event = await astrada.webhooks.handle(raw, headers);
      assert.equal(event.type, TYPE);
      assert.deepEqual(event.data, body);
      assert.deepEqual(seen, [[body.id, body.messageType, body.dateTime, body.bankData]]);
      // The time reads without guessing a zone.
      assert.equal(sdk.TransactionDateTime.parse(event.data.dateTime).raw, body.dateTime);
    }
    // The 2.x reader and its model read it too.
    const old = sdk.constructWebhookEvent(raw, sdk.signTestWebhook(SECRET, raw, { type: TYPE }), SECRET);
    assert.equal(old.type, TYPE);
    assert.equal(old.data.id, body.id);
    assert.equal(old.data.messageType, body.messageType);
  });
}

test('a transaction message whose _links.self points elsewhere is still refused', () => {
  const body = JSON.parse(readFileSync(new URL(files[0], dir), 'utf8'));
  const elsewhere = { ...body, _links: { self: { href: `/transactions/${body.id}` } } };
  assert.ok(eventTypeMismatch(elsewhere, TYPE));
  assert.ok(eventTypeMismatch({ ...body, _links: { self: { href: '/cards/x' } } }, TYPE));
  // Its own self link still fits, and a linkless body without messageType does not.
  assert.equal(eventTypeMismatch({ ...body, _links: { self: { href: `/transaction-messages/${body.id}` } } }, TYPE), undefined);
  const { messageType: _m, ...noType } = body;
  assert.ok(eventTypeMismatch(noType, TYPE));
  const { cardId: _c, ...noCard } = body;
  assert.ok(eventTypeMismatch(noCard, TYPE));
  // A bank-only message on an account with no card carries cardId: null and still fits.
  assert.equal(eventTypeMismatch({ ...body, cardId: null }, TYPE), undefined);
});

test('strict mode skips only the missing _links of a transaction message: a body missing network still fails', () => {
  const raw = readFileSync(new URL(files[0], dir), 'utf8');
  const { network: _n, ...noNetwork } = JSON.parse(raw);
  const strict = new sdk.Astrada({ environment: 'sandbox', accessToken: 't', webhookSecret: SECRET, strict: true });
  const sign = (text) => sdk.signTestWebhook(SECRET, text, { type: TYPE });
  assert.equal(strict.webhooks.verify(raw, sign(raw)).type, TYPE);
  const text = JSON.stringify(noNetwork);
  assert.throws(() => strict.webhooks.verify(text, sign(text)), (e) => e instanceof sdk.WebhookPayloadError && /\$\.network/.test(e.message));
  assert.throws(() => sdk.constructWebhookEvent(text, sign(text), SECRET), (e) => e instanceof sdk.WebhookPayloadError && /\$\.network/.test(e.message));
});

// The Mastercard clearing mapper can send an empty dateTime or transmissionDateTime when it has no
// date (service-ingestion-tns clearing-message/mapper.ts:102,120). The default client never throws on
// it and returns it as sent; strict mode refuses an empty required date-time, naming the field.
test('an empty dateTime: the default client reads it as sent, strict mode refuses it naming the field', () => {
  const body = { ...JSON.parse(readFileSync(new URL(files[0], dir), 'utf8')), dateTime: '', transmissionDateTime: '' };
  const raw = JSON.stringify(body);
  const sign = () => sdk.signTestWebhook(SECRET, raw, { type: TYPE });
  const lenient = new sdk.Astrada({ environment: 'sandbox', accessToken: 't', webhookSecret: SECRET });
  const event = lenient.webhooks.verify(raw, sign());
  assert.equal(event.data.dateTime, '');
  assert.equal(event.data.transmissionDateTime, '');
  const strict = new sdk.Astrada({ environment: 'sandbox', accessToken: 't', webhookSecret: SECRET, strict: true });
  assert.throws(() => strict.webhooks.verify(raw, sign()), (e) => e instanceof sdk.WebhookPayloadError && /\$\.dateTime is not a date-time \(it is empty\)/.test(e.message));
  // An empty date-time where the field is optional passes strict mode.
  const { validate } = require('../dist/client/validate.js');
  assert.doesNotThrow(() => validate({ at: '' }, { type: 'object', properties: { at: { type: 'string', format: 'date-time' } } }, 'main'));
  assert.throws(() => validate({ at: '' }, { type: 'object', required: ['at'], properties: { at: { type: 'string', format: 'date-time' } } }, 'main'), /\$\.at is not a date-time \(it is empty\)/);
});

test('the 2.x reader: an empty transmissionDateTime reads as null, an empty dateTime stays "", and both write back', () => {
  const body = { ...JSON.parse(readFileSync(new URL(files[0], dir), 'utf8')), dateTime: '', transmissionDateTime: '' };
  const raw = JSON.stringify(body);
  const old = sdk.constructWebhookEvent(raw, sdk.signTestWebhook(SECRET, raw, { type: TYPE }), SECRET);
  assert.equal(old.data.transmissionDateTime, null);
  // dateTime keeps its type: a TransactionDateTime that did not parse, written back as "".
  assert.equal(old.data.dateTime.raw, '');
  assert.equal(old.data.dateTime.toDate(), null);
  const json = sdk.TransactionMessageToJSON(old.data);
  assert.equal(json.transmissionDateTime, null);
  assert.equal(json.dateTime, '');
});

test('strict mode treats an empty date like an empty date-time: refused only where required', () => {
  const { validate } = require('../dist/client/validate.js');
  const schema = (required) => ({ type: 'object', ...(required ? { required: ['on'] } : {}), properties: { on: { type: 'string', format: 'date' } } });
  assert.doesNotThrow(() => validate({ on: '' }, schema(false), 'main'));
  assert.throws(() => validate({ on: '' }, schema(true), 'main'), /\$\.on is not a date \(YYYY-MM-DD\) \(it is empty\)/);
  assert.throws(() => validate({ on: '2026-13' }, schema(false), 'main'), /\$\.on is not a date/);
});

test('strict mode reads the real GET /transaction-messages/{id} answer, whose _links.self is a bare string', async () => {
  const recording = JSON.parse(readFileSync(new URL('./recorded/GET_transaction-messages_id.200.json', import.meta.url), 'utf8'));
  assert.equal(typeof recording.body._links.self, 'string');
  const fetchApi = async () => new Response(JSON.stringify(recording.body), { status: recording.status, headers: { 'Content-Type': 'application/hal+json' } });
  const astrada = new sdk.Astrada({ environment: 'sandbox', accessToken: 't', fetchApi, strict: true });
  const message = await astrada.transactionMessages.get(recording.body.id);
  assert.deepEqual(message, recording.body);
});

test('strict mode takes a bare link when it is a path or an http(s) URL; "garbage" or "" is still drift', () => {
  const { validate } = require('../dist/client/validate.js');
  const linkSchema = { $ref: '#/components/schemas/transaction-message-links' };
  // An href can be relative or absolute (src/webhook-body-type.ts compares only the path), so a bare
  // string link can be either too.
  for (const good of ['/transaction-messages/x', 'https://api.astrada.co/transaction-messages/x', 'http://localhost:8080/transaction-messages/x?a=1', 'HTTPS://API.ASTRADA.CO/x']) {
    assert.doesNotThrow(() => validate({ self: good }, linkSchema, 'main'), good);
  }
  for (const bad of ['garbage', '', 'https-less', 'https://', 'https:///x', 'ftp://host/x', 'https://host/a b', 'mailto:a@b.c']) {
    assert.throws(() => validate({ self: bad }, linkSchema, 'main'), /\$\.self is not an object \(or a link: a path starting with "\/" or an http\(s\) URL\)/, bad);
  }
});

test('strict mode sees a date format behind a oneOf, allOf or nullable wrapper when refusing an empty required value', () => {
  const { validate } = require('../dist/client/validate.js');
  const wrapped = [
    { oneOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
    { allOf: [{ type: 'string', format: 'date' }] },
    { anyOf: [{ $ref: '#/components/schemas/transaction' }, { type: 'string', format: 'date-time' }] },
  ];
  for (const at of wrapped) {
    assert.throws(() => validate({ at: '' }, { type: 'object', required: ['at'], properties: { at } }, 'main'), /\$\.at is not a date.*\(it is empty\)/, JSON.stringify(at));
  }
});

test('webhookSchema fails loudly when the transaction-message schema or its required list is missing', () => {
  const { webhookSchema } = require('../dist/client/webhooks.js');
  const { SCHEMAS } = require('../dist/client/schemas.js');
  // The real definition still requires _links on the resource, which is why webhooks drop it.
  assert.ok(SCHEMAS.main['transaction-message'].required.includes('_links'));
  assert.ok(!webhookSchema('transactionmessage.created').required.includes('_links'));
  assert.throws(() => webhookSchema('transactionmessage.created', {}), /transaction-message schema or its required list is missing/);
  assert.throws(() => webhookSchema('transactionmessage.created', { 'transaction-message': { type: 'object' } }), /required list is missing/);
  // Other events keep the resource schema.
  assert.deepEqual(webhookSchema('transaction.created', {}), { $ref: '#/components/schemas/transaction' });
});

test('a strict client checks its webhook schema when it is made, not at the first delivery', (t) => {
  const { SCHEMAS } = require('../dist/client/schemas.js');
  const saved = SCHEMAS.main['transaction-message'];
  t.after(() => { SCHEMAS.main['transaction-message'] = saved; });
  delete SCHEMAS.main['transaction-message'];
  const options = { environment: 'sandbox', accessToken: 't', webhookSecret: 'whsec_' + Buffer.from('x'.repeat(32)).toString('base64') };
  assert.throws(() => new sdk.Astrada({ ...options, strict: true }), /webhookSchema: the transaction-message schema or its required list is missing/);
  // Strict mode is the only reader, so a client without it is made as before.
  assert.doesNotThrow(() => new sdk.Astrada(options));
  SCHEMAS.main['transaction-message'] = saved;
  assert.doesNotThrow(() => new sdk.Astrada({ ...options, strict: true }));
});

test('enrichment.merchant.created needs a merchant value; a bank transaction body does not pass as one', () => {
  const { eventTypeMismatch, eventTypesOfBody } = require('../dist/webhook-body-type.js');
  const enrichment = { id: 'e1', merchant: { name: 'Northwind Cafe', category: null }, location: { country: 'USA' } };
  assert.equal(eventTypeMismatch(enrichment, 'enrichment.merchant.created'), undefined);
  assert.ok(eventTypeMismatch({ ...enrichment, merchant: null }, 'enrichment.merchant.created'));
  // A banktransaction.created body as service-banking builds it (merchantName, not merchant).
  const bank = { id: 'b1', bankAccountId: 'a1', date: '2025-10-15', amount: 42.5, currency: 'USD', merchantName: 'Uber', category: 'Travel', pending: false };
  assert.ok(eventTypeMismatch(bank, 'enrichment.merchant.created'));
  assert.deepEqual(eventTypesOfBody(bank), ['banktransaction.created']);
});

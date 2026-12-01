// The package's exports against vocabulary.json, the TypeScript column of the naming table the
// three Astrada SDKs share (C2, C14). A renamed export, namespace or field fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const sdk = require('../dist/index.js');
const { NAMESPACES } = require('../dist/client/resources.js');
const vocabulary = JSON.parse(readFileSync(new URL('../vocabulary.json', import.meta.url), 'utf8'));
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });
const client = (fetchApi) => new sdk[vocabulary.client]({ environment: 'sandbox', accessToken: 't', fetchApi, maxRetries: 0 });

test('the client and its namespaces', () => {
  assert.equal(typeof sdk[vocabulary.client], 'function');
  const astrada = client(async () => json({}));
  const actual = Object.keys(astrada).filter((k) => k !== 'configuration');
  assert.deepEqual([...actual].sort(), [...vocabulary.namespaces].sort());
  assert.deepEqual([...NAMESPACES].sort(), [...vocabulary.namespaces].sort());
  for (const ns of vocabulary.namespaces) {
    const list = Object.keys(astrada[ns]).find((m) => m === 'list');
    if (list) assert.equal(typeof astrada[ns][vocabulary.allItems], 'function', `${ns}.${vocabulary.allItems}`);
  }
});

test('the page fields', async () => {
  const page = await client(async () => json({ _embedded: { subaccounts: [] }, _links: { self: { href: '/' } } })).subaccounts.list();
  for (const field of Object.values(vocabulary.page)) assert.ok(field in page || field === 'nextCursor', field);
  assert.deepEqual(Object.keys(page).filter((k) => k !== 'raw').sort(), Object.values(vocabulary.page).sort());
});

test('the error classes and fields', async () => {
  const Base = sdk[vocabulary.baseError];
  assert.equal(typeof Base, 'function');
  for (const [status, name] of Object.entries(vocabulary.httpErrors)) {
    const code = status === '5xx' ? 503 : Number(status);
    const error = await client(async () => json({ title: 't', detail: 'd', code: 'C', errors: [] }, code, { 'Retry-After': '2' })).subaccounts.get('x').catch((e) => e);
    assert.equal(error.name, name, `HTTP ${status}`);
    assert.ok(error instanceof sdk[name] && error instanceof Base, name);
    for (const field of vocabulary.errorFields) assert.ok(field in error, `${name}.${field}`);
    assert.equal(error[vocabulary.retryAfter], 2);
  }
  for (const name of Object.values(vocabulary.transportErrors)) {
    assert.ok(sdk[name].prototype instanceof Base, name);
  }
});

test('correlation and request ids', async () => {
  let sent;
  const error = await client(async (_u, init) => {
    sent = init.headers[vocabulary.correlationIdHeader];
    return json({ title: 't' }, 404, { [vocabulary.requestIdHeader]: 'r-1' });
  }).subaccounts.get('x', { [vocabulary.correlationIdOption]: 'c-1' }).catch((e) => e);
  assert.equal(sent, 'c-1');
  const end = vocabulary.errorTextEnd.replace('<requestId>', 'r-1').replace('<correlationId>', 'c-1');
  assert.ok(error.message.endsWith(end), error.message);
});

test('webhook dispatch, test signing and the User-Agent', async () => {
  const astrada = client(async () => json({}));
  assert.equal(typeof astrada.webhooks[vocabulary.webhookDispatch], 'function');
  assert.equal(typeof sdk[vocabulary.testWebhookSigning], 'function');
  assert.ok(sdk[vocabulary.webhookEventTypeMismatch].prototype instanceof sdk.WebhookVerificationError);
  let seen;
  await client(async (_u, init) => { seen = init.headers['User-Agent']; return json({}); }).subaccounts.get('x');
  assert.equal(seen, vocabulary.userAgent.replace('<version>', pkg.version));
});

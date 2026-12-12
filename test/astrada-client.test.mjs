// The Astrada client (src/client/): arguments, pages, data that matches the wire, strict mode,
// retries, idempotent creates, webhooks and the shared mock scenarios of the three SDKs
// (sdk-2.1 PLAN "Tests"). Every answer comes from a fake fetch; nothing goes to an Astrada host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const sdk = require('../dist/index.js');
const testing = require('../dist/testing/index.js');
const { ClientCore } = require('../dist/client/core.js');
const { OPERATIONS } = require('../dist/client/resources.js');
const { eventTypesOfBody, RECOGNISED_EVENT_TYPES } = require('../dist/webhook-body-type.js');

const ID = '00000000-0000-4000-8000-000000000001';
// A made-up test secret, built at run time (the same value as the Python SDK's tests).
const SECRET = 'whsec_' + Buffer.from('standin webhook secret, 32 bytes').toString('base64');

const json = (body, status = 200, headers = {}) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/hal+json', ...headers } });

/** A client whose fetch answers with `answer(request)`; `calls` records every request. */
function client(answer, options = {}) {
  const calls = [];
  const fetchApi = async (url, init) => {
    const request = { url: String(url), method: init.method, headers: init.headers, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined };
    calls.push(request);
    if (request.url.includes('/openid-connect/token')) {
      return json({ access_token: `t${calls.filter((c) => c.url.includes('/token')).length}`, token_type: 'Bearer', expires_in: 300 });
    }
    return answer(request, calls);
  };
  const astrada = new sdk.Astrada({ environment: 'sandbox', accountId: 'a', clientId: 'b', clientSecret: 'c', fetchApi, retryDelayMs: 1, ...options });
  return { astrada, calls, api: () => calls.filter((c) => !c.url.includes('/token')) };
}

// C3, C4

test('C3: one client with a namespace per resource', () => {
  const { astrada } = client(() => json({}));
  for (const ns of ['subaccounts', 'cards', 'cardSubscriptions', 'transactions', 'transactionMessages', 'webhooks', 'bankLinks', 'bankAccounts', 'enrollmentMethods', 'sandbox']) {
    assert.equal(typeof astrada[ns], 'object', ns);
  }
  assert.throws(() => new sdk.Astrada({ accountId: 'a', clientId: 'b', clientSecret: 'c' }), RangeError);
});

test('C4: path parameters first, then plain query parameters or the body, no wrapper keys', async () => {
  const { astrada, api } = client(() => json({ id: ID }));
  await astrada.cardSubscriptions.get(ID, { expand: ['card'] });
  await astrada.webhooks.create({ url: 'https://example.com/hook', eventTypes: ['transaction.created'], subaccountId: ID });
  const [get, create] = api();
  assert.equal(get.url, `https://api.sandbox.astrada.co/card-subscriptions/${ID}?expand=card`);
  assert.equal(create.method, 'POST');
  assert.deepEqual(create.body, { url: 'https://example.com/hook', eventTypes: ['transaction.created'], subaccountId: ID });
  await assert.rejects(astrada.subaccounts.list({ nope: 1 }), /ListSubaccounts has no parameter "nope"/);
  await assert.rejects(astrada.subaccounts.get(''), sdk.RequiredError);
});

test('C4: path parameters are encoded', async () => {
  const { astrada, api } = client(() => json({ id: ID }));
  await astrada.subaccounts.get('a/b');
  assert.equal(api()[0].url, 'https://api.sandbox.astrada.co/subaccounts/a%2Fb');
});

// `expand` is declared `style: form, explode: false`: one comma-separated value. The API refuses a
// repeated `expand` key with 400 (api-spec expand-transaction.yaml).
test('expand is sent as one comma-separated value on every operation that takes it', async () => {
  const { astrada, api } = client((r) => json(r.url.includes(ID) ? { id: ID } : { _embedded: {}, _links: { self: { href: '/' } } }));
  const calls = [
    ['transactions', (expand) => astrada.transactions.list({ expand })],
    [`transactions/${ID}`, (expand) => astrada.transactions.get(ID, { expand })],
    ['cards', (expand) => astrada.cards.list({ expand })],
    [`cards/${ID}`, (expand) => astrada.cards.get(ID, { expand })],
    ['card-subscriptions', (expand) => astrada.cardSubscriptions.list({ expand })],
    [`card-subscriptions/${ID}`, (expand) => astrada.cardSubscriptions.get(ID, { expand })],
  ];
  const cases = [
    [['cardholder'], 'expand=cardholder'],
    [['card', 'cardholder'], 'expand=card%2Ccardholder'],
    [['cardSubscription', 'card', 'cardholder'], 'expand=cardSubscription%2Ccard%2Ccardholder'],
  ];
  const expected = [];
  for (const [path, call] of calls) {
    for (const [expand, query] of cases) {
      await call(expand);
      expected.push(`https://api.sandbox.astrada.co/${path}?${query}`);
    }
  }
  assert.deepEqual(api().map((c) => c.url), expected);
});

test('expand keeps its place among the other query parameters, and paging keeps it', async () => {
  const page = (next) => json({ _embedded: { transactions: [{ id: ID }] }, _links: { self: { href: '/transactions' }, ...(next ? { next: { href: `/transactions?cursor=${next}` } } : {}) } });
  const { astrada, api } = client((r) => page(r.url.includes('cursor=') ? undefined : 'c2'));
  const all = [];
  for await (const t of astrada.transactions.listAll({ subaccountId: ID, expand: ['card', 'cardholder'], limit: 1 })) all.push(t);
  assert.equal(all.length, 2);
  assert.deepEqual(api().map((c) => c.url), [
    `https://api.sandbox.astrada.co/transactions?subaccountId=${ID}&expand=card%2Ccardholder&limit=1`,
    `https://api.sandbox.astrada.co/transactions?subaccountId=${ID}&expand=card%2Ccardholder&limit=1&cursor=c2`,
  ]);
});

test('an empty expand list sends no expand pair, and an item holding a comma is refused', async () => {
  const { astrada, api } = client(() => json({ id: ID }));
  await astrada.transactions.get(ID, { expand: [] });
  assert.equal(api()[0].url, `https://api.sandbox.astrada.co/transactions/${ID}`);
  await assert.rejects(
    astrada.transactions.get(ID, { expand: ['card,cardholder'] }),
    (e) => e instanceof RangeError && /expand item "card,cardholder" holds a comma/.test(e.message),
  );
  assert.equal(api().length, 1);
});

test('a list parameter not marked commaQuery is still sent as one pair per item', async () => {
  const { core: c, calls } = core(() => json({ id: ID }));
  const op = { ...OPERATIONS.GetTransaction, id: 'GetTransactionExploded', commaQuery: undefined };
  await c.call(op, [ID], { expand: ['card', 'cardholder'] });
  assert.equal(calls[0].url, `https://api.sandbox.astrada.co/transactions/${ID}?expand=card&expand=cardholder`);
  assert.deepEqual(OPERATIONS.GetTransaction.commaQuery, ['expand']);
});

// C1, paginate

test('C1: a cursor list page has items, hasMore, nextCursor and raw', async () => {
  const { astrada, api } = client((r) => {
    const cursor = new URL(r.url).searchParams.get('cursor');
    return json(cursor
      ? { _embedded: { subaccounts: [{ id: 'b' }] }, _links: { self: { href: '/subaccounts' } } }
      : { _embedded: { subaccounts: [{ id: 'a' }] }, _links: { self: { href: '/subaccounts' }, next: { href: '/subaccounts?cursor=c2&limit=1' } } });
  });
  const page = await astrada.subaccounts.list({ limit: 1 });
  assert.deepEqual(page.items, [{ id: 'a' }]);
  assert.equal(page.hasMore, true);
  assert.equal(page.nextCursor, 'c2');
  assert.ok(page.raw._links);
  const all = [];
  for await (const s of astrada.subaccounts.listAll({ limit: 1 })) all.push(s.id);
  assert.deepEqual(all, ['a', 'b']);
  assert.match(api()[2].url, /cursor=c2/);
});

test('C1: listAll asks for no page past maxItems (page boundary and 0), the client and paginate', async () => {
  const pageOf = (r) => {
    const cursor = new URL(r.url).searchParams.get('cursor');
    return json(cursor
      ? { _embedded: { subaccounts: [{ id: 'c' }, { id: 'd' }] }, _links: { self: { href: '/subaccounts' } } }
      : { _embedded: { subaccounts: [{ id: 'a' }, { id: 'b' }] }, _links: { self: { href: '/subaccounts' }, next: { href: '/subaccounts?cursor=c2&limit=2' } } });
  };
  const { astrada, api } = client(pageOf);
  const ids = [];
  for await (const s of astrada.subaccounts.listAll({ limit: 2 }, { maxItems: 2 })) ids.push(s.id);
  assert.deepEqual(ids, ['a', 'b']);
  assert.equal(api().length, 1, 'maxItems ended on the first page, so the second is never asked for');
  for await (const s of astrada.subaccounts.listAll({ limit: 2 }, { maxItems: 0 })) ids.push(s.id);
  assert.equal(api().length, 1, 'maxItems 0 asks for nothing');

  const second = client(pageOf);
  const viaPaginate = await sdk.listAll((p) => second.astrada.subaccounts.list(p), { limit: 2 }, { maxItems: 2 });
  assert.deepEqual(viaPaginate.map((s) => s.id), ['a', 'b']);
  assert.equal(second.api().length, 1, 'paginate stops on the page boundary too');
  const none = await sdk.listAll((p) => second.astrada.subaccounts.list(p), { limit: 2 }, { maxItems: 0 });
  assert.deepEqual(none, []);
  assert.equal(second.api().length, 1, 'paginate with maxItems 0 asks for nothing');
});

test('C1: an offset list reads its nextCursor as the offset', async () => {
  const { astrada, api } = client((r) => {
    const offset = Number(new URL(r.url).searchParams.get('offset') ?? 0);
    return json({ _embedded: { cards: offset < 2 ? [{ id: `c${offset}` }] : [] }, _links: { self: { href: '/cards' }, next: { href: `/cards?limit=1&offset=${offset + 1}` } }, totalItems: 2 });
  });
  const page = await astrada.cards.list({ limit: 1 });
  assert.equal(page.nextCursor, '1');
  const ids = [];
  for await (const c of astrada.cards.listAll({ limit: 1 })) ids.push(c.id);
  assert.deepEqual(ids, ['c0', 'c1']);
  assert.match(api().at(-1).url, /offset=2/);
});

test('C1: a Banking API list has the same page shape', async () => {
  const { astrada } = client((r) => json(new URL(r.url).searchParams.get('cursor')
    ? { items: [{ id: 'l2' }], pagination: { hasMore: false } }
    : { items: [{ id: 'l1' }], pagination: { hasMore: true, cursor: 'n' } }));
  const page = await astrada.bankLinks.list({ subaccountId: ID });
  assert.deepEqual([page.hasMore, page.nextCursor], [true, 'n']);
  const ids = [];
  for await (const l of astrada.bankLinks.listAll({ subaccountId: ID })) ids.push(l.id);
  assert.deepEqual(ids, ['l1', 'l2']);
});

test('paginate takes a method passed on its own, on the client and on the old API classes', async () => {
  const answer = () => json({ _embedded: { subaccounts: [{ id: 'a' }] }, _links: { self: { href: '/subaccounts' } } });
  const { astrada } = client(answer);
  const fromClient = [];
  for await (const s of sdk.paginate(astrada.subaccounts.list, { limit: 1 })) fromClient.push(s.id);
  assert.deepEqual(fromClient, ['a']);
  const { list } = astrada.subaccounts; // destructured: still bound
  assert.equal((await list()).items.length, 1);
  const configuration = new sdk.Configuration({ environment: 'sandbox', accessToken: 't', fetchApi: async () => answer() });
  const old = new sdk.SubaccountsApi(configuration);
  const fromOld = [];
  for await (const s of sdk.paginate(old.listSubaccounts, { limit: 1 })) fromOld.push(s.id);
  assert.deepEqual(fromOld, ['a']);
});

// C5, C6, C8, C10, E5, E7

test('C5: null stays null and JSON.stringify keeps the key', async () => {
  const { astrada } = client(() => json({ id: ID, bankAccountId: null, customerReferenceId: null }));
  const sub = await astrada.cardSubscriptions.get(ID);
  assert.equal(sub.bankAccountId, null);
  assert.match(JSON.stringify(sub), /"bankAccountId":null/);
});

test('C5: the old model readers keep null on a nullable field too', () => {
  const sub = sdk.CardSubscriptionFromJSON({ id: ID, bankAccountId: null, effectiveDate: '2026-01-01T00:00:00Z', expirationDate: '2027-01-01T00:00:00Z', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' });
  assert.equal(sub.bankAccountId, null);
  assert.equal(sub.networkBulkFeedId, undefined);
});

test('C6: a date-only field equals the wire string with TZ=America/Los_Angeles, in the client and the old readers', () => {
  const script = `
    const sdk = require(${JSON.stringify(require.resolve('../dist/index.js'))});
    const body = JSON.parse(require('fs').readFileSync(${JSON.stringify(new URL('./recorded/GET_transactions_id.200.json', import.meta.url).pathname)}, 'utf8')).body;
    const astrada = new sdk.Astrada({ environment: 'sandbox', accessToken: 't', fetchApi: async () => new Response(JSON.stringify(body), { status: 200 }) });
    astrada.transactions.get('x').then((t) => {
      const old = sdk.TransactionFromJSON(body);
      process.stdout.write(JSON.stringify([body.transactionOccurrenceDate, t.transactionOccurrenceDate, old.transactionOccurrenceDate]));
    });`;
  const out = JSON.parse(execFileSync(process.execPath, ['-e', script], { env: { ...process.env, TZ: 'America/Los_Angeles' }, encoding: 'utf8' }));
  assert.match(out[0], /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(out, [out[0], out[0], out[0]]);
});

test('C8: a string where an object is expected and an extra field are kept as sent', async () => {
  const body = { id: ID, _links: { self: '/transaction-messages/x' }, brandNewField: { a: 1 } };
  const { astrada } = client(() => json(body));
  const message = await astrada.transactionMessages.get(ID);
  assert.equal(message._links.self, '/transaction-messages/x');
  assert.deepEqual(message.brandNewField, { a: 1 });
});

test('C8: strict mode throws ResponseValidationError naming the field', async () => {
  // The real answer sends _links.self as a bare path, which strict mode reads as the link's href; a
  // number there is a shape error.
  const real = JSON.parse(readFileSync(new URL('./recorded/GET_transaction-messages_id.200.json', import.meta.url), 'utf8')).body;
  const body = { ...real, _links: { self: 42 } };
  const { astrada } = client(() => json(body), { strict: true });
  const error = await astrada.transactionMessages.get(ID).catch((e) => e);
  assert.ok(error instanceof sdk.ResponseValidationError, String(error));
  assert.equal(error.path, '$._links.self');
  assert.match(error.message, /\$\._links\.self is not an object/);
  assert.deepEqual(error.raw, body);
  // An extra field and a new enum value never throw, even in strict mode.
  const sub = JSON.parse(readFileSync(new URL('./recorded/GET_subaccounts_id.200.json', import.meta.url), 'utf8')).body;
  const { astrada: strict } = client(() => json({ ...sub, somethingNew: true }), { strict: true });
  assert.equal((await strict.subaccounts.get(ID)).somethingNew, true);
});

test('C8: strict mode names a missing required field and a null on a field that is not nullable', async () => {
  const tx = JSON.parse(readFileSync(new URL('./recorded/GET_transactions_id.200.json', import.meta.url), 'utf8')).body;
  const { transactionOccurrenceDate: _drop, ...missing } = tx;
  const { astrada } = client(() => json(missing), { strict: true });
  const error = await astrada.transactions.get(ID).catch((e) => e);
  assert.equal(error.path, '$.transactionOccurrenceDate');
  const { astrada: nulls } = client(() => json({ ...tx, id: null }), { strict: true });
  assert.equal((await nulls.transactions.get(ID).catch((e) => e)).path, '$.id');
});

test('C10: an enum value newer than the SDK is kept as sent', async () => {
  const { astrada } = client(() => json({ id: ID, status: 'BRAND_NEW', network: 'DISCOVER' }));
  const tx = await astrada.transactions.get(ID);
  assert.equal(tx.status, 'BRAND_NEW');
  assert.equal(tx.network, 'DISCOVER');
});

test('E7: a country outside the documented list is kept (DNK)', async () => {
  const card = JSON.parse(readFileSync(new URL('./recorded/GET_cards_id.200.json', import.meta.url), 'utf8')).body;
  const { astrada } = client(() => json({ ...card, country: 'DNK' }), { strict: true });
  assert.equal((await astrada.cards.get(ID)).country, 'DNK');
});

// E5: every recorded answer, through the client, serialises back to the wire JSON exactly.
const RECORDED_CALLS = {
  'GET_subaccounts.200.json': (a) => a.subaccounts.list({ limit: 2 }).then((p) => p.raw),
  'GET_subaccounts_id.200.json': (a) => a.subaccounts.get(ID),
  'GET_card-subscriptions.200.json': (a) => a.cardSubscriptions.list().then((p) => p.raw),
  'GET_cards_id.200.json': (a) => a.cards.get(ID),
  'POST_webhooks.201.json': (a) => a.webhooks.create({ url: 'https://example.com', eventTypes: ['transaction.created'], subaccountId: ID }),
  'GET_webhooks.200.json': (a) => a.webhooks.list().then((p) => p.raw),
  'GET_webhooks_id.200.json': (a) => a.webhooks.get(ID),
  'POST_enrollment-links.201.json': (a) => a.enrollmentLinks.create({ subaccountId: ID, kind: 'cardholder' }),
  'GET_enrollment-links_id.200.json': (a) => a.enrollmentLinks.get(ID),
  'POST_enrollment-links_id_revoke.200.json': (a) => a.enrollmentLinks.revoke(ID),
  'GET_transactions.200.json': (a) => a.transactions.list().then((p) => p.raw),
  'GET_transactions_id.200.json': (a) => a.transactions.get(ID),
  'GET_transaction-messages_id.200.json': (a) => a.transactionMessages.get(ID),
  'POST_simulate_transactions.202.json': (a) => a.sandbox.simulateTransaction({ cardId: ID, type: 'authorization', amount: 100 }),
  'GET_bank-links.200.json': (a) => a.bankLinks.list({ subaccountId: ID }).then((p) => p.raw),
};

test('E5: every success recording has a round-trip call', () => {
  const dir = new URL('./recorded/', import.meta.url);
  const successes = readdirSync(dir).filter((f) => f.endsWith('.json')).filter((f) => {
    const r = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
    return r.status < 300 && r.body !== null;
  });
  assert.deepEqual(successes.sort(), Object.keys(RECORDED_CALLS).sort());
});

for (const [name, call] of Object.entries(RECORDED_CALLS)) {
  test(`E5: ${name} parses and serialises back to the wire JSON`, async () => {
    const { status, body } = JSON.parse(readFileSync(new URL(`./recorded/${name}`, import.meta.url), 'utf8'));
    const { astrada } = client(() => json(body, status));
    const result = await call(astrada);
    // No allowlist: the client changes nothing.
    assert.equal(JSON.stringify(result), JSON.stringify(body));
  });
}

// C9 and the shared mock scenarios

test('scenario: 401 then 200 logs in again once and succeeds', async () => {
  let refused = false;
  const { astrada, calls } = client(() => {
    if (!refused) { refused = true; return json({ title: 'Unauthorized' }, 401); }
    return json({ id: ID });
  });
  assert.equal((await astrada.subaccounts.get(ID)).id, ID);
  assert.equal(calls.filter((c) => c.url.includes('/token')).length, 2);
});

test('scenario: 429 with Retry-After waits and retries a GET', async () => {
  let n = 0;
  const { astrada, api } = client(() => (n++ === 0 ? json({ title: 'Too Many Requests' }, 429, { 'Retry-After': '0' }) : json({ id: ID })));
  assert.equal((await astrada.subaccounts.get(ID)).id, ID);
  assert.equal(api().length, 2);
});

test('scenario: 429 that is not retried has retryAfterSeconds', async () => {
  const { astrada } = client(() => json({ title: 'Too Many Requests' }, 429, { 'Retry-After': '120' }));
  const error = await astrada.subaccounts.get(ID).catch((e) => e);
  assert.ok(error instanceof sdk.RateLimitError);
  assert.equal(error.retryAfterSeconds, 120);
});

test('scenario: 503 then 200 retries a GET', async () => {
  let n = 0;
  const { astrada, api } = client(() => (n++ === 0 ? json({ title: 'Unavailable' }, 503) : json({ id: ID })));
  assert.equal((await astrada.subaccounts.get(ID)).id, ID);
  assert.equal(api().length, 2);
});

// Creates that declare the Idempotency-Key header and creates that do not. Both are copies of
// CreateWebhook made up here, so these tests do not depend on which real creates declare the
// header in the API definition (api-spec #714 adds it to every public create).
const IDEMPOTENT_CREATE = { ...OPERATIONS.CreateWebhook, id: 'CreateWebhookIdempotent', idempotent: true };
const UNDECLARED_CREATE = { ...OPERATIONS.CreateWebhook, id: 'CreateWebhookUndeclared', idempotent: undefined };
const WEBHOOK = { url: 'https://example.com', eventTypes: ['transaction.created'], subaccountId: ID };

function core(answer) {
  const calls = [];
  const fetchApi = async (url, init) => { calls.push({ url: String(url), headers: init.headers }); return answer(calls.length); };
  const configuration = new sdk.Configuration({ environment: 'sandbox', accessToken: 't', fetchApi, retryDelayMs: 1 });
  return { core: new ClientCore(configuration), calls };
}

test('scenario: a create without an Idempotency-Key in its definition is never retried', async () => {
  const { core: c, calls } = core(() => json({ title: 'Unavailable' }, 503));
  const error = await c.call(UNDECLARED_CREATE, [], WEBHOOK).catch((e) => e);
  assert.ok(error instanceof sdk.ServerError);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers['Idempotency-Key'], undefined);
});

test('idempotency: a generated key is sent, and kept on the retry after a 503', async () => {
  const { core: c, calls } = core((n) => (n === 1 ? json({ title: 'Unavailable' }, 503) : json({ id: ID }, 201)));
  assert.equal((await c.call(IDEMPOTENT_CREATE, [], WEBHOOK)).id, ID);
  assert.equal(calls.length, 2);
  const key = calls[0].headers['Idempotency-Key'];
  assert.match(key, /^[0-9a-f-]{36}$/);
  assert.equal(calls[1].headers['Idempotency-Key'], key);
});

test('idempotency: the caller can pass the key', async () => {
  const { core: c, calls } = core(() => json({ id: ID }, 201));
  await c.call(IDEMPOTENT_CREATE, [], WEBHOOK, { idempotencyKey: 'order-42' });
  assert.equal(calls[0].headers['Idempotency-Key'], 'order-42');
});

test('idempotency: 409 IDEMPOTENCY_KEY_IN_FLIGHT is retried with backoff', async () => {
  const { core: c, calls } = core((n) => (n === 1 ? json({ title: 'Conflict', code: 'IDEMPOTENCY_KEY_IN_FLIGHT' }, 409) : json({ id: ID }, 201)));
  assert.equal((await c.call(IDEMPOTENT_CREATE, [], WEBHOOK)).id, ID);
  assert.equal(calls.length, 2);
});

test('idempotency: any other 409 is not retried', async () => {
  const { core: c, calls } = core(() => json({ title: 'Conflict', code: 'OTHER' }, 409));
  assert.ok((await c.call(IDEMPOTENT_CREATE, [], WEBHOOK).catch((e) => e)) instanceof sdk.ConflictError);
  assert.equal(calls.length, 1);
});

test('idempotency: 422 IDEMPOTENCY_KEY_REUSED is IdempotencyKeyReusedError and not retried', async () => {
  const { core: c, calls } = core(() => json({ title: 'Unprocessable', code: 'IDEMPOTENCY_KEY_REUSED' }, 422));
  const error = await c.call(IDEMPOTENT_CREATE, [], WEBHOOK).catch((e) => e);
  assert.ok(error instanceof sdk.IdempotencyKeyReusedError);
  assert.ok(error instanceof sdk.UnprocessableEntityError);
  assert.equal(calls.length, 1);
});

test('idempotency: Idempotent-Replayed is exposed through responseOf', async () => {
  const { core: c } = core(() => json({ id: ID }, 201, { 'Idempotent-Replayed': 'true' }));
  const created = await c.call(IDEMPOTENT_CREATE, [], WEBHOOK);
  assert.equal(sdk.responseOf(created).idempotentReplayed, true);
  assert.equal(sdk.responseOf(created).status, 201);
});

// The seven creates api-spec gives the Idempotency-Key header (a6ae43dc7a72), with the client call
// that sends each. Each is tested through ClientCore as a copy that declares the header, so the test
// holds before and after the generated SDK declares it; once OPERATIONS declares it, the real client
// call is tested too.
const KEYED_CREATES = [
  ['CreateEnrollmentLink', 'enrollmentLinks', 'create'],
  ['CreateTeamLink', 'enrollmentLinks', 'createTeamLink'],
  ['CreateNetworkBulkFeed', 'networkBulkFeeds', 'create'],
  ['CreateNetworkBulkEnrollment', 'networkBulkEnrollments', 'create'],
  ['CreateNetworkBulkConfirmation', 'networkBulkEnrollments', 'createConfirmation'],
  ['CreateSubaccount', 'subaccounts', 'create'],
  ['CreateWebhook', 'webhooks', 'create'],
];

/** The path arguments and a body with every required field, for a call of `op`. */
function argsFor(op) {
  const pathArgs = op.pathParams.map(() => ID);
  const required = op.requiredBody;
  if (!op.body) return { pathArgs, body: undefined };
  if (required && 'fields' in required) return { pathArgs, body: Object.fromEntries(required.fields.map((n) => [n, 'x'])) };
  if (required && 'discriminator' in required) {
    // One variant is enough here: these tests check the Idempotency-Key header and the retries, not
    // the body, so they do not cover every value of the discriminator.
    const [value, fields] = Object.entries(required.byValue)[0];
    return { pathArgs, body: { [required.discriminator]: value, ...Object.fromEntries(fields.map((n) => [n, 'x'])) } };
  }
  return { pathArgs, body: {} };
}

test('idempotency: each of the seven creates sends an Idempotency-Key and keeps it on the retry after a 503', async () => {
  const declared = Object.values(OPERATIONS).filter((op) => op.idempotent).map((op) => op.id);
  for (const id of declared) {
    assert.ok(KEYED_CREATES.some(([name]) => name === id), `${id} declares the Idempotency-Key header; add it to KEYED_CREATES`);
  }
  for (const [id, ns, method] of KEYED_CREATES) {
    const op = OPERATIONS[id];
    assert.ok(op, `${id} is not in OPERATIONS`);
    const { pathArgs, body } = argsFor(op);
    const { core: c, calls } = core((n) => (n === 1 ? json({ title: 'Unavailable' }, 503) : json({ id: ID }, 201)));
    assert.equal((await c.call({ ...op, idempotent: true }, pathArgs, body)).id, ID, id);
    assert.equal(calls.length, 2, id);
    const key = calls[0].headers['Idempotency-Key'];
    assert.match(key, /^[0-9a-f-]{36}$/, id);
    assert.equal(calls[1].headers['Idempotency-Key'], key, id);

    if (!op.idempotent) continue;
    let n = 0;
    const { astrada, api } = client(() => (n++ === 0 ? json({ title: 'Unavailable' }, 503) : json({ id: ID }, 201)));
    const args = body === undefined ? pathArgs : [...pathArgs, body];
    assert.equal((await astrada[ns][method](...args)).id, ID, `astrada.${ns}.${method}`);
    const sent = api();
    assert.equal(sent.length, 2, `astrada.${ns}.${method}`);
    assert.match(sent[0].headers['Idempotency-Key'], /^[0-9a-f-]{36}$/, `astrada.${ns}.${method}`);
    assert.equal(sent[1].headers['Idempotency-Key'], sent[0].headers['Idempotency-Key'], `astrada.${ns}.${method}`);
  }
});

test('idempotency: 409 IDEMPOTENCY_KEY_IN_FLIGHT is retried under the same key, then is a ConflictError when the retries run out', async () => {
  const { core: c, calls } = core(() => json({ title: 'Conflict', code: 'IDEMPOTENCY_KEY_IN_FLIGHT' }, 409));
  const error = await c.call(IDEMPOTENT_CREATE, [], WEBHOOK, { idempotencyKey: 'order-7' }).catch((e) => e);
  assert.ok(error instanceof sdk.ConflictError);
  assert.equal(error.status, 409);
  assert.equal(error.code, sdk.IDEMPOTENCY_KEY_IN_FLIGHT);
  assert.equal(calls.length, 1 + sdk.DEFAULT_MAX_RETRIES);
  assert.deepEqual(calls.map((call) => call.headers['Idempotency-Key']), Array(calls.length).fill('order-7'));

  const generated = core(() => json({ title: 'Conflict', code: 'IDEMPOTENCY_KEY_IN_FLIGHT' }, 409));
  assert.ok((await generated.core.call(IDEMPOTENT_CREATE, [], WEBHOOK).catch((e) => e)) instanceof sdk.ConflictError);
  const keys = new Set(generated.calls.map((call) => call.headers['Idempotency-Key']));
  assert.equal(generated.calls.length, 1 + sdk.DEFAULT_MAX_RETRIES);
  assert.equal(keys.size, 1);
});

// Errors (C14 names), C13

test('C14: errors carry the shared names and fields', async () => {
  const { astrada } = client(() => json({ title: 'Bad Request', detail: 'no', errorCode: 'X', errors: [{ instance: '/url', detail: 'bad' }] }, 400));
  const error = await astrada.subaccounts.get(ID).catch((e) => e);
  assert.ok(error instanceof sdk.BadRequestError);
  assert.ok(error instanceof sdk.ValidationError); // the deprecated parent still matches
  assert.ok(error instanceof sdk.AstradaError);
  assert.deepEqual([error.status, error.code, error.title, error.detail], [400, 'X', 'Bad Request', 'no']);
  assert.equal(error.items[0].instance, '/url');
  assert.equal(error.raw.errorCode, 'X');
  for (const [status, Type] of [[401, sdk.UnauthorizedError], [403, sdk.ForbiddenError], [404, sdk.NotFoundError], [409, sdk.ConflictError], [422, sdk.UnprocessableEntityError], [500, sdk.ServerError]]) {
    const { astrada: a } = client(() => json({ title: 't' }, status), { maxRetries: 0, accessToken: 'static' });
    const e = await a.subaccounts.get(ID).catch((x) => x);
    assert.ok(e instanceof Type, `${status}: ${e && e.name}`);
  }
  assert.equal(sdk.PermissionDeniedError, sdk.ForbiddenError);
  assert.equal(sdk.InternalServerError, sdk.ServerError);
  assert.equal(sdk.FetchError, sdk.AstradaConnectionError);
  assert.equal(sdk.TimeoutError, sdk.AstradaTimeoutError);
});

test('C13: every request says astrada-typescript/<version> in User-Agent', async () => {
  const { astrada, calls } = client(() => json({ id: ID }));
  await astrada.subaccounts.get(ID);
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(sdk.VERSION, pkg.version);
  for (const c of calls) assert.equal(c.headers['User-Agent'], `astrada-typescript/${pkg.version}`);
  // The old API classes send it too.
  let seen;
  const configuration = new sdk.Configuration({ environment: 'sandbox', accessToken: 't', fetchApi: async (_u, init) => { seen = init.headers; return json({ id: ID }); } });
  await new sdk.SubaccountsApi(configuration).getSubaccount({ subaccountId: ID });
  assert.equal(seen['User-Agent'], `astrada-typescript/${pkg.version}`);
});

test('E16: instanceof works across the CommonJS and ES module builds', async () => {
  const esm = await import('../dist/esm/index.js');
  assert.notEqual(esm.NotFoundError, sdk.NotFoundError);
  const fromEsm = new esm.NotFoundError(new Response(null, { status: 404 }));
  assert.ok(fromEsm instanceof sdk.NotFoundError);
  assert.ok(fromEsm instanceof sdk.ResponseError);
  assert.ok(!(fromEsm instanceof sdk.ConflictError));
  assert.ok(new sdk.ServerError(new Response(null, { status: 500 })) instanceof esm.AstradaError);
  assert.ok(!(new Error('x') instanceof sdk.AstradaError));
});

test('E16: networkOf gives one spelling', () => {
  assert.equal(sdk.networkOf('MASTERCARD'), sdk.networkOf('mastercard'));
  assert.equal(sdk.networkOf('AMERICAN_EXPRESS'), 'amex');
  assert.equal(sdk.networkOf(null), null);
});

test('C7: minor and major units', () => {
  assert.equal(sdk.toMinorUnits(45, 'USD'), 4500);
  assert.equal(sdk.toMinorUnits(0.1 + 0.2, 'USD'), 30);
  assert.equal(sdk.toMinorUnits(-12.345, 'EUR'), -1235);
  assert.equal(sdk.toMinorUnits(1500, 'JPY'), 1500);
  assert.equal(sdk.toMinorUnits(1.234, 'KWD'), 1234);
  assert.equal(sdk.fromMinorUnits(4500, 'usd'), 45);
  assert.throws(() => sdk.toMinorUnits(1, 'US'), RangeError);
});

test('sandbox calls on a production client throw SandboxOnlyError before any request', async () => {
  const calls = [];
  const astrada = new sdk.Astrada({ environment: 'production', accessToken: 't', fetchApi: async (u) => { calls.push(u); return json({}); } });
  await assert.rejects(astrada.sandbox.deleteSubaccount(ID), sdk.SandboxOnlyError);
  await assert.rejects(astrada.sandbox.simulateBulkFeedFile({ type: 'VCF', networkBulkFeedId: ID }), sdk.SandboxOnlyError);
  assert.equal(calls.length, 0);
});

// Webhooks: C11, C12, signTestWebhook

const transaction = JSON.parse(readFileSync(new URL('./recorded/GET_transactions_id.200.json', import.meta.url), 'utf8')).body;

test('signTestWebhook signs a body that verifyWebhook and constructWebhookEvent accept', () => {
  const body = JSON.stringify(transaction);
  const headers = testing.signTestWebhook(SECRET, body, { type: 'transaction.created' });
  assert.deepEqual(sdk.verifyWebhook(body, headers, SECRET), transaction);
  assert.equal(sdk.constructWebhookEvent(body, headers, SECRET).type, 'transaction.created');
  assert.throws(() => sdk.verifyWebhook(body, headers, 'whsec_b3RoZXI='), sdk.WebhookVerificationError);
  assert.equal(sdk.signTestWebhook, testing.signTestWebhook);
});

test('C12: webhooks.on dispatches each event type to its handler, with data as sent', async () => {
  const { astrada } = client(() => json({}), { webhookSecret: SECRET });
  const seen = [];
  astrada.webhooks
    .on('transaction.created', (e) => seen.push(['created', e.data.id]))
    .on('transaction.updated', (e) => seen.push(['updated', e.data.id]))
    .on('*', (e) => seen.push(['any', e.type]));
  const deliveries = [
    ['transaction.created', transaction],
    ['transaction.updated', transaction],
    ['cardholder.updated', { _links: { self: { href: `/cards/${ID}/cardholder` } }, cardId: ID }],
    ['something.new', { id: 'n1' }], // a type newer than this SDK, with a body it does not know
  ];
  for (const [type, data] of deliveries) {
    const body = JSON.stringify(data);
    const event = await astrada.webhooks.handle(body, testing.signTestWebhook(SECRET, body, { type }));
    assert.equal(event.type, type);
    assert.deepEqual(event.data, data);
  }
  assert.deepEqual(seen, [
    ['created', transaction.id], ['any', 'transaction.created'],
    ['updated', transaction.id], ['any', 'transaction.updated'],
    ['any', 'cardholder.updated'], ['any', 'something.new'],
  ]);
});

test('webhooks: a signed body under another event type is refused (the header is not signed)', async () => {
  const { astrada } = client(() => json({}), { webhookSecret: SECRET });
  const reached = [];
  astrada.webhooks.on('cardholder.updated', () => reached.push('cardholder')).on('*', (e) => reached.push(e.type));
  // A captured transaction delivery sent again under cardholder.updated, and under a bank event.
  const body = JSON.stringify(transaction);
  for (const type of ['cardholder.updated', 'banktransaction.deleted']) {
    const forged = testing.signTestWebhook(SECRET, body, { type });
    await assert.rejects(astrada.webhooks.handle(body, forged), (e) => e instanceof sdk.WebhookEventTypeMismatchError
      && e instanceof sdk.WebhookVerificationError
      && e.message.includes(`header says ${type} but the signed body is transaction.created or transaction.updated`));
    assert.throws(() => sdk.constructWebhookEvent(body, forged, SECRET), sdk.WebhookEventTypeMismatchError);
  }
  assert.deepEqual(reached, []);
  // A body this SDK does not recognise is refused under a known type, and kept under a newer one.
  const odd = JSON.stringify({ id: 'x' });
  assert.throws(() => astrada.webhooks.verify(odd, testing.signTestWebhook(SECRET, odd, { type: 'transaction.created' })), sdk.WebhookEventTypeMismatchError);
  assert.equal(astrada.webhooks.verify(odd, testing.signTestWebhook(SECRET, odd, { type: 'something.new' })).type, 'something.new');
  // Limit: created and updated of one resource have the same body, so the header picks between them.
  assert.equal(astrada.webhooks.verify(body, testing.signTestWebhook(SECRET, body, { type: 'transaction.updated' })).type, 'transaction.updated');
});

test('webhooks: a kept delivery replays with handle and a toleranceSeconds that covers its age (README)', async () => {
  const { astrada } = client(() => json({}), { webhookSecret: SECRET });
  const reached = [];
  astrada.webhooks.on('transaction.created', (e) => reached.push(e.data.id));
  const body = JSON.stringify(transaction);
  const kept = testing.signTestWebhook(SECRET, body, { type: 'transaction.created', timestamp: new Date(Date.now() - 3 * 86400_000) });
  await assert.rejects(astrada.webhooks.handle(body, kept), sdk.WebhookVerificationError);
  await astrada.webhooks.handle(body, kept, undefined, { toleranceSeconds: 7 * 86400 });
  assert.deepEqual(reached, [transaction.id]);
});

test('webhooks: a deleted bank transaction or match sent again under its created type is refused', async () => {
  const { astrada } = client(() => json({}), { webhookSecret: SECRET });
  const reached = [];
  astrada.webhooks.on('*', (e) => reached.push(e.type));
  const sign = (body, type) => [JSON.stringify(body), testing.signTestWebhook(SECRET, JSON.stringify(body), { type })];
  // The Event Types page's deleted bodies, each with the created sibling's fields added too.
  const bankDeleted = { id: 'b1', bankAccountId: 'a1', deletedAt: '2026-07-11T04:52:10.000Z', reason: 'provider_removed', amount: 42.5 };
  const matchDeleted = { matchId: 'm1', bankTransactionId: 'b1', cardTransactionId: 'c1', reason: 'rematch_superseded', confidence: 'HIGH' };
  for (const [body, created, deleted] of [[bankDeleted, 'banktransaction.created', 'banktransaction.deleted'], [matchDeleted, 'transaction.match.created', 'transaction.match.deleted']]) {
    await assert.rejects(astrada.webhooks.handle(...sign(body, created)), (e) => e instanceof sdk.WebhookEventTypeMismatchError && e.message.includes(`header says ${created}`));
    assert.throws(() => sdk.constructWebhookEvent(...sign(body, created), SECRET), sdk.WebhookEventTypeMismatchError);
    assert.equal((await astrada.webhooks.handle(...sign(body, deleted))).type, deleted);
  }
  assert.deepEqual(reached, ['banktransaction.deleted', 'transaction.match.deleted']);
  // The created bodies still fit their own type, and not the deleted one.
  const bankCreated = { id: 'b1', bankAccountId: 'a1', amount: 42.5, currency: 'USD', date: '2025-10-15' };
  const matchCreated = { matchId: 'm1', confidence: 'HIGH', score: 0.88, reasons: [{ type: 'Amount', score: 1 }], matches: [{ id: 'b1' }] };
  assert.equal(astrada.webhooks.verify(...sign(bankCreated, 'banktransaction.created')).type, 'banktransaction.created');
  assert.equal(astrada.webhooks.verify(...sign(matchCreated, 'transaction.match.created')).type, 'transaction.match.created');
  assert.throws(() => astrada.webhooks.verify(...sign(bankCreated, 'banktransaction.deleted')), sdk.WebhookEventTypeMismatchError);
  assert.throws(() => astrada.webhooks.verify(...sign(matchCreated, 'transaction.match.deleted')), sdk.WebhookEventTypeMismatchError);
  // deletedAt and reason count only with a value (the same in the three SDKs): a null one is absent.
  assert.equal(astrada.webhooks.verify(...sign({ ...bankCreated, deletedAt: null }, 'banktransaction.created')).type, 'banktransaction.created');
  assert.equal(astrada.webhooks.verify(...sign({ ...matchCreated, reason: null }, 'transaction.match.created')).type, 'transaction.match.created');
});

// The producer (service-banking 9246d134, webhook.service.ts) never puts a top-level reason on a
// created match (:424-452) and always gives a deleted one a value (:331, :351), so on the created type
// a null reason says nothing and counts as absent. The deleted type keeps key presence (matchId,
// bankTransactionId, reason). The same rule in the three SDKs.
test('webhooks: a null top-level reason counts as absent on transaction.match.created; .deleted needs the key', () => {
  const { astrada } = client(() => json({}), { webhookSecret: SECRET });
  const verify = (body, type) => astrada.webhooks.verify(JSON.stringify(body), testing.signTestWebhook(SECRET, JSON.stringify(body), { type }));
  const refused = (body, type) => assert.throws(() => verify(body, type), sdk.WebhookEventTypeMismatchError, `${JSON.stringify(body)} under ${type}`);
  const created = { matchId: 'm1', confidence: 'HIGH', score: 0.88, reasons: [], matches: [{ id: 'b1' }] };
  const deleted = { matchId: 'm1', bankTransactionId: 'b1', cardTransactionId: 'c1', reason: 'bank_transaction_retired' };
  assert.equal(verify({ ...created, reason: null }, 'transaction.match.created').type, 'transaction.match.created');
  refused({ ...created, reason: 'rematch_superseded' }, 'transaction.match.created');
  // A deleted match needs the reason key, whatever its value.
  assert.equal(verify({ ...deleted, reason: null }, 'transaction.match.deleted').type, 'transaction.match.deleted');
  const { reason: _r, ...noReason } = deleted;
  refused(noReason, 'transaction.match.deleted');
  // matchId, confidence and "reason": null fit neither rule: no matches (always on a created match,
  // :440) and no bankTransactionId (always on a deleted one, :349). The producer cannot send it, so
  // it is refused under both types (kept and answered 2xx, as for any mismatch).
  const neither = { matchId: 'm1', confidence: 'HIGH', reason: null };
  refused(neither, 'transaction.match.created');
  refused(neither, 'transaction.match.deleted');
  const { eventTypesOfBody } = require('../dist/webhook-body-type.js');
  assert.equal(eventTypesOfBody(neither), undefined);
  assert.deepEqual(eventTypesOfBody({ ...created, reason: null }), ['transaction.match.created']);
  // matchId, matches, bankTransactionId and "reason": null fit both rules: the deleted keys are all
  // there and the created rule reads the null reason as absent. The producer cannot send it (a
  // created match has no bankTransactionId or reason key, a deleted one no matches and always a
  // reason value), so it passes under either header; eventTypesOfBody names the deleted type, the
  // first rule in BY_FIELDS that fits. Pinned so a change to either rule shows here.
  const both = { ...created, bankTransactionId: 'b1', reason: null };
  assert.deepEqual(eventTypesOfBody(both), ['transaction.match.deleted']);
  assert.equal(verify(both, 'transaction.match.created').type, 'transaction.match.created');
  assert.equal(verify(both, 'transaction.match.deleted').type, 'transaction.match.deleted');
});

test('webhooks: transaction.match.deleted needs matchId, bankTransactionId and reason (the producer sends all three)', () => {
  const { astrada } = client(() => json({}), { webhookSecret: SECRET });
  // The docs no longer describe this event (it is still sent); the body the Event Types page showed
  // until api-spec #713, the producer's shape (webhook.service.ts:348-351).
  const documented = {
    matchId: 'b1c2d3e4-f5a6-7b8c-9d0e-1f2a3b4c5d6e',
    bankTransactionId: '7f2a9c4e-3b1d-4e8f-a5c7-6d0e2f9b8a3c',
    cardTransactionId: '9c8b7a6d-5e4f-3c2b-1a0d-9e8f7c6b5a4d',
    reason: 'rematch_superseded',
  };
  const verify = (body) => astrada.webhooks.verify(JSON.stringify(body), testing.signTestWebhook(SECRET, JSON.stringify(body), { type: 'transaction.match.deleted' }));
  assert.equal(verify(documented).type, 'transaction.match.deleted');
  for (const field of ['matchId', 'bankTransactionId', 'reason']) {
    const { [field]: _dropped, ...without } = documented;
    assert.throws(() => verify(without), sdk.WebhookEventTypeMismatchError, `a body without ${field}`);
  }
});

test('webhooks: every whole docs sample fits its own event type and no other resource\'s', () => {
  const samples = JSON.parse(readFileSync(new URL('./webhook-samples.json', import.meta.url), 'utf8')).filter((s) => !s.abridged);
  const { astrada } = client(() => json({}), { webhookSecret: SECRET });
  for (const sample of samples) {
    const body = JSON.stringify(sample.body);
    const { 'webhook-event-type': _t, ...headers } = testing.signTestWebhook(SECRET, body, { type: sample.event });
    const family = eventTypesOfBody(sample.body);
    assert.ok(family && family.includes(sample.event), `${sample.event} body read as ${family}`);
    for (const other of [...RECOGNISED_EVENT_TYPES].filter((t) => !family.includes(t))) {
      assert.throws(() => astrada.webhooks.verify(body, { ...headers, 'webhook-event-type': other }), sdk.WebhookVerificationError, `${sample.event} as ${other}`);
    }
    assert.equal(astrada.webhooks.verify(body, { ...headers, 'webhook-event-type': sample.event }).type, sample.event);
  }
});

test('C11: a missing field is named, by constructWebhookEvent and by the strict client', async () => {
  const { transactionOccurrenceDate: _drop, ...body } = transaction;
  const text = JSON.stringify(body);
  const headers = testing.signTestWebhook(SECRET, text, { type: 'transaction.created' });
  assert.throws(() => sdk.constructWebhookEvent(text, headers, SECRET), /\$\.transactionOccurrenceDate/);
  const { astrada } = client(() => json({}), { webhookSecret: SECRET, strict: true });
  assert.throws(() => astrada.webhooks.verify(text, headers), (e) => e instanceof sdk.WebhookPayloadError && /\$\.transactionOccurrenceDate/.test(e.message));
  // Without strict mode the body is handed over as sent.
  const { astrada: loose } = client(() => json({}), { webhookSecret: SECRET });
  assert.equal(loose.webhooks.verify(text, headers).data.transactionOccurrenceDate, undefined);
});

// Correlation and request ids (sdk-2.1 PLAN "Correlation and request ids")

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test('ids: every call sends a new x-correlation-id (client and 2.x classes)', async () => {
  const { astrada, api } = client(() => json({ id: ID }));
  await astrada.subaccounts.get(ID);
  await astrada.subaccounts.get(ID);
  const [first, second] = api().map((c) => c.headers['x-correlation-id']);
  assert.match(first, UUID);
  assert.match(second, UUID);
  assert.notEqual(first, second);
  let seen;
  const configuration = new sdk.Configuration({ environment: 'sandbox', accessToken: 't', fetchApi: async (_u, init) => { seen = init.headers; return json({ id: ID }); } });
  await new sdk.SubaccountsApi(configuration).getSubaccount({ subaccountId: ID });
  assert.match(seen['x-correlation-id'], UUID);
});

test('ids: a retried call sends the same correlation id (503 retry and the 401 re-login)', async () => {
  const answers = [json({ title: 'Unavailable' }, 503), json({ title: 'Unauthorized' }, 401), json({ id: ID })];
  const { astrada, api } = client(() => answers.shift());
  await astrada.subaccounts.get(ID);
  const ids = api().map((c) => c.headers['x-correlation-id']);
  assert.equal(ids.length, 3);
  assert.equal(new Set(ids).size, 1);
});

test('ids: an idempotent create keeps its correlation id across retries', async () => {
  const { core: c, calls } = core((n) => (n === 1 ? json({ title: 'Conflict', code: 'IDEMPOTENCY_KEY_IN_FLIGHT' }, 409) : json({ id: ID }, 201)));
  await c.call(IDEMPOTENT_CREATE, [], WEBHOOK);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].headers['x-correlation-id'], calls[1].headers['x-correlation-id']);
});

test("ids: the caller's correlationId is sent", async () => {
  const { astrada, api } = client(() => json({ id: ID }));
  await astrada.subaccounts.get(ID, { correlationId: 'order-42-trace' });
  assert.equal(api()[0].headers['x-correlation-id'], 'order-42-trace');
  await assert.rejects(astrada.subaccounts.get(ID, { correlationId: ' ' }), RangeError);
});

test('ids: an error carries the correlation id and the request id, and its message ends with both', async () => {
  const { astrada, api } = client(() => json({ title: 'Not Found', detail: 'No subaccount' }, 404, { 'x-amzn-requestid': 'a1b2c3d4-gateway' }));
  const error = await astrada.subaccounts.get(ID, { correlationId: 'trace-7' }).catch((e) => e);
  assert.ok(error instanceof sdk.NotFoundError);
  assert.equal(error.correlationId, 'trace-7');
  assert.equal(error.requestId, 'a1b2c3d4-gateway');
  assert.match(error.message, /Request id: a1b2c3d4-gateway \(correlation id trace-7\)$/);
  assert.equal(api()[0].headers['x-correlation-id'], 'trace-7');
  // The 2.x classes set them too.
  const configuration = new sdk.Configuration({ environment: 'sandbox', accessToken: 't', fetchApi: async () => json({ title: 'Conflict' }, 409, { 'x-amzn-requestid': 'r-9' }) });
  const old = await new sdk.SubaccountsApi(configuration).getSubaccount({ subaccountId: ID }).catch((e) => e);
  assert.equal(old.requestId, 'r-9');
  assert.match(old.correlationId, UUID);
  assert.ok(old.message.endsWith(`Request id: r-9 (correlation id ${old.correlationId})`), old.message);
});

test('ids: errors without an answer, and strict-mode errors, carry the ids too', async () => {
  const { astrada } = client(() => { throw new TypeError('connection reset'); }, { maxRetries: 0 });
  const down = await astrada.subaccounts.get(ID, { correlationId: 'c-1' }).catch((e) => e);
  assert.ok(down instanceof sdk.AstradaConnectionError);
  assert.equal(down.correlationId, 'c-1');
  assert.equal(down.requestId, undefined);
  assert.match(down.message, /Request id: none \(correlation id c-1\)$/);
  const { astrada: strict } = client(() => json({ id: null }, 200, { 'x-amzn-requestid': 'r-strict' }), { strict: true });
  const invalid = await strict.transactions.get(ID, {}, { correlationId: 'c-2' }).catch((e) => e);
  assert.ok(invalid instanceof sdk.ResponseValidationError);
  assert.equal(invalid.requestId, 'r-strict');
  assert.match(invalid.message, /Request id: r-strict \(correlation id c-2\)$/);
});

// Review Bot on #167 (2026-12-01)

test('idempotency: a key on an operation that does not declare the header throws instead of being dropped', async () => {
  const { core: c, calls } = core(() => json({ id: ID }, 201));
  await assert.rejects(c.call(UNDECLARED_CREATE, [], WEBHOOK, { idempotencyKey: 'order-1' }), /CreateWebhookUndeclared does not take an Idempotency-Key/);
  await assert.rejects(c.call(UNDECLARED_CREATE, [], WEBHOOK, { headers: { 'idempotency-key': 'order-1' } }), RangeError);
  assert.equal(calls.length, 0);
});

test('idempotency: one Idempotency-Key header whatever the casing; idempotencyKey wins over a header', async () => {
  const { core: c, calls } = core(() => json({ id: ID }, 201));
  await c.call(IDEMPOTENT_CREATE, [], WEBHOOK, { idempotencyKey: 'from-option', headers: { 'idempotency-key': 'from-header', 'IDEMPOTENCY-KEY': 'other' } });
  await c.call(IDEMPOTENT_CREATE, [], WEBHOOK, { headers: { 'idempotency-key': 'from-header' } });
  for (const [call, expected] of [[calls[0], 'from-option'], [calls[1], 'from-header']]) {
    const keys = Object.keys(call.headers).filter((name) => name.toLowerCase() === 'idempotency-key');
    assert.deepEqual(keys, ['Idempotency-Key']);
    assert.equal(call.headers['Idempotency-Key'], expected);
  }
});

test('idempotency: a 409 other than IDEMPOTENCY_KEY_IN_FLIGHT is a ConflictError with its body', async () => {
  const { core: c, calls } = core(() => json({ title: 'Conflict', detail: 'exists', code: 'WEBHOOK_EXISTS' }, 409));
  const error = await c.call(IDEMPOTENT_CREATE, [], WEBHOOK).catch((e) => e);
  assert.ok(error instanceof sdk.ConflictError);
  assert.deepEqual([error.code, error.detail], ['WEBHOOK_EXISTS', 'exists']);
  assert.equal(calls.length, 1);
});

test('pages: an empty cursor in the next link means no next page (client and paginate)', async () => {
  const answer = () => json({ _embedded: { subaccounts: [{ id: 'a' }] }, _links: { self: { href: '/subaccounts' }, next: { href: '/subaccounts?cursor=&limit=1' } } });
  const { astrada, api } = client(answer);
  const page = await astrada.subaccounts.list({ limit: 1 });
  assert.deepEqual([page.hasMore, page.nextCursor], [false, undefined]);
  const all = [];
  for await (const s of astrada.subaccounts.listAll({ limit: 1 })) all.push(s.id);
  assert.deepEqual(all, ['a']);
  const configuration = new sdk.Configuration({ environment: 'sandbox', accessToken: 't', fetchApi: async () => answer() });
  const old = [];
  for await (const s of sdk.paginate(new sdk.SubaccountsApi(configuration).listSubaccounts, { limit: 1 })) old.push(s.id);
  assert.deepEqual(old, ['a']);
  assert.equal(api().length, 2);
});

test('webhooks: a body with eventType (api-spec #715) is dispatched on it; a header that disagrees is refused', async () => {
  const { astrada } = client(() => json({}), { webhookSecret: SECRET });
  const seen = [];
  astrada.webhooks.on('transaction.updated', (e) => seen.push(['updated', e.data.id])).on('transaction.created', (e) => seen.push(['created', e.data.id]));
  const body = JSON.stringify({ ...transaction, eventType: 'transaction.updated' });
  // The signed eventType wins over a missing header, and agrees with a matching one.
  const { 'webhook-event-type': _t, ...noHeader } = testing.signTestWebhook(SECRET, body, { type: 'transaction.updated' });
  assert.equal((await astrada.webhooks.handle(body, noHeader)).type, 'transaction.updated');
  assert.equal((await astrada.webhooks.handle(body, testing.signTestWebhook(SECRET, body, { type: 'transaction.updated' }))).type, 'transaction.updated');
  // A header naming another type, even of the same resource, is refused.
  for (const type of ['transaction.created', 'cardholder.updated']) {
    const forged = testing.signTestWebhook(SECRET, body, { type });
    await assert.rejects(astrada.webhooks.handle(body, forged), (e) => e instanceof sdk.WebhookEventTypeMismatchError
      && e.message.includes(`header says ${type} but the signed body's eventType is transaction.updated`));
    assert.throws(() => sdk.constructWebhookEvent(body, forged, SECRET), sdk.WebhookEventTypeMismatchError);
  }
  assert.deepEqual(seen, [['updated', transaction.id], ['updated', transaction.id]]);
  // Without eventType the shape check stays: a header is needed, and the body must fit it.
  const plain = JSON.stringify(transaction);
  const { 'webhook-event-type': _p, ...plainNoHeader } = testing.signTestWebhook(SECRET, plain, { type: 'transaction.created' });
  assert.throws(() => astrada.webhooks.verify(plain, plainNoHeader), (e) => e instanceof sdk.WebhookVerificationError && /Missing webhook-event-type header/.test(e.message));
  assert.throws(() => astrada.webhooks.verify(plain, testing.signTestWebhook(SECRET, plain, { type: 'cardholder.updated' })), sdk.WebhookEventTypeMismatchError);
});

test('ids: errors raised before sending carry no request or correlation id', async () => {
  const { astrada, api } = client(() => json({ id: ID }, 201));
  const { core: c, calls } = core(() => json({ id: ID }, 201));
  const key = await c.call(UNDECLARED_CREATE, [], WEBHOOK, { idempotencyKey: 'order-1' }).catch((e) => e);
  assert.ok(key instanceof RangeError);
  assert.equal(key.correlationId, undefined);
  assert.equal(calls.length, 0);
  assert.doesNotMatch(key.message, /Request id|correlation id/);
  const required = await astrada.subaccounts.get('').catch((e) => e);
  assert.ok(required instanceof sdk.RequiredError);
  assert.equal(required.correlationId, undefined);
  assert.doesNotMatch(required.message, /Request id/);
  const production = new sdk.Astrada({ environment: 'production', accessToken: 't', fetchApi: async () => json({}) });
  const sandboxOnly = await production.sandbox.deleteSubaccount(ID).catch((e) => e);
  assert.ok(sandboxOnly instanceof sdk.SandboxOnlyError);
  assert.equal(sandboxOnly.correlationId, undefined);
  assert.doesNotMatch(sandboxOnly.message, /Request id/);
  assert.equal(api().length, 0);
});

// Review Bot on #167 (2026-12-01 02:09): the shape check rule shared with Python and Java.
test('webhooks: the shape check never refuses an extra field, reads an absolute self href, and passes newer types', () => {
  const { astrada } = client(() => json({}), { webhookSecret: SECRET });
  const verify = (data, type) => {
    const body = JSON.stringify(data);
    return astrada.webhooks.verify(body, testing.signTestWebhook(SECRET, body, { type }));
  };
  // An extra field, even one another event has (deletedAt: null on a created bank transaction).
  const created = { id: 'bt1', bankAccountId: 'ba1', date: '2026-11-30', amount: 12.5, currency: 'USD', deletedAt: null, somethingNew: 1 };
  assert.equal(verify(created, 'banktransaction.created').type, 'banktransaction.created');
  assert.equal(verify({ ...transaction, brandNewField: true }, 'transaction.updated').type, 'transaction.updated');
  // An absolute self href: only the path is compared.
  const absolute = { ...transaction, _links: { ...transaction._links, self: { href: `https://api.astrada.co/transactions/${transaction.id}` } } };
  assert.equal(verify(absolute, 'transaction.created').type, 'transaction.created');
  assert.throws(() => verify(absolute, 'cardholder.updated'), sdk.WebhookEventTypeMismatchError);
  // A type newer than the SDK passes whatever its body, even a body the SDK recognises.
  assert.equal(verify(transaction, 'transaction.deleted').type, 'transaction.deleted');
  assert.equal(verify({ id: 'x' }, 'cardsubscription.deleted').type, 'cardsubscription.deleted');
  // A bank event body under another bank event is refused: a created body, even one carrying
  // "deletedAt": null, does not pass as a deletion (the guard reads deletedAt by value both ways).
  assert.throws(() => verify(created, 'banktransaction.deleted'), sdk.WebhookEventTypeMismatchError);
  const { deletedAt: _d, ...plainCreated } = created;
  assert.throws(() => verify(plainCreated, 'banktransaction.deleted'), sdk.WebhookEventTypeMismatchError);
  // With the body's eventType the shape check is not used at all.
  assert.equal(verify({ eventType: 'cardholder.updated', ...transaction }, 'cardholder.updated').type, 'cardholder.updated');
});

test('idempotency: an empty Idempotency-Key header counts as not given', async () => {
  const { core: c, calls } = core(() => json({ id: ID }, 201));
  await c.call(UNDECLARED_CREATE, [], WEBHOOK, { headers: { 'Idempotency-Key': '' } });
  assert.equal(calls.length, 1);
  assert.equal(Object.keys(calls[0].headers).some((name) => name.toLowerCase() === 'idempotency-key'), false);
});

// The shape rules follow what the producer always sets (src/webhook-body-type.ts cites each line),
// key for key the same as the Python and Java SDKs; a key counts when present, null included.
test('webhooks: shape rules follow the producer and the other SDKs', () => {
  const { astrada } = client(() => json({}), { webhookSecret: SECRET });
  const fits = (data, type) => {
    const body = JSON.stringify(data);
    try { return astrada.webhooks.verify(body, testing.signTestWebhook(SECRET, body, { type })).type === type; } catch (e) {
      if (e instanceof sdk.WebhookEventTypeMismatchError) return false;
      throw e;
    }
  };
  // banktransaction.created and .deleted without bankAccountId: service-banking drops it when neither
  // source has one.
  assert.equal(fits({ id: 'b1', date: '2025-10-15', amount: 42.5, currency: 'USD' }, 'banktransaction.created'), true);
  assert.equal(fits({ id: 'b1', amount: 42.5, deletedAt: '2026-07-11T04:52:10.000Z' }, 'banktransaction.created'), false);
  assert.equal(fits({ id: 'b1', deletedAt: '2026-07-11T04:52:10.000Z', reason: 'provider_removed' }, 'banktransaction.deleted'), true);
  // bankaccount.state_changed with previousState: null: the key is there, so it fits.
  assert.equal(fits({ bankAccountId: 'a1', state: 'active', previousState: null, reason: null, expiresAt: null }, 'bankaccount.state_changed'), true);
  assert.equal(fits({ bankAccountId: 'a1', state: 'active' }, 'bankaccount.state_changed'), false);
  // transaction.match.created is told by matches (always on created, never on deleted), not confidence.
  assert.equal(fits({ matchId: 'm1', matches: [], reasons: [] }, 'transaction.match.created'), true);
  assert.equal(fits({ matchId: 'm1', confidence: 'HIGH', score: 0.9 }, 'transaction.match.created'), false);
  // enrichment.merchant.created needs merchant only; banklink.completed the two keys, values aside.
  assert.equal(fits({ id: 'e1', merchant: { name: 'Northwind' } }, 'enrichment.merchant.created'), true);
  assert.equal(fits({ bankLinkId: 'l1', bankAccounts: null }, 'banklink.completed'), true);
  // networkbulkfeed.statechanged needs its self link and newState.
  const feed = { _links: { self: { href: '/network-bulk-feeds/f1' } }, id: 'f1', newState: 'active', oldState: 'submitted' };
  assert.equal(fits(feed, 'networkbulkfeed.statechanged'), true);
  const { newState: _n, ...noState } = feed;
  assert.equal(fits(noState, 'networkbulkfeed.statechanged'), false);
});

// Retry-After jitter: a wait the API asks for is that value times (1 + U), U = 0.25 x Math.random(),
// so uniform in [0, 0.25), rounded up to a whole millisecond, and parallel calls that all get
// `Retry-After: 1` spread out. The timeout is off (timeoutMs 0), so every setTimeout the SDK starts
// is a retry wait; each is recorded and fired at once.

/** Records the retry waits and makes them instant; Math.random returns `r` (so U = 0.25 r). */
function retryWaits(t, r) {
  const waits = [];
  const realSetTimeout = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', (fn, ms, ...args) => {
    waits.push(ms);
    return realSetTimeout(fn, 0, ...args);
  });
  t.mock.method(Math, 'random', () => r);
  return waits;
}

function retryCore(answer) {
  const calls = [];
  const fetchApi = async (url, init) => { calls.push({ url: String(url), headers: init.headers }); return answer(calls.length); };
  const configuration = new sdk.Configuration({ environment: 'sandbox', accessToken: 't', fetchApi, retryDelayMs: 100, timeoutMs: 0 });
  return { core: new ClientCore(configuration), calls };
}

const tooMany = (retryAfter) => json({ title: 'Too Many Requests' }, 429, retryAfter === undefined ? {} : { 'Retry-After': retryAfter });
const GET_SUBACCOUNT = OPERATIONS.GetSubaccount;

test('Retry-After: 1 waits 1 s plus up to 25% at random (U at 0 and just under 0.25)', async (t) => {
  for (const [r, expected] of [[0, 1000], [0.9999999, 1250]]) {
    await t.test(`U = ${r * 0.25}`, async (st) => {
      const waits = retryWaits(st, r);
      const { core: c, calls } = retryCore((n) => (n === 1 ? tooMany('1') : json({ id: ID })));
      assert.equal((await c.call(GET_SUBACCOUNT, [ID])).id, ID);
      assert.equal(calls.length, 2);
      assert.equal(waits.length, 1);
      assert.equal(waits[0], expected);
      assert.ok(Number.isInteger(waits[0]) && waits[0] >= 1000 && waits[0] <= 1250);
    });
  }
});

test('an HTTP-date Retry-After gets the same jitter on the time until that date', async (t) => {
  const waits = retryWaits(t, 0.5);
  const now = Date.parse('2026-12-11T12:00:00Z');
  t.mock.method(Date, 'now', () => now);
  const { core: c } = retryCore((n) => (n === 1 ? tooMany('Fri, 11 Dec 2026 12:00:10 GMT') : json({ id: ID })));
  assert.equal((await c.call(GET_SUBACCOUNT, [ID])).id, ID);
  assert.equal(waits.length, 1);
  // U = 0.125: 10 s x 1.125.
  assert.deepEqual(waits, [11_250]);
});

test('the 60 s cap is checked on the value the API sent: 60 s is waited (with jitter), 61 s ends the retries', async (t) => {
  await t.test('60 s', async (st) => {
    const waits = retryWaits(st, 0.5);
    const { core: c } = retryCore((n) => (n === 1 ? tooMany('60') : json({ id: ID })));
    assert.equal((await c.call(GET_SUBACCOUNT, [ID])).id, ID);
    assert.deepEqual(waits, [67_500]);
  });
  await t.test('61 s', async (st) => {
    const waits = retryWaits(st, 0);
    const { core: c, calls } = retryCore(() => tooMany('61'));
    const error = await c.call(GET_SUBACCOUNT, [ID]).catch((e) => e);
    assert.ok(error instanceof sdk.RateLimitError);
    assert.equal(calls.length, 1);
    assert.deepEqual(waits, []);
  });
});

test('without Retry-After the backoff is unchanged', async (t) => {
  const waits = retryWaits(t, 0.5);
  const { core: c } = retryCore((n) => (n === 1 ? tooMany(undefined) : json({ id: ID })));
  assert.equal((await c.call(GET_SUBACCOUNT, [ID])).id, ID);
  // retryDelayMs 100, first retry: 100 / 2 + 0.5 * (100 / 2).
  assert.deepEqual(waits, [75]);
});

test('409 IDEMPOTENCY_KEY_IN_FLIGHT with Retry-After gets the same jitter; without it, the backoff', async (t) => {
  const inFlight = (headers) => json({ title: 'Conflict', code: 'IDEMPOTENCY_KEY_IN_FLIGHT' }, 409, headers);
  await t.test('Retry-After: 2', async (st) => {
    const waits = retryWaits(st, 0.5);
    const { core: c, calls } = retryCore((n) => (n === 1 ? inFlight({ 'Retry-After': '2' }) : json({ id: ID }, 201)));
    assert.equal((await c.call(IDEMPOTENT_CREATE, [], WEBHOOK)).id, ID);
    assert.equal(calls.length, 2);
    assert.deepEqual(waits, [2250]);
  });
  await t.test('no Retry-After', async (st) => {
    const waits = retryWaits(st, 0.5);
    const { core: c } = retryCore((n) => (n === 1 ? inFlight({}) : json({ id: ID }, 201)));
    assert.equal((await c.call(IDEMPOTENT_CREATE, [], WEBHOOK)).id, ID);
    assert.deepEqual(waits, [75]);
  });
});

test('a Retry-After wait is rounded up to a whole millisecond; a Retry-After of 0 stays at 0', async (t) => {
  await t.test('0.0015 s', async (st) => {
    const waits = retryWaits(st, 0);
    const { core: c } = retryCore((n) => (n === 1 ? tooMany('0.0015') : json({ id: ID })));
    assert.equal((await c.call(GET_SUBACCOUNT, [ID])).id, ID);
    assert.deepEqual(waits, [2]);
  });
  await t.test('0 s', async (st) => {
    const waits = retryWaits(st, 0.9);
    const { core: c } = retryCore((n) => (n === 1 ? tooMany('0') : json({ id: ID })));
    assert.equal((await c.call(GET_SUBACCOUNT, [ID])).id, ID);
    assert.deepEqual(waits, [0]);
  });
});

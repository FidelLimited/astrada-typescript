// The cookbook recipes in examples/ run end to end against the SDK's own mock fetch, with bodies
// from the recorded real responses in test/recorded where one exists. Each test checks the calls
// a recipe makes, in order, and what it returns. Nothing goes to an Astrada host.
//
// Each recipe is compiled from TypeScript (the typescript package, a dev dependency) into a folder
// inside this package, so its `import ... from '@astrada.co/ts-astrada-sdk'` resolves to this build
// (dist/esm), as it would in a customer's project. Every examples/*.ts needs an entry in TESTED.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const { Astrada } = await import('@astrada.co/ts-astrada-sdk');
const { createMockFetch, signTestWebhook, mockOperations } = await import('@astrada.co/ts-astrada-sdk/testing');

const examplesDir = new URL('../examples/', import.meta.url);
const runDir = new URL(`../.examples-run/${process.pid}/`, import.meta.url);
mkdirSync(runDir, { recursive: true });
after(() => rmSync(runDir, { recursive: true, force: true }));

/** Compiles one recipe to an ES module next to this package and imports it. */
async function load(name) {
  const source = readFileSync(new URL(name, examplesDir), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    fileName: name,
  });
  const file = new URL(name.replace(/\.ts$/, '.mjs'), runDir);
  writeFileSync(file, outputText);
  return import(file.href);
}

const recorded = (name) => JSON.parse(readFileSync(new URL(`./recorded/${name}`, import.meta.url), 'utf8')).body;
const clone = (value) => JSON.parse(JSON.stringify(value));

/** A client on the mock fetch; `calls()` lists what was asked, login included. */
function mockClient(overrides = {}, options = {}) {
  const fetchApi = createMockFetch({ overrides });
  const astrada = new Astrada({ environment: 'sandbox', accountId: 'test-account', clientId: 'test-client', clientSecret: 'test-secret', fetchApi, maxRetries: 0, ...options });
  return { astrada, fetchApi, calls: () => fetchApi.calls.map((c) => c.operationId) };
}

// Ids made up for the tests.
const SUBACCOUNT = '00000000-0000-4000-8000-0000000000a1';
const OTHER_SUBACCOUNT = '00000000-0000-4000-8000-0000000000a2';
// A made-up test secret, built at run time (the one the SDK's other tests use).
const SECRET = 'whsec_' + Buffer.from('standin webhook secret, 32 bytes').toString('base64');

const TESTED = new Set();
function recipe(file, name, fn) {
  TESTED.add(file);
  test(`${file}: ${name}`, fn);
}

test('every recipe in examples/ has tests here', () => {
  const files = readdirSync(examplesDir).filter((n) => n.endsWith('.ts')).sort();
  assert.ok(files.length >= 6, 'the six recipes are there');
  assert.deepEqual(files, [...TESTED].sort(), 'a recipe without a test, or a test without a recipe');
});

// ---------------------------------------------------------------------------------------------
// R1: receive webhooks

const R1 = '01-receive-webhooks.ts';

function receiverStores(secrets = { [SUBACCOUNT]: SECRET }) {
  const seen = new Set();
  const log = { queued: [], kept: [], steps: [] };
  const stores = {
    secretFor: async (id) => secrets[id],
    seen: async (id) => seen.has(id),
    remember: async (id) => {
      log.steps.push(`remember ${id}`);
      seen.add(id);
    },
    enqueue: async (job) => {
      log.steps.push(`enqueue ${job.event.id}`);
      log.queued.push(job);
    },
    keep: async (kept) => {
      log.kept.push(kept);
    },
  };
  return { stores, log, seen };
}

/** The recorded transaction, as a transaction.created body. */
function transactionBody(changes = {}) {
  const transaction = { ...recorded('GET_transactions_id.200.json'), ...changes };
  delete transaction._embedded;
  return JSON.stringify(transaction);
}

recipe(R1, 'verifies, queues once, answers 204, and the worker keeps the newest copy', async () => {
  const { receiveDelivery, work } = await load(R1);
  const { astrada, calls } = mockClient();
  const { stores, log } = receiverStores();
  const body = transactionBody();
  const headers = signTestWebhook(SECRET, body, { type: 'transaction.created', id: 'msg_first' });

  assert.equal(await receiveDelivery(astrada, stores, SUBACCOUNT, Buffer.from(body), headers), 204);
  // The same delivery again (a retry keeps its id): answered, not queued twice.
  assert.equal(await receiveDelivery(astrada, stores, SUBACCOUNT, Buffer.from(body), headers), 204);
  assert.equal(log.queued.length, 1);
  assert.equal(log.queued[0].subaccountId, SUBACCOUNT);
  assert.equal(log.queued[0].event.id, 'msg_first');
  assert.equal(log.queued[0].event.type, 'transaction.created');

  // The work runs after the answer: the worker stores the transaction...
  const table = new Map();
  await work(log.queued[0], table);
  const id = JSON.parse(body).id;
  assert.deepEqual(table.get(id), { status: 'PENDING', amount: 12.34, currency: 'USD', updatedAt: '2026-11-28T03:26:13.317Z' });
  // ...a newer update replaces it, and an older one arriving late does not.
  const newer = transactionBody({ status: 'SETTLED', updatedAt: '2026-11-29T10:00:00.000Z' });
  await receiveDelivery(astrada, stores, SUBACCOUNT, Buffer.from(newer), signTestWebhook(SECRET, newer, { type: 'transaction.updated' }));
  await work(log.queued[1], table);
  await work(log.queued[0], table);
  assert.equal(table.get(id).status, 'SETTLED');

  // Receiving makes no API call.
  assert.deepEqual(calls(), []);
});

recipe(R1, '400 for a changed body, a wrong secret or a stale timestamp; nothing queued', async () => {
  const { receiveDelivery } = await load(R1);
  const { astrada } = mockClient();
  const { stores, log } = receiverStores();
  const body = transactionBody();
  const headers = signTestWebhook(SECRET, body, { type: 'transaction.created' });

  const oneByteChanged = body.replace('"PENDING"', '"PENDINH"');
  assert.equal(await receiveDelivery(astrada, stores, SUBACCOUNT, Buffer.from(oneByteChanged), headers), 400);

  const otherSecret = 'whsec_' + Buffer.from('another made-up secret, 32 bytes').toString('base64');
  assert.equal(await receiveDelivery(astrada, stores, SUBACCOUNT, Buffer.from(body), signTestWebhook(otherSecret, body, { type: 'transaction.created' })), 400);

  const stale = signTestWebhook(SECRET, body, { type: 'transaction.created', timestamp: new Date(Date.now() - 6 * 60 * 1000) });
  assert.equal(await receiveDelivery(astrada, stores, SUBACCOUNT, Buffer.from(body), stale), 400);

  assert.equal(log.queued.length, 0);
  assert.equal(log.kept.length, 0);
});

recipe(R1, 'a signed body that does not fit its type, or is not JSON, is kept and answered 204', async () => {
  const { receiveDelivery } = await load(R1);
  const { astrada } = mockClient();
  const { stores, log } = receiverStores();
  // A transaction body sent under the transaction message type.
  const body = transactionBody();
  const mismatched = signTestWebhook(SECRET, body, { type: 'transactionmessage.created', id: 'msg_mismatch' });
  assert.equal(await receiveDelivery(astrada, stores, SUBACCOUNT, Buffer.from(body), mismatched), 204);
  const notJson = 'not json';
  assert.equal(await receiveDelivery(astrada, stores, SUBACCOUNT, Buffer.from(notJson), signTestWebhook(SECRET, notJson, { type: 'transaction.created' })), 204);

  assert.equal(log.queued.length, 0);
  assert.equal(log.kept.length, 2);
  assert.equal(log.kept[0].body, body);
  assert.equal(log.kept[0].headers['webhook-id'], 'msg_mismatch');
  assert.match(log.kept[0].reason, /Refused webhook delivery/);
  assert.match(log.kept[1].reason, /not JSON/);
});

recipe(R1, 'an unknown subaccount is 404; queue first, then record the id, so a crash cannot lose an event', async () => {
  const { receiveDelivery } = await load(R1);
  const { astrada } = mockClient();
  const { stores, log } = receiverStores();
  const body = transactionBody();
  const headers = signTestWebhook(SECRET, body, { type: 'transaction.created', id: 'msg_retry' });

  assert.equal(await receiveDelivery(astrada, stores, OTHER_SUBACCOUNT, Buffer.from(body), headers), 404);

  // The queue is down: nothing is recorded, so the retry is queued.
  const working = { enqueue: stores.enqueue, remember: stores.remember };
  stores.enqueue = async () => {
    throw new Error('queue down');
  };
  await assert.rejects(receiveDelivery(astrada, stores, SUBACCOUNT, Buffer.from(body), headers), /queue down/);
  assert.deepEqual(log.steps, []);
  stores.enqueue = working.enqueue;

  // A crash between the two steps (here: recording fails after the job is queued). The retry is
  // queued again: a duplicate job, never a lost one.
  stores.remember = async () => {
    throw new Error('crashed before recording');
  };
  await assert.rejects(receiveDelivery(astrada, stores, SUBACCOUNT, Buffer.from(body), headers), /crashed/);
  stores.remember = working.remember;
  assert.equal(await receiveDelivery(astrada, stores, SUBACCOUNT, Buffer.from(body), headers), 204);
  assert.deepEqual(log.steps, ['enqueue msg_retry', 'enqueue msg_retry', 'remember msg_retry']);

  // Recorded now: a further retry is answered and not queued.
  assert.equal(await receiveDelivery(astrada, stores, SUBACCOUNT, Buffer.from(body), headers), 204);
  assert.equal(log.queued.length, 2);
});

recipe(R1, 'the HTTP endpoint: raw body in, 204 / 400 / 404 / 413 / 500 out', async () => {
  const { webhookEndpoint } = await load(R1);
  const { astrada } = mockClient();
  const { stores, log } = receiverStores();
  const server = createServer(webhookEndpoint(astrada, stores));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const body = transactionBody();
    const headers = signTestWebhook(SECRET, body, { type: 'transaction.created' });
    const post = (path, h = headers, b = body) => fetch(base + path, { method: 'POST', headers: h, body: b }).then((r) => r.status);

    assert.equal(await post(`/astrada/webhooks/${SUBACCOUNT}`), 204);
    assert.equal(await post(`/astrada/webhooks/${SUBACCOUNT}`, headers, body + ' '), 400);
    assert.equal(await post('/somewhere/else'), 404);
    // A body over the cap is refused before its signature is checked; nothing is queued.
    const { MAX_BODY_BYTES } = await load(R1);
    assert.equal(await post(`/astrada/webhooks/${SUBACCOUNT}`, headers, 'x'.repeat(MAX_BODY_BYTES + 1)), 413);
    const chunked = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_BODY_BYTES));
        controller.enqueue(new Uint8Array(10));
        controller.close();
      },
    });
    const streamed = await fetch(`${base}/astrada/webhooks/${SUBACCOUNT}`, { method: 'POST', headers, body: chunked, duplex: 'half' }).then((r) => r.status);
    assert.equal(streamed, 413, 'a body with no Content-Length is cut off at the cap too');
    assert.equal(log.queued.length, 1);
    stores.enqueue = async () => {
      throw new Error('queue down');
    };
    const fresh = signTestWebhook(SECRET, body, { type: 'transaction.created' });
    const original = console.error;
    console.error = () => {};
    try {
      assert.equal(await post(`/astrada/webhooks/${SUBACCOUNT}`, fresh), 500);
    } finally {
      console.error = original;
    }
    assert.equal(log.queued.length, 1);
  } finally {
    server.close();
  }
});

// ---------------------------------------------------------------------------------------------
// R2: one webhook per subaccount

const R2 = '02-register-webhook-per-subaccount.ts';
const RECEIVER = 'https://hooks.northwind.example';

function registrationsStore(initial = {}) {
  const saved = new Map(Object.entries(initial));
  return {
    saved,
    registrations: {
      get: async (id) => saved.get(id),
      save: async (id, registration) => {
        saved.set(id, registration);
      },
    },
  };
}

/** A webhook as GET /webhooks lists it (the recorded one, with these fields). */
function webhook(fields) {
  const base = clone(recorded('GET_webhooks.200.json')._embedded.items[0]);
  return { ...base, subaccountId: SUBACCOUNT, ...fields, _links: { self: { href: `/webhooks/${fields.id}` } } };
}

recipe(R2, 'first run: lists every page, creates the webhook, saves its secret, deletes the stray at the URL', async () => {
  const { ensureWebhook, webhookUrlFor, EVENT_TYPES } = await load(R2);
  const url = webhookUrlFor(RECEIVER + '/', SUBACCOUNT);
  assert.equal(url, `${RECEIVER}/astrada/webhooks/${SUBACCOUNT}`);
  const stray = webhook({ id: 'wh-stray', url, eventTypes: ['transaction.created'] });
  const elsewhere = webhook({ id: 'wh-other-system', url: 'https://other.northwind.example/hook' });
  const { astrada, fetchApi, calls } = mockClient({
    listWebhooks: ({ url: requestUrl }) => requestUrl.searchParams.get('cursor') === 'page2'
      ? { body: { _embedded: { items: [stray] }, _links: { self: { href: '/webhooks' } } } }
      : { body: { _embedded: { items: [elsewhere] }, _links: { self: { href: '/webhooks' }, next: { href: `/webhooks?subaccountId=${SUBACCOUNT}&cursor=page2` } } } },
    createWebhook: ({ body }) => ({ status: 201, body: { ...recorded('POST_webhooks.201.json'), ...body, id: 'wh-new', secret: 'whsec_made-up-for-the-test' } }),
    deleteWebhook: { status: 204 },
  });
  const { registrations, saved } = registrationsStore();

  const result = await ensureWebhook(astrada, registrations, SUBACCOUNT, RECEIVER);

  assert.deepEqual(calls(), ['login', 'listWebhooks', 'listWebhooks', 'createWebhook', 'deleteWebhook']);
  const [, list1, list2, create, remove] = fetchApi.calls;
  assert.equal(list1.url.searchParams.get('subaccountId'), SUBACCOUNT);
  assert.equal(list2.url.searchParams.get('subaccountId'), SUBACCOUNT);
  assert.deepEqual(create.body, { url, subaccountId: SUBACCOUNT, eventTypes: EVENT_TYPES, enabled: true, description: 'Northwind Travel receiver' });
  assert.equal(remove.params.webhookId, 'wh-stray');
  assert.deepEqual(result, { webhookId: 'wh-new', created: true, updated: false, deleted: ['wh-stray'] });
  assert.deepEqual(saved.get(SUBACCOUNT), { webhookId: 'wh-new', secret: 'whsec_made-up-for-the-test' });
});

recipe(R2, 'a rerun with the secret held changes nothing; changed event types are updated', async () => {
  const { ensureWebhook, webhookUrlFor, EVENT_TYPES } = await load(R2);
  const url = webhookUrlFor(RECEIVER, SUBACCOUNT);
  const held = { webhookId: 'wh-kept', secret: 'whsec_made-up-for-the-test' };

  const same = mockClient({
    listWebhooks: { body: { _embedded: { items: [webhook({ id: 'wh-kept', url, eventTypes: [...EVENT_TYPES].reverse() })] }, _links: { self: { href: '/webhooks' } } } },
  });
  const unchanged = await ensureWebhook(same.astrada, registrationsStore({ [SUBACCOUNT]: held }).registrations, SUBACCOUNT, RECEIVER);
  assert.deepEqual(same.calls(), ['login', 'listWebhooks']);
  assert.deepEqual(unchanged, { webhookId: 'wh-kept', created: false, updated: false, deleted: [] });

  const drifted = mockClient({
    listWebhooks: { body: { _embedded: { items: [webhook({ id: 'wh-kept', url, eventTypes: ['transaction.created'] })] }, _links: { self: { href: '/webhooks' } } } },
    updateWebhook: ({ body }) => ({ body: { ...webhook({ id: 'wh-kept', url }), ...body } }),
  });
  const updated = await ensureWebhook(drifted.astrada, registrationsStore({ [SUBACCOUNT]: held }).registrations, SUBACCOUNT, RECEIVER);
  assert.deepEqual(drifted.calls(), ['login', 'listWebhooks', 'updateWebhook']);
  assert.equal(drifted.fetchApi.calls[2].params.webhookId, 'wh-kept');
  assert.deepEqual(drifted.fetchApi.calls[2].body, { eventTypes: EVENT_TYPES });
  assert.equal(updated.updated, true);
});

recipe(R2, 'a saved secret whose webhook is gone: a new webhook is made and saved', async () => {
  const { ensureWebhook } = await load(R2);
  const { astrada, calls } = mockClient({
    listWebhooks: { body: { _embedded: { items: [] }, _links: { self: { href: '/webhooks' } } } },
    createWebhook: ({ body }) => ({ status: 201, body: { ...recorded('POST_webhooks.201.json'), ...body, id: 'wh-again', secret: 'whsec_second-made-up' } }),
  });
  const { registrations, saved } = registrationsStore({ [SUBACCOUNT]: { webhookId: 'wh-deleted', secret: 'whsec_old' } });
  const result = await ensureWebhook(astrada, registrations, SUBACCOUNT, RECEIVER);
  assert.deepEqual(calls(), ['login', 'listWebhooks', 'createWebhook']);
  assert.equal(result.created, true);
  assert.deepEqual(saved.get(SUBACCOUNT), { webhookId: 'wh-again', secret: 'whsec_second-made-up' });
});

// ---------------------------------------------------------------------------------------------
// R3: one subaccount per customer

const R3 = '03-subaccount-per-customer.ts';

function subaccount(id, name) {
  return { ...clone(recorded('GET_subaccounts.200.json')._embedded.subaccounts[0]), id, name, _links: { self: { href: `/subaccounts/${id}` } } };
}

function directoryStore(initial = {}) {
  const mapping = new Map(Object.entries(initial));
  const log = [];
  return {
    mapping,
    log,
    directory: {
      subaccountFor: async (reference) => mapping.get(reference),
      saveSubaccount: async (reference, id) => {
        log.push(`save ${reference} ${id}`);
        mapping.set(reference, id);
      },
    },
  };
}

recipe(R3, 'a saved customer: no API call at all', async () => {
  const { subaccountForCustomer } = await load(R3);
  const { astrada, calls } = mockClient();
  const { directory } = directoryStore({ 'northwind-travel': SUBACCOUNT });
  assert.equal(await subaccountForCustomer(astrada, directory, 'northwind-travel'), SUBACCOUNT);
  assert.deepEqual(calls(), []);
});

recipe(R3, 'a new customer: reads every page, creates with "*" countries, prepares, then saves', async () => {
  const { subaccountForCustomer } = await load(R3);
  const { astrada, fetchApi, calls } = mockClient({
    listSubaccounts: ({ url }) => url.searchParams.get('cursor') === 'next'
      ? { body: { _embedded: { subaccounts: [subaccount(OTHER_SUBACCOUNT, 'contoso-ltd')] }, _links: { self: { href: '/subaccounts' } } } }
      : { body: { _embedded: { subaccounts: [subaccount('00000000-0000-4000-8000-0000000000a3', 'fabrikam')] }, _links: { self: { href: '/subaccounts' }, next: { href: '/subaccounts?limit=50&cursor=next' } } } },
    createSubaccount: ({ body }) => ({ status: 201, body: subaccount(SUBACCOUNT, body.name) }),
  });
  const { directory, log } = directoryStore();
  const id = await subaccountForCustomer(astrada, directory, 'northwind-travel', async (created) => {
    log.push(`prepare ${created}`);
  });

  assert.equal(id, SUBACCOUNT);
  assert.deepEqual(calls(), ['login', 'listSubaccounts', 'listSubaccounts', 'createSubaccount']);
  assert.equal(fetchApi.calls[1].url.searchParams.get('limit'), '50');
  assert.deepEqual(fetchApi.calls[3].body, {
    name: 'northwind-travel',
    configurations: { VISA: { countries: '*' }, MASTERCARD: { countries: '*' } },
  });
  // The webhook (prepare) comes before the save, so a saved subaccount always has one.
  assert.deepEqual(log, [`prepare ${SUBACCOUNT}`, `save northwind-travel ${SUBACCOUNT}`]);
});

recipe(R3, 'made before but not saved: found by name, not made twice, and the scan stops there', async () => {
  const { subaccountForCustomer } = await load(R3);
  const { astrada, calls } = mockClient({
    listSubaccounts: { body: { _embedded: { subaccounts: [subaccount(SUBACCOUNT, 'northwind-travel')] }, _links: { self: { href: '/subaccounts' }, next: { href: '/subaccounts?cursor=more' } } } },
  });
  const { directory, log } = directoryStore();
  assert.equal(await subaccountForCustomer(astrada, directory, 'northwind-travel', async (id) => {
    log.push(`prepare ${id}`);
  }), SUBACCOUNT);
  assert.deepEqual(calls(), ['login', 'listSubaccounts']);
  assert.deepEqual(log, [`prepare ${SUBACCOUNT}`, `save northwind-travel ${SUBACCOUNT}`]);
});

// ---------------------------------------------------------------------------------------------
// R4: a browser token for one user's subaccount

const R4 = '04-browser-token-for-enrollment.ts';

/** The mock fetch, with a login that names the client it was asked for and states its scopes. */
function loginRecordingFetch(scopesFor) {
  const mock = createMockFetch();
  const logins = [];
  const fetchApi = async (input, init = {}) => {
    const url = String(input);
    if (url.endsWith('/protocol/openid-connect/token')) {
      const clientId = new URLSearchParams(String(init.body)).get('client_id');
      logins.push(clientId);
      return new Response(JSON.stringify({ access_token: `token-for-${clientId}-${logins.length}`, token_type: 'Bearer', expires_in: 300, scope: scopesFor(clientId) }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return mock(input, init);
  };
  return { fetchApi, logins, mock };
}

async function serve(handler, fn) {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    return await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
  }
}

const sessions = {
  userOf: async (req) => (req.headers.cookie === 'session=ada' ? 'ada' : undefined),
  owns: async (user, subaccountId) => user === 'ada' && subaccountId === SUBACCOUNT,
};

recipe(R4, 'only a signed-in owner gets a token, minted with the SDK client, new on each call', async () => {
  const { sdkTokenRoute, ALLOWED_SCOPES } = await load(R4);
  const { fetchApi, logins, mock } = loginRecordingFetch(() => ALLOWED_SCOPES.join(' '));
  const astrada = new Astrada({ environment: 'sandbox', accountId: 'test-account', clientId: 'backend-client', clientSecret: 'backend-secret', fetchApi });
  const sdkClient = { clientId: 'sdk-client', clientSecret: 'sdk-secret', allowedScopes: ALLOWED_SCOPES };

  await serve(sdkTokenRoute(astrada, sdkClient, sessions), async (base) => {
    const ask = (subaccountId, cookie) => fetch(`${base}/your-backend/astrada-sdk-token?subaccountId=${subaccountId}`, { headers: cookie ? { cookie } : {} });

    assert.equal((await ask(SUBACCOUNT)).status, 401); // not signed in
    assert.equal((await ask(OTHER_SUBACCOUNT, 'session=ada')).status, 403); // not hers
    assert.deepEqual(logins, [], 'no token is minted for a refused caller');

    const first = await ask(SUBACCOUNT, 'session=ada');
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('cache-control'), 'no-store');
    assert.match(first.headers.get('content-type'), /^text\/plain/);
    assert.equal(await first.text(), 'token-for-sdk-client-1');
    const second = await ask(SUBACCOUNT, 'session=ada');
    assert.equal(await second.text(), 'token-for-sdk-client-2');
  });
  // Two logins, both as the SDK client; the backend client never logged in, so its token never left.
  assert.deepEqual(logins, ['sdk-client', 'sdk-client']);
  assert.deepEqual(mock.calls, []);
});

recipe(R4, 'an SDK client with a scope outside the list: 502 and no token', async () => {
  const { sdkTokenRoute, ALLOWED_SCOPES } = await load(R4);
  const { fetchApi, logins } = loginRecordingFetch(() => [...ALLOWED_SCOPES, 'banking:admin'].join(' '));
  const astrada = new Astrada({ environment: 'sandbox', accountId: 'test-account', clientId: 'backend-client', clientSecret: 'backend-secret', fetchApi });
  const sdkClient = { clientId: 'sdk-client', clientSecret: 'sdk-secret', allowedScopes: ALLOWED_SCOPES };
  const errors = [];
  const original = console.error;
  console.error = (...args) => errors.push(args.join(' '));
  try {
    await serve(sdkTokenRoute(astrada, sdkClient, sessions), async (base) => {
      const answer = await fetch(`${base}/your-backend/astrada-sdk-token?subaccountId=${SUBACCOUNT}`, { headers: { cookie: 'session=ada' } });
      assert.equal(answer.status, 502);
      assert.equal(await answer.text(), '');
    });
  } finally {
    console.error = original;
  }
  assert.deepEqual(logins, ['sdk-client']);
  assert.match(errors.join('\n'), /banking:admin/);
});

recipe(R4, 'the backend client in place of the SDK client, in production: 502 before any login', async () => {
  const { sdkTokenRoute, ALLOWED_SCOPES } = await load(R4);
  const { fetchApi, logins } = loginRecordingFetch(() => ALLOWED_SCOPES.join(' '));
  const astrada = new Astrada({ environment: 'production', accountId: 'test-account', clientId: 'backend-client', clientSecret: 'backend-secret', fetchApi });
  const wrong = { clientId: 'backend-client', clientSecret: 'backend-secret', allowedScopes: ALLOWED_SCOPES };
  const original = console.error;
  console.error = () => {};
  try {
    await serve(sdkTokenRoute(astrada, wrong, sessions), async (base) => {
      const answer = await fetch(`${base}/your-backend/astrada-sdk-token?subaccountId=${SUBACCOUNT}`, { headers: { cookie: 'session=ada' } });
      assert.equal(answer.status, 502);
    });
  } finally {
    console.error = original;
  }
  assert.deepEqual(logins, []);
});

recipe(R4, 'allowedScopesFor: checked everywhere but a self sign-up sandbox', async () => {
  const { allowedScopesFor, ALLOWED_SCOPES } = await load(R4);
  assert.equal(allowedScopesFor('sandbox', true), undefined);
  assert.equal(allowedScopesFor('sandbox', false), ALLOWED_SCOPES);
  assert.equal(allowedScopesFor('production', true), ALLOWED_SCOPES);
  assert.ok(!ALLOWED_SCOPES.includes('banking:admin') && !ALLOWED_SCOPES.includes('webhooks:write'));
});

// ---------------------------------------------------------------------------------------------
// R5: cards with their state

const R5 = '05-list-cards-with-state.ts';

recipe(R5, 'one row per card: active first, then pending, else the newest; card embedded', async () => {
  const { cardsWithState } = await load(R5);
  const base = clone(recorded('GET_card-subscriptions.200.json')._embedded.cardSubscriptions[0]);
  const card = clone(recorded('GET_cards_id.200.json'));
  const sub = (id, cardId, state, createdAt, withCard = true) => ({
    ...base, id, cardId, state, createdAt, subaccountId: SUBACCOUNT,
    ...(withCard ? { _embedded: { card: { ...card, id: cardId, last4digits: cardId.slice(-4), expiryMonth: 3, expiryYear: 2029 } } } : {}),
  });
  // Card A: re-enrolled; the active subscription is older than the deactivated one.
  // Card B: no active one; the newest wins. Card C: pending, and its card was not embedded.
  const page1 = [sub('s1', 'card-aaaa', 'deactivated', '2026-11-20T00:00:00.000Z'), sub('s2', 'card-bbbb', 'expired', '2026-01-01T00:00:00.000Z')];
  const page2 = [sub('s3', 'card-aaaa', 'active', '2026-10-01T00:00:00.000Z'), sub('s4', 'card-bbbb', 'deactivated', '2026-06-01T00:00:00.000Z'), sub('s5', 'card-cccc', 'pending', '2026-11-01T00:00:00.000Z', false)];
  const { astrada, fetchApi, calls } = mockClient({
    listCardSubscriptions: ({ url }) => url.searchParams.get('offset') === '2'
      ? { body: { _embedded: { cardSubscriptions: page2 }, _links: { self: { href: '/card-subscriptions' } } } }
      : { body: { _embedded: { cardSubscriptions: page1 }, _links: { self: { href: '/card-subscriptions' }, next: { href: `/card-subscriptions?subaccountId=${SUBACCOUNT}&expand=card&limit=100&offset=2` } } } },
  });

  const rows = await cardsWithState(astrada, SUBACCOUNT);

  assert.deepEqual(calls(), ['login', 'listCardSubscriptions', 'listCardSubscriptions']);
  const query = fetchApi.calls[1].url.searchParams;
  assert.equal(query.get('subaccountId'), SUBACCOUNT);
  assert.equal(query.get('expand'), 'card');
  assert.equal(query.get('limit'), '100');
  assert.equal(fetchApi.calls[2].url.searchParams.get('offset'), '2');
  const byCard = Object.fromEntries(rows.map((r) => [r.cardId, r]));
  assert.equal(rows.length, 3);
  assert.deepEqual(byCard['card-aaaa'], { cardId: 'card-aaaa', last4: 'aaaa', network: 'mastercard', expiry: '03/2029', state: 'active', subscriptionId: 's3', enrolledAt: '2026-10-01T00:00:00.000Z' });
  assert.equal(byCard['card-bbbb'].subscriptionId, 's4');
  assert.equal(byCard['card-bbbb'].state, 'deactivated');
  assert.equal(byCard['card-cccc'].state, 'pending');
  assert.equal(byCard['card-cccc'].last4, undefined);
});

// ---------------------------------------------------------------------------------------------
// R6: transactions and their messages

const R6 = '06-transactions-and-messages.ts';

function transaction(id, messageIds) {
  const t = clone(recorded('GET_transactions_id.200.json'));
  delete t._embedded;
  // The first link as a bare path: the API has sent links that way (test/recorded, transaction message self).
  t._links.messages = messageIds.map((m, i) => (i === 0 ? `/transaction-messages/${m}` : { href: `/transaction-messages/${m}` }));
  return { ...t, id, subaccountId: SUBACCOUNT };
}

const RECORDED_AT = { 'm-auth': '2026-11-28T03:26:10.145Z', 'm-clear': '2026-11-29T05:00:00.000Z', 'm-other': '2026-11-27T01:00:00.000Z' };

function transactionsClient() {
  return mockClient({
    listTransactions: ({ url }) => url.searchParams.get('cursor') === 'c2'
      ? { body: { _embedded: { transactions: [transaction('t3', ['m-other'])] }, _links: { self: { href: '/transactions' } } } }
      : { body: { _embedded: { transactions: [transaction('t1', ['m-clear', 'm-auth']), transaction('t2', [])] }, _links: { self: { href: '/transactions' }, next: { href: `/transactions?subaccountId=${SUBACCOUNT}&limit=50&cursor=c2` } } } },
    getTransactionMessage: ({ params }) => ({
      body: { ...recorded('GET_transaction-messages_id.200.json'), id: params.transactionMessageId, createdDateTime: RECORDED_AT[params.transactionMessageId], messageType: params.transactionMessageId === 'm-clear' ? 'FINL_ADVC' : 'AUTH_REQU' },
    }),
  });
}

recipe(R6, 'reads every page; for each transaction its messages, in recorded order', async () => {
  const { transactionsWithMessages } = await load(R6);
  const { astrada, fetchApi, calls } = transactionsClient();
  const seen = [];
  for await (const { transaction: t, messages } of transactionsWithMessages(astrada, SUBACCOUNT)) {
    seen.push([t.id, messages.map((m) => `${m.id}:${m.messageType}`)]);
  }
  assert.deepEqual(seen, [
    ['t1', ['m-auth:AUTH_REQU', 'm-clear:FINL_ADVC']],
    ['t2', []],
    ['t3', ['m-other:AUTH_REQU']],
  ]);
  // Pages are read as the loop reaches them.
  assert.deepEqual(calls(), ['login', 'listTransactions', 'getTransactionMessage', 'getTransactionMessage', 'listTransactions', 'getTransactionMessage']);
  const list = fetchApi.calls[1].url.searchParams;
  assert.equal(list.get('subaccountId'), SUBACCOUNT);
  assert.equal(list.get('limit'), '50');
  assert.equal(list.get('order'), 'desc', 'newest first, as the header says');
  assert.deepEqual(fetchApi.calls.filter((c) => c.operationId === 'getTransactionMessage').map((c) => c.params.transactionMessageId), ['m-clear', 'm-auth', 'm-other']);
  assert.equal(fetchApi.calls[4].url.searchParams.get('cursor'), 'c2');
});

recipe(R6, 'a cap stops reading pages; message ids come from links in either shape', async () => {
  const { transactionsWithMessages } = await load(R6);
  const { astrada, fetchApi, calls } = transactionsClient();
  const ids = [];
  for await (const { transaction: t } of transactionsWithMessages(astrada, SUBACCOUNT, 1)) ids.push(t.id);
  assert.deepEqual(ids, ['t1']);
  assert.deepEqual(calls(), ['login', 'listTransactions', 'getTransactionMessage', 'getTransactionMessage']);
  // t1's first link is a bare path string and its second a { href } object (transaction() above).
  assert.deepEqual(fetchApi.calls.filter((c) => c.operationId === 'getTransactionMessage').map((c) => c.params.transactionMessageId), ['m-clear', 'm-auth']);
});

// A recipe runs its demo only when started directly: importing one starts no server and reads no
// environment variable (none is set here, so a demo that ran would throw).
test('every recipe loads without starting its demo', async () => {
  for (const name of readdirSync(examplesDir).filter((n) => n.endsWith('.ts'))) {
    const module = await load(name);
    assert.ok(Object.keys(module).length > 0, `${name} exports its pieces`);
  }
});

// ---------------------------------------------------------------------------------------------
// R14: submit a bulk feed, hear its state change, read its results

const R14 = '14-bulk-feed-submit-and-webhook.ts';
const FEED = '00000000-0000-4000-8000-0000000000f1';

function feedBody(fields = {}) {
  return {
    _links: { self: { href: `/network-bulk-feeds/${FEED}` } },
    id: FEED, subaccountId: SUBACCOUNT, network: 'VISA', networkReference: '1_123_45_6789', state: 'submitted',
    type: 'VCF', panFormat: 'encrypted', createdAt: '2026-11-30T10:00:00.000Z', updatedAt: '2026-11-30T10:00:00.000Z',
    ...fields,
  };
}

const FEED_PARAMS = { network: 'VISA', type: 'VCF', networkReference: '1_123_45_6789', subaccountId: SUBACCOUNT };

recipe(R14, 'submits the feed once; a 409 finds the existing one on this subaccount', async () => {
  const { submitBulkFeed } = await load(R14);
  const fresh = mockClient({ createNetworkBulkFeed: ({ body }) => ({ status: 201, body: feedBody(body) }) });
  const first = await submitBulkFeed(fresh.astrada, FEED_PARAMS);
  assert.equal(first.created, true);
  assert.equal(first.feed.state, 'submitted');
  assert.deepEqual(fresh.calls(), ['login', 'createNetworkBulkFeed']);
  assert.deepEqual(fresh.fetchApi.calls[1].body, FEED_PARAMS);

  const conflict = { status: 409, body: { title: 'Conflict', detail: 'The network bulk feed already exists' } };
  const again = mockClient({
    createNetworkBulkFeed: conflict,
    listNetworkBulkFeeds: { body: { _embedded: { networkBulkFeeds: [feedBody({ state: 'active' })] }, _links: { self: { href: '/network-bulk-feeds' } } } },
  });
  const second = await submitBulkFeed(again.astrada, FEED_PARAMS);
  assert.deepEqual([second.created, second.feed.id, second.feed.state], [false, FEED, 'active']);
  assert.deepEqual(again.calls(), ['login', 'createNetworkBulkFeed', 'listNetworkBulkFeeds']);
  const query = again.fetchApi.calls[2].url.searchParams;
  assert.equal(query.get('networkReference'), '1_123_45_6789');
  assert.equal(query.get('subaccountId'), SUBACCOUNT);

  const elsewhere = mockClient({
    createNetworkBulkFeed: conflict,
    listNetworkBulkFeeds: { body: { _embedded: { networkBulkFeeds: [] }, _links: { self: { href: '/network-bulk-feeds' } } } },
  });
  await assert.rejects(submitBulkFeed(elsewhere.astrada, FEED_PARAMS), (error) => error.status === 409);
});

recipe(R14, 'the create carries an Idempotency-Key; a 409 IDEMPOTENCY_KEY_IN_FLIGHT is thrown, not looked up', async () => {
  const { submitBulkFeed } = await load(R14);
  const fresh = mockClient({ createNetworkBulkFeed: ({ body }) => ({ status: 201, body: feedBody(body) }) });
  await submitBulkFeed(fresh.astrada, FEED_PARAMS);
  const sent = new Headers(fresh.fetchApi.calls[1].headers);
  assert.ok(sent.get('Idempotency-Key'), 'the SDK sends a key with the create');

  const inFlight = mockClient({
    createNetworkBulkFeed: {
      status: 409,
      body: { title: 'Conflict', detail: 'A request with this Idempotency-Key is still in progress.', code: 'IDEMPOTENCY_KEY_IN_FLIGHT' },
    },
  });
  await assert.rejects(submitBulkFeed(inFlight.astrada, FEED_PARAMS), (error) => error.status === 409 && error.code === 'IDEMPOTENCY_KEY_IN_FLIGHT');
  assert.deepEqual(inFlight.calls(), ['login', 'createNetworkBulkFeed']);
});

recipe(R14, 'recipe 1 receives networkbulkfeed.statechanged; the worker step reads the feed and its cards', async () => {
  const { receiveDelivery } = await load(R1);
  const { onBulkFeedEvent } = await load(R14);
  const sub = clone(recorded('GET_card-subscriptions.200.json')._embedded.cardSubscriptions[0]);
  const subs = (states) => states.map((state, i) => ({ ...sub, id: `00000000-0000-4000-8000-00000000010${i}`, state, networkBulkFeedId: FEED, enrollmentType: 'network-bulk' }));
  const { astrada, fetchApi, calls } = mockClient({
    getNetworkBulkFeed: { body: feedBody({ state: 'active', updatedAt: '2026-12-01T09:00:00.000Z' }) },
    listCardSubscriptions: ({ url }) => url.searchParams.get('offset') === '2'
      ? { body: { _embedded: { cardSubscriptions: subs(['pending']) }, _links: { self: { href: '/card-subscriptions' } } } }
      : { body: { _embedded: { cardSubscriptions: subs(['active', 'active']) }, _links: { self: { href: '/card-subscriptions' }, next: { href: `/card-subscriptions?networkBulkFeedId=${FEED}&limit=100&offset=2` } } } },
  });
  const { stores, log } = receiverStores();
  // The statechanged body, as the API reference's example has it (ids made up).
  const body = JSON.stringify({
    _links: { self: { href: `/network-bulk-feeds/${FEED}` } }, id: FEED, subaccountId: SUBACCOUNT, network: 'VISA',
    networkReference: '1_123_45_6789', type: 'VCF', oldState: 'submitted', newState: 'active',
    createdAt: '2026-11-30T10:00:00.000Z', updatedAt: '2026-12-01T09:00:00.000Z',
  });
  const headers = signTestWebhook(SECRET, body, { type: 'networkbulkfeed.statechanged', id: 'msg_feed' });
  assert.equal(await receiveDelivery(astrada, stores, SUBACCOUNT, Buffer.from(body), headers), 204);
  assert.equal(log.queued.length, 1);
  assert.deepEqual(calls(), [], 'receiving makes no API call');

  const reports = [];
  const results = await onBulkFeedEvent(astrada, log.queued[0], async (r, change) => {
    reports.push([r, change]);
  });
  assert.deepEqual(results, { feedId: FEED, state: 'active', type: 'VCF', errorReason: null, subscriptionsByState: { active: 2, pending: 1 } });
  assert.deepEqual(reports[0][1], { oldState: 'submitted', newState: 'active' });
  assert.deepEqual(calls(), ['login', 'getNetworkBulkFeed', 'listCardSubscriptions', 'listCardSubscriptions']);
  assert.equal(fetchApi.calls[1].params.networkBulkFeedId, FEED);
  assert.equal(fetchApi.calls[2].url.searchParams.get('networkBulkFeedId'), FEED);
  assert.equal(fetchApi.calls[2].url.searchParams.get('limit'), '100');

  // Another event type is not this step's: nothing read.
  const other = { subaccountId: SUBACCOUNT, event: { ...log.queued[0].event, type: 'transaction.created' } };
  assert.equal(await onBulkFeedEvent(astrada, other, async () => {}), undefined);
  assert.equal(calls().length, 4);
});

recipe(R14, 'a failed Visa feed: the error reason is read back', async () => {
  const { readFeedResults } = await load(R14);
  const { astrada, calls } = mockClient({
    getNetworkBulkFeed: { body: feedBody({ state: 'failed', type: null, errorReason: 'Starter data ingestion failed: invalid RPIC configuration' }) },
    listCardSubscriptions: { body: { _embedded: { cardSubscriptions: [] }, _links: { self: { href: '/card-subscriptions' } } } },
  });
  assert.deepEqual(await readFeedResults(astrada, FEED), {
    feedId: FEED, state: 'failed', type: null, errorReason: 'Starter data ingestion failed: invalid RPIC configuration', subscriptionsByState: {},
  });
  assert.deepEqual(calls(), ['login', 'getNetworkBulkFeed', 'listCardSubscriptions']);
});

// ---------------------------------------------------------------------------------------------
// R15: spend by subaccount and by card

const R15 = '15-spend-by-subaccount-and-card.ts';
const CARD_1 = '00000000-0000-4000-8000-000000000c01';
const CARD_2 = '00000000-0000-4000-8000-000000000c02';

let spendSeq = 0;
function spend(fields) {
  const t = clone(recorded('GET_transactions_id.200.json'));
  delete t._embedded;
  spendSeq += 1;
  return {
    ...t, id: `00000000-0000-4000-8000-0000000002${String(spendSeq).padStart(2, '0')}`, subaccountId: SUBACCOUNT, cardId: CARD_1,
    status: 'SETTLED', cardholderBillingCurrency: 'USD', cardholderBillingSettledAmount: 0, cardholderBillingHoldAmount: 0,
    transactionOccurrenceDate: '2026-11-10', createdAt: '2026-11-10T12:00:00.000Z', ...fields,
  };
}

function spendClient(pagesBySubaccount) {
  return mockClient({
    listTransactions: ({ url }) => {
      const pages = pagesBySubaccount[url.searchParams.get('subaccountId')];
      const index = Number(url.searchParams.get('cursor') ?? 0);
      const links = { self: { href: '/transactions' } };
      if (index + 1 < pages.length) links.next = { href: `/transactions?cursor=${index + 1}` };
      return { body: { _embedded: { transactions: pages[index] }, _links: links } };
    },
  });
}

recipe(R15, 'totals per currency, refunds netted, pending apart, declined and out-of-range left out', async () => {
  const { spendReport, NO_CARD, formatTotal } = await load(R15);
  const pages = {
    [SUBACCOUNT]: [
      [
        spend({ cardholderBillingSettledAmount: 0.1 }),
        spend({ cardholderBillingSettledAmount: 0.2 }),
        spend({ cardholderBillingSettledAmount: 45, cardId: CARD_2 }),
        spend({ cardholderBillingSettledAmount: -5.5, transactionType: 'CREDIT_01' }), // a refund
        spend({ status: 'PENDING', cardholderBillingHoldAmount: 20 }),
        spend({ status: 'PENDING', cardholderBillingSettledAmount: 10, cardholderBillingHoldAmount: 2.5 }), // part settled
      ],
      [
        spend({ status: 'PENDING', cardholderBillingHoldAmount: -3, transactionType: 'CREDIT_01' }), // a pending refund
        spend({ status: 'DECLINED', cardholderBillingHoldAmount: 99, cardholderBillingSettledAmount: 99 }),
        spend({ status: 'VOIDED' }),
        spend({ cardholderBillingCurrency: 'EUR', cardholderBillingSettledAmount: 7.77 }),
        spend({ cardholderBillingSettledAmount: 1000, transactionOccurrenceDate: '2026-12-01' }), // after the range
        spend({ cardholderBillingSettledAmount: 3, transactionOccurrenceDate: null, createdAt: '2026-11-03T08:00:00.000Z' }),
        spend({ cardholderBillingSettledAmount: 8, cardId: null, network: 'OPEN_BANKING' }), // bank-sourced, no card
      ],
    ],
    [OTHER_SUBACCOUNT]: [[
      spend({ subaccountId: OTHER_SUBACCOUNT, cardholderBillingCurrency: 'JPY', cardholderBillingSettledAmount: 1200, cardId: CARD_2 }),
    ]],
  };
  const { astrada, fetchApi, calls } = spendClient(pages);

  const report = await spendReport(astrada, [SUBACCOUNT, OTHER_SUBACCOUNT], { from: '2026-11-01', to: '2026-11-30' });

  assert.deepEqual(report.bySubaccount, {
    [SUBACCOUNT]: {
      USD: { settledMinor: 10 + 20 + 4500 - 550 + 1000 + 300 + 800, pendingMinor: 2000 + 250 - 300, transactions: 10 },
      EUR: { settledMinor: 777, pendingMinor: 0, transactions: 1 },
    },
    [OTHER_SUBACCOUNT]: { JPY: { settledMinor: 1200, pendingMinor: 0, transactions: 1 } },
  });
  assert.deepEqual(report.byCard[CARD_2], {
    USD: { settledMinor: 4500, pendingMinor: 0, transactions: 1 },
    JPY: { settledMinor: 1200, pendingMinor: 0, transactions: 1 },
  });
  assert.deepEqual(report.byCard[NO_CARD], { USD: { settledMinor: 800, pendingMinor: 0, transactions: 1 } });
  assert.equal(formatTotal('USD', report.bySubaccount[SUBACCOUNT].USD.settledMinor), 'USD 60.8');
  assert.equal(formatTotal('JPY', 1200), 'JPY 1200');

  assert.deepEqual(calls(), ['login', 'listTransactions', 'listTransactions', 'listTransactions']);
  const first = fetchApi.calls[1].url.searchParams;
  assert.equal(first.get('subaccountId'), SUBACCOUNT);
  assert.equal(first.get('order'), 'desc');
  assert.equal(first.get('limit'), '100');
  assert.equal(first.get('cardId'), null);
  assert.equal(fetchApi.calls[3].url.searchParams.get('subaccountId'), OTHER_SUBACCOUNT);
});

recipe(R15, 'a PENDING transaction with no settled amount yet counts as zero settled', async () => {
  const { spendReport } = await load(R15);
  const pages = { [SUBACCOUNT]: [[
    spend({ status: 'PENDING', cardholderBillingSettledAmount: null, cardholderBillingHoldAmount: 20 }),
    spend({ status: 'PENDING', cardholderBillingSettledAmount: 5, cardholderBillingHoldAmount: null }),
  ]] };
  const { astrada } = spendClient(pages);
  const report = await spendReport(astrada, [SUBACCOUNT], { from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(report.bySubaccount[SUBACCOUNT].USD, { settledMinor: 500, pendingMinor: 2000, transactions: 2 });
});

recipe(R15, 'stops reading once transactions are older than the look-back; the cardId filter is sent', async () => {
  const { spendReport } = await load(R15);
  const pages = {
    [SUBACCOUNT]: [
      [spend({ cardholderBillingSettledAmount: 1, createdAt: '2026-11-05T00:00:00.000Z' }),
        spend({ cardholderBillingSettledAmount: 2, createdAt: '2026-09-15T00:00:00.000Z', transactionOccurrenceDate: '2026-09-15' })],
      [spend({ cardholderBillingSettledAmount: 4 })],
    ],
  };
  const { astrada, fetchApi, calls } = spendClient(pages);
  const report = await spendReport(astrada, [SUBACCOUNT], { from: '2026-11-01', to: '2026-11-30', cardId: CARD_1 });
  assert.deepEqual(report.bySubaccount[SUBACCOUNT].USD, { settledMinor: 100, pendingMinor: 0, transactions: 1 });
  assert.deepEqual(calls(), ['login', 'listTransactions'], 'no page after the look-back is read');
  assert.equal(fetchApi.calls[1].url.searchParams.get('cardId'), CARD_1);

  const all = spendClient(pages);
  const everything = await spendReport(all.astrada, [SUBACCOUNT], { from: '2026-11-01', to: '2026-11-30', lookbackDays: null });
  assert.equal(everything.bySubaccount[SUBACCOUNT].USD.settledMinor, 500);
  assert.deepEqual(all.calls(), ['login', 'listTransactions', 'listTransactions']);
});

// ---------------------------------------------------------------------------------------------
// R16: a whole sandbox run with a receiver for every webhook

const R16 = '16-sandbox-end-to-end.ts';
const TEST_CARD = '00000000-0000-4000-8000-0000000016c1';
const BANK_CARD = '00000000-0000-4000-8000-0000000016c2';
const BANK_ACCOUNT = '00000000-0000-4000-8000-0000000016b1';
const mockExample = (name) => clone(mockOperations().find((o) => o.operationId === name).body);

/** A body with the `_links.self` of its resource, as Astrada sends it. */
const linked = (path, fields) => ({ _links: { self: { href: `${path}/${fields.id}` } }, ...fields });

/** A transaction webhook body: the recorded transaction with these fields and messages. */
function transactionEvent(fields, messages) {
  const transaction = { ...recorded('GET_transactions_id.200.json'), subaccountId: SUBACCOUNT, ...fields };
  transaction._embedded = { messages };
  return transaction;
}

/**
 * Plays Astrada for R16: the mock answers the calls, and the calls that cause webhooks send them,
 * signed, to the recipe's own receiver over HTTP a moment after answering. `skip` names deliveries
 * to leave out; `bankWindowReads` is how many reads of the link stay pending.
 */
async function sandboxPlay({ skip = [], bankWindowReads = 1 } = {}) {
  const { DeliveryLog, webhookEndpoint } = await load(R16);
  const log = new DeliveryLog();
  const secrets = new Map();
  const statuses = [];
  const sent = [];
  let reads = 0;
  let linkId;
  let feedReference;
  // The receiver needs an Astrada client only to verify; it makes no call.
  const receiverClient = new Astrada({ environment: 'sandbox', accountId: 'a', clientId: 'c', clientSecret: 's', fetchApi: createMockFetch() });
  const server = createServer(webhookEndpoint(receiverClient, (id) => secrets.get(id), log));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const deliver = (key, type, data, id = `msg_${key}`) => {
    if (skip.includes(key)) return;
    const body = JSON.stringify(data);
    const headers = { ...signTestWebhook(SECRET, body, { type, id }), 'content-type': 'application/json', 'webhook-subaccount-id': SUBACCOUNT };
    sent.push(new Promise((resolve) => setTimeout(resolve, 5)).then(() =>
      fetch(`${base}/astrada/webhooks/${SUBACCOUNT}`, { method: 'POST', headers, body }).then((r) => statuses.push([key, r.status]))));
  };
  const overrides = {
    createSubaccount: ({ body }) => ({ status: 201, body: subaccount(SUBACCOUNT, body.name) }),
    createWebhook: ({ body }) => ({ status: 201, body: { ...recorded('POST_webhooks.201.json'), ...body, id: 'wh-r16', secret: SECRET } }),
    createNetworkBulkFeed: ({ body }) => {
      feedReference = body.networkReference;
      return { status: 201, body: feedBody({ ...body, networkReference: body.networkReference.replace(/^1_/, '') }) };
    },
    simulateBulkFeedFileVcf: () => {
      // The card first, then the feed's state, then the card again (a retry keeps its id).
      const card = linked('/card-subscriptions', { id: 'sub-test', cardId: TEST_CARD, subaccountId: SUBACCOUNT, state: 'active', enrollmentType: 'network-bulk', networkBulkFeedId: FEED });
      deliver('card', 'cardsubscription.created', card);
      deliver('feed', 'networkbulkfeed.statechanged', linked('/network-bulk-feeds', { id: FEED, subaccountId: SUBACCOUNT, network: 'VISA', oldState: 'submitted', newState: 'active' }));
      deliver('card', 'cardsubscription.created', card);
      return { status: 202 };
    },
    simulateTransaction: () => {
      deliver('auth-message', 'transactionmessage.created', linked('/transaction-messages', { id: 'm-auth', cardId: TEST_CARD, messageType: 'AUTH_REQU', approvalCode: 'A1', bankData: null }));
      deliver('auth', 'transaction.created', transactionEvent({ id: 't-card', cardId: TEST_CARD, status: 'PENDING' }, [{ id: 'm-auth', messageType: 'AUTH_REQU' }]));
      return { body: { messageId: 'm-auth' } };
    },
    simulateTransactionMessage: ({ params }) => {
      assert.equal(params.transactionId, 't-card', 'the clearing goes on the transaction from the webhook');
      deliver('clearing', 'transaction.updated', transactionEvent({ id: 't-card', cardId: TEST_CARD, status: 'SETTLED' }, [{ id: 'm-auth' }, { id: 'm-clear', messageType: 'FINL_ADVC' }]));
      deliver('clearing-message', 'transactionmessage.created', linked('/transaction-messages', { id: 'm-clear', cardId: TEST_CARD, messageType: 'FINL_ADVC', approvalCode: 'A1', bankData: null }));
      return { body: { messageId: 'm-clear' } };
    },
    createBankLink: ({ body }) => {
      linkId = body.id;
      return { status: 201, body: { ...mockExample('createBankLink'), ...body, state: 'pending', hostedLink: 'https://hosted.plaid.example/link/1' } };
    },
    getBankLink: () => {
      reads += 1;
      if (reads <= bankWindowReads) return { body: { ...mockExample('createBankLink'), id: linkId, state: 'pending' } };
      if (reads === bankWindowReads + 1) {
        deliver('bank-card', 'cardsubscription.created', linked('/card-subscriptions', { id: 'sub-bank', cardId: BANK_CARD, subaccountId: SUBACCOUNT, state: 'active', enrollmentType: 'bank-feed' }));
        deliver('link', 'banklink.completed', { bankLinkId: linkId, bankAccounts: [{ id: BANK_ACCOUNT, mask: '4545', type: 'credit', cardIds: [BANK_CARD] }] });
      }
      return { body: { ...mockExample('createBankLink'), id: linkId, state: 'completed' } };
    },
    listBankAccounts: () => {
      const account = mockExample('listBankAccounts').items[0];
      const checking = { ...account, id: 'acct-checking', type: 'checking', cardIds: [], cards: [] };
      const credit = { ...account, id: BANK_ACCOUNT, type: 'credit', mask: '4545', cardIds: [BANK_CARD],
        cards: [{ id: BANK_CARD, subscriptionId: 'sub-bank', last4digits: '4545', network: 'visa', enrollmentType: 'bank-feed' }] };
      return { body: { items: [checking, credit], pagination: { hasMore: false } } };
    },
    simulateTransactionScenario: ({ body }) => {
      assert.deepEqual(body, { scenario: 'expired_auth', subaccountId: SUBACCOUNT, cardId: BANK_CARD, amount: 20000 });
      deliver('bank-auth', 'transaction.created', transactionEvent({ id: 't-bank', cardId: BANK_CARD, status: 'PENDING' }, [{ id: 'm-bank-auth' }]));
      deliver('bank-auth-message', 'transactionmessage.created', linked('/transaction-messages', { id: 'm-bank-auth', cardId: BANK_CARD, messageType: 'AUTH_REQU', approvalCode: 'PUFF2W', bankData: null }));
      return { body: { transactions: [{ messageIds: ['m-bank-auth'] }] } };
    },
    backfillBankAccount: ({ params, body }) => {
      assert.equal(params.bankAccountId, BANK_ACCOUNT);
      assert.deepEqual(body, {});
      const posting = (id, amount, description) => ({ id, bankAccountId: BANK_ACCOUNT, amount, currency: 'USD', description, pending: false, transactionType: 'debit' });
      deliver('posting-hotel', 'banktransaction.created', posting('bt-hotel', 200, 'MARRIOTT'));
      deliver('posting-parking', 'banktransaction.created', posting('bt-parking', 12.75, 'CITY PARKING GARAGE'));
      deliver('early-message', 'transactionmessage.created', linked('/transaction-messages', { id: 'm-early', cardId: BANK_CARD, messageType: 'FINL_ADVC', approvalCode: 'PUFF2W', bankData: { bankTransactionId: 'bt-hotel', provider: 'plaid' } }));
      deliver('early', 'transaction.updated', transactionEvent({ id: 't-bank', cardId: BANK_CARD, status: 'SETTLED' },
        [{ id: 'm-bank-auth', bankData: null }, { id: 'm-early', messageType: 'FINL_ADVC', bankData: { bankTransactionId: 'bt-hotel' } }]));
      deliver('bank-only-message', 'transactionmessage.created', linked('/transaction-messages', { id: 'm-parking', cardId: BANK_CARD, messageType: 'FINL_ADVC', approvalCode: null, bankData: { bankTransactionId: 'bt-parking', provider: 'plaid' } }));
      deliver('bank-only', 'transaction.created', transactionEvent({ id: 't-parking', cardId: BANK_CARD, status: 'SETTLED', network: 'OPEN_BANKING' },
        [{ id: 'm-parking', bankData: { bankTransactionId: 'bt-parking' } }]));
      return { status: 201, body: { id: BANK_ACCOUNT, transactionsProcessed: 1, matchesFound: 0 } };
    },
    triggerBankTransactionWebhooks: ({ params, body }) => {
      assert.equal(params.subaccountId, SUBACCOUNT);
      assert.deepEqual(body, { ids: ['bt-hotel'], webhooks: ['transaction.match.created'] });
      deliver('match', 'transaction.match.created', { matchId: 'match-1', confidence: 'HIGH', score: 0.95, cardTransaction: { id: 'm-bank-auth', cardId: BANK_CARD }, matches: [{ id: 'bt-hotel', bankAccountId: BANK_ACCOUNT }] });
      return { body: { message: '1 match webhook(s) resent', matched: 0, emitted: 0, resent: 1, skipped: 0, failed: [] } };
    },
    deleteBankLink: () => {
      deliver('disconnected', 'bankaccount.state_changed', { bankAccountId: BANK_ACCOUNT, state: 'disconnected', previousState: 'active', reason: 'deleted', expiresAt: null });
      return { status: 204 };
    },
    deleteSubaccount: { status: 204 },
  };
  const fetchApi = createMockFetch({ overrides });
  const astrada = new Astrada({ environment: 'sandbox', accountId: 'test-account', clientId: 'test-client', clientSecret: 'test-secret', fetchApi, maxRetries: 0 });
  const calls = () => fetchApi.calls.map((c) => c.operationId);
  const close = async () => {
    await Promise.all(sent);
    server.close();
  };
  return { astrada, log, secrets, statuses, close, calls, feedReference: () => feedReference, fetchApi };
}

const R16_FAST = { timeoutMs: 1500, pollMs: 1, cleanupListenMs: 50, now: () => new Date('2026-12-01T10:00:00Z') };

recipe(R16, 'the whole run: every expected webhook is seen, each once, in arrival order, then clean-up', async () => {
  const { runSandboxEndToEnd, summaryTable, ALL_EVENT_TYPES } = await load(R16);
  const play = await sandboxPlay({ bankWindowReads: 2 });
  const shown = [];
  try {
    const result = await runSandboxEndToEnd(play.astrada, {
      ...R16_FAST,
      receiverBaseUrl: 'https://hooks.northwind.example/',
      log: play.log,
      secrets: play.secrets,
      showBankWindow: (...args) => shown.push(args),
    });

    assert.deepEqual(result.missing, []);
    assert.equal(result.expectations.length, 17);
    assert.ok(result.expectations.every((e) => e.seen && /\.mdx:\d+$/.test(e.source)));
    assert.deepEqual(play.calls(), [
      'login', 'createSubaccount', 'createWebhook', 'createNetworkBulkFeed', 'simulateBulkFeedFileVcf',
      'simulateTransaction', 'simulateTransactionMessage',
      'createBankLink', 'getBankLink', 'getBankLink', 'getBankLink', 'listBankAccounts',
      'simulateTransactionScenario', 'backfillBankAccount', 'triggerBankTransactionWebhooks',
      'deleteBankLink', 'deleteSubaccount',
    ]);
    const [, , createWebhook, createFeed, simulateFeed, simulateAuth] = play.fetchApi.calls;
    assert.deepEqual(createWebhook.body, {
      url: `https://hooks.northwind.example/astrada/webhooks/${SUBACCOUNT}`, subaccountId: SUBACCOUNT,
      eventTypes: ALL_EVENT_TYPES, enabled: true, description: 'Northwind sandbox walkthrough',
    });
    assert.equal(ALL_EVENT_TYPES.length, 13);
    assert.ok(!ALL_EVENT_TYPES.includes("transaction.match.deleted"), "not a registered event type (sandbox refuses it)");
    assert.match(createFeed.body.networkReference, /^1_\d{3}_\d{2}_\d{4}$/);
    assert.deepEqual(simulateFeed.body, { networkReference: createFeed.body.networkReference, cardCount: 0, newCardCount: 1, transactionsPerCard: 0 });
    assert.equal(simulateAuth.body.cardId, TEST_CARD, 'the card comes from the cardsubscription.created webhook');
    assert.equal(simulateAuth.body.type, 'authorization');

    // The bank window: the hosted link and Plaid's custom login, postings dated yesterday.
    assert.equal(shown.length, 1);
    const [link, username, password] = shown[0];
    assert.equal(link, 'https://hosted.plaid.example/link/1');
    assert.equal(username, 'user_custom');
    const fixture = JSON.parse(password).override_accounts[0];
    assert.equal(fixture.meta.mask, '4545');
    assert.deepEqual(fixture.transactions.map((t) => [t.date_posted, t.amount]), [['2026-11-30', 200], ['2026-11-30', 12.75]]);

    // 18 distinct deliveries (the repeated card one is answered and not recorded twice), plus the
    // clean-up's disconnect while the webhook still existed.
    assert.equal(play.log.deliveries.length, 18);
    assert.deepEqual(play.log.deliveries.map((d) => d.seq), Array.from({ length: 18 }, (_, i) => i + 1));
    assert.equal(play.log.deliveries.filter((d) => d.id === 'msg_card').length, 1);
    assert.equal(play.log.deliveries.at(-1).type, 'bankaccount.state_changed');
    assert.deepEqual(result.state, {
      subaccountId: SUBACCOUNT, webhookId: 'wh-r16', feedId: FEED, networkReference: createFeed.body.networkReference,
      testCardId: TEST_CARD, cardTransactionId: 't-card', bankLinkId: result.state.bankLinkId,
      bankAccountId: BANK_ACCOUNT, bankAccountMask: '4545', bankCardId: BANK_CARD,
      bankAuthTransactionId: 't-bank', matchedBankTransactionId: 'bt-hotel',
    });
    assert.match(result.state.bankLinkId, /^northwind-walkthrough-[0-9a-f]{8}$/);
    assert.deepEqual(result.cleanup, [`deleted bank link ${result.state.bankLinkId}`, `deleted subaccount ${SUBACCOUNT} and everything under it`]);

    // The table: one row per delivery, joined to what the run made.
    const table = summaryTable(play.log, result.state).split('\n');
    assert.equal(table.length, 2 + 18);
    assert.match(table[0], /^#\s+time \(UTC\)\s+event type\s+delivery id\s+resource id\s+joins to$/);
    const joins = play.log.deliveries.map((d) => `${d.type}: ${table[d.seq + 1].split(/\s{2,}/).at(-1)}`);
    for (const expected of [
      'networkbulkfeed.statechanged: the bulk feed: submitted to active',
      'transaction.updated: test card purchase on test card, SETTLED',
      'transaction.updated: 200.00 authorization on bank card ****4545, SETTLED, bank posting bt-hotel',
      'transaction.created: bank-only movement on bank card ****4545, SETTLED, bank posting bt-parking',
      'banklink.completed: the bank link, 1 account(s)',
      'banktransaction.created: posting 12.75 USD "CITY PARKING GARAGE" on account ****4545',
      'transaction.match.created: HIGH match: card message m-bank-auth to bank posting bt-hotel',
      'bankaccount.state_changed: bank account ****4545: active to disconnected (deleted)',
    ]) {
      assert.ok(joins.includes(expected), `${expected}\nnot in:\n${joins.join('\n')}`);
    }
    // Every delivery was answered 204, the repeat included.
    await play.close();
    assert.ok(play.statuses.length === 19 && play.statuses.every(([, status]) => status === 204), JSON.stringify(play.statuses));
  } finally {
    await play.close();
  }
});

recipe(R16, 'a webhook that never comes is listed as missing, and the clean-up still runs', async () => {
  const { runSandboxEndToEnd } = await load(R16);
  const play = await sandboxPlay({ skip: ['match', 'bank-only'] });
  try {
    const result = await runSandboxEndToEnd(play.astrada, { ...R16_FAST, timeoutMs: 300, receiverBaseUrl: 'https://hooks.northwind.example', log: play.log, secrets: play.secrets });
    assert.deepEqual(result.missing, ['transaction.created (SETTLED, OPEN_BANKING, bank-only)', 'transaction.match.created (on request)']);
    assert.deepEqual(play.calls().slice(-2), ['deleteBankLink', 'deleteSubaccount']);
  } finally {
    await play.close();
  }
});

recipe(R16, 'a failed call still deletes what was made, then throws with the clean-up attached', async () => {
  const { runSandboxEndToEnd } = await load(R16);
  const { astrada, calls } = mockClient({
    createSubaccount: { status: 201, body: subaccount(SUBACCOUNT, 'x') },
    createWebhook: { status: 201, body: { ...recorded('POST_webhooks.201.json'), id: 'wh-r16', secret: SECRET } },
    createNetworkBulkFeed: { status: 403, body: { title: 'Forbidden', detail: 'missing scope' } },
    deleteSubaccount: { status: 204 },
  });
  await assert.rejects(
    runSandboxEndToEnd(astrada, { ...R16_FAST, receiverBaseUrl: 'https://hooks.northwind.example', log: new (await load(R16)).DeliveryLog(), secrets: new Map() }),
    (error) => error.status === 403 && error.cleanup[0] === `deleted subaccount ${SUBACCOUNT} and everything under it`,
  );
  assert.deepEqual(calls(), ['login', 'createSubaccount', 'createWebhook', 'createNetworkBulkFeed', 'deleteSubaccount']);
});

recipe(R16, 'the receiver: 404 before the webhook exists, 400 for a changed body, kept when unreadable', async () => {
  const { receiveDelivery, DeliveryLog } = await load(R16);
  const { astrada } = mockClient();
  const log = new DeliveryLog();
  const secrets = new Map();
  const body = transactionBody();
  const headers = signTestWebhook(SECRET, body, { type: 'transaction.created', id: 'msg_r16' });
  assert.equal(receiveDelivery(astrada, (id) => secrets.get(id), log, SUBACCOUNT, Buffer.from(body), headers), 404);
  secrets.set(SUBACCOUNT, SECRET);
  assert.equal(receiveDelivery(astrada, (id) => secrets.get(id), log, SUBACCOUNT, Buffer.from(body + ' '), headers), 400);
  assert.equal(receiveDelivery(astrada, (id) => secrets.get(id), log, SUBACCOUNT, Buffer.from(body), headers), 204);
  assert.equal(receiveDelivery(astrada, (id) => secrets.get(id), log, SUBACCOUNT, Buffer.from(body), headers), 204);
  const mismatched = signTestWebhook(SECRET, body, { type: 'transactionmessage.created' });
  assert.equal(receiveDelivery(astrada, (id) => secrets.get(id), log, SUBACCOUNT, Buffer.from(body), mismatched), 204);
  assert.equal(log.deliveries.length, 1);
  assert.equal(log.kept.length, 1);
  // A wait sees a delivery that is already here, and gives up on time for one that is not.
  assert.equal((await log.waitFor((d) => d.id === 'msg_r16', 10)).seq, 1);
  assert.equal(await log.waitFor((d) => d.id === 'never', 10), undefined);
});

recipe(R16, 'the HTTP endpoint refuses a body over the cap with 413; the waits end when the run is stopped', async () => {
  const { webhookEndpoint, DeliveryLog, MAX_BODY_BYTES, pause } = await load(R16);
  const { astrada } = mockClient();
  const log = new DeliveryLog();
  const server = createServer(webhookEndpoint(astrada, (id) => (id === SUBACCOUNT ? SECRET : undefined), log));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const body = transactionBody();
    const headers = signTestWebhook(SECRET, body, { type: 'transaction.created' });
    const url = `http://127.0.0.1:${server.address().port}/astrada/webhooks/${SUBACCOUNT}`;
    assert.equal((await fetch(url, { method: 'POST', headers, body: 'x'.repeat(MAX_BODY_BYTES + 1) })).status, 413);
    assert.equal((await fetch(url, { method: 'POST', headers, body })).status, 204);
    assert.equal(log.deliveries.length, 1);
  } finally {
    server.close();
  }
  // The clean-up's listen and the bank-link polling use this wait: Ctrl-C ends it at once.
  const stop = new AbortController();
  const started = Date.now();
  setTimeout(() => stop.abort(), 20);
  await pause(60_000, stop.signal);
  assert.ok(Date.now() - started < 5_000, 'the wait ended when the signal was aborted');
});

// Recipes 1, 2 and 16 read the delivery path with the URL parser and trim slashes with string
// methods; the accepted paths and URLs are the ones the earlier regular expressions gave.
test('recipes 1 and 16 read the subaccount id from the delivery path; 2 and 16 trim trailing slashes', async () => {
  const oldPath = /^\/astrada\/webhooks\/([0-9A-Za-z-]+)$/;
  const targets = ['/astrada/webhooks/sub-1', '/astrada/webhooks/ABC-123-xyz', '/astrada/webhooks/', '/astrada/webhooks/sub-1/',
    '/astrada/webhooks/sub-1?x=1', '/astrada/webhooks/sub-1?', '/astrada/webhooks/sub-1#f', '/astrada/webhooks/sub_1',
    '/astrada/webhooks/sub%2D1', '/astrada/webhooks/sub%2F1', '/astrada/webhooks/a/b', '/astrada/webhook/sub-1',
    '/Astrada/webhooks/sub-1', '//astrada/webhooks/sub-1', '/x/../astrada/webhooks/sub-1', '/astrada/./webhooks/sub-1',
    '\\astrada\\webhooks\\sub-1', 'http://host/astrada/webhooks/sub-1', 'astrada/webhooks/sub-1', '', '/astrada/webhooks/sub 1',
    '/astrada/webhooks/sübaccount', 'http://['];
  for (const recipe of [R1, '16-sandbox-end-to-end.ts']) {
    const { deliverySubaccountId } = await load(recipe);
    for (const target of targets) {
      assert.equal(deliverySubaccountId(target), oldPath.exec(target)?.[1], `${recipe} ${JSON.stringify(target)}`);
    }
  }
  for (const recipe of [R2, '16-sandbox-end-to-end.ts']) {
    const { webhookUrlFor } = await load(recipe);
    for (const base of [RECEIVER, `${RECEIVER}/`, `${RECEIVER}///`, `${RECEIVER}/hooks/`, '', '/', 'https://h.example/a/b']) {
      assert.equal(webhookUrlFor(base, 'sub 1'), `${base.replace(/\/+$/, '')}/astrada/webhooks/sub%201`, `${recipe} ${base}`);
    }
  }
});

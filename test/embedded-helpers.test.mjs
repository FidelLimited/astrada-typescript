// Reading links and `_embedded` without URL parsing: messageIds, astrada.transactions.messages,
// expanded and webhookMessages (SHIP-7763, the four-SDK contract of 2026-12-08). Every answer
// comes from the SDK's own mock fetch (@astrada.co/ts-astrada-sdk/testing); nothing goes to an
// Astrada host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const sdk = require('../dist/index.js');
const { createMockFetch, signTestWebhook } = require('../dist/testing/index.js');

const recorded = (name) => JSON.parse(readFileSync(new URL(`./recorded/${name}`, import.meta.url), 'utf8')).body;
const clone = (value) => JSON.parse(JSON.stringify(value));
// A made-up test secret, built at run time (the one the SDK's other tests use).
const SECRET = 'whsec_' + Buffer.from('standin webhook secret, 32 bytes').toString('base64');

/** A client on the mock fetch; `reads()` lists the message ids read, in order. */
function mockClient(overrides = {}) {
  const fetchApi = createMockFetch({ overrides });
  const astrada = new sdk.Astrada({
    environment: 'sandbox', accountId: 'test-account', clientId: 'test-client', clientSecret: 'test-secret',
    fetchApi, maxRetries: 0, webhookSecret: SECRET,
  });
  const reads = () => fetchApi.calls.filter((c) => c.operationId === 'getTransactionMessage').map((c) => c.params.transactionMessageId);
  return { astrada, fetchApi, reads };
}

/** The recorded transaction with these message links. */
function transactionWith(links) {
  const t = clone(recorded('GET_transactions_id.200.json'));
  delete t._embedded;
  t._links.messages = links;
  return t;
}

// ---------------------------------------------------------------------------------------------
// messageIds

test('messageIds: bare-path and full-URL links, as objects or bare strings, in link order', () => {
  const t = transactionWith([
    { href: '/transaction-messages/m-1' },
    { href: 'https://api.sandbox.astrada.co/transaction-messages/m-2?view=full#top' },
    '/transaction-messages/m-3',
    'https://api.sandbox.astrada.co/transaction-messages/m-4',
  ]);
  assert.deepEqual(sdk.messageIds(t), ['m-1', 'm-2', 'm-3', 'm-4']);
});

test('messageIds: a link with no id is skipped', () => {
  const t = transactionWith([
    { href: '' },
    {},
    null,
    { href: 42 },
    '/transaction-messages/',
    'https://api.sandbox.astrada.co',
    { href: '/transaction-messages/m-5' },
  ]);
  assert.deepEqual(sdk.messageIds(t), ['m-5']);
});

test('messageIds: a trailing slash is ignored and the id is percent-decoded', () => {
  const t = transactionWith([
    '/transaction-messages/m-1/',
    { href: 'https://api.sandbox.astrada.co/transaction-messages/m-2/?view=full' },
    '/transaction-messages/m%203',
    '/transaction-messages/m%E0%A4%A',
    '/transaction-messages//',
    'https://api.sandbox.astrada.co/transaction-messages/',
  ]);
  // A segment that does not decode is kept as sent; a path ending at the collection has no id.
  assert.deepEqual(sdk.messageIds(t), ['m-1', 'm-2', 'm 3', 'm%E0%A4%A']);
});

test('messageIds: a transaction without message links has none', () => {
  assert.deepEqual(sdk.messageIds(transactionWith([])), []);
  assert.deepEqual(sdk.messageIds({ _links: {} }), []);
  assert.deepEqual(sdk.messageIds({}), []);
  assert.deepEqual(sdk.messageIds({ _links: { messages: 'not a list' } }), []);
  assert.deepEqual(sdk.messageIds(undefined), []);
});

test('messageIds reads the recorded transaction', () => {
  const t = recorded('GET_transactions_id.200.json');
  const ids = sdk.messageIds(t);
  assert.equal(ids.length, t._links.messages.length);
  t._links.messages.forEach((link, i) => assert.ok(link.href.endsWith(`/${ids[i]}`)));
});

// ---------------------------------------------------------------------------------------------
// astrada.transactions.messages

const message = (id, createdDateTime) => ({ ...clone(recorded('GET_transaction-messages_id.200.json')), id, createdDateTime });

test('transactions.messages: one read per link, one at a time, sorted by createdDateTime', async () => {
  const times = { 'm-clear': '2026-11-29T05:00:00.000Z', 'm-auth': '2026-11-28T03:26:10.145Z', 'm-rev': '2026-11-28T09:00:00.000Z' };
  let inFlight = 0;
  let most = 0;
  const { astrada, reads } = mockClient({
    getTransactionMessage: async ({ params }) => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 2));
      inFlight -= 1;
      return { body: message(params.transactionMessageId, times[params.transactionMessageId]) };
    },
  });
  const t = transactionWith(['/transaction-messages/m-clear', { href: 'https://api.sandbox.astrada.co/transaction-messages/m-auth' }, { href: '/transaction-messages/m-rev' }]);

  const messages = await astrada.transactions.messages(t);

  assert.deepEqual(reads(), ['m-clear', 'm-auth', 'm-rev'], 'read in link order');
  assert.equal(most, 1, 'one read at a time');
  assert.deepEqual(messages.map((m) => m.id), ['m-auth', 'm-rev', 'm-clear']);
});

test('transactions.messages: an unreadable time sorts last; equal times keep link order', async () => {
  const times = { a: 'not a time', b: '2026-11-28T03:00:00.000Z', c: undefined, d: '2026-11-28T03:00:00.000Z', e: '2026-11-27T00:00:00.000Z' };
  const { astrada } = mockClient({
    getTransactionMessage: ({ params }) => {
      const body = message(params.transactionMessageId, times[params.transactionMessageId]);
      if (times[params.transactionMessageId] === undefined) delete body.createdDateTime;
      return { body };
    },
  });
  const messages = await astrada.transactions.messages(transactionWith(['a', 'b', 'c', 'd', 'e'].map((id) => ({ href: `/transaction-messages/${id}` }))));
  assert.deepEqual(messages.map((m) => m.id), ['e', 'b', 'd', 'a', 'c']);
});

test('transactions.messages: a link with no id is skipped, and no links means no reads', async () => {
  const { astrada, reads } = mockClient({ getTransactionMessage: ({ params }) => ({ body: message(params.transactionMessageId, '2026-11-28T03:00:00.000Z') }) });
  assert.deepEqual(await astrada.transactions.messages(transactionWith([])), []);
  const messages = await astrada.transactions.messages(transactionWith([{ href: '' }, '/transaction-messages/m-1']));
  assert.deepEqual(messages.map((m) => m.id), ['m-1']);
  assert.deepEqual(reads(), ['m-1']);
});

test('transactions.messages: an error from a read is thrown unchanged and stops the reads', async () => {
  const { astrada, reads } = mockClient({
    getTransactionMessage: ({ params }) => (params.transactionMessageId === 'm-2'
      ? { status: 404, body: { title: 'Not Found', status: 404, detail: 'no such message' } }
      : { body: message(params.transactionMessageId, '2026-11-28T03:00:00.000Z') }),
  });
  const t = transactionWith(['m-1', 'm-2', 'm-3'].map((id) => ({ href: `/transaction-messages/${id}` })));
  await assert.rejects(astrada.transactions.messages(t), (error) => {
    assert.ok(error instanceof sdk.NotFoundError);
    assert.equal(error.status, 404);
    return true;
  });
  assert.deepEqual(reads(), ['m-1', 'm-2']);
});

test('transactions.messages works when passed on its own', async () => {
  const { astrada } = mockClient({ getTransactionMessage: ({ params }) => ({ body: message(params.transactionMessageId, '2026-11-28T03:00:00.000Z') }) });
  const { messages } = astrada.transactions;
  assert.deepEqual((await messages(transactionWith(['/transaction-messages/x']))).map((m) => m.id), ['x']);
  assert.ok(astrada.transactions instanceof sdk.TransactionsResource);
});

// ---------------------------------------------------------------------------------------------
// expanded

test('expanded: a transaction got with expand has its card, card subscription and cardholder', async () => {
  const card = recorded('GET_cards_id.200.json');
  const subscription = clone(recorded('GET_card-subscriptions.200.json')._embedded.cardSubscriptions[0]);
  const cardholder = { firstName: 'Ada', lastName: 'Lovelace', email: null, postalCode: null, corporate: null };
  const { astrada } = mockClient({
    getTransaction: () => ({ body: { ...recorded('GET_transactions_id.200.json'), _embedded: { card, cardSubscription: subscription, cardholder } } }),
  });
  const t = await astrada.transactions.get('t-1', { expand: ['cardSubscription', 'card', 'cardholder'] });
  const found = sdk.expanded(t);
  assert.deepEqual(found, { cardSubscription: subscription, card, cardholder });
  assert.notEqual(found, t._embedded, 'a new object, not the raw _embedded');
});

test('expanded: an absent expand key is undefined; no _embedded gives an empty object', async () => {
  const { astrada } = mockClient({
    getTransaction: () => ({ body: { ...recorded('GET_transactions_id.200.json'), _embedded: { card: recorded('GET_cards_id.200.json') } } }),
  });
  const withCard = sdk.expanded(await astrada.transactions.get('t-1', { expand: ['card', 'cardholder'] }));
  assert.ok(withCard.card);
  assert.equal(withCard.cardholder, undefined, 'asked for, but the card has no cardholder');
  assert.equal('cardholder' in withCard, false);

  const plain = clone(recorded('GET_transactions_id.200.json'));
  delete plain._embedded;
  assert.deepEqual(sdk.expanded(plain), {});
  assert.equal(sdk.expanded(plain).card, undefined);
});

test('expanded: card subscriptions and cards from list and get', async () => {
  const card = clone(recorded('GET_cards_id.200.json'));
  const cardholder = { firstName: 'Ada', lastName: 'Lovelace' };
  const subscription = clone(recorded('GET_card-subscriptions.200.json')._embedded.cardSubscriptions[0]);
  const { astrada } = mockClient({
    listCardSubscriptions: () => ({ body: { _embedded: { cardSubscriptions: [{ ...subscription, _embedded: { card } }, subscription] }, _links: { self: { href: '/card-subscriptions' } }, totalItems: 2 } }),
    getCard: () => ({ body: { ...card, _embedded: { cardholder } } }),
  });
  const page = await astrada.cardSubscriptions.list({ expand: ['card'] });
  assert.deepEqual(page.items.map((s) => sdk.expanded(s).card?.id), [card.id, undefined]);
  assert.deepEqual(sdk.expanded(await astrada.cards.get(card.id, { expand: ['cardholder'] })), { cardholder });
});

test('expanded: a body that does not fit gives what it can, never an exception', () => {
  assert.deepEqual(sdk.expanded({ _embedded: null }), {});
  assert.deepEqual(sdk.expanded({ _embedded: 'card' }), {});
  assert.deepEqual(sdk.expanded({ _embedded: [1] }), {});
  assert.deepEqual(sdk.expanded({ _embedded: { card: null, cardholder: { id: 'h' }, messages: [] } }), { cardholder: { id: 'h' } });
  assert.deepEqual(sdk.expanded(undefined), {});
});

// ---------------------------------------------------------------------------------------------
// webhookMessages

/** A verified delivery of `type` with body `data`, through the client's own verify. */
function deliver(astrada, type, data) {
  const body = JSON.stringify(data);
  return astrada.webhooks.verify(body, signTestWebhook(SECRET, body, { type }));
}

const embeddedMessage = (id, extra = {}) => ({ _links: { self: { href: `/transaction-messages/${id}` } }, id, messageType: 'AUTH_REQU', network: 'VISA', result: 'APPROVED', superseded: false, ...extra });

test('webhookMessages: a transaction webhook with messages gives them as sent', async () => {
  const { astrada } = mockClient();
  const messages = [embeddedMessage('m-1'), embeddedMessage('m-2', { messageType: 'FINL_ADVC', bankData: { bankTransactionId: 'b-1' } })];
  for (const type of ['transaction.created', 'transaction.updated']) {
    const event = deliver(astrada, type, { ...recorded('GET_transactions_id.200.json'), _embedded: { messages } });
    assert.deepEqual(sdk.webhookMessages(event), messages);
  }
  // Through a handler too.
  const seen = [];
  astrada.webhooks.on('transaction.updated', (event) => { seen.push(...sdk.webhookMessages(event).map((m) => m.id)); });
  const body = JSON.stringify({ ...recorded('GET_transactions_id.200.json'), _embedded: { messages } });
  await astrada.webhooks.handle(body, signTestWebhook(SECRET, body, { type: 'transaction.updated' }));
  assert.deepEqual(seen, ['m-1', 'm-2']);
});

test('webhookMessages: a transaction webhook without messages gives an empty list', () => {
  const { astrada } = mockClient();
  const bare = clone(recorded('GET_transactions_id.200.json'));
  delete bare._embedded;
  assert.deepEqual(sdk.webhookMessages(deliver(astrada, 'transaction.created', bare)), []);
  assert.deepEqual(sdk.webhookMessages(deliver(astrada, 'transaction.updated', { ...bare, _embedded: {} })), []);
  assert.deepEqual(sdk.webhookMessages(deliver(astrada, 'transaction.updated', { ...bare, _embedded: { card: recorded('GET_cards_id.200.json') } })), []);
});

test('webhookMessages: other event types give an empty list', () => {
  const { astrada } = mockClient();
  const tm = recorded('GET_transaction-messages_id.200.json');
  const { _links, ...withoutLinks } = tm;
  void _links;
  const event = deliver(astrada, 'transactionmessage.created', { ...withoutLinks, _embedded: { messages: [embeddedMessage('m-1')] } });
  assert.equal(event.type, 'transactionmessage.created');
  assert.deepEqual(sdk.webhookMessages(event), []);
  assert.deepEqual(sdk.webhookMessages({ type: 'cardholder.updated', data: { _embedded: { messages: [embeddedMessage('m-1')] } } }), []);
});

test('webhookMessages: a body that does not fit never throws', () => {
  const { astrada } = mockClient();
  const t = clone(recorded('GET_transactions_id.200.json'));
  assert.deepEqual(sdk.webhookMessages(deliver(astrada, 'transaction.created', { ...t, _embedded: { messages: { id: 'm-1' } } })), []);
  assert.deepEqual(sdk.webhookMessages(deliver(astrada, 'transaction.created', { ...t, _embedded: 'messages' })), []);
  assert.deepEqual(sdk.webhookMessages({ type: 'transaction.created', data: null }), []);
  assert.deepEqual(sdk.webhookMessages({ type: 'transaction.created', data: 'text' }), []);
  assert.deepEqual(sdk.webhookMessages(undefined), []);
  // Entries that are not objects are dropped, so `message.id` is always safe to read.
  assert.deepEqual(
    sdk.webhookMessages({ type: 'transaction.updated', data: { _embedded: { messages: [{ id: 'm-1' }, 'odd', null, 7, ['x'], { id: 'm-2' }] } } }),
    [{ id: 'm-1' }, { id: 'm-2' }],
  );
});

// ---------------------------------------------------------------------------------------------
// Exports

test('the helpers are exported from the CommonJS and ES module builds', async () => {
  const esm = await import('@astrada.co/ts-astrada-sdk');
  for (const name of ['messageIds', 'expanded', 'webhookMessages', 'TransactionsResource']) {
    assert.equal(typeof sdk[name], 'function', `CommonJS ${name}`);
    assert.equal(typeof esm[name], 'function', `ESM ${name}`);
  }
});

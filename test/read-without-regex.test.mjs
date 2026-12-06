// The SDK reads API data (paths, self links, timestamps, scopes, network names) with string and URL
// methods, not regular expressions. Each test below keeps the regular expression the SDK used before
// as an oracle and checks the new reader gives the same answer on the edge cases it handled:
// encoded segments, trailing slashes, partly templated segments, offsets and fractional seconds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sdk = require('../dist/index.js');
const { matchPathTemplate } = require('../dist/path-template.js');
const { eventTypesOfBody, eventTypeMismatch } = require('../dist/webhook-body-type.js');
const testing = require('@astrada.co/ts-astrada-sdk/testing');

const creds = { accountId: 'acct-1', clientId: 'c', clientSecret: 's' };

/** The regular expression src/testing built from a template before. */
function oldTemplatePattern(template) {
  const names = [];
  const source = template.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{([^}]+)\}/g, (_, name) => {
    names.push(name);
    return '([^/]+)';
  });
  return { pattern: new RegExp(`^${source}$`), names };
}

test('matchPathTemplate matches segment by segment, as the template patterns did', () => {
  const templates = ['/subaccounts/{subaccountId}', '/cards/{cardId}/cardholder', '/jobs/{jobId}:cancel', '/a/{x}:{y}',
    '/simulate/transactions', '/v1.0/{id}', '/x/pre-{id}-post'];
  const paths = ['/subaccounts/s1', '/subaccounts/a%2Fb', '/subaccounts/a%20b', '/subaccounts/s1/', '/subaccounts/', '/subaccounts',
    '/subaccounts//s1', '/subaccounts/s1/extra', '/Subaccounts/s1', '/cards/c1/cardholder', '/cards/c1/cardholder/', '/cards//cardholder',
    '/jobs/j1:cancel', '/jobs/:cancel', '/jobs/j1:cancelx', '/jobs/j:1:cancel', '/a/x:y', '/a/x:y:z', '/a/:y', '/a/x:', '/a/:',
    '/simulate/transactions', '/simulate/transactions/', '/v1.0/i', '/v1x0/i', '/x/pre-1-post', '/x/pre--post', '/x/pre-a-post-post', '', '/'];
  for (const template of templates) {
    const { pattern, names } = oldTemplatePattern(template);
    for (const path of paths) {
      const m = pattern.exec(path);
      const expected = m ? Object.fromEntries(names.map((name, i) => [name, m[i + 1]])) : undefined;
      assert.deepEqual(matchPathTemplate(template, path), expected, `${template} ${path}`);
    }
  }
  // Values come back as they are in the path (not decoded).
  assert.deepEqual(matchPathTemplate('/subaccounts/{id}', '/subaccounts/a%2Fb'), { id: 'a%2Fb' });
});

test('the sandbox-only routes of RequestApi.send match by template, in lower case, on the decoded path', async () => {
  const fetchApi = async () => new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  const production = new sdk.RequestApi(new sdk.Configuration({ environment: 'production', accessToken: 't', fetchApi }));
  for (const [method, path] of [['DELETE', '/SUBACCOUNTS/S1'], ['DELETE', '/subaccounts/a%20b'], ['DELETE', '/subaccounts/s1/'],
    ['POST', '/simulate/transactions/T1'], ['DELETE', '/Network-Bulk-Feeds/f1'], ['POST', '/simulate/ingestion/amex-gl']]) {
    await assert.rejects(production.send(method, path), sdk.SandboxOnlyError, `${method} ${path}`);
  }
  for (const [method, path] of [['GET', '/subaccounts/s1'], ['DELETE', '/subaccounts/s1/extra'], ['DELETE', '/subaccounts'],
    ['DELETE', '/card-subscriptions'], ['POST', '/simulated/transactions'], ['DELETE', '/cards/c1']]) {
    assert.deepEqual(await production.send(method, path), { ok: true }, `${method} ${path}`);
  }
});

test('createMockFetch matches templates by segment, decodes parameters, and finds the login after any prefix', async () => {
  const fetchApi = testing.createMockFetch();
  const cfg = new sdk.Configuration({ ...creds, environment: 'sandbox', fetchApi });
  await new sdk.SubaccountsApi(cfg).getSubaccount({ subaccountId: 'a/b c%' });
  const call = fetchApi.calls.find((c) => c.operationId === 'getSubaccount');
  assert.equal(call.url.pathname, '/subaccounts/a%2Fb%20c%25');
  assert.deepEqual(call.params, { subaccountId: 'a/b c%' });
  assert.equal((await fetchApi('https://api.sandbox.astrada.co/subaccounts/s1/')).status, 404); // trailing slash
  assert.equal((await fetchApi('https://api.sandbox.astrada.co/subaccounts//')).status, 404); // empty segment
  const post = { method: 'POST' };
  assert.equal((await fetchApi('https://h.example/auth/realms/r/protocol/openid-connect/token', post)).status, 200);
  assert.equal((await fetchApi('https://h.example/any/prefix/auth/realms/r/protocol/openid-connect/token', post)).status, 200);
  assert.equal((await fetchApi('https://h.example/auth/realms//protocol/openid-connect/token', post)).status, 404);
  assert.equal((await fetchApi('https://h.example/auth/realms/r/protocol/openid-connect/token/', post)).status, 404);
  assert.equal((await fetchApi('https://h.example/auth/realms/r/x/protocol/openid-connect/token', post)).status, 404);
  assert.equal(fetchApi.calls.filter((c) => c.operationId === 'login').length, 3);
  // A basePath with trailing slashes is stripped as before.
  const prefixed = testing.createMockFetch({ basePath: 'http://127.0.0.1:4010/astrada///' });
  assert.equal((await prefixed('http://127.0.0.1:4010/astrada/subaccounts/s1')).status, 200);
  assert.equal(prefixed.calls[0].operationId, 'getSubaccount');
});

test('a self link is classified by its URL path, compared by segment', () => {
  const old = [
    [/^\/transactions\/[^/]+$/, 'transaction.created'],
    [/^\/transaction-messages\/[^/]+$/, 'transactionmessage.created'],
    [/^\/card-subscriptions\/[^/]+$/, 'cardsubscription.created'],
    [/^\/cards\/[^/]+\/cardholder$/, 'cardholder.updated'],
    [/^\/network-bulk-feeds\/[^/]+$/, 'networkbulkfeed.statechanged'],
  ];
  const hrefs = ['/transactions/t1', 'https://api.astrada.co/transactions/t1', '/transactions/t1/', '/transactions/', '/transactions/a%2Fb',
    '/transactions/t1?x=1', '/transactions/t1#f', '/transactions/t1/messages', '/Transactions/t1', 'transactions/t1', '/x/../transactions/t1',
    '/transaction-messages/m1', '/card-subscriptions/s1', '/cards/c1/cardholder', '/cards/c1/cardholder/', '/cards//cardholder',
    '/network-bulk-feeds/f1', '//host.example/transactions/t1', 'https://api.astrada.co/v1/transactions/t1'];
  for (const href of hrefs) {
    const path = new URL(href, 'https://placeholder.invalid').pathname;
    const expected = old.find(([pattern]) => pattern.test(path))?.[1];
    const body = { id: 'x', _links: { self: { href } } };
    assert.equal(eventTypesOfBody(body)?.[0], expected, href);
    if (expected) {
      assert.equal(eventTypeMismatch({ ...body, newState: 'x' }, expected), undefined, href);
    }
  }
});

/** TransactionDateTime.parse as it was, with its regular expression, for comparison. */
function oldParse(raw) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(raw);
  if (!m) return 'refused';
  const fraction = (m[7] ?? '').padEnd(3, '0').slice(0, 3);
  const parts = [m[1], m[2], m[3], m[4], m[5], m[6] ?? '0', fraction].map(Number);
  let offset = null;
  if (m[8] === 'Z') offset = 0;
  else if (m[8]) {
    const digits = m[8].slice(1).replace(':', '');
    const hours = Number(digits.slice(0, 2));
    const minutes = Number(digits.slice(2, 4));
    if (hours > 18 || minutes > 59) return 'refused';
    offset = (m[8][0] === '-' ? -1 : 1) * (hours * 60 + minutes);
  }
  const [year, month, day, hour, minute, second] = parts;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (month < 1 || month > 12 || check.getUTCDate() !== day || check.getUTCMonth() !== month - 1 || hour > 23 || minute > 59 || second > 59) return 'refused';
  return { parts, offset };
}

function newParse(raw) {
  try {
    const d = sdk.TransactionDateTime.parse(raw);
    return { parts: [d.year, d.month, d.day, d.hour, d.minute, d.second, d.millisecond], offset: d.offsetMinutes };
  } catch (e) {
    assert.ok(e instanceof RangeError, String(e));
    return 'refused';
  }
}

test('TransactionDateTime reads by position and accepts exactly what its pattern did', () => {
  const cases = [
    '2026-01-01T10:00', '2026-01-01T10:00Z', '2026-01-01T10:00+05:30', '2026-01-01T10:00:05', '2026-01-01T10:00:05Z',
    '2026-01-01T10:00:05.1', '2026-01-01T10:00:05.12', '2026-01-01T10:00:05.123', '2026-01-01T10:00:05.1239', '2026-01-01T10:00:05.123456789',
    '2026-01-01T10:00:05.1234567890', '2026-01-01T10:00:05.', '2026-01-01T10:00:05.Z', '2026-01-01T10:00.5', '2026-01-01T10:00:05.5Z',
    '2026-01-01T10:00:05+0530', '2026-01-01T10:00:05-05:00', '2026-01-01T10:00:05-0000', '2026-01-01T10:00:05+18:00', '2026-01-01T10:00:05+19:00',
    '2026-01-01T10:00:05+05:60', '2026-01-01T10:00:05+5:30', '2026-01-01T10:00:05+05:3', '2026-01-01T10:00:05+05:300', '2026-01-01T10:00:05+05::30',
    '2026-01-01T10:00:05+05', '2026-01-01T10:00:05+', '2026-01-01T10:00:05z', '2026-01-01T10:00:05ZZ', '2026-01-01T10:00:05Z ', ' 2026-01-01T10:00:05',
    '2026-01-01 10:00:05', '2026-01-01t10:00:05', '2026-1-01T10:00', '26-01-01T10:00', '2026-01-01T1:00', '2026-01-01T10:0', '2026-01-01T10:00:5',
    '2026-01-01T10:00:', '2026-01-01T10', '2026-01-01', '２026-01-01T10:00', '2026-01-01T10:00:0５', '+2026-01-01T10:00', '2026/01/01T10:00',
    '2024-02-29T23:59:59Z', '2026-02-29T00:00', '2026-02-30T00:00', '2026-13-01T00:00', '2026-00-01T00:00', '2026-01-00T00:00', '2026-01-01T24:00',
    '2026-01-01T23:60', '2026-01-01T23:59:60', '0000-01-01T00:00', '9999-12-31T23:59:59.999999999-18:00', '2026-01-01T10:00:05.000+00:00', '',
  ];
  for (const raw of cases) {
    assert.deepEqual(newParse(raw), oldParse(raw), JSON.stringify(raw));
  }
  // The "has an offset" result.
  assert.equal(sdk.TransactionDateTime.parse('2026-01-01T10:00:05').hasOffset, false);
  assert.equal(sdk.TransactionDateTime.parse('2026-01-01T10:00:05.250Z').hasOffset, true);
  assert.equal(sdk.TransactionDateTime.parse('2026-01-01T10:00-0130').offsetMinutes, -90);
  assert.equal(sdk.TransactionDateTime.parse('2026-01-01T10:00:05.123456789+05:30').toDate().toISOString(), '2026-01-01T04:30:05.123Z');
  // A value it cannot read still keeps the message.
  assert.equal(sdk.TransactionDateTime.fromJSON('2026-01-01T10:00:05.').parsed, false);
  assert.equal(sdk.TransactionDateTime.fromJSON(20260101).parsed, false);
});

test('networkOf drops whitespace, underscores and hyphens as its pattern did', () => {
  for (const value of ['American Express', 'american\texpress', 'AMERICAN EXPRESS', 'american express', 'american　express',
    'american﻿express', 'american-_ express', 'master-card', ' Visa\n', 'VISA', 'a​b', 'x y', '', '__', 'Ünïcode-Net']) {
    assert.equal(sdk.networkOf(value), (() => {
      const lower = value.toLowerCase().replace(/[\s_-]+/g, '');
      return lower === 'americanexpress' ? 'amex' : lower;
    })(), JSON.stringify(value));
  }
});

test('allowedScopes splits the granted scopes on any whitespace, as before', async () => {
  let scope = '';
  const fetchApi = async () => new Response(JSON.stringify({ access_token: 'tok', token_type: 'Bearer', expires_in: 300, scope }),
    { status: 200, headers: { 'Content-Type': 'application/json' } });
  const config = new sdk.Configuration({ environment: 'production', accountId: 'acct-1', clientId: 'backend', clientSecret: 's', fetchApi });
  const allowed = ['subaccounts:read', 'card-subscriptions:write'];
  for (const granted of ['subaccounts:read card-subscriptions:write', ' subaccounts:read\tcard-subscriptions:write\n', 'subaccounts:read  card-subscriptions:write', 'subaccounts:read']) {
    scope = granted;
    assert.equal(await config.mintSdkAccessToken({ clientId: 'sdk-client', clientSecret: 'x', allowedScopes: allowed }), 'tok', JSON.stringify(granted));
  }
  for (const [granted, extra] of [['subaccounts:read  banking:admin', ['banking:admin']], ['b\ta\r\nsubaccounts:read', ['a', 'b']]]) {
    scope = granted;
    await assert.rejects(config.mintSdkAccessToken({ clientId: 'sdk-client', clientSecret: 'x', allowedScopes: allowed }), (e) => {
      assert.ok(e instanceof sdk.UnexpectedScopesError, e.name);
      assert.deepEqual(e.extraScopes, extra);
      return true;
    });
  }
});

test('matchPathTemplate keeps an empty `{}` as literal text, as the old pattern builder did', () => {
  assert.deepEqual(matchPathTemplate('/a/{}', '/a/{}'), {});
  assert.equal(matchPathTemplate('/a/{}', '/a/x'), undefined);
  assert.deepEqual(matchPathTemplate('/a/x{}{id}', '/a/x{}7'), { id: '7' });
});

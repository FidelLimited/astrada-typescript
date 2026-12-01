// Required parameters (Peter, 2026-12-01: "Shouldn't the SDKs enforce required params?"). Walks the
// generated operation table: for every operation, a call with every required parameter reaches the
// API, and the same call without any one of them throws RequiredError naming it, with no request
// sent (the mock fetch records none, the login included).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sdk = require('../dist/index.js');
const { ClientCore } = require('../dist/client/core.js');
const { OPERATIONS } = require('../dist/client/resources.js');

function core() {
  const calls = [];
  const fetchApi = async (url) => {
    calls.push(String(url));
    return new Response(String(url).includes('/token') ? JSON.stringify({ access_token: 't', token_type: 'Bearer', expires_in: 300 }) : '{}', { status: 200 });
  };
  const configuration = new sdk.Configuration({ environment: 'sandbox', accountId: 'a', clientId: 'b', clientSecret: 'c', fetchApi, maxRetries: 0 });
  return { core: new ClientCore(configuration), calls };
}

/** A call with every required parameter, and the list of what can be left out of it. */
function fullCall(op) {
  const pathArgs = op.pathParams.map(() => 'x');
  const required = op.pathParams.map((name, i) => ({ name, drop: (c) => { c.pathArgs[i] = undefined; } }));
  let input;
  if (op.body) {
    input = {};
    const spec = op.requiredBody;
    if (spec && 'discriminator' in spec) {
      const [value, fields] = Object.entries(spec.byValue)[0];
      input[spec.discriminator] = value;
      required.push({ name: spec.discriminator, drop: (c) => { delete c.input[spec.discriminator]; } });
      for (const f of fields) { input[f] = 'x'; required.push({ name: f, drop: (c) => { delete c.input[f]; } }, { name: f, drop: (c) => { c.input[f] = null; } }); }
    } else if (spec && 'variants' in spec) {
      // A oneOf without a discriminator: the first variant, complete; dropping any of its fields
      // leaves no complete variant.
      const [schema, fields] = Object.entries(spec.variants)[0];
      for (const f of fields) { input[f] = 'x'; required.push({ name: f, variant: schema, drop: (c) => { delete c.input[f]; } }, { name: f, variant: schema, drop: (c) => { c.input[f] = null; } }); }
    } else if (spec) {
      // Left out, and set to null: a required body field set to null counts as missing.
      for (const f of spec.fields) { input[f] = 'x'; required.push({ name: f, drop: (c) => { delete c.input[f]; } }, { name: f, drop: (c) => { c.input[f] = null; } }); }
    }
    if (op.bodyRequired) required.push({ name: 'body', drop: (c) => { c.input = undefined; } });
  } else if (op.requiredQuery) {
    input = {};
    for (const name of op.requiredQuery) { input[name] = 'x'; required.push({ name, drop: (c) => { delete c.input[name]; } }); }
  }
  return { call: { pathArgs, input }, required };
}

const covered = { operations: 0, parameters: 0 };
for (const op of Object.values(OPERATIONS)) {
  const { call, required } = fullCall(op);
  test(`required parameters: ${op.id}`, async () => {
    const { core: c, calls } = core();
    await c.call(op, call.pathArgs, call.input);
    assert.ok(calls.some((url) => !url.includes('/token')), `${op.id}: the full call reached the API`);
    for (const { name, variant, drop } of required) {
      const { core: fresh, calls: none } = core();
      const without = { pathArgs: [...call.pathArgs], input: call.input && typeof call.input === 'object' ? { ...call.input } : call.input };
      drop(without);
      const error = await fresh.call(op, without.pathArgs, without.input).catch((e) => e);
      assert.ok(error instanceof sdk.RequiredError, `${op.id} without ${name}: ${error}`);
      if (variant) {
        assert.match(error.message, new RegExp(`^${op.id}: the body needs .*"${name}"[^(]*\\(${variant}\\)`));
        assert.ok(error.field.split(', ').includes(name), error.field);
      } else {
        assert.equal(error.field, name);
        assert.match(error.message, new RegExp(`"${name}" is required$`));
      }
      assert.equal(error.correlationId, undefined);
      assert.deepEqual(none, [], `${op.id} without ${name} sent a request`);
    }
  });
  if (required.length) {
    covered.operations += 1;
    covered.parameters += new Set(required.map((r) => r.name)).size;
  }
}

test('required parameters: coverage', () => {
  // 71 operations; the ones with a required parameter, and how many parameters in all.
  console.log(`required parameters: ${Object.keys(OPERATIONS).length} operations, ${covered.operations} with required parameters, ${covered.parameters} required parameters checked`);
  assert.ok(covered.operations > 0);
});

test('required parameters: a oneOf body without a discriminator needs one complete variant (UpdateBankAccount)', async () => {
  const calls = [];
  const astrada = new sdk.Astrada({ environment: 'sandbox', accessToken: 't', fetchApi: async (u) => { calls.push(u); return new Response('{}'); } });
  const error = await astrada.bankAccounts.update('ba-1', {}).catch((e) => e);
  assert.ok(error instanceof sdk.RequiredError);
  assert.equal(error.message, 'UpdateBankAccount: the body needs "cardIds" (BankAccountCardsUpdate) or "state" (BankAccountDisconnect)');
  assert.equal(error.field, 'cardIds, state');
  assert.deepEqual(calls, []);
  // Either complete variant is sent.
  await astrada.bankAccounts.update('ba-1', { cardIds: ['c1'] });
  await astrada.bankAccounts.update('ba-1', { state: 'disconnected' });
  assert.equal(calls.length, 2);
});

test('required parameters: a required body field set to null counts as missing', async () => {
  const calls = [];
  const astrada = new sdk.Astrada({ environment: 'sandbox', accessToken: 't', fetchApi: async (u) => { calls.push(u); return new Response('{}'); } });
  const error = await astrada.webhooks.create({ url: null, eventTypes: ['transaction.created'], subaccountId: 's1' }).catch((e) => e);
  assert.ok(error instanceof sdk.RequiredError);
  assert.equal(error.message, 'CreateWebhook: the body field "url" is required');
  assert.deepEqual(calls, []);
});

test('required parameters: a field missing from every variant is named once', () => {
  const { checkRequired } = require('../dist/client/core.js');
  const op = { id: 'Synthetic', method: 'POST', path: '/x', pathParams: [], query: {}, body: true, bodyRequired: true,
    requiredBody: { variants: { A: ['network', 'a'], B: ['network', 'b'] } } };
  const error = (() => { try { checkRequired(op, [], {}); } catch (e) { return e; } })();
  assert.ok(error instanceof sdk.RequiredError);
  assert.equal(error.field, 'network, a, b');
  assert.equal(error.message, 'Synthetic: the body needs "network" and "a" (A) or "network" and "b" (B)');
  assert.doesNotThrow(() => checkRequired(op, [], { network: 'VISA', b: 1 }));
  assert.throws(() => checkRequired(op, [], { network: null, b: 1 }), sdk.RequiredError);
});

test('required parameters: enrollmentLinks.list without subaccountId fails locally', async () => {
  const calls = [];
  const astrada = new sdk.Astrada({ environment: 'sandbox', accessToken: 't', fetchApi: async (u) => { calls.push(u); return new Response('{}'); } });
  const error = await astrada.enrollmentLinks.list({}).catch((e) => e);
  assert.ok(error instanceof sdk.RequiredError);
  // Raised before sending: no request and correlation id, which would point at a request never sent.
  assert.equal(error.message, 'ListEnrollmentLinks: the query parameter "subaccountId" is required');
  assert.equal(error.correlationId, undefined);
  assert.equal(error.requestId, undefined);
  assert.deepEqual(calls, []);
});

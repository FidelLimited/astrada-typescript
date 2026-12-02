// The named enums (src/client/enums.ts, the Network const in src/client/helpers.ts and the generated
// CardSubscriptionDeactivationReason) against the `enums` list of vocabulary.json, which the
// generator writes from api-spec's enum table: every type is exported from the package
// root with exactly its members and values; the older names keep theirs; EventType agrees with the
// webhook event list; an unknown value of an enum field passes strict mode and comes back as sent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const sdk = require('../dist/index.js');
const { SCHEMAS } = require('../dist/client/schemas.js');
const { validate } = require('../dist/client/validate.js');
const { OPERATIONS } = require('../dist/client/resources.js');
const { RECOGNISED_EVENT_TYPES } = require('../dist/webhook-body-type.js');
const testing = require('../dist/testing/index.js');
const { enums, enumCompat } = JSON.parse(readFileSync(new URL('../vocabulary.json', import.meta.url), 'utf8'));

const UPPER = /^[A-Z][A-Z0-9_]*$/;
const UNKNOWN = 'sdk_test_unknown_value';

test('every enum type is exported from the package root with exactly its members and values', () => {
  assert.ok(Object.keys(enums).length > 0, 'vocabulary.json has no enums list');
  for (const [name, members] of Object.entries(enums)) {
    const exported = sdk[name];
    assert.equal(typeof exported, 'object', `${name} is not exported`);
    const upper = Object.fromEntries(Object.entries(exported).filter(([key]) => UPPER.test(key)));
    assert.deepEqual(upper, members, name);
    const others = Object.keys(exported).filter((key) => !UPPER.test(key));
    if (name === 'CardSubscriptionDeactivationReason') {
      // Its generated PascalCase keys stay (deprecated), with the same values.
      assert.deepEqual(others.map((key) => exported[key]), Object.values(members));
    } else {
      assert.deepEqual(others, [], `${name} has keys that are not in the table`);
    }
  }
});

test('the older names keep their keys and values', () => {
  assert.deepEqual(Object.keys(sdk.CardSubscriptionDeactivationReason).slice(0, 3), ['CardLost', 'CardStolen', 'CardReplaced']);
  assert.equal(sdk.CardSubscriptionDeactivationReason.CardLost, sdk.CardSubscriptionDeactivationReason.CARD_LOST);
  // MessageType keeps CBCK_ADVC (deprecated: never sent, SHIP-1255), and so does the per-field const.
  assert.equal(sdk.MessageType.CBCK_ADVC, 'CBCK_ADVC');
  assert.equal(sdk.TransactionMessageMessageTypeEnum.CbckAdvc, 'CBCK_ADVC');
  assert.deepEqual(Object.values(sdk.TransactionMessageMessageTypeEnum).sort(), Object.values(sdk.MessageType).sort());
  // Network: the const sits next to the type networkOf() returns, and holds its spellings.
  for (const [spelling, value] of [['VISA', sdk.Network.VISA], ['Mastercard', sdk.Network.MASTERCARD], ['AMERICAN_EXPRESS', sdk.Network.AMEX]]) {
    assert.equal(sdk.networkOf(spelling), value);
  }
});

// The released per-field enums on fields the API has opened since (the country fields): kept in 3.x,
// deprecated, with exactly the values 3.0 shipped, in the generated models and in the client's types
// (strict mode still takes any value there, as for every enum).
const pascal = (name) => name.replace(/(^|[-_ .])([a-zA-Z0-9])/g, (_, __, c) => c.toUpperCase()).replace(/[^A-Za-z0-9]/g, '');
test('each field whose released enum 3.x keeps has it, with the released values', () => {
  assert.ok(enumCompat.length > 0, 'vocabulary.json has no enumCompat list');
  for (const field of enumCompat.filter((f) => f.schema)) {
    const model = sdk[`${pascal(field.schema)}${pascal(field.property)}Enum`];
    assert.deepEqual(Object.values(model ?? {}), field.values, `${field.pointer}: the generated per-field enum`);
    const property = SCHEMAS.main[field.schema].properties[field.property];
    assert.deepEqual((property.items ?? property).enum, field.values, `${field.pointer}: the client's schema`);
    assert.doesNotThrow(() => validate(UNKNOWN, property.items ?? property, 'main'));
  }
  // The query parameter's enum belongs to each operation that takes it (ListCardsCountryEnum).
  for (const field of enumCompat.filter((f) => f.parameter)) {
    const found = Object.keys(sdk).filter((name) => name.endsWith(`${pascal(field.parameter)}Enum`) && JSON.stringify(Object.values(sdk[name])) === JSON.stringify(field.values));
    assert.ok(found.length > 0, `${field.pointer}: no generated enum with the released values`);
  }
});

test('EventType agrees with WebhookEventType and the event types the webhook checks know', () => {
  const values = Object.values(sdk.EventType).sort();
  assert.deepEqual(Object.values(sdk.WebhookEventType).sort(), values);
  assert.deepEqual([...RECOGNISED_EVENT_TYPES].sort(), values);
  assert.equal(sdk.EventType.TRANSACTION_MATCH_DELETED, 'transaction.match.deleted');
});

// Every enum the response schemas have, by its JSON pointer.
function deref(schema, bundle) {
  let s = schema;
  for (let i = 0; s && s.$ref && i < 50; i++) s = SCHEMAS[bundle][String(s.$ref).split('/').pop()];
  return s ?? {};
}
const isEnum = (s) => Array.isArray(s.enum) && s.enum.filter((v) => v !== null).length >= 2 && s.enum.every((v) => v === null || typeof v === 'string');
function enumNodes() {
  const found = [];
  const walk = (node, bundle, where) => {
    if (Array.isArray(node)) return node.forEach((n, i) => walk(n, bundle, `${where}/${i}`));
    if (!node || typeof node !== 'object') return;
    if (isEnum(node)) found.push([bundle, where, node]);
    for (const [key, value] of Object.entries(node)) walk(value, bundle, `${where}/${key}`);
  };
  for (const [bundle, schemas] of Object.entries(SCHEMAS)) walk(schemas, bundle, '#/components/schemas');
  return found;
}

test(`strict mode takes "${UNKNOWN}" for every enum of the response schemas`, () => {
  const nodes = enumNodes();
  assert.ok(nodes.length > 50, `only ${nodes.length} enums found`);
  for (const [bundle, where, node] of nodes) {
    assert.doesNotThrow(() => validate(UNKNOWN, node, bundle), `${bundle} ${where}`);
  }
});

const fits = (value, schema, bundle) => {
  try {
    validate(value, schema, bundle);
    return true;
  } catch {
    return false;
  }
};
/** `value` with every string at an enum of `schema` replaced by UNKNOWN; `seen` collects the paths. */
function withUnknownEnums(value, raw, bundle, seen, path = '$') {
  const schema = deref(raw, bundle);
  if (typeof value === 'string' && isEnum(schema)) {
    seen.add(path);
    return UNKNOWN;
  }
  if (value === null || typeof value !== 'object') return value;
  let out = value;
  for (const part of schema.allOf ?? []) out = withUnknownEnums(out, part, bundle, seen, path);
  const choice = (schema.oneOf ?? schema.anyOf ?? []).find((c) => fits(value, c, bundle));
  if (choice) out = withUnknownEnums(out, choice, bundle, seen, path);
  if (Array.isArray(out)) return out.map((item, i) => withUnknownEnums(item, schema.items ?? {}, bundle, seen, `${path}[${i}]`));
  if (schema.properties) {
    out = { ...out };
    for (const [key, prop] of Object.entries(schema.properties)) {
      if (key in out) out[key] = withUnknownEnums(out[key], prop, bundle, seen, `${path}.${key}`);
    }
  }
  return out;
}

test(`every response example with an enum, each enum set to "${UNKNOWN}", comes back as sent, strict or not`, async () => {
  const examples = new Map(testing.mockOperations().map((m) => [m.operationId, m.body]));
  let fields = 0;
  const all = [];
  for (const op of Object.values(OPERATIONS)) {
    if (op.method !== 'GET' || !op.response) continue;
    const example = examples.get(op.id.charAt(0).toLowerCase() + op.id.slice(1));
    if (example === undefined) continue;
    const seen = new Set();
    const body = withUnknownEnums(structuredClone(example), op.response, op.bundle, seen);
    if (seen.size === 0) continue;
    fields += seen.size;
    all.push(...seen);
    for (const strict of [true, false]) {
      const astrada = new sdk.Astrada({
        environment: 'sandbox', accessToken: 't', maxRetries: 0, strict,
        fetchApi: async () => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/hal+json' } }),
      });
      // The client core every namespace sends through (the operation table's own entry, as a method would).
      const query = Object.fromEntries((op.requiredQuery ?? []).map((name) => [name, 'x']));
      const result = await astrada.subaccounts.client.call(op, op.pathParams.map(() => 'x'), query);
      assert.equal(JSON.stringify(result), JSON.stringify(body), `${op.id} (strict: ${strict}): ${[...seen].join(', ')}`);
    }
  }
  assert.ok(fields > 20, `only ${fields} enum fields in the examples`);
  // The fields whose released enum 3.x keeps are among them (card.country, a subaccount's countries).
  assert.ok(all.some((path) => /\.country$/.test(path)), 'no country field in the round trip');
  assert.ok(all.some((path) => /\.countries\[0\]$/.test(path)), 'no countries list in the round trip');
});

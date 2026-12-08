// The API reference samples in examples/reference/: one whole program per operation of the client,
// named after its operationId (`listSubaccounts.ts`). The part between `// region sample` and
// `// endregion sample` is what the operation's page on docs.astrada.co shows as the TypeScript SDK
// sample; api-spec copies it from the public repository's release tag.
//
// Coverage: every operation the client calls (OPERATIONS in src/client/resources.ts: the public API,
// the Banking API and the sandbox-only calls) has exactly one file, unless SKIPPED names it with a
// reason, and every file is named after a real operation.
//
// Each file runs here as a customer would run it, with the global fetch replaced by the SDK's own
// mock (@astrada.co/ts-astrada-sdk/testing), which answers with the API definition's examples. The
// run must make the file's own operation and no other, and print one line. When the operation answers
// with a body, the line must show a value from that body; a call with no body (a delete, the bulk feed
// file simulations) prints a fixed line instead.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { format } from 'node:util';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const { OPERATIONS } = await import('../dist/esm/client/resources.js');
const { createMockFetch } = await import('@astrada.co/ts-astrada-sdk/testing');

const referenceDir = new URL('../examples/reference/', import.meta.url);
const runDir = new URL(`../.examples-run/reference-${process.pid}/`, import.meta.url);
mkdirSync(runDir, { recursive: true });
after(() => rmSync(runDir, { recursive: true, force: true }));

/**
 * Operations deliberately left without a sample, each with the reason. Empty: the client exposes
 * every operation of the public and Banking reference definitions, and its sandbox calls.
 */
const SKIPPED = {};

/** The SDK's name for an operation: `ListSubaccounts` is `listSubaccounts`, as the mock names it. */
const sdkName = (id) => id.charAt(0).toLowerCase() + id.slice(1);
const operations = Object.keys(OPERATIONS).map(sdkName).sort();
const files = readdirSync(referenceDir).filter((name) => name.endsWith('.ts')).sort();
const START = '// region sample';
const END = '// endregion sample';

test('every operation of the client has exactly one sample, and every sample names an operation', () => {
  assert.ok(operations.length >= 70, `the client's operations are read (${operations.length})`);
  for (const [id, reason] of Object.entries(SKIPPED)) {
    assert.ok(operations.includes(id), `SKIPPED names ${id}, which is not an operation of the client`);
    assert.ok(typeof reason === 'string' && reason.length > 0, `SKIPPED gives no reason for ${id}`);
  }
  const names = files.map((name) => name.slice(0, -'.ts'.length));
  assert.equal(new Set(names).size, names.length);
  assert.deepEqual(names.filter((name) => !operations.includes(name)), [], 'a sample named after no operation');
  const expected = operations.filter((id) => !(id in SKIPPED));
  assert.deepEqual(expected.filter((id) => !names.includes(id)), [], 'an operation without a sample');
  assert.deepEqual(names.filter((name) => name in SKIPPED), [], 'a skipped operation with a sample');
  // Nothing but samples in the folder.
  assert.deepEqual(readdirSync(referenceDir).filter((name) => !name.endsWith('.ts')), []);
});

/** The text between the region markers, after checking the file's layout. */
function region(name, source) {
  const lines = source.split('\n');
  const start = lines.indexOf(START);
  const end = lines.indexOf(END);
  assert.ok(start > 0 && end > start, `${name}: one ${START} line, then one ${END} line`);
  assert.equal(lines.lastIndexOf(START), start, `${name}: one ${START} line`);
  assert.equal(lines.lastIndexOf(END), end, `${name}: one ${END} line`);
  const before = lines.slice(0, start).join('\n');
  assert.ok(before.startsWith('/*') && before.endsWith('*/') && before.indexOf('*/') === before.length - 2,
    `${name}: only the header comment comes before the region`);
  assert.equal(lines.slice(end + 1).join('').trim(), '', `${name}: nothing comes after the region`);
  return lines.slice(start + 1, end).join('\n');
}

/**
 * From a parsed JSON body: every string or number of 3 or more characters as text, every short value or
 * boolean together with its field name (a bare `1` or `true` would match almost any printed line), and
 * every object's field names.
 */
function bodyParts(value, out = { values: [], shortPairs: [], fieldNames: [] }, key = '') {
  if (Array.isArray(value)) for (const item of value) bodyParts(item, out, key);
  else if (value !== null && typeof value === 'object') {
    out.fieldNames.push(Object.keys(value));
    for (const [k, item] of Object.entries(value)) bodyParts(item, out, k);
  } else if (value !== null && value !== undefined) {
    const text = String(value);
    if (typeof value !== 'boolean' && text.length >= 3) out.values.push(text);
    else if (key !== '') out.shortPairs.push([key, text]);
  }
  return out;
}

for (const name of files) {
  const id = name.slice(0, -'.ts'.length);

  test(`${name}: the region is the sandbox set-up, one call and one printed line`, () => {
    const source = readFileSync(new URL(name, referenceDir), 'utf8');
    const shown = region(name, source);
    assert.ok(shown.startsWith("import { Astrada } from '@astrada.co/ts-astrada-sdk';\n"), `${name}: starts with the import`);
    for (const part of ["environment: 'sandbox'", 'process.env.ASTRADA_ACCOUNT_ID!', 'process.env.ASTRADA_CLIENT_ID!',
      'process.env.ASTRADA_CLIENT_SECRET!']) {
      assert.ok(shown.includes(part), `${name}: the set-up has ${part}`);
    }
    assert.equal(shown.split('console.log(').length - 1, 1, `${name}: one console.log`);
    assert.equal(source.split(`examples/reference/${name}`).length - 1, 1, `${name}: the header says how to run this file`);
    // The content rules of the reference samples.
    assert.ok(!source.includes('\u2014'), `${name}: no em dash`);
    for (const reader of ['RegExp', '.match(', '.matchAll(', '.replace(/', '.split(/', '.test(']) {
      assert.ok(!source.includes(reader), `${name}: reads data without regular expressions (${reader})`);
    }
  });

  test(`${name}: runs against the mock, makes ${id} and nothing else, and prints a value`, async () => {
    const source = readFileSync(new URL(name, referenceDir), 'utf8');
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      fileName: name,
    });
    const file = new URL(`${id}.mjs`, runDir);
    writeFileSync(file, outputText);

    const fetchApi = createMockFetch();
    // The body the mock sent back for the file's own call, as text. It keeps the last request's body,
    // which is the file's own call because each file makes exactly one request (asserted below).
    let answered = '';
    const fetchAndKeepBody = async (...args) => {
      const response = await fetchApi(...args);
      answered = await response.clone().text();
      return response;
    };
    const printed = [];
    const env = { ASTRADA_ACCOUNT_ID: 'test-account', ASTRADA_CLIENT_ID: 'test-client', ASTRADA_CLIENT_SECRET: 'test-secret' };
    const saved = { fetch: globalThis.fetch, log: console.log, env: Object.keys(env).map((key) => [key, process.env[key]]) };
    // These globals are swapped for the length of one file's run. That is safe only because node:test
    // runs the top-level tests of one file one at a time; do not give these tests `concurrency`.
    globalThis.fetch = fetchAndKeepBody;
    console.log = (...args) => printed.push(format(...args));
    Object.assign(process.env, env);
    try {
      await import(file.href);
    } finally {
      globalThis.fetch = saved.fetch;
      console.log = saved.log;
      for (const [key, value] of saved.env) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }

    assert.deepEqual(fetchApi.calls.map((call) => call.operationId), ['login', id]);
    assert.equal(fetchApi.calls[0].url.hostname.endsWith('sandbox.astrada.co'), true, `${name}: the sandbox host`);
    assert.equal(printed.length, 1, `${name}: one printed line`);
    assert.ok(printed[0].length > 0 && !printed[0].includes('undefined'), `${name}: printed ${printed[0]}`);
    if (answered !== '') {
      const { values, shortPairs, fieldNames } = bodyParts(JSON.parse(answered));
      // A value from the body, or (getRawTransactionMessage prints them) all field names of one object.
      const shown = values.some((value) => printed[0].includes(value))
        || shortPairs.some(([key, text]) => printed[0].includes(key) && printed[0].includes(text))
        || fieldNames.some((keys) => keys.length > 0 && keys.every((key) => printed[0].includes(`'${key}'`)));
      assert.ok(shown,
        `${name}: the printed line (${printed[0]}) shows a value from the ${id} response`);
    }
  });
}

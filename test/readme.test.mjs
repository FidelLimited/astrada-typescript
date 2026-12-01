// The README against the code: its self-contained samples that state an outcome run and must give
// that outcome, and it says nothing about Idempotency-Key while no operation declares the header.
// The reference text (JSDoc, published with TypeDoc) says the header is not taken yet, and stops
// saying so once an operation declares it.
//
// A sample runs when it imports nothing but the SDK (no `./astrada.js`, which needs real credentials)
// and has a `console.log(value); // <expected>` line whose expected text is what `util.inspect`
// prints (it starts with `[`, `{` or a quote, or is `true` or `false`). Each such line is checked; the rest of the sample runs
// as written against dist/esm, with no network (the samples use a test secret or the mock fetch).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const { OPERATIONS } = require('../dist/client/resources.js');

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const dist = (path) => pathToFileURL(require.resolve(`../dist/esm/${path}`)).href;

/** Every ```ts block, with the README heading it sits under. */
function blocks() {
  const found = [];
  let heading = '';
  const lines = readme.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (/^#{1,6} /.test(lines[i])) heading = lines[i].replace(/^#+ /, '');
    if (/^```(ts|typescript)\s*$/.test(lines[i])) {
      const start = i + 1;
      while (i + 1 < lines.length && !/^```\s*$/.test(lines[++i]));
      found.push({ heading, line: start, code: lines.slice(start, i).join('\n') });
    }
  }
  return found;
}

const OUTCOME = /^(\s*)console\.log\((.*)\); \/\/ ([[{'"].*|true|false)$/;
const runnable = blocks().filter((b) => !b.code.includes("from './") && b.code.split('\n').some((l) => OUTCOME.test(l)));

test('the README has self-contained samples that state an outcome (webhook test and mock fetch)', () => {
  const headings = runnable.map((b) => b.heading);
  assert.ok(headings.includes('Test your webhook handler'), headings.join(', '));
  assert.ok(headings.includes('Testing your integration'), headings.join(', '));
});

for (const block of runnable) {
  test(`README.md:${block.line} (${block.heading}) runs and gives the outcome it states`, (t) => {
    const checked = [];
    const code = block.code.split('\n').map((line) => {
      const m = OUTCOME.exec(line);
      if (!m) return line;
      checked.push(m[3]);
      return `${m[1]}__expect(${m[2]}, ${JSON.stringify(m[3])});`;
    }).join('\n')
      .replaceAll("'@astrada.co/ts-astrada-sdk/testing'", `'${dist('testing/index.js')}'`)
      .replaceAll("'@astrada.co/ts-astrada-sdk'", `'${dist('index.js')}'`);
    const js = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
    const prelude = `import { inspect as __inspect } from 'node:util';
const __expect = (value, expected) => {
  const got = __inspect(value);
  if (got !== expected) { console.error('expected ' + expected + ', got ' + got); process.exitCode = 1; }
  else console.log('ok ' + got);
};
`;
    const dir = mkdtempSync(join(tmpdir(), 'readme-sample-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const file = join(dir, 'sample.mjs');
    writeFileSync(file, prelude + js);
    const run = spawnSync(process.execPath, [file], { encoding: 'utf8', timeout: 30_000 });
    assert.equal(run.status, 0, `README.md:${block.line} failed:\n${run.stderr}${run.stdout}`);
    assert.deepEqual(run.stdout.split('\n').filter((l) => l.startsWith('ok ')).map((l) => l.slice(3)), checked);
  });
}

test('the README says nothing about Idempotency-Key while no operation declares the header', () => {
  const declared = Object.values(OPERATIONS).filter((op) => op.idempotent).map((op) => op.id);
  if (declared.length > 0) return; // the feature is live: the README may describe it
  const clientDoc = readFileSync(new URL('../docs/client.md', import.meta.url), 'utf8');
  for (const [name, text] of [['README.md', readme], ['docs/client.md', clientDoc]]) {
    const lines = text.split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => /idempoten/i.test(l));
    assert.deepEqual(lines, [], `${name} mentions idempotency, but no operation declares Idempotency-Key`);
  }
});

const NOT_YET = 'No operation takes the Idempotency-Key header yet';

test('the JSDoc about Idempotency-Key says no operation takes it, exactly while none declares it', () => {
  const declared = Object.values(OPERATIONS).some((op) => op.idempotent);
  for (const file of ['src/client/core.ts', 'src/runtime.ts', 'src/errors.ts']) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    const docs = source.match(/\/\*\*[\s\S]*?\*\//g) ?? [];
    const about = docs.filter((d) => /Idempotency-Key|idempotency key/.test(d));
    assert.ok(about.length > 0, `${file} has no JSDoc about Idempotency-Key`);
    for (const doc of about) {
      const flat = doc.replace(/\s*\n\s*\*\s?/g, ' ');
      // The rule: TypeDoc publishes these comments, so while no operation declares the header they
      // must say so in this exact sentence (the README test above holds the README to the same rule).
      const why = 'See the comment above this test in test/readme.test.mjs and README "Retries and timeouts".';
      if (declared) assert.ok(!flat.includes(NOT_YET), `${file}: an operation declares the header now; drop "${NOT_YET}". ${why}\n${doc}`);
      else assert.ok(flat.includes(NOT_YET), `${file}: every JSDoc block about Idempotency-Key must say "${NOT_YET}" while no operation declares it. ${why}\n${doc}`);
    }
  }
});

test('the README receive sample answers every delivery: 204, 400, a kept mismatch, 500 when keeping fails or a handler rejects', (t) => {
  const block = blocks().find((b) => b.heading === 'Receive webhooks' && b.code.includes('createServer'));
  assert.match(readme.replace(/\s+/g, ' '), /Astrada will not send the event again/);
  const dir = mkdtempSync(join(tmpdir(), 'readme-receive-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // Stand-ins: createServer hands its callback to the driver; appendFile records or fails on demand.
  writeFileSync(join(dir, 'http.mjs'), 'export const createServer = (fn) => { globalThis.__serve = fn; return { listen() {} }; };\n');
  // The SDK as the sample imports it, except that every handler the sample registers fails on
  // demand: the handler-failure case does not depend on what the sample's handlers do.
  writeFileSync(join(dir, 'sdk.mjs'), `export * from '${dist('index.js')}';
import * as sdk from '${dist('index.js')}';
export class Astrada extends sdk.Astrada {
  constructor(options) {
    super(options);
    const on = this.webhooks.on;
    this.webhooks.on = (type, handler) => on(type, async (event) => {
      if (globalThis.__handlerThrows) throw new Error('handler failed');
      return handler(event);
    });
  }
}
`);
  writeFileSync(join(dir, 'fs.mjs'), 'export const appendFile = async (file, line) => { if (globalThis.__storeFails) throw new Error("store down"); globalThis.__kept.push(line); };\n');
  const code = block.code
    .replaceAll("'node:http'", `'${pathToFileURL(join(dir, 'http.mjs')).href}'`)
    .replaceAll("'node:fs/promises'", `'${pathToFileURL(join(dir, 'fs.mjs')).href}'`)
    .replaceAll("'@astrada.co/ts-astrada-sdk'", `'${pathToFileURL(join(dir, 'sdk.mjs')).href}'`);
  writeFileSync(join(dir, 'sample.mjs'), ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText);
  writeFileSync(join(dir, 'driver.mjs'), `
import { signTestWebhook } from '${dist('index.js')}';
globalThis.__kept = [];
const errors = [];
console.log = console.warn = () => {};
// The sample's outer catch logs with console.error: kept, so an unexpected 500 shows its cause.
console.error = (...args) => { errors.push(args.map(String).join(' ')); process.stderr.write(args.map(String).join(' ') + '\\n'); };
await import('./sample.mjs');
const secret = process.env.ASTRADA_WEBHOOK_SECRET;
const body = process.env.DELIVERY_BODY;
async function deliver(headers) {
  let status;
  const req = { method: 'POST', headers, async *[Symbol.asyncIterator]() { yield Buffer.from(body); } };
  const res = { writeHead(s) { status = s; return { end() {} }; } };
  await globalThis.__serve(req, res);
  return status;
}
const out = {};
out.ok = await deliver(signTestWebhook(secret, body, { type: 'transaction.created' }));
out.badSignature = await deliver(signTestWebhook('whsec_' + Buffer.from('some other secret, not this one').toString('base64'), body, { type: 'transaction.created' }));
out.mismatchKept = await deliver(signTestWebhook(secret, body, { type: 'transactionmessage.created' }));
out.kept = globalThis.__kept.map((line) => JSON.parse(line));
globalThis.__storeFails = true;
out.mismatchStoreFails = await deliver(signTestWebhook(secret, body, { type: 'transactionmessage.created' }));
globalThis.__storeFails = false;
globalThis.__handlerThrows = true;
out.handlerFails = await deliver(signTestWebhook(secret, body, { type: 'transaction.created' }));
out.errors = errors;
process.stdout.write(JSON.stringify(out));
`);
  const secret = 'whsec_' + Buffer.from('standin webhook secret, 32 bytes').toString('base64');
  const id = '7d3e9f1a-2b4c-4d6e-8f0a-1b2c3d4e5f6a';
  const body = JSON.stringify({ _links: { self: { href: `/transactions/${id}` } }, id, status: 'PENDING' });
  const run = spawnSync(process.execPath, [join(dir, 'driver.mjs')], {
    encoding: 'utf8', timeout: 30_000,
    env: { ...process.env, DELIVERY_BODY: body, ASTRADA_WEBHOOK_SECRET: secret, ASTRADA_ACCOUNT_ID: 'a', ASTRADA_CLIENT_ID: 'b', ASTRADA_CLIENT_SECRET: 'c' },
  });
  assert.equal(run.status, 0, run.stderr);
  const out = JSON.parse(run.stdout);
  const causes = `\nconsole.error from the sample:\n${out.errors.join('\n')}`;
  assert.equal(out.ok, 204, causes);
  assert.equal(out.badSignature, 400, causes);
  assert.equal(out.mismatchKept, 204, causes);
  assert.equal(out.kept.length, 1);
  assert.equal(out.kept[0].body, body);
  assert.equal(out.kept[0].headers['webhook-event-type'], 'transactionmessage.created');
  assert.match(out.kept[0].reason, /header says transactionmessage\.created/);
  assert.equal(out.mismatchStoreFails, 500, `a store that fails must give 500, so Astrada sends the delivery again${causes}`);
  assert.equal(out.handlerFails, 500, `a handler that rejects must give 500, so Astrada sends the delivery again${causes}`);
  assert.ok(out.errors.some((e) => e.includes('store down')) && out.errors.some((e) => e.includes('handler failed')), causes);
});

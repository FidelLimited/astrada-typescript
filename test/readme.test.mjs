// The README against the code: its self-contained samples that state an outcome run and must give
// that outcome, and what it and the reference text (JSDoc, published with TypeDoc) say about
// Idempotency-Key matches the operations that declare the header (OPERATIONS): nothing in the README
// and "not taken yet" in the JSDoc while none does; once some do, the README section names them and
// each JSDoc block links that section.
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
import { LOCATIONS, NOT_YET, README_RULE_DECLARED, README_RULE_NONE, README_HEADING, README_SECTION_URL, callsTakingKey, readmeSection, rewriteReadme, rewriteSource, SEE_README_TEXT } from '../tools/idempotency-docs.mjs';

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

// The table the docs are compared against: OPERATIONS, as the client uses it, and the client call
// that sends each operation (every method of every namespace, called on a stand-in client that
// answers with the operation's id). This reads the built dist/ (`npm ci` builds it through `prepare`):
// after editing src/, run `npm run build` first, or these tests check the old build.
const resources = require('../dist/client/resources.js');
const callOf = {};
for (const ns of resources.NAMESPACES) {
  const stub = { call: (op) => op.id, list: (op) => op.id, listAll: (op) => op.id };
  const resource = new resources[`${ns[0].toUpperCase()}${ns.slice(1)}Resource`](stub);
  for (const [method, fn] of Object.entries(resource)) {
    if (typeof fn === 'function') callOf[fn()] ??= `astrada.${ns}.${method}`;
  }
}
const takesKey = callsTakingKey(Object.values(OPERATIONS), (id) => callOf[id]);

test('the README says nothing about Idempotency-Key while no operation declares the header, and then has the generated section', () => {
  // The SDK's generation step writes the section with tools/idempotency-docs.mjs, from the same table.
  assert.equal(rewriteReadme(readme, takesKey), readme, 'README.md does not match the operations that declare Idempotency-Key; regenerate the SDK');
  if (takesKey.length > 0) {
    assert.ok(readme.includes(readmeSection(takesKey)), 'README.md has no "Idempotency keys" section for the operations that declare the header');
    assert.ok(readme.replace(/\s+/g, ' ').includes(README_RULE_DECLARED), 'README.md "Retries and timeouts" must say which creates are retried');
    for (const call of takesKey) assert.ok(readme.includes(`\`${call}\``), `README.md does not name ${call}`);
    return;
  }
  assert.ok(readme.replace(/\s+/g, ' ').includes(README_RULE_NONE), 'README.md "Retries and timeouts" must say POST and PATCH are never retried');
  const clientDoc = readFileSync(new URL('../docs/client.md', import.meta.url), 'utf8');
  for (const [name, text] of [['README.md', readme], ['docs/client.md', clientDoc]]) {
    const lines = text.split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => /idempoten/i.test(l));
    assert.deepEqual(lines, [], `${name} mentions idempotency, but no operation declares Idempotency-Key`);
  }
});

test('the JSDoc about Idempotency-Key matches the operations that declare it', () => {
  for (const file of ['src/client/core.ts', 'src/runtime.ts', 'src/errors.ts']) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    // The generation step writes the blocks with tools/idempotency-docs.mjs from the same table:
    // rewriting them from OPERATIONS must change nothing.
    assert.equal(rewriteSource(file, source, takesKey), source, `${file}: the JSDoc about Idempotency-Key does not match the operations that declare it; regenerate the SDK`);
    const docs = source.match(/\/\*\*[\s\S]*?\*\//g) ?? [];
    const about = docs.filter((d) => /Idempotency-Key|idempotency key/.test(d));
    assert.ok(about.length > 0, `${file} has no JSDoc about Idempotency-Key`);
    assert.equal(about.length, LOCATIONS.filter((l) => l.file === file).length, `${file}: every JSDoc block about Idempotency-Key must be in LOCATIONS (tools/idempotency-docs.mjs)`);
    for (const doc of about) {
      const flat = doc.replace(/\s*\n\s*\*\s?/g, ' ');
      // TypeDoc publishes these comments: while no operation declares the header they say it is not
      // taken yet; once some do, they link the README section that names them (and never say "not yet").
      if (takesKey.length > 0) {
        assert.ok(!flat.includes(NOT_YET), `${file}: an operation declares the header now; drop "${NOT_YET}".\n${doc}`);
        assert.ok(flat.includes(SEE_README_TEXT), `${file}: the block does not link the README's Idempotency keys section.\n${doc}`);
      } else {
        assert.ok(flat.includes(NOT_YET), `${file}: every JSDoc block about Idempotency-Key must say "${NOT_YET}" while no operation declares it.\n${doc}`);
      }
    }
  }
});

test('the README receive sample answers every delivery: 204; 400 for a bad signature or missing headers; a kept mismatch or non-JSON body; 500 when keeping fails or a handler rejects', (t) => {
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
    const on = this.webhooks.on.bind(this.webhooks);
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
async function deliver(headers, raw = body) {
  let status;
  const req = { method: 'POST', headers, async *[Symbol.asyncIterator]() { yield Buffer.from(raw); } };
  const res = { writeHead(s) { status = s; return { end() {} }; } };
  await globalThis.__serve(req, res);
  return status;
}
const out = {};
out.ok = await deliver(signTestWebhook(secret, body, { type: 'transaction.created' }));
out.badSignature = await deliver(signTestWebhook('whsec_' + Buffer.from('some other secret, not this one').toString('base64'), body, { type: 'transaction.created' }));
out.mismatchKept = await deliver(signTestWebhook(secret, body, { type: 'transactionmessage.created' }));
// Signed by Astrada but not JSON: kept and answered 2xx like a mismatch (WebhookPayloadError).
out.notJsonKept = await deliver(signTestWebhook(secret, 'not json', { type: 'transaction.created' }), 'not json');
out.kept = globalThis.__kept.map((line) => JSON.parse(line));
// Missing webhook headers: 400.
out.noHeaders = await deliver({ 'webhook-event-type': 'transaction.created' });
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
  assert.equal(out.notJsonKept, 204, causes);
  assert.equal(out.noHeaders, 400, causes);
  assert.equal(out.kept.length, 2);
  assert.equal(out.kept[1].body, 'not json');
  assert.match(out.kept[1].reason, /not JSON/);
  assert.equal(out.kept[0].body, body);
  assert.equal(out.kept[0].headers['webhook-event-type'], 'transactionmessage.created');
  assert.match(out.kept[0].reason, /header says transactionmessage\.created/);
  assert.equal(out.mismatchStoreFails, 500, `a store that fails must give 500, so Astrada sends the delivery again${causes}`);
  assert.equal(out.handlerFails, 500, `a handler that rejects must give 500, so Astrada sends the delivery again${causes}`);
  assert.ok(out.errors.some((e) => e.includes('store down')) && out.errors.some((e) => e.includes('handler failed')), causes);
});

// Peter, 2026-12-01: the "Upgrading from N.x" sections go at the bottom, after every usage section and
// just before Reference, Support and License.
test('the Upgrading sections come after every other content section and before Reference, Support and License', () => {
  const headings = readme.split('\n').filter((l) => /^## /.test(l)).map((l) => l.slice(3).trim());
  const upgrading = headings.map((h, i) => [h, i]).filter(([h]) => /^Upgrading from \d+\.x$/.test(h)).map(([, i]) => i);
  assert.ok(upgrading.length > 0, 'no Upgrading section');
  const tail = headings.slice(Math.max(...upgrading) + 1);
  assert.deepEqual(tail, ['Reference', 'Support', 'License']);
  const first = Math.min(...upgrading);
  assert.deepEqual(headings.slice(first, first + upgrading.length).map((h) => /^Upgrading from/.test(h)), upgrading.map(() => true), 'the Upgrading sections are together');
  // Release notes link to #upgrading-from-2x: the heading keeps that anchor.
  assert.ok(headings.includes('Upgrading from 2.x'));
});

// Peter, 2026-12-01: long text blocks get structure. A prose paragraph (or one list item) over 80
// words fails; split it, or list its parallel items, or make a table.
// Paragraphs that truly cannot be split, each with the reason. Empty: the model links are a list.
const LONG_PARAGRAPH_ALLOWED = [];

test('no README prose paragraph or list item is over 80 words', () => {
  const long = [];
  let inCode = false;
  let para = [];
  let start = 0;
  const flush = () => {
    const text = para.join(' ').trim();
    const words = text.split(/\s+/).filter(Boolean).length;
    if (words > 80 && !LONG_PARAGRAPH_ALLOWED.some((re) => re.test(text))) long.push(`README.md:${start} (${words} words): ${text.slice(0, 80)}`);
    para = [];
  };
  readme.split('\n').forEach((line, i) => {
    if (/^```/.test(line)) { flush(); inCode = !inCode; return; }
    if (inCode) return;
    if (/^#/.test(line) || /^\s*$/.test(line) || /^\s*\|/.test(line)) { flush(); return; }
    if (/^\s*([-*]|\d+\.)\s/.test(line)) { flush(); start = i + 1; para = [line]; return; }
    if (para.length === 0) start = i + 1;
    para.push(line);
  });
  flush();
  assert.deepEqual(long, []);
});

test('the JSDoc link to the README points at the Idempotency keys heading', () => {
  // GitHub's anchor for a heading: lower case, punctuation dropped, spaces as hyphens.
  const slug = README_HEADING.replace(/^#+\s*/, '').toLowerCase().replace(/[^a-z0-9 -]/g, '').replace(/ /g, '-');
  assert.equal(new URL(README_SECTION_URL).hash, `#${slug}`);
  assert.equal(new URL(README_SECTION_URL).pathname, '/FidelLimited/astrada-typescript');
});

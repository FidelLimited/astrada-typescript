// test/smoke-published.mjs, the publish workflow's check after npm publish (E2): it passes on the
// package as npm would serve it (packed and installed into an empty folder) and fails when the
// installed version is not the one expected. In test/, so `npm test` runs it on every pull request
// and before npm publish: a broken smoke script fails there, not after a version is on npm.
// Needs `npm run build` first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const smoke = join(root, 'test', 'smoke-published.mjs');

test('the smoke check reads a recording through the installed package, and refuses another version', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'smoke-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync('npm', ['pack', '--silent', '--ignore-scripts', '--pack-destination', dir], { cwd: root });
  const tarball = readdirSync(dir).find((n) => n.endsWith('.tgz'));
  writeFileSync(join(dir, 'package.json'), '{"name":"smoke","private":true}');
  execFileSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--offline', `./${tarball}`], { cwd: dir });
  const version = JSON.parse(execFileSync('node', ['-p', 'JSON.stringify(require("./package.json").version)'], { cwd: root, encoding: 'utf8' }));
  const ok = spawnSync('node', [smoke, dir, version], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /read GET \/transaction-messages\/\{id\} as sent/);
  const wrong = spawnSync('node', [smoke, dir, '0.0.0-not-this']);
  assert.equal(wrong.status, 1);
});

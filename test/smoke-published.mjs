#!/usr/bin/env node
// After a release: reads one recorded API answer through the package as installed from npm, so a
// release that npm serves broken (or not at all) fails the publish workflow (E2).
//
//   node test/smoke-published.mjs <folder with node_modules> <expected version>
//
// The publish workflow installs the just-published version into an empty folder first. Nothing is
// sent anywhere: the client gets a fetch that answers with the recording.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [folder, expected] = process.argv.slice(2);
if (!folder || !expected) {
  console.error('usage: smoke-published.mjs <folder> <expected version>');
  process.exit(2);
}
const require = createRequire(join(resolve(folder), 'package.json'));
const installed = require('@astrada.co/ts-astrada-sdk/package.json').version;
if (installed !== expected) {
  console.error(`smoke: npm installed ${installed}, expected ${expected}`);
  process.exit(1);
}
const sdk = require('@astrada.co/ts-astrada-sdk');
const recording = JSON.parse(readFileSync(new URL('./recorded/GET_transaction-messages_id.200.json', import.meta.url), 'utf8'));
const fetchApi = async () => new Response(JSON.stringify(recording.body), { status: recording.status, headers: { 'Content-Type': 'application/hal+json' } });
const astrada = new sdk.Astrada({ environment: 'sandbox', accessToken: 'smoke', fetchApi });
const message = await astrada.transactionMessages.get(recording.body.id);
if (JSON.stringify(message) !== JSON.stringify(recording.body)) {
  console.error('smoke: the installed package did not return the recorded answer as sent');
  process.exit(1);
}
// The ES module entry point loads too.
const esm = await import(require.resolve('@astrada.co/ts-astrada-sdk').replace(/index\.js$/, 'esm/index.js'));
if (typeof esm.Astrada !== 'function') {
  console.error('smoke: the ES module entry point has no Astrada');
  process.exit(1);
}
console.log(`smoke: @astrada.co/ts-astrada-sdk@${installed} from npm read GET /transaction-messages/{id} as sent`);

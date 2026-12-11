/*
 * createNetworkBulkEnrollment: POST /network-bulk-enrollments
 *
 * The part between the region markers is the TypeScript SDK sample on this operation's page
 * in the API reference (docs.astrada.co).
 *
 * Run it:  npx tsx examples/reference/createNetworkBulkEnrollment.ts
 * Needs:   ASTRADA_ACCOUNT_ID, ASTRADA_CLIENT_ID, ASTRADA_CLIENT_SECRET (a sandbox API client).
 */
// region sample
import { Astrada } from '@astrada.co/ts-astrada-sdk';

const astrada = new Astrada({
  environment: 'sandbox',
  accountId: process.env.ASTRADA_ACCOUNT_ID!,
  clientId: process.env.ASTRADA_CLIENT_ID!,
  clientSecret: process.env.ASTRADA_CLIENT_SECRET!,
});

const enrollment = await astrada.networkBulkEnrollments.create({
  subaccountId: '11111111-1111-4111-8111-111111111111',
  network: 'MASTERCARD',
  bin: '55555555',
  company: { legalName: 'Lumen Freight Inc.' },
  cardAdmin: { name: 'Ada Okafor', email: 'ada.okafor@lumenfreight.example' },
  outreach: 'astrada',
  consent: { accepted: true, version: 'kickoff-consent-v2' },
});
console.log(enrollment.state);
// endregion sample

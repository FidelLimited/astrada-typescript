/*
 * getOpenNetworkBulkEnrollment: GET /network-bulk-enrollments/open
 *
 * The part between the region markers is the TypeScript SDK sample on this operation's page
 * in the API reference (docs.astrada.co).
 *
 * Run it:  npx tsx examples/reference/getOpenNetworkBulkEnrollment.ts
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

const open = await astrada.networkBulkEnrollments.getOpen({
  subaccountId: '11111111-1111-4111-8111-111111111111',
  network: 'MASTERCARD',
  bin: '55555555',
});
console.log('open:', open.open);
// endregion sample

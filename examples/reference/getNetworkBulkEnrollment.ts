/*
 * getNetworkBulkEnrollment: GET /network-bulk-enrollments/{networkBulkEnrollmentId}
 *
 * The part between the region markers is the TypeScript SDK sample on this operation's page
 * in the API reference (docs.astrada.co).
 *
 * Run it:  npx tsx examples/reference/getNetworkBulkEnrollment.ts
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

const enrollment = await astrada.networkBulkEnrollments.get('77777777-7777-4777-8777-777777777777');
console.log(enrollment.state);
// endregion sample

/*
 * createEnrollmentLink: POST /enrollment-links
 *
 * The part between the region markers is the TypeScript SDK sample on this operation's page
 * in the API reference (docs.astrada.co).
 *
 * Run it:  npx tsx examples/reference/createEnrollmentLink.ts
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

const link = await astrada.enrollmentLinks.create({
  subaccountId: '11111111-1111-4111-8111-111111111111',
  kind: 'cardholder',
  customerReferenceId: '12121212-1212-4212-8212-121212121212',
  organizationName: 'Lumen Freight',
  platformName: 'Northwind Travel',
});
console.log(link.url);
// endregion sample

/*
 * deleteCardSubscription: DELETE /card-subscriptions/{subscriptionId}
 *
 * The part between the region markers is the TypeScript SDK sample on this operation's page
 * in the API reference (docs.astrada.co).
 * Sandbox only: every call under astrada.sandbox refuses any other host.
 *
 * Run it:  npx tsx examples/reference/deleteCardSubscription.ts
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

await astrada.sandbox.deleteCardSubscription('33333333-3333-4333-8333-333333333333');
console.log('Card subscription deleted');
// endregion sample

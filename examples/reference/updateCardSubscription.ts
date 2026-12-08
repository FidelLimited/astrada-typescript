/*
 * updateCardSubscription: PATCH /card-subscriptions/{subscriptionId}
 *
 * The part between the region markers is the TypeScript SDK sample on this operation's page
 * in the API reference (docs.astrada.co).
 *
 * Run it:  npx tsx examples/reference/updateCardSubscription.ts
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

const subscription = await astrada.cardSubscriptions.update('33333333-3333-4333-8333-333333333333', {
  state: 'deactivated',
  deactivationReason: 'cardholder_offboarded',
});
console.log(subscription.state);
// endregion sample

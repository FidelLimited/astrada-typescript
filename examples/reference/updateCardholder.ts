/*
 * updateCardholder: PATCH /cards/{cardId}/cardholder
 *
 * The part between the region markers is the TypeScript SDK sample on this operation's page
 * in the API reference (docs.astrada.co).
 *
 * Run it:  npx tsx examples/reference/updateCardholder.ts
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

const cardholder = await astrada.cards.updateCardholder('22222222-2222-4222-8222-222222222222', {
  subaccountId: '11111111-1111-4111-8111-111111111111',
  firstName: 'Ada',
  lastName: 'Okafor',
  email: 'ada.okafor@lumenfreight.example',
});
console.log(cardholder.email);
// endregion sample

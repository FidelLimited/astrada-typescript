/*
 * getCardholder: GET /cards/{cardId}/cardholder
 *
 * The part between the region markers is the TypeScript SDK sample on this operation's page
 * in the API reference (docs.astrada.co).
 *
 * Run it:  npx tsx examples/reference/getCardholder.ts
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

const cardholder = await astrada.cards.getCardholder('22222222-2222-4222-8222-222222222222');
console.log(cardholder.email);
// endregion sample

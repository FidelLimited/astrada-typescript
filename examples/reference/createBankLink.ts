/*
 * createBankLink: POST /bank-links
 *
 * The part between the region markers is the TypeScript SDK sample on this operation's page
 * in the API reference (docs.astrada.co).
 *
 * Run it:  npx tsx examples/reference/createBankLink.ts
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

const bankLink = await astrada.bankLinks.create({
  id: 'lumen-freight-bank-link-0001',
  subaccountId: '11111111-1111-4111-8111-111111111111',
});
// Open the hosted link in a browser to connect the bank.
console.log(bankLink.hostedLink);
// endregion sample

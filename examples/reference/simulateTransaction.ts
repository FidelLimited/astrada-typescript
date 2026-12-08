/*
 * simulateTransaction: POST /simulate/transactions
 *
 * The part between the region markers is the TypeScript SDK sample on this operation's page
 * in the API reference (docs.astrada.co).
 * Sandbox only: every call under astrada.sandbox refuses any other host.
 *
 * Run it:  npx tsx examples/reference/simulateTransaction.ts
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

const accepted = await astrada.sandbox.simulateTransaction({
  cardId: '22222222-2222-4222-8222-222222222222',
  type: 'authorization',
  amount: 4500,
  currency: 'USD',
  merchant: { name: 'Northwind Travel', mcc: '4722' },
});
console.log(accepted.messageId);
// endregion sample

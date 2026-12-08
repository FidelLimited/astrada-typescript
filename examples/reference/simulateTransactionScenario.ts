/*
 * simulateTransactionScenario: POST /simulate/transaction/scenario
 *
 * The part between the region markers is the TypeScript SDK sample on this operation's page
 * in the API reference (docs.astrada.co).
 * Sandbox only: every call under astrada.sandbox refuses any other host.
 *
 * Run it:  npx tsx examples/reference/simulateTransactionScenario.ts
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

const accepted = await astrada.sandbox.simulateTransactionScenario({
  scenario: 'simple_purchase',
  cardId: '22222222-2222-4222-8222-222222222222',
  subaccountId: '11111111-1111-4111-8111-111111111111',
});
console.log(accepted.transactions.map((transaction) => transaction.messageIds));
// endregion sample

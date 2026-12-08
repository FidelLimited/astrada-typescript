/*
 * listTransactionMatches: GET /transaction-matches/{subaccountId}
 *
 * The part between the region markers is the TypeScript SDK sample on this operation's page
 * in the API reference (docs.astrada.co).
 *
 * Run it:  npx tsx examples/reference/listTransactionMatches.ts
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

const page = await astrada.transactionMatches.list('11111111-1111-4111-8111-111111111111', {
  minConfidence: 'HIGH',
  limit: 25,
});
console.log(page.items.map((match) => match.confidence));
// endregion sample

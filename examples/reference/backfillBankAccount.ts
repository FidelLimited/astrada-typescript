/*
 * backfillBankAccount: POST /bank-accounts/{bankAccountId}/backfill
 *
 * The part between the region markers is the TypeScript SDK sample on this operation's page
 * in the API reference (docs.astrada.co).
 *
 * Run it:  npx tsx examples/reference/backfillBankAccount.ts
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

const result = await astrada.bankAccounts.backfill('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', {
  startDate: '2026-09-01',
  endDate: '2026-11-30',
});
console.log('matchesFound:', result.matchesFound);
// endregion sample

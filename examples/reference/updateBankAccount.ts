/*
 * updateBankAccount: PATCH /bank-accounts/{bankAccountId}
 *
 * The part between the region markers is the TypeScript SDK sample on this operation's page
 * in the API reference (docs.astrada.co).
 *
 * Run it:  npx tsx examples/reference/updateBankAccount.ts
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

const bankAccount = await astrada.bankAccounts.update('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', {
  cardIds: ['22222222-2222-4222-8222-222222222222'],
});
console.log(bankAccount.cardIds);
// endregion sample

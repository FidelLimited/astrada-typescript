/*
 * getRawTransactionMessage: GET /transaction-messages/{transactionMessageId}/raw
 *
 * The part between the region markers is the TypeScript SDK sample on this operation's page
 * in the API reference (docs.astrada.co).
 *
 * Run it:  npx tsx examples/reference/getRawTransactionMessage.ts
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

const raw = await astrada.transactionMessages.getRaw('99999999-9999-4999-8999-999999999999');
// The payload varies by network and message: these are its field names.
console.log(Object.keys(raw?.raw ?? {}));
// endregion sample

/*
 * createWebhook: POST /webhooks
 *
 * The part between the region markers is the TypeScript SDK sample on this operation's page
 * in the API reference (docs.astrada.co).
 *
 * Run it:  npx tsx examples/reference/createWebhook.ts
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

const webhook = await astrada.webhooks.create({
  url: 'https://hooks.lumenfreight.example/astrada',
  eventTypes: ['transaction.created', 'transaction.updated'],
  subaccountId: '11111111-1111-4111-8111-111111111111',
});
// Keep webhook.secret in your secret store: only this response returns it.
console.log(webhook.id);
// endregion sample

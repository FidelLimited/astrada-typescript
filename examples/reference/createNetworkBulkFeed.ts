/*
 * createNetworkBulkFeed: POST /network-bulk-feeds
 *
 * The part between the region markers is the TypeScript SDK sample on this operation's page
 * in the API reference (docs.astrada.co).
 *
 * Run it:  npx tsx examples/reference/createNetworkBulkFeed.ts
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

const feed = await astrada.networkBulkFeeds.create({
  network: 'MASTERCARD',
  type: 'SMARTDATA',
  networkReference: 'G1234567',
  subaccountId: '11111111-1111-4111-8111-111111111111',
  expectedCardCount: 250,
});
console.log(feed.id);
// endregion sample

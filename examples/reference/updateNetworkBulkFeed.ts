/*
 * updateNetworkBulkFeed: PATCH /network-bulk-feeds/{networkBulkFeedId}
 *
 * The part between the region markers is the TypeScript SDK sample on this operation's page
 * in the API reference (docs.astrada.co).
 *
 * Run it:  npx tsx examples/reference/updateNetworkBulkFeed.ts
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

const feed = await astrada.networkBulkFeeds.update('66666666-6666-4666-8666-666666666666', {
  expectedCardCount: 300,
});
console.log(feed.state);
// endregion sample

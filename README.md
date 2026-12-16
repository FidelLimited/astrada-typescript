# Astrada TypeScript SDK

The TypeScript and JavaScript client for the [Astrada API](https://docs.astrada.co/reference): manage subaccounts
and enrollment links for Visa, Mastercard and American Express cards, then read their transactions and receive
them as webhooks.

The SDKs have no card-enrollment methods. Card enrollment happens in the browser with the Unified Enrollment SDK
v2 or an enrollment link. If you are an approved direct-API partner and send card data through the generic
request method, it passes through your server and your PCI scope applies.

**Start here:** [sign up for a sandbox](https://astrada.co/sandbox) ·
[Getting Started](https://docs.astrada.co/docs/getting-started-1) ·
[Authentication](https://docs.astrada.co/docs/authentication) ·
[API reference](https://docs.astrada.co/reference)

Questions: support@astrada.co. Bugs and feature requests: [GitHub issues](https://github.com/FidelLimited/astrada-typescript/issues).
Security problems: report them privately as [SECURITY.md](https://github.com/FidelLimited/astrada-typescript/blob/main/SECURITY.md) explains.

[SDK reference (TypeDoc)](https://fidellimited.github.io/astrada-typescript/) · [Client methods](docs/client.md) · [Changelog](CHANGELOG.md)

## Install

```bash
npm install @astrada.co/ts-astrada-sdk
```

Requirements:

- Node.js 20+ (it uses the built-in `fetch`). Every Node.js line its maintainers still support is tested in CI
  (now 20, 22 and 24); support for a line is dropped only in a major release.
- TypeScript 5.0 or later for the types (they are checked with TypeScript 5.9).

It ships ES modules and CommonJS with types, so `import` and `require` both work.

Coming from 2.x? See [Upgrading from 2.x](#upgrading-from-2x).

## First call

With the sandbox credentials from your sign-up in the environment, list your subaccounts:

```ts
import { Astrada } from '@astrada.co/ts-astrada-sdk';

const astrada = new Astrada({ environment: 'sandbox', accountId: process.env.ASTRADA_ACCOUNT_ID!,
  clientId: process.env.ASTRADA_CLIENT_ID!, clientSecret: process.env.ASTRADA_CLIENT_SECRET! });
const page = await astrada.subaccounts.list({ limit: 5 });
console.log(page.items.map((s) => s.name));
```

## Choose the environment and log in

Every call goes to one environment, `sandbox` or `production`, and the SDK will not guess: `new Astrada({...})`
without `environment` (or a `basePath`) throws. Sandbox and production have separate accounts and separate API
clients, so credentials from one are refused by the other (an `UnauthorizedError`).

The client logs in with your API client's id and secret (the OAuth2 client-credentials grant, see
[Authentication](https://docs.astrada.co/docs/authentication)), keeps the token until shortly before it
expires, and logs in again by itself. Calls made at the same time while no token is cached share one token
request.

The examples below import this file, `astrada.ts`:

```ts
// file: astrada.ts
import { Astrada } from '@astrada.co/ts-astrada-sdk';

export const astrada = new Astrada({
  environment: 'sandbox', // or 'production'
  accountId: process.env.ASTRADA_ACCOUNT_ID!,
  clientId: process.env.ASTRADA_CLIENT_ID!,
  clientSecret: process.env.ASTRADA_CLIENT_SECRET!,
});
```

Make one client and share it, so the whole application shares one login.

Its namespaces follow the API reference: `subaccounts`, `cards`, `cardSubscriptions`, `cardVerifications`,
`enrollmentLinks`, `enrollmentMethods`, `networkBulkFeeds`, `networkBulkEnrollments`, `transactions`,
`transactionMessages`, `webhooks`, `binLookup`, the Banking API's `bankLinks`, `bankAccounts`,
`bankSubscriptions`, `bankTransactions` and `transactionMatches`, and `sandbox`. [docs/client.md](docs/client.md)
lists every method.

Path parameters come first, then the query parameters or the body as one plain object, then per-call options:

```ts
import { EventType } from '@astrada.co/ts-astrada-sdk';
import { astrada } from './astrada.js';

const subscription = await astrada.cardSubscriptions.get('3c9d2f1a-8b7e-4c6d-9a5f-0e1b2c3d4e5f', { expand: ['card'] });
const webhook = await astrada.webhooks.create({
  url: 'https://example.com/astrada/webhooks',
  eventTypes: [EventType.TRANSACTION_CREATED, EventType.TRANSACTION_UPDATED],
  subaccountId: '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b',
});
console.log(subscription.state, webhook.id);
```

`basePath` replaces the environment's host when you need another one, such as a local stand-in server in tests.

## Mint a token for the browser enrollment SDK

The Unified Enrollment SDK v2 in your page asks your backend for a token (its `getAccessToken` option). Mint it
with your **SDK client**: the separate client id and secret Astrada gives you for the browser.

**Never hand the browser a token of your backend client.** It would carry every scope the backend holds, writes
and `banking:admin` included, so `mintSdkAccessToken` refuses the client's own `clientId` unless the client calls
the sandbox API.

**Choose the scopes.** The token carries every scope the SDK client holds; the login does not narrow a token on
request. List in `allowedScopes` only the scopes the browser calls need, from the [SDK credentials
table](https://docs.astrada.co/docs/authentication#sdk-credentials):

- the ones in the sample. `card-subscriptions:create` enrolls cards and cannot deactivate one; a new SDK
  client holds it. `card-subscriptions:write` can also deactivate cards: take it off the list once Astrada
  has switched your SDK client and cards enroll with the new token;
- `cards:read` if you want the card lookup;
- `network-bulk-feeds:write` if your SDK client holds it in place of `network-bulk-enrollments:write`, for
  bulk enrollment requests on admin pages.

Never list `banking:admin` or `webhooks:write`. If your SDK client holds any scope the browser does not need, ask
Astrada to remove it. If you do not offer bank sign-in, leave out the two banking scopes and have them removed
too.

With `allowedScopes`, the call throws `UnexpectedScopesError` instead of returning a token that carries any scope
outside the list (the check covers the scopes the login states in its answer). A token missing a listed scope is
still returned.

**What the token reaches.** It is not tied to one subaccount: for its five minutes it works on every subaccount
of your account:

- for card enrollment and card lookups;
- with the banking scopes, for bank links and bank data;
- with the bulk enrollment scopes, for bulk enrollment requests.

Your server decides who gets a token, not what the token reaches. So check that the signed-in user may use the
subaccount the page opens, and remember that a user who copies the token can call the API with it until it
expires.

Sandbox self sign-up only, never in production: that account has one client for both uses, so its token carries
every backend scope. There, leave `allowedScopes` out (or pass it as undefined).

```ts
import { createServer, type IncomingMessage } from 'node:http';
import { astrada } from './astrada.js';

const sdkClientId = process.env.ASTRADA_SDK_CLIENT_ID;
const sdkClientSecret = process.env.ASTRADA_SDK_CLIENT_SECRET;
if (!sdkClientId || !sdkClientSecret) {
  throw new Error('Set ASTRADA_SDK_CLIENT_ID and ASTRADA_SDK_CLIENT_SECRET');
}

// Replace with your own session check (and the subaccounts the user may use). It refuses everyone
// until you do, so this route never hands a token to an anonymous caller.
function requireSession(_req: IncomingMessage): boolean {
  return false;
}

createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/your-backend/astrada-sdk-token') {
    if (!requireSession(req)) {
      res.writeHead(401).end();
      return;
    }
    try {
      const token = await astrada.mintSdkAccessToken({
        clientId: sdkClientId,
        clientSecret: sdkClientSecret,
        // Example: replace with the scopes the browser calls need.
        allowedScopes: ['subaccounts:read', 'card-subscriptions:read', 'card-subscriptions:create',
          'card-subscriptions:write', // only until Astrada has switched your SDK client to :create
          'card-verifications:read', 'card-verifications:write', 'enrollment-methods:write',
          'network-bulk-enrollments:write', // bulk enrollment requests on admin pages
          'banking:read', 'banking:write'],
      });
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }).end(token);
    } catch (error) {
      console.error('could not mint the SDK token', error); // an UnexpectedScopesError names the extra scopes
      res.writeHead(502).end();
    }
    return;
  }
  res.writeHead(404).end();
}).listen(3000);
```

## List your subaccounts

Cards belong to subaccounts. `list` returns one page: `items`, `hasMore`, and `nextCursor` to pass as `cursor`
for the next page. `listAll` walks every page for you.

```ts
import { astrada } from './astrada.js';

const firstPage = await astrada.subaccounts.list({ limit: 10 });
console.log(firstPage.items.map((s) => s.name), firstPage.hasMore);
if (firstPage.nextCursor) {
  const secondPage = await astrada.subaccounts.list({ limit: 10, cursor: firstPage.nextCursor });
  console.log(secondPage.items.length);
}

for await (const subaccount of astrada.subaccounts.listAll({ limit: 100 })) {
  console.log(subaccount.id, subaccount.name);
}
```

## Enroll a card

The simplest way to enroll a card is an enrollment link: a hosted page where the cardholder enters their own
card. Create one for a subaccount and send its `url` to the cardholder. (To build enrollment into your own pages,
use the [Unified Enrollment SDK](https://docs.astrada.co/docs/unified-enrollment-sdk-v2) in the browser instead.)

```ts
import { astrada } from './astrada.js';

const link = await astrada.enrollmentLinks.create({
  subaccountId: '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b',
  kind: 'cardholder', // one employee; 'team' for a link to share
  customerReferenceId: '2b7e9d14-5c3a-4f8e-9b21-0d6c4a8e7f35', // your id for the cardholder, a UUID
});
console.log(link.url, 'expires', link.expiresAt);
```

`url` holds the link's secret and is returned only by this call, so send it on and do not log it in
production.

## Read why a card failed

When a card's verification fails, the verification carries a `failureReason` you can show or branch on:
`category` is stable across providers, `description` is safe to show the cardholder, and `retryable` says
whether trying again can succeed.

```ts
import { astrada } from './astrada.js';

const cardId = '24c4f90d-ab3b-4f6e-8a1d-d251a4fcf34c';
for await (const verification of astrada.cardVerifications.listAll({ cardId, state: 'failed' })) {
  const reason = verification.failureReason;
  if (reason) {
    console.log(reason.category, reason.retryable ? '(can retry)' : '(do not retry)', reason.description);
  }
}
```

## Data as the API sends it

The client returns the JSON the API sent, unchanged, typed from the API definition:

- `null` stays `null`, and a field the API left out stays absent, so `x === null` and `JSON.stringify` agree
  with the wire.
- Dates without a time (`transactionOccurrenceDate`, a bank transaction's `date`, a bulk feed's
  `transactionStartDate`) are `'YYYY-MM-DD'` strings, so no time zone can move the day. Timestamps are ISO 8601
  strings; pass one to `new Date()` when you need a `Date`.
- Enums are open: a value newer than this SDK (a new transaction status, a new card network) arrives as sent,
  and the types say so (`'PENDING' | 'SETTLED' | ... | (string & {})`), so handle the values you do not know.
  Country fields take any ISO 3166 code.
- Every set of enum values is a const object of the same name, exported from the package root:
  `MessageType.AUTH_REQU` is `'AUTH_REQU'`, `EventType.TRANSACTION_CREATED` is `'transaction.created'`. The
  values are the API's strings, so a constant goes where a string is expected and a field compares equal to it.
  The older per-field names (`TransactionMessageMessageTypeEnum`, `WebhookEventType`) still work and are
  deprecated.
- Fields the API added after this SDK was built are kept on the object, and keys keep their spelling
  (`single-enrollment`).
- Amounts on transactions and transaction messages are decimal numbers in the currency's major units
  (`12.34` is 12.34 USD). The sandbox simulations take whole minor units (`4500` is 45.00). `toMinorUnits` and
  `fromMinorUnits` convert, with each currency's decimals (`JPY` has none, `KWD` three).
- A card says `network: 'visa'`, a transaction `network: 'VISA'`. `networkOf` gives one spelling for both, the
  values of `Network` (`networkOf(transaction.network) === Network.VISA`).
- Links are `{ href }` objects, except that `GET /transaction-messages/{id}` sends `_links.self` as a bare path
  string (`"/transaction-messages/..."`); it is returned as sent, so read the path from either form.

**Strict mode.** `new Astrada({ ..., strict: true })` checks every answer against the API definition and throws
`ResponseValidationError` when one is not the shape it gives: a missing required field, `null` where the
definition does not allow it, an empty string in a required date-time, a number where it says object. `path`
names the field (`$.dateTime`) and `raw` holds the whole answer. Extra fields, new enum values and a link sent as
a bare path or http(s) URL never throw.

Without `strict`, an answer is never emptied or changed, and never throws: what does not match is there as sent,
an empty date-time included (`""`).

**Strict mode and webhooks.** With `strict: true`, a webhook whose body fails a field check throws
`WebhookPayloadError`, and the receive pattern in [Receive webhooks](#receive-webhooks) keeps it and answers
`2xx` without running handlers. Real Mastercard clearing deliveries can carry an empty `dateTime`, so a strict
receiver finds them in its kept store, not handled and not lost.

```ts
import { networkOf, responseOf, toMinorUnits } from '@astrada.co/ts-astrada-sdk';
import type { Transaction } from '@astrada.co/ts-astrada-sdk/types';
import { astrada } from './astrada.js';

const transaction: Transaction = await astrada.transactions.get('9e1f3a2b-4c5d-4e6f-8a7b-0c1d2e3f4a5b');
console.log(transaction.transactionOccurrenceDate); // '2026-11-27', whatever the server's time zone
console.log(transaction.cardId === null ? 'bank-sourced, no card' : transaction.cardId);
console.log(toMinorUnits(transaction.transactionHoldAmount, transaction.transactionCurrency)); // 12.34 USD gives 1234
const card = transaction.cardId ? await astrada.cards.get(transaction.cardId) : undefined;
console.log(networkOf(card?.network) === networkOf(transaction.network));
console.log(responseOf(transaction)?.status); // 200; the answer's headers too
```

## Simulate a transaction in the sandbox

In the sandbox you can make an enrolled card transact. The transaction arrives a few moments later through the
`transaction.created` webhook and in `transactions.list`. See [Sandbox
API](https://docs.astrada.co/docs/sandbox-api) for what each simulation does.

**Sandbox only.** The simulations are under `astrada.sandbox`, and every one of them throws `SandboxOnlyError`
before sending anything (the login included) unless the client has `environment: 'sandbox'` and the sandbox API
host. A custom `basePath`, such as a mock server, passes only when you mark it with `basePathIsSandbox: true`;
the production host never passes.

```ts
import { SimulationTransactionType, toMinorUnits } from '@astrada.co/ts-astrada-sdk';
import { astrada } from './astrada.js';

const { messageId } = await astrada.sandbox.simulateTransaction({
  cardId: '24c4f90d-ab3b-4f6e-8a1d-d251a4fcf34c',
  type: SimulationTransactionType.AUTHORIZATION,
  amount: toMinorUnits(45, 'USD'), // minor units: 4500 is 45.00
  currency: 'USD',
  merchant: { name: 'Corner Coffee', mcc: '5814', city: 'Austin', country: 'USA' },
});

// Once the message is processed, find the transaction it created.
const found = await astrada.transactions.list({ transactionMessageId: messageId });
for (const transaction of found.items) {
  // Major units: 45 here, for the 4500 sent above.
  console.log(transaction.status, transaction.transactionHoldAmount, transaction.transactionCurrency);
}
```

## Test bulk enrollment in sandbox

With bulk enrollment the card network sends Astrada a file of a company's cards on a schedule. In the sandbox you
play the network:

1. Create a bulk feed.
2. Deliver a simulated file for it.

The real pipeline then enrolls the cards and their transactions, with the same webhooks as in production
(`networkbulkfeed.statechanged`, `cardsubscription.created`, then `transaction.*`).

`simulateBulkFeedFile` picks the simulation by the feed's `type`: `GL` (American Express), `SMARTDATA`
(Mastercard), `VBDS` or `VCF` (Visa). It is sandbox only, with the same guard as the other simulations. The
walkthrough, with each network's reference format, is [Testing Bulk
Enrollment](https://docs.astrada.co/docs/sandbox-bulk-enrollment).

The feed's body is a union on `network`: set `network` and the type shows that network's fields.

```ts
import { ConflictError, NetworkCode } from '@astrada.co/ts-astrada-sdk';
import { astrada } from './astrada.js';

const networkReference = '1_123_45_6789'; // a Visa RPIC
try {
  await astrada.networkBulkFeeds.create({
    network: NetworkCode.VISA,
    type: 'VCF',
    networkReference,
    subaccountId: '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b',
  });
} catch (error) {
  if (!(error instanceof ConflictError)) throw error; // 409: the feed exists already, reuse it
}

await astrada.sandbox.simulateBulkFeedFile({
  type: 'VCF',
  networkReference,
  cardCount: 5, // the same sandbox cards every call
  newCardCount: 2, // cards this subaccount has not seen
  transactionsPerCard: 3,
});
```

## Clear test data in the sandbox

`astrada.sandbox` also has the sandbox-only deletes, for clearing test data between runs. They cannot be undone.

- `deleteSubaccount`: the subaccount and everything under it (bank links, card subscriptions, cards,
  transactions, bulk feeds and webhooks).
- `deleteCardSubscription`.
- `deleteNetworkBulkFeed`.

**How a delete answers.** Each answers when the delete has finished, `204`, or throws `ServerError` (`502`) when
a step failed. Calling it again after a failure is safe, because finished steps are skipped.

**No automatic retries.** The SDK never retries them itself, since a second call while the first is still running
is not safe. The one exception is a `401`, which means the token was refused and the delete never ran, so it is
sent once more with a new token.

**How long the SDK waits.** Up to 5 minutes for the answer (`sandbox.SANDBOX_DELETE_TIMEOUT_MS`, or your
`timeoutMs` when it is longer or `0`). Two other limits can end the wait first:

- Node's built-in `fetch` waits at most 300 seconds for the response headers (a longer wait needs a `fetchApi`
  with its own undici dispatcher).
- The sandbox API's gateway answers `504` after 29 seconds while a longer delete keeps running (the SDK's wait
  cannot extend that).

**After a `504`**, read the resource (`subaccounts.get`, `cardSubscriptions.get`, `networkBulkFeeds.get`) every
few seconds: `404` (`NotFoundError`) means the delete finished. A delete runs for at most about 5 minutes, so if
the resource still answers after 6 minutes, the first delete stopped part-way and calling it again is safe
(finished steps are skipped).

Production has no delete calls, and these throw `SandboxOnlyError` outside the sandbox.

```ts
import { astrada } from './astrada.js';

await astrada.sandbox.deleteSubaccount('6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b');
```

## Read a transaction's messages

A transaction lists its messages in `_links.messages`, one link per message.
`astrada.transactions.messages(transaction)` reads each one with `transactionMessages.get`, one call at a time to
stay clear of rate limits, and returns them in the order Astrada recorded them (`createdDateTime`, oldest first).
A message whose `createdDateTime` cannot be read goes last. An error from a read is thrown as it is. It needs the
`transaction-messages:read` scope.

`messageIds(transaction)` gives only the ids, in link order: the last path segment of each link, whether the link
is a full URL, a path or a bare string (a trailing slash is ignored, and the id is percent-decoded). A link with
no readable id is skipped without an error and makes no call, so `messages` can return fewer messages than
`_links.messages` has links. Transaction webhooks carry the messages
already: see `webhookMessages` in [Receive webhooks](#receive-webhooks).

```ts
import { messageIds } from '@astrada.co/ts-astrada-sdk';
import { astrada } from './astrada.js';

const transaction = await astrada.transactions.get('9e1f3a2b-4c5d-4e6f-8a7b-0c1d2e3f4a5b');
console.log(messageIds(transaction)); // the message ids, in link order
for (const message of await astrada.transactions.messages(transaction)) {
  console.log(message.createdDateTime, message.messageType, message.result, message.transactionAmount);
}
```

## Reading transaction times

A transaction message's `dateTime` is the string the API sent, and what it holds depends on the card network.
`TransactionDateTime.parse` reads it without guessing a time zone:

- Visa and Amex send UTC (`...Z`): an exact moment. `offsetMinutes` is `0` and `toDate()` returns it.
- Mastercard sends the merchant's local date and time with no offset: the wall-clock time where the card was
  used. Astrada does not receive that merchant's time zone, so it is not an exact moment: `offsetMinutes` is
  `null` and `toDate()` returns `null`. Show the local parts as they are, or use `toDateAtOffset(minutes)` if
  you know the merchant's offset. `new Date(dateTime)` would silently read it in your server's zone.
- For other networks (such as `OPEN_BANKING`) the definition does not say which zone applies: with an offset the
  value is exact, without one it is a wall time of unknown zone.

**End-of-day values.** Some messages carry an end-of-day value rather than the moment they happened. Use the
transaction's `transactionOccurrenceDate` for the purchase date.

| Messages | `dateTime` |
|---|---|
| Visa clearings (`FINL_ADVC`) | the settlement date at `23:59:59Z` |
| Visa refunds | `23:59:59Z` on the day Astrada received them |
| Mastercard clearings | the settlement date at `23:59:59`, with no offset |
| Amex clearings | the business date at `23:59:59Z` |
| Visa reversals | the time they happened (not end of day) |

To order messages across networks, use `createdDateTime` (when Astrada recorded the message, UTC).

```ts
import { TransactionDateTime } from '@astrada.co/ts-astrada-sdk';
import { astrada } from './astrada.js';

const message = await astrada.transactionMessages.get('3f2b8c1e-6a4d-4e2f-9b7a-1c5d8e9f0a2b');
const when = TransactionDateTime.parse(message.dateTime);
console.log(when.hasOffset ? when.toDate()!.toISOString() : `${when.raw} (local time, no zone: the merchant's for Mastercard)`);
console.log('recorded', message.createdDateTime);
```

## Receive webhooks

Astrada signs every webhook delivery. To receive them:

1. Give the client the webhook's secret (returned once when the webhook is created).
2. Register a handler per event type with `webhooks.on`.
3. Pass each delivery's raw body and headers to `webhooks.handle`. It checks the signature on the raw body, then
   calls the handlers registered for that type, then those registered for `'*'` (every type), each group in the
   order you registered them.

A handler's `event.data` is typed by the event type and is the body as sent.

```ts
import { appendFile } from 'node:fs/promises';
import { createServer, type IncomingMessage } from 'node:http';
import {
  Astrada,
  EventType,
  WebhookEventTypeMismatchError,
  WebhookPayloadError,
  WebhookVerificationError,
} from '@astrada.co/ts-astrada-sdk';

const astrada = new Astrada({
  environment: 'sandbox',
  accountId: process.env.ASTRADA_ACCOUNT_ID!,
  clientId: process.env.ASTRADA_CLIENT_ID!,
  clientSecret: process.env.ASTRADA_CLIENT_SECRET!,
  webhookSecret: process.env.ASTRADA_WEBHOOK_SECRET!,
});

astrada.webhooks
  .on(EventType.TRANSACTION_CREATED, async (event) => {
    // Keep handlers short: record or queue the event, then return; do slow work afterwards.
    console.log('new transaction', event.data.id, event.data.status, event.data.transactionHoldAmount);
  })
  .on(EventType.TRANSACTION_MESSAGE_CREATED, async (event) => {
    console.log('message', event.data.id, event.data.messageType);
  })
  .on('*', async (event) => {
    console.log('delivery', event.id, event.type); // every event, types newer than this SDK included
  });

createServer(async (req, res) => {
  try {
    res.writeHead(await answer(req)).end();
  } catch (error) {
    // Every delivery gets an answer. A handler that failed, a store that failed or a client that
    // disconnected mid-body ends here: 500, so Astrada delivers the event again.
    console.error(error);
    res.writeHead(500).end();
  }
}).listen(3000);

/** The status for one delivery; rejects when it should be sent again. */
async function answer(req: IncomingMessage): Promise<number> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  try {
    await astrada.webhooks.handle(Buffer.concat(chunks), req.headers);
    return 204;
  } catch (error) {
    if (error instanceof WebhookEventTypeMismatchError || error instanceof WebhookPayloadError) {
      // Signed, so it came from Astrada, but the body does not fit its type header or cannot be read
      // (not JSON), and no handler ran. A retry would send the same bytes, and after a 2xx Astrada
      // will not send this event again, so keep the raw body, the headers and the reason first (a
      // file here; a table, a queue or an alert in production). If keeping it fails, this rejects
      // and the delivery gets a 500, so it comes again.
      const kept = { body: Buffer.concat(chunks).toString('utf8'), headers: req.headers, reason: error.message };
      await appendFile('refused-webhooks.jsonl', JSON.stringify(kept) + '\n');
      return 204;
    }
    if (error instanceof WebhookVerificationError) {
      return 400; // a bad signature, a stale timestamp or missing webhook headers: refuse it
    }
    throw error; // a handler failed
  }
}
```

**What to answer:**

| Outcome | What it means | Answer |
|---|---|---|
| `handle` resolves | every handler registered for the type finished | `2xx`, as soon as it returns |
| `handle` rejects with your handler's error | a handler threw | `500`, so Astrada delivers the event again |
| `WebhookEventTypeMismatchError` (a `WebhookVerificationError`) | signed, but the body does not fit its type header (below) | keep the delivery, then `2xx` without handling it; `500` if keeping it failed, so Astrada sends it again |
| `WebhookPayloadError` (a `WebhookVerificationError`) | signed, but the body cannot be read: not JSON, or (with `strict: true`) not its type's shape | the same as a mismatch: keep it, then `2xx`; `500` if keeping it failed |
| any other `WebhookVerificationError` | a bad signature, a stale timestamp, or missing webhook headers: not shown to come from Astrada | `400` |

**Answer quickly.** Keep handlers short: record or queue the event, then return. Answer `2xx` as soon as handling
returns, and do slow work afterwards.

**Repeats.** Deliveries are retried, so the same event can arrive more than once: `event.id` stays the same
across retries, so record the ids you handled and skip repeats.

**Why keep a mismatched or unreadable delivery.** The signature passed, so it came from Astrada, and a retry
would send the same bytes and fail the same way: a `400` cannot fix it. The `2xx` means Astrada will not send the
event again and none of your handlers ran, so first keep the raw body, the headers and `error.message`, as the
sample does, or raise an alert. Catch `WebhookEventTypeMismatchError` and `WebhookPayloadError` before
`WebhookVerificationError`, since both are one.

**Replaying kept deliveries.** Most mismatches are replays or forged headers, but one can also come from an SDK
whose check is older than an API change. Then:

1. Update the SDK.
2. Replay each kept delivery with `astrada.webhooks.handle(body, headers, undefined, { toleranceSeconds })`.
   `toleranceSeconds` is a number of seconds, counted from the delivery's signed `webhook-timestamp` header (the
   default is 300), so give one larger than the delivery's age.

The signature is checked again, and the handlers run.

**How the type is checked.** The signature covers the id, timestamp and body but not the `webhook-event-type`
header, so the SDK checks the header against the signed body:

- When the body has a top-level `eventType` (covered by the signature), the SDK dispatches on that type and
  refuses a delivery whose header names another.
- A body without one must have the shape of the type the header names: its `_links.self` resource (relative or
  absolute; the path is compared), or the keys that bank, match and enrichment events always carry (a key counts
  when present, even with a null value; an enrichment's `merchant` needs a value).
- A transaction message comes without `_links`, so `transactionmessage.created` also fits a body with no self
  link that has `id`, `messageType` and a `cardId` key; one whose `_links.self` points elsewhere is refused.
- Fields the SDK does not know never fail the check, with two exceptions that stop a deleted delivery passing as
  its created sibling and back: `banktransaction.created` refuses a body with a non-null `deletedAt` and
  `banktransaction.deleted` needs one, and `transaction.match.created` refuses a body with a non-null top-level
  `reason` (a created match has `reasons`; a `null` one counts as absent).
- A type newer than the SDK passes whatever its body.

Either refusal throws `WebhookEventTypeMismatchError`, handled as described above.

**One limit.** A resource's `.created` and `.updated` events have the same body, so the header chooses between
those two when the body has no `eventType`. A captured delivery can be sent again within the five-minute window
under its sibling type; the SDK does not detect that, so de-duplicate on the delivery id (`event.id`, the
`webhook-id` header).

`webhooks.verify` checks a delivery and returns the event without calling handlers.

Every event type has typed `data`. `transactionmessage.created` has the transaction message, and
`transaction.created` and `transaction.updated` the transaction, with the messages a transaction webhook embeds
under `_embedded.messages`. Every other event type has its payload type from the API definition, such as
`BankLinkCompletedWebhookPayload` for `banklink.completed` or `NetworkBulkFeedWebhookPayload` for
`networkbulkfeed.statechanged` (`WebhookEventPayloads` in `@astrada.co/ts-astrada-sdk/types` lists them all).

That typing comes through `on(...)`. `verify()` does not narrow `data` by `type`: after checking the returned
event's `type`, its `data` is still the union of every event's data. For typed `data`, register a handler with
`on`.

Those payloads are `WebhookPayload<...>`: a key the payload does not list reads as `unknown`, so a field Astrada
adds later is still there, and code written for the JSON object these events had before still compiles. An event
type newer than this SDK has the JSON object.

**Messages on transaction webhooks.** `webhookMessages(event)` returns the messages a `transaction.created` or
`transaction.updated` delivery carries under `_embedded.messages`, as `TransactionWebhookMessage` objects. Each is
a projection of the message (its `id`, `messageType`, amounts and `superseded`), not the whole message
`transactionMessages.get` returns. The list is empty when the delivery has no messages, for every other event
type, and when the body has no list there. It never throws; it takes any verified event or a stored
`{ type, data }`.

```ts
import { Astrada, webhookMessages } from '@astrada.co/ts-astrada-sdk';

declare const astrada: Astrada;

astrada.webhooks
  .on('transaction.updated', (event) => {
    for (const message of webhookMessages(event)) console.log(event.data.id, message.id, message.messageType);
  })
  .on('banklink.completed', (event) => {
    for (const account of event.data.bankAccounts) console.log(event.data.bankLinkId, account.id, account.cardIds);
  })
  .on('bankaccount.state_changed', (event) => {
    console.log(event.data.bankAccountId, event.data.previousState, '->', event.data.state, event.data.expiresAt);
  });
```

With `strict: true`, a typed event whose body is not its shape throws `WebhookPayloadError` naming the field
(`$.transactionOccurrenceDate`, `$.bankAccounts[0].id`); without it, the body is handed over as sent. A field
the API definition does not list, or an enum value newer than this SDK, never throws. The payloads of every event
type are on the [Event Types](https://docs.astrada.co/reference/event-types) page.

**Upgrading a strict client.** From this release strict mode also checks the eleven newly typed events against
their webhook payload schemas (and the card-subscription and cardholder events against their payload schemas
instead of the resource ones). A delivery strict mode passed before can now throw `WebhookPayloadError`, so test
a `strict: true` client against its own deliveries before upgrading.

## Test your webhook handler

`signTestWebhook(secret, body, { type })` signs a body the way Astrada does and returns the headers, so your
handler's real signature check passes in a test. Use a test secret, never your live one.

```ts
import { Astrada, EventType, signTestWebhook, WebhookEventTypeMismatchError } from '@astrada.co/ts-astrada-sdk';

const secret = 'whsec_' + Buffer.from('standin webhook secret, 32 bytes').toString('base64'); // a made-up test secret
const astrada = new Astrada({ environment: 'sandbox', accessToken: 'test-token', webhookSecret: secret });
const seen: string[] = [];
astrada.webhooks.on(EventType.TRANSACTION_CREATED, (event) => {
  seen.push(event.data.id);
});

// A transaction.created body is the transaction; its _links.self is what the type check reads.
const body = JSON.stringify({
  _links: { self: { href: '/transactions/7d3e9f1a-2b4c-4d6e-8f0a-1b2c3d4e5f6a' } },
  id: '7d3e9f1a-2b4c-4d6e-8f0a-1b2c3d4e5f6a',
  status: 'PENDING', /* ... */
});
const headers = signTestWebhook(secret, body, { type: EventType.TRANSACTION_CREATED });
await astrada.webhooks.handle(body, headers);
console.log(seen); // [ '7d3e9f1a-2b4c-4d6e-8f0a-1b2c3d4e5f6a' ]

// The same body under another type: refused with the mismatch error. Your endpoint keeps the body,
// the headers and the message, then answers 2xx (see Receive webhooks).
const replayed = signTestWebhook(secret, body, { type: EventType.TRANSACTION_MESSAGE_CREATED });
const refused = await astrada.webhooks.handle(body, replayed).catch((error: unknown) => error);
console.log(refused instanceof WebhookEventTypeMismatchError); // true
```

To receive real sandbox deliveries on your own machine, expose your local server with a tunnel of your choice
and create a sandbox webhook with the tunnel's `https` URL.

## Filter, sort and expand lists

List methods take their filters next to `limit`. Several filters return only what matches all of them, with one
exception: `transactions.list` answers `400` to `cardId` and `networkBulkFeedId` together.

**Cardholder filters.** The `transactions.list` filters `companyId`, `legalEntityId` and `legalEntityName` read
cardholder data, so they need the `cardholder:read` scope. With any of them a page can hold fewer than `limit`
transactions, even none, while `hasMore` is still true: page with `listAll` rather than stopping at a short page.

**Order.** `transactions.list` also takes `order` (`'desc'`, newest `createdAt` first, is the default; `'asc'` is
oldest first).

**Expand.** `expand` inlines related resources under `_embedded` in the same response, so a transaction can carry
its card, card subscription and cardholder without more calls. `expanded(resource)` returns them as a plain object
for a transaction, a card subscription or a card: `expanded(transaction).card` is a `Card` or `undefined`.

- A key is absent when you did not ask for it, or when the resource does not exist (a card without cardholder
  data, a card that was deleted, a transaction without a card), so check for `undefined` even when you asked.
- It shows the resource's current values, except a cardholder's `corporate`, which is the one in effect on the
  transaction's date (its `networkToken` is always the current one).
- Each expanded resource needs its own read scope (`cards:read`, `card-subscriptions:read`, `cardholder:read`).

```ts
import { CardSubscriptionState, expanded } from '@astrada.co/ts-astrada-sdk';
import { astrada } from './astrada.js';

const subaccountId = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';

// Filters: the subaccount's active card subscriptions, and its US cards that expire in 2027.
const active = await astrada.cardSubscriptions.list({ subaccountId, state: CardSubscriptionState.ACTIVE, limit: 50 });
const expiring = await astrada.cards.list({ subaccountId, country: 'USA', expiryYear: 2027 });
console.log(active.items.length, expiring.items.length);

// Sort and expand: the oldest transactions first, each with its card and cardholder inlined.
const page = await astrada.transactions.list({ subaccountId, order: 'asc', expand: ['card', 'cardholder'], limit: 10 });
for (const transaction of page.items) {
  const { card, cardholder } = expanded(transaction); // undefined when not expanded or the resource is gone
  console.log(transaction.id, card?.last4digits, cardholder?.lastName, cardholder?.corporate?.legalEntity?.name);
}
```

## Pagination

Every list has the same page shape, whether the API pages it by cursor, by offset or (on the Banking API) by
`pagination.cursor`:

- `items`;
- `hasMore`;
- `nextCursor` (pass it back as `cursor`);
- `raw`, the answer as sent.

`listAll` takes the same parameters and yields every item, page after page; filters, the order and `expand` are
sent with every page. Breaking out of the loop stops fetching pages, and `maxItems` caps the total.

```ts
import { astrada } from './astrada.js';

const recent = [];
for await (const transaction of astrada.transactions.listAll(
  { subaccountId: '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b', limit: 100 },
  { maxItems: 500 },
)) {
  recent.push(transaction);
}
console.log(recent.length);

for await (const transaction of astrada.transactions.listAll()) {
  if (transaction.status === 'SETTLED') break; // stops fetching pages
}
```

## Errors

An answer outside 2xx throws an error with the API's error body already read:

- `status`, `title` and `detail`;
- `code`: a stable name on some refusals, such as `CARD_ENROLLMENT_OFF` (read from `code` or `errorCode`);
- `items`: the fields that failed validation;
- `raw`: the error body as sent.

The message reads like `409 Conflict (CARD_ENROLLMENT_OFF): ...`. Each status has its own class:

| Class | When |
|---|---|
| `BadRequestError` | 400: `items` names each invalid field |
| `UnauthorizedError` | 401 (an `AuthenticationError`, which a refused login also throws) |
| `ForbiddenError` | 403 (`ScopeRequiredError` names a missing scope) |
| `NotFoundError` | 404 |
| `ConflictError` | 409 |
| `UnprocessableEntityError` | 422 |
| `RateLimitError` | 429 (`retryAfterSeconds` when the API sent `Retry-After`) |
| `ServerError` | 500 and above |

All of them are `ResponseError`s. The other errors of a call:

| Class | When |
|---|---|
| `AstradaConnectionError` | no answer at all (DNS, TLS, connection reset) |
| `AstradaTimeoutError` | no answer came within the timeout. It is an `AstradaConnectionError`, so catch it first to handle it apart |
| `SandboxOnlyError` | a sandbox call outside the sandbox, before any request |
| `RequiredError` | a call without a parameter the API requires (a path parameter, a required query parameter, the body or a required body field), naming it, before anything is sent |

These are `AstradaError`s: every `ResponseError`, `AstradaConnectionError` and `AstradaTimeoutError`,
`RequiredError`, `SandboxOnlyError`, `ResponseValidationError` (`strict: true`), the webhook errors
(`WebhookVerificationError`, `WebhookEventTypeMismatchError`, `WebhookPayloadError`) and `UnexpectedScopesError`.

`instanceof` works even when your app loads the SDK both through `import` and through `require`.

These are not `AstradaError`s and reach you as they are:

- a `RangeError` for a wrong option or argument (no `environment`, an unknown parameter name, a negative
  `timeoutMs`, a currency that is not three letters), thrown before anything is sent;
- your own `signal` aborting the call: the call rejects with the signal's reason (an `AbortError` unless you
  gave another one), not a timeout error;
- whatever your own middleware or webhook handlers throw.

**Ids for support.** Every call sends an `x-correlation-id` header: a new UUID per call, the same on each retry
of that call, or your own with `{ correlationId }` in the per-call options. Every error of a request that was
sent, a connection error or timeout included, has:

- `correlationId`: that header's value;
- `requestId`: the API gateway's id for the request (the `x-amzn-requestid` response header; undefined when no
  answer came).

Its message ends with `Request id: <requestId> (correlation id <correlationId>)`, with `none` as the request id
when the answer had none or no answer came. An error raised before anything is sent (`RequiredError`,
`SandboxOnlyError`, a `RangeError` for a wrong option) has neither, since no request carried them.

```ts
import {
  AstradaConnectionError,
  BadRequestError,
  ConflictError,
  NotFoundError,
  ResponseError,
} from '@astrada.co/ts-astrada-sdk';
import { astrada } from './astrada.js';

try {
  await astrada.enrollmentLinks.create({ subaccountId: '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b', kind: 'team' });
} catch (error) {
  if (error instanceof ConflictError && error.code === 'CARD_ENROLLMENT_OFF') {
    console.log('Turn card enrollment on for this subaccount first');
  } else if (error instanceof NotFoundError) {
    console.log('No such subaccount:', error.detail);
  } else if (error instanceof BadRequestError) {
    for (const problem of error.items) console.log(problem.instance, problem.detail);
  } else if (error instanceof ResponseError) {
    console.log(error.status, error.code, error.detail);
  } else if (error instanceof AstradaConnectionError) {
    console.log('The API could not be reached:', error.message);
  } else {
    throw error;
  }
}
```

## Retries and timeouts

| Request | Retried? |
|---|---|
| `GET`, `HEAD`, `OPTIONS`, `PUT` or `DELETE` after a network error, a timeout, or a `408`, `429`, `500`, `502`, `503` or `504` answer | up to 2 times, with exponential backoff and jitter (from 0.5 seconds, at most 8) |
| the login, after the same failures | like other calls, then it throws the usual typed error |
| any request after a `401` | once, with a new token, in case the cached one was revoked |
| a login the API refuses (`400`, `401`, `403`, `404`) | no: it throws `AuthenticationError` |
| a `POST` or `PATCH` | no (apart from the resend after a `401`), because the first attempt may have taken effect, except the creates listed under [Idempotency keys](#idempotency-keys), which are retried like a `GET`, under the same key |
| the sandbox deletes | no (see [Clear test data in the sandbox](#clear-test-data-in-the-sandbox)) |

**Waits.** A `Retry-After` header sets the wait instead of the backoff: the SDK waits that long plus up to 25% at
random, so parallel calls spread out. A `Retry-After` over 60 seconds throws instead.

**Worst case.** A `Retry-After` of 60 seconds can wait up to 75 seconds. With the default 2 retries, a call can
spend up to 150 seconds waiting between attempts (up to 75 seconds times `maxRetries`), on top of up to 30 seconds
for each attempt; leave room for that in your own timeout budgets.

**Timeouts.** Each request waits up to 30 seconds for an answer, then throws `AstradaTimeoutError`. The timeout
covers reading the whole body, and so does your own `signal`: a timeout or a dropped connection while the body is
being read counts the same as one before the answer, since the SDK reads each body whole before returning.

Your `signal` covers the call, not the login it may wait for, which has its own timeout and retries.

**Redirects** are followed for API calls (fetch drops the `Authorization` header when one goes to another origin)
but never for the login, which would send the client secret.

**After a retried `DELETE`.** It can answer `404` when the first attempt worked but its answer was lost: treat
that `404` as done.

**Unreadable error bodies.** When an error answer arrives but its body cannot be read, the error keeps its status
(a `ConflictError` stays a `ConflictError`) and has no body.

Every request says `User-Agent: astrada-typescript/<version>`.

```ts
import { Astrada } from '@astrada.co/ts-astrada-sdk';

const astrada = new Astrada({
  environment: 'production',
  accountId: process.env.ASTRADA_ACCOUNT_ID!,
  clientId: process.env.ASTRADA_CLIENT_ID!,
  clientSecret: process.env.ASTRADA_CLIENT_SECRET!,
  timeoutMs: 10_000, // 0 turns the timeout off
  maxRetries: 4, // 0 turns retries off
  retryDelayMs: 250, // first backoff delay
});

// Per call: your own signal or timeout.
const page = await astrada.subaccounts.list({}, { signal: AbortSignal.timeout(2_000) });
console.log(page.items.length);
```

### Idempotency keys

These operations take the Idempotency-Key header:

- `astrada.enrollmentLinks.create`
- `astrada.networkBulkFeeds.create`
- `astrada.networkBulkEnrollments.create`
- `astrada.networkBulkEnrollments.createConfirmation`
- `astrada.enrollmentLinks.createTeamLink`
- `astrada.subaccounts.create`
- `astrada.webhooks.create`

The SDK sends a new random key on each call to one of them and the same key on every retry of that call; pass the
`idempotencyKey` option to send your own. For 24 hours, a request repeated with the same key gets the first
request's status and body, with the `Idempotent-Replayed: true` header.

A `409` with code `IDEMPOTENCY_KEY_IN_FLIGHT` (the first request is still running) is retried too, under the same
key. The same key with a different body throws `IdempotencyKeyReusedError`.
`responseOf(result)?.idempotentReplayed` says whether the answer was a replay.

Do not wrap these creates in a retry loop of your own that sends a new key on each attempt: the SDK already
retries them, and a new key makes the API run the create again. If you retry them yourself, pass the same
`idempotencyKey` on every attempt.

A `ConflictError` with code `IDEMPOTENCY_KEY_IN_FLIGHT` after the SDK's retries means the first attempt may still
be running: the API holds the key for up to 60 seconds. Try again later with the same `idempotencyKey`:

```ts
import {
  ConflictError, EventType, IDEMPOTENCY_KEY_IN_FLIGHT, newIdempotencyKey,
} from '@astrada.co/ts-astrada-sdk';
import { astrada } from './astrada.js';

const idempotencyKey = newIdempotencyKey(); // keep it with your own record for a later try
try {
  await astrada.webhooks.create({
    url: 'https://example.com/astrada/webhooks',
    eventTypes: [EventType.TRANSACTION_CREATED],
    subaccountId: '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b',
  }, { idempotencyKey });
} catch (error) {
  if (!(error instanceof ConflictError) || error.code !== IDEMPOTENCY_KEY_IN_FLIGHT) throw error;
  // Still running: call create again later with the same idempotencyKey.
}
```

## Banking API

The Banking API (bank links, bank accounts, bank subscriptions, bank transactions and their matches to card
transactions) is in the same client: `bankLinks`, `bankAccounts`, `bankSubscriptions`, `bankTransactions` and
`transactionMatches`, with the same login, errors and pages.

```ts
import { astrada } from './astrada.js';

for await (const link of astrada.bankLinks.listAll({ limit: 50 })) {
  console.log(link.id, link.state);
}
const subaccountId = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const posted = await astrada.bankTransactions.list(subaccountId, { startDate: '2026-11-01', endDate: '2026-11-30' });
console.log(posted.items.map((t) => `${t.date} ${t.amount}`));
```

## Operations that need banking:admin

Some Banking API operations need the `banking:admin` scope. They are in the SDK because the API definition has
them, and their reference pages start with "Needs banking:admin".

A `403` from one of them throws `ScopeRequiredError`, which names the scope. It is also a `ForbiddenError` and a
`ResponseError`. The likely cause is that your API client does not have the scope (ask Astrada to enable it if
you need one of these operations), but as with any `403` the resource may also not be your account's.

```ts
import { ScopeRequiredError } from '@astrada.co/ts-astrada-sdk';
import { astrada } from './astrada.js';

try {
  await astrada.bankLinks.sync('3f8c2a1e-7b4d-4e9a-9c6f-1d2e3f4a5b6c', {});
} catch (error) {
  if (error instanceof ScopeRequiredError) {
    console.log(error.requiredScope, error.message); // banking:admin, and how to get it enabled
  } else {
    throw error;
  }
}
```

## Middleware

`middleware` in the client's options runs your functions around each attempt, for logging or tracing. The SDK
reads each body whole before your post middleware runs, so the `response` it gets is complete, and a failure
while reading the body reaches your `onError`.

```ts
import { Astrada } from '@astrada.co/ts-astrada-sdk';

const astrada = new Astrada({
  environment: 'sandbox',
  accountId: process.env.ASTRADA_ACCOUNT_ID!,
  clientId: process.env.ASTRADA_CLIENT_ID!,
  clientSecret: process.env.ASTRADA_CLIENT_SECRET!,
  middleware: [{
    post: async ({ url, init, response }) => {
      console.log(init.method, url, response.status);
    },
  }],
});
console.log((await astrada.cards.list({ limit: 5 })).items.length);
```

## Calling an endpoint the SDK doesn't wrap

If the API has an endpoint this version of the SDK has no method for, call it with `RequestApi.send` and the
client's `configuration`. It returns the parsed JSON body; it reads JSON only.

- It logs in, picks the environment, applies the timeout and throws the same typed errors.
- It retries a GET, PUT or DELETE on the same rules as the rest of the SDK, and never sends a POST or PATCH twice
  (except once more after a `401`, with a new token, as every call does).
- Every sandbox-only operation (listed from the sandbox API definition when the SDK is built, such as `DELETE
  /subaccounts/{id}`) and any `/simulate` path get the same sandbox check as `astrada.sandbox`, and the
  sandbox-only deletes are never retried.
- The path is normalised once (`.` and `..` resolved, repeated slashes dropped; a raw `?`, `#`, `\`, space or
  control character, or an encoded `/`, `\`, `.`, `?`, `#` or control character, refused), and the checks run on
  the path that is sent.

```ts
import { RequestApi } from '@astrada.co/ts-astrada-sdk';
import { astrada } from './astrada.js';

const raw = new RequestApi(astrada.configuration);
const page = await raw.send<{ _embedded: { cards: unknown[] } }>('GET', '/cards', { query: { limit: 5 } });
console.log(page?._embedded.cards.length);
```

## Testing your integration

`@astrada.co/ts-astrada-sdk/testing` has a fake `fetch` that answers every operation (main, Banking and sandbox)
with the example from the API definition, and the login with a fake token. It is regenerated with the SDK, so it
follows the API. Give an operation your own answer by its name (the operation id with a lower-case first
letter); `calls` records every request.

```ts
import { Astrada, NotFoundError } from '@astrada.co/ts-astrada-sdk';
import { createMockFetch } from '@astrada.co/ts-astrada-sdk/testing';

const fetchApi = createMockFetch({
  overrides: {
    getSubaccount: ({ params }) => ({
      status: 404,
      body: { title: 'Not Found', detail: `No subaccount ${params.subaccountId}` },
    }),
  },
});
const astrada = new Astrada({
  environment: 'sandbox',
  accountId: 'test-account',
  clientId: 'test-client',
  clientSecret: 'test-secret',
  fetchApi,
});

const page = await astrada.subaccounts.list(); // the definition's example
console.log(page.items[0]?.name);

await astrada.subaccounts.get('81e7c267-0927-4234-a2bd-78cef799de54').catch((error) => {
  console.log(error instanceof NotFoundError, error.detail);
});
console.log(fetchApi.calls.map((call) => call.operationId)); // [ 'login', 'listSubaccounts', 'getSubaccount' ]
```

An answer without `status` gets the operation's own status (such as `201`). When your `basePath` has a path,
pass it too: `createMockFetch({ basePath })`. `signTestWebhook` is exported here too (see
[Test your webhook handler](#test-your-webhook-handler)).

To test against an HTTP server instead, run the published API definition under
[Prism](https://github.com/stoplightio/prism), an open-source mock server. It answers from the same examples
and checks your requests against the definition (a request it refuses throws `BadRequestError`). Prism does not
serve the login, so give the client a token of your own:

```bash
npx @stoplight/prism-cli mock https://docs.astrada.co/openapi/astrada-api.json
```

```ts
import { Astrada } from '@astrada.co/ts-astrada-sdk';

const astrada = new Astrada({
  basePath: 'http://127.0.0.1:4010', // Prism's default address
  accessToken: 'any-token', // no login against the mock
});
console.log((await astrada.subaccounts.list({ limit: 5 })).items.length);
```

The Banking API definition is at `https://docs.astrada.co/openapi/astrada-banking.json`.

## Upgrading from 2.x

3.0 adds the `Astrada` client and fixes how data is read. Most 2.x code keeps compiling with deprecation
warnings; these changes need a look:

- **Start from the client.** `new Astrada({...})` takes the same options as a 2.x `Configuration`. Its methods
  take plain arguments (`astrada.subaccounts.get(id)` for
  `new SubaccountsApi(config).getSubaccount({ subaccountId: id })`, `astrada.webhooks.create(body)` for
  `createWebhook({ webhookCreateParams: body })`) and return lists as pages (`page.items`, `hasMore`,
  `nextCursor`) instead of `_embedded.<name>`. `listAll` replaces `paginate`.
- **null stays null.** A nullable field the API sends as `null` is `null`, in the client and in the 2.x API
  classes alike (2.x turned it into `undefined`). Code that tests `=== undefined` on such a field should test
  `== null`.
- **The types say a field can be null.** Nullable fields are typed `| null` in the 2.x model types too
  (`TransactionMessage.cardType` is `string | null`), so strict code that assigns one to a plain `string` stops
  compiling until it handles `null`.
- **Date-only fields are strings.** `transactionOccurrenceDate` and the other dates without a time are
  `'YYYY-MM-DD'` strings everywhere (2.x made them a `Date` at midnight UTC).
  - This covers what you send as well as what you read: `transactionStartDate` on a network bulk feed and the
    Banking backfill `startDate` and `endDate` now take a string.
  - Timestamps stay `Date` in the 2.x API classes and are ISO strings in the client.
- **Enums are open.** Every enum type, in the 2.x model types as in the client, also accepts any other string
  (`TransactionMessageMessageTypeEnum` is the known values `| (string & {})`), so a value the API adds later
  reaches your code as sent.
  - A `switch` that ends in a `never` check for exhaustiveness stops compiling: add a `default` branch for values
    newer than the SDK.
- **Other changed types.** `TransactionMatchReason.cardValue` and `bankValue` (Banking API) are `number | string`
  (2.x: `string | null`). `CardSubscriptionUpdateParams.state` is required, as in the API definition.
- **Error names follow the naming table the three Astrada SDKs share.** The old names still work, as the same
  classes, so `instanceof` checks keep working.
  - `ValidationError` is the parent of `BadRequestError` (400) and `UnprocessableEntityError` (422).
  - `PermissionDeniedError` is `ForbiddenError`, `InternalServerError` is `ServerError`, `FetchError` is
    `AstradaConnectionError` and `TimeoutError` is `AstradaTimeoutError`.
  - A `401` is now an `UnauthorizedError` (still an `AuthenticationError`).
  - `error.items` and `error.raw` are the 2.x `errors` and `body`; `retryAfterSeconds` replaces `retryAfterMs`.
  - An error's `name` is its new class name.
- **Error messages end with the request's ids.** The message of every error of a request that was sent now ends
  with `Request id: <requestId> (correlation id <correlationId>)` (see [Errors](#errors)). Code that compares
  `error.message` with a fixed string should read `status`, `code` or `detail` instead.
- **Webhooks.** `astrada.webhooks.on` and `handle` replace a `switch` over `constructWebhookEvent`, and their
  `data` is the body as sent (a transaction message's `dateTime` is a string; read it with
  `TransactionDateTime.parse`). `WebhookPayloadError` from `constructWebhookEvent` now names the missing fields.
- **`constructWebhookEvent` refuses a body that does not fit its type header.** A body that does not fit the
  known type the header names (or a body whose `eventType` differs from the header) now throws
  `WebhookEventTypeMismatchError`, as in `webhooks.verify`; 2.x accepted any `webhook-event-type`. Types newer
  than the SDK still pass.
  - It is a `WebhookVerificationError`, so a 2.x endpoint that answers `400` to those would refuse a delivery
    that 2.x passed on.
  - Catch `WebhookEventTypeMismatchError` first, log it and answer `2xx` (a retry would send the same delivery);
    keep `400` for the other verification errors.
- **Hyphenated keys.** The 2.x model classes still rename a hyphenated key to snake case
  (`single-enrollment` is `single_enrollment` on `SubaccountConfigurationVISA`), and write it back hyphenated;
  this stays as it was and is deprecated with those classes. The client keeps every key as the API sends it.
- **Required parameters are checked before sending.** A call without a path parameter, a required query
  parameter, a required body or a required body field throws `RequiredError` naming it, with no request sent,
  and the types say what is required.
- **Requests say who sent them**: `User-Agent: astrada-typescript/<version>`.

The 2.x surface is still in the package and marked deprecated, to be removed in a later major version:

- a `Configuration` and one class per resource (`SubaccountsApi`, `CardApi`, `banking.BankLinksApi`,
  `sandbox.SandboxApi` and the rest), and `withMiddleware` on each class;
- the model types and their converters;
- `paginate` and `listAll` (which also take a client list method: `paginate(astrada.subaccounts.list)`);
- `constructWebhookEvent`, `parseStoredWebhookEvent` and `verifyWebhook`.

A 2.x call, for reference:

```ts
import { Configuration, SubaccountsApi, paginate } from '@astrada.co/ts-astrada-sdk';

const config = new Configuration({ environment: 'sandbox', accountId: process.env.ASTRADA_ACCOUNT_ID!,
  clientId: process.env.ASTRADA_CLIENT_ID!, clientSecret: process.env.ASTRADA_CLIENT_SECRET! });
const subaccounts = new SubaccountsApi(config);
const page = await subaccounts.listSubaccounts({ limit: 5 });
console.log(page._embedded.subaccounts.map((s) => s.name));
for await (const subaccount of paginate(subaccounts.listSubaccounts, { limit: 100 })) {
  console.log(subaccount.id);
}
```

A 2.x webhook endpoint reads a delivery with `constructWebhookEvent(body, headers, secret)` and switches on
`event.type`; `parseStoredWebhookEvent({ body, type, id, timestamp })` reads a delivery you stored after its check
passed, for replaying one the SDK could not read when it arrived.

The 2.x API classes, with a page each in [docs/](docs):

| Class | Method | HTTP request | Description |
|---|---|---|---|
| BinLookupApi | [lookupBin](docs/BinLookupApi.md#lookupbin) | `GET /bin-lookup` | Lookup card information by BIN |
| CardApi | [getCard](docs/CardApi.md#getcard) | `GET /cards/{cardId}` | Retrieve card |
| CardApi | [getCardholder](docs/CardApi.md#getcardholder) | `GET /cards/{cardId}/cardholder` | Retrieve cardholder information |
| CardApi | [listCards](docs/CardApi.md#listcards) | `GET /cards` | List cards |
| CardApi | [updateCardholder](docs/CardApi.md#updatecardholder) | `PATCH /cards/{cardId}/cardholder` | Update cardholder information |
| CardSubscriptionApi | [getCardSubscription](docs/CardSubscriptionApi.md#getcardsubscription) | `GET /card-subscriptions/{subscriptionId}` | Retrieve card subscription |
| CardSubscriptionApi | [listCardSubscriptions](docs/CardSubscriptionApi.md#listcardsubscriptions) | `GET /card-subscriptions` | List card subscriptions |
| CardSubscriptionApi | [updateCardSubscription](docs/CardSubscriptionApi.md#updatecardsubscription) | `PATCH /card-subscriptions/{subscriptionId}` | Update card subscription |
| CardVerificationApi | [getCardVerification](docs/CardVerificationApi.md#getcardverification) | `GET /card-verifications/3ds/{verificationId}` | Retrieve 3DS verification |
| CardVerificationApi | [listCardVerifications](docs/CardVerificationApi.md#listcardverifications) | `GET /card-verifications/3ds` | List a card\'s 3DS verifications |
| CardVerificationApi | [unlockCardVerificationAttempts](docs/CardVerificationApi.md#unlockcardverificationattempts) | `POST /card-verifications/unlock` | Unlock a card\'s verification attempt lockout |
| EnrollmentLinksApi | [createEnrollmentLink](docs/EnrollmentLinksApi.md#createenrollmentlink) | `POST /enrollment-links` | Create enrollment link |
| EnrollmentLinksApi | [createTeamLink](docs/EnrollmentLinksApi.md#createteamlink) | `POST /subaccounts/{subaccountId}/team-link` | Create team link |
| EnrollmentLinksApi | [getEnrollmentLink](docs/EnrollmentLinksApi.md#getenrollmentlink) | `GET /enrollment-links/{linkId}` | Retrieve enrollment link |
| EnrollmentLinksApi | [listEnrollmentLinks](docs/EnrollmentLinksApi.md#listenrollmentlinks) | `GET /enrollment-links` | List enrollment links |
| EnrollmentLinksApi | [revokeEnrollmentLink](docs/EnrollmentLinksApi.md#revokeenrollmentlink) | `POST /enrollment-links/{linkId}/revoke` | Revoke enrollment link |
| EnrollmentMethodsApi | [getEnrollmentMethods](docs/EnrollmentMethodsApi.md#getenrollmentmethods) | `POST /enrollment-methods` | List the available enrollment methods given a card BIN |
| NetworkBulkEnrollmentsApi | [createNetworkBulkConfirmation](docs/NetworkBulkEnrollmentsApi.md#createnetworkbulkconfirmation) | `POST /network-bulk-confirmations` | Create network bulk confirmation |
| NetworkBulkEnrollmentsApi | [createNetworkBulkEnrollment](docs/NetworkBulkEnrollmentsApi.md#createnetworkbulkenrollment) | `POST /network-bulk-enrollments` | Create network bulk enrollment |
| NetworkBulkEnrollmentsApi | [getNetworkBulkEnrollment](docs/NetworkBulkEnrollmentsApi.md#getnetworkbulkenrollment) | `GET /network-bulk-enrollments/{networkBulkEnrollmentId}` | Retrieve a network bulk enrollment |
| NetworkBulkEnrollmentsApi | [getOpenNetworkBulkEnrollment](docs/NetworkBulkEnrollmentsApi.md#getopennetworkbulkenrollment) | `GET /network-bulk-enrollments/open` | Check for an open network bulk enrollment |
| NetworkBulkFeedsApi | [createNetworkBulkFeed](docs/NetworkBulkFeedsApi.md#createnetworkbulkfeed) | `POST /network-bulk-feeds` | Create network bulk feed |
| NetworkBulkFeedsApi | [getNetworkBulkFeed](docs/NetworkBulkFeedsApi.md#getnetworkbulkfeed) | `GET /network-bulk-feeds/{networkBulkFeedId}` | Retrieve a network bulk feed |
| NetworkBulkFeedsApi | [listNetworkBulkFeeds](docs/NetworkBulkFeedsApi.md#listnetworkbulkfeeds) | `GET /network-bulk-feeds` | List network bulk feed |
| NetworkBulkFeedsApi | [updateNetworkBulkFeed](docs/NetworkBulkFeedsApi.md#updatenetworkbulkfeed) | `PATCH /network-bulk-feeds/{networkBulkFeedId}` | Update a network bulk feed |
| SubaccountsApi | [createSubaccount](docs/SubaccountsApi.md#createsubaccount) | `POST /subaccounts` | Create subaccount |
| SubaccountsApi | [getSubaccount](docs/SubaccountsApi.md#getsubaccount) | `GET /subaccounts/{subaccountId}` | Retrieve subaccount |
| SubaccountsApi | [listSubaccounts](docs/SubaccountsApi.md#listsubaccounts) | `GET /subaccounts` | List subaccounts |
| SubaccountsApi | [updateSubaccount](docs/SubaccountsApi.md#updatesubaccount) | `PATCH /subaccounts/{subaccountId}` | Update subaccount configurations |
| TransactionMessagesApi | [getRawTransactionMessage](docs/TransactionMessagesApi.md#getrawtransactionmessage) | `GET /transaction-messages/{transactionMessageId}/raw` | Retrieve the raw transaction message |
| TransactionMessagesApi | [getTransactionMessage](docs/TransactionMessagesApi.md#gettransactionmessage) | `GET /transaction-messages/{transactionMessageId}` | Retrieve transaction message |
| TransactionsApi | [getTransaction](docs/TransactionsApi.md#gettransaction) | `GET /transactions/{transactionId}` | Retrieve transaction |
| TransactionsApi | [listTransactions](docs/TransactionsApi.md#listtransactions) | `GET /transactions` | List transactions |
| WebhooksApi | [createWebhook](docs/WebhooksApi.md#createwebhook) | `POST /webhooks` | Create webhook |
| WebhooksApi | [deleteWebhook](docs/WebhooksApi.md#deletewebhook) | `DELETE /webhooks/{webhookId}` | Delete webhook |
| WebhooksApi | [getWebhook](docs/WebhooksApi.md#getwebhook) | `GET /webhooks/{webhookId}` | Retrieve webhook |
| WebhooksApi | [listWebhooks](docs/WebhooksApi.md#listwebhooks) | `GET /webhooks` | List webhooks |
| WebhooksApi | [updateWebhook](docs/WebhooksApi.md#updatewebhook) | `PATCH /webhooks/{webhookId}` | Update webhook |


Banking API pages are in [docs/banking](docs/banking). The sandbox simulations are in
[docs/sandbox/SandboxSimulationApi.md](docs/sandbox/SandboxSimulationApi.md) and the sandbox deletes in
[SubaccountsApi](docs/sandbox/SubaccountsApi.md), [CardSubscriptionApi](docs/sandbox/CardSubscriptionApi.md) and
[NetworkBulkFeedsApi](docs/sandbox/NetworkBulkFeedsApi.md) under docs/sandbox.

Models:

- [AmexCountriesOrWildcard](docs/AmexCountriesOrWildcard.md)
- [BankAccountStateChangedWebhookPayload](docs/BankAccountStateChangedWebhookPayload.md)
- [BankLinkCompletedWebhookPayload](docs/BankLinkCompletedWebhookPayload.md)
- [BankLinkCompletedWebhookPayloadBankAccount](docs/BankLinkCompletedWebhookPayloadBankAccount.md)
- [BankLinkCompletedWebhookPayloadBankAccountCard](docs/BankLinkCompletedWebhookPayloadBankAccountCard.md)
- [BankLinkingPolicy](docs/BankLinkingPolicy.md)
- [BankTransactionCreatedWebhookPayload](docs/BankTransactionCreatedWebhookPayload.md)
- [BankTransactionDeletedWebhookPayload](docs/BankTransactionDeletedWebhookPayload.md)
- [BinLookup](docs/BinLookup.md)
- [BinLookupValidationProblem](docs/BinLookupValidationProblem.md)
- [BinLookupValidationProblemItem](docs/BinLookupValidationProblemItem.md)
- [BinLookupWarning](docs/BinLookupWarning.md)
- [Card](docs/Card.md)
- [CardEmbedded](docs/CardEmbedded.md)
- [CardLinks](docs/CardLinks.md)
- [CardList](docs/CardList.md)
- [CardSubscription](docs/CardSubscription.md)
- [CardSubscriptionDeactivationReason](docs/CardSubscriptionDeactivationReason.md)
- [CardSubscriptionEmbedded](docs/CardSubscriptionEmbedded.md)
- [CardSubscriptionLinks](docs/CardSubscriptionLinks.md)
- [CardSubscriptionList](docs/CardSubscriptionList.md)
- [CardSubscriptionUpdateParams](docs/CardSubscriptionUpdateParams.md)
- [CardSubscriptionWebhookPayload](docs/CardSubscriptionWebhookPayload.md)
- [CardSubscriptionWebhookPayloadLinks](docs/CardSubscriptionWebhookPayloadLinks.md)
- [CardVerification](docs/CardVerification.md)
- [CardVerificationLinks](docs/CardVerificationLinks.md)
- [CardVerificationList](docs/CardVerificationList.md)
- [CardVerificationUnlockParams](docs/CardVerificationUnlockParams.md)
- [CardVerificationUnlockResult](docs/CardVerificationUnlockResult.md)
- [Cardholder](docs/Cardholder.md)
- [CardholderCorporate](docs/CardholderCorporate.md)
- [CardholderCorporateLegalEntity](docs/CardholderCorporateLegalEntity.md)
- [CardholderUpdateParams](docs/CardholderUpdateParams.md)
- [CardholderUpdateParamsCorporate](docs/CardholderUpdateParamsCorporate.md)
- [CardholderWebhookPayload](docs/CardholderWebhookPayload.md)
- [CardholderWebhookPayloadCorporate](docs/CardholderWebhookPayloadCorporate.md)
- [CardholderWebhookPayloadLinks](docs/CardholderWebhookPayloadLinks.md)
- [Conflict](docs/Conflict.md)
- [ConsentPolicy](docs/ConsentPolicy.md)
- [CreateConflictProblem](docs/CreateConflictProblem.md)
- [CreateSubaccountConfigurations](docs/CreateSubaccountConfigurations.md)
- [CreateSubaccountConfigurationsAMEX](docs/CreateSubaccountConfigurationsAMEX.md)
- [CreateSubaccountConfigurationsAMEXBulkEnrollment](docs/CreateSubaccountConfigurationsAMEXBulkEnrollment.md)
- [CreateSubaccountConfigurationsAMEXSingleEnrollment](docs/CreateSubaccountConfigurationsAMEXSingleEnrollment.md)
- [CreateSubaccountConfigurationsMASTERCARD](docs/CreateSubaccountConfigurationsMASTERCARD.md)
- [CreateSubaccountConfigurationsMASTERCARDBulkEnrollment](docs/CreateSubaccountConfigurationsMASTERCARDBulkEnrollment.md)
- [CreateSubaccountConfigurationsMASTERCARDSingleEnrollment](docs/CreateSubaccountConfigurationsMASTERCARDSingleEnrollment.md)
- [CreateSubaccountConfigurationsVISA](docs/CreateSubaccountConfigurationsVISA.md)
- [CreateSubaccountConfigurationsVISABulkEnrollment](docs/CreateSubaccountConfigurationsVISABulkEnrollment.md)
- [CreateSubaccountConfigurationsVISASingleEnrollment](docs/CreateSubaccountConfigurationsVISASingleEnrollment.md)
- [CustomerEnrollmentPolicy](docs/CustomerEnrollmentPolicy.md)
- [EnrollmentLink](docs/EnrollmentLink.md)
- [EnrollmentLinkConflictProblem](docs/EnrollmentLinkConflictProblem.md)
- [EnrollmentLinkCreateParams](docs/EnrollmentLinkCreateParams.md)
- [EnrollmentLinkCreateResult](docs/EnrollmentLinkCreateResult.md)
- [EnrollmentLinkCreateValidationProblem](docs/EnrollmentLinkCreateValidationProblem.md)
- [EnrollmentLinkCreatedBy](docs/EnrollmentLinkCreatedBy.md)
- [EnrollmentLinkDetail](docs/EnrollmentLinkDetail.md)
- [EnrollmentLinkForbiddenProblem](docs/EnrollmentLinkForbiddenProblem.md)
- [EnrollmentLinkList](docs/EnrollmentLinkList.md)
- [EnrollmentLinkListValidationProblem](docs/EnrollmentLinkListValidationProblem.md)
- [EnrollmentLinkNotFoundProblem](docs/EnrollmentLinkNotFoundProblem.md)
- [EnrollmentLinkRateLimitedProblem](docs/EnrollmentLinkRateLimitedProblem.md)
- [EnrollmentLinkSession](docs/EnrollmentLinkSession.md)
- [EnrollmentLinkSessionOutcome](docs/EnrollmentLinkSessionOutcome.md)
- [EnrollmentLinkSubaccountNotFoundProblem](docs/EnrollmentLinkSubaccountNotFoundProblem.md)
- [EnrollmentMethodsParams](docs/EnrollmentMethodsParams.md)
- [EnrollmentMethodsProblem](docs/EnrollmentMethodsProblem.md)
- [EnrollmentMethodsResult](docs/EnrollmentMethodsResult.md)
- [EnrollmentMethodsResultBinInfo](docs/EnrollmentMethodsResultBinInfo.md)
- [EnrollmentMethodsResultSingleDecision](docs/EnrollmentMethodsResultSingleDecision.md)
- [EnrollmentPolicy](docs/EnrollmentPolicy.md)
- [FailureReason](docs/FailureReason.md)
- [FailureReasonAcsReferences](docs/FailureReasonAcsReferences.md)
- [FineGrainedError](docs/FineGrainedError.md)
- [IdempotencyProblem](docs/IdempotencyProblem.md)
- [IdempotentCreateValidationProblem](docs/IdempotentCreateValidationProblem.md)
- [Link](docs/Link.md)
- [MastercardCountriesOrWildcard](docs/MastercardCountriesOrWildcard.md)
- [MerchantEnrichmentWebhookPayload](docs/MerchantEnrichmentWebhookPayload.md)
- [MerchantEnrichmentWebhookPayloadLinks](docs/MerchantEnrichmentWebhookPayloadLinks.md)
- [MerchantEnrichmentWebhookPayloadLinksMerchant](docs/MerchantEnrichmentWebhookPayloadLinksMerchant.md)
- [MerchantEnrichmentWebhookPayloadLinksMerchantLogo](docs/MerchantEnrichmentWebhookPayloadLinksMerchantLogo.md)
- [MerchantEnrichmentWebhookPayloadLocation](docs/MerchantEnrichmentWebhookPayloadLocation.md)
- [MerchantEnrichmentWebhookPayloadMerchant](docs/MerchantEnrichmentWebhookPayloadMerchant.md)
- [NetworkBlockedCardRule](docs/NetworkBlockedCardRule.md)
- [NetworkBulkBankContact](docs/NetworkBulkBankContact.md)
- [NetworkBulkBankContactParams](docs/NetworkBulkBankContactParams.md)
- [NetworkBulkCompanyParams](docs/NetworkBulkCompanyParams.md)
- [NetworkBulkConfirmation](docs/NetworkBulkConfirmation.md)
- [NetworkBulkConfirmationBinInfo](docs/NetworkBulkConfirmationBinInfo.md)
- [NetworkBulkConfirmationCardAdmin](docs/NetworkBulkConfirmationCardAdmin.md)
- [NetworkBulkConfirmationCompany](docs/NetworkBulkConfirmationCompany.md)
- [NetworkBulkConfirmationCreateParams](docs/NetworkBulkConfirmationCreateParams.md)
- [NetworkBulkConfirmationCreateParamsBinInfo](docs/NetworkBulkConfirmationCreateParamsBinInfo.md)
- [NetworkBulkConfirmationCreateParamsCardAdmin](docs/NetworkBulkConfirmationCreateParamsCardAdmin.md)
- [NetworkBulkConfirmationCreateResult](docs/NetworkBulkConfirmationCreateResult.md)
- [NetworkBulkConfirmationSummary](docs/NetworkBulkConfirmationSummary.md)
- [NetworkBulkEnrollment](docs/NetworkBulkEnrollment.md)
- [NetworkBulkEnrollmentBinInfo](docs/NetworkBulkEnrollmentBinInfo.md)
- [NetworkBulkEnrollmentCardAdmin](docs/NetworkBulkEnrollmentCardAdmin.md)
- [NetworkBulkEnrollmentCompany](docs/NetworkBulkEnrollmentCompany.md)
- [NetworkBulkEnrollmentConsent](docs/NetworkBulkEnrollmentConsent.md)
- [NetworkBulkEnrollmentCreateParams](docs/NetworkBulkEnrollmentCreateParams.md)
- [NetworkBulkEnrollmentCreateParamsBinInfo](docs/NetworkBulkEnrollmentCreateParamsBinInfo.md)
- [NetworkBulkEnrollmentCreateParamsCardAdmin](docs/NetworkBulkEnrollmentCreateParamsCardAdmin.md)
- [NetworkBulkEnrollmentCreateParamsConsent](docs/NetworkBulkEnrollmentCreateParamsConsent.md)
- [NetworkBulkEnrollmentCreateResult](docs/NetworkBulkEnrollmentCreateResult.md)
- [NetworkBulkEnrollmentLinks](docs/NetworkBulkEnrollmentLinks.md)
- [NetworkBulkEnrollmentOpen](docs/NetworkBulkEnrollmentOpen.md)
- [NetworkBulkEnrollmentSummary](docs/NetworkBulkEnrollmentSummary.md)
- [NetworkBulkEnrollmentSummaryLinks](docs/NetworkBulkEnrollmentSummaryLinks.md)
- [NetworkBulkFeedCreateAmex](docs/NetworkBulkFeedCreateAmex.md)
- [NetworkBulkFeedCreateCommon](docs/NetworkBulkFeedCreateCommon.md)
- [NetworkBulkFeedCreateMastercard](docs/NetworkBulkFeedCreateMastercard.md)
- [NetworkBulkFeedCreateParams](docs/NetworkBulkFeedCreateParams.md)
- [NetworkBulkFeedCreateVisa](docs/NetworkBulkFeedCreateVisa.md)
- [NetworkBulkFeedList](docs/NetworkBulkFeedList.md)
- [NetworkBulkFeedUpdateParams](docs/NetworkBulkFeedUpdateParams.md)
- [NetworkBulkFeedWebhookPayload](docs/NetworkBulkFeedWebhookPayload.md)
- [NetworkBulkFeeds](docs/NetworkBulkFeeds.md)
- [OffsetPageLinks](docs/OffsetPageLinks.md)
- [PageLinks](docs/PageLinks.md)
- [PlaidEndCustomer](docs/PlaidEndCustomer.md)
- [Problem](docs/Problem.md)
- [RawTransactionMessage](docs/RawTransactionMessage.md)
- [RawTransactionMessageLinks](docs/RawTransactionMessageLinks.md)
- [SelfLinks](docs/SelfLinks.md)
- [Subaccount](docs/Subaccount.md)
- [SubaccountAmexProduct](docs/SubaccountAmexProduct.md)
- [SubaccountAmexProductClearing](docs/SubaccountAmexProductClearing.md)
- [SubaccountAmexProductRealTimeAuth](docs/SubaccountAmexProductRealTimeAuth.md)
- [SubaccountConfiguration](docs/SubaccountConfiguration.md)
- [SubaccountConfigurationAMEX](docs/SubaccountConfigurationAMEX.md)
- [SubaccountConfigurationAMEXBulkEnrollment](docs/SubaccountConfigurationAMEXBulkEnrollment.md)
- [SubaccountConfigurationAMEXSingleEnrollment](docs/SubaccountConfigurationAMEXSingleEnrollment.md)
- [SubaccountConfigurationMASTERCARD](docs/SubaccountConfigurationMASTERCARD.md)
- [SubaccountConfigurationMASTERCARDBulkEnrollment](docs/SubaccountConfigurationMASTERCARDBulkEnrollment.md)
- [SubaccountConfigurationMASTERCARDSingleEnrollment](docs/SubaccountConfigurationMASTERCARDSingleEnrollment.md)
- [SubaccountConfigurationVISA](docs/SubaccountConfigurationVISA.md)
- [SubaccountConfigurationVISABulkEnrollment](docs/SubaccountConfigurationVISABulkEnrollment.md)
- [SubaccountConfigurationVISASingleEnrollment](docs/SubaccountConfigurationVISASingleEnrollment.md)
- [SubaccountCreateParams](docs/SubaccountCreateParams.md)
- [SubaccountEnrollmentPolicy](docs/SubaccountEnrollmentPolicy.md)
- [SubaccountLinks](docs/SubaccountLinks.md)
- [SubaccountList](docs/SubaccountList.md)
- [SubaccountNetworkBlockedCardsValue](docs/SubaccountNetworkBlockedCardsValue.md)
- [SubaccountUpdateParams](docs/SubaccountUpdateParams.md)
- [SubaccountUpdateResult](docs/SubaccountUpdateResult.md)
- [TeamLink](docs/TeamLink.md)
- [Transaction](docs/Transaction.md)
- [TransactionAcceptor](docs/TransactionAcceptor.md)
- [TransactionEmbedded](docs/TransactionEmbedded.md)
- [TransactionLinks](docs/TransactionLinks.md)
- [TransactionList](docs/TransactionList.md)
- [TransactionMatchCreatedWebhookPayload](docs/TransactionMatchCreatedWebhookPayload.md)
- [TransactionMatchCreatedWebhookPayloadCardTransaction](docs/TransactionMatchCreatedWebhookPayloadCardTransaction.md)
- [TransactionMatchCreatedWebhookPayloadMatch](docs/TransactionMatchCreatedWebhookPayloadMatch.md)
- [TransactionMatchDeletedWebhookPayload](docs/TransactionMatchDeletedWebhookPayload.md)
- [TransactionMatchReason](docs/TransactionMatchReason.md)
- [TransactionMatchReasonValue](docs/TransactionMatchReasonValue.md)
- [TransactionMessage](docs/TransactionMessage.md)
- [TransactionMessageAcceptor](docs/TransactionMessageAcceptor.md)
- [TransactionMessageBankData](docs/TransactionMessageBankData.md)
- [TransactionMessageBankDataPersonalFinanceCategory](docs/TransactionMessageBankDataPersonalFinanceCategory.md)
- [TransactionMessageLinks](docs/TransactionMessageLinks.md)
- [TransactionMessageWebhookPayload](docs/TransactionMessageWebhookPayload.md)
- [TransactionWebhookPayload](docs/TransactionWebhookPayload.md)
- [TransactionWebhookPayloadEmbedded](docs/TransactionWebhookPayloadEmbedded.md)
- [TransactionWebhookPayloadMessage](docs/TransactionWebhookPayloadMessage.md)
- [TransactionWebhookPayloadMessageEmbedded](docs/TransactionWebhookPayloadMessageEmbedded.md)
- [UnprocessableEntity](docs/UnprocessableEntity.md)
- [ValidationProblem](docs/ValidationProblem.md)
- [ValidationProblemItem](docs/ValidationProblemItem.md)
- [VerificationPolicy](docs/VerificationPolicy.md)
- [VisaCountriesOrWildcard](docs/VisaCountriesOrWildcard.md)
- [Webhook](docs/Webhook.md)
- [WebhookCreateParams](docs/WebhookCreateParams.md)
- [WebhookCreateResult](docs/WebhookCreateResult.md)
- [WebhookList](docs/WebhookList.md)
- [WebhookListLinks](docs/WebhookListLinks.md)
- [WebhookUpdateParams](docs/WebhookUpdateParams.md)

## Reference

[docs/client.md](docs/client.md) lists every method of the client, and the TypeDoc reference is at
[fidellimited.github.io/astrada-typescript](https://fidellimited.github.io/astrada-typescript/). The API's types
are exported as `types` (`types.Subaccount`) and from `@astrada.co/ts-astrada-sdk/types`. The SDK is generated
from the Astrada API definition and follows its releases; new endpoints and fields arrive in minor versions.

[examples/reference/](examples/reference/) has one short program per API operation: the TypeScript samples on
the API reference pages. They use top-level `await`, so they need ES modules: run them with `tsx`, or set
`"module": "nodenext"` (or `es2022`) in tsconfig.json.

For AI agents and other tools, the same site serves
[llms.txt](https://fidellimited.github.io/astrada-typescript/llms.txt) (an index of markdown copies of this
README's sections and of the reference, in the llmstxt.org format) and
[llms-full.txt](https://fidellimited.github.io/astrada-typescript/llms-full.txt) (an index of the full text,
split into parts by area, each under 100 KB), built with the HTML from the same sources.

## Support

Questions and problems: [support@astrada.co](mailto:support@astrada.co), or open an issue on
[GitHub](https://github.com/FidelLimited/astrada-typescript/issues).

Contacting support about a failed call: quote the error's request id (`error.requestId`, also at the end of its
message), and its correlation id, so Astrada can find the call in its logs.

## License

MIT, see [LICENSE](LICENSE).

/* Hand-written (not generated), internal: which event types a signed webhook body can be.
 *
 * The signature covers the delivery id, timestamp and body, not the `webhook-event-type` header.
 * So the event type a delivery is dispatched on must agree with the body: someone who captured a
 * real delivery could otherwise send it again, within the timestamp tolerance, with another type
 * and reach another handler. Astrada's body is the resource itself and carries no event type, so the
 * body is checked against the type the header names: by its `_links.self` (the resource path) or,
 * for the bank, match and enrichment events, which carry no link, by the fields only that event
 * has. A transaction message is sent without `_links` (every real transactionmessage.created seen in
 * the sandbox on 2026-12-01), so it is recognised by its own fields when it has no self link
 * (LINKLESS_FIELDS). Limit: the created and updated events of one resource have the same body, so the header
 * still picks between those two.
 */
import { matchPathTemplate } from './path-template.js';

/**
 * Event types whose bodies have a `_links.self`, by the resource path template the link's path must
 * be, compared segment by segment (src/path-template.ts).
 */
const BY_SELF_LINK: ReadonlyArray<[string, readonly string[]]> = [
    ['/transactions/{transactionId}', ['transaction.created', 'transaction.updated']],
    ['/transaction-messages/{transactionMessageId}', ['transactionmessage.created']],
    ['/card-subscriptions/{subscriptionId}', ['cardsubscription.created', 'cardsubscription.updated']],
    ['/cards/{cardId}/cardholder', ['cardholder.updated']],
    ['/network-bulk-feeds/{networkBulkFeedId}', ['networkbulkfeed.statechanged']],
];

/** The BY_SELF_LINK entry whose template the self link's path fits. */
function bySelfLink(path: string): [string, readonly string[]] | undefined {
    return BY_SELF_LINK.find(([template]) => matchPathTemplate(template, path) !== undefined);
}

/**
 * Event types whose bodies usually have a `_links.self` but can come without one, by the fields that
 * body must have when it has none. A body whose `_links.self` points elsewhere is still refused.
 * transactionmessage.created: `id` and `messageType` with a value, and a `cardId` key (null for a
 * bank-only movement on an account with no card). No other event's body has a top-level
 * `messageType`; a transaction carries its messages under `_embedded.messages`.
 */
const LINKLESS_FIELDS: { readonly [type: string]: (body: Record<string, unknown>) => boolean } = {
    'transactionmessage.created': (b) => b.id !== undefined && b.id !== null && b.messageType !== undefined
        && b.messageType !== null && 'cardId' in b,
};

/**
 * Event types whose bodies have no link, by the keys the producer always sets on that event, cited
 * below (service-banking 59feb80, apps/banking-api/src/common/services/webhook.service.ts;
 * service-enrichments 428a3e3). A key counts when it is there, whatever its value: a null value is
 * present, as in the Python and Java SDKs. The exceptions are the created/deleted guards: bank
 * transactions read `deletedAt` by value in both directions, and transaction.match.created reads the
 * top-level `reason` by value (transaction.match.deleted needs the key, as the Java SDK does).
 * A key the producer can leave out is never required (banktransaction.created and .deleted drop
 * `bankAccountId` when neither source has one, webhook.service.ts:191-192 and :280-281).
 * The same rules, key for key, as the Python and Java SDKs.
 *
 * A field the API adds later must not make a body fail the type it is, so absent keys are tested
 * only to tell a created event from its deleted sibling: a banktransaction.created body with a
 * non-null `deletedAt`, or a transaction.match.created body with a non-null top-level `reason` (a
 * created match has `reasons`), is the deleted event's. A null `reason` counts as absent, as a null
 * `deletedAt` does: the producer never puts a `reason` key on a created match and always gives a
 * deleted one a value (service-banking 9246d134, webhook.service.ts:331 and :351, the callers at
 * ingestion.service.ts:1897 and transaction-matching.service.ts:641), so only a value tells the two
 * apart. The Event Types page's created samples carry neither value (test/webhook-samples.test.mjs
 * checks it). If the API ever adds `deletedAt` or a top-level `reason` with a value to a created
 * body, these two rules must change with it, or every such delivery is refused.
 */
const hasKeys = (b: Record<string, unknown>, ...names: string[]) => names.every((n) => n in b);
/** The few rules that read a value, not a key: present and not null. */
const hasValue = (b: Record<string, unknown>, name: string) => b[name] !== undefined && b[name] !== null;
const BY_FIELDS: ReadonlyArray<[(body: Record<string, unknown>) => boolean, string]> = [
    // service-enrichments src/services/enrich-transaction-message-service.ts:262 (merchant: always an
    // object, never null), so it needs a value: a body with "merchant": null is not an enrichment.
    [(b) => hasValue(b, 'merchant'), 'enrichment.merchant.created'],
    // webhook.service.ts:528,532 (bankLinkId, bankAccounts).
    [(b) => hasKeys(b, 'bankLinkId', 'bankAccounts'), 'banklink.completed'],
    // webhook.service.ts:602-604 (bankAccountId, state, previousState).
    [(b) => hasKeys(b, 'bankAccountId', 'state', 'previousState'), 'bankaccount.state_changed'],
    // webhook.service.ts:279,282 (id, deletedAt; bankAccountId at :280-281 can be left out). deletedAt
    // needs a value here (the producer always sets one), mirroring the created rule, so the guard works
    // both ways: a created body with "deletedAt": null is refused under the deleted type.
    [(b) => hasKeys(b, 'id') && hasValue(b, 'deletedAt'), 'banktransaction.deleted'],
    // webhook.service.ts:190,195 (id, amount; bankAccountId at :191-192 can be left out), and no
    // deletedAt with a value.
    [(b) => hasKeys(b, 'id', 'amount') && !hasValue(b, 'deletedAt'), 'banktransaction.created'],
    // webhook.service.ts:348-351 (matchId, bankTransactionId, reason: reason is a required argument,
    // always one of two values, :331). Key presence, as in the Java and Python SDKs.
    [(b) => hasKeys(b, 'matchId', 'bankTransactionId', 'reason'), 'transaction.match.deleted'],
    // webhook.service.ts:427,440 (matchId, matches: always on created, never on deleted), and no
    // reason with a value (the created payload, :424-452, has no reason key at all).
    [(b) => hasKeys(b, 'matchId', 'matches') && !hasValue(b, 'reason'), 'transaction.match.created'],
];

/**
 * Event types with a self link that also need a key the producer always sets:
 * networkbulkfeed.statechanged carries `newState` (service-network-bulk-feed 8f40e66,
 * src/services/network-bulk-feed-webhook-emission-service.ts:50), as in the Python and Java SDKs.
 */
const SELF_LINK_KEYS: { readonly [type: string]: readonly string[] } = {
    'networkbulkfeed.statechanged': ['newState'],
};

/** Every event type this SDK can recognise from a body. */
export const RECOGNISED_EVENT_TYPES: ReadonlySet<string> = new Set([
    ...BY_SELF_LINK.flatMap(([, types]) => types),
    ...BY_FIELDS.map(([, type]) => type),
]);

function selfPath(body: Record<string, unknown>): string | undefined {
    const self = (body._links as { self?: unknown } | undefined)?.self;
    const href = typeof self === 'string' ? self : (self as { href?: unknown } | undefined)?.href;
    if (typeof href !== 'string') return undefined;
    try {
        return new URL(href, 'https://placeholder.invalid').pathname;
    } catch {
        return undefined;
    }
}

/** The event types the signed body can be, or undefined when it is none this SDK knows. */
export function eventTypesOfBody(body: unknown): readonly string[] | undefined {
    if (body === null || typeof body !== 'object' || Array.isArray(body)) return undefined;
    const record = body as Record<string, unknown>;
    const path = selfPath(record);
    if (path !== undefined) {
        const found = bySelfLink(path);
        if (found) return found[1];
    } else {
        const linkless = Object.keys(LINKLESS_FIELDS).find((type) => LINKLESS_FIELDS[type]!(record));
        if (linkless) return [linkless];
    }
    const byFields = BY_FIELDS.find(([matches]) => matches(record));
    return byFields ? [byFields[1]] : undefined;
}

/**
 * Whether the signed body fits the event type the unsigned `webhook-event-type` header names (the
 * rule the three Astrada SDKs share). Returns the reason when it does not.
 * - A type this SDK does not know (newer than the SDK) passes, whatever its body: only handlers the
 *   caller registered for that type, or for '*', can receive it.
 * - A type whose resource has a self link fits when the body's `_links.self` path (relative or
 *   absolute; only the path is compared) is that resource's. The created and updated events of one
 *   resource have the same body, so the header picks between them.
 * - A bank, match or enrichment type fits when the body has the fields that type must have, and has
 *   no self link of another resource.
 * - Fields the SDK does not know never make a body fail, except a deleted sibling's non-null
 *   `deletedAt` or top-level `reason` under a bank-transaction or match created type (see
 *   BY_FIELDS).
 */
export function eventTypeMismatch(body: unknown, type: string): string | undefined {
    if (!RECOGNISED_EVENT_TYPES.has(type)) return undefined;
    const record = body !== null && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : {};
    const path = selfPath(record);
    const linked = path === undefined ? undefined : bySelfLink(path);
    const ownLink = BY_SELF_LINK.find(([, types]) => types.includes(type));
    if (ownLink) {
        if (linked === ownLink) {
            const missing = (SELF_LINK_KEYS[type] ?? []).filter((key) => !(key in record));
            return missing.length ? `the webhook-event-type header says ${type} but the signed body has no ${missing.join(', ')}` : undefined;
        }
        // No self link at all: a type that can come without one is checked by its fields.
        if (path === undefined && LINKLESS_FIELDS[type]?.(record)) return undefined;
        return linked
            ? `the webhook-event-type header says ${type} but the signed body is ${linked[1].join(' or ')}`
            : `the webhook-event-type header says ${type} but the signed body has no ${type} self link`;
    }
    if (linked) return `the webhook-event-type header says ${type} but the signed body is ${linked[1].join(' or ')}`;
    const fits = BY_FIELDS.find(([, t]) => t === type)![0](record);
    return fits ? undefined : `the webhook-event-type header says ${type} but the signed body does not have that event's fields`;
}

/**
 * The event type to dispatch a verified delivery on. A body with a top-level `eventType` is signed,
 * so that type is used, and a header naming another type is refused. A body without one falls back
 * to the header, checked against the body's shape (eventTypeMismatch). Deliveries today are the
 * resource itself with no `eventType`, so they take the header path.
 *
 * Trusting a body `eventType` without a shape check is safe only while no delivered resource has a
 * top-level `eventType` of its own (none does today; only the Webhook models have `eventTypes`). A
 * schema that adds one needs this rule revisited first.
 */
export function deliveryEventType(body: unknown, header: string | undefined): { type: string } | { refused: string; mismatch: boolean } {
    const signed = body !== null && typeof body === 'object' && !Array.isArray(body)
        ? (body as Record<string, unknown>).eventType
        : undefined;
    if (typeof signed === 'string' && signed !== '') {
        if (header && header !== signed) {
            return { refused: `the webhook-event-type header says ${header} but the signed body's eventType is ${signed}`, mismatch: true };
        }
        return { type: signed };
    }
    if (!header) return { refused: 'Missing webhook-event-type header', mismatch: false };
    const mismatch = eventTypeMismatch(body, header);
    return mismatch ? { refused: mismatch, mismatch: true } : { type: header };
}

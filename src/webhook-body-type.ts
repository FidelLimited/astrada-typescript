/* Hand-written (not generated), internal: which event types a signed webhook body can be.
 *
 * The signature covers the delivery id, timestamp and body, not the `webhook-event-type` header.
 * So the event type a delivery is dispatched on must agree with the body: someone who captured a
 * real delivery could otherwise send it again, within the timestamp tolerance, with another type
 * and reach another handler. Astrada's body is the resource itself and carries no event type, so the
 * body is checked against the type the header names: by its `_links.self` (the resource path) or,
 * for the bank, match and enrichment events, which carry no link, by the fields only that event
 * has. Limit: the created and updated events of one resource have the same body, so the header
 * still picks between those two.
 */

/** Event types whose bodies have a `_links.self`, by the path the link starts with. */
const BY_SELF_LINK: ReadonlyArray<[RegExp, readonly string[]]> = [
    [/^\/transactions\/[^/]+$/, ['transaction.created', 'transaction.updated']],
    [/^\/transaction-messages\/[^/]+$/, ['transactionmessage.created']],
    [/^\/card-subscriptions\/[^/]+$/, ['cardsubscription.created', 'cardsubscription.updated']],
    [/^\/cards\/[^/]+\/cardholder$/, ['cardholder.updated']],
    [/^\/network-bulk-feeds\/[^/]+$/, ['networkbulkfeed.statechanged']],
];

/**
 * Event types whose bodies have no link, by the fields that event's body must have (with a value),
 * from the payloads on the API's Event Types page (the API definition has no schema for them).
 * A field the API adds later must not make a body fail the type it is, so absent fields are
 * tested only to tell a created event from its deleted sibling, and only by the field that names
 * the deletion: a created body with a `deletedAt` (bank transaction) or a top-level `reason` (match;
 * a created match has `reasons`) is the deleted event's, so a deleted delivery sent again under the
 * created type is refused, whatever other fields it carries.
 */
const has = (b: Record<string, unknown>, ...names: string[]) => names.every((n) => b[n] !== undefined && b[n] !== null);
const BY_FIELDS: ReadonlyArray<[(body: Record<string, unknown>) => boolean, string]> = [
    [(b) => has(b, 'merchant', 'location'), 'enrichment.merchant.created'],
    [(b) => has(b, 'bankLinkId') && Array.isArray(b.bankAccounts), 'banklink.completed'],
    [(b) => has(b, 'bankAccountId', 'state', 'previousState'), 'bankaccount.state_changed'],
    [(b) => has(b, 'id', 'bankAccountId', 'deletedAt'), 'banktransaction.deleted'],
    [(b) => has(b, 'id', 'bankAccountId', 'amount') && !has(b, 'deletedAt'), 'banktransaction.created'],
    [(b) => has(b, 'matchId', 'reason'), 'transaction.match.deleted'],
    [(b) => has(b, 'matchId', 'confidence') && !has(b, 'reason'), 'transaction.match.created'],
];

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
        const found = BY_SELF_LINK.find(([pattern]) => pattern.test(path));
        if (found) return found[1];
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
 * - Fields the SDK does not know never make a body fail, except a deleted sibling's `deletedAt` or
 *   top-level `reason` under a bank-transaction or match created type (see BY_FIELDS).
 */
export function eventTypeMismatch(body: unknown, type: string): string | undefined {
    if (!RECOGNISED_EVENT_TYPES.has(type)) return undefined;
    const record = body !== null && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : {};
    const path = selfPath(record);
    const linked = path === undefined ? undefined : BY_SELF_LINK.find(([pattern]) => pattern.test(path));
    const ownLink = BY_SELF_LINK.find(([, types]) => types.includes(type));
    if (ownLink) {
        if (linked === ownLink) return undefined;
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

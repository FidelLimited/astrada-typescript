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
 * Event types whose bodies have no link, by the fields that event's body must have (with a value).
 * Only fields that must be there are tested, never fields that must be absent, so a field the API
 * adds later cannot make a body fail the type it is.
 */
const has = (b: Record<string, unknown>, ...names: string[]) => names.every((n) => b[n] !== undefined && b[n] !== null);
const BY_FIELDS: ReadonlyArray<[(body: Record<string, unknown>) => boolean, string]> = [
    [(b) => has(b, 'merchant', 'location'), 'enrichment.merchant.created'],
    [(b) => has(b, 'bankLinkId') && Array.isArray(b.bankAccounts), 'banklink.completed'],
    [(b) => has(b, 'bankAccountId', 'state', 'previousState'), 'bankaccount.state_changed'],
    [(b) => has(b, 'id', 'bankAccountId', 'deletedAt'), 'banktransaction.deleted'],
    [(b) => has(b, 'id', 'bankAccountId', 'amount'), 'banktransaction.created'],
    [(b) => has(b, 'matchId', 'confidence'), 'transaction.match.created'],
    [(b) => has(b, 'matchId', 'reason'), 'transaction.match.deleted'],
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
 * - Fields the SDK does not know never make a body fail.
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
 * The event type to dispatch a verified delivery on. A body with a top-level `eventType` (added by
 * Astrada's webhook service, api-spec #715) is signed, so that type is used, and a header naming
 * another type is refused. A body without one falls back to the header, checked against the body's
 * shape (eventTypeMismatch).
 *
 * Trusting `eventType` without a shape check relies on the webhook dispatcher owning that field: it
 * sets `eventType` on every delivery itself and overwrites any value a producing service put there
 * (F42), so a resource's own field can never take over dispatch. No delivered resource has a
 * top-level `eventType` of its own today (only the Webhook models have `eventTypes`); a schema that
 * adds one must be raised with the webhooks service first.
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

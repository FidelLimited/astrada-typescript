/* Hand-written (not generated): small helpers for values the API sends in more than one form, and
 * for reading links and expanded resources without parsing URLs or reaching into `_embedded`. */
import type * as T from './types.js';

/**
 * Currencies whose minor unit is not 1/100 (ISO 4217). Every other currency has 2 decimals.
 */
const MINOR_DIGITS: { readonly [currency: string]: number } = {
    BIF: 0, CLP: 0, DJF: 0, GNF: 0, ISK: 0, JPY: 0, KMF: 0, KRW: 0, PYG: 0, RWF: 0, UGX: 0, UYI: 0,
    VND: 0, VUV: 0, XAF: 0, XOF: 0, XPF: 0,
    BHD: 3, IQD: 3, JOD: 3, KWD: 3, LYD: 3, OMR: 3, TND: 3,
    CLF: 4, UYW: 4,
};

function digits(currency: string): number {
    if (typeof currency !== 'string' || !/^[A-Za-z]{3}$/.test(currency)) {
        throw new RangeError(`currency must be a 3-letter ISO 4217 code (got ${JSON.stringify(currency)})`);
    }
    return MINOR_DIGITS[currency.toUpperCase()] ?? 2;
}

/**
 * An amount in major units (what transactions return: `12.34` USD) as a whole number of minor
 * units (what the sandbox simulations take: `1234`). Rounds half away from zero.
 *
 * ```ts
 * toMinorUnits(45, 'USD');    // 4500
 * toMinorUnits(1500, 'JPY');  // 1500
 * ```
 */
export function toMinorUnits(amount: number, currency: string): number {
    if (typeof amount !== 'number' || !Number.isFinite(amount)) throw new RangeError(`amount must be a finite number (got ${String(amount)})`);
    const scale = 10 ** digits(currency);
    // toFixed on the scaled value removes float noise such as 0.1 + 0.2 = 0.30000000000000004.
    const scaled = Number((Math.abs(amount) * scale).toFixed(6));
    return Math.sign(amount) * Math.round(scaled) || 0;
}

/** A whole number of minor units (`4500`) as an amount in major units (`45` USD). */
export function fromMinorUnits(minor: number, currency: string): number {
    if (!Number.isInteger(minor)) throw new RangeError(`minor must be a whole number (got ${String(minor)})`);
    const d = digits(currency);
    return Number((minor / 10 ** d).toFixed(d));
}

// <generated: Network> Written by scripts/client-gen.mjs from the enum table's Network entry; do not edit.
/**
 * A card network in one spelling (lower case, as `card.network` has it): `Network.VISA` is `'visa'`.
 * The API sends `'visa'` on cards and `'VISA'` on transactions; `networkOf()` turns either into this
 * spelling. The upper-case values are `NetworkCode` and `TransactionNetwork`.
 */
export const Network = {
    VISA: 'visa',
    MASTERCARD: 'mastercard',
    AMEX: 'amex',
} as const;
/** A card network in one spelling. The API sends `'visa'` on cards and `'VISA'` on transactions. */
export type Network = 'visa' | 'mastercard' | 'amex' | (string & {});
// </generated: Network>

/**
 * The network of a card, transaction or transaction message in one spelling (lower case), so values
 * from different resources compare equal: `networkOf(card.network) === networkOf(transaction.network)`.
 * `'AMERICAN_EXPRESS'` and `'american-express'` read as `'amex'`. A value this SDK does not know is
 * returned in lower case; undefined and null stay as they are.
 */
export function networkOf(value: string): Network;
export function networkOf(value: string | null | undefined): Network | null | undefined;
export function networkOf(value: string | null | undefined): Network | null | undefined {
    if (value === null || value === undefined) return value;
    // Spaces (any character trim() removes), underscores and hyphens are dropped.
    const lower = Array.from(String(value).toLowerCase()).filter((c) => c !== '_' && c !== '-' && c.trim() !== '').join('');
    return lower === 'americanexpress' ? 'amex' : lower;
}

/** The collection a message link points into; a path that ends there carries no id. */
const MESSAGE_COLLECTION = 'transaction-messages';

/**
 * The id at the end of a link's path, or undefined when the path carries none. A trailing slash is
 * ignored, a path that ends at the collection itself has no id, and the id is percent-decoded.
 */
function lastSegment(link: unknown): string | undefined {
    const href = typeof link === 'string' ? link : (link as { href?: unknown } | null | undefined)?.href;
    if (typeof href !== 'string' || href === '') return undefined;
    let path: string;
    try {
        // A full URL or a bare path; the query and the fragment are not part of the path.
        path = new URL(href, 'https://placeholder.invalid').pathname;
    } catch {
        return undefined;
    }
    const segments = path.split('/').filter((segment) => segment !== '');
    const last = segments[segments.length - 1];
    if (last === undefined || last === MESSAGE_COLLECTION) return undefined;
    try {
        return decodeURIComponent(last);
    } catch {
        return last;
    }
}

/**
 * The ids of a transaction's messages, in the order its `_links.messages` lists them. Each id is the
 * last segment of the link's path; a full URL, a bare path and a link sent as a bare string all
 * work, and a trailing slash is ignored. A link with no readable id is skipped without an error, so
 * the result can hold fewer ids than `_links.messages` has links.
 * `astrada.transactions.messages(transaction)` reads them.
 *
 * ```ts
 * messageIds(transaction); // ['5b0c...', '9e1f...']
 * ```
 */
export function messageIds(
    transaction: { _links?: { messages?: ReadonlyArray<T.Link | string | null | undefined> | null } | null } | null | undefined,
): string[] {
    const links = transaction?._links?.messages;
    if (!Array.isArray(links)) return [];
    const ids: string[] = [];
    for (const link of links) {
        const id = lastSegment(link);
        if (id !== undefined) ids.push(id);
    }
    return ids;
}

/** Every key the generated `*Embedded` types declare. */
type ExpandableKey = keyof T.TransactionEmbedded | keyof T.CardSubscriptionEmbedded | keyof T.CardEmbedded;

/** The keys `expand` can embed, on any resource that has them. */
const EXPANDABLE = ['cardSubscription', 'card', 'cardholder'] as const satisfies readonly ExpandableKey[];

// The build fails here when the spec adds an `expand` key the list above does not copy, so
// `expanded()` can never drop a resource its type promises. Add the new key to EXPANDABLE.
type MissingExpandable = Exclude<ExpandableKey, (typeof EXPANDABLE)[number]>;
const everyExpandableKeyCopied: [MissingExpandable] extends [never] ? true : MissingExpandable = true;
void everyExpandableKeyCopied;

/**
 * The resources `expand` embedded on a transaction, card subscription or card, as a plain object:
 * `expanded(transaction).card` is a `Card` or undefined. A key is absent when it was not asked for in
 * `expand`, or when the related resource does not exist (a card without cardholder data, a card that
 * was deleted, a transaction without a card). Each expanded resource needs its own read scope:
 * `cards:read` for `card`, `card-subscriptions:read` for `cardSubscription`, `cardholder:read` for
 * `cardholder`.
 *
 * ```ts
 * const transaction = await astrada.transactions.get(id, { expand: ['card', 'cardholder'] });
 * const { card, cardholder } = expanded(transaction);
 * ```
 */
export function expanded(transaction: T.Transaction): T.TransactionEmbedded;
export function expanded(subscription: T.CardSubscription): T.CardSubscriptionEmbedded;
export function expanded(card: T.Card): T.CardEmbedded;
export function expanded(resource: { _embedded?: unknown } | null | undefined): T.TransactionEmbedded {
    const embedded = resource?._embedded;
    const result: { [key: string]: unknown } = {};
    if (embedded === null || typeof embedded !== 'object' || Array.isArray(embedded)) return result as T.TransactionEmbedded;
    for (const key of EXPANDABLE) {
        const value = (embedded as { [key: string]: unknown })[key];
        if (value !== undefined && value !== null) result[key] = value;
    }
    return result as T.TransactionEmbedded;
}

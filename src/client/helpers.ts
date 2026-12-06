/* Hand-written (not generated): small helpers for values the API sends in more than one form. */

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

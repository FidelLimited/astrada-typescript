/* Hand-written (not generated): a transaction message's `dateTime`, which keeps what the API sent.
 *
 * Visa and Amex send UTC (`...Z`): an exact moment. Mastercard sends the merchant's local date and
 * time with no offset: a wall-clock time whose zone Astrada does not receive, so it is not an exact
 * moment. A Date cannot hold such a value without inventing a zone (JavaScript would use the host's),
 * so this type keeps the parts, the offset when there is one, and the raw string.
 *
 * A value in a form this SDK cannot read does not fail the response: it is kept in `raw`, `parsed`
 * is false, the parts are NaN, `offsetMinutes` and `toDate()` are null.
 * scripts/typed-dates.mjs makes TransactionMessage.dateTime this type at every generation.
 */

/** What readFields reads from the string, before the range checks in parse. */
interface Fields {
    /** Year, month, day, hour, minute and second (0 when left out), as numbers. */
    parts: number[];
    /** The fraction's digits after the "." (1 to 9 of them), or '' when there is none. */
    fraction: string;
    /** 'Z', the sign, hours and minutes of an offset, or undefined when there is none. */
    offset: { sign: number; hours: number; minutes: number } | 'Z' | undefined;
}

const isDigit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';

/** The digits of `raw` from `at`, `count` of them, as a number, or NaN when any is not a digit 0 to 9. */
function digitsAt(raw: string, at: number, count: number): number {
    for (let i = at; i < at + count; i++) {
        if (!isDigit(raw[i])) return NaN;
    }
    return Number(raw.slice(at, at + count));
}

/**
 * Reads `YYYY-MM-DDTHH:MM`, then optionally `:SS` and, after seconds only, `.` with 1 to 9 digits,
 * then optionally `Z`, `+HH:MM`, `+HHMM`, `-HH:MM` or `-HHMM`. Nothing may follow. Read by
 * position; undefined for any other form.
 */
function readFields(raw: string): Fields | undefined {
    const fixed = [digitsAt(raw, 0, 4), digitsAt(raw, 5, 2), digitsAt(raw, 8, 2), digitsAt(raw, 11, 2), digitsAt(raw, 14, 2)];
    if (fixed.some(Number.isNaN) || raw[4] !== '-' || raw[7] !== '-' || raw[10] !== 'T' || raw[13] !== ':') return undefined;
    let at = 16;
    let second = 0;
    let fraction = '';
    if (raw[at] === ':') {
        second = digitsAt(raw, at + 1, 2);
        if (Number.isNaN(second)) return undefined;
        at += 3;
        if (raw[at] === '.') {
            let end = at + 1;
            while (isDigit(raw[end]) && end - at <= 9) end++;
            fraction = raw.slice(at + 1, end);
            if (fraction === '') return undefined;
            at = end;
        }
    }
    let offset: Fields['offset'];
    if (raw[at] === 'Z') {
        offset = 'Z';
        at += 1;
    } else if (raw[at] === '+' || raw[at] === '-') {
        const sign = raw[at] === '-' ? -1 : 1;
        const hours = digitsAt(raw, at + 1, 2);
        at += 3;
        if (raw[at] === ':') at += 1;
        const minutes = digitsAt(raw, at, 2);
        if (Number.isNaN(hours) || Number.isNaN(minutes)) return undefined;
        at += 2;
        offset = { sign, hours, minutes };
    }
    if (at !== raw.length) return undefined;
    return { parts: [...fixed, second], fraction, offset };
}

export class TransactionDateTime {
    /** The value as the API sent it, such as `2026-01-01T10:00:00` or `2026-01-01T10:00:00Z`. */
    readonly raw: string;
    readonly year: number;
    /** 1 to 12. */
    readonly month: number;
    readonly day: number;
    readonly hour: number;
    readonly minute: number;
    readonly second: number;
    readonly millisecond: number;
    /** Minutes east of UTC (0 for `Z`), or null when the API sent no offset (Mastercard). */
    readonly offsetMinutes: number | null;
    /** False when the API sent a form this SDK cannot read; only `raw` holds it then. */
    readonly parsed: boolean;

    private constructor(raw: string, parts: number[], offsetMinutes: number | null, parsed = true) {
        this.raw = raw;
        [this.year, this.month, this.day, this.hour, this.minute, this.second, this.millisecond] = parts;
        this.offsetMinutes = offsetMinutes;
        this.parsed = parsed;
    }

    /**
     * Reads an ISO 8601 date-time, with or without an offset. Throws RangeError for anything else,
     * an impossible date or time (`2026-02-30`, `25:00`) or offset included.
     */
    static parse(raw: string): TransactionDateTime {
        const fields = typeof raw === 'string' ? readFields(raw) : undefined;
        const fail = () => new RangeError(`Not an ISO 8601 date-time: ${JSON.stringify(raw)}`);
        if (!fields) {
            throw fail();
        }
        const fraction = fields.fraction.padEnd(3, '0').slice(0, 3);
        const parts = [...fields.parts, Number(fraction)];
        let offset: number | null = null;
        if (fields.offset === 'Z') {
            offset = 0;
        } else if (fields.offset) {
            const { sign, hours, minutes } = fields.offset;
            if (hours > 18 || minutes > 59) {
                throw fail();
            }
            offset = sign * (hours * 60 + minutes);
        }
        const [year, month, day, hour, minute, second] = parts;
        const check = new Date(Date.UTC(year, month - 1, day));
        if (month < 1 || month > 12 || check.getUTCDate() !== day || check.getUTCMonth() !== month - 1
            || hour > 23 || minute > 59 || second > 59) {
            throw fail();
        }
        return new TransactionDateTime(raw, parts, offset);
    }

    /** True when the API sent an offset (Visa, Amex): the value is an exact moment. */
    get hasOffset(): boolean {
        return this.offsetMinutes !== null;
    }

    /**
     * The exact moment, or null when the API sent no offset (Mastercard local time). Use
     * `toDateAtOffset` if you know the merchant's offset, or show the local parts as they are.
     */
    toDate(): Date | null {
        return this.offsetMinutes === null ? null : this.toDateAtOffset(this.offsetMinutes);
    }

    /** The moment this wall-clock time is at the given offset (minutes east of UTC). Throws RangeError when `parsed` is false. */
    toDateAtOffset(offsetMinutes: number): Date {
        if (!this.parsed) {
            throw new RangeError(`Not an ISO 8601 date-time this SDK can read: ${JSON.stringify(this.raw)}`);
        }
        const utc = Date.UTC(this.year, this.month - 1, this.day, this.hour, this.minute, this.second, this.millisecond);
        return new Date(utc - offsetMinutes * 60_000);
    }

    /** The raw string, so JSON.stringify writes back what the API sent. */
    toJSON(): string {
        return this.raw;
    }

    toString(): string {
        return this.raw;
    }

    /**
     * For the generated model: reads the JSON value. null and undefined pass through; a string this
     * SDK cannot read is kept in `raw` with `parsed` false, so one value never fails a response.
     */
    static fromJSON(value: null): null;
    static fromJSON(value: undefined): undefined;
    static fromJSON(value: unknown): TransactionDateTime;
    static fromJSON(value: unknown): TransactionDateTime | null | undefined {
        if (value instanceof TransactionDateTime) return value;
        if (value === null) return null;
        if (value === undefined) return undefined;
        try {
            return TransactionDateTime.parse(value as string);
        } catch {
            return new TransactionDateTime(String(value), [NaN, NaN, NaN, NaN, NaN, NaN, NaN], null, false);
        }
    }
}

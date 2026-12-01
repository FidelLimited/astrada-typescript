/* Hand-written (not generated): checks that a webhook came from Astrada.
 *
 * Astrada delivers webhooks through Svix. Each delivery carries `webhook-id`, `webhook-timestamp`
 * and `webhook-signature` headers (Svix also sends the same values as `svix-id`, `svix-timestamp`
 * and `svix-signature`). The signature is `v1,` + base64(HMAC-SHA256(key, `${id}.${timestamp}.${body}`)),
 * where the key is the base64-decoded webhook secret returned once by `POST /webhooks`.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { AstradaError } from './errors.js';
import { brand } from './error-brand.js';

/** The delivery's signature, timestamp or headers were refused. */
export class WebhookVerificationError extends AstradaError {
    override name: string = 'WebhookVerificationError';
}
brand(WebhookVerificationError, 'WebhookVerificationError');

/**
 * The delivery is signed, so it came from Astrada, but its body cannot be read: it is not JSON, or it
 * does not have the shape of its event type (a field the typed payload needs is missing). A retry
 * would send the same bytes, so treat it like a WebhookEventTypeMismatchError: keep the raw body, the
 * headers and the message, then answer 2xx (500 if keeping it failed). Also a
 * WebhookVerificationError, so catch it first; 400 is for a bad signature, a stale timestamp or
 * missing webhook headers.
 */
export class WebhookPayloadError extends WebhookVerificationError {
    override name = 'WebhookPayloadError';
    /** What made the body unreadable, when something threw (a JSON or model error). */
    readonly cause?: unknown;

    constructor(message: string, options?: { cause?: unknown }) {
        super(message);
        if (options && options.cause !== undefined) {
            this.cause = options.cause;
        }
    }
}
brand(WebhookPayloadError, 'WebhookPayloadError');

/**
 * The signed body does not fit the event type the `webhook-event-type` header names (that header is
 * not signed), or the body's own `eventType` differs from it: a delivery replayed under another type,
 * or a forged header. Also a WebhookVerificationError, so catch it first and answer 2xx: the signature
 * passed and a retry would send the same delivery, so a 400 cannot fix it. After the 2xx Astrada will
 * not send the event again and no handler ran, so first keep the raw body, the headers and the
 * message (or alert on them): a mismatch can also come from an SDK older than an API change, and a
 * kept delivery replays with `handle` and a `toleranceSeconds` (seconds from its signed
 * `webhook-timestamp`) that covers its age. If keeping it fails, answer 500 so it is sent again.
 * WebhookPayloadError (a signed body that cannot be read) is answered the same way. Keep 400 for the
 * other verification errors (bad signature, stale timestamp, missing webhook headers).
 */
export class WebhookEventTypeMismatchError extends WebhookVerificationError {
    override name = 'WebhookEventTypeMismatchError';
}
brand(WebhookEventTypeMismatchError, 'WebhookEventTypeMismatchError');

export type WebhookHeaders =
    | Record<string, string | string[] | undefined>
    | { get(name: string): string | null };

export interface VerifyWebhookOptions {
    /** Largest accepted difference between the delivery time and now, in seconds. Default 300. */
    toleranceSeconds?: number;
    /** The current time; for tests. */
    now?: Date;
}

function header(headers: WebhookHeaders, name: string): string | undefined {
    if (typeof (headers as { get?: unknown }).get === 'function') {
        return (headers as { get(name: string): string | null }).get(name) ?? undefined;
    }
    const record = headers as Record<string, string | string[] | undefined>;
    const key = Object.keys(record).find((k) => k.toLowerCase() === name);
    const value = key === undefined ? undefined : record[key];
    return Array.isArray(value) ? value[0] : value;
}

// Standard base64, padding optional. Buffer.from(…, 'base64') skips characters outside the
// alphabet instead of failing, so a mistyped secret is caught here rather than reported later as
// a signature mismatch.
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

function secretKey(secret: string): Buffer {
    if (typeof secret !== 'string' || secret === '') {
        // Most often an unset environment variable.
        throw new RangeError('The webhook secret is missing');
    }
    const base64 = secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret;
    if (!BASE64.test(base64) || base64.replace(/=+$/, '').length % 4 === 1) {
        // A configuration mistake, not a forged delivery: a different error so it is not answered as one.
        throw new RangeError('The webhook secret is empty or not base64');
    }
    return Buffer.from(base64, 'base64');
}

/** HMAC-SHA256 of `<id>.<timestamp>.<body bytes>`, the content Astrada's webhook signature covers. */
function signedContent(key: Buffer, id: string, timestamp: string, body: string | Uint8Array): Buffer {
    return createHmac('sha256', key).update(`${id}.${timestamp}.`).update(body).digest();
}

/**
 * Checks the signature and age of a webhook delivery and returns the parsed body.
 * Throws WebhookVerificationError when the delivery must be rejected.
 *
 * @throws WebhookVerificationError if the signature does not match or the delivery is too old or too new
 * @throws RangeError for a configuration mistake: a missing or non-base64 secret, or an invalid toleranceSeconds
 *
 * @param payload the raw request body, exactly as received (do not parse and re-serialise it),
 *   as a string or as bytes (a Node.js Buffer is a Uint8Array, so it can be passed as is)
 * @param headers the request headers
 * @param secret the webhook's `secret`, as returned when the webhook was created
 */
export function verifyWebhook<T = unknown>(
    payload: string | Uint8Array,
    headers: WebhookHeaders,
    secret: string,
    options: VerifyWebhookOptions = {},
): T {
    const id = header(headers, 'webhook-id') ?? header(headers, 'svix-id');
    const timestamp = header(headers, 'webhook-timestamp') ?? header(headers, 'svix-timestamp');
    const signatures = header(headers, 'webhook-signature') ?? header(headers, 'svix-signature');
    if (!id || !timestamp || !signatures) {
        throw new WebhookVerificationError('Missing webhook-id, webhook-timestamp or webhook-signature header');
    }

    const sentAt = Number(timestamp);
    if (!Number.isInteger(sentAt)) {
        throw new WebhookVerificationError('Invalid webhook-timestamp header');
    }
    const now = Math.floor((options.now ?? new Date()).getTime() / 1000);
    const tolerance = options.toleranceSeconds ?? 300;
    // An infinite tolerance would turn off replay protection, and NaN or a negative value would reject
    // every delivery: all are configuration mistakes, so they get a RangeError, not a verification error.
    if (!Number.isFinite(tolerance) || tolerance < 0) {
        throw new RangeError('toleranceSeconds must be a finite number of seconds, 0 or more');
    }
    // A range check, not Math.abs(now - sentAt): no subtraction that an extreme timestamp could
    // push past the float range.
    if (!(sentAt >= now - tolerance && sentAt <= now + tolerance)) {
        throw new WebhookVerificationError('The webhook timestamp is outside the accepted window');
    }

    // The signature covers the body's bytes as sent; a string body is its UTF-8 bytes. Bytes are
    // signed as they are, never decoded first, so a body that is not valid UTF-8 checks the same way
    // the sender signed it.
    const expected = signedContent(secretKey(secret), id, timestamp, payload);
    const body = typeof payload === 'string' ? payload : new TextDecoder('utf-8', { ignoreBOM: true }).decode(payload);

    // The header can hold several space-separated `v1,<signature>` entries (during secret rotation).
    const matches = signatures.split(' ').some((entry) => {
        const [version, signature] = entry.split(',', 2);
        if (version !== 'v1' || !signature) {
            return false;
        }
        const received = Buffer.from(signature, 'base64');
        return received.length === expected.length && timingSafeEqual(received, expected);
    });
    if (!matches) {
        throw new WebhookVerificationError('No matching webhook signature');
    }

    try {
        return JSON.parse(body) as T;
    } catch (e) {
        throw new WebhookPayloadError('The delivery is signed but its body is not JSON', { cause: e });
    }
}

/** Options of {@link signTestWebhook}. */
export interface SignTestWebhookOptions {
    /** The delivery id (`webhook-id`). Default: a new `msg_` id. */
    id?: string;
    /** When the delivery was sent. Default: now. */
    timestamp?: Date;
    /** The event type, sent as `webhook-event-type` (constructWebhookEvent and astrada.webhooks need it). */
    type?: string;
}

/** The headers of a signed test delivery, as Astrada sends them. */
export interface SignedTestWebhookHeaders {
    'webhook-id': string;
    'webhook-timestamp': string;
    'webhook-signature': string;
    'webhook-event-type'?: string;
    [name: string]: string | undefined;
}

/**
 * Signs a webhook body the way Astrada does, for testing your webhook handler: send `body` with
 * the returned headers to your endpoint, and your own verification (`verifyWebhook`,
 * `constructWebhookEvent` or `astrada.webhooks.handle`) accepts it with the same secret.
 *
 * ```ts
 * const body = JSON.stringify(sample);
 * const secret = 'whsec_' + Buffer.from('standin webhook secret, 32 bytes').toString('base64'); // made up
 * const headers = signTestWebhook(secret, body, { type: 'transaction.created' });
 * ```
 *
 * Use a test secret, never your live webhook secret, in test code.
 *
 * @param secret a webhook secret (`whsec_` and base64), such as one made for the test
 * @param body the exact body to send, as a string or bytes
 * @throws RangeError for a missing or non-base64 secret
 */
export function signTestWebhook(secret: string, body: string | Uint8Array, options: SignTestWebhookOptions = {}): SignedTestWebhookHeaders {
    const id = options.id ?? `msg_${randomBytes(12).toString('hex')}`;
    const timestamp = String(Math.floor((options.timestamp ?? new Date()).getTime() / 1000));
    // The raw bytes of a Uint8Array body, as verifyWebhook checks them (not a UTF-8 decode).
    const signature = signedContent(secretKey(secret), id, timestamp, body).toString('base64');
    const headers: SignedTestWebhookHeaders = {
        'webhook-id': id,
        'webhook-timestamp': timestamp,
        'webhook-signature': `v1,${signature}`,
    };
    if (options.type !== undefined) headers['webhook-event-type'] = options.type;
    return headers;
}

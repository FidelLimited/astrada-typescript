/* Hand-written (not generated): `astrada.webhooks`, the webhook API calls (generated, in
 * src/client/resources.ts) plus reading deliveries: verify the signature, then hand the event to the
 * handler registered for its type.
 *
 * `data` is the body as sent, like every answer of the client. With `strict: true` a typed event
 * whose body is not the shape the API definition gives throws WebhookPayloadError naming the field.
 */
import type * as T from './types.js';
import { WebhooksResource as GeneratedWebhooks } from './resources.js';
import { verifyWebhook, WebhookEventTypeMismatchError, WebhookPayloadError, WebhookVerificationError, type VerifyWebhookOptions, type WebhookHeaders } from '../webhooks.js';
import { ResponseValidationError } from '../errors.js';
import { validate } from './validate.js';
import { SCHEMAS } from './schemas.js';
import { deliveryEventType } from '../webhook-body-type.js';
import type { ClientCore } from './core.js';

/** Every event type a webhook can subscribe to; a type newer than this SDK is kept as a string. */
export type WebhookEventType = T.WebhookEventTypes[number];

/** A transaction message as a transaction webhook embeds it: a projection of the message, as sent. */
export interface TransactionWebhookMessage {
    id?: string;
    messageType?: string;
    network?: string;
    result?: string;
    dateTime?: string;
    [key: string]: unknown;
}

/** A transaction webhook's data: the Transaction, plus what the webhook embeds. */
export type TransactionWebhookData = T.Transaction & {
    _embedded?: { messages?: TransactionWebhookMessage[]; [key: string]: unknown };
};

/**
 * A webhook body as the API definition describes it, with every other key kept readable as
 * `unknown`: a field the API adds later is still there, and the data still fits a
 * `{ [key: string]: unknown }`, the type these events had before they were typed.
 */
export type WebhookPayload<P> = P & { [key: string]: unknown };

/**
 * The `data` type of each event type, from the API definition's webhook payloads. An event type
 * newer than this SDK has a JSON object.
 */
export interface WebhookEventPayloads {
    'transactionmessage.created': T.TransactionMessage;
    'transaction.created': TransactionWebhookData;
    'transaction.updated': TransactionWebhookData;
    'cardsubscription.created': WebhookPayload<T.CardSubscriptionWebhookPayload>;
    'cardsubscription.updated': WebhookPayload<T.CardSubscriptionWebhookPayload>;
    'cardholder.updated': WebhookPayload<T.CardholderWebhookPayload>;
    'networkbulkfeed.statechanged': WebhookPayload<T.NetworkBulkFeedWebhookPayload>;
    'enrichment.merchant.created': WebhookPayload<T.MerchantEnrichmentWebhookPayload>;
    'banklink.completed': WebhookPayload<T.BankLinkCompletedWebhookPayload>;
    'bankaccount.state_changed': WebhookPayload<T.BankAccountStateChangedWebhookPayload>;
    'banktransaction.created': WebhookPayload<T.BankTransactionCreatedWebhookPayload>;
    'banktransaction.deleted': WebhookPayload<T.BankTransactionDeletedWebhookPayload>;
    'transaction.match.created': WebhookPayload<T.TransactionMatchCreatedWebhookPayload>;
    'transaction.match.deleted': WebhookPayload<T.TransactionMatchDeletedWebhookPayload>;
}

/**
 * The payload schema of each typed event, for strict mode. The three events typed first keep the
 * resource schema they were checked against before (a stricter schema would refuse bodies strict
 * mode accepts today); every other event has its webhook payload schema.
 */
const PAYLOAD_SCHEMAS: { [K in keyof WebhookEventPayloads]: string } = {
    'transactionmessage.created': 'transaction-message',
    'transaction.created': 'transaction',
    'transaction.updated': 'transaction',
    'cardsubscription.created': 'card-subscription-webhook-payload',
    'cardsubscription.updated': 'card-subscription-webhook-payload',
    'cardholder.updated': 'cardholder-webhook-payload',
    'networkbulkfeed.statechanged': 'network-bulk-feed-webhook-payload',
    'enrichment.merchant.created': 'merchant-enrichment-webhook-payload',
    'banklink.completed': 'bank-link-completed-webhook-payload',
    'bankaccount.state_changed': 'bank-account-state-changed-webhook-payload',
    'banktransaction.created': 'bank-transaction-created-webhook-payload',
    'banktransaction.deleted': 'bank-transaction-deleted-webhook-payload',
    'transaction.match.created': 'transaction-match-created-webhook-payload',
    'transaction.match.deleted': 'transaction-match-deleted-webhook-payload',
};

/**
 * The schema a typed webhook body is checked against in strict mode: the API resource's. For
 * transactionmessage.created, `_links` is not required: the message is delivered without it (every
 * real one seen in the sandbox on 2026-12-01; src/webhook-body-type.ts LINKLESS_FIELDS). Every other
 * required field still is, and other events are checked against their schema in PAYLOAD_SCHEMAS.
 */
export function webhookSchema(type: keyof WebhookEventPayloads, schemas: { readonly [name: string]: unknown } = SCHEMAS.main): unknown {
    const name = PAYLOAD_SCHEMAS[type];
    if (type !== 'transactionmessage.created') return { $ref: `#/components/schemas/${name}` };
    const schema = schemas[name] as { required?: string[] } | undefined;
    // Fail loudly rather than fall back to the full schema, which requires `_links` and would refuse
    // every real transaction message again.
    if (!schema || !Array.isArray(schema.required)) {
        throw new Error(`webhookSchema: the ${name} schema or its required list is missing from the API definition; check the SDK build`);
    }
    return { ...schema, required: schema.required.filter((field) => field !== '_links') };
}

/** One verified delivery. */
export interface WebhookDelivery<K extends string, D> {
    /** The event type, from the `webhook-event-type` header. */
    type: K;
    /** The delivery id (`webhook-id`). A retried delivery keeps its id: use it to skip duplicates. */
    id: string;
    /** When the delivery was sent (`webhook-timestamp`). */
    timestamp: Date;
    /** The body, as sent. */
    data: D;
}

/** The data of an event type. */
export type WebhookData<K extends string> = K extends keyof WebhookEventPayloads ? WebhookEventPayloads[K] : { [key: string]: unknown };

/** The event types typed before every webhook payload was (SDK 3.3 and earlier). */
type FirstTypedEventType = 'transactionmessage.created' | 'transaction.created' | 'transaction.updated';

/**
 * A verified delivery. Every event type has its typed variant. The last variant is written as it
 * was when only three events were typed, so code that names this type keeps compiling: its `type`
 * still lists the other event types, and it also stands for a type newer than this SDK. For `data`
 * typed by event, register a handler with `on`.
 */
export type AstradaWebhookEvent =
    | { [K in keyof WebhookEventPayloads]: WebhookDelivery<K, WebhookEventPayloads[K]> }[keyof WebhookEventPayloads]
    | WebhookDelivery<Exclude<WebhookEventType, FirstTypedEventType>, { [key: string]: unknown }>;

/** A handler for one event type, or for every event (`'*'`). */
export type WebhookHandler<K extends string> = (event: WebhookDelivery<K, WebhookData<K>>) => unknown | Promise<unknown>;

/**
 * The messages a `transaction.created` or `transaction.updated` delivery carries under
 * `_embedded.messages`, as sent: each one a projection of the transaction message (its `id`,
 * `messageType`, amounts, `superseded` and so on), not the whole message `transactionMessages.get`
 * returns. Entries that are not objects are dropped. An empty list when the delivery has none, for
 * every other event type, and when `_embedded.messages` is not a list. It never throws: a body that
 * does not fit is read as far as it goes, as `data` is.
 *
 * Takes the event `verify`, `handle` or a handler gets, or any `{ type, data }` you stored.
 *
 * ```ts
 * astrada.webhooks.on('transaction.updated', (event) => {
 *   for (const message of webhookMessages(event)) console.log(message.id, message.messageType);
 * });
 * ```
 */
export function webhookMessages(event: { type: string; data: unknown } | null | undefined): TransactionWebhookMessage[] {
    if (event?.type !== 'transaction.created' && event?.type !== 'transaction.updated') return [];
    const data = event.data as { _embedded?: unknown } | null | undefined;
    const embedded = data !== null && typeof data === 'object' ? data._embedded : undefined;
    const messages = embedded !== null && typeof embedded === 'object' ? (embedded as { messages?: unknown }).messages : undefined;
    if (!Array.isArray(messages)) return [];
    // Only objects can be messages; anything else in the list is dropped, so `message.id` is safe.
    return messages.filter(
        (message): message is TransactionWebhookMessage => message !== null && typeof message === 'object' && !Array.isArray(message),
    );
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

/** `astrada.webhooks`: the webhook API calls, and `on` / `handle` / `verify` for deliveries. */
export class WebhooksResource extends GeneratedWebhooks {
    private readonly handlers = new Map<string, Array<WebhookHandler<any>>>();

    constructor(client: ClientCore, private readonly settings: { secret?: string; strict?: boolean }) {
        super(client);
        // A strict client checks its webhook schemas now, so an SDK build without them fails at
        // `new Astrada({ strict: true })` rather than at the first delivery. Cheap: one lookup per
        // event type in the generated SCHEMAS. Not at import time, which would break every client,
        // strict or not, for a schema only strict mode reads.
        if (settings.strict) {
            webhookSchema('transactionmessage.created');
            const missing = [...new Set(Object.values(PAYLOAD_SCHEMAS))].filter((name) => SCHEMAS.main[name] === undefined);
            if (missing.length > 0) {
                throw new Error(`webhookSchema: missing schemas: ${missing.join(', ')}; the API definition lacks them, check the SDK build`);
            }
        }
    }

    /**
     * Registers a handler for an event type (or `'*'` for every event, including types newer than
     * this SDK). `handle` calls it with the verified delivery. Returns this, so calls chain.
     *
     * ```ts
     * astrada.webhooks.on('transaction.created', async (event) => {
     *   console.log(event.data.id, event.data.transactionHoldAmount);
     * });
     * ```
     */
    readonly on = <K extends WebhookEventType | '*'>(type: K, handler: WebhookHandler<K extends '*' ? WebhookEventType : K>): this => {
        if (typeof handler !== 'function') throw new RangeError('webhooks.on needs a handler function');
        this.handlers.set(type, [...(this.handlers.get(type) ?? []), handler as WebhookHandler<any>]);
        return this;
    };

    /**
     * Verifies a delivery and returns it as a typed event, without calling handlers.
     *
     * @param payload the raw request body, exactly as received
     * @param headers the request headers
     * @param secret the webhook's secret; default the client's `webhookSecret`
     * @throws WebhookVerificationError when the signature or the timestamp is refused or the
     *   `webhook-event-type` header is missing (answer 400); WebhookEventTypeMismatchError (also a
     *   WebhookVerificationError) when the signed body does not fit the type the header names, or its
     *   `eventType` differs (keep the body, headers and message, then answer 2xx: a retry sends the
     *   same delivery, and after the 2xx the event is not sent again). The header still
     *   picks between a resource's created and updated events, which have the same body.
     * @throws WebhookPayloadError (also a WebhookVerificationError) when the signed body is not JSON, or
     *   (strict mode) a typed event's body is not its shape; the message names the field. It came from
     *   Astrada and a retry cannot fix it: keep it and answer 2xx, as for a mismatch.
     */
    readonly verify = (payload: string | Uint8Array, headers: WebhookHeaders, secret?: string, options: VerifyWebhookOptions = {}): AstradaWebhookEvent => {
        const key = secret ?? this.settings.secret;
        if (key === undefined) throw new RangeError('Pass the webhook secret, or give webhookSecret to new Astrada({...})');
        const data = verifyWebhook<unknown>(payload, headers, key, options);
        // The signed body's eventType when it has one; else the unsigned header, which the signed
        // body must fit.
        const decided = deliveryEventType(data, header(headers, 'webhook-event-type'));
        if ('refused' in decided) {
            throw decided.mismatch
                ? new WebhookEventTypeMismatchError(`Refused webhook delivery: ${decided.refused}`)
                : new WebhookVerificationError(decided.refused);
        }
        const type = decided.type;
        const id = (header(headers, 'webhook-id') ?? header(headers, 'svix-id'))!;
        const timestamp = new Date(Number(header(headers, 'webhook-timestamp') ?? header(headers, 'svix-timestamp')) * 1000);
        if (this.settings.strict && Object.prototype.hasOwnProperty.call(PAYLOAD_SCHEMAS, type)) {
            try {
                validate(data, webhookSchema(type as keyof WebhookEventPayloads), 'main');
            } catch (e) {
                if (e instanceof ResponseValidationError) {
                    throw new WebhookPayloadError(`The ${type} delivery ${id} is signed but its body is not a ${type} event: ${e.path} is not ${e.expected}`, { cause: e });
                }
                throw e;
            }
        }
        return { type, id, timestamp, data } as AstradaWebhookEvent;
    };

    /**
     * Verifies a delivery, then calls every handler registered for its type, and those for `'*'`,
     * in order. Returns the event. Keep handlers short (record or queue the event, then return) and
     * answer the delivery with a 2xx as soon as this resolves; do slow work afterwards. A handler that
     * throws makes it reject: answer 500, so Astrada retries the delivery.
     */
    readonly handle = async (payload: string | Uint8Array, headers: WebhookHeaders, secret?: string, options: VerifyWebhookOptions = {}): Promise<AstradaWebhookEvent> => {
        const event = this.verify(payload, headers, secret, options);
        for (const handler of [...(this.handlers.get(event.type) ?? []), ...(this.handlers.get('*') ?? [])]) {
            await handler(event as WebhookDelivery<any, any>);
        }
        return event;
    };
}

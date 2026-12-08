/* Hand-written (not generated): how the Astrada client sends an operation and reads its answer.
 *
 * The generated namespaces (src/client/resources.ts) call `call`, `list` and `listAll` here with an
 * entry of the operation table. Requests go through the same runtime as the generated API classes
 * (src/runtime.ts): login, timeout, retries, typed errors, middleware. Answers are returned as the
 * JSON the API sent, unchanged: nothing is converted, renamed or dropped. With `strict: true` an
 * answer that is not the shape the API definition gives throws ResponseValidationError naming the
 * field; without it the answer is returned as sent.
 */
import { BaseAPI, IDEMPOTENCY_KEY_HEADER, newCorrelationId, IDEMPOTENT_REPLAYED_HEADER, type Configuration, type HTTPHeaders, type HTTPMethod, type HTTPQuery } from '../runtime.js';
import { RequiredError, ResponseError, attachRequestIds } from '../errors.js';
import { assertSandbox, SANDBOX_DELETE_TIMEOUT_MS } from '../sandbox-guard.js';
import { validate } from './validate.js';

/** One operation of the API definition, as the generated operation table describes it. */
export interface Operation {
    readonly id: string;
    readonly bundle: 'main' | 'banking' | 'sandbox' | string;
    readonly method: string;
    readonly path: string;
    readonly pathParams: readonly string[];
    /** The client's parameter names to the query names the API reads. */
    readonly query: { readonly [name: string]: string };
    readonly body?: boolean;
    /** Query parameters the API requires (the client's names). */
    readonly requiredQuery?: readonly string[];
    /**
     * List query parameters the API reads as one comma-separated value (the client's names): those
     * declared `style: form` with `explode: false`, such as `expand`. Any other list is sent as one
     * pair per item.
     */
    readonly commaQuery?: readonly string[];
    /** The API requires a body. */
    readonly bodyRequired?: boolean;
    /** The body's required top-level fields, or per discriminator value for a oneOf body. */
    readonly requiredBody?:
        | { readonly fields: readonly string[] }
        | { readonly discriminator: string; readonly byValue: { readonly [value: string]: readonly string[] } }
        /** A oneOf without a discriminator: one variant's fields must all be there. */
        | { readonly variants: { readonly [schema: string]: readonly string[] } };
    /**
     * The operation declares the Idempotency-Key header.
     * See [Idempotency keys](https://github.com/FidelLimited/astrada-typescript#idempotency-keys).
     */
    readonly idempotent?: boolean;
    readonly staffOnlyScope?: string;
    readonly sandbox?: boolean;
    readonly list?: { readonly style: 'hal'; readonly itemsKey: string } | { readonly style: 'banking' };
    readonly paging?: 'cursor' | 'offset';
    readonly response?: unknown;
}

/** Per-call options, the last argument of every method. */
export interface RequestOptions {
    /** Aborts the call. */
    signal?: AbortSignal;
    /** This call's timeout in milliseconds, instead of the client's. */
    timeoutMs?: number;
    /** Extra headers for this call. */
    headers?: HTTPHeaders;
    /**
     * The key to send. On an operation that does not take the Idempotency-Key header this option
     * throws RangeError: the API would ignore the key, so the create would not be protected from
     * running twice.
     * See [Idempotency keys](https://github.com/FidelLimited/astrada-typescript#idempotency-keys).
     */
    idempotencyKey?: string;
    /**
     * The `x-correlation-id` to send with this call, such as your own trace id. Without it the SDK
     * sends a new UUID. Every retry of the call sends the same one, and errors carry it.
     */
    correlationId?: string;
}

/** One page of a list. */
export interface Page<T> {
    /** The items of this page. */
    items: T[];
    /** True when there is a page after this one. */
    hasMore: boolean;
    /** Pass as `cursor` to get the next page; undefined on the last page. */
    nextCursor?: string;
    /** The whole answer as the API sent it (with `_links` or `pagination`). */
    raw: unknown;
}

/** What the API answered besides the body: see {@link responseOf}. */
export interface ResponseInfo {
    /** The HTTP status, such as 201. */
    status: number;
    /** The response headers. */
    headers: Headers;
    /**
     * True when the API answered a repeated Idempotency-Key with the first request's result (the
     * `Idempotent-Replayed: true` header), false when it did not say so.
     * See [Idempotency keys](https://github.com/FidelLimited/astrada-typescript#idempotency-keys).
     */
    idempotentReplayed: boolean;
}

const INFO = new WeakMap<object, ResponseInfo>();

/**
 * The status and headers of the answer a client method returned, for any object or page it
 * returned (not for undefined).
 */
export function responseOf(result: unknown): ResponseInfo | undefined {
    return result !== null && typeof result === 'object' ? INFO.get(result) : undefined;
}

/** The base class of the generated namespaces. */
export class Resource {
    constructor(protected readonly client: ClientCore) {}
}

/** Settings of the client core besides the Configuration. */
export interface CoreOptions {
    strict?: boolean;
}

function encodeSegment(name: string, value: unknown): string {
    if (typeof value !== 'string' && typeof value !== 'number') {
        throw new RangeError(`${name} must be a string (got ${value === null ? 'null' : typeof value})`);
    }
    const text = String(value);
    if (text === '') throw new RangeError(`${name} must not be empty`);
    return encodeURIComponent(text);
}

/** The next page's cursor from a `next` link: its `cursor`, else its `offset`. */
export function cursorFromLink(href: unknown): string | undefined {
    if (typeof href !== 'string') return undefined;
    const query = new URL(href, 'https://placeholder.invalid').searchParams;
    // An empty cursor (`cursor=`) means no next page.
    return query.get('cursor') || query.get('offset') || undefined;
}

/** Sends operations. One per client; the namespaces share it. */
export class ClientCore extends BaseAPI {
    constructor(configuration: Configuration, private readonly options: CoreOptions = {}) {
        super(configuration);
    }

    /** Sends the operation and returns the answer's JSON as sent (undefined for an empty answer). */
    async call(op: Operation, pathArgs: readonly unknown[], input: unknown, options: RequestOptions = {}): Promise<unknown> {
        if (options.correlationId !== undefined && (typeof options.correlationId !== 'string' || options.correlationId.trim() === '')) {
            throw new RangeError('correlationId must be a non-empty string');
        }
        // A correlation id given as a header counts as the option.
        const fromHeader = Object.entries(options.headers ?? {}).find(([name]) => name.toLowerCase() === 'x-correlation-id')?.[1];
        const correlationId = options.correlationId ?? (fromHeader || newCorrelationId());
        // Checks that fail before anything is sent stay outside the try below: their errors get no
        // request or correlation id, since no request carried them.
        if (op.sandbox) assertSandbox(this.configuration);
        checkRequired(op, pathArgs, input);
        let response: Response | undefined;
        try {
            const sent = await this.send(op, pathArgs, input, options, correlationId);
            response = sent.response;
            if (sent.body !== undefined && this.options.strict && op.response !== undefined) {
                validate(sent.body, op.response, op.bundle, op.id);
            }
            remember(sent.body, sent.response);
            return sent.body;
        } catch (e) {
            // Errors from the login and strict mode get the call's ids too (the runtime sets them on
            // the others).
            throw attachRequestIds(e, correlationId, response);
        }
    }

    /** One page of a list operation. */
    async list<T>(op: Operation, pathArgs: readonly unknown[], input: unknown, options: RequestOptions = {}): Promise<Page<T>> {
        const raw = await this.call(op, pathArgs, input, options) as Record<string, any> | undefined;
        const page = readPage<T>(op, raw);
        const info = responseOf(raw);
        if (info) INFO.set(page, info);
        return page;
    }

    /** Every item of a list operation, page after page. */
    async *listAll<T>(op: Operation, pathArgs: readonly unknown[], input: unknown, options: RequestOptions & { maxItems?: number } = {}): AsyncGenerator<T, void, undefined> {
        const { maxItems, ...callOptions } = options;
        let params = { ...((input ?? {}) as Record<string, unknown>) };
        let yielded = 0;
        const seen = new Set<string>();
        for (;;) {
            // Checked before each page, so maxItems ending on a page boundary (or 0) asks for no
            // page it would throw away; the check inside the loop stops partway through a page.
            if (maxItems !== undefined && yielded >= maxItems) return;
            const page = await this.list<T>(op, pathArgs, params, callOptions);
            for (const item of page.items) {
                if (maxItems !== undefined && yielded >= maxItems) return;
                yielded++;
                yield item;
            }
            // A list without a cursor or offset parameter has one page.
            if (!page.hasMore || page.nextCursor === undefined || op.paging === undefined) return;
            // An empty offset page is the end (the offset is past the last item); an empty cursor
            // page is not (a filter can empty a page).
            if (page.items.length === 0 && op.paging === 'offset') return;
            // A server that keeps answering with the same next page would loop forever.
            if (seen.has(page.nextCursor)) return;
            seen.add(page.nextCursor);
            params = { ...params, cursor: page.nextCursor };
            delete params.offset;
        }
    }

    private async send(op: Operation, pathArgs: readonly unknown[], input: unknown, options: RequestOptions, correlationId: string): Promise<{ body: unknown; response: Response }> {
        let path = op.path;
        op.pathParams.forEach((name, i) => {
            path = path.replace(`{${name}}`, encodeSegment(name, pathArgs[i]));
        });
        const query: HTTPQuery = {};
        let body: unknown;
        if (op.body) {
            body = input;
        } else if (input !== undefined && input !== null) {
            if (typeof input !== 'object' || Array.isArray(input)) {
                throw new RangeError(`${op.id}: the parameters must be an object`);
            }
            for (const [name, value] of Object.entries(input as Record<string, unknown>)) {
                if (value === undefined || value === null) continue;
                if (name === 'cursor' && op.paging === 'offset' && !('cursor' in op.query)) {
                    // An offset list's nextCursor is the next offset.
                    const offset = Number(value);
                    if (!Number.isInteger(offset) || offset < 0) throw new RangeError(`${op.id}: cursor ${JSON.stringify(value)} is not a cursor of this list`);
                    query[op.query.offset ?? 'offset'] = offset;
                    continue;
                }
                const wire = op.query[name];
                if (wire === undefined) {
                    throw new RangeError(`${op.id} has no parameter "${name}" (it takes ${Object.keys(op.query).join(', ') || 'none'})`);
                }
                if (Array.isArray(value) && op.commaQuery?.includes(name)) {
                    // One pair, the items joined with commas (`expand=card,cardholder`): the API
                    // refuses a repeated key for these. An empty list sends no pair at all
                    // (`expand=` would ask for an empty value), and an item holding a comma is
                    // refused, since the API would read it as two items.
                    if (value.length === 0) continue;
                    const items = value.map(String);
                    const withComma = items.find((item) => item.includes(','));
                    if (withComma !== undefined) {
                        throw new RangeError(`${op.id}: ${name} item ${JSON.stringify(withComma)} holds a comma, which the API reads as a separator`);
                    }
                    query[wire] = items.join(',');
                    continue;
                }
                // Any other list is sent as one pair per item (querystring in src/runtime.ts).
                query[wire] = value as HTTPQuery[string];
            }
        }
        const headers: HTTPHeaders = { Accept: 'application/json, application/hal+json' };
        const keyHeader = IDEMPOTENCY_KEY_HEADER.toLowerCase();
        const headerKey = Object.entries(options.headers ?? {}).find(([name]) => name.toLowerCase() === keyHeader)?.[1];
        // An empty Idempotency-Key header counts as not given, as in the runtime.
        if (!op.idempotent && (options.idempotencyKey !== undefined || headerKey)) {
            throw new RangeError(`${op.id} does not take an Idempotency-Key in the API definition, so the API would ignore it and the call is not retried; leave idempotencyKey out`);
        }
        for (const [name, value] of Object.entries(options.headers ?? {})) {
            const lower = name.toLowerCase();
            // One Idempotency-Key header, whatever the casing: idempotencyKey wins over a header.
            if (lower === keyHeader) {
                if (options.idempotencyKey === undefined && value) headers[IDEMPOTENCY_KEY_HEADER] = value;
                continue;
            }
            if (!['authorization', 'x-correlation-id'].includes(lower)) headers[name] = value;
        }
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        if (op.idempotent && options.idempotencyKey !== undefined) {
            // The API's rule (api-spec idempotency-key parameter): 1 to 255 printable ASCII characters, no spaces.
            if (typeof options.idempotencyKey !== 'string' || !/^[\x21-\x7E]{1,255}$/.test(options.idempotencyKey)) {
                throw new RangeError('idempotencyKey must be 1 to 255 printable ASCII characters without spaces');
            }
            headers[IDEMPOTENCY_KEY_HEADER] = options.idempotencyKey;
        }
        headers['Authorization'] = await this.configuration.accessToken('main-auth', []);
        const sandboxDelete = op.sandbox && op.method === 'DELETE';
        const configured = options.timeoutMs ?? this.configuration.timeoutMs;
        const response = await this.request({
            path,
            method: op.method as HTTPMethod,
            headers,
            query,
            body,
            correlationId,
            ...(op.idempotent ? { idempotent: true } : {}),
            ...(op.staffOnlyScope ? { staffOnlyScope: op.staffOnlyScope } : {}),
            ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
            ...(sandboxDelete
                ? { maxRetries: 0, timeoutMs: configured > 0 ? Math.max(configured, SANDBOX_DELETE_TIMEOUT_MS) : configured }
                : {}),
        }, options.signal ? { signal: options.signal } : undefined);
        const text = await response.clone().text();
        if (!text) return { body: undefined, response };
        try {
            return { body: JSON.parse(text), response };
        } catch {
            throw new ResponseError(response, `${op.id} answered ${response.status} with a body that is not JSON (error.response has it)`);
        }
    }
}

const missing = (value: unknown) => value === undefined || value === null || value === '';
/**
 * A required body field set to null counts as missing, as in the Java and Python SDKs (the rule the
 * three share): the API refuses it as it refuses an absent one. An empty string is a value here.
 */
const missingField = (value: unknown) => value === undefined || value === null;

/**
 * Throws RequiredError, naming the parameter, when a parameter the API requires is missing: a path
 * parameter, a required query parameter, a required body, or a required top-level body field. Runs
 * before any request (the login included), so a call that the API would refuse with a 400 fails
 * here with the name of what is missing.
 */
export function checkRequired(op: Operation, pathArgs: readonly unknown[], input: unknown): void {
    const refuse = (name: string, where: string) => {
        throw new RequiredError(name, `${op.id}: the ${where} "${name}" is required`);
    };
    op.pathParams.forEach((name, i) => {
        if (missing(pathArgs[i])) refuse(name, 'path parameter');
    });
    if (op.body) {
        if (input === undefined || input === null) {
            if (op.bodyRequired) refuse('body', 'request');
            return;
        }
        const required = op.requiredBody;
        if (!required || typeof input !== 'object' || Array.isArray(input)) return;
        const record = input as Record<string, unknown>;
        let fields: readonly string[] = [];
        if ('variants' in required) {
            const gaps = Object.entries(required.variants).map(([schema, names]) => ({ schema, missing: names.filter((n) => missingField(record[n])) }));
            if (gaps.some((g) => g.missing.length === 0)) return;
            const needs = gaps.map((g) => `${g.missing.map((n) => `"${n}"`).join(' and ')} (${g.schema})`).join(' or ');
            throw new RequiredError([...new Set(gaps.flatMap((g) => g.missing))].join(', '), `${op.id}: the body needs ${needs}`);
        }
        if ('fields' in required) {
            fields = required.fields;
        } else {
            const value = record[required.discriminator];
            if (missing(value)) refuse(required.discriminator, 'body field');
            fields = required.byValue[String(value)] ?? [];
        }
        for (const name of fields) {
            if (missingField(record[name])) refuse(name, 'body field');
        }
        return;
    }
    const params = (input ?? {}) as Record<string, unknown>;
    for (const name of op.requiredQuery ?? []) {
        if (missing(params[name])) refuse(name, 'query parameter');
    }
}

function remember(body: unknown, response: Response): void {
    if (body !== null && typeof body === 'object') {
        INFO.set(body, {
            status: response.status,
            headers: response.headers,
            idempotentReplayed: (response.headers.get(IDEMPOTENT_REPLAYED_HEADER) ?? '').trim().toLowerCase() === 'true',
        });
    }
}

function readPage<T>(op: Operation, raw: Record<string, any> | undefined): Page<T> {
    if (op.list?.style === 'banking') {
        const pagination = raw?.pagination;
        const hasMore = Boolean(pagination?.hasMore && pagination?.cursor);
        return { items: Array.isArray(raw?.items) ? raw!.items : [], hasMore, nextCursor: hasMore ? String(pagination.cursor) : undefined, raw };
    }
    const key = op.list?.style === 'hal' ? op.list.itemsKey : undefined;
    const embedded = raw?._embedded;
    // An answer without its list (a page past the end can leave `_embedded` out) is an empty page;
    // the whole answer stays in `raw`.
    const items = key !== undefined && embedded && Array.isArray(embedded[key]) ? embedded[key] : [];
    const nextCursor = cursorFromLink(raw?._links?.next?.href);
    return { items, hasMore: nextCursor !== undefined, nextCursor, raw };
}

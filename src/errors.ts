/* Hand-written (not generated): the errors the SDK throws.
 *
 * The main API and the Banking API share this module through src/runtime.ts, so one
 * `instanceof ResponseError` check covers both.
 *
 * An Astrada error response is a problem document (RFC 9457 style):
 *   { "title": "Conflict", "detail": "...", "code": "CARD_ENROLLMENT_OFF", "errors": [...] }
 * `title` and `detail` are always there; `code` and `errors` only on some responses. The Banking
 * API answers { "statusCode", "message", "code", "error" } and the token endpoint answers in the
 * OAuth2 shape ({ "error", "error_description" }); all three are read into the same fields.
 */
import { BRAND, brand } from './error-brand.js';

/** One entry of a problem's `errors` list, most often a field that failed validation. */
export interface ApiErrorItem {
    title?: string;
    detail?: string;
    /** Where the problem is, such as a JSON pointer to the field. */
    instance?: string;
    [key: string]: unknown;
}

/** The parsed error body. Fields the SDK does not know about are kept. */
export interface ApiErrorBody {
    type?: string;
    title?: string;
    detail?: string;
    instance?: string;
    code?: string;
    errors?: ApiErrorItem[];
    [key: string]: unknown;
}

/** The base of every error this SDK throws. */
export class AstradaError extends Error {
    override name: string = 'AstradaError';
    /**
     * The `x-correlation-id` the SDK sent with the call (a new UUID per call, or your
     * `correlationId`), the same on every retry of it. Undefined when no request was made.
     */
    correlationId?: string;
    /**
     * The API gateway's id for the request (the `x-amzn-requestid` response header). Quote it to
     * Astrada support. Undefined when no response came back.
     */
    requestId?: string;

    static [Symbol.hasInstance](value: unknown): boolean {
        if (!Object.prototype.hasOwnProperty.call(this, BRAND)) {
            return Function.prototype[Symbol.hasInstance].call(this, value);
        }
        const wanted = (this as unknown as Record<symbol, string>)[BRAND];
        if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return false;
        for (let proto = Object.getPrototypeOf(value); proto; proto = Object.getPrototypeOf(proto)) {
            const ctor = Object.prototype.hasOwnProperty.call(proto, 'constructor') ? proto.constructor : undefined;
            if (ctor && Object.prototype.hasOwnProperty.call(ctor, BRAND) && ctor[BRAND] === wanted) return true;
        }
        return false;
    }
}
brand(AstradaError, 'AstradaError');

/** The response header with the API gateway's request id. */
export const REQUEST_ID_HEADER = 'x-amzn-requestid';
/** The request header with the call's correlation id. */
export const CORRELATION_ID_HEADER = 'x-correlation-id';

/**
 * Only for errors of a request that was sent (an answer, or a connection error or timeout); errors
 * raised before sending (RequiredError, SandboxOnlyError, RangeError) are thrown without the ids.
 * Sets an error's correlation id and request id (when it has none yet) and ends its message with
 * "Request id: <requestId> (correlation id <correlationId>)", the same text in the three Astrada
 * SDKs. Called by the runtime and the client; any other value is returned unchanged.
 * @internal
 */
export function attachRequestIds<E>(error: E, correlationId: string | undefined, response?: Response): E {
    if (!(error instanceof AstradaError) || correlationId === undefined || error.correlationId !== undefined) {
        return error;
    }
    error.correlationId = correlationId;
    error.requestId = error.requestId ?? (response?.headers.get(REQUEST_ID_HEADER) || undefined);
    const separator = /[.!?]$/.test(error.message) ? ' ' : '. ';
    error.message = `${error.message}${separator}Request id: ${error.requestId ?? 'none'} (correlation id ${correlationId})`;
    if (typeof error.stack === 'string') {
        // The stack's first line repeats the message; keep it in step.
        const firstLineEnd = error.stack.indexOf('\n');
        error.stack = `${error.name}: ${error.message}${firstLineEnd === -1 ? '' : error.stack.slice(firstLineEnd)}`;
    }
    return error;
}

/**
 * Thrown when the API answers with a status outside 200 to 299. Subclasses name the common cases,
 * so `catch (e) { if (e instanceof NotFoundError) ... }` works; every one of them is also a
 * `ResponseError` and an `AstradaError`.
 */
export class ResponseError extends AstradaError {
    override name: string = 'ResponseError';
    /** The HTTP status, such as 404. */
    readonly status: number;
    /** The problem's `title`, such as "Not Found". */
    readonly title?: string;
    /** The problem's `detail`: what went wrong, in words. */
    readonly detail?: string;
    /** A stable machine-readable code when the API sends one (read from `code` or `errorCode`), such as `LINK_NAME_NOT_ALLOWED`. */
    readonly code?: string;
    /** Field-level problems, on validation errors. The same list as `items`. */
    readonly errors: ApiErrorItem[];
    /** The parsed body, or undefined when it was empty or not JSON. The same object as `raw`. */
    readonly body?: ApiErrorBody;
    /** The response headers. */
    readonly headers: Headers;

    constructor(public response: Response, msg?: string, body?: ApiErrorBody) {
        super(msg ?? describe(response.status, body));
        this.status = response.status;
        this.body = body;
        this.title = body?.title;
        this.detail = body?.detail;
        this.code = body?.code;
        this.errors = Array.isArray(body?.errors) ? body!.errors : [];
        this.headers = response.headers;
        this.requestId = response.headers.get(REQUEST_ID_HEADER) ?? undefined;
    }

    /** Field-level problems, on validation errors (the problem's `errors` list). */
    get items(): ApiErrorItem[] {
        return this.errors;
    }

    /** The error body as the API sent it (parsed JSON), or undefined when it was empty or not JSON. */
    get raw(): ApiErrorBody | undefined {
        return this.body;
    }

    /** The wait the API asked for in `Retry-After`, in seconds, or undefined when it sent none. */
    get retryAfterSeconds(): number | undefined {
        const ms = retryAfterMs(this.headers);
        return ms === undefined ? undefined : ms / 1000;
    }
}
brand(ResponseError, 'ResponseError');

/**
 * 400 or 422: the request was refused as invalid; see `items` for the fields.
 * @deprecated Since 3.0: catch `BadRequestError` (400) or `UnprocessableEntityError` (422). Both are
 *   still a ValidationError.
 */
export class ValidationError extends ResponseError {
    override name = 'ValidationError';
}
brand(ValidationError, 'ValidationError');

/** 400: the request was refused as invalid; see `items` for the fields. */
export class BadRequestError extends ValidationError {
    override name = 'BadRequestError';
}
brand(BadRequestError, 'BadRequestError');

/** 422: the request is well formed but cannot be processed; see `items` and `code`. */
export class UnprocessableEntityError extends ValidationError {
    override name = 'UnprocessableEntityError';
}
brand(UnprocessableEntityError, 'UnprocessableEntityError');

/**
 * 422 with code `IDEMPOTENCY_KEY_REUSED`: the Idempotency-Key was already used with a different
 * body. Never retried; send the new request with a new key.
 * See [Idempotency keys](https://github.com/FidelLimited/astrada-typescript#idempotency-keys).
 */
export class IdempotencyKeyReusedError extends UnprocessableEntityError {
    override name = 'IdempotencyKeyReusedError';
}
brand(IdempotencyKeyReusedError, 'IdempotencyKeyReusedError');

/** The login was refused (any status), or the API answered 401. */
export class AuthenticationError extends ResponseError {
    override name: string = 'AuthenticationError';
}
brand(AuthenticationError, 'AuthenticationError');

/** 401: the credentials or the token were refused. Also an AuthenticationError. */
export class UnauthorizedError extends AuthenticationError {
    override name = 'UnauthorizedError';
}
brand(UnauthorizedError, 'UnauthorizedError');

/** 403: the token lacks the scope, or the resource is not this account's. */
export class ForbiddenError extends ResponseError {
    override name: string = 'ForbiddenError';
}
brand(ForbiddenError, 'ForbiddenError');

/** @deprecated Since 3.0: the same class as `ForbiddenError`; use that name. */
export const PermissionDeniedError = ForbiddenError;
/** @deprecated Since 3.0: the same class as `ForbiddenError`; use that name. */
export type PermissionDeniedError = ForbiddenError;

/**
 * 403 on an operation that needs a scope (`requiredScope`). The likely cause is that this API
 * client does not have the scope, but as with any ForbiddenError the resource may also not
 * be this account's. Also a ForbiddenError and a ResponseError.
 */
export class ScopeRequiredError extends ForbiddenError {
    override name = 'ScopeRequiredError';
    /** The scope the operation needs, such as `banking:admin`. */
    readonly requiredScope: string;

    constructor(response: Response, requiredScope: string, body?: ApiErrorBody) {
        super(
            response,
            `(403) This operation needs the \`${requiredScope}\` scope. The likely cause is that your API client `
                + 'does not have it; if so, ask Astrada to enable it. A 403 can also mean the resource is not '
                + "this account's."
                + (body?.detail ? ` (${body.detail})` : ''),
            body,
        );
        this.requiredScope = requiredScope;
    }
}
brand(ScopeRequiredError, 'ScopeRequiredError');

/** 404: no such resource for this account. */
export class NotFoundError extends ResponseError {
    override name = 'NotFoundError';
}
brand(NotFoundError, 'NotFoundError');

/** 409: the request conflicts with the resource's current state; `code` says which rule. */
export class ConflictError extends ResponseError {
    override name = 'ConflictError';
}
brand(ConflictError, 'ConflictError');

/** 429: too many requests. `retryAfterSeconds` is the wait the API asked for, when it sent one. */
export class RateLimitError extends ResponseError {
    override name = 'RateLimitError';
    /** @deprecated Since 3.0: use `retryAfterSeconds`. The same wait in milliseconds. */
    get retryAfterMs(): number | undefined {
        return retryAfterMs(this.headers);
    }
}
brand(RateLimitError, 'RateLimitError');

/** 500 and above: a failure on Astrada's side. Safe to retry for reads. */
export class ServerError extends ResponseError {
    override name = 'ServerError';
}
brand(ServerError, 'ServerError');

/** @deprecated Since 3.0: the same class as `ServerError`; use that name. */
export const InternalServerError = ServerError;
/** @deprecated Since 3.0: the same class as `ServerError`; use that name. */
export type InternalServerError = ServerError;

/**
 * The request did not reach the API, no response came back (DNS, TLS, connection reset), or the
 * body of a 2xx answer could not be read whole (the connection dropped while it arrived).
 */
export class AstradaConnectionError extends AstradaError {
    override name: string = 'AstradaConnectionError';
    constructor(public cause: Error, msg?: string) {
        super(msg ?? `The request failed: ${cause.message}`);
    }
}
brand(AstradaConnectionError, 'AstradaConnectionError');

/** @deprecated Since 3.0: the same class as `AstradaConnectionError`; use that name. */
export const FetchError = AstradaConnectionError;
/** @deprecated Since 3.0: the same class as `AstradaConnectionError`; use that name. */
export type FetchError = AstradaConnectionError;

/** No response, or not the whole body of a 2xx answer, within `timeoutMs`. Also an AstradaConnectionError. */
export class AstradaTimeoutError extends AstradaConnectionError {
    override name = 'AstradaTimeoutError';
    constructor(public readonly timeoutMs: number, cause?: Error) {
        super(cause ?? new Error('timeout'), `No response within ${timeoutMs} ms`);
    }
}
brand(AstradaTimeoutError, 'AstradaTimeoutError');

/** @deprecated Since 3.0: the same class as `AstradaTimeoutError`; use that name. */
export const TimeoutError = AstradaTimeoutError;
/** @deprecated Since 3.0: the same class as `AstradaTimeoutError`; use that name. */
export type TimeoutError = AstradaTimeoutError;

/**
 * A response body that is not the shape the API definition gives, thrown only in strict mode
 * (`new Astrada({ strict: true })`). `path` names the field, such as `$._links.self`; `raw` is the
 * whole body as sent. Without strict mode the body is returned as sent.
 */
export class ResponseValidationError extends AstradaError {
    override name = 'ResponseValidationError';
    constructor(readonly path: string, readonly expected: string, readonly raw: unknown, readonly operation?: string) {
        super(`${operation ? `${operation}: ` : ''}the response field ${path} is not ${expected}`);
    }
}
brand(ResponseValidationError, 'ResponseValidationError');

/** A required parameter was not given. Thrown before any request is sent. */
export class RequiredError extends AstradaError {
    override name: 'RequiredError' = 'RequiredError';
    constructor(public field: string, msg?: string) {
        super(msg);
    }
}
brand(RequiredError, 'RequiredError');

function describe(status: number, body?: ApiErrorBody): string {
    const head = body?.title ? `${status} ${body.title}` : `HTTP ${status}`;
    const code = body?.code ? ` (${body.code})` : '';
    return body?.detail ? `${head}${code}: ${body.detail}` : `${head}${code}`;
}

/**
 * Reads the error body once; the response stays readable for the caller (`error.response`). A body
 * that cannot be read counts as no body, except a timeout or an abort of `signal` (the caller's),
 * which propagate.
 */
export async function readErrorBody(response: Response, signal?: AbortSignal | null): Promise<ApiErrorBody | undefined> {
    let text: string;
    try {
        text = await response.clone().text();
    } catch (e) {
        if (e instanceof TimeoutError || signal?.aborted) {
            throw e;
        }
        return undefined;
    }
    if (!text) {
        return undefined;
    }
    let json: unknown;
    try {
        json = JSON.parse(text);
    } catch {
        // A gateway error page or other non-JSON body: keep a short excerpt as the detail.
        return { detail: text.slice(0, 200) };
    }
    if (json === null || typeof json !== 'object' || Array.isArray(json)) {
        return undefined;
    }
    const body = { ...(json as ApiErrorBody) };
    // Enrollment refusals send their stable code as errorCode.
    const errorCode = (json as { errorCode?: unknown }).errorCode;
    if (body.code === undefined && typeof errorCode === 'string') body.code = errorCode;
    const other = json as { error?: unknown; error_description?: unknown; message?: unknown; statusCode?: unknown };
    if (typeof other.message === 'string' || typeof other.statusCode === 'number') {
        // The Banking API shape: { statusCode, message, code?, error? (the status name), reason?, errors? }.
        if (body.detail === undefined && typeof other.message === 'string') body.detail = other.message;
        if (body.title === undefined && typeof other.error === 'string') body.title = other.error;
    } else {
        // The OAuth2 token endpoint shape: { error, error_description }.
        if (body.code === undefined && typeof other.error === 'string') body.code = other.error;
        if (body.detail === undefined && typeof other.error_description === 'string') body.detail = other.error_description;
    }
    return body;
}

/** Builds the error subclass for a status. */
export async function errorFromResponse(response: Response, prefix?: string, signal?: AbortSignal | null): Promise<ResponseError> {
    const body = await readErrorBody(response, signal);
    const message = prefix ? `${prefix}: ${describe(response.status, body)}` : undefined;
    const status = response.status;
    const Type =
        status === 400 ? BadRequestError
        : status === 422 ? (body?.code === 'IDEMPOTENCY_KEY_REUSED' ? IdempotencyKeyReusedError : UnprocessableEntityError)
        : status === 401 ? UnauthorizedError
        : status === 403 ? ForbiddenError
        : status === 404 ? NotFoundError
        : status === 409 ? ConflictError
        : status === 429 ? RateLimitError
        : status >= 500 ? ServerError
        : ResponseError;
    return new Type(response, message, body);
}

/** The `Retry-After` header in milliseconds (seconds or an HTTP date), or undefined. */
export function retryAfterMs(headers: Headers): number | undefined {
    const value = headers.get('retry-after');
    if (value === null || value.trim() === '') {
        return undefined;
    }
    const seconds = Number(value);
    if (Number.isFinite(seconds)) {
        return Math.max(0, seconds * 1000);
    }
    const date = Date.parse(value);
    return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}

/**
 * A `sandbox` module call outside the sandbox. Thrown before any request (the login included),
 * unless the configuration's environment is 'sandbox' and its base URL is the sandbox API host
 * (or a custom basePath marked with basePathIsSandbox).
 */
export class SandboxOnlyError extends AstradaError {
    override name: 'SandboxOnlyError' = 'SandboxOnlyError';
}
brand(SandboxOnlyError, 'SandboxOnlyError');

/**
 * mintSdkAccessToken's token carries scopes outside `allowedScopes`, or the login did not say which
 * scopes it carries: a problem in the SDK client's setup on Astrada's side, not in the call. The
 * token is not returned. `extraScopes` lists the extra ones (empty when the login stated none).
 */
export class UnexpectedScopesError extends AstradaError {
    override name: 'UnexpectedScopesError' = 'UnexpectedScopesError';
    constructor(readonly extraScopes: string[], message: string) {
        super(message);
    }
}
brand(UnexpectedScopesError, 'UnexpectedScopesError');

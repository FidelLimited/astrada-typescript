/* Hand-written (not generated): the strict-mode check of an answer against the API definition.
 *
 * Throws ResponseValidationError naming the first field that is not the type the definition gives:
 * a missing required field, null on a field that is not nullable, a string where an object is
 * expected. Two things never throw, because the API adds them without notice: a field the
 * definition does not list, and an enum value newer than this SDK. Formats are checked for dates
 * only (`YYYY-MM-DD` for a date-only field).
 */
import { ResponseValidationError } from '../errors.js';
import { SCHEMAS } from './schemas.js';

type Schema = { [key: string]: any };

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
/** An absolute http or https URL with a host and no spaces. */
const HTTP_URL = /^https?:\/\/[^\s/?#]+(?:[/?#]\S*)?$/i;

/** Whether a string can be a link's href as the API sends one: a path ("/...") or an http(s) URL. */
function isLinkString(value: string): boolean {
    return value.startsWith('/') || HTTP_URL.test(value);
}

/** Throws ResponseValidationError when `value` is not the shape of `schema`. */
export function validate(value: unknown, schema: unknown, bundle: string, operation?: string): void {
    const problem = check(value, schema as Schema, bundle, '$', 0);
    if (problem) {
        throw new ResponseValidationError(problem.path, problem.expected, value, operation);
    }
}

interface Problem {
    path: string;
    expected: string;
}

function deref(schema: Schema, bundle: string): Schema {
    let s = schema;
    for (let i = 0; s && s.$ref && i < 50; i++) {
        const name = String(s.$ref).split('/').pop()!;
        s = (SCHEMAS[bundle] as Record<string, Schema>)[name]!;
    }
    return s ?? {};
}

/**
 * A property's string format, also when the schema wraps it: a $ref, an allOf part, or a oneOf/anyOf
 * choice (a nullable wrapper such as `oneOf: [{ type: string, format: date-time }, { type: 'null' }]`).
 */
function formatOf(raw: Schema, bundle: string, depth: number): string | undefined {
    if (depth > 16 || !raw) return undefined;
    const schema = deref(raw, bundle);
    if (typeof schema.format === 'string') return schema.format;
    for (const part of [...(schema.allOf ?? []), ...(schema.oneOf ?? []), ...(schema.anyOf ?? [])]) {
        const found = formatOf(part as Schema, bundle, depth + 1);
        if (found) return found;
    }
    return undefined;
}

function describe(schema: Schema): string {
    if (schema.type === 'array') return 'an array';
    if (schema.type === 'object' || schema.properties) return 'an object';
    if (schema.type === 'integer') return 'an integer';
    if (schema.type) return `a ${schema.type}`;
    return 'the expected shape';
}

function check(value: unknown, raw: Schema, bundle: string, path: string, depth: number): Problem | undefined {
    if (depth > 64 || !raw) return undefined;
    const schema = deref(raw, bundle);
    if (value === null) {
        if (schema.nullable || raw.nullable || (Array.isArray(schema.enum) && schema.enum.includes(null))) return undefined;
        if (!schema.type && !schema.properties && !schema.oneOf && !schema.anyOf && !schema.allOf && !schema.enum) return undefined;
        return { path, expected: `${describe(schema)} (it is null)` };
    }
    if (schema.allOf) {
        for (const part of schema.allOf) {
            const p = check(value, part, bundle, path, depth + 1);
            if (p) return p;
        }
    }
    const choices = schema.oneOf ?? schema.anyOf;
    if (choices) {
        const problems = choices.map((c: Schema) => check(value, c, bundle, path, depth + 1));
        if (problems.some((p: Problem | undefined) => p === undefined)) return undefined;
        // The deepest problem says most about which field is off.
        return problems.sort((a: Problem, b: Problem) => b.path.length - a.path.length)[0];
    }
    switch (schema.type) {
        case 'string':
            if (typeof value !== 'string') return { path, expected: 'a string' };
            if (schema.format === 'date' && value !== '' && !DATE_ONLY.test(value)) return { path, expected: 'a date (YYYY-MM-DD)' };
            // An empty date or date-time ("", which the Mastercard clearing mapper can send when it has
            // no date) is refused only where the field is required (the object branch below); strict
            // mode exists to report data that deviates. An optional one passes.
            if (schema.format === 'date-time' && value !== '' && Number.isNaN(Date.parse(value))) return { path, expected: 'a date-time' };
            return undefined;
        case 'integer':
            return typeof value === 'number' && Number.isInteger(value) ? undefined : { path, expected: 'an integer' };
        case 'number':
            return typeof value === 'number' ? undefined : { path, expected: 'a number' };
        case 'boolean':
            return typeof value === 'boolean' ? undefined : { path, expected: 'a boolean' };
        case 'array': {
            if (!Array.isArray(value)) return { path, expected: 'an array' };
            for (let i = 0; i < value.length; i++) {
                const p = check(value[i], schema.items, bundle, `${path}[${i}]`, depth + 1);
                if (p) return p;
            }
            return undefined;
        }
    }
    if (schema.type === 'object' || schema.properties) {
        // A link sent as a bare path ("_links": {"self": "/transaction-messages/..."}, as GET
        // /transaction-messages/{id} answers) is that link's href, as the SDK reads it elsewhere
        // (scripts/bare-links.mjs): not a shape error. The data is returned as sent. This matches the
        // HAL Link schema (`link`: an object whose properties include `href`), the only one with href.
        // Only a string that looks like a link counts, a path ("/...") or an absolute http(s) URL (an
        // href can be either; src/webhook-body-type.ts reads both): "garbage" or "" is still drift.
        if (typeof value === 'string' && schema.properties && 'href' in schema.properties) {
            return isLinkString(value) ? undefined : { path, expected: 'an object (or a link: a path starting with "/" or an http(s) URL)' };
        }
        if (typeof value !== 'object' || Array.isArray(value)) return { path, expected: 'an object' };
        const record = value as Record<string, unknown>;
        for (const name of schema.required ?? []) {
            if (record[name] === undefined) return { path: `${path}.${name}`, expected: 'present (a required field is missing)' };
            // A required date or date-time sent as "" has no value: strict mode refuses it, naming the field.
            const prop = schema.properties?.[name];
            const format = prop ? formatOf(prop as Schema, bundle, 0) : undefined;
            if (record[name] === '' && (format === 'date-time' || format === 'date')) {
                return { path: `${path}.${name}`, expected: `${format === 'date' ? 'a date (YYYY-MM-DD)' : 'a date-time'} (it is empty)` };
            }
        }
        for (const [name, prop] of Object.entries(schema.properties ?? {})) {
            if (record[name] === undefined) continue;
            const p = check(record[name], prop as Schema, bundle, `${path}.${name}`, depth + 1);
            if (p) return p;
        }
        if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
            for (const [name, item] of Object.entries(record)) {
                if (schema.properties && name in schema.properties) continue;
                const p = check(item, schema.additionalProperties, bundle, `${path}.${name}`, depth + 1);
                if (p) return p;
            }
        }
    }
    return undefined;
}

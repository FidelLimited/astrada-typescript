/* Hand-written (not generated), internal: matches a path against an API path template, such as
 * `/subaccounts/{subaccountId}/team-link`, segment by segment. Both are split on "/"; the segment
 * counts must agree; a literal segment must be equal; `{name}` takes one or more characters of its
 * segment. A segment can mix both, such as `{jobId}:cancel`. Nothing is decoded or changed in case
 * here: the caller decides what form the path is in.
 */

type Part = { literal: string } | { name: string };

function segmentParts(segment: string): Part[] {
    const parts: Part[] = [];
    let rest = segment;
    for (;;) {
        const open = rest.indexOf('{');
        const close = open === -1 ? -1 : rest.indexOf('}', open);
        if (close === -1) break;
        if (close === open + 1) {
            // `{}` names nothing, so it stays literal text, as the old pattern builder kept it.
            parts.push({ literal: rest.slice(0, close + 1) });
            rest = rest.slice(close + 1);
            continue;
        }
        if (open > 0) parts.push({ literal: rest.slice(0, open) });
        parts.push({ name: rest.slice(open + 1, close) });
        rest = rest.slice(close + 1);
    }
    if (rest !== '') parts.push({ literal: rest });
    return parts;
}

/** Fills `out` and returns true when `text` from `at` fits `parts` from `index`. A name takes the longest run that still fits. */
function matchParts(parts: Part[], index: number, text: string, at: number, out: Record<string, string>): boolean {
    if (index === parts.length) return at === text.length;
    const part = parts[index]!;
    if ('literal' in part) {
        return text.startsWith(part.literal, at) && matchParts(parts, index + 1, text, at + part.literal.length, out);
    }
    for (let end = text.length; end > at; end--) {
        out[part.name] = text.slice(at, end);
        if (matchParts(parts, index + 1, text, end, out)) return true;
    }
    delete out[part.name];
    return false;
}

/**
 * The template's parameters, by name, as they appear in `path` (not decoded), or undefined when
 * the path is not one of the template's.
 */
// Matching backtracks over split points for each parameter in a segment; templates come only from
// the spec, with one or two parameters per segment, so that stays small.
export function matchPathTemplate(template: string, path: string): Record<string, string> | undefined {
    const wanted = template.split('/');
    const given = path.split('/');
    if (wanted.length !== given.length) return undefined;
    const params: Record<string, string> = {};
    for (let i = 0; i < wanted.length; i++) {
        if (!matchParts(segmentParts(wanted[i]!), 0, given[i]!, 0, params)) return undefined;
    }
    return params;
}

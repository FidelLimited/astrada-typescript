// What the docs say about the Idempotency-Key header, from the operations that declare it: the rule
// scripts/idempotency-docs.mjs writes the files with (at generation time, from the same table as the
// client's OPERATIONS) and test/readme.test.mjs checks them against OPERATIONS with. Kept here, not in
// scripts/, because the tests are part of the public export and scripts/ is not.
//
// It rewrites the end of each JSDoc block in LOCATIONS (hand-written src/client/core.ts and
// src/errors.ts, and src/runtime.ts from runtime.mustache), the README's rule on POST and PATCH in
// "Retries and timeouts" (a row of its retry table), and its "Idempotency keys" section. While no
// operation declares the header, the blocks keep their "No operation takes the Idempotency-Key header
// yet" text, the row says POST and PATCH are not retried and the README has no section, so the
// output does not change.
// Once some do, each block ends with takesKeyText() instead, which names them, says how the SDK sets
// the key and what a replay returns (api-spec's idempotency-key parameter).

export const NOT_YET = 'No operation takes the Idempotency-Key header yet';

/** The README's prose line width: the section is wrapped to it. */
export const README_WIDTH = 114;

/**
 * The client calls (`astrada.<namespace>.<method>`) of the operations that declare the header, in
 * table order. An operation with no client call fails: the docs would name a method that does not
 * exist. At generation time scripts/client-gen.mjs fails first for any operation without a name,
 * with or without the header; in the tests it means dist/ was built before the operation existed.
 */
export function callsTakingKey(operations, callOf) {
  return operations.filter((op) => op.idempotent).map((op) => {
    const call = callOf(op.id);
    if (!call) {
      throw new Error(`idempotency-docs: ${op.id} declares the Idempotency-Key header but has no client call `
        + `(astrada.<namespace>.<method>), so the docs cannot name it. Add ${op.id}: ['<namespace>', '<method>'] `
        + 'to NAMES in scripts/client-gen.mjs and regenerate the SDK; if NAMES has it, rebuild dist/ (npm run build).');
    }
    return call;
  });
}

/** The sentence every block ends with once some operation declares the header (wording: api-spec's idempotency-key parameter). */
export function takesKeyText(calls) {
  return `These operations take the Idempotency-Key header: ${calls.map((c) => `\`${c}\``).join(', ')}. `
    + 'The SDK sends a new random key on each call to one of them and the same key on every retry of that call; '
    + 'pass the `idempotencyKey` option to send your own. For 24 hours, a request repeated with the same key '
    + 'gets the first request\'s status and body, with the `Idempotent-Replayed: true` header.';
}

/**
 * The JSDoc blocks that say whether any operation takes the header: the block right above `anchor`
 * (a whole line, once in the file) starts with the lines in `keep`, then has `none` while no
 * operation declares the header, or `declared` followed by takesKeyText().
 */
export const LOCATIONS = [
  {
    file: 'src/client/core.ts', anchor: '    readonly idempotent?: boolean;',
    keep: ['The operation declares the Idempotency-Key header.'],
    none: ['No operation takes the Idempotency-Key header yet.'],
  },
  {
    file: 'src/client/core.ts', anchor: '    idempotencyKey?: string;',
    keep: [],
    none: [
      'No operation takes the Idempotency-Key header yet (none declares it in the API',
      'definition), so this option throws RangeError on every operation: the API would ignore the',
      'key, so the create would not be protected from running twice. On an operation that declares',
      'the header, it is the key to send; without it the SDK sends a new random key, the same on',
      'every retry.',
    ],
    declared: 'The key to send. On an operation that does not take the Idempotency-Key header this option throws RangeError: the API would ignore the key, so the create would not be protected from running twice.',
  },
  {
    file: 'src/client/core.ts', anchor: '    idempotentReplayed: boolean;',
    keep: [
      'True when the API answered a repeated Idempotency-Key with the first request\'s result (the',
      '`Idempotent-Replayed: true` header), false when it did not say so.',
    ],
    none: ['No operation takes the Idempotency-Key header yet, so this is false.'],
  },
  {
    file: 'src/errors.ts', anchor: 'export class IdempotencyKeyReusedError extends UnprocessableEntityError {',
    keep: [
      '422 with code `IDEMPOTENCY_KEY_REUSED`: the Idempotency-Key was already used with a different',
      'body. Never retried; send the new request with a new key.',
    ],
    none: ['No operation takes the Idempotency-Key header yet, so the API does not send this today.'],
  },
  {
    file: 'src/runtime.ts', anchor: 'const IDEMPOTENT_METHODS = new Set([\'GET\', \'HEAD\', \'OPTIONS\', \'PUT\', \'DELETE\']);',
    keep: [
      'Methods that are safe to send twice. POST and PATCH are retried only on an operation that declares',
      'the Idempotency-Key header (RequestOpts.idempotent), under the same key.',
    ],
    none: ['No operation takes the Idempotency-Key header yet, so no POST or PATCH is retried.'],
  },
  {
    file: 'src/runtime.ts', anchor: 'export const IDEMPOTENCY_KEY_HEADER = \'Idempotency-Key\';',
    keep: ['The idempotency key header, for creates that declare it.'],
    none: ['No operation takes the Idempotency-Key header yet.'],
  },
  {
    file: 'src/runtime.ts', anchor: 'export function newIdempotencyKey(): string {',
    keep: ['A new idempotency key (a random UUID).'],
    none: ['No operation takes the Idempotency-Key header yet.'],
  },
  {
    file: 'src/runtime.ts', anchor: '    idempotent?: boolean;',
    keep: [
      'The operation declares the Idempotency-Key header: a key is generated when the headers have',
      'none, and the call is retried under that key like a GET, and after a 409 IDEMPOTENCY_KEY_IN_FLIGHT.',
    ],
    none: ['No operation takes the Idempotency-Key header yet, so no generated operation sets this.'],
  },
];

/** Words wrapped into lines of at most `width` characters. */
function wrap(text, width) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** The text lines of a location's block (without the ` * ` prefix) for these calls. */
export function blockLines(location, calls, indent = '') {
  if (calls.length === 0) return [...location.keep, ...location.none];
  const width = 100 - indent.length - 3;
  const tail = [location.declared, takesKeyText(calls)].filter(Boolean).join(' ');
  return [...location.keep, ...wrap(tail, width)];
}

/** `source` (the text of location.file) with each of its blocks written for these calls. */
export function rewriteSource(file, source, calls) {
  const lines = source.split('\n');
  for (const location of LOCATIONS.filter((l) => l.file === file)) {
    const at = lines.flatMap((l, i) => (l === location.anchor ? [i] : []));
    if (at.length !== 1) throw new Error(`idempotency-docs: ${file} has ${at.length} lines "${location.anchor}", expected 1`);
    const end = at[0] - 1;
    let start = end;
    while (start > 0 && lines[start].trim() !== '/**') start--;
    if (lines[end].trim() !== '*/' || lines[start].trim() !== '/**') {
      throw new Error(`idempotency-docs: ${file}: no /** ... */ block right above "${location.anchor}"`);
    }
    const indent = lines[start].slice(0, lines[start].indexOf('/**'));
    const body = lines.slice(start + 1, end).map((l) => l.replace(/^\s*\* ?/, ''));
    if (location.keep.some((k, i) => body[i] !== k)) {
      throw new Error(`idempotency-docs: ${file}: the block above "${location.anchor}" no longer starts with the text in LOCATIONS (scripts/idempotency-docs.mjs); update both together`);
    }
    const written = blockLines(location, calls, indent).map((l) => `${indent} * ${l}`);
    lines.splice(start + 1, end - start - 1, ...written);
  }
  return lines.join('\n');
}

export const README_HEADING = '### Idempotency keys';
const README_BEFORE = '## Banking API';

/**
 * The README's rule on POST and PATCH: the second cell of the "a `POST` or `PATCH`" row of the retry
 * table in "Retries and timeouts", while none takes the header and once some do.
 */
export const README_RULE_ROW = '| a `POST` or `PATCH` | ';
export const README_RULE_NONE = 'no (apart from the resend after a `401`), because the first attempt may have taken effect';
export const README_RULE_DECLARED = `${README_RULE_NONE}, except the creates listed under [Idempotency keys](#idempotency-keys), `
  + 'which are retried like a `GET`, under the same key';

/**
 * The README section for these calls, put right before the "## Banking API" heading (the end of the
 * section above it, "Retries and timeouts", today); empty while none takes the header.
 */
export function readmeSection(calls) {
  if (calls.length === 0) return '';
  return [
    README_HEADING,
    '',
    ...wrap(takesKeyText(calls), README_WIDTH),
    '',
    ...wrap('A `409` with code `IDEMPOTENCY_KEY_IN_FLIGHT` (the first request is still running) is retried too, under '
      + 'the same key. The same key with a different body throws `IdempotencyKeyReusedError`. '
      + '`responseOf(result)?.idempotentReplayed` says whether the answer was a replay.', README_WIDTH),
    '',
    '',
  ].join('\n');
}

/**
 * The README with the POST and PATCH row of the retry table written for these calls. The row is one
 * table line, so it is not wrapped; every other line is kept as it is.
 */
function rewriteRule(text, calls) {
  const lines = text.split('\n');
  const at = lines.flatMap((l, i) => (l.startsWith(README_RULE_ROW) ? [i] : []));
  if (at.length !== 1) {
    throw new Error(`idempotency-docs: README.md has ${at.length} retry table rows starting "${README_RULE_ROW}", expected 1`);
  }
  const rule = calls.length === 0 ? README_RULE_NONE : README_RULE_DECLARED;
  const cell = lines[at[0]].slice(README_RULE_ROW.length).replace(/ \|$/, '');
  if (cell !== README_RULE_NONE && cell !== README_RULE_DECLARED) {
    throw new Error('idempotency-docs: README.md "Retries and timeouts" no longer has the POST and PATCH rule of tools/idempotency-docs.mjs; update both together');
  }
  lines[at[0]] = `${README_RULE_ROW}${rule} |`;
  return lines.join('\n');
}

/** The README with its POST and PATCH rule and its "Idempotency keys" section written for these calls. */
export function rewriteReadme(readme, calls) {
  let text = rewriteRule(readme, calls);
  const old = text.indexOf(`${README_HEADING}\n`);
  if (old !== -1) {
    const next = text.indexOf(`\n${README_BEFORE}\n`, old);
    if (next === -1) throw new Error(`idempotency-docs: README.md has "${README_HEADING}" but no "${README_BEFORE}" heading after it, where the section ends`);
    text = text.slice(0, old) + text.slice(next + 1);
  }
  const before = text.indexOf(`\n${README_BEFORE}\n`);
  if (before === -1) throw new Error(`idempotency-docs: README.md has no "${README_BEFORE}" heading to put the section before`);
  return text.slice(0, before + 1) + readmeSection(calls) + text.slice(before + 1);
}

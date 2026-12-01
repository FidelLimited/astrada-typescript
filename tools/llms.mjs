// Writes the files for developers' AI agents next to the TypeDoc site (npm run docs:api, which the
// public repository's reference workflow runs, so this file is part of the public export):
//   api-docs/llms.txt          the llmstxt.org index: what the SDK is, then links to markdown pages
//   api-docs/md/guide/*.md     an Overview page (the README's introduction) and one page per README
//                              section; a link to a README heading points at the page holding it,
//                              and a relative link at the file in the public repository on GitHub
//   api-docs/llms-full.txt     an index of the parts below (the old single file was about 1.6 MB, too
//                              big for most model contexts)
//   api-docs/llms-full-<area>[-N].txt   every linked page, split by area (guides, core, banking,
//                              sandbox, testing) and packed in order into parts of at most
//                              LLMS_PART_LIMIT bytes (default 102400); llms.txt links each part
// The API reference pages (api-docs/md/reference) come from the same TypeDoc options as the HTML
// (typedoc.json), with typedoc-plugin-markdown: the module pages and classes are listed under
// "API reference", and every interface (the models and request arguments), function, type alias
// and variable under "Optional" (not the generated JSON converters and type guards).
// It fails when a link in llms.txt, a guide page or a reference page points at a page or file
// that does not exist, or when the guides, modules or classes come out empty (a changed README or
// plugin layout).
// It fails when a part is over the limit (naming the part and its size), or llms.txt is: when the
// Optional list would make it so, the list moves into llms-index-<N>.txt files that llms.txt links.
//   LLMS_PART_LIMIT the most bytes one llms-full part may hold (default 102400)
//   LLMS_INDEX_LIMIT the most bytes llms.txt and each llms-index file may hold (default 102400)
//   LLMS_BASE_URL   where the site is served (default https://fidellimited.github.io/astrada-typescript/)
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, normalize } from 'node:path';

const site = process.argv[2] ?? 'api-docs';
const readme = process.argv[3] ?? 'README.md';
const base = (process.env.LLMS_BASE_URL ?? 'https://fidellimited.github.io/astrada-typescript/').replace(/\/?$/, '/');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const problems = [];

// The introduction (before the first "## ") and the sections, split outside code fences. Every
// heading's GitHub anchor is kept with the section that holds it (-1 for the introduction). Like
// GitHub (github-slugger), a repeated heading gets -1, -2 ..., skipping any anchor already taken,
// so "Example", "Example", "Example 1" give example, example-1 and example-1-1.
const intro = [];
const sections = [];
const anchors = new Map();
const ghAnchor = (title) => {
  // From the heading's rendered text, as GitHub does: a link or image shows only its text.
  const anchor = title.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replace(/ /g, '-');
  let result = anchor;
  for (let n = 1; anchors.has(result); n += 1) result = `${anchor}-${n}`;
  return result;
};
let current = null;
let fence = null;
for (const line of readFileSync(readme, 'utf8').split('\n')) {
  // A fence is three or more ` or ~ (an info string may follow), closed by a line of only the same
  // character, at least as long (CommonMark; the CODE pattern below uses the same rule).
  const opens = !fence && /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
  const closes = fence && /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1];
  const inCode = Boolean(fence || opens);
  if (opens) fence = opens;
  else if (closes && closes[0] === fence[0] && closes.length >= fence.length) fence = null;
  const heading = !inCode && /^(#{1,6}) (.+)$/.exec(line);
  if (heading && heading[1] === '##') {
    current = { title: heading[2].trim(), lines: [] };
    sections.push(current);
  }
  if (heading) anchors.set(ghAnchor(heading[2].trim()), sections.length - 1);
  if (heading && heading[1] === '##') continue;
  if (current) current.lines.push(line);
  else if (!/^# /.test(line)) intro.push(line);
}
const slug = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const skip = new Set(['support', 'license']);
const kept = sections.filter((s) => !skip.has(slug(s.title)));
const pagePath = new Map(kept.map((s) => [s, `md/guide/${slug(s.title)}.md`]));
const login = [...pagePath].find(([s]) => slug(s.title) === 'choose-the-environment-and-log-in')?.[1];
// The public repository on GitHub, where the README's relative links (docs/, CHANGELOG.md) live.
const repoUrl = String(pkg.repository?.url ?? pkg.repository ?? '').replace(/^git\+/, '').replace(/\.git$/, '');
const repoBlob = `${repoUrl}/blob/main/`;
const repoRaw = `${repoUrl}/raw/main/`;
const readmeDir = dirname(readme);
const readmeName = basename(readme);
// Fenced blocks (three or more ` or ~, to a closing fence of the same character at least as long,
// or to the end) and inline code spans (a run of backticks to a run of the same length, within a
// paragraph): links are never read inside them (`handlers[type](event)`). Indented code blocks are
// not recognised; the README and TypeDoc output do not use them.
const CODE = /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1(?:(?<=`)`*|(?<=~)~*)[ \t]*$|(?![\s\S]))|(?<!`)(`+)(?!`)(?:[^\n]|\n(?!\n))*?(?<!`)\2(?!`)/gm;
// Text and code in turn: even indexes are text, odd ones code.
const splitCode = (text) => {
  const parts = [];
  let last = 0;
  for (const m of text.matchAll(CODE)) {
    parts.push(text.slice(last, m.index), m[0]);
    last = m.index + m[0].length;
  }
  parts.push(text.slice(last));
  return parts;
};
const outsideCode = (text, change) => splitCode(text).map((part, i) => (i % 2 ? part : change(part))).join('');
// The paths the public repository receives, from scripts/public-export.sh's ALLOWLIST; null when
// there is no export script (in the public repository every file there is exported). Entries may be
// quoted, end in / or be followed by a # comment, and are literal paths (a glob would match nothing); an export script whose ALLOWLIST cannot be read
// stops the build, so a changed script is not reported as a broken link.
const exportScript = join(readmeDir, 'scripts', 'public-export.sh');
const readAllowlist = (source) => {
  const start = /^[ \t]*(?:declare[ \t]+-a[ \t]+)?ALLOWLIST=\(/m.exec(source);
  if (!start) return [];
  let body = '';
  for (const line of source.slice(start.index + start[0].length).split('\n')) {
    const code = line.replace(/(^|\s)#.*$/, '');
    const close = code.indexOf(')');
    if (close >= 0) return `${body} ${code.slice(0, close)}`.split(/\s+/)
      .map((e) => e.replace(/^(['"])(.*)\1$/, '$2').replace(/^\.\//, '').replace(/\/+$/, '')).filter(Boolean);
    body += ` ${code}`;
  }
  return [];
};
const allowlist = existsSync(exportScript) ? readAllowlist(readFileSync(exportScript, 'utf8')) : null;
if (allowlist?.length === 0) {
  console.error(`llms: ${exportScript} has no ALLOWLIST=( ... ) this script can read; has the export script changed?`);
  process.exit(1);
}
// The export writes CHANGELOG.md and copies public-repo/ to the public repository's root. Files are
// looked up in the working tree, but the export takes only committed files (git archive HEAD): in a
// clean checkout, as in CI, the two are the same.
const inPublicRepo = (file) => {
  if (file.split('/').includes('..')) return false; // outside the repository
  if (file === 'CHANGELOG.md' || existsSync(join(readmeDir, 'public-repo', file))) return true;
  if (!existsSync(join(readmeDir, file))) return false;
  return allowlist === null || allowlist.some((a) => file === a || file.startsWith(`${a}/`));
};
// A relative image points at the file itself in the public repository, so it shows on the page.
const fixImages = (part, page) => part.replace(/(!\[[^\]\n]*\]\()([^)\s]+)\)/g, (whole, start, target) => {
  if (/^[a-z]+:/i.test(target) || target.startsWith('#')) return whole;
  const file = target.replace(/[?#].*$/, '').replace(/^\.\//, '');
  if (!inPublicRepo(file)) problems.push(`${page}: shows ${file}, which the public repository does not have`);
  return `${start}${repoRaw}${file})`;
});
// A link to a heading (#x, README.md#x or ./README.md#x) points at the page holding it, any other
// relative link at the file in the public repository. Only [text](target) links are read, so a link
// with a title ([x](y "t")) or a reference definition ([x]: y) fails rather than go unchecked.
// A footnote ([^1]: note) is not a link and passes. The whole text is tested with code blanked out,
// so ^ means the start of a line and not the end of a code span.
const UNCHECKED_LINK = /\]\([^)\s]+[ \t]+["'(]|^ {0,3}\[(?!\^)[^\]\n]+\]:[ \t]*\S/m;
const fixLinks = (text, page) => {
  const codeBlanked = splitCode(text).map((part, i) => (i % 2 ? part.replace(/[^\n]/g, ' ') : part)).join('');
  if (UNCHECKED_LINK.test(codeBlanked)) {
    problems.push(`${page}: has a link with a title or a reference definition, which this script does not check; write it as [text](target)`);
  }
  return outsideCode(text, (part) => fixImages(part, page).replace(/\]\(([^)\s]+)\)/g, fixLink(page)));
};
const fixLink = (page) => (whole, link) => {
  if (/^[a-z]+:/i.test(link)) return whole;
  const target = link.startsWith(`${readmeName}#`) || link.startsWith(`./${readmeName}#`) ? link.slice(link.indexOf('#')) : link;
  if (target.startsWith('#')) {
    const index = anchors.get(target.slice(1));
    if (index === undefined) {
      problems.push(`${page}: link to ${target} matches no README heading`);
      return whole;
    }
    if (index === -1) return `](${base}md/guide/overview.md)`;
    const path = pagePath.get(sections[index]);
    return `](${path ? `${base}${path}` : `${repoBlob}README.md${target}`})`;
  }
  const file = target.replace(/[?#].*$/, '').replace(/^\.\//, '');
  if (!inPublicRepo(file)) problems.push(`${page}: links to ${file}, which the public repository does not have`);
  return `](${repoBlob}${target.replace(/^\.\//, '')})`;
};

const guideDir = join(site, 'md', 'guide');
rmSync(guideDir, { recursive: true, force: true });
mkdirSync(guideDir, { recursive: true });
const guides = [{ title: 'Overview', path: 'md/guide/overview.md' }];
writeFileSync(join(site, guides[0].path), `# Overview\n\n${fixLinks(intro.join('\n').trim(), 'overview')}\n`);
for (const section of kept) {
  const name = slug(section.title);
  let body = fixLinks(section.lines.join('\n').trim(), name);
  // Pages whose examples import ./astrada.js say where it comes from.
  if (login && pagePath.get(section) !== login && body.includes("'./astrada.js'")) {
    body = `The examples import \`config\` from \`./astrada.js\`, shown in [Choose the environment and log in](${base}${login}).\n\n${body}`;
  }
  writeFileSync(join(site, pagePath.get(section)), `# ${section.title}\n\n${body}\n`);
  guides.push({ title: section.title, path: pagePath.get(section) });
}

// The reference: module pages and classes, then the rest (interfaces, functions, type aliases, variables).
const ref = join(site, 'md', 'reference');
if (!existsSync(ref)) {
  console.error(`llms: ${ref} is missing; run the markdown TypeDoc build first`);
  process.exit(1);
}
const modules = [];
const classes = [];
const others = [];
const KINDS = { classes: classes, interfaces: others, functions: others, 'type-aliases': others, variables: others, enumerations: others };
(function walk(dir, rel) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const childRel = `${rel}/${entry.name}`;
    if (entry.isDirectory()) {
      walk(join(dir, entry.name), childRel);
      continue;
    }
    const owner = rel.replace(/^md\/reference\/?/, '').replace(/\/(classes|interfaces|functions|type-aliases|variables|enumerations)$/, '').replace(/\/namespaces\//g, '.');
    const kind = /\/([a-z-]+)$/.exec(rel)?.[1];
    if (entry.name === 'README.md' && rel !== 'md/reference') modules.push({ title: owner, path: childRel });
    else if (KINDS[kind]) {
      const name = entry.name.replace(/\.md$/, '');
      // The generated JSON converters and type guards of each model (CardFromJSON, instanceOfCard ...)
      // are plumbing the SDK calls itself; the model's interface page is what a reader needs.
      if (kind === 'functions' && /^instanceOf|(From|To)JSON(Typed)?$/.test(name)) continue;
      const prefix = owner.replace(/^index(\.|$)/, '');
      KINDS[kind].push({ title: `${prefix ? `${prefix}.` : ''}${name}`, path: childRel, kind });
    }
  }
})(ref, 'md/reference');
for (const list of [modules, classes, others]) list.sort((a, b) => a.title.localeCompare(b.title));
if (guides.length < 2 || modules.length === 0 || classes.length === 0) {
  console.error(`llms: nothing to list (guides ${guides.length - 1}, modules ${modules.length}, classes ${classes.length}); has the README or plugin layout changed?`);
  process.exit(1);
}

const WRITTEN_LAST = new Set(['llms.txt', 'llms-full.txt']);
// Every link inside the generated pages must resolve: relative ones next to the page, ones under
// the base URL inside the site.
(function check(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) { check(path); continue; }
    if (!entry.name.endsWith('.md')) continue;
    const text = splitCode(readFileSync(path, 'utf8')).filter((_, i) => i % 2 === 0);
    for (const m of text.flatMap((part) => [...part.matchAll(/\]\(([^)\s]+)\)/g)])) {
      const target = m[1].replace(/#.*$/, '');
      if (!target) continue;
      if (target.startsWith(base)) {
        // llms.txt and llms-full.txt are written after this check (the README links to both).
        const built = WRITTEN_LAST.has(target.slice(base.length)) || existsSync(join(site, target.slice(base.length)));
        if (!built) problems.push(`${path}: links to ${target}, which was not built`);
      } else if (!/^[a-z]+:/i.test(target) && !existsSync(normalize(join(dirname(path), target)))) {
        problems.push(`${path}: links to ${target}, which was not built`);
      }
    }
  }
})(join(site, 'md'));

const link = ({ title, path }, note) => `- [${title}](${base}${path})${note ? `: ${note}` : ''}`;
const llms = [
  `# ${pkg.name}`,
  '',
  `> The Astrada TypeScript SDK (\`npm install ${pkg.name}\`, Node.js 20 or later) is the backend client for the Astrada API: subaccounts, enrollment links, cards and card subscriptions, transactions and their messages, webhooks (verify, parse and replay), the Banking API and the sandbox simulations, with typed errors, retries and a mock for tests. It has no card-enrollment methods: card enrollment happens in the browser with the Unified Enrollment SDK v2 or an enrollment link. An approved direct-API partner that sends card data through \`RequestApi.send\` has it pass through its own server, in its own PCI scope.`,
  '',
  `Every page below is markdown generated from the same sources as the HTML reference at ${base} for version ${pkg.version} of the package.`,
  '',
  '## Guides',
  '',
  ...guides.map((g) => link(g)),
  '',
  '## API reference',
  '',
  ...modules.map((m) => link(m, 'every class, interface, function and type of this module')),
  ...classes.map((c) => link(c)),
  '',
  '## Astrada documentation',
  '',
  '- [Astrada docs for AI agents](https://docs.astrada.co/llms.txt): the whole API documentation as an llms.txt index',
  '- [Backend SDKs](https://docs.astrada.co/docs/backend-sdks): how the TypeScript, Python and Java SDKs fit with the API',
  '',
  '## Optional',
  '',
  'The models, request arguments, functions and types, one page each:',
  '',
  ...others.map((o) => link(o)),
  '',
];
const pages = [];
for (const m of llms.join('\n').matchAll(/\]\((\S+?)\)/g)) {
  if (!m[1].startsWith(base)) continue;
  const path = m[1].slice(base.length);
  if (existsSync(join(site, path))) pages.push(path);
  else problems.push(`llms.txt: ${path} was not built`);
}
if (problems.length) {
  console.error(`llms: ${problems.length} broken links:\n  ${problems.slice(0, 50).join('\n  ')}`);
  process.exit(1);
}

// llms-full, split by area. Pages keep the order of llms.txt within an area and are packed into
// parts of at most `limit` bytes; a part is named after its area, with -2, -3 ... when the area
// needs more than one.
const limit = Number(process.env.LLMS_PART_LIMIT ?? 102400);
if (!Number.isFinite(limit) || limit <= 0) {
  console.error(`llms: LLMS_PART_LIMIT must be a positive number of bytes, got "${process.env.LLMS_PART_LIMIT}"`);
  process.exit(1);
}
const room = limit - 200; // the title line each part starts with

const areaOf = (path) => {
  if (path.startsWith('md/guide/')) return 'guides';
  const ns = /^md\/reference\/index\/namespaces\/([^/]+)\//.exec(path)?.[1];
  if (ns) return slug(ns);
  if (path.startsWith('md/reference/testing/')) return 'testing';
  return 'core';
};
const AREA_ORDER = ['guides', 'core', 'banking', 'sandbox', 'testing'];
const areas = new Map();
for (const path of pages) {
  const area = areaOf(path);
  if (!areas.has(area)) areas.set(area, []);
  areas.get(area).push(path);
}
const rank = (area) => (AREA_ORDER.includes(area) ? AREA_ORDER.indexOf(area) : AREA_ORDER.length);
const parts = [];
for (const area of [...areas.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))) {
  const chunks = [];
  const items = areas.get(area).flatMap((path) => {
    const head = `\n\n---\n\nSource: ${base}${path}`;
    const body = readFileSync(join(site, path), 'utf8');
    if (Buffer.byteLength(head + body) + 4 <= room) return [{ path, text: `${head}\n\n${body}` }];
    // A page over the limit (a module page listing every type) is cut before its "## " headings,
    // then between lines, so that no part is over the limit. A fenced block is never cut: it is one
    // unit (a block longer than the limit stays whole and fails the over-limit check below).
    const units = [];
    let prose = '';
    const flush = () => { for (const line of prose.split(/(?<=\n)/)) if (line) units.push({ text: line, heading: line.startsWith('## ') }); prose = ''; };
    for (const [i, part] of splitCode(body).entries()) {
      if (i % 2 && /^ {0,3}(`{3,}|~{3,})/.test(part)) { flush(); units.push({ text: part, heading: false }); } else prose += part;
    }
    flush();
    const pieces = [];
    let piece = '';
    for (const unit of units) {
      if (piece && (unit.heading || Buffer.byteLength(head + piece + unit.text) + 40 > room)) { pieces.push(piece); piece = ''; }
      piece += unit.text;
    }
    if (piece) pieces.push(piece);
    return pieces.map((piece, i) => ({ path, text: `${head} (part ${i + 1} of ${pieces.length})\n\n${piece}` }));
  });
  for (const { path, text } of items) {
    const last = chunks[chunks.length - 1];
    if (last && Buffer.byteLength(last.text) + Buffer.byteLength(text) <= room) {
      last.text += text;
      last.paths.add(path);
    } else chunks.push({ text, paths: new Set([path]) });
  }
  chunks.forEach((chunk, i) => {
    const name = `llms-full-${area}${chunks.length > 1 ? `-${i + 1}` : ''}.txt`;
    const text = `${llms[0]} (${area})\n${chunk.text}`;
    parts.push({ name, area, count: chunk.paths.size, text, bytes: Buffer.byteLength(text) });
  });
}
const tooBig = parts.filter((part) => part.bytes > limit);
if (tooBig.length) {
  console.error(`llms: ${tooBig.length} parts over the ${limit} byte limit:\n  ${tooBig.map((part) => `${part.name}: ${part.bytes} bytes`).join('\n  ')}`);
  process.exit(1);
}
const partLink = (part) => `- [${part.name}](${base}${part.name}): ${part.area}, ${part.count} pages, ${Math.round(part.bytes / 1024)} KB`;
const optionalAt = llms.indexOf('## Optional');
if (optionalAt === -1) {
  console.error('llms: the "## Optional" heading is missing from llms.txt, so the "Full text in parts" section has no place; was it renamed?');
  process.exit(1);
}
llms.splice(optionalAt, 0, '## Full text in parts', '', 'The same pages as plain text, split by area so that each part fits a model context:', '', ...parts.map(partLink), '');
// llms.txt itself must fit a model context too. When the one-link-per-page Optional list makes it
// bigger than the limit, the list moves into llms-index-<N>.txt files (each under the limit) and
// llms.txt links those instead. The build fails if llms.txt is still over the limit.
const indexLimit = Number(process.env.LLMS_INDEX_LIMIT ?? 102400);
const indexRoom = indexLimit - 200;
const indexes = [];
if (Buffer.byteLength(llms.join('\n')) > indexLimit) {
  const listStart = llms.indexOf('## Optional') + 4;
  const entries = llms.slice(listStart).filter((line) => line.startsWith('- ['));
  let current = [];
  let size = 0;
  const flush = () => {
    if (!current.length) return;
    const name = `llms-index-${indexes.length + 1}.txt`;
    indexes.push({ name, count: current.length, text: [`# ${pkg.name}: reference pages, part ${indexes.length + 1}`, '', ...current, ''].join('\n') });
    current = [];
    size = 0;
  };
  for (const entry of entries) {
    const bytes = Buffer.byteLength(entry) + 1;
    if (size + bytes > indexRoom) flush();
    current.push(entry);
    size += bytes;
  }
  flush();
  llms.splice(listStart, llms.length - listStart,
    ...indexes.map((index) => `- [${index.name}](${base}${index.name}): ${index.count} reference pages (models, request arguments, functions and types), one link each`), '');
}
const llmsBytes = Buffer.byteLength(llms.join('\n'));
if (llmsBytes > indexLimit) {
  console.error(`llms: llms.txt is ${llmsBytes} bytes, over the ${indexLimit} byte limit`);
  process.exit(1);
}
writeFileSync(join(site, 'llms.txt'), llms.join('\n'));
for (const index of indexes) writeFileSync(join(site, index.name), index.text);
for (const part of parts) writeFileSync(join(site, part.name), part.text);
writeFileSync(join(site, 'llms-full.txt'), [
  `# ${pkg.name}: full text`,
  '',
  `The full text of every page listed in ${base}llms.txt, in ${parts.length} parts of at most ${Math.round(limit / 1024)} KB each:`,
  '',
  ...parts.map(partLink),
  '',
].join('\n'));
if (indexes.length) console.log(`llms: the Optional list is in ${indexes.length} index files (llms.txt would be over the limit)`);
console.log(`llms: llms.txt ${llmsBytes} bytes`);
console.log(`llms: ${guides.length} guide pages, ${modules.length} modules, ${classes.length} classes, ${others.length} other reference pages; ${pages.length} links checked; ${parts.length} full-text parts`);
for (const part of parts) console.log(`llms:   ${part.name} ${part.bytes} bytes`);

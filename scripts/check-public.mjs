/**
 * Checks that nothing internal is in the files of this repo: ids, names, measured material, numbers of it, files out of place.
 * Code (.ts .mjs .js) is read by its comments, strings and regular expressions, and its identifiers against the lists; any other text
 * whole; file names too.
 * CHECK_PUBLIC_LISTS=<folder>: also the names and numbers whose hashes are in its denied-words.json and denied-numbers.json, and the
 * patterns of its denied-patterns.json. The lists are not in this repo: short words and numbers can be found from their hashes.
 * `--manifest` writes tests/fixtures/MANIFEST.json.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { isMain, leaves, parse } from './check-core.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = new Set(['node_modules', 'js', 'dist', 'coverage', '.git']);
/** Files that stay out of the repo (ignored by git, filled by scripts/fixtures.mjs). */
export const PRIVATE = 'tests/private';
const LISTED = ['tests/fixtures/', 'tests/golden/'];
const MANIFEST = 'tests/fixtures/MANIFEST.json';
const ALLOWED = new Set(['.ts', '.mjs', '.js', '.json', '.md', '.html']);
const ALLOWED_NAMES = new Set(['.gitignore', 'LICENSE', '.licenser.yml']);
/** The licence holder may be named in the licence places only, in exactly these spellings. */
const OWNER = ['Health Data Safe (https://www.healthdatasafe.org)', '[Health Data Safe](https://www.healthdatasafe.org)', 'AUTHOR_NAME: Health Data Safe', 'AUTHOR_WEB: https://www.healthdatasafe.org'];
const OWNER_FILES = new Set(['LICENSE', 'CONTRIBUTING.md', 'README.md', 'package.json', '.licenser.yml', 'scripts/check-public.mjs']);
const withoutOwner = (file, text) => (OWNER_FILES.has(file) ? OWNER.reduce((t, o) => t.split(o).join(' '), text) : text);
const CODE = new Set(['.ts', '.mjs', '.js']);
/** Written by npm, no prose. */
const GENERATED = /(^|\/)package-lock\.json$/;

const RULES = [
  /\bB-20\d\d-\d\d-\d\d-\d+/, /\bD\d{2,3}\b/, /\b(?:plan|round|phase)\s?\d+/i, /\bHDS[\s-]?\d\b/, /\bSUB-[A-Z]/, /\bdecision\s+\d+/i,
  /real\s(?:chart|page|photo|picture|image|scan|set)s?/i, /\b\d+\s(?:real|refused|lab)\b/i, /measured\son/i, /\bseen:/i, /\bher\s\w+/i, /pati[e]nts?\b/i,
  /\b\d+\s+of\s+\d+\s+(?:located\s+)?(?:picture|chart|page)s?/i, /\bs-[a-z]+-\d{4}/
];
const PROVENANCE = /^(?:Synthetic|Arithmetic|Server limit|Definition)\b/;

const posix = (p) => p.split(sep).join('/');
export function allFiles (root = ROOT) {
  return readdirSync(root, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name))
    .filter((f) => { const rel = posix(relative(root, f)); return !rel.split('/').some((p) => SKIP.has(p)) && !rel.startsWith(`${PRIVATE}/`); });
}
/** Made-up chart pictures (see its README): JPEG there only, each pinned in the manifest, never read as text. */
const PICTURES = 'tests/fixtures/generated/';
const isPicture = (f, root = ROOT) => posix(relative(root, f)).startsWith(PICTURES) && extname(f) === '.jpg';
/** The CI workflows: read as text like the rest. */
const isWorkflow = (f, root = ROOT) => posix(relative(root, f)).startsWith('.github/workflows/') && extname(f) === '.yml';
const allowed = (f, root = ROOT) => ALLOWED.has(extname(f)) || ALLOWED_NAMES.has(basename(f)) || isPicture(f, root) || isWorkflow(f, root);
export const textFiles = (root = ROOT) => allFiles(root).filter((f) => allowed(f, root) && !isPicture(f, root));

/** The comments, strings and regular expressions of a code text; the whole text of another file. */
export function prose (file, text) {
  if (!CODE.has(extname(file))) return text;
  const sf = parse(text, 'x.ts');
  const out = []; let at = 0;
  for (const l of leaves(sf, sf)) {
    out.push(text.slice(at, l.getStart(sf))); at = l.getEnd();
    if (ts.isStringLiteralLike(l) || ts.isTemplateHead(l) || ts.isTemplateMiddle(l) || ts.isTemplateTail(l) || ts.isRegularExpressionLiteral(l)) out.push(l.text);
  }
  out.push(text.slice(at));
  return out.join('\n');
}

/** The identifiers of a code text, each cut at its capitals, figures and underscores. */
export function identifiers (file, text) {
  if (!CODE.has(extname(file))) return [];
  const sf = parse(text, 'x.ts');
  return [...new Set(leaves(sf, sf).filter((l) => ts.isIdentifier(l)).map((l) => l.text))].map((name) => name.match(/\p{Lu}+(?!\p{Ll})|\p{Lu}?\p{Ll}+|\d+/gu) ?? []);
}

export const hash = (word) => createHash('sha256').update(word.toLowerCase()).digest('hex');

/** The decimals and the "n of m" of a text, in one spelling. */
export function numbersOf (text) {
  const pairs = [...text.matchAll(/(?<![\d.])(\d+)\s*(?:of|\/)\s*(\d+)(?!\.?\d)/g)].map((m) => `${m[1]} of ${m[2]}`);
  return [...(text.match(/(?<![\w.])\d+\.\d+(?![\w.]*\d)/g) ?? []), ...pairs];
}

/** What is wrong with one text file. */
export function problems (file, text, denied = new Set(), deniedNumbers = new Set(), patterns = []) {
  if (GENERATED.test(file)) return [];
  const p = prose(file, text); const out = [];
  for (const r of [...RULES, ...patterns]) { const m = r.exec(p) ?? r.exec(file); if (m !== null) out.push(`${file}: "${m[0]}" (${r})`); }
  const words = `${file} ${p}`.match(/[\p{L}]+/gu) ?? [];
  // a name may be written in two words, with or without a hyphen
  words.forEach((w, i) => {
    for (const c of [w, ...(i + 1 < words.length ? [w + words[i + 1]] : [])]) if (denied.has(hash(c))) out.push(`${file}: a denied name at word ${i}`);
  });
  for (const parts of identifiers(file, text)) {
    parts.forEach((w, i) => { for (const c of [w, ...(i + 1 < parts.length ? [w + parts[i + 1]] : [])]) if (denied.has(hash(c))) out.push(`${file}: a denied name in ${parts.join('')}`); });
    for (const r of patterns) if (r.test(parts.join(' ')) || r.test(parts.join(''))) out.push(`${file}: ${parts.join('')} (${r})`);
  }
  if (extname(file) !== '.json') for (const n of numbersOf(p)) if (deniedNumbers.has(hash(n))) out.push(`${file}: a denied number (${n})`);
  return out;
}

/** Every evidence string must say where it comes from. */
export function unprovenEvidence (text) {
  const sf = parse(text, 'evidence.ts'); const out = [];
  const walk = (n) => {
    if (ts.isVariableDeclaration(n) && n.name.getText(sf) === 'EVIDENCE') {
      for (const p of n.initializer.properties) if (!PROVENANCE.test(p.initializer.text ?? '')) out.push(`src/evidence.ts: ${p.name.getText(sf)} does not say where it comes from`);
    }
    n.forEachChild(walk);
  };
  walk(sf);
  return out;
}

const sums = (root) => Object.fromEntries(allFiles(root).map((f) => [posix(relative(root, f)), f])
  .filter(([rel]) => rel !== MANIFEST && LISTED.some((d) => rel.startsWith(d))).sort(([a], [b]) => (a < b ? -1 : 1))
  .map(([rel, f]) => [rel, createHash('sha256').update(readFileSync(f)).digest('hex')]));
export const readManifest = (root = ROOT) => JSON.parse(readFileSync(join(root, MANIFEST), 'utf8'));

/** The lists of a folder; none without one. A list that is missing or empty is an error, never nothing to check. */
export function readLists (folder) {
  if (!folder) return { words: new Set(), numbers: new Set(), patterns: [] };
  const read = (name) => {
    const list = JSON.parse(readFileSync(join(folder, name), 'utf8'));
    if (!Array.isArray(list) || list.length === 0) throw new Error(`${name}: no list`);
    return list;
  };
  return { words: new Set(read('denied-words.json')), numbers: new Set(read('denied-numbers.json')), patterns: read('denied-patterns.json').map((p) => new RegExp(p, 'i')) };
}

/** The names of the private files, without their endings, where they are. */
function privateNames (root) {
  const file = join(root, PRIVATE, 'MANIFEST.json');
  return existsSync(file) ? [...new Set(Object.keys(JSON.parse(readFileSync(file, 'utf8')).files).map((f) => basename(f).split('.')[0]))] : [];
}

/** Everything wrong under a root. */
export function check (root = ROOT, { words, numbers, patterns } = readLists()) {
  const bad = []; const names = privateNames(root);
  const files = allFiles(root);
  for (const f of files) {
    const rel = posix(relative(root, f));
    if (!allowed(f, root)) { bad.push(`${rel}: not a kind of file this repo holds`); continue; }
    if (isPicture(f, root)) { if (names.some((n) => rel.includes(n))) bad.push(`${rel}: the name of a private file`); continue; }
    const text = withoutOwner(rel, readFileSync(f, 'utf8'));
    bad.push(...problems(rel, text, words, numbers, patterns));
    if (names.some((n) => rel.includes(n) || text.includes(n))) bad.push(`${rel}: the name of a private file`);
  }
  const want = readManifest(root).files; const have = sums(root);
  for (const rel of new Set([...Object.keys(want), ...Object.keys(have)])) if (want[rel] !== have[rel]) bad.push(`${rel}: ${have[rel] === undefined ? 'missing' : want[rel] === undefined ? 'not in' : 'changed since'} ${MANIFEST}`);
  bad.push(...unprovenEvidence(readFileSync(join(root, 'src/evidence.ts'), 'utf8')));
  if (!readFileSync(join(root, 'eslint.config.mjs'), 'utf8').includes("'src/core/**'")) bad.push('eslint.config.mjs: src/core is not ignored');
  if (!readFileSync(join(root, '.gitignore'), 'utf8').split('\n').includes(`${PRIVATE}/`)) bad.push(`.gitignore: ${PRIVATE}/ is not ignored`);
  return { files, bad };
}

if (isMain(import.meta.url)) {
  if (process.argv.includes('--manifest')) {
    writeFileSync(join(ROOT, MANIFEST), JSON.stringify({ ...readManifest(), files: sums(ROOT) }, null, 1) + '\n');
    console.log(`${MANIFEST} written`);
  }
  const lists = readLists(process.env.CHECK_PUBLIC_LISTS);
  const { files, bad } = check(ROOT, lists);
  for (const b of bad) console.error(b);
  if (bad.length > 0) process.exit(1);
  console.log(`check-public: ${files.length} files${lists.words.size > 0 ? `, ${lists.words.size} names, ${lists.numbers.size} numbers, ${lists.patterns.length} patterns` : ', rules only'}`);
}

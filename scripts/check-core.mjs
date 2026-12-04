/**
 * Checks that src/core holds exactly the declarations core.lock.json lists, token for token (comments and spacing apart).
 * A declaration's fingerprint: the leaf tokens of its syntax tree, joined by U+0001, sha256.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Whether a module is the script being run, through links too: a check must never be skipped in silence. */
export const isMain = (url) => process.argv[1] !== undefined && url === pathToFileURL(realpathSync(process.argv[1])).href;

export const parse = (text, file = 'x.ts') => ts.createSourceFile(file, text, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS);

/** The leaf tokens of a node, comments left out. */
export function leaves (node, sf) {
  const out = [];
  const walk = (n) => {
    if (ts.isJSDoc(n)) return;
    const kids = n.getChildren(sf);
    if (kids.length === 0) { if (n.getText(sf) !== '') out.push(n); return; }
    for (const k of kids) walk(k);
  };
  walk(node);
  return out;
}

/** What a top-level statement declares. */
export function nameOf (st) {
  if (ts.isVariableStatement(st)) return st.declarationList.declarations.map((d) => d.name.getText()).join(',');
  if (st.name !== undefined) return st.name.getText();
  throw new Error(`a top-level statement declares nothing: ${st.getText().slice(0, 60)}`);
}

export const fingerprint = (st, sf) => createHash('sha256').update(leaves(st, sf).map((l) => l.getText(sf)).join('\u0001')).digest('hex');

/** The statements of a file: { imports: { from: [names] }, code: { name: sha256 } }. */
export function read (text, file) {
  const sf = parse(text, file);
  const imports = {}; const code = {};
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st)) {
      const b = st.importClause?.namedBindings;
      if (b === undefined || !ts.isNamedImports(b) || st.importClause.name !== undefined) throw new Error(`${file}: only named imports: ${st.getText()}`);
      (imports[st.moduleSpecifier.text] ??= []).push(...b.elements.map((e) => e.getText()));
      continue;
    }
    const name = nameOf(st);
    if (name in code) throw new Error(`${file}: ${name} is declared twice`);
    code[name] = fingerprint(st, sf);
  }
  return { imports, code };
}

/** The differences between a src/core folder's files ({ name: text }) and the lock. */
export function differences (files, lock) {
  const out = [];
  for (const name of Object.keys(lock.files)) if (!(name in files)) out.push(`${name}: missing`);
  for (const [name, text] of Object.entries(files)) {
    const want = lock.files[name];
    if (want === undefined) { out.push(`${name}: not in the lock`); continue; }
    const got = read(text, name);
    for (const [d, sha] of Object.entries(want)) {
      if (got.code[d] === undefined) out.push(`${name}: ${d} is missing`);
      else if (got.code[d] !== sha) out.push(`${name}: ${d} differs`);
    }
    for (const d of Object.keys(got.code)) if (want[d] === undefined) out.push(`${name}: ${d} is not in the lock`);
    for (const [from, names] of Object.entries(got.imports)) {
      if (!/^\.\/[\w-]+\.ts$/.test(from) || !(from.slice(2) in lock.files)) out.push(`${name}: import from ${from}`);
      for (const n of names) if (!(lock.imports[name]?.[from] ?? []).includes(n)) out.push(`${name}: import of ${n} from ${from}`);
    }
  }
  return out;
}

export function coreFiles (root = ROOT) {
  const dir = join(root, 'src', 'core');
  return Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.ts')).map((f) => [f, readFileSync(join(dir, f), 'utf8')]));
}

export const readLock = (root = ROOT) => JSON.parse(readFileSync(join(root, 'core.lock.json'), 'utf8'));

if (isMain(import.meta.url)) {
  const lock = readLock();
  const bad = differences(coreFiles(), lock);
  for (const b of bad) console.error(b);
  if (bad.length > 0) process.exit(1);
  console.log(`check-core: ${Object.values(lock.files).reduce((n, f) => n + Object.keys(f).length, 0)} declarations at ${lock.commit.slice(0, 7)}`);
}

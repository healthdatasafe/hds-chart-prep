import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { coreFiles, differences, readLock } from '../scripts/check-core.mjs';
import { check, hash, problems, unprovenEvidence } from '../scripts/check-public.mjs';
import { COLS, ROWS, TEMPLATE, cellQuad, findGrid } from '../src/core/grid.ts';
import { descriptionCrop, inset, side } from '../src/core/cells.ts';
import { cropQuad } from '../src/core/raster.ts';
import { FC_35X6, LIB, UnknownTemplate, locate } from '../src/index.ts';
import { hLines } from '../src/template.ts';
import { FIXTURES, gridOf, privateTest, work } from './helpers/decode.ts';

const ROOT = join(import.meta.dirname, '..');

test('src/core agrees with its lock; a comment moves nothing', () => {
  const files = coreFiles();
  assert.deepEqual(differences(files, readLock()), []);
  assert.deepEqual(differences({ ...files, 'types.ts': `// a word\n${files['types.ts']}` }, readLock()), []);
});

test('a planted change of a token, a new or lost declaration, a foreign import fail the lock', () => {
  const files = coreFiles(); const lock = readLock();
  const with_ = (file: string, f: (t: string) => string): string[] => differences({ ...files, [file]: f(files[file]) }, lock);
  assert.deepEqual(with_('ruling.ts', (t) => t.replace('m * 0.93 - 2', 'm * 0.94 - 2')), ['ruling.ts: inkOf differs']);
  assert.deepEqual(with_('raster.ts', (t) => `${t}\nexport const extra = 1;\n`), ['raster.ts: extra is not in the lock']);
  assert.deepEqual(with_('types.ts', (t) => t.replace(/export interface Sticker .*/, '')), ['types.ts: Sticker is missing']);
  assert.deepEqual(with_('types.ts', (t) => `import { readFileSync } from 'fs';\n${t}`), ['types.ts: import from fs', 'types.ts: import of readFileSync from fs']);
  assert.deepEqual(differences({ ...files, 'more.ts': '' }, lock), ['more.ts: not in the lock']);
});

test('a planted internal comment, string or name fails the public check', () => {
  const none = new Set<string>();
  const id = ['B', '2026', '01', '01', '1'].join('-'); const short = `D${41}`;
  assert.equal(problems('a.ts', `/** why (${id}) */\nexport const a = 1;`, none).length, 1);
  assert.equal(problems('a.ts', `export const a = '${short}';`, none).length, 1);
  assert.equal(problems('a.ts', `export const a = \`x \${1} ${`round ${6}`}\`;`, none).length, 1);
  assert.equal(problems('a.md', ['measured', 'on', 'twenty'].join(' '), none).length, 1);
  assert.equal(problems('a.ts', '// two words: Some-Name', new Set([hash('somename')])).length, 1);
  // counts of pictures, words of a decision, a session, joined or spaced; in a regular expression; in a file name
  for (const t of [`${12} of ${19} pictures`, `${3} of ${9} located charts`, `decision ${5}`, `HDS ${9}`, `plan${5}`, `a pat${'ient'}`]) assert.ok(problems('a.md', t, none).length >= 1, t);
  assert.equal(problems('a.ts', `const r = /plan ${5}/;`, none).length, 1);
  assert.equal(problems(`notes-${short}.md`, 'nothing', none).length, 1);
  // a pattern of the private list
  assert.equal(problems('a.md', 'set 12-x', none, none, [/\bset \d+-x\b/i]).length, 1);
  // a number of a list, in a comment, a string, a text; not in code, not in data
  const numbers = new Set([hash('0.4321'), hash('5 of 1719')]);
  for (const [f, t] of [['a.ts', '// 0.4321 there'], ['a.ts', 'const a = "share 0.4321";'], ['a.md', 'in 5/1719'], ['a.md', 'in 5 of 1719 cases']]) assert.equal(problems(f, t, none, numbers).length, 1, t);
  for (const [f, t] of [['a.ts', 'const a = 0.4321;'], ['a.json', '[0.4321]'], ['a.md', '10.4321 0.43210 15 of 1719']]) assert.deepEqual(problems(f, t, none, numbers), [], t);
  // at the end of a sentence, with a hyphen, more words, identifiers cut at their capitals
  for (const t of ['in 5 of 1719.', 'in 5/1719, yes', 'in 5 of 1719']) assert.equal(problems('a.md', t, none, numbers).length, 1, t);
  assert.deepEqual(problems('a.md', '5 of 1719.5', none, numbers), []);
  for (const t of [`HDS-${3}`, `a ${'re'}al picture`, `${'re'}al pictures`]) assert.equal(problems('a.md', t, none).length, 1, t);
  const names = new Set([hash('zorblax'), hash('fooquux')]);
  for (const t of ['const zorblaxRows = 1;', 'const someZorblax = 1;', 'const fooQuux2 = 1;', 'const ZORBLAX_MAX = 1;', 'f(a.zorblax);']) assert.ok(problems('a.ts', t, names).length >= 1, t);
  assert.ok(problems('a.ts', 'const zedA = 1;', none, none, [/\bzed[ -]?[a-z]\b/i]).length >= 1);
  assert.deepEqual(problems('a.ts', 'const fooBar = quux;', names), []);
  // code is not prose, and the copied code's own words pass
  assert.deepEqual(problems('a.ts', `const ${short} = 1; export { ${short} };`, none), []);
  for (const [f, t] of Object.entries(coreFiles())) assert.deepEqual(problems(f, t as string, none), []);
  // the name of a private picture
  assert.equal(problems('a.md', `see s-${'form'}-${'0001'}-scan.png`, none).length, 1);
  assert.equal(problems(`tests/s-${'form'}-${'0001'}.json`, '{}', none).length, 1);
});

test('the lists of names and numbers are read only where they are said to be, and must be there', () => {
  const run = (env: Record<string, string>): number | null => spawnSync(process.execPath, [join(ROOT, 'scripts/check-public.mjs')], { env: { ...process.env, CHECK_PUBLIC_LISTS: '', ...env } }).status;
  assert.equal(run({}), 0);
  assert.notEqual(run({ CHECK_PUBLIC_LISTS: join(ROOT, 'nowhere') }), 0);
  const dir = mkdtempSync(join(tmpdir(), 'lists-'));
  try {
    const lists = (words: string[], numbers: string[]): number | null => {
      writeFileSync(join(dir, 'denied-words.json'), JSON.stringify(words)); writeFileSync(join(dir, 'denied-numbers.json'), JSON.stringify(numbers)); writeFileSync(join(dir, 'denied-patterns.json'), JSON.stringify(['no such words here'.split(' ').join('_')]));
      return run({ CHECK_PUBLIC_LISTS: dir });
    };
    assert.notEqual(lists([], []), 0, 'empty lists check nothing');
    assert.equal(lists([hash('nowordofthisrepo'.repeat(2))], [hash(['0', '987654'].join('.'))]), 0);
    assert.notEqual(lists([hash('changelog')], [hash(['0', '987654'].join('.'))]), 0);
    assert.ok(check(ROOT, { words: new Set([hash('changelog')]), numbers: new Set(), patterns: [] }).bad.length > 0);
  } finally { rmSync(dir, { recursive: true }); }
});

test('evidence that does not say where it comes from fails', () => {
  assert.deepEqual(unprovenEvidence("const EVIDENCE = { a: 'Synthetic: x', b: 'Arithmetic: y', c: 'Server limit: z', d: 'Definition: w' };"), []);
  assert.equal(unprovenEvidence("const EVIDENCE = { a: 'The set reaches it', b: 'Share of it. Synthetic', c: f() };").length, 3);
});

test('the lib names its own version and core commit', () => {
  const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(LIB, `hds-chart-prep@${version}+core.${readLock().commit.slice(0, 7)}`);
});

privateTest('the template agrees with the copied code', () => {
  assert.deepEqual([FC_35X6.id, FC_35X6.cols, FC_35X6.rows], [TEMPLATE, COLS, ROWS]);
  const g = gridOf(FIXTURES[0]);
  assert.equal(hLines(FC_35X6, ROWS), g.mesh.length);
  // the day-7 label's band is what the copied crop leaves out
  const [band] = FC_35X6.furniture;
  const q = inset(cellQuad(g, 1, band.col, 'description'), 0.07, 0.035, 0.94, band.y[0]); const s = side(q);
  assert.deepEqual(descriptionCrop(g, 1, band.col, 40), cropQuad(g.page, q, 40, Math.max(8, Math.round(40 * s.h / s.w))));
});

privateTest('locate is the copied search; an unknown template is never guessed', () => {
  assert.deepEqual(locate(work(FIXTURES[0])), findGrid(work(FIXTURES[0])));
  assert.throws(() => locate(work(FIXTURES[0]), { template: { ...FC_35X6, id: 'other' } }), UnknownTemplate);
});

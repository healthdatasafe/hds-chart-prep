/**
 * Fills tests/private (ignored by git) with the private test files: pictures, their truth, golden meshes.
 *   node scripts/fixtures.mjs <folder> [<folder>...]
 * The first folder holds MANIFEST.json, { files: { path: sha256 } }; each file is taken from the first folder that has it, and checked.
 * Without them the tests that need them are skipped, and say so.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PRIVATE } from './check-public.mjs';

const from = process.argv.slice(2);
if (from.length === 0) throw new Error('node scripts/fixtures.mjs <folder> [<folder>...]');
const to = join(import.meta.dirname, '..', PRIVATE);
const manifest = readFileSync(join(from[0], 'MANIFEST.json'));
const files = Object.entries(JSON.parse(manifest).files);
for (const [path, sha] of files) {
  if (path.split(/[\\/]/).includes('..')) throw new Error(`${path}: out of the folder`);
  const folder = from.find((d) => existsSync(join(d, path)));
  if (folder === undefined) throw new Error(`${path} is in none of the folders`);
  const bytes = readFileSync(join(folder, path));
  if (createHash('sha256').update(bytes).digest('hex') !== sha) throw new Error(`${path} is not the listed file`);
  mkdirSync(dirname(join(to, path)), { recursive: true });
  writeFileSync(join(to, path), bytes);
}
writeFileSync(join(to, 'MANIFEST.json'), manifest);
console.log(`${files.length} files in ${PRIVATE}`);

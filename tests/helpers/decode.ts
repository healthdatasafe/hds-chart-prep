/** The private pictures, decoded, by number: their file names are in tests/private/MANIFEST.json only. JPEG there and back. */
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { findGrid } from '../../src/core/grid.ts';
import type { Grid } from '../../src/core/grid.ts';
import { shrink } from '../../src/core/raster.ts';
import type { Raster } from '../../src/core/raster.ts';

export const FIXTURES = [1, 2, 3, 4, 5].map((n) => `picture ${n}`);
/** A drawing and a scan, flat; the others are photographs. */
export const FLAT = FIXTURES.slice(0, 2);
const PRIVATE = join(import.meta.dirname, '../private');
const MANIFEST = join(PRIVATE, 'MANIFEST.json');
const FILES = existsSync(MANIFEST) ? Object.keys((JSON.parse(readFileSync(MANIFEST, 'utf8')) as { files: object }).files) : [];
const PICTURES = FILES.filter((f) => /\.(?:png|jpg)$/.test(f)).sort();
/** Whether the private files are here (scripts/fixtures.mjs). */
export const HAVE = PICTURES.length === FIXTURES.length && FILES.every((f) => existsSync(join(PRIVATE, f)));
/** A test that needs them: skipped without. */
export function privateTest (name: string, fn: () => void | Promise<void>): void {
  test(name, { skip: HAVE ? false : 'the private pictures are not here (npm run fixtures)' }, fn);
}
export const fixturePath = (name: string): string => join(PRIVATE, PICTURES[FIXTURES.indexOf(name)]);
export const isPng = (name: string): boolean => fixturePath(name).endsWith('.png');
export const truthPath = (name: string): string => fixturePath(name).replace(/\.\w+$/, '.cells.json');
export const goldenPath = (name: string): string => join(PRIVATE, 'golden', basename(truthPath(name)).replace('.cells.', '.mesh.'));

export interface TruthCell { row: number; column: number; bbox: [number, number, number, number]; sticker: { colour: string; baby?: boolean } | null }

const once = <T>(f: (name: string) => T): ((name: string) => T) => { const seen = new Map<string, T>(); return (name) => { if (!seen.has(name)) seen.set(name, f(name)); return seen.get(name) as T; }; };

export const fixture = once((name): Raster => {
  const buf = readFileSync(fixturePath(name));
  if (isPng(name)) { const p = PNG.sync.read(buf); return { width: p.width, height: p.height, channels: 4, data: new Uint8Array(p.data) }; }
  const d = jpeg.decode(buf, { useTArray: true, maxMemoryUsageInMB: 2048 });
  return { width: d.width, height: d.height, channels: 4, data: d.data };
});
export const work = once((name): Raster => shrink(fixture(name), 1700).image);
export const gridOf = once((name): Grid => {
  const g = findGrid(work(name));
  if ('refused' in g) throw new Error(`${name}: ${g.detail}`);
  return g;
});
export const truthOf = once((name): TruthCell[] => JSON.parse(readFileSync(truthPath(name), 'utf8')) as TruthCell[]);

/** RGBA there and back through JPEG at 0.9, as a host would encode it. */
export function jpegRound (r: Raster, quality = 90): Raster {
  const d = jpeg.decode(jpeg.encode({ width: r.width, height: r.height, data: r.data }, quality).data, { useTArray: true });
  return { width: d.width, height: d.height, channels: 4, data: d.data };
}

export const stickerName = (s: { colour: string; baby?: boolean } | null | undefined): string => (s === null || s === undefined ? 'none' : s.colour + (s.baby === true ? '+baby' : ''));

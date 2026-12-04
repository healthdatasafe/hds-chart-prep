/** Payloads as a server receives them: malformed ones are refused, never a crash, never an allocation they ask for. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { rotate } from '../src/core/raster.ts';
import { MeshMismatch, checkLattice, checkMesh, gridFromLattice, gridFromMesh, locate, meshAgrees, meshDistance, meshJson, reprocess } from '../src/index.ts';
import type { Grid, MeshPayload, ReprocessedPayload } from '../src/index.ts';
import { SHA, complete, latticeSays } from './helpers/compare.ts';
import { drawChart } from './helpers/draw-chart.ts';

const { image } = drawChart({ width: 1700 });
const mesh = meshJson(locate(image) as Grid, { width: image.width, height: image.height });
const done = reprocess(image, mesh);
type Any = Record<string, any>;
const copy = (p: unknown): Any => JSON.parse(JSON.stringify(p));

const BAD: Array<[string, (p: Any) => unknown]> = [
  ['not an object', () => 7], ['null', () => null], ['a list', () => []], ['a text', () => 'mesh'], ['empty', () => ({})],
  ['no lib', (p) => ({ ...p, lib: undefined })], ['lib a number', (p) => ({ ...p, lib: 3 })], ['lib without a version', (p) => ({ ...p, lib: 'hds-chart-prep' })], ['lib a sentence', (p) => ({ ...p, lib: 'my lib@1 for her' })],
  ['lib an address', (p) => ({ ...p, lib: 'https://x@1.0.0' })], ['lib long', (p) => ({ ...p, lib: `lib@1.${'0'.repeat(80)}` })], ['lib with a line end', (p) => ({ ...p, lib: 'hds-chart-prep@0.1.0\n' })], ['lib a list', (p) => ({ ...p, lib: ['hds-chart-prep@0.1.0'] })],
  ['a field too many', (p) => ({ ...p, note: 1 })], ['a field too many, undefined or not', (p) => ({ ...p, constructor: 1 })], ['a field too many in the picture', (p) => ({ ...p, picture: { ...p.picture, device: 'x' } })],
  ['v', (p) => ({ ...p, v: 2 })], ['v 2 with a field more', (p) => ({ ...p, v: 2, more: {} })], ['v a text', (p) => ({ ...p, v: '1' })], ['no v', (p) => ({ ...p, v: undefined })], ['kind', (p) => ({ ...p, kind: 'other' })],
  ['unknown template', (p) => ({ ...p, template: 'other' })], ['a template of the prototype', (p) => ({ ...p, template: 'constructor' })], ['no template', (p) => ({ ...p, template: undefined })],
  ['a billion columns', (p) => ({ ...p, cols: 1e9 })], ['40 columns', (p) => ({ ...p, cols: 40 })], ['13 columns', (p) => ({ ...p, cols: 13 })], ['99 columns', (p) => ({ ...p, cols: 99 })], ['half a column', (p) => ({ ...p, cols: 34.5 })],
  ['columns as text', (p) => ({ ...p, cols: '35' })], ['no row', (p) => ({ ...p, rows: 0 })], ['7 rows', (p) => ({ ...p, rows: 7 })], ['negative rows', (p) => ({ ...p, rows: -1 })],
  ['quality NaN', (p) => ({ ...p, quality: NaN })], ['quality 2', (p) => ({ ...p, quality: 2 })], ['no picture', (p) => ({ ...p, picture: undefined })], ['picture null', (p) => ({ ...p, picture: null })],
  ['picture without size', (p) => ({ ...p, picture: {} })], ['a huge picture', (p) => ({ ...p, picture: { width: 1e12, height: 1 } })], ['sha256 a number', (p) => ({ ...p, picture: { ...p.picture, sha256: 4 } })], ['sha256 short', (p) => ({ ...p, picture: { ...p.picture, sha256: 'ab12' } })], ['sha256 empty', (p) => ({ ...p, picture: { ...p.picture, sha256: '' } })]
];
const BAD_MESH: typeof BAD = [
  ['turns 7', (p) => ({ ...p, turns: 7 })], ['turns text', (p) => ({ ...p, turns: '1' })], ['angle Infinity', (p) => ({ ...p, preRotationDeg: Infinity })], ['no nodes', (p) => ({ ...p, nodes: undefined })],
  ['nodes empty', (p) => ({ ...p, nodes: [] })], ['a line short', (p) => ({ ...p, nodes: p.nodes.slice(1) })], ['a line of numbers', (p) => ({ ...p, nodes: p.nodes.map(() => 3) })], ['a node short', (p) => { p.nodes[3].pop(); return p; }],
  ['a node as text', (p) => { p.nodes[2][4] = ['0.1', '0.2']; return p; }], ['a node far out', (p) => { p.nodes[2][4] = [9, 0.5]; return p; }], ['a node null', (p) => { p.nodes[2][4] = null; return p; }], ['a node of three', (p) => { p.nodes[2][4] = [0.1, 0.1, 0.1]; return p; }],
  ['no support', (p) => ({ ...p, lineSupport: undefined })], ['support short', (p) => ({ ...p, lineSupport: [1] })], ['work missing', (p) => ({ ...p, work: undefined })],
  ...[0, 2, 4, 5, 7, 9, 6.5, '6', null, [6]].map((o): [string, (p: Any) => unknown] => [`orientation ${JSON.stringify(o)}`, (p) => ({ ...p, picture: { ...p.picture, exifOrientation: o } })]),
  ...[undefined, 'Canvas', 'sharp', '', 1, null, ['canvas']].map((d): [string, (p: Any) => unknown] => [`decoder ${JSON.stringify(d)}`, (p) => ({ ...p, work: { ...p.work, decoder: d } })]),
  ['a field too many in the work raster', (p) => ({ ...p, work: { ...p.work, sha256: SHA } })], ['a work raster of half a pixel', (p) => ({ ...p, work: { ...p.work, width: 10.5 } })]
];
const BAD_LATTICE: typeof BAD = [
  ['no lattice', (p) => ({ ...p, lattice: undefined })], ['lattice null', (p) => ({ ...p, lattice: null })], ['no xs', (p) => ({ ...p, lattice: { ys: p.lattice.ys } })], ['xs short', (p) => ({ ...p, lattice: { ...p.lattice, xs: p.lattice.xs.slice(1) } })],
  ['xs falling', (p) => ({ ...p, lattice: { ...p.lattice, xs: [...p.lattice.xs].reverse() } })], ['xs out', (p) => { p.lattice.xs[35] = 3; return p; }], ['ys text', (p) => { p.lattice.ys[2] = '0.2'; return p; }],
  ['no original', (p) => ({ ...p, original: undefined })], ['a bad original', (p) => ({ ...p, original: { ...p.original, turns: 9 } })], ['an original of fewer columns', (p) => ({ ...p, original: { ...p.original, cols: 34 } })], ['pxPerColumn text', (p) => ({ ...p, pxPerColumn: 'x' })],
  ['an orientation on the reprocessed picture', (p) => ({ ...p, picture: { ...p.picture, exifOrientation: 1 } })], ['a field too many in the lattice', (p) => ({ ...p, lattice: { ...p.lattice, zs: [] } })], ['a field too many in the original', (p) => ({ ...p, original: { ...p.original, cells: [] } })], ['the original of another version', (p) => ({ ...p, original: { ...p.original, v: 2 } })]
];

test('malformed meshes: a mismatch, or MeshMismatch', () => {
  for (const [name, bad] of [...BAD, ...BAD_MESH]) {
    const p = bad(copy(mesh)) as MeshPayload;
    assert.equal(checkMesh(p, image), 'mismatch', name);
    assert.throws(() => gridFromMesh(p, image), MeshMismatch, name);
    assert.throws(() => reprocess(image, (p ?? {}) as MeshPayload), MeshMismatch, name);
    assert.equal(meshDistance(mesh, p), null, name);
  }
  assert.equal(checkMesh(mesh, image), 'same');
});

test('what version 1 allows', () => {
  for (const o of [1, 3, 6, 8]) assert.equal(checkMesh({ ...mesh, picture: { ...mesh.picture, exifOrientation: o } }, image), 'same', `${o}`);
  for (const decoder of ['canvas', 'jpeg-js', 'pngjs', 'other'] as const) assert.equal(checkMesh({ ...mesh, work: { ...mesh.work, decoder } }, image), 'same', decoder);
  // another version of the library, with the same version of the payload
  for (const lib of ['hds-chart-prep@0.0.1', 'hds-chart-prep@3.2.1-rc.1+core.abc1234', 'other@9']) assert.deepEqual([checkMesh({ ...mesh, lib }, image), latticeSays({ ...done.payload, lib }, done.image)], ['same', 'ok'], lib);
  assert.ok(Object.hasOwn(copy(mesh), 'lib') && checkMesh(copy(mesh) as MeshPayload, image) === 'same');
});

test('malformed lattices: a mismatch, or MeshMismatch', () => {
  for (const [name, bad] of [...BAD, ...BAD_LATTICE]) {
    const p = bad(copy(complete(done.payload))) as ReprocessedPayload;
    assert.equal(checkLattice(p, done.image, { sha256: SHA }), 'mismatch', name);
    assert.throws(() => gridFromLattice(p, done.image), MeshMismatch, name);
  }
  assert.equal(latticeSays(done.payload, done.image), 'ok');
});

const OTHER = SHA.replace('a', 'b');
test('the file of a lattice: both sides must know it, and it must be the same', () => {
  const p = complete(done.payload);
  assert.equal(checkLattice({ ...p, picture: { ...p.picture, sha256: SHA.toUpperCase() } }, done.image, { sha256: SHA }), 'ok');
  assert.equal(checkLattice(p, done.image, { sha256: OTHER }), 'mismatch');
  // as reprocess gives it, before the host has written the sha256
  assert.equal(checkLattice(done.payload, done.image, { sha256: SHA }), 'mismatch');
  // a caller that does not say what it received
  for (const file of [undefined, null, {}, { sha256: undefined }, { sha256: '' }, { sha256: 4 }, { sha256: 'ab12' }]) assert.equal(checkLattice(p, done.image, file as { sha256: string }), 'mismatch', JSON.stringify(file));
  for (const file of [undefined, {}]) assert.equal(checkLattice(done.payload, done.image, file as { sha256: string }), 'mismatch');
});

test('a lattice on another file of the same size: refused for the file, whatever print is under it', () => {
  const sum = (r: typeof done.image): string => createHash('sha256').update(r.data).digest('hex');
  const p = { ...done.payload, picture: { ...done.payload.picture, sha256: sum(done.image) } };
  assert.equal(checkLattice(p, done.image, { sha256: sum(done.image) }), 'ok');
  const foreign = reprocess(drawChart({ width: 1700, seed: 3 }).image, mesh).image;
  // the print alone lets the other chart pass
  assert.equal(latticeSays(done.payload, foreign), 'ok');
  for (const page of [foreign, rotate(done.image, 2)]) assert.equal(checkLattice(p, page, { sha256: sum(page) }), 'mismatch');
});

test('the file of a mesh: needed as soon as one side has it', () => {
  const p = { ...mesh, picture: { ...mesh.picture, sha256: SHA } };
  assert.deepEqual([checkMesh(p, image, { sha256: SHA.toUpperCase() }), checkMesh(p, image, { sha256: OTHER }), checkMesh(p, image), checkMesh(p, image, {})], ['same', 'mismatch', 'mismatch', 'mismatch']);
  assert.deepEqual([checkMesh(mesh, image), checkMesh(mesh, image, { sha256: SHA })], ['same', 'mismatch']);
  // what only needs the geometry does not ask
  assert.equal(gridFromMesh(p, image).cols, 35);
  assert.equal(reprocess(image, p).payload.original.picture.sha256, SHA);
});

test('the support of each line goes with the mesh', () => {
  const g = locate(image) as Grid;
  assert.deepEqual(gridFromMesh(mesh, image).lineSupport, g.lineSupport.map((v) => Math.round(v * 1000) / 1000));
  assert.deepEqual(gridFromLattice(done.payload, done.image).lineSupport, mesh.lineSupport);
  // each line its own
  const own = { ...mesh, lineSupport: mesh.lineSupport.map((_, i) => i / 100) };
  assert.deepEqual([gridFromMesh(own, image).lineSupport, gridFromLattice(reprocess(image, own).payload, done.image).lineSupport], [own.lineSupport, own.lineSupport]);
});

test('a few nodes far off: the limits, each on its own', () => {
  const pitch = (mesh.nodes[3][1][0] - mesh.nodes[3][0][0]); const n = mesh.nodes.length * 36;
  /** `k` nodes moved by `by` columns. */
  const off = (k: number, by: number): MeshPayload => { let i = 0; return { ...mesh, nodes: mesh.nodes.map((row) => row.map(([x, y]) => [x + (i++ % Math.floor(n / k) === 0 && i <= k * Math.floor(n / k) ? by * pitch : 0), y] as [number, number])) }; };
  const few = meshDistance(mesh, off(Math.ceil(n * 0.02), 0.4)); const many = meshDistance(mesh, off(Math.ceil(n * 0.1), 0.4));
  assert.ok(few !== null && few.p95 < 0.01 && Math.abs(few.max - 0.4) < 0.02, JSON.stringify(few));
  assert.ok(many !== null && Math.abs(many.p95 - 0.4) < 0.02, JSON.stringify(many));
  const same = (m: unknown): boolean => meshAgrees(mesh, m as MeshPayload);
  assert.deepEqual([same(mesh), same(off(8, 0.4)), same(off(8, 0.6)), same(off(60, 0.2)), same(off(60, 0.3)), same(null)], [true, true, false, true, false, false]);
});

test('the distance between two meshes of a picture, in columns', () => {
  assert.deepEqual(meshDistance(mesh, copy(mesh) as MeshPayload), { p95: 0, max: 0, dx: 0, dy: 0 });
  const pitch = (mesh.nodes[3][1][0] - mesh.nodes[3][0][0]);
  const off = { ...mesh, nodes: mesh.nodes.map((row) => row.map(([x, y]) => [x - pitch, y] as [number, number])) };
  const d = meshDistance(mesh, off);
  assert.ok(d !== null && Math.abs(d.p95 - 1) < 0.05 && Math.abs(d.dx + 1) < 0.05 && Math.abs(d.dy) < 0.01);
  assert.equal(meshDistance(mesh, { ...mesh, cols: 34, lineSupport: mesh.lineSupport.slice(1), nodes: mesh.nodes.map((r) => r.slice(1)) }), null);
});

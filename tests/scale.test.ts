/** The reprocessed picture's resolution: no column and no line with fewer pixels than in the original, anywhere on the grid. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Pt, Raster } from '../src/core/raster.ts';
import { CHECK_CODES, MESSAGE_CODES, PAYLOAD_KINDS, locate, meshJson, reprocess, runCheck, validLattice, validMesh } from '../src/index.ts';
import type { MeshPayload, ReprocessedPayload } from '../src/index.ts';
import { en } from '../src/messages/en.ts';
import { fr } from '../src/messages/fr.ts';
import { ptBR } from '../src/messages/pt-BR.ts';
import { quantile } from '../src/rectify.ts';
import { latticeSays, offsets, pixels } from './helpers/compare.ts';
import { inPerspective } from './helpers/degrade.ts';
import { FIXTURES, fixture, privateTest } from './helpers/decode.ts';
import { drawChart } from './helpers/draw-chart.ts';

/** Reprocessed over original, pixels per column along every line and per line height across every column: the least of each. */
function ratios (mesh: MeshPayload, r: { image: Raster; payload: ReprocessedPayload }): { column: number; line: number } {
  const n = pixels(mesh); const { xs, ys } = r.payload.lattice; const W = r.image.width; const H = r.image.height;
  let column = Infinity; let line = Infinity;
  n.forEach((row, i) => row.forEach((p, c) => {
    if (c > 0) column = Math.min(column, (xs[c] - xs[c - 1]) * W / Math.hypot(p[0] - row[c - 1][0], p[1] - row[c - 1][1]));
    if (i > 0) line = Math.min(line, (ys[i] - ys[i - 1]) * H / Math.hypot(p[0] - n[i - 1][c][0], p[1] - n[i - 1][c][1]));
  }));
  return { column, line };
}

const drawn = drawChart();

test('quantile: the median at 0.5, the ends at 0 and 1', () => {
  assert.deepEqual([quantile([4, 1, 3, 2], 0.5), quantile([5, 1, 3], 0.5), quantile([4, 1, 3, 2], 0), quantile([4, 1, 3, 2], 1), quantile([0, 10], 0.95)], [2.5, 3, 1, 4, 9.5]);
});

test('in perspective: no column and no line downsampled by default, some with the median', () => {
  // the search places a drawn chart up to about this much perspective
  for (const far of [0.85, 0.9]) {
    const picture = inPerspective(drawn.image, far);
    const { mesh, report } = runCheck(picture, { budgetMs: 0, cells: 'none' });
    assert.ok(mesh !== undefined, `${far}: ${report.verdict}`);
    const safe = reprocess(picture, mesh);
    const r = ratios(mesh, safe);
    assert.equal(safe.capped, 1);
    // the nodes are found to a fraction of a pixel: a hair under 1 is that, not a smaller column
    assert.ok(r.column >= 0.995 && r.line >= 0.995, `${far}: ${JSON.stringify(r)}`);
    const median = ratios(mesh, reprocess(picture, mesh, { scale: 'median' }));
    assert.ok(median.column < 0.97, `${far}: median ${median.column}`);
    const p95 = reprocess(picture, mesh, { scale: 0.95 });
    assert.ok(p95.payload.pxPerColumn <= safe.payload.pxPerColumn && p95.payload.pxPerColumn > reprocess(picture, mesh, { scale: 'median' }).payload.pxPerColumn);
    // the larger picture is still the chart's: upright, its lattice where the print is
    assert.equal(latticeSays(safe.payload, safe.image), 'ok');
    const again = locate(safe.image);
    assert.ok(!('refused' in again) && again.turns === 0, `${far}`);
    const off = offsets(pixels(meshJson(again, safe.image)), safe.payload.lattice.ys.map((y) => safe.payload.lattice.xs.map((x): Pt => [x * safe.image.width, y * safe.image.height])));
    assert.ok(Math.max(...off) < 0.5, `${far}: ${Math.max(...off)}`);
  }
});

test('the cap: maxSide bites and says by how much; a bad scale is refused', () => {
  const { mesh } = runCheck(drawn.image, { budgetMs: 0, cells: 'none' });
  assert.ok(mesh !== undefined);
  const small = reprocess(drawn.image, mesh, { maxSide: 1000 });
  assert.ok(small.capped < 1 && Math.max(small.image.width, small.image.height) <= 1000);
  assert.equal(latticeSays(small.payload, small.image), 'ok');
  for (const scale of [-0.1, 1.5, Number.NaN, 'mean']) assert.throws(() => reprocess(drawn.image, mesh, { scale: scale as never }), RangeError);
});

privateTest('the private pictures: no column and no line downsampled', () => {
  for (const name of FIXTURES) {
    const full = fixture(name);
    const { mesh } = runCheck(full, { budgetMs: 0, cells: 'none' });
    assert.ok(mesh !== undefined, name);
    const made = reprocess(full, mesh);
    const r = ratios(mesh, made);
    if (made.capped === 1) assert.ok(r.column >= 0.995 && r.line >= 0.995, `${name}: ${JSON.stringify(r)}`);
    else assert.ok(r.column >= made.capped * 0.995, `${name}: capped ${made.capped}, ${JSON.stringify(r)}`);
  }
});

test('the codes, as lists: every check of a report, every text, both payloads', () => {
  const { report, mesh } = runCheck(drawn.image, { budgetMs: 0, cells: 'none' });
  assert.deepEqual([...new Set(report.checks.map((c) => c.code))], [...CHECK_CODES]);
  for (const m of [en, fr, ptBR]) assert.deepEqual(Object.keys(m.texts).sort(), [...MESSAGE_CODES].sort());
  assert.ok(mesh !== undefined);
  const done = reprocess(drawn.image, mesh).payload;
  assert.deepEqual([mesh.kind, done.kind], [...PAYLOAD_KINDS]);
  assert.deepEqual([validMesh(mesh), validLattice(done), validMesh(done), validLattice(mesh), validMesh({ ...mesh, v: 2 })], [true, true, false, false, false]);
  assert.ok(Object.isFrozen(CHECK_CODES) && Object.isFrozen(MESSAGE_CODES) && Object.isFrozen(PAYLOAD_KINDS));
});

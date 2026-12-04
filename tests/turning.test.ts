import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findGrid } from '../src/core/grid.ts';
import { rotate } from '../src/core/raster.ts';
import type { Pt, Raster } from '../src/core/raster.ts';
import type { Grid, GridRefusal } from '../src/core/grid.ts';
import { cutByEdge, searchRotated } from '../src/check.ts';
import { thresholdsWith } from '../src/thresholds.ts';
import { meshJson, rectify, runCheck, skewOf } from '../src/index.ts';
import { estimateAngle, preRotate } from '../src/orient.ts';
import { blank } from './helpers/degrade.ts';
import { drawChart } from './helpers/draw-chart.ts';
import { offsets, p95, pixels, rotated } from './helpers/compare.ts';
import { fixture, FIXTURES, gridOf, jpegRound, privateTest, work } from './helpers/decode.ts';

/** Pre-rotation angles per fixture: inside and outside what the plain search bears. */
const ANGLES = [-45, -20, 15, 25, 35];

for (const name of FIXTURES) {
  privateTest(`quarter turns, the same grid: ${name}`, () => {
    const w = work(name); const gold = pixels(meshJson(gridOf(name), w));
    for (const t of [1, 2, 3] as const) {
      const g = findGrid(rotate(w, t));
      assert.ok(!('refused' in g));
      assert.deepEqual([g.turns, g.rows, g.cols], [(4 - t) % 4, gridOf(name).rows, gridOf(name).cols]);
      const pic = rotate(w, t); const map = ([x, y]: Pt): Pt => [[x, y], [w.height - y, x], [w.width - x, w.height - y], [y, w.width - x]][t] as Pt;
      assert.ok(Math.max(...offsets(pixels(meshJson(g, pic)), gold.map((row) => row.map(map)))) <= 0.02);
      assert.ok(Math.abs(skewOf(g).tilt) < 3);
    }
  });

  privateTest(`any other angle: ${name}`, () => {
    const full = fixture(name); const gold = pixels(meshJson(gridOf(name), full));
    for (const deg of ANGLES) {
      const { image } = preRotate(full, deg); const t0 = performance.now();
      const { report, mesh, cells } = runCheck(image, { budgetMs: 0 });
      console.log(`${name} at ${deg}: ${report.orientation.via ?? report.orientation.state}, ${(performance.now() - t0).toFixed(0)} ms, search ${report.ms.grid?.toFixed(0)} ms`);
      assert.ok(mesh !== undefined, `${deg}: ${JSON.stringify(report.messages)}`);
      assert.equal(report.orientation.via, 'pre-rotation');
      const off = offsets(pixels(mesh), rotated(gold, full.width, full.height, image.width, image.height, deg));
      assert.ok(p95(off) <= 0.25 && Math.max(...off) <= 0.5, `${deg}: p95 ${p95(off)}, max ${Math.max(...off)}`);
      const tilted = report.checks.find((c) => c.code === 'tilted'); const turned = ((deg + 45) % 90 + 90) % 90 - 45;
      assert.ok(tilted?.level === 'info' && Math.abs((tilted.value as number) - Math.abs(turned)) < 4, `${deg}: ${tilted?.value}`);
      assert.deepEqual([report.checks.find((c) => c.code === 'blurred')?.level, cells?.prefill], ['skipped', 'off-rotated']);
    }
  });

  privateTest(`turning never touches what the plain search locates: ${name}`, () => {
    const on = runCheck(work(name), { budgetMs: 0, cells: 'none' }); const off = runCheck(work(name), { budgetMs: 0, cells: 'none', autoRotate: false });
    assert.deepEqual(on.mesh, off.mesh);
    // no estimate: the second path was not entered
    assert.deepEqual(on.report.orientation, { state: 'proven', via: 'plain' });
  });

  privateTest(`straight after rectify: ${name}`, () => {
    const r = rectify(gridOf(name));
    const g = findGrid(jpegRound(r.image));
    assert.ok(!('refused' in g));
    const s = skewOf(g);
    assert.ok(s.h <= 0.5 && s.v <= 0.1 && g.turns === 0, `h ${s.h} v ${s.v}`);
    assert.deepEqual([r.xs.length, r.ys.length], [g.cols + 3, g.rows * 2 + 4]);
  });
}

/** A grid of `cols` columns on `page`, its first line at `x0`, columns `pitch` wide; `lean`: how far the first line moves from top to bottom. */
function madeUp (page: Raster, cols: number, x0: number, pitch: number, y0: number, lean = 0): Grid {
  const mesh = Array.from({ length: 14 }, (_, r) => Array.from({ length: cols + 1 }, (_, c): Pt => [x0 + c * pitch + lean * r / 13, y0 + r * 20]));
  return { template: 'fc-35x6', turns: 0, page, mesh, cols, rows: 6, quality: 1, lineSupport: new Array(cols + 1).fill(1) as number[] };
}

test('a grid found on a rotated copy, short of columns, needs room on its left in the picture itself', () => {
  // no rotation at all, on a canvas 100 px wider on each side than the picture
  const page = blank(1200, 800); const pose = { preRotationDeg: 0, source: { width: 1000, height: 600 }, rotated: { width: 1200, height: 800 } };
  const at = (room: number, cols = 28, lean = 0): string => { const r = cutByEdge(madeUp(page, cols, 100 + room * 20, 20, 200, lean), pose, 35); return r === null ? 'kept' : `${r.refused} ${r.side}`; };
  assert.deepEqual([0.02, 0.1, 0.3, 0.55, 0.65, 1, 3].map((r) => at(r)), [...new Array(4).fill('partial-grid left'), ...new Array(3).fill('kept')]);
  // every node of the first line must have it
  assert.deepEqual([at(0.1, 28, 60), at(3, 28, -58), at(3, 28, -40)], ['partial-grid left', 'partial-grid left', 'kept']);
  // a whole chart is not cut
  assert.equal(at(0.02, 35), 'kept');
  // the side is the picture's
  assert.equal(cutByEdge({ ...madeUp(page, 28, 102, 20, 200), turns: 2 }, pose, 35)?.side, 'right');
});

test('the search on rotated copies refuses such a grid, and keeps one with room', () => {
  const picture = preRotate(drawChart({ width: 1300 }).image, 15).image; const plain: GridRefusal = { refused: 'no-grid', detail: 'plain' };
  const run = (x0: (r: Raster) => number): ReturnType<typeof searchRotated> => searchRotated(picture, plain, (r) => madeUp(r, 28, x0(r), 12, 0.45 * r.height), 35, thresholdsWith(), () => true);
  // the copy's left edge is a white corner, not the picture
  const cut = run(() => 4);
  assert.ok('refused' in cut.located && cut.located.refused === 'partial-grid' && /left edge/.test(cut.located.detail), JSON.stringify(cut.located).slice(0, 200));
  const kept = run((r) => 0.4 * r.width);
  assert.ok(!('refused' in kept.located) && kept.located.cols === 28);
});

test('an unproven turn gives nothing to turn by', () => {
  // ruled lines at an angle, no chart
  const ruled = blank(1000, 800);
  for (let y = 0; y < 800; y += 40) ruled.data.fill(0, y * 4000, (y + 2) * 4000);
  const r = runCheck(preRotate(ruled, 20).image, { budgetMs: 0, preview: {} });
  assert.deepEqual([r.report.verdict, r.report.orientation.state, r.mesh, r.cells, r.preview, r.report.turns], ['block', 'not-proven', undefined, undefined, undefined, undefined]);
  // the estimate leans towards 0, by several degrees on thin lines
  assert.ok(r.report.orientation.estimateDeg !== undefined && r.report.orientation.estimateDeg > 10 && r.report.orientation.estimateDeg < 21);
  assert.equal(estimateAngle(blank(400, 300)), null);
});

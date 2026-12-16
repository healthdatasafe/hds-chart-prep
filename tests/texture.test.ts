/**
 * The copied finder's latest checks: a picture of texture (no ruling) is no grid, quickly, never a cut; rows hidden under a sheet
 * inside the picture are said apart from rows past its edge; a cut on the right seen at a strong slant is named on the right.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findGrid } from '../src/core/grid.ts';
import type { Raster } from '../src/core/raster.ts';
import { engineOf } from '../src/engine.ts';
import { runCheck } from '../src/index.ts';
import type { Check, CheckCode, QualityReport } from '../src/index.ts';
import { FC_35X6 } from '../src/template.ts';
import { blank, inPerspective } from './helpers/degrade.ts';
import { drawChart } from './helpers/draw-chart.ts';

const of = (r: QualityReport, code: CheckCode): Check => r.checks.find((c) => c.code === code) as Check;

const hash = (a: number, b: number, s: number): number => { let q = (a * 73856093) ^ (b * 19349663) ^ (s * 83492791); q = (q ^ (q >>> 13)) * 1274126177; q = (q ^ (q >>> 16)) >>> 0; return q; };
/** Grey cells of `k` pixels, each its own shade; `coarse`: over blocks of four cells' own shade. */
function noise (w: number, h: number, k: number, s: number, coarse: boolean): Raster {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = coarse ? Math.min(255, hash(Math.floor(x / (k * 4)), Math.floor(y / (k * 4)), s + 7) % 160 + hash(Math.floor(x / k), Math.floor(y / k), s) % 96) : hash(Math.floor(x / k), Math.floor(y / k), s) % 256;
      const o = (y * w + x) * 4; data[o] = data[o + 1] = data[o + 2] = v; data[o + 3] = 255;
    }
  }
  return { width: w, height: h, channels: 4, data };
}

test('texture is no grid, never a cut on some side, never a negative count; timed', () => {
  const times: string[] = [];
  for (const [w, h, k, s, coarse] of [[1600, 1100, 4, 0, false], [1600, 1100, 6, 1, false], [1600, 1100, 8, 0, false], [1600, 1100, 10, 1, true], [1100, 1600, 10, 0, false], [1200, 900, 8, 1, false], [1200, 900, 8, 0, true], [1100, 1600, 8, 1, true]] as Array<[number, number, number, number, boolean]>) {
    const what = `${w}x${h}, cells of ${k}${coarse ? ', coarse' : ''}, seed ${s}`;
    const picture = noise(w, h, k, s, coarse);
    const t0 = performance.now();
    const g = findGrid(picture);
    const ms = performance.now() - t0;
    assert.ok('refused' in g, what);
    assert.equal(g.refused, 'no-grid', `${what}: ${g.detail}`);
    assert.equal(g.side, undefined, what);
    assert.doesNotMatch(g.detail, /-\d/, what);
    assert.ok(ms < 6000, `${what}: ${ms.toFixed(0)} ms`);
    times.push(`${what}: ${ms.toFixed(0)} ms`);
    const { report, mesh } = runCheck(picture, { budgetMs: 0, cells: 'none' });
    assert.equal(mesh, undefined, what);
    assert.equal(of(report, 'chart-cut').level, 'pass', what);
  }
  console.log(times.join('\n'));
});

test('texture is refused after two quarter turns, without the face-on search (coarser texture ran it, 0.7 to 1.7 s); a drawn chart is searched as before', () => {
  const runsOf = (picture: Raster): string[] => { const runs: string[] = []; findGrid(picture, { searched: (on, turns) => { runs.push(`${on} ${turns}`); } }); return runs; };
  for (const [w, h, k, s, coarse] of [[1600, 1100, 4, 0, false], [1600, 1100, 8, 0, false], [1200, 900, 8, 1, false], [1200, 900, 8, 0, true], [1100, 1600, 8, 1, true], [2000, 1400, 10, 1, false]] as Array<[number, number, number, number, boolean]>) {
    const what = `${w}x${h}, cells of ${k}${coarse ? ', coarse' : ''}, seed ${s}`;
    assert.deepEqual(runsOf(noise(w, h, k, s, coarse)), ['picture 0', 'picture 1'], what);
  }
  assert.deepEqual(runsOf(drawChart().image), ['picture 0', 'picture 1', 'picture 2', 'picture 3']);
});

test('after the texture exit the check says no chart without chartLike; a refusal with ruled lines still runs it', () => {
  const engine = engineOf(FC_35X6); const own = engine.chartLike; let calls = 0;
  engine.chartLike = (...a) => { calls++; return own(...a); };
  const look = (picture: Raster): QualityReport => { calls = 0; return runCheck(picture, { budgetMs: 0, cells: 'none' }).report; };
  try {
    for (const [w, h, k, s, coarse] of [[1600, 1100, 4, 0, false], [1200, 900, 8, 0, true], [1100, 1600, 8, 1, true]] as Array<[number, number, number, number, boolean]>) {
      const what = `${w}x${h}, cells of ${k}${coarse ? ', coarse' : ''}, seed ${s}`;
      const r = look(noise(w, h, k, s, coarse));
      assert.equal(calls, 0, what);
      assert.deepEqual([r.verdict, r.messages, of(r, 'no-grid').level], ['block', [{ code: 'not-a-chart' }], 'pass'], what);
    }
    assert.deepEqual([look(blank(900, 700)).messages, calls], [[{ code: 'not-a-chart' }], 0]);
    // a ruled page with text along its rules: lines either way, so the whole search and chartLike run
    const ruled = blank(1500, 1100);
    for (let y = 60; y < 1060; y += 44) {
      ruled.data.fill(40, (y * 1500 + 80) * 4, (y * 1500 + 1420) * 4);
      for (let x = 100; x < 1300; x += 14) for (let j = 12; j < 26; j += 4) ruled.data.fill(60, ((y + j) * 1500 + x) * 4, ((y + j) * 1500 + x + 9) * 4);
    }
    const r = look(ruled);
    assert.equal(calls, 1);
    assert.deepEqual([r.verdict, r.messages], ['block', [{ code: 'not-a-chart' }]]);
  } finally {
    engine.chartLike = own;
  }
});

test('rows hidden under a sheet inside the picture: not located, said apart from rows past its edge', () => {
  const { image, nodes } = drawChart();
  const p = nodes[0][1][0] - nodes[0][0][0];
  /** White paper from column `from` to the picture's right edge, from `at` of a column under line `line` to its bottom. */
  const sheet = (line: number, at: number, from: number): Raster => {
    const data = image.data.slice(); const x0 = Math.round(nodes[0][from][0] + 0.2 * p); const y0 = Math.round(nodes[line][0][1] + at * p);
    for (let y = y0; y < image.height; y++) data.fill(255, (y * image.width + x0) * 4, (y + 1) * image.width * 4);
    return { ...image, data };
  };
  for (const [k, at, from] of [[1, 0.3, 10], [2, 0.3, 10], [1, 0.9, 20]] as Array<[number, number, number]>) {
    const what = `${k} rows from column ${from + 1}, ${at}`;
    const picture = sheet(13 - 2 * k, at, from);
    const g = findGrid(picture);
    assert.ok(!('refused' in g), what);
    assert.deepEqual([g.rows, g.covered], [6 - k, k], what);
    const { report } = runCheck(picture, { budgetMs: 0, cells: 'none' });
    const c = of(report, 'rows-covered');
    assert.deepEqual([report.verdict, report.rows, c.level, c.value, c.region], ['warn', 6 - k, 'warn', k, { rows: [7 - k, 6] }], what);
    assert.equal(of(report, 'rows-missing').level, 'pass', what);
    assert.deepEqual(report.messages, [{ code: 'rows-covered' }], what);
  }
  // the whole chart: nothing covered
  const whole = runCheck(image, { budgetMs: 0, cells: 'none' }).report;
  assert.equal(of(whole, 'rows-covered').level, 'pass');
  assert.equal((findGrid(image) as { covered?: number }).covered, undefined);
  // cut at the bottom by the picture's edge: rows missing, as before, nothing covered
  const y1 = Math.round(nodes[11][0][1] + 0.3 * (nodes[12][0][1] - nodes[11][0][1]));
  const cutAtBottom = runCheck({ ...image, height: y1, data: image.data.slice(0, y1 * image.width * 4) }, { budgetMs: 0, cells: 'none' }).report;
  assert.equal(of(cutAtBottom, 'rows-missing').level, 'warn');
  assert.equal(of(cutAtBottom, 'rows-covered').level, 'pass');
});

test('a chart cut on the right at a strong slant is never said cut on its left', () => {
  const { image, nodes } = drawChart();
  const p = nodes[0][1][0] - nodes[0][0][0];
  const crop = (n: number): Raster => {
    const x1 = Math.round(nodes[0][35 - n][0] + 0.25 * p); const out = new Uint8Array(x1 * image.height * 4);
    for (let y = 0; y < image.height; y++) out.set(image.data.subarray(y * image.width * 4, (y * image.width + x1) * 4), y * x1 * 4);
    return { width: x1, height: image.height, channels: 4, data: out };
  };
  for (const n of [3, 5, 10]) {
    const g = findGrid(inPerspective(crop(n), 0.75));
    if (!('refused' in g)) { assert.equal(g.cols, 35 - n, `cut ${n}`); continue; }
    assert.doesNotMatch(g.detail, /^left columns missing/, `cut ${n}: ${g.detail}`);
    if (g.side !== undefined) assert.equal(g.side, 'right', `cut ${n}`);
  }
});

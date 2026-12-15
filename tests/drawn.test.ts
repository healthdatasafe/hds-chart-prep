/** Everything once on a chart drawn here: what is left to run when the private pictures are not there. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rotate, shrink } from '../src/core/raster.ts';
import type { Raster } from '../src/core/raster.ts';
import { gridFromLattice, locate, meshJson, reprocess, runCheck } from '../src/index.ts';
import { searchRotated } from '../src/check.ts';
import { findGrid } from '../src/core/grid.ts';
import type { Grid } from '../src/core/grid.ts';
import { footprintOf } from '../src/geometry.ts';
import { thresholdsWith } from '../src/thresholds.ts';
import { preRotate } from '../src/orient.ts';
import type { QualityReport } from '../src/index.ts';
import { latticeSays, offsets, p95, pixels, rotated } from './helpers/compare.ts';
import { blank, crop } from './helpers/degrade.ts';
import { FIXTURES, HAVE, fixture, gridOf } from './helpers/decode.ts';
import { drawChart, withoutHeader } from './helpers/draw-chart.ts';

const drawn = drawChart(); const { image } = drawn; const work = shrink(image, 1700).image;
const size = { width: image.width, height: image.height };
const look = (r: Raster): QualityReport => runCheck(r, { budgetMs: 0, cells: 'none' }).report;

test('located where it was drawn', () => {
  const g = locate(work);
  assert.ok(!('refused' in g), 'refused' in g ? ('detail' in g ? g.detail : g.refused) : '');
  assert.deepEqual([g.turns, g.cols, g.rows], [0, 35, 6]);
  const off = offsets(pixels(meshJson(g, size)), drawn.nodes);
  assert.ok(p95(off) <= 0.1 && Math.max(...off) <= 0.2, `p95 ${p95(off)} max ${Math.max(...off)}`);
  for (const width of [1300, 1700]) for (const seed of [1, 2]) assert.ok(!('refused' in locate(drawChart({ width, seed }).image)), `${width} ${seed}`);
});

test('verdict ok, the squares that were drawn', () => {
  const { report, cells } = runCheck(image, { budgetMs: 0 });
  assert.deepEqual([report.verdict, report.messages], ['ok', [{ code: 'ok' }]]);
  for (const s of drawn.squares) assert.equal(cells?.cells.find((c) => c.row === s.row && c.col === s.col)?.sticker.colour, s.colour, JSON.stringify(s));
});

test('turned by any angle: the same nodes, upright when reprocessed', () => {
  for (const deg of [0, 90, 180, 270, 10, 25, -35, 45, 75]) {
    const picture = deg % 90 === 0 ? rotate(image, (deg / 90) as 0 | 1 | 2 | 3) : preRotate(image, deg).image;
    const { mesh, report } = runCheck(picture, { budgetMs: 0, cells: 'none' });
    assert.ok(mesh !== undefined, `${deg}: ${JSON.stringify(report.checks.filter((c) => c.detail !== undefined))}`);
    const off = offsets(pixels(mesh), rotated(drawn.nodes, image.width, image.height, picture.width, picture.height, deg));
    assert.ok(Math.max(...off) <= 0.3, `${deg}: ${Math.max(...off)}`);
    const r = reprocess(picture, mesh);
    assert.equal(latticeSays(r.payload, r.image), 'ok');
    const again = locate(r.image);
    assert.ok(!('refused' in again) && again.turns === 0);
    assert.ok(Math.max(...offsets(pixels(meshJson(again, r.image)), pixels(meshJson(gridFromLattice(r.payload, r.image), r.image)))) < 0.3);
  }
});

test('cut: blocked on the left, counted on the right', () => {
  const pitch = drawn.nodes[0][1][0] - drawn.nodes[0][0][0];
  const left = look(crop(image, drawn.nodes[0][3][0] - 0.25 * pitch, 0, image.width, image.height));
  assert.deepEqual([left.verdict, left.messages], ['block', [{ code: 'chart-cut-side', params: { side: 'left' } }]]);
  const right = look(crop(image, 0, 0, drawn.nodes[0][33][0] + 0.25 * pitch, image.height));
  assert.deepEqual([right.verdict, right.cols], ['warn', 33]);
  const upsideDown = look(rotate(crop(image, 0, 0, drawn.nodes[0][33][0] + 0.25 * pitch, image.height), 2));
  assert.deepEqual(upsideDown.messages, [{ code: 'columns-missing', params: { side: 'left' } }]);
});

test('smaller than the picture: the reprocessed picture is averaged, not skipped through', () => {
  // one-pixel stripes: a sample here and there would give black or white, the mean is grey
  const striped = { ...image, data: image.data.map((v, i) => (i % 4 === 3 ? 255 : (i >> 2) % image.width % 2 === 0 ? 0 : 255)) };
  const mesh = meshJson(locate(work) as Parameters<typeof meshJson>[0], size);
  const { image: out } = reprocess(striped, mesh, { maxSide: 1000 });
  const mid = out.data.subarray((out.height >> 1) * out.width * 4 + 200 * 4, (out.height >> 1) * out.width * 4 + 800 * 4).filter((_, i) => i % 4 === 0);
  const spread = Math.max(...mid) - Math.min(...mid);
  assert.ok(spread < 110 && Math.abs(mid.reduce((a, b) => a + b, 0) / mid.length - 127) < 12, `${spread}`);
  // and the lines are where the lattice says: their darkness is centred on it, on a chart of lines alone
  const lines = { ...image, data: image.data.map((v, i) => (i % 4 === 3 ? 255 : image.data[i - i % 4] < 60 && image.data[i - i % 4 + 2] < 60 ? 0 : 255)) };
  for (const maxSide of [1000, 1500]) {
    const r = reprocess(lines, mesh, { maxSide }); const { width: W, height: H } = r.image;
    const y0 = Math.round(r.payload.lattice.ys[1] * H) + 2; const y1 = Math.round(r.payload.lattice.ys[13] * H) - 2;
    const darkness = (x: number): number => { let s = 0; for (let y = y0; y < y1; y++) s += 255 - r.image.data[(y * W + x) * 4]; return s; };
    r.payload.lattice.xs.forEach((u, c) => {
      const at = u * W; let s = 0; let m = 0;
      for (let x = Math.round(at) - 5; x < Math.round(at) + 5; x++) { const d = darkness(x); s += d; m += d * (x + 0.5); }
      assert.ok(Math.abs(m / s - at) < 0.6, `${maxSide}: line ${c} is ${(m / s - at).toFixed(2)} px off`);
    });
  }
  const small = reprocess(image, mesh, { maxSide: 1000 });
  assert.deepEqual([Math.max(small.image.width, small.image.height) <= 1000, latticeSays(small.payload, small.image)], [true, 'ok']);
});

test('refused and tilted: said so, no side, the finder\'s words in the log only', () => {
  const bare = withoutHeader(drawn);
  const refused = (deg: number): QualityReport => look(deg === 0 ? bare : preRotate(bare, deg).image);
  const level = refused(0);
  assert.equal(level.verdict, 'block');
  assert.notEqual(level.messages[0].code, 'too-tilted');
  assert.equal(level.checks.find((x) => x.code === 'too-tilted')?.level, 'pass');
  for (const deg of [12, 25]) {
    const r = refused(deg); const c = r.checks.find((x) => x.code === 'too-tilted');
    assert.deepEqual([r.verdict, r.messages, c?.level, c?.basis, c?.region], ['block', [{ code: 'too-tilted' }], 'block', 'reader-refuses', undefined], `${deg}`);
    assert.ok(Math.abs((c?.value as number) - deg) < 3 && (c?.detail ?? '').length > 5);
    assert.ok(['no-grid', 'not-a-chart', 'chart-cut', 'placement-not-proven'].every((k) => r.checks.find((x) => x.code === k)?.level === 'skipped'));
    assert.equal(r.orientation.state, 'not-proven');
  }
  const little = refused(5);
  assert.ok(!little.messages.some((m) => m.code === 'too-tilted'));
});

/** A tilted picture cut by its own edge: at the chart's line `n` at mid height, a quarter of a column before it (the search then sees whole weeks). */
function cutTilted (picture: Raster, nodes: Array<Array<[number, number]>>, deg: number, side: 'left' | 'right', n: number): Raster {
  const pic = preRotate(picture, deg).image;
  const at = rotated(nodes, picture.width, picture.height, pic.width, pic.height, deg); const pitch = nodes[0][1][0] - nodes[0][0][0];
  if (side === 'right') return crop(pic, 0, 0, at[at.length >> 1][35 - n][0] + 0.25 * pitch, pic.height);
  return crop(pic, at[at.length >> 1][n][0] - 0.25 * pitch, 0, pic.width, pic.height);
}

test('tilted and cut on the right, found on a rotated copy: the grid keeps the picture taken', () => {
  // the core says a box partly in the copy's white cut (`cutBox`), as one past the picture's edge; the copy kept no footprint before
  for (const deg of [20, -25]) {
    const cut = shrink(cutTilted(image, drawn.nodes, deg, 'right', 7), 1700).image;
    const plain = findGrid(cut);
    assert.ok('refused' in plain, `${deg}: found without a turn`);
    const t = searchRotated(cut, plain, findGrid, 35, thresholdsWith(), () => true);
    assert.ok(!('refused' in t.located) && t.pose !== undefined, `${deg}: ${'refused' in t.located ? t.located.detail : 'no pose'}`);
    assert.deepEqual(t.located.picture, footprintOf(t.pose), `${deg}`);
  }
  assert.equal((locate(work) as Grid).picture, undefined, 'no transform, no footprint');
});

test('tilted and cut: both are said', () => {
  const r = look(cutTilted(image, drawn.nodes, 12, 'left', 4));
  assert.deepEqual([r.verdict, r.messages], ['block', [{ code: 'chart-cut-side', params: { side: 'left' } }, { code: 'too-tilted' }]]);
  assert.ok((r.checks.find((c) => c.code === 'chart-cut')?.detail ?? '').length > 5);
  // the host's own level for it, as for any other check
  const soft = runCheck(cutTilted(image, drawn.nodes, 12, 'left', 4), { budgetMs: 0, cells: 'none', policy: { 'too-tilted': 'warn', 'chart-cut': 'warn' } }).report;
  assert.equal(soft.verdict, 'warn');
});

test('tilted and cut on the left by whole weeks: never placed a week off; a right cut stays a warning', () => {
  const pictures: Array<[string, Raster, Array<Array<[number, number]>>]> = [['drawn', image, drawn.nodes]];
  if (HAVE) for (const name of [FIXTURES[1], FIXTURES[3]]) pictures.push([name, fixture(name), pixels(meshJson(gridOf(name), fixture(name)))]);
  for (const [name, picture, nodes] of pictures) {
    for (const deg of [12, -12, 25, -25]) {
      for (const n of [7, 14]) {
        const r = runCheck(cutTilted(picture, nodes, deg, 'left', n), { budgetMs: 0, cells: 'none' });
        assert.deepEqual([r.report.verdict, r.mesh], ['block', undefined], `${name} ${deg} left ${n}: ${JSON.stringify(r.report.messages)} ${r.report.cols}`);
      }
    }
    for (const deg of [12, -25]) {
      const cut = cutTilted(picture, nodes, deg, 'right', 7); const r = runCheck(cut, { budgetMs: 0, cells: 'none' });
      assert.ok(r.mesh !== undefined, `${name} ${deg} right: ${JSON.stringify(r.report.messages)}`);
      assert.equal(r.report.verdict, 'warn');
      // every row: the paper the turn adds beside the picture's edge is outside the picture, never a sheet (it was said `rows-covered`)
      assert.deepEqual([r.mesh?.rows, r.report.checks.find((c) => c.code === 'rows-covered')?.level], [6, 'pass'], `${name} ${deg}`);
      const pic = preRotate(picture, deg).image; const want = rotated(nodes, picture.width, picture.height, pic.width, pic.height, deg).map((row) => row.slice(0, (r.mesh?.cols ?? 0) + 1));
      assert.ok(p95(offsets(pixels(r.mesh), want)) < 0.5, `${name} ${deg}`);
    }
  }
});

test('tilted and cut at the bottom: the rows the picture holds are located, the others are missing, never covered', () => {
  const pitch = drawn.nodes[0][1][0] - drawn.nodes[0][0][0];
  for (const deg of [12, -12, 20, -25]) {
    for (const n of [1, 2]) {
      const pic = preRotate(image, deg).image; const at = rotated(drawn.nodes, image.width, image.height, pic.width, pic.height, deg);
      const y = at[13 - 2 * n][17][1] + 0.25 * pitch;
      let rows = 0;
      for (let k = 0; k < 6; k++) if (at[3 + 2 * k].every((p) => p[1] <= y)) rows = k + 1; else break;
      const r = runCheck(crop(pic, 0, 0, pic.width, y), { budgetMs: 0, cells: 'none' });
      const what = `${deg}, cut under row ${6 - n}: ${JSON.stringify(r.report.messages)}`;
      // 1 to 3 rows were said covered: a sheet the picture does not show
      assert.equal(r.mesh?.rows, rows, what);
      assert.equal(r.report.checks.find((c) => c.code === 'rows-covered')?.level, 'pass', what);
      assert.equal(r.report.checks.find((c) => c.code === 'rows-missing')?.value, 6 - rows, what);
      assert.ok(p95(offsets(pixels(r.mesh), at.slice(0, 2 + rows * 2))) < 0.5, what);
    }
  }
});

test('tilted and no chart: said to be no chart', () => {
  // a ruled page, text along its rules; a few beams
  const ruled = blank(1500, 1100);
  for (let y = 60; y < 1060; y += 44) {
    ruled.data.fill(40, (y * 1500 + 80) * 4, (y * 1500 + 1420) * 4);
    for (let x = 100; x < 1300; x += 14) for (let j = 12; j < 26; j += 4) ruled.data.fill(60, ((y + j) * 1500 + x) * 4, ((y + j) * 1500 + x + 9) * 4);
  }
  const beams = blank(1500, 1100);
  for (let y = 200; y < 1000; y += 260) for (let j = 0; j < 30; j++) beams.data.fill(70, (y + j) * 6000, (y + j) * 6000 + 6000);
  for (const [name, page] of [['ruled', ruled], ['beams', beams]] as const) {
    for (const deg of [12, -30]) {
      const r = look(preRotate(page, deg).image);
      assert.deepEqual([r.verdict, r.messages], ['block', [{ code: 'not-a-chart' }]], `${name} ${deg} ${JSON.stringify(r.orientation)}`);
      // the thick beams are seen at their angle, so it is the second look that says so; thin rules and text are not always
      if (name === 'beams') assert.ok(Math.abs(r.orientation.estimateDeg as number) >= 8, `${name} ${deg}: ${r.orientation.estimateDeg}`);
    }
  }
});

test('a blank page has no tilt to blame', () => {
  assert.deepEqual(look(blank(900, 700)).messages, [{ code: 'not-a-chart' }]);
});

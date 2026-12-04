import assert from 'node:assert/strict';
import { findGrid } from '../src/core/grid.ts';
import { stickerOf } from '../src/core/cells.ts';
import { rotate, shrink } from '../src/core/raster.ts';
import type { Grid } from '../src/core/grid.ts';
import type { Raster } from '../src/core/raster.ts';
import { MeshMismatch, NotLocated, gridFromLattice, gridFromMesh, latticeSupport, meshJson, reprocess, runCheck } from '../src/index.ts';
import { preRotate } from '../src/orient.ts';
import { pitchOf } from '../src/geometry.ts';
import { latticeSays, offsets, pixels } from './helpers/compare.ts';
import { blank, crop, cut, shift } from './helpers/degrade.ts';
import { fixture, FIXTURES, FLAT, gridOf, jpegRound, privateTest, stickerName, work } from './helpers/decode.ts';

const stickers = (g: Grid): string[] => Array.from({ length: g.rows * g.cols }, (_, i) => stickerName(stickerOf(g, Math.floor(i / g.cols), i % g.cols).sticker));
const turned = (r: Raster, deg: number): Raster => (deg % 90 === 0 ? rotate(r, (deg / 90) as 0 | 1 | 2 | 3) : preRotate(r, deg).image);

let flips = 0; let boxes = 0;
for (const name of FIXTURES) {
  privateTest(`upright, readable through its own lattice, in five turns: ${name}`, () => {
    const full = fixture(name); const want = stickers(gridOf(name));
    for (const deg of [0, 90, 180, 270, 25]) {
      const picture = turned(full, deg);
      const check = runCheck(picture, { budgetMs: 0, cells: 'none' });
      assert.ok(check.mesh !== undefined, `${deg}`);
      const t0 = performance.now(); const { image, payload } = reprocess(picture, check.mesh); const ms = performance.now() - t0;
      assert.deepEqual([payload.kind, payload.cols, payload.rows, payload.picture], ['hds-chart-reprocessed', 35, 6, { width: image.width, height: image.height }]);
      assert.deepEqual(JSON.parse(JSON.stringify(payload)), payload);

      // the original's payload is untouched, in the original's frame
      assert.equal(payload.original, check.mesh);
      assert.deepEqual([payload.original.picture.width, payload.original.picture.height], [picture.width, picture.height]);

      // full resolution: at least as many pixels per column as the original, its widest column
      const pitch = pitchOf(gridFromMesh(check.mesh, picture)).col;
      assert.ok(payload.pxPerColumn >= pitch - 0.5 && payload.pxPerColumn < pitch * 1.3, `${payload.pxPerColumn} for ${pitch}`);
      if (deg === 0) assert.ok(Math.abs(reprocess(picture, check.mesh, { scale: 'median' }).payload.pxPerColumn - pitch) < 0.5);

      // upright: the copied search, run again on it, turns nothing and finds the lattice
      const back = jpegRound(image);
      const again = findGrid(back);
      assert.ok(!('refused' in again) && again.turns === 0 && again.cols === 35 && again.rows === 6, `${deg}: ${'refused' in again ? again.detail : again.turns}`);
      const own = gridFromLattice(payload, back);
      const off = Math.max(...offsets(pixels(meshJson(again, back)), pixels(meshJson(own, back))));
      assert.ok(off < 0.5, `${deg}: ${off}`);

      assert.equal(latticeSays(payload, back), 'ok');
      const got = stickers(own); const n = got.filter((s, i) => s !== want[i]).length;
      flips += n; boxes += got.length;
      assert.ok(n <= 2, `${deg}: ${n} flips`);
      assert.deepEqual(own.lineSupport, check.mesh.lineSupport);
      if (deg === 0) console.log(`${name}: ${image.width}x${image.height} in ${ms.toFixed(0)} ms, support ${JSON.stringify(latticeSupport(payload, back))}`);
    }
  });
}

privateTest('sticker flips over the whole set', () => {
  console.log(`${flips} flips in ${boxes} boxes`);
  assert.ok(flips <= boxes * 0.004);
});

privateTest('the lattice is refused on a shifted, wrong-size, blank or foreign picture', () => {
  for (const name of FIXTURES) {
    const { image, payload } = reprocess(fixture(name), { grid: gridOf(name) });
    const px = payload.pxPerColumn; const line = (payload.lattice.ys[2] - payload.lattice.ys[1]) * image.height;
    for (const dx of [0.25, 0.5, -0.5]) assert.equal(latticeSays(payload, shift(image, Math.round(dx * px), 0)), 'unsupported', `${name} ${dx}`);
    // a whole column: the lines fit, so it is not seen here (the server's own search of the original is for that), and the frame shows it
    assert.deepEqual([latticeSays(payload, shift(image, Math.round(px), 0)), latticeSupport(payload, shift(image, Math.round(px), 0)).frame], ['ok', 0], name);
    for (const dy of [0.25, 0.5, 1, 2, -1, -2]) assert.equal(latticeSays(payload, shift(image, 0, Math.round(dy * line))), 'unsupported', `${name} line ${dy}`);
    assert.equal(latticeSays(payload, rotate(image, 2)), 'unsupported', 'upside down');
    assert.equal(latticeSays(payload, rotate(image, 1)), 'mismatch');
    assert.equal(latticeSays(payload, shrink(image, 1200).image), 'mismatch');
    assert.equal(latticeSays(payload, crop(image, 0, 0, image.width - 1, image.height)), 'mismatch');
    assert.equal(latticeSays(payload, blank(image.width, image.height)), 'unsupported');
    assert.equal(latticeSays({ ...payload, cols: 34 }, image), 'mismatch');
    assert.equal(latticeSays({ ...payload, lattice: { ...payload.lattice, xs: [...payload.lattice.xs].reverse() } }, image), 'mismatch');
  }
});

privateTest('a chart cut on the right keeps its own columns', () => {
  const picture = cut(work(FLAT[1]), gridOf(FLAT[1]), 'right', 4);
  const { mesh } = runCheck(picture, { budgetMs: 0, cells: 'none' });
  assert.ok(mesh !== undefined);
  const { image, payload } = reprocess(picture, mesh);
  assert.deepEqual([payload.cols, payload.lattice.xs.length, latticeSays(payload, jpegRound(image))], [31, 32, 'ok']);
});

privateTest('limits: 4000 px, margin, nothing without a grid, the right picture', () => {
  const name = FLAT[0]; const full = fixture(name);
  const big = { ...shrink(full, 100000).image };
  const { image, payload } = reprocess(big, { grid: gridOf(name) }, { maxSide: 1000 });
  assert.ok(Math.max(image.width, image.height) <= 1000);
  assert.equal(latticeSays(payload, image), 'ok');
  const { xs } = payload.lattice;
  assert.ok(Math.abs(xs[0] * image.width / payload.pxPerColumn - 3) < 0.05, 'a strip of three columns');
  assert.throws(() => reprocess(full, { grid: { refused: 'no-grid', detail: 'nothing' } }), NotLocated);
  assert.throws(() => reprocess(blank(100, 300), meshJson(gridOf(name), full)), MeshMismatch);
  assert.throws(() => gridFromLattice(payload, blank(100, 300)), MeshMismatch);
});

/** Back from the reprocessed picture to the original. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rotate, sample } from '../src/core/raster.ts';
import type { Pt, Raster } from '../src/core/raster.ts';
import { MeshMismatch, boxToOriginal, cellBoxInOriginal, gridFromMesh, reprocess, runCheck, toOriginal } from '../src/index.ts';
import type { Box, MeshPayload, ReprocessedPayload } from '../src/index.ts';
import { preRotate } from '../src/orient.ts';
import { boxOf } from './helpers/compare.ts';
import { crop } from './helpers/degrade.ts';
import { FIXTURES, HAVE, fixture } from './helpers/decode.ts';
import { drawChart } from './helpers/draw-chart.ts';

const drawn = drawChart();
const pitch = drawn.nodes[0][1][0] - drawn.nodes[0][0][0];
const PICTURES: Array<[string, () => Raster]> = [['drawn', () => drawn.image], ...(HAVE ? FIXTURES : []).map((f): [string, () => Raster] => [f, () => fixture(f)])];
const turned = (r: Raster, deg: number): Raster => (deg % 90 === 0 ? rotate(r, (deg / 90) as 0 | 1 | 2 | 3) : preRotate(r, deg).image);
const made = (picture: Raster): { image: Raster; payload: ReprocessedPayload } => {
  const { mesh } = runCheck(picture, { budgetMs: 0, cells: 'none' });
  return reprocess(picture, mesh as MeshPayload);
};
const near = (a: number[] | null, b: number[] | null, tol: number, what = ''): void => {
  assert.ok(a !== null && b !== null && a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= tol), `${what} ${a?.join()} / ${b?.join()}`);
};
function sequence (seed: number): () => number { let s = seed; return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }; }

for (const [name, get] of PICTURES) {
  test(`nodes, points, boxes of days: ${name}`, () => {
    for (const deg of [0, 90, 25]) {
      const picture = turned(get(), deg); const { image, payload } = made(picture); const map = toOriginal(payload);
      const { xs, ys } = payload.lattice; const { nodes, rows, cols } = payload.original;

      // every node of the lattice is its node of the mesh
      ys.forEach((y, r) => xs.forEach((x, c) => near(map([x, y]), nodes[r][c], 1e-5, `${deg} node ${r} ${c}`)));

      // any point of the reprocessed picture shows what is at its place in the original, the strip around the grid included
      const next = sequence(11 + deg); const px = new Uint8Array(3); let strip = 0; let off = 0;
      for (let k = 0; k < 1000; k++) {
        const i = Math.floor(next() * image.width); const j = Math.floor(next() * image.height);
        const u = (i + 0.5) / image.width; const v = (j + 0.5) / image.height;
        if (u < xs[0] || u > xs[cols] || v < ys[0] || v > ys[ys.length - 1]) strip++;
        const [x, y] = map([u, v]); const sx = x * picture.width - 0.5; const sy = y * picture.height - 0.5;
        const got = [...image.data.subarray((j * image.width + i) * 4, (j * image.width + i) * 4 + 3)];
        const out = sx < -0.01 || sy < -0.01 || sx > picture.width - 0.99 || sy > picture.height - 0.99;
        if (out) { off++; assert.deepEqual(got, [255, 255, 255], `${deg}: ${sx} ${sy}`); continue; }
        if (sx < 0.01 || sy < 0.01 || sx > picture.width - 1.01 || sy > picture.height - 1.01) continue; // the very edge: one or the other
        sample(picture, sx + 0.5, sy + 0.5, px, 0);
        near(got, [...px], 3, `${deg} point ${u} ${v}`);
      }
      assert.ok(strip > 100 && off < 500 && (off > 0 || name !== 'drawn'), `${strip} ${off}`);

      // a day's box: the finder's, and the one its corners give
      const g = gridFromMesh(payload.original, picture);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const box = cellBoxInOriginal(payload, r, c);
          near(box, boxOf(g, r, c), 0.011, `${deg} day ${r} ${c}`);
          assert.deepEqual(cellBoxInOriginal(payload.original, r, c), box);
          const [l, t] = [xs[c], ys[1 + 2 * r]];
          near(boxToOriginal(payload, [l * 100, t * 100, (xs[c + 1] - l) * 100, (ys[3 + 2 * r] - t) * 100]), box, 0.02, `${deg} corners ${r} ${c}`);
        }
      }
      for (const [r, c] of [[-1, 0], [0, -1], [rows, 0], [0, cols], [0.5, 0], [NaN, 0]]) assert.equal(cellBoxInOriginal(payload, r, c), null);
    }
  });
}

test('the strip outside the grid follows the outer cells', () => {
  const { payload } = made(drawn.image); const map = toOriginal(payload); const { xs, ys } = payload.lattice;
  const { width, height } = drawn.image; const n = payload.original.nodes;
  const at = (p: Pt): Pt => { const [x, y] = map(p); return [x * width / pitch, y * height / pitch]; };
  const node = (r: number, c: number): Pt => [n[r][c][0] * width / pitch, n[r][c][1] * height / pitch];
  const [last, bottom] = [xs.length - 1, ys.length - 1]; const [x0, y0] = [xs[0], ys[0]];
  // a flat chart: three columns out, on each side, and half of it half way (what the outer cell leans by is tripled there)
  near(at([0, ys[3]]), [node(3, 0)[0] - 3, node(3, 0)[1]], 0.1);
  near(at([x0 / 2, ys[3]]), [node(3, 0)[0] - 1.5, node(3, 0)[1]], 0.1);
  near(at([xs[last] + x0, ys[3]]), [node(3, last)[0] + 3, node(3, last)[1]], 0.1);
  near(at([xs[4], 0]), [node(0, 4)[0], node(0, 4)[1] - 3], 0.1);
  near(at([xs[4], ys[bottom] + y0]), [node(bottom, 4)[0], node(bottom, 4)[1] + 3], 0.1);
  // no strip at all
  const bare = reprocess(drawn.image, payload.original, { margin: 0 }).payload; const plain = toOriginal(bare);
  near(plain([0, 0]), n[0][0], 1e-5);
  near(plain([1, 1]), n[bottom][last], 1e-3);
  assert.ok([bare.lattice.xs, bare.lattice.ys].every((v) => v[0] === 0 && v[v.length - 1] <= 1));
});

test('a box off the page is null, one partly off is cut to it', () => {
  // a chart close to the left edge of its picture: most of the strip was never in the picture
  const x = drawn.nodes[0][0][0] - 0.8 * pitch; const picture = crop(drawn.image, x, 0, drawn.image.width, drawn.image.height);
  const { payload } = made(picture); const { xs, ys } = payload.lattice; const col = (xs[1] - xs[0]) * 100;
  const left = xs[0] * 100; const top = ys[2] * 100;
  assert.equal(boxToOriginal(payload, [0.1, top, 1.9 * col, 3]), null);
  const part = boxToOriginal(payload, [left - 2 * col, top, 2.5 * col, 3]) as Box;
  assert.ok(part !== null && part[0] === 0 && Math.abs(part[2] * picture.width / 100 / pitch - 1.3) < 0.05, `${part?.join()}`);
  const inside = boxToOriginal(payload, [left + 2 * col, top, col, 3]) as Box;
  assert.ok(Math.abs(inside[0] * picture.width / 100 / pitch - 2.8) < 0.05 && Math.abs(inside[2] * picture.width / 100 / pitch - 1) < 0.02);
  for (const b of [part, inside]) {
    const r = b.map((v) => Math.round(v * 100) / 100);
    for (const [p, s] of [[b[0], b[2]], [b[1], b[3]], [r[0], r[2]], [r[1], r[3]]]) assert.ok(p >= 0 && s > 0 && p + s <= 100, b.join());
  }
  assert.equal(boxToOriginal(payload, [NaN, 1, 2, 3]), null);
});

test('boxes of a mesh that leaves the picture', () => {
  const { payload } = made(drawn.image);
  const moved = (dx: number, dy: number): MeshPayload => ({ ...payload.original, nodes: payload.original.nodes.map((row) => row.map(([x, y]): Pt => [x + dx, y + dy])) });
  for (const [dx, dy] of [[-0.05, 0], [0.05, 0], [0, 0.06], [0.0521, 0.0317], [-0.4, -0.4]]) {
    const mesh = moved(dx, dy); const g = gridFromMesh(mesh, drawn.image); let none = 0; let cut = 0;
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 35; c++) {
        const box = cellBoxInOriginal(mesh, r, c); const core = boxOf(g, r, c);
        if (box === null) { none++; assert.ok(core[2] === 0 || core[3] === 0, `${r} ${c} ${core.join()}`); continue; }
        near(box, core, 0.021, `${dx} ${dy} ${r} ${c}`);
        if (box[0] === 0 || box[1] === 0 || box[0] + box[2] > 99.98 || box[1] + box[3] > 99.98) cut++;
        for (const b of [box, box.map((v) => Math.round(v * 100) / 100)]) assert.ok(b[0] >= 0 && b[1] >= 0 && b[0] + b[2] <= 100 && b[1] + b[3] <= 100, b.join());
      }
    }
    assert.ok(none + cut > 0, `${dx} ${dy}`);
  }
});

test('a malformed payload throws MeshMismatch', () => {
  const { payload } = made(drawn.image);
  for (const p of [null, undefined, {}, { ...payload, lattice: null }, { ...payload, cols: 34 }, { ...payload, original: { ...payload.original, turns: 9 } }]) {
    assert.throws(() => toOriginal(p as ReprocessedPayload), MeshMismatch);
    assert.throws(() => boxToOriginal(p as ReprocessedPayload, [1, 1, 1, 1]), MeshMismatch);
    assert.throws(() => cellBoxInOriginal(p as ReprocessedPayload, 0, 0), MeshMismatch);
  }
});

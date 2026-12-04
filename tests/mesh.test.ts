import assert from 'node:assert/strict';
import { findGrid } from '../src/core/grid.ts';
import type { Grid } from '../src/core/grid.ts';
import { rotate, shrink } from '../src/core/raster.ts';
import { cellMap, checkMesh, gridFromMesh, meshJson, MeshMismatch } from '../src/index.ts';
import { preRotate } from '../src/orient.ts';
import { apply, pictureSide, toPicture } from '../src/geometry.ts';
import { boxOf } from './helpers/compare.ts';
import { blank } from './helpers/degrade.ts';
import { fixture, FIXTURES, gridOf, privateTest, work } from './helpers/decode.ts';

const near = (a: number, b: number, tol: number): void => assert.ok(Math.abs(a - b) <= tol, `${a} ${b}`);

for (const name of FIXTURES) {
  privateTest(`mesh there and back, against the finder box: ${name}`, () => {
    const g = gridOf(name); const { width, height } = fixture(name);
    const mesh = meshJson(g, { width, height }, 'other');
    assert.deepEqual([mesh.nodes.length, mesh.nodes[0].length, mesh.turns, mesh.preRotationDeg], [2 + g.rows * 2, g.cols + 1, g.turns, 0]);
    assert.deepEqual(JSON.parse(JSON.stringify(mesh)), mesh);
    const back = gridFromMesh(mesh, work(name));
    // boxes in %, so 1e-4 of the picture is 0.01
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) boxOf(g, r, c).forEach((v, i) => near(boxOf(back, r, c)[i], v, 0.01));
    // the map to the picture, on a full-size page too
    const full = gridFromMesh(mesh, fixture(name));
    boxOf(full, 2, 5).forEach((v, i) => near(v, boxOf(g, 2, 5)[i], 0.01));
  });
}

privateTest('the one map to the picture is the finder box in every turn', () => {
  const base = gridOf(FIXTURES[0]);
  for (const turns of [0, 1, 2, 3] as const) {
    const g: Grid = { ...base, turns };
    const m = toPicture(g); const want = boxOf(g, 3, 4); const [x, y] = g.mesh[7][4];
    const p = apply(m, [x, y]).map((v) => v * 100);
    // a corner of the box
    assert.ok([want[0], want[0] + want[2]].some((v) => Math.abs(v - p[0]) < 0.2), `${turns}`);
    assert.ok([want[1], want[1] + want[3]].some((v) => Math.abs(v - p[1]) < 0.2), `${turns}`);
    const cells = cellMap(g).cells.find((c) => c.row === 3 && c.col === 4);
    cells?.box.forEach((v, i) => near(v, want[i], 1e-9));
    const back = gridFromMesh(meshJson(g, { width: turns % 2 === 0 ? g.page.width : g.page.height, height: turns % 2 === 0 ? g.page.height : g.page.width }), rotate(g.page, ((4 - turns) % 4) as 0 | 1 | 2 | 3));
    assert.deepEqual(back.page, g.page);
    near(back.mesh[5][9][0], g.mesh[5][9][0], 0.05); near(back.mesh[5][9][1], g.mesh[5][9][1], 0.05);
  }
});

privateTest('sides of the chart on the picture', () => {
  const base = gridOf(FIXTURES[0]);
  assert.deepEqual([0, 1, 2, 3].map((t) => pictureSide({ ...base, turns: t as 0 }, 'right')), ['right', 'top', 'left', 'bottom']);
  assert.deepEqual([0, 1, 2, 3].map((t) => pictureSide({ ...base, turns: t as 0 }, 'left')), ['left', 'bottom', 'right', 'top']);
  const pose = (deg: number): Parameters<typeof pictureSide>[2] => ({ preRotationDeg: deg, source: { width: 1700, height: 1200 }, rotated: { width: base.page.width, height: base.page.height } });
  assert.equal(pictureSide(base, 'right', pose(40)), 'right');
  assert.equal(pictureSide(base, 'right', pose(-50)), 'bottom');
});

privateTest('a mesh found on a rotated copy is in the frame of the picture', () => {
  const w = work(FIXTURES[0]);
  const { image, pose } = preRotate(w, 7);
  const g = findGrid(image);
  assert.ok(!('refused' in g));
  const mesh = meshJson(g, { width: w.width, height: w.height }, 'other', pose);
  const want = meshJson(gridOf(FIXTURES[0]), { width: w.width, height: w.height });
  assert.deepEqual([mesh.preRotationDeg, mesh.work.width, mesh.work.height], [7, w.width, w.height]);
  // 0.3 of a column of 43 px
  mesh.nodes.forEach((row, r) => row.forEach((p, c) => { near(p[0] * w.width, want.nodes[r][c][0] * w.width, 13); near(p[1] * w.height, want.nodes[r][c][1] * w.height, 13); }));
});

privateTest('checkMesh: same, scaled, mismatch', () => {
  const name = FIXTURES[0]; const { width, height } = fixture(name);
  const mesh = meshJson(gridOf(name), { width, height });
  assert.equal(checkMesh(mesh, { width, height }), 'same');
  assert.equal(checkMesh(mesh, shrink(fixture(name), 900).image), 'scaled');
  assert.equal(checkMesh(mesh, { width, height: height - 40 }), 'mismatch');
  assert.equal(checkMesh(mesh, { width: height, height: width }), 'mismatch');
  assert.throws(() => gridFromMesh(mesh, blank(300, 300)), MeshMismatch);
});

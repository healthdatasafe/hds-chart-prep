import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { shrink } from '../src/core/raster.ts';
import { locate, meshJson } from '../src/index.ts';
import type { MeshPayload } from '../src/index.ts';
import { offsets, p95, pixels, pitchOfNodes } from './helpers/compare.ts';
import { fixture, FIXTURES, goldenPath, gridOf, isPng, privateTest, truthOf } from './helpers/decode.ts';
import { drawChart } from './helpers/draw-chart.ts';

/** The mesh is the golden one; UPDATE_GOLDEN=1 writes it first. */
function golden (mesh: MeshPayload, path: string): void {
  const { nodes, lib: _l, ...rest } = mesh;
  if (process.env.UPDATE_GOLDEN === '1') writeFileSync(path, JSON.stringify(rest, null, 1).replace(/\n\}$/, `,\n "nodes": [\n${nodes.map((r) => JSON.stringify(r)).join(',\n')}\n ]\n}\n`));
  const kept = JSON.parse(readFileSync(path, 'utf8')) as MeshPayload;
  const { nodes: _b, quality: q, ...want } = kept; const { quality, ...head } = rest;
  assert.deepEqual(head, want);
  assert.ok(Math.abs(quality - q) <= 0.005);
  assert.ok(Math.max(...offsets(pixels(mesh), pixels(kept))) <= 0.02);
}

test('golden mesh of the drawn chart', () => {
  const { image } = drawChart(); const { width, height } = image;
  const g = locate(shrink(image, 1700).image);
  assert.ok(!('refused' in g));
  golden(meshJson(g, { width, height }), join(import.meta.dirname, 'golden', 'drawn.mesh.json'));
});

for (const name of FIXTURES) {
  privateTest(`golden mesh and truth: ${name}`, () => {
    const { width, height } = fixture(name);
    const mesh = meshJson(gridOf(name), { width, height }, isPng(name) ? 'pngjs' : 'jpeg-js');
    golden(mesh, goldenPath(name));

    // every box of the truth is the grid's own, and its centre within a tenth of a column
    const px = pixels(mesh); const pitch = pitchOfNodes(px); const errors: number[] = [];
    const centre = (r: number, c: number): [number, number] => {
      const q4 = [px[1 + 2 * r][c], px[1 + 2 * r][c + 1], px[3 + 2 * r][c], px[3 + 2 * r][c + 1]];
      const xs = q4.map((p) => p[0]); const ys = q4.map((p) => p[1]);
      return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
    };
    for (const t of truthOf(name)) {
      const [x, y] = [(t.bbox[0] + t.bbox[2] / 2) * width / 100, (t.bbox[1] + t.bbox[3] / 2) * height / 100];
      const [cx, cy] = centre(t.row, t.column - 1);
      errors.push(Math.hypot(cx - x, cy - y) / pitch);
    }
    assert.ok(Math.max(...errors) < 0.5, `max ${Math.max(...errors)}`);
    assert.ok(p95(errors) <= 0.1, `p95 ${p95(errors)}`);
  });
}

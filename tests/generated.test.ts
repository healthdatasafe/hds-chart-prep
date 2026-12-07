import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import jpeg from 'jpeg-js';
import type { Raster } from '../src/core/raster.ts';
import { runCheck } from '../src/index.ts';
import type { MeshPayload } from '../src/index.ts';

const DIR = join(import.meta.dirname, 'fixtures/generated');
interface Box { row: number; column: number; bbox: [number, number, number, number]; inside: number }

function picture (name: string): { raster: Raster; boxes: Box[] } {
  const d = jpeg.decode(readFileSync(join(DIR, `${name}.jpg`)), { useTArray: true, maxMemoryUsageInMB: 1024 });
  const truth = JSON.parse(readFileSync(join(DIR, `${name}.truth.json`), 'utf8')) as { cells: Box[] };
  return { raster: { width: d.width, height: d.height, channels: 4, data: d.data }, boxes: truth.cells.filter((b) => b.inside === 1) };
}

/** Each box's centre on the mesh against the drawn one, in columns: the box of row r lies between lines 1 + 2r and 3 + 2r. */
function offsets (mesh: MeshPayload, raster: Raster, boxes: Box[]): number[] {
  const N = mesh.nodes;
  return boxes.map((b) => {
    const L = 1 + 2 * b.row; const k = b.column - 1;
    const p = [N[L][k], N[L][k + 1], N[L + 2][k], N[L + 2][k + 1]];
    const x = p.reduce((s, q) => s + q[0], 0) / 4; const y = p.reduce((s, q) => s + q[1], 0) / 4;
    const pitch = Math.hypot((N[L][k + 1][0] - N[L][k][0]) * raster.width, (N[L][k + 1][1] - N[L][k][1]) * raster.height);
    const tx = (b.bbox[0] + b.bbox[2] / 2) / 100; const ty = (b.bbox[1] + b.bbox[3] / 2) / 100;
    return Math.hypot((x - tx) * raster.width, (y - ty) * raster.height) / pitch;
  });
}

for (const [name, turns] of [['chart-01-scan-whole', 0], ['chart-05-scan-stickers-red-ink', 0], ['chart-06-photo-turned-90', 3]] as const) {
  test(`a whole made-up chart passes, its mesh on every box: ${name}`, () => {
    const { raster, boxes } = picture(name);
    const { report, mesh } = runCheck(raster, { budgetMs: 0, cells: 'none' });
    assert.equal(report.verdict, 'ok');
    assert.ok(mesh !== undefined);
    assert.deepEqual([mesh.cols, mesh.rows, mesh.turns], [35, 6, turns]);
    const off = offsets(mesh, raster, boxes);
    assert.ok(off.length > 150, `${off.length} boxes`);
    assert.ok(Math.max(...off) < 0.15, `worst box ${Math.max(...off).toFixed(3)} column off`);
  });
}

test('a made-up chart cut on the left: blocked, the left side named', () => {
  const { raster } = picture('chart-04-photo-cut-left');
  const { report, mesh } = runCheck(raster, { budgetMs: 0, cells: 'none' });
  assert.equal(report.verdict, 'block');
  assert.equal(mesh, undefined);
  const cut = report.checks.find((c) => c.code === 'chart-cut');
  assert.deepEqual([cut?.level, cut?.region?.side], ['block', 'left']);
  assert.deepEqual(report.messages, [{ code: 'chart-cut-side', params: { side: 'left' } }]);
});

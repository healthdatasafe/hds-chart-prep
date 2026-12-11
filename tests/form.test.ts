/** The form is told before any search: a table of another form is blocked as such, with no grid and no mesh. Drawn tables only. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MESSAGE_CODES } from '../src/codes.ts';
import { assess, isFormRefusal, locate, runCheck } from '../src/check.ts';
import { messageFor } from '../src/messages/index.ts';
import type { Raster } from '../src/core/raster.ts';
import { drawChart } from '../src/testing/index.ts';

/** Rows of lines under evenly spaced columns: per group, a wide band, then four lines of about one column each. */
function banded (cols = 40, groups = 6, width = 2400): Raster {
  const pitch = Math.round(width / (cols + 6)); const x0 = Math.round(4.5 * pitch);
  const heights = [1.4, 1.0, 0.7, 0.9, 0.9];
  const ys = [Math.round(1.5 * pitch)]; const band: boolean[] = [];
  for (let g = 0; g < groups; g++) for (const [k, h] of heights.entries()) { ys.push(ys[ys.length - 1] + Math.round(h * pitch)); band.push(k === 0); }
  const height = ys[ys.length - 1] + Math.round(1.5 * pitch);
  const data = new Uint8Array(width * height * 4).fill(250);
  const box = (x: number, y: number, w: number, h: number, v: number): void => {
    for (let j = Math.max(0, y); j < Math.min(height, y + h); j++) for (let i = Math.max(0, x); i < Math.min(width, x + w); i++) { const q = (j * width + i) * 4; data[q] = v; data[q + 1] = v; data[q + 2] = v + 8; }
  };
  const t = Math.max(2, Math.round(pitch / 28)); const xs = Array.from({ length: cols + 1 }, (_, c) => x0 + c * pitch);
  for (const x of xs) ys.slice(0, -1).forEach((y, k) => { if (!band[k]) box(x - t, y, 2 * t, ys[k + 1] - y, 40); });
  for (const y of ys) box(Math.round(1.5 * pitch), y - t, xs[cols] - Math.round(1.5 * pitch), 2 * t, 40);
  return { width, height, channels: 4, data };
}

test('a banded table of another form: blocked form-not-supported, no grid, no mesh, the form named', () => {
  const { report, mesh } = runCheck(banded(), { budgetMs: 0, cells: 'none' });
  assert.equal(report.v, 2);
  assert.equal(report.verdict, 'block');
  assert.equal(report.template, 'none');
  assert.equal(report.form?.id, 'marquette');
  assert.ok((report.form?.margin ?? 0) >= 1);
  assert.equal(report.grid, 'not-run');
  assert.equal(mesh, undefined);
  assert.deepEqual(report.messages, [{ code: 'form-not-supported', params: { form: 'Marquette' } }]);
  assert.match(messageFor('form-not-supported', 'fr', { form: 'Marquette' }), /Marquette/);
  assert.ok(MESSAGE_CODES.includes('form-not-supported'));
});

test('locate tells the form first; a located answer passed back is not searched again', () => {
  const page = banded();
  const found = locate(page);
  assert.ok(isFormRefusal(found));
  const { report } = runCheck(page, { budgetMs: 0, cells: 'none', located: found });
  assert.equal(report.verdict, 'block');
  assert.equal(report.form?.id, 'marquette');
});

test('a drawn chart of the layout: the default form, checked as before', () => {
  const { report, mesh } = runCheck(drawChart().image, { budgetMs: 0, cells: 'none' });
  assert.equal(report.form?.id, 'creighton');
  assert.equal(report.form?.basis, 'default');
  assert.equal(report.template, 'fc-35x6');
  assert.ok(mesh !== undefined);
  assert.ok(report.checks.some((c) => c.code === 'form-not-supported' && c.level === 'pass'));
  assert.equal(assess(drawChart().image).form?.id, 'creighton');
});

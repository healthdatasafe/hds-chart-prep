/**
 * A chart shot at a strong slant, its far side 0.8 to 0.7 of its near side, was blocked. The copied finder now searches
 * a face-on guess after such a refusal: the check passes, every node where the chart was drawn, and the reprocessed picture is upright.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { locate, reprocess, runCheck } from '../src/index.ts';
import { latticeSays, offsets, pixels } from './helpers/compare.ts';
import { inPerspective, perspectiveMap } from './helpers/degrade.ts';
import { drawChart, withoutHeader } from './helpers/draw-chart.ts';

const drawn = drawChart();

test('a strong slant: not blocked, every node where it was drawn, reprocessed upright', () => {
  for (const far of [0.8, 0.75, 0.7]) {
    const picture = inPerspective(drawn.image, far); const map = perspectiveMap(drawn.image, far);
    const { mesh, report } = runCheck(picture, { budgetMs: 0, cells: 'none' });
    assert.ok(mesh !== undefined, `${far}: ${report.verdict} ${JSON.stringify(report.messages)}`);
    assert.notEqual(report.verdict, 'block', `${far}`);
    const off = offsets(pixels(mesh), drawn.nodes.map((row) => row.map(map)));
    assert.ok(Math.max(...off) < 0.15, `${far}: ${Math.max(...off)}`);
    const r = reprocess(picture, mesh);
    assert.equal(latticeSays(r.payload, r.image), 'ok', `${far}`);
    const again = locate(r.image);
    assert.ok(!('refused' in again) && again.turns === 0, `${far}`);
  }
});

test('seen from the bottom at a slant: the lower rows where they were drawn (they were put up to 2 columns off), or blocked', () => {
  for (const far of [0.85, 0.8, 0.75]) {
    const picture = inPerspective(drawn.image, far, 'top'); const map = perspectiveMap(drawn.image, far, 'top');
    const { mesh } = runCheck(picture, { budgetMs: 0, cells: 'none' });
    if (mesh === undefined) continue;
    const off = offsets(pixels(mesh), drawn.nodes.map((row) => row.map(map)));
    assert.ok(Math.max(...off) < 0.25, `${far}: ${Math.max(...off)}`);
  }
});

test('a strong slant on a chart nobody can place: still blocked, no mesh', () => {
  const { mesh, report } = runCheck(inPerspective(withoutHeader(drawn), 0.75), { budgetMs: 0, cells: 'none' });
  assert.equal(mesh, undefined);
  assert.equal(report.verdict, 'block');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rotate } from '../src/core/raster.ts';
import type { Pt, Raster } from '../src/core/raster.ts';
import { assess, meshJson, runCheck } from '../src/index.ts';
import type { Check, CheckCode, QualityReport } from '../src/index.ts';
import { preRotate } from '../src/orient.ts';
import { refusalOf } from '../src/refusal.ts';
import { offsets, p95, pixels } from './helpers/compare.ts';
import { blank, crop, cut } from './helpers/degrade.ts';
import { drawChart } from './helpers/draw-chart.ts';
import { FIXTURES, FLAT, HAVE, fixture, gridOf, privateTest, work } from './helpers/decode.ts';

const look = (r: Raster): QualityReport => assess(r, { budgetMs: 0 });
const of = (r: QualityReport, code: CheckCode): Check => r.checks.find((c) => c.code === code) as Check;
const missing = (r: QualityReport, code: CheckCode): string => { const c = of(r, code); return `${c.level} ${c.value} ${c.region?.side} ${c.region?.columns ?? c.region?.rows}`; };

test('the refusal text, in its one place', () => {
  assert.deepEqual(refusalOf({ refused: 'no-grid', detail: 'anything', side: 'left' }), { code: 'no-grid' });
  assert.deepEqual(refusalOf({ refused: 'partial-grid', detail: 'left columns missing (4); picture side cut: top', side: 'top' }), { code: 'chart-cut', side: 'top' });
  assert.deepEqual(refusalOf({ refused: 'partial-grid', detail: 'left columns missing (4)' }), { code: 'chart-cut' });
  assert.deepEqual(refusalOf({ refused: 'partial-grid', detail: 'no complete row' }), { code: 'chart-cut' });
  assert.deepEqual(refusalOf({ refused: 'partial-grid', detail: '12 columns' }), { code: 'chart-cut' });
  assert.deepEqual(refusalOf({ refused: 'partial-grid', detail: 'first column line not found' }), { code: 'placement-not-proven' });
  assert.deepEqual(refusalOf({ refused: 'partial-grid', detail: 'grid placement not proven: why' }), { code: 'placement-not-proven' });
});

for (const name of FLAT) {
  privateTest(`cut on the left by 1 to 10 columns: blocked, the side named: ${name}`, () => {
    for (let n = 1; n <= 10; n++) {
      const r = look(cut(work(name), gridOf(name), 'left', n));
      const c = of(r, 'chart-cut');
      assert.deepEqual([r.verdict, r.grid, c.level, c.region?.side], ['block', 'partial', 'block', 'left'], `${n}: ${c.detail ?? JSON.stringify(r.messages)}`);
      assert.deepEqual(r.messages, [{ code: 'chart-cut-side', params: { side: 'left' } }]);
      // the count, in the log text only: exact, or not said (from 5 to 7, where whole weeks cannot always be told)
      const count = /^left columns missing \((\d+)\);/.exec(c.detail ?? '')?.[1];
      assert.ok(count === String(n) || (count === undefined && n >= 5 && n <= 7), `${n}: ${c.detail}`);
      assert.equal(r.orientation.state, 'not-proven');
    }
  });

  privateTest(`cut on the right by 1 to 10 columns and by whole weeks: warned, counted: ${name}`, () => {
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 14, 21]) {
      const r = look(cut(work(name), gridOf(name), 'right', n));
      assert.deepEqual([r.verdict, r.cols, missing(r, 'columns-missing')], ['warn', 35 - n, `warn ${n} right ${36 - n},35`], `${n}`);
      assert.deepEqual(r.messages, [{ code: 'columns-missing', params: { side: 'right' } }]);
      assert.equal(of(r, 'rows-missing').level, 'pass');
    }
  });

  privateTest(`cut at the bottom by 1 and 2 rows: warned, counted: ${name}`, () => {
    for (const n of [1, 2]) {
      const r = look(cut(work(name), gridOf(name), 'bottom', n));
      assert.deepEqual([r.verdict, r.rows, missing(r, 'rows-missing')], ['warn', 6 - n, `warn ${n} bottom ${7 - n},6`], `${n}`);
    }
  });
}

privateTest('sides are those of the picture as displayed, whatever the turn', () => {
  const [name] = FLAT;
  const turned = { 1: ['top', 'bottom'], 2: ['right', 'left'], 3: ['bottom', 'top'] } as const;
  for (const t of [1, 2, 3] as const) {
    const l = look(rotate(cut(work(name), gridOf(name), 'left', 3), t));
    assert.equal(of(l, 'chart-cut').region?.side, turned[t][0]);
    const r = look(rotate(cut(work(name), gridOf(name), 'right', 3), t));
    assert.equal(of(r, 'columns-missing').region?.side, turned[t][1]);
  }
});

test('a page with no chart', () => {
  const r = look(blank(1200, 900));
  assert.deepEqual([r.verdict, r.grid, of(r, 'not-a-chart').level, of(r, 'no-grid').level], ['block', 'none', 'block', 'pass']);
  assert.deepEqual(r.messages, [{ code: 'not-a-chart' }]);
});

/** A sheet over the picture's left, its full height, up to `gap` columns before column line `n`. */
function covered (r: Raster, nodes: Pt[][], n: number, gap: number): Raster {
  const data = r.data.slice(); const pitch = (nodes[0][35][0] - nodes[0][0][0]) / 35;
  const x1 = Math.max(0, Math.round(Math.min(...nodes.map((row) => row[n][0])) - gap * pitch));
  for (let y = 0; y < r.height; y++) data.fill(255, y * r.width * 4, (y * r.width + x1) * 4);
  return { ...r, data };
}
const WIDE = drawChart();
const PICTURES: Array<[string, () => Raster, () => Pt[][]]> = [['drawn', () => WIDE.image, () => WIDE.nodes]];
if (HAVE) for (const name of FIXTURES) PICTURES.push([name, () => fixture(name), () => pixels(meshJson(gridOf(name), fixture(name)))]);

for (const [name, image, at] of PICTURES) {
  test(`covered on the left: never located a week off, level or tilted: ${name}`, () => {
    const nodes = at();
    for (const n of [4, 7, 14, 21]) {
      for (const gap of [0, 0.3]) {
        const c = covered(image(), nodes, n, gap);
        for (const deg of n % 7 === 0 && gap === 0 ? [0, 12, -25] : [0]) {
          const { report, mesh } = runCheck(deg === 0 ? c : preRotate(c, deg).image, { budgetMs: 0, cells: 'none' });
          assert.deepEqual([report.verdict, mesh], ['block', undefined], `${n} ${gap} ${deg}: ${JSON.stringify(report.messages)} ${report.cols}`);
        }
      }
    }
  });

  test(`cut on the right by whole weeks: located from day 1, the side named: ${name}`, () => {
    const nodes = at(); const r = image(); const pitch = nodes[0][1][0] - nodes[0][0][0];
    for (const n of [7, 14, 21]) {
      // on a slanted line the search may refuse one cut and not another; what it locates is from day 1
      const line = nodes.map((row) => row[35 - n][0]); let seen = 0;
      for (const x of [Math.min(...line), line.reduce((a, b) => a + b, 0) / line.length, Math.max(...line)]) {
        const { report, mesh } = runCheck(crop(r, 0, 0, x + 0.25 * pitch, r.height), { budgetMs: 0, cells: 'none' });
        if (mesh === undefined) continue;
        seen++;
        assert.deepEqual([report.verdict, report.cols, report.messages], ['warn', 35 - n, [{ code: 'columns-missing', params: { side: 'right' } }]], `${n}`);
        assert.ok(p95(offsets(pixels(mesh), nodes.map((row) => row.slice(0, 36 - n)))) < 0.5, `${n}`);
      }
      assert.ok(seen > 0, `${n}`);
    }
  });
}

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gray, shrink } from '../src/core/raster.ts';
import { THRESHOLDS, assess } from '../src/index.ts';
import type { Check, CheckCode, QualityReport } from '../src/index.ts';
import { blurBlocks, gates, pagePaper } from '../src/gates.ts';
import { blank, blur, darken } from './helpers/degrade.ts';
import { fixture, FIXTURES, FLAT, gridOf, privateTest, work } from './helpers/decode.ts';

const of = (r: QualityReport, code: CheckCode): Check[] => r.checks.filter((c) => c.code === code);

test('every threshold says where it comes from', () => {
  for (const [k, t] of Object.entries(THRESHOLDS)) assert.ok(t.evidence.length > 10 && typeof t.provisional === 'boolean' && t.value > 0, k);
});

privateTest('blur rises with the blur, block by block', () => {
  const g = gridOf(FLAT[0]); const w = work(FLAT[0]);
  let last = new Array<number>(5).fill(0);
  for (const sigma of [0, 1, 2, 3]) {
    const b = blurBlocks({ ...g, page: blur(w, sigma) }, gray(blur(w, sigma)), 30);
    assert.equal(b.length, 5);
    const rises = b.map((x) => x.rise as number);
    rises.forEach((r, i) => assert.ok(r > last[i], `sigma ${sigma} block ${i}: ${r} after ${last[i]}`));
    last = rises;
  }
});

privateTest('the blurred half is named, the sharp one is not', () => {
  const w = work(FLAT[0]); const half = Math.round(w.width / 2);
  for (const [x0, x1, want, not] of [[0, half, [1, 7], [29, 35]], [half, w.width, [29, 35], [1, 7]]] as Array<[number, number, number[], number[]]>) {
    const r = assess(blur(w, 3.1, x0, x1), { budgetMs: 0 });
    const named = of(r, 'blurred').filter((c) => c.level === 'warn').map((c) => JSON.stringify(c.region?.columns));
    assert.ok(named.includes(JSON.stringify(want)) && !named.includes(JSON.stringify(not)), named.join());
    assert.deepEqual([r.verdict, r.messages], ['warn', [{ code: 'blurred' }]]);
  }
});

privateTest('the fixtures as they are: no warning', () => {
  for (const name of FIXTURES) {
    const r = assess(work(name), { budgetMs: 0, picture: fixture(name) });
    assert.deepEqual([r.verdict, r.messages], ['ok', [{ code: 'ok' }]], name);
    assert.equal(of(r, 'blurred').length, 1);
    console.log(`${name}: gates ${r.ms.gates?.toFixed(0)} ms, search ${r.ms.grid?.toFixed(0)} ms, blur ${of(r, 'blurred')[0].value?.toFixed(3)}`);
  }
});

privateTest('small pictures: warned, then blocked, then not searched at all', () => {
  const full = fixture(FLAT[0]);
  const low = assess(shrink(full, 780).image, { budgetMs: 0 });
  assert.deepEqual([low.verdict, of(low, 'low-resolution')[0].level], ['warn', 'warn']);
  assert.ok((low.pxPerColumn as number) < 22 && (low.pxPerColumn as number) > 14);
  const small = assess(shrink(full, 520).image, { budgetMs: 0 });
  assert.equal(small.verdict, 'block');
  if (small.grid === 'found') assert.equal(of(small, 'too-small')[0].level, 'block');
  const tiny = assess(shrink(full, 480).image, { budgetMs: 0 });
  assert.deepEqual([tiny.verdict, tiny.grid, tiny.coverage, tiny.messages], ['block', 'not-run', 'cheap', [{ code: 'too-small' }]]);
  // the picture that goes up counts, not the work raster
  assert.equal(assess(shrink(full, 780).image, { budgetMs: 0, picture: full }).verdict, 'ok');
});

privateTest('too many megapixels: blocked before any search', () => {
  const r = assess(shrink(fixture(FLAT[0]), 600).image, { picture: { width: 10000, height: 7000 } });
  assert.deepEqual([r.verdict, r.grid, r.messages], ['block', 'not-run', [{ code: 'decode-too-large' }]]);
});

privateTest('paper, light', () => {
  assert.equal(pagePaper(new Uint8Array([10, 10, 10, 10, 10, 10, 10, 10, 10, 200])), 10);
  assert.equal(pagePaper(new Uint8Array(50).fill(255)), 255);
  const dark = assess(darken(work(FLAT[0]), 0.45), { budgetMs: 0 });
  assert.deepEqual([dark.grid, of(dark, 'too-dark')[0].level, dark.messages[0].code], ['found', 'info', 'ok']);
  assert.equal(assess(darken(work(FLAT[0]), 0.45), { budgetMs: 0, policy: { 'too-dark': 'warn' } }).messages[0].code, 'too-dark');
  // on a page with nothing, the dark says more than the missing grid
  assert.equal(assess(blank(900, 700, 60), { budgetMs: 0 }).messages[0].code, 'too-dark');
  const g = gridOf(FLAT[0]);
  const shaded = { ...g.page, data: g.page.data.map((v, i) => (i % 4 !== 3 && (i >> 2) % g.page.width < g.page.width / 2 ? v * 0.6 : v)) };
  assert.ok(gates({ ...g, page: shaded }, gray(shaded), 30).light < 0.7);
  assert.ok(gates(g, gray(g.page), 30).light > 0.95);
});

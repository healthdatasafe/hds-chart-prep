import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_POLICY, assess, runCheck } from '../src/index.ts';
import { preRotate } from '../src/orient.ts';
import type { CheckCode, QualityReport } from '../src/index.ts';
import { MESSAGES, en, fr, messageFor, ptBR } from '../src/messages/index.ts';
import type { Locale, MessageCode } from '../src/messages/index.ts';
import { cutShort } from '../src/report.ts';
import { blank, cut } from './helpers/degrade.ts';
import { drawChart, withoutHeader } from './helpers/draw-chart.ts';
import { FIXTURES, FLAT, gridOf, privateTest, work } from './helpers/decode.ts';

const bare = (): ReturnType<typeof blank> => withoutHeader(drawChart({ width: 1700 }));
const CODES = Object.keys(DEFAULT_POLICY) as CheckCode[];

privateTest('a report is plain JSON and holds every check', () => {
  const reports = [assess(work(FLAT[0]), { budgetMs: 0 }), assess(blank(800, 600), { budgetMs: 0 }), assess(blank(300, 200), { budgetMs: 0 })];
  for (const r of reports) {
    assert.deepEqual(structuredClone(r), r);
    assert.deepEqual(JSON.parse(JSON.stringify(r)), r);
    assert.deepEqual([...new Set(r.checks.map((c) => c.code))].sort(), [...CODES].sort());
  }
  assert.ok(reports[2].checks.some((c) => c.level === 'skipped'));
});

privateTest('the verdict: block, then unchecked, then warn, then ok', () => {
  const w = cut(work(FLAT[0]), gridOf(FLAT[0]), 'right', 2);
  assert.equal(assess(w, { budgetMs: 0 }).verdict, 'warn');
  assert.equal(assess(w, { budgetMs: 0, policy: { 'columns-missing': 'block' } }).verdict, 'block');
  assert.equal(assess(w, { budgetMs: 0, policy: { 'columns-missing': 'info' } }).verdict, 'ok');
  assert.equal(assess(w, { budgetMs: 0, thresholds: { blurWarn: 0.001 } }).messages.map((m) => m.code).join(), 'columns-missing,blurred');
});

privateTest('a slow device is not searched: unchecked, or blocked by a cheap gate', () => {
  let t = 0; const now = (): number => (t += 100);
  const r = assess(work(FLAT[0]), { now });
  assert.deepEqual([r.verdict, r.grid, r.coverage, r.orientation.state, r.messages], ['unchecked', 'not-run', 'cheap', 'not-run', [{ code: 'not-checked' }]]);
  assert.ok(r.ms.probe >= 100);
  t = 0;
  assert.equal(assess(blank(300, 200), { now }).verdict, 'block');
  t = 0;
  assert.equal(assess(work(FLAT[0]), { now, budgetMs: 0 }).verdict, 'ok');
  t = 0;
  // located elsewhere: no search, so nothing to skip
  assert.equal(assess(work(FLAT[0]), { now, located: gridOf(FLAT[0]) }).verdict, 'ok');
});

/** The check of a tilted chart nobody can place, on a clock where the plain search took 3000 ms and nothing else takes any time. */
function slowSearch (policy?: Partial<Record<CheckCode, 'warn'>>): QualityReport {
  let t = 0; let formed = false; let calls = 0;
  // after the form stage the clock is read for the grid stage's start, before the search, and after it
  const now = (): number => { if (formed && ++calls === 3) t += 3000; return t; };
  return runCheck(preRotate(bare(), 20).image, { now, budgetMs: 5000, cells: 'none', policy }, (stage) => { if (stage === 'form') formed = true; }).report;
}

test('a busy device: no second search where the first took most of the budget; a budget miss is never a block', () => {
  const full = runCheck(preRotate(bare(), 20).image, { budgetMs: 0, cells: 'none' }).report;
  assert.deepEqual([full.verdict, full.messages], ['block', [{ code: 'too-tilted' }]]);
  const r = slowSearch();
  assert.deepEqual([r.verdict, r.coverage, r.messages, r.orientation.state], ['unchecked', 'cheap', [{ code: 'not-checked' }], 'not-proven']);
  assert.ok(r.grid !== 'not-run' && r.checks.every((c) => c.level !== 'block'));
  const c = r.checks.find((x) => x.code === 'not-checked');
  assert.deepEqual([c?.value, c?.threshold, (c?.detail ?? '').length > 5], [6000, 5000, true]);
  assert.equal(r.checks.find((x) => x.code === 'too-tilted')?.level, 'pass');
});

test('a refusal a host only warns of stays when the second search is left out', () => {
  const r = slowSearch({ 'chart-cut': 'warn', 'no-grid': 'warn', 'placement-not-proven': 'warn' });
  assert.equal(r.verdict, 'unchecked');
  assert.ok(r.checks.some((c) => ['chart-cut', 'no-grid', 'placement-not-proven'].includes(c.code) && c.level === 'warn'), JSON.stringify(r.messages));
});

test('turning switched off: the plain refusal, never the tilt', () => {
  const r = runCheck(preRotate(bare(), 20).image, { budgetMs: 0, cells: 'none', autoRotate: false }).report;
  assert.equal(r.verdict, 'block');
  assert.deepEqual([r.checks.find((c) => c.code === 'too-tilted')?.level, r.orientation.estimateDeg], ['pass', undefined]);
});

privateTest('a report cut short', () => {
  const stages: QualityReport[] = [];
  const done = runCheck(work(FLAT[0]), { budgetMs: 0, cells: 'none' }, (_, p) => stages.push(p.report));
  const s = cutShort(stages[0], 5300, 5000);
  assert.deepEqual([s.verdict, s.messages, s.checks.find((c) => c.code === 'not-checked')?.value], ['unchecked', [{ code: 'not-checked' }], 5300]);
  assert.deepEqual(cutShort(done.report, 5300, 5000), done.report);
});

privateTest('the stages, in order, and what each adds', () => {
  const seen: string[] = [];
  const r = runCheck(work(FIXTURES[3]), { budgetMs: 0, preview: { maxSide: 800 }, picture: { width: 2200, height: 1650, exifOrientation: 6 }, decoder: 'jpeg-js' }, (s, p) => seen.push(`${s}:${['mesh', 'cells', 'preview'].filter((k) => k in p).join('+')}`));
  assert.deepEqual(seen, ['cheap:', 'form:', 'grid:mesh', 'gates:mesh', 'cells:mesh+cells', 'preview:mesh+cells+preview']);
  assert.deepEqual([r.mesh?.picture.exifOrientation, r.mesh?.work.decoder, r.report.orientation], [6, 'jpeg-js', { state: 'proven', via: 'plain' }]);
  assert.ok(r.preview !== undefined && r.preview.width <= 801 && r.preview.data.length === r.preview.width * r.preview.height * 4);
});

test('every message is one line of 90 characters at most, its longest side said', () => {
  for (const [l, { texts, sides }] of Object.entries(MESSAGES)) {
    for (const c of Object.keys(texts) as MessageCode[]) {
      for (const side of Object.keys(sides)) {
        const t = messageFor(c, l as Locale, { side, form: 'Marquette' });
        assert.ok(t.length <= 90 && t === t.trim() && !/[\n\r\t]|\s{2}/.test(t) && t.length > 3, `${l} ${c}: ${t.length} ${t}`);
      }
    }
  }
  // plain data, to be copied
  for (const t of [en, fr, ptBR]) assert.deepEqual(JSON.parse(JSON.stringify(t)), t);
});

test('every message in every language, with the same holes', () => {
  const want = Object.keys(MESSAGES.en.texts).sort();
  const shown = [...CODES.filter((c) => c !== 'uneven-light'), 'ok', 'chart-cut-side', 'retake', 'send', 'send-anyway'].sort();
  assert.deepEqual(want, shown);
  const holes = (t: string): string => (t.match(/\{\w+\}/g) ?? []).join();
  for (const l of Object.keys(MESSAGES) as Locale[]) {
    assert.deepEqual(Object.keys(MESSAGES[l].texts).sort(), want);
    for (const c of want as MessageCode[]) {
      assert.equal(holes(MESSAGES[l].texts[c]), holes(MESSAGES.en.texts[c]), `${l} ${c}`);
      assert.ok(!/[{}]/.test(messageFor(c, l, { side: 'left', form: 'Marquette' })));
    }
  }
  assert.equal(messageFor('chart-cut-side', 'fr', { side: 'top' }), 'Photographiez le tableau entier. Il semble coupé en haut.');
});

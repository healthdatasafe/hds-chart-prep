/** What a host uses: the four words, the files to upload, the synthetic pictures. The browser's parts stand-ins. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { Ajv } from 'ajv';
import jpeg from 'jpeg-js';
import { DecodeRefused, finishReprocessed, rasterOf, reportOfRefusal, sha256Of } from '../src/browser/index.ts';
import { FILES, LIB, checkPicture, createClient, outcomeOf, pointerOf } from '../src/client.ts';
import type { ChartPrepClient, Outcome, Rgba, WorkerLike } from '../src/client.ts';
import type { Raster } from '../src/core/raster.ts';
import { checkLattice, locate, meshJson, reprocess, runCheck } from '../src/index.ts';
import type { Grid, MeshPayload, QualityReport, ReprocessedPayload } from '../src/index.ts';
import { messageFor } from '../src/messages/index.ts';
import { STATES, pictureOf } from '../src/testing/index.ts';
import type { PictureState } from '../src/testing/index.ts';
import { handle } from '../src/worker.ts';
import { SHA } from './helpers/compare.ts';
import { jpegRound } from './helpers/decode.ts';
import { drawChart } from './helpers/draw-chart.ts';

const chart = drawChart({ width: 1700 }).image;
const rgba = (r: Raster): Rgba => ({ width: r.width, height: r.height, data: Uint8ClampedArray.from(r.data) });
const raster = (p: Rgba): Raster => ({ width: p.width, height: p.height, channels: 4, data: new Uint8Array(p.data) });
/** A client whose worker is here. */
const direct = (): ChartPrepClient => createClient(() => {
  const w: WorkerLike = { onmessage: null, onerror: null, terminate: () => {}, postMessage: (m) => { setImmediate(() => handle(m as Parameters<typeof handle>[0], (data) => w.onmessage?.({ data }))); } };
  return w;
});

for (const state of Object.keys(STATES) as PictureState[]) {
  test(`the synthetic picture of a state is judged so, through JPEG too: ${state}`, async () => {
    const want = STATES[state];
    const { status, codes, why, report, mesh } = await checkPicture(direct(), pictureOf(state), { budgetMs: 0, cells: 'none' });
    assert.deepEqual([status, codes, why, mesh !== undefined], [want.status, want.codes, undefined, want.status === 'ok' || want.status === 'advice']);
    assert.ok(report.messages.every((m) => messageFor(m.code, 'fr', m.params).length > 3));
    const round = runCheck(jpegRound(raster(pictureOf(state))), { budgetMs: 0, cells: 'none' }).report;
    assert.deepEqual(outcomeOf(round), want);
    assert.notEqual(pictureOf(state).data.buffer, pictureOf(state).data.buffer, 'a new one at each call');
  });
}

const check = (code: string, level: string): QualityReport['checks'][number] => ({ code, level, basis: 'threshold', provisional: false }) as QualityReport['checks'][number];
test('the outcome of a report: blocking codes first, unique, 8 at most, findings only', () => {
  const of = (verdict: QualityReport['verdict'], ...checks: QualityReport['checks']): ReturnType<typeof outcomeOf> => outcomeOf({ verdict, checks } as QualityReport);
  assert.deepEqual(of('ok', check('blurred', 'pass'), check('tilted', 'info'), check('too-dark', 'skipped')), { status: 'ok', codes: [] });
  assert.deepEqual(of('block', check('too-dark', 'warn'), check('blurred', 'warn'), check('blurred', 'warn'), check('no-grid', 'block')), { status: 'blocked', codes: ['no-grid', 'too-dark', 'blurred'] });
  assert.deepEqual(of('unchecked', check('not-checked', 'warn'), check('too-dark', 'warn')), { status: 'not-run', codes: ['too-dark'], why: 'timeout' });
  const all = ['too-small', 'low-resolution', 'no-grid', 'chart-cut', 'columns-missing', 'rows-missing', 'placement-not-proven', 'blurred', 'too-tilted', 'too-dark'];
  const many = of('block', ...all.map((c, i) => check(c, i < 5 ? 'warn' : 'block')));
  assert.deepEqual(many.codes, [...all.slice(5), ...all.slice(0, 3)]);
  assert.ok(many.codes.every((c) => /^[a-z]+(-[a-z]+)*$/.test(c)));
  assert.deepEqual(outcomeOf(reportOfRefusal(new DecodeRefused('decode-unsupported', 'heic'))), { status: 'blocked', codes: ['decode-unsupported'] });
});

test('no answer: not-run, and why; a host\'s own abort is not an answer', async () => {
  const small = (): Rgba => ({ width: 2, height: 2, data: new Uint8ClampedArray(16) });
  const silent: WorkerLike = { onmessage: null, onerror: null, terminate: () => {}, postMessage: () => {} };
  const said = async (client: ChartPrepClient, options = {}): Promise<unknown[]> => { const r = await checkPicture(client, small(), options); return [r.status, r.why, r.codes, r.report.verdict, r.report.messages]; };
  const none = (why: string): unknown[] => ['not-run', why, [], 'unchecked', [{ code: 'not-checked' }]];
  assert.deepEqual(await said(createClient(() => { throw new ReferenceError('Worker is not defined'); })), none('unsupported'));
  assert.deepEqual(await said(createClient(() => { const w: WorkerLike = { ...silent, postMessage: () => { setImmediate(() => w.onerror?.({ message: 'no script' })); } }; return w; })), none('failed'));
  assert.deepEqual(await said(createClient(() => silent, { timeoutMs: 20 })), none('timeout'));
  assert.deepEqual(await said(createClient(() => ({ ...silent }), { timeoutMs: 0 }), { signal: AbortSignal.timeout(20) }), none('timeout'));
  assert.deepEqual(await said(direct(), { template: { id: 'other' } }), none('failed'));
  // pixels that are not the size said, or were taken away already
  const r = await checkPicture(direct(), { width: 1700, height: 1200, data: new Uint8ClampedArray(16) });
  assert.deepEqual([r.status, r.why, r.codes], ['not-run', 'failed', []]);
  const gone = small(); structuredClone(gone.data, { transfer: [gone.data.buffer as ArrayBuffer] });
  assert.deepEqual((await checkPicture(direct(), gone)).why, 'failed');
  await assert.rejects(checkPicture(createClient(() => ({ ...silent })), small(), { signal: AbortSignal.abort() }), { name: 'AbortError' });
});

test('time over once the grid was found: not-run, and no mesh to reprocess', async () => {
  // everything but the last reply
  const client = createClient(() => { const w: WorkerLike = { onmessage: null, onerror: null, terminate: () => {}, postMessage: (m) => { setImmediate(() => handle(m as Parameters<typeof handle>[0], (data) => { if (!('done' in data) && !('stage' in data && data.stage !== 'cheap' && data.stage !== 'grid')) w.onmessage?.({ data }); })); } }; return w; }, { timeoutMs: 8000 });
  const spy = createClient(() => ({ onmessage: null, onerror: null, terminate: () => {}, postMessage: () => {} }), { timeoutMs: 20 });
  const late = await client.check(pictureOf('ok'));
  assert.ok(late.mesh !== undefined && late.report.verdict === 'unchecked', 'the client itself gives what it has');
  const r = await checkPicture({ check: async () => late }, pictureOf('ok'));
  assert.deepEqual([r.status, r.why, Object.keys(r).sort()], ['not-run', 'timeout', ['codes', 'report', 'status', 'why']]);
  assert.deepEqual(Object.keys(await checkPicture(spy, pictureOf('ok'))).sort(), ['codes', 'report', 'status', 'why']);
});

test('several pictures on one client: each has its answer', async () => {
  const client = direct(); const states: PictureState[] = ['ok', 'chart-cut', 'columns-missing'];
  const all = await Promise.all(states.map((s) => checkPicture(client, pictureOf(s), { budgetMs: 0, cells: 'none' })));
  assert.deepEqual(all.map((r) => r.status), states.map((s) => STATES[s].status));
});

test('the pointer: every one of them is what the model\'s schema asks', () => {
  const schema = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/hds-chart-prep.schema.json'), 'utf8')) as object;
  const valid = new Ajv({ strict: false, allErrors: true }).compile(schema);
  const outcomes: Outcome[] = [
    ...Object.values(STATES), ...(['unsupported', 'failed', 'timeout'] as const).map((why): Outcome => ({ status: 'not-run', codes: [], why })),
    { status: 'not-run', codes: ['too-dark'], why: 'timeout' }, { status: 'not-run', codes: [] }, { status: 'ok', codes: [], why: 'failed' }, { status: 'advice', codes: ['blurred', 'blurred'] },
    { status: 'blocked', codes: ['too-small', 'low-resolution', 'no-grid', 'chart-cut', 'columns-missing', 'rows-missing', 'placement-not-proven', 'blurred', 'too-tilted', 'too-dark'] },
    outcomeOf(reportOfRefusal(new DecodeRefused('decode-failed'))), outcomeOf(runCheck(raster(pictureOf('too-small')), { budgetMs: 0 }).report)
  ];
  let n = 0;
  for (const o of outcomes) {
    for (const reprocessed of [false, true]) {
      for (const payload of [false, true]) {
        for (const sentAnyway of [false, true]) {
          const p = pointerOf(o, { reprocessed, payload, sentAnyway }); n++;
          assert.ok(valid(p) && valid(JSON.parse(JSON.stringify(p))), `${JSON.stringify(p)} ${JSON.stringify(valid.errors)}`);
          assert.deepEqual([p.lib, p.files.original, 'payload' in p.files, 'reprocessed' in p.files, 'sentAnyway' in p.check, 'why' in p.check], [LIB, FILES.original, payload, payload && reprocessed, sentAnyway && o.status === 'blocked', o.status === 'not-run']);
        }
      }
    }
  }
  assert.ok(n >= 100);
  assert.deepEqual(pointerOf({ status: 'ok', codes: [] }), { v: 1, lib: LIB, files: { original: 'chart.jpg' }, check: { status: 'ok', codes: [] } });
  // the schema does refuse
  for (const bad of [{ lib: LIB, check: { status: 'ok' } }, { ...pointerOf({ status: 'ok', codes: [] }), files: { original: 'chart.jpg', reprocessed: 'chart-reprocessed.jpg' } }, { ...pointerOf({ status: 'ok', codes: [] }), check: { status: 'not-run' } }, { ...pointerOf({ status: 'ok', codes: [] }), check: { status: 'advice', sentAnyway: true } }]) assert.equal(valid(bad), false, JSON.stringify(bad));
});

/** Stand-ins for the browser's canvas: holds one picture, encodes it with the test's own encoder. */
class Canvas {
  width: number; height: number; image: { data: Uint8ClampedArray; width: number; height: number } | null = null;
  static made: Canvas[] = []; static qualities: number[] = []; static type = 'image/jpeg'; static context = true; static locked = false;
  constructor (width: number, height: number) { this.width = width; this.height = height; Canvas.made.push(this); }
  getContext (): unknown {
    if (!Canvas.context) return null;
    return { canvas: this, putImageData: (i: typeof this.image) => { this.image = i; }, getImageData: () => { if (Canvas.locked) throw new DOMException('tainted', 'SecurityError'); return { data: (this.image as NonNullable<typeof this.image>).data.slice() }; } };
  }

  async convertToBlob ({ quality }: { quality: number }): Promise<Blob> {
    Canvas.qualities.push(quality);
    const { data, width, height } = this.image as NonNullable<typeof this.image>;
    return new Blob([new Uint8Array(jpeg.encode({ width, height, data }, Math.round(quality * 100)).data)], { type: Canvas.type });
  }
}
class Pixels {
  data: Uint8ClampedArray; width: number; height: number;
  constructor (data: Uint8ClampedArray, width: number, height: number) { this.data = data; this.width = width; this.height = height; }
}
const globals = globalThis as unknown as { OffscreenCanvas?: unknown; ImageData?: unknown };
before(() => { globals.OffscreenCanvas = Canvas; globals.ImageData = Pixels; });
after(() => { delete globals.OffscreenCanvas; delete globals.ImageData; });

const made = (sha256?: string): { image: Rgba; payload: ReprocessedPayload; mesh: MeshPayload } => {
  const mesh = meshJson(locate(chart) as Grid, { width: chart.width, height: chart.height, ...(sha256 === undefined ? {} : { sha256 }) });
  const { image, payload } = reprocess(chart, mesh);
  return { image: rgba(image), payload, mesh };
};

test('the files to upload: the sha256 is in the payload that becomes a file, and a server accepts them', async () => {
  const result = made(SHA); Canvas.made = [];
  const { blob, json, payload } = await finishReprocessed(result);
  assert.ok(blob !== undefined && blob.type === 'image/jpeg' && json.type === 'application/json');
  assert.ok(Canvas.made.every((c) => c.width === 0 && c.height === 0), 'the canvas gives its memory back');
  const received = JSON.parse(await json.text()) as ReprocessedPayload; const bytes = new Uint8Array(await blob.arrayBuffer());
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  assert.deepEqual([received, received.picture.sha256, await sha256Of(blob), received.original.picture.sha256], [payload, sha256, sha256, SHA]);
  assert.ok(json.size < 64000 && result.payload.picture.sha256 === undefined);
  const d = jpeg.decode(bytes, { useTArray: true }); const page: Raster = { width: d.width, height: d.height, channels: 4, data: d.data };
  assert.equal(checkLattice(received, page, { sha256 }), 'ok');
  assert.equal(checkLattice(result.payload, page, { sha256 }), 'mismatch');
});

test('quality 0.95 by default; too large: once more at 0.85, then the mesh of the original alone', async () => {
  const result = made(); const size = async (quality: number): Promise<number> => ((await finishReprocessed(result, { quality })).blob as Blob).size;
  const [a, b] = [await size(0.95), await size(0.85)];
  const run = async (options: object): Promise<[number[], boolean, string]> => { Canvas.qualities = []; const r = await finishReprocessed(result, options); return [Canvas.qualities, r.blob !== undefined, (JSON.parse(await r.json.text()) as { kind: string }).kind]; };
  assert.deepEqual(await run({ maxBytes: a }), [[0.95], true, 'hds-chart-reprocessed']);
  assert.deepEqual(await run({ maxBytes: a - 1 }), [[0.95, 0.85], true, 'hds-chart-reprocessed']);
  // the file that is given is the second one: so is the sha256
  const second = await finishReprocessed(result, { maxBytes: a - 1 });
  assert.ok(second.blob !== undefined && second.blob.size === b);
  const of = createHash('sha256').update(new Uint8Array(await second.blob.arrayBuffer())).digest('hex');
  assert.deepEqual([second.payload.picture.sha256, (JSON.parse(await second.json.text()) as ReprocessedPayload).picture.sha256], [of, of]);
  assert.deepEqual(await run({ maxBytes: b - 1 }), [[0.95, 0.85], false, 'hds-chart-mesh']);
  assert.deepEqual(await run({ maxBytes: 10, quality: 0.8 }), [[0.8], false, 'hds-chart-mesh']);
  assert.deepEqual((await finishReprocessed(result, { maxBytes: 10 })).payload, result.payload.original);
});

test('a picture that cannot be encoded: the mesh alone; an abort rejects', async () => {
  const result = made();
  for (const [key, value] of [['type', 'image/png'], ['context', false]] as const) {
    const was = Canvas[key]; (Canvas as unknown as Record<string, unknown>)[key] = value;
    try { const r = await finishReprocessed(result); assert.deepEqual([r.blob, r.payload], [undefined, result.payload.original]); } finally { (Canvas as unknown as Record<string, unknown>)[key] = was; }
  }
  await assert.rejects(finishReprocessed(result, { signal: AbortSignal.abort() }), { name: 'AbortError' });
  const c = new AbortController(); const during = finishReprocessed(result, { signal: c.signal }); c.abort();
  await assert.rejects(during, { name: 'AbortError' });
});

test('pixels of a canvas or of image data: copied, checked, reprocessed, with the sha256 the host gives', async () => {
  const canvas = new Canvas(chart.width, chart.height); canvas.image = new Pixels(Uint8ClampedArray.from(chart.data), chart.width, chart.height);
  const data = new Pixels(Uint8ClampedArray.from(chart.data), chart.width, chart.height);
  for (const source of [canvas, data] as unknown as OffscreenCanvas[]) {
    const one = rasterOf(source, { sha256: SHA });
    assert.deepEqual([one.width, one.height, one.picture], [chart.width, chart.height, { width: chart.width, height: chart.height, sha256: SHA }]);
    assert.notEqual(one.data.buffer, rasterOf(source).data.buffer);
    const { status, mesh } = await checkPicture(direct(), one, { budgetMs: 0, cells: 'none' });
    assert.deepEqual([status, mesh?.picture.sha256, mesh?.work.decoder], ['ok', SHA, 'canvas']);
    const done = await direct().reprocess(rasterOf(source, { sha256: SHA }), mesh as MeshPayload);
    assert.equal(done.payload.original.picture.sha256, SHA);
    await assert.rejects(direct().reprocess(rasterOf(source, { sha256: SHA.replace('a', 'c') }), mesh as MeshPayload), { name: 'MeshMismatch' });
  }
  // given as they are: read there, the host's own pixels left to it
  for (const source of [canvas, data] as unknown as OffscreenCanvas[]) {
    const r = await checkPicture(direct(), source, { sha256: SHA, budgetMs: 0, cells: 'none' });
    assert.deepEqual([r.status, r.mesh?.picture], ['ok', { width: chart.width, height: chart.height, sha256: SHA }]);
  }
  assert.equal(data.data.length, chart.data.length);
  const own = { ...rgba(chart), picture: { width: chart.width, height: chart.height, sha256: SHA } };
  assert.equal((await checkPicture(direct(), own, { budgetMs: 0, cells: 'none' })).mesh?.picture.sha256, SHA);
});

test('a canvas that cannot be read: not-run, never a refusal of the photo', async () => {
  const canvas = new Canvas(chart.width, chart.height); canvas.image = new Pixels(Uint8ClampedArray.from(chart.data), chart.width, chart.height);
  const empty = new Canvas(40, 30); empty.image = new Pixels(new Uint8ClampedArray(40 * 30 * 4), 40, 30);
  const not = async (c: Canvas): Promise<void> => {
    const source = c as unknown as OffscreenCanvas;
    assert.throws(() => rasterOf(source), (e) => (e as Error).name === 'PixelsUnreadable' && !(e instanceof DecodeRefused));
    const r = await checkPicture(direct(), source);
    assert.deepEqual([r.status, r.why, r.codes, r.mesh, r.report.messages], ['not-run', 'failed', [], undefined, [{ code: 'not-checked' }]]);
  };
  await not(empty);
  for (const [key, value] of [['context', false], ['locked', true]] as const) {
    const was = Canvas[key]; Canvas[key] = value;
    try { await not(canvas); } finally { Canvas[key] = was; }
  }
  // one opaque pixel is a picture
  empty.image.data[7] = 255;
  assert.equal(rasterOf(empty as unknown as OffscreenCanvas).width, 40);
});

test('nothing leaves: no request, no log, in the source or as it runs', async () => {
  const src = join(import.meta.dirname, '../src');
  for (const e of readdirSync(src, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const m = /\bconsole\b|\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|\bimport\s*\(|localStorage|indexedDB|https?:\/\//.exec(readFileSync(join(e.parentPath, e.name), 'utf8'));
    assert.equal(m, null, `${e.name}: ${m?.[0]}`);
  }
  const calls: string[] = []; const own = globalThis as unknown as Record<string, unknown>; const wasFetch = own.fetch; const wasConsole = own.console;
  own.fetch = () => { calls.push('fetch'); throw new Error('no'); };
  own.console = new Proxy({}, { get: (_, k) => () => { calls.push(`console.${String(k)}`); } });
  try {
    for (const state of ['ok', 'chart-cut', 'too-tilted'] as PictureState[]) {
      const r = await checkPicture(direct(), pictureOf(state), { budgetMs: 0, preview: {} });
      if (r.mesh !== undefined) await finishReprocessed(await direct().reprocess(pictureOf(state), r.mesh));
    }
    await checkPicture(createClient(() => { throw new Error('none'); }), pictureOf('too-small'));
  } finally { own.fetch = wasFetch; own.console = wasConsole; }
  assert.deepEqual(calls, []);
});

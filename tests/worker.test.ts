import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LIB as LIGHT, createClient } from '../src/client.ts';
import type { Rgba, WorkerLike } from '../src/client.ts';
import { shrink } from '../src/core/raster.ts';
import type { Raster } from '../src/core/raster.ts';
import { LIB, meshJson, reprocess, runCheck } from '../src/index.ts';
import { handle } from '../src/worker.ts';
import type { WorkerReply, WorkerRequest } from '../src/worker.ts';
import { SHA, latticeSays } from './helpers/compare.ts';
import { drawChart } from './helpers/draw-chart.ts';
import { nodeWorker } from './helpers/node-worker.ts';
import { fixture, FIXTURES, gridOf, privateTest, work } from './helpers/decode.ts';

const chart = drawChart({ width: 1700 }).image;

/** A browser's own worker is one (checked by the compiler). */
export const browserWorker: () => WorkerLike = () => new Worker('worker.js', { type: 'module' });

/** A copy the client may take away. */
const rgba = (r: Raster): Rgba => ({ width: r.width, height: r.height, data: Uint8ClampedArray.from(r.data) });

/** A worker that answers as told and counts its ends. */
function fake (answer: (m: WorkerRequest, reply: (r: WorkerReply) => void) => void): { make: () => WorkerLike; made: () => number; ended: () => number } {
  let made = 0; let ended = 0;
  return {
    made: () => made,
    ended: () => ended,
    make: () => {
      made++;
      const w: WorkerLike = { onmessage: null, onerror: null, terminate: () => { ended++; }, postMessage: (m) => { setImmediate(() => answer(m as WorkerRequest, (data) => w.onmessage?.({ data }))); } };
      return w;
    }
  };
}
const partialOf = (): WorkerReply & { partial: unknown } => {
  let first: WorkerReply | null = null;
  runCheck(chart, { cells: 'none', budgetMs: 0 }, (stage, partial) => { first ??= { id: 0, stage, partial }; });
  return first as unknown as WorkerReply & { partial: unknown };
};

test('ping, an error, a check: the protocol', () => {
  const out: WorkerReply[] = [];
  handle({ id: 1, op: 'ping' }, (m) => out.push(m));
  assert.deepEqual(out, [{ id: 1, pong: true, lib: LIB }]);
  assert.equal(LIGHT, LIB);
  out.length = 0;
  handle({ id: 2, op: 'check', raster: { width: 5, height: 5, data: new ArrayBuffer(100) }, options: { template: { id: 'other' } as never } }, (m) => out.push(m));
  assert.ok('error' in out[0] && out[0].error.name === 'UnknownTemplate' && out[0].error.message.includes('other'));
});

privateTest('a real worker: stages, the result, the reprocessed picture', async () => {
  const client = createClient(nodeWorker);
  try {
    for (const name of FIXTURES) {
      const stages: string[] = []; const t0 = performance.now();
      const { report, mesh, cells, preview } = await client.check(rgba(work(name)), { picture: { width: fixture(name).width, height: fixture(name).height }, budgetMs: 60000, preview: {}, onStage: (s) => stages.push(s) });
      console.log(`${name}: ${(performance.now() - t0).toFixed(0)} ms in the worker's client (${JSON.stringify(report.ms)})`);
      assert.deepEqual(stages, ['cheap', 'form', 'grid', 'gates', 'cells', 'preview']);
      assert.deepEqual(mesh?.nodes, meshJson(gridOf(name), { width: 1, height: 1 }).nodes);
      assert.deepEqual([report.verdict, cells?.cells.length, preview !== undefined], ['ok', 210, true]);
      const t1 = performance.now();
      const { image, payload } = await client.reprocess(rgba(fixture(name)), mesh as NonNullable<typeof mesh>);
      console.log(`${name}: reprocess ${(performance.now() - t1).toFixed(0)} ms`);
      const here = reprocess(fixture(name), mesh as NonNullable<typeof mesh>);
      assert.deepEqual(payload, here.payload);
      assert.equal(Buffer.compare(Buffer.from(image.data.buffer), Buffer.from(here.image.data.buffer as ArrayBuffer)), 0);
      assert.equal(latticeSays(payload, { ...image, channels: 4, data: new Uint8Array(image.data.buffer) }), 'ok');
    }
  } finally { client.dispose(); }
});

test('a real worker shrinks a larger raster to the work size itself, by area', async () => {
  const big = drawChart({ width: 3400 }).image;
  const client = createClient(nodeWorker);
  try {
    const { report, mesh } = await client.check(rgba(big), { budgetMs: 0 });
    const here = runCheck(shrink(big, 1700).image, { budgetMs: 0, picture: { width: big.width, height: big.height } });
    assert.deepEqual([report.verdict, report.picture.width, report.work.width], ['ok', 3400, 1700]);
    assert.deepEqual(mesh?.nodes, here.mesh?.nodes);
  } finally { client.dispose(); }
});

privateTest('each picture at its own size, as a browser now sends it: the mesh of its 1700 px copy', () => {
  for (const name of FIXTURES) {
    const { mesh, report } = runCheck(fixture(name), { cells: 'none', budgetMs: 0 });
    assert.deepEqual([report.work.width, mesh?.nodes], [1700, meshJson(gridOf(name), { width: 1, height: 1 }).nodes], name);
  }
});

test('the buffer is transferred; a view into a larger one is copied first', async () => {
  const f = fake((m, reply) => reply({ id: m.id, error: { name: 'MeshMismatch', message: 'stop' } }));
  const client = createClient(f.make);
  const own = rgba({ width: 2, height: 2, channels: 4, data: new Uint8Array(16) });
  const shared = new Uint8ClampedArray(new ArrayBuffer(32), 8, 16);
  await assert.rejects(client.check(own), { name: 'MeshMismatch', message: 'stop' });
  await assert.rejects(client.check({ width: 2, height: 2, data: shared }), /stop/);
  assert.equal(shared.byteLength, 16);
  assert.deepEqual([f.made(), f.ended()], [1, 0], 'an error from the check keeps the worker');
});

test('time over: the last partial, unchecked; the next call builds a new worker', async () => {
  const partial = partialOf();
  const f = fake((m, reply) => reply({ ...partial, id: m.id }));
  const client = createClient(f.make, { timeoutMs: 40 });
  const r = await client.check(rgba(chart));
  assert.deepEqual([r.report.verdict, r.report.grid, r.mesh, r.report.work.width], ['unchecked', 'not-run', undefined, 1700]);
  assert.deepEqual([f.made(), f.ended()], [1, 1]);
  await client.check(rgba(chart));
  assert.equal(f.made(), 2);
});

test('time over with nothing received: a report of that one check', async () => {
  const client = createClient(fake(() => {}).make, { timeoutMs: 20 });
  const { report } = await client.check(rgba(chart), { picture: { width: 4000, height: 3000 } });
  assert.deepEqual([report.verdict, report.messages, report.picture.width], ['unchecked', [{ code: 'not-checked' }], 4000]);
});

test('a real worker is stopped by the time limit, whatever it is doing', async () => {
  const workers: Array<ReturnType<typeof nodeWorker>> = [];
  const client = createClient(() => { const w = nodeWorker(); workers.push(w); return w; }, { timeoutMs: 20 });
  // 20 ms: it cannot have read its modules, let alone searched
  const { report } = await client.check(rgba(chart), { budgetMs: 0 });
  assert.deepEqual([report.verdict, report.coverage, report.messages, workers.map((w) => w.terminated())], ['unchecked', 'cheap', [{ code: 'not-checked' }], [true]]);
  client.dispose();
});

test('a real worker, on the drawn chart: the result, the reprocessed picture, an error with its name', async () => {
  const client = createClient(nodeWorker);
  try {
    const { report, mesh } = await client.check(rgba(chart), { budgetMs: 0 });
    assert.equal(report.verdict, 'ok');
    const known = { ...mesh as NonNullable<typeof mesh>, picture: { width: chart.width, height: chart.height, sha256: SHA } };
    const { image, payload } = await client.reprocess({ ...rgba(chart), picture: { sha256: SHA } }, known);
    assert.equal(latticeSays(payload, { ...image, channels: 4, data: new Uint8Array(image.data.buffer) }), 'ok');
    await assert.rejects(client.reprocess({ ...rgba(chart), picture: { sha256: 'bb' } }, known), { name: 'MeshMismatch' });
    await assert.rejects(client.reprocess(rgba({ width: 10, height: 99, channels: 4, data: new Uint8Array(3960) }), known), { name: 'MeshMismatch' });
  } finally { client.dispose(); }
});

test('abort: before, during, while waiting, on dispose', async () => {
  const f = fake(() => {});
  const client = createClient(f.make, { timeoutMs: 0 });
  const r = (): Rgba => rgba({ width: 2, height: 2, channels: 4, data: new Uint8Array(16) });
  const aborted = { name: 'AbortError' };
  await assert.rejects(client.check(r(), { signal: AbortSignal.abort() }), aborted);
  assert.equal(f.made(), 0);
  const c = new AbortController(); const during = client.check(r(), { signal: c.signal }); c.abort();
  await assert.rejects(during, aborted);
  assert.deepEqual([f.made(), f.ended()], [1, 1]);
  // one that waits is taken out, and nothing else moves; one that runs goes with its worker, and the next has a new one
  const [a, b] = [new AbortController(), new AbortController()];
  const one = client.check(r(), { signal: a.signal }); const two = client.check(r(), { signal: b.signal }); const three = client.check(r()); const four = client.check(r());
  b.abort();
  await assert.rejects(two, aborted);
  assert.deepEqual([f.made(), f.ended()], [2, 1]);
  a.abort();
  await assert.rejects(one, aborted);
  assert.deepEqual([f.made(), f.ended()], [3, 2]);
  client.dispose();
  await assert.rejects(three, aborted); await assert.rejects(four, aborted);
  assert.deepEqual([f.made(), f.ended()], [3, 3]);
});

test('calls wait their turn, and none ends another', async () => {
  let inside = 0; let most = 0; const order: string[] = [];
  const f = fake((m, reply) => {
    inside++; most = Math.max(most, inside);
    setTimeout(() => {
      inside--; order.push(m.op);
      if (m.op === 'reprocess') reply({ id: m.id, done: true, image: { width: 1, height: 1, data: new ArrayBuffer(4) }, payload: {} as never });
      else reply({ id: m.id, done: true, result: { report: {} as never } });
    }, 15);
  });
  const client = createClient(f.make); const r = (): Rgba => rgba({ width: 2, height: 2, channels: 4, data: new Uint8Array(16) });
  const mesh = { picture: {} } as never;
  const done = await Promise.all([client.check(r()), client.reprocess(r(), mesh), client.check(r()), client.check(r())]);
  assert.deepEqual([done.length, most, f.made(), f.ended(), order], [4, 1, 1, 0, ['check', 'reprocess', 'check', 'check']]);
  // an error, a time-out, pixels that cannot be sent: the next still has its turn
  let n = 0;
  const g = fake((m, reply) => { n++; if (n === 1) reply({ id: m.id, error: { name: 'Error', message: 'one' } }); else if (n === 3) reply({ id: m.id, done: true, result: { report: {} as never } }); });
  const other = createClient(g.make, { timeoutMs: 60 });
  const bad = rgba({ width: 2, height: 2, channels: 4, data: new Uint8Array(16) });
  const results = await Promise.allSettled([other.check(r()), other.check(r()), other.check(r()), other.check({ ...bad, width: 3 })]);
  assert.deepEqual(results.map((x) => x.status), ['rejected', 'fulfilled', 'fulfilled', 'rejected']);
  assert.deepEqual([g.made(), g.ended()], [2, 1]);
  const locked = createClient(() => { const w: WorkerLike = { onmessage: null, onerror: null, terminate: () => {}, postMessage: () => { throw new DOMException('taken', 'DataCloneError'); } }; return w; });
  assert.deepEqual((await Promise.allSettled([locked.check(r()), locked.check(r())])).map((x) => x.status), ['rejected', 'rejected']);
});

test('the time limit counts from the call\'s own turn', async () => {
  const f = fake((m, reply) => { setTimeout(() => reply({ id: m.id, done: true, result: { report: { verdict: 'ok' } as never } }), 60); });
  const client = createClient(f.make, { timeoutMs: 150 }); const r = (): Rgba => rgba({ width: 2, height: 2, channels: 4, data: new Uint8Array(16) });
  const all = await Promise.all([1, 2, 3, 4].map(() => client.check(r())));
  assert.deepEqual([all.map((x) => x.report.verdict), f.ended()], [['ok', 'ok', 'ok', 'ok'], 0]);
});

test('pixels that are not the size said: an error, never a verdict', async () => {
  const f = fake(() => {}); const client = createClient(f.make); const bad = { name: 'BadPixels' };
  for (const [width, height, bytes] of [[1700, 1200, 16], [0, 0, 0], [NaN, 2, 16], [2, 2, 15], [2.5, 2, 20], [-2, -2, 16], [2, 2, 12]]) {
    const p = (): Rgba => ({ width, height, data: new Uint8ClampedArray(bytes) });
    await assert.rejects(client.check(p()), bad); await assert.rejects(client.reprocess(p(), { picture: {} } as never), bad);
    const out: WorkerReply[] = [];
    handle({ id: 1, op: 'check', raster: { width, height, data: new ArrayBuffer(bytes) }, options: {} }, (m) => out.push(m));
    assert.ok('error' in out[0] && out[0].error.name === 'BadPixels', `${width} ${height} ${bytes}`);
  }
  assert.equal(f.made(), 0);
});

test('a reprocessing needs the sha256 the mesh has', async () => {
  const f = fake((m, reply) => reply({ id: m.id, done: true, image: { width: 1, height: 1, data: new ArrayBuffer(4) }, payload: {} as never })); const client = createClient(f.make);
  const r = (sha256?: string): Parameters<typeof client.reprocess>[0] => ({ ...rgba({ width: 2, height: 2, channels: 4, data: new Uint8Array(16) }), ...(sha256 === undefined ? {} : { picture: { sha256 } }) });
  const mesh = (sha256?: string): never => ({ picture: { width: 2, height: 2, ...(sha256 === undefined ? {} : { sha256 }) } }) as never;
  const other = SHA.replace('a', 'c');
  for (const [p, m, ok] of [[SHA, SHA, true], [SHA.toUpperCase(), SHA, true], [undefined, undefined, true], [undefined, SHA, false], [SHA, undefined, false], [other, SHA, false], ['', SHA, false]] as Array<[string | undefined, string | undefined, boolean]>) {
    const run = client.reprocess(r(p), mesh(m));
    if (ok) await run; else await assert.rejects(run, { name: 'MeshMismatch' });
  }
});

test('a worker that fails to start', async () => {
  let w: WorkerLike | null = null;
  const client = createClient(() => (w = { onmessage: null, onerror: null, terminate: () => {}, postMessage: () => { setImmediate(() => w?.onerror?.({ message: 'no script' })); } }));
  await assert.rejects(client.check(rgba({ width: 2, height: 2, channels: 4, data: new Uint8Array(16) })), /no script/);
});

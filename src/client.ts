/** Runs checks in a worker the host builds: promises, a time limit, abort. */
import type { CheckOptions, CheckResult } from './check.ts';
import type { MeshPayload } from './mesh.ts';
import type { RectifyOptions } from './rectify.ts';
import { bareReport, cutShort } from './report.ts';
import type { ReprocessedPayload } from './reprocess.ts';
import { FC_35X6 } from './template.ts';
import { DEFAULT_BUDGET_MS } from './thresholds.ts';
import { sameFile, sized } from './payload.ts';
import type { WorkerReply, WorkerRequest } from './worker.ts';

/** What the client uses of a `Worker`. */
export interface WorkerLike { postMessage: (m: unknown, transfer: Transferable[]) => void; terminate: () => void; onmessage: ((e: any) => void) | null; onerror: ((e: any) => void) | null }
/** RGBA. The buffer is transferred: the caller cannot read it afterwards. */
export interface Rgba { width: number; height: number; data: Uint8ClampedArray }
/** `timeoutMs`: default the check's budget + 300; no limit for a budget of 0. */
export interface ClientOptions { timeoutMs?: number }
export interface Abortable { signal?: AbortSignal }

/** Calls wait their turn: one picture is in the worker at a time, and no call ends another. Only a call's own `signal`, and `dispose`, end it. */
export interface ChartPrepClient {
  /**
   * Rejects with an AbortError on `signal`, with NoWorker when none can be made, with BadPixels when the pixels are not the size said.
   * `raster.picture`: as `options.picture`. The time limit counts from the call's own turn.
   */
  check: (raster: Rgba & { picture?: CheckOptions['picture'] }, options?: Omit<CheckOptions, 'now'> & Abortable & { onStage?: (stage: string) => void }) => Promise<CheckResult>;
  /**
   * The picture to upload from the full-resolution original. No time limit. `picture.sha256`: needed when the mesh has one, and it must
   * be the same, else MeshMismatch; with none on either side only the size tells the pictures apart. Once the image is encoded the host must write the sha256 of that file in `payload.picture.sha256`: without it a server refuses the payload.
   */
  reprocess: (full: Rgba & { picture?: { sha256?: string } }, mesh: MeshPayload, options?: RectifyOptions & Abortable) => Promise<{ image: Rgba; payload: ReprocessedPayload }>;
  dispose: () => void;
}

/** What payloads and reports say they come from: known without the worker. */
export { LIB } from './version.ts';
export { FILES, checkPicture, outcomeOf, pointerOf } from './status.ts';
export type { Checked, Outcome, Pointer, Status, Why } from './status.ts';

const named = (name: string, message: string): Error => Object.assign(new Error(message), { name });
const abortError = (): Error => new DOMException('aborted', 'AbortError');

export function createClient (makeWorker: () => WorkerLike, clientOptions: ClientOptions = {}): ChartPrepClient {
  let worker: WorkerLike | null = null; let lastId = 0; let busy = false;
  const waiting: Array<() => void> = []; const open = new Set<() => void>();
  const kill = (): void => { worker?.terminate(); worker = null; };
  const next = (): void => { const start = waiting.shift(); busy = start !== undefined; start?.(); };

  /** Sends one request when its turn comes; `onReply` returns a value to resolve with, or undefined to go on. */
  function call<T> (request: (id: number) => WorkerRequest, pixels: Rgba, signal: AbortSignal | undefined, timeoutMs: number, onReply: (m: WorkerReply) => T | undefined, onTimeout: () => T): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (signal?.aborted === true) { reject(abortError()); return; }
      if (!sized(pixels.width, pixels.height, pixels.data.byteLength)) { reject(named('BadPixels', `${pixels.data.byteLength} bytes for ${pixels.width}x${pixels.height}`)); return; }
      let timer: ReturnType<typeof setTimeout> | undefined; let w: WorkerLike | null = null;
      const end = (then: () => void): void => {
        clearTimeout(timer); signal?.removeEventListener('abort', abort); open.delete(abort);
        const i = waiting.indexOf(start);
        if (i >= 0) { waiting.splice(i, 1); then(); return; }
        if (w !== null) { w.onmessage = null; w.onerror = null; }
        then(); next();
      };
      const abort = (): void => end(() => { if (w !== null) kill(); reject(abortError()); });
      const start = (): void => {
        try { worker ??= makeWorker(); } catch (e) { end(() => reject(named('NoWorker', String(e)))); return; }
        const id = ++lastId; w = worker;
        if (timeoutMs > 0) timer = setTimeout(() => end(() => { kill(); resolve(onTimeout()); }), timeoutMs);
        w.onmessage = ({ data }: { data: unknown }) => {
          const m = data as WorkerReply;
          if (m.id !== id) return;
          if ('error' in m) { end(() => reject(named(m.error.name, m.error.message))); return; }
          const v = onReply(m);
          if (v !== undefined) end(() => resolve(v));
        };
        w.onerror = (e: { message?: string } | null) => end(() => { kill(); reject(new Error(`worker: ${e?.message ?? 'failed'}`)); });
        try {
          const whole = pixels.data.byteLength === pixels.data.buffer.byteLength ? pixels.data.buffer : pixels.data.slice().buffer;
          const req = request(id) as Extract<WorkerRequest, { raster: unknown }>;
          req.raster = { width: pixels.width, height: pixels.height, data: whole as ArrayBuffer };
          w.postMessage(req, [whole as ArrayBuffer]);
        } catch (e) { end(() => reject(e)); }
      };
      signal?.addEventListener('abort', abort); open.add(abort);
      if (busy) waiting.push(start); else { busy = true; start(); }
    });
  }
  const noPixels = { width: 0, height: 0, data: new ArrayBuffer(0) };

  return {
    check (raster, options = {}) {
      const { signal, onStage, ...own } = options; const picture = own.picture ?? raster.picture;
      const rest: typeof own = picture === undefined ? own : { ...own, picture };
      const budgetMs = rest.budgetMs ?? DEFAULT_BUDGET_MS; let started = 0;
      const timeoutMs = clientOptions.timeoutMs ?? (budgetMs === 0 ? 0 : budgetMs + 300);
      const size = { width: raster.width, height: raster.height };
      let last: CheckResult | null = null;
      return call<CheckResult>((id) => { started = performance.now(); return { id, op: 'check', raster: noPixels, options: rest }; }, raster, signal, timeoutMs, (m) => {
        if ('stage' in m) { last = m.partial; onStage?.(m.stage); return undefined; }
        return 'result' in m ? m.result : undefined;
      }, () => {
        const ms = performance.now() - started;
        const { width, height } = rest.picture ?? size;
        const partial = last ?? { report: bareReport((rest.template ?? FC_35X6).id, { code: 'not-checked', level: 'warn', basis: 'threshold', provisional: true }, { width, height }, size, ms) };
        return { ...partial, report: cutShort(partial.report, ms, budgetMs) };
      });
    },
    reprocess (full, mesh, options = {}) {
      const { signal, ...rest } = options; const a = full.picture?.sha256; const b = mesh.picture.sha256;
      if ((a !== undefined || b !== undefined) && !sameFile(a, b)) return Promise.reject(named('MeshMismatch', 'the mesh is of another picture'));
      return call<{ image: Rgba; payload: ReprocessedPayload }>((id) => ({ id, op: 'reprocess', raster: noPixels, mesh, options: rest }), full, signal, 0, (m) => {
        return 'image' in m ? { image: { width: m.image.width, height: m.image.height, data: new Uint8ClampedArray(m.image.data) }, payload: m.payload } : undefined;
      }, () => { throw new Error('no time limit'); });
    },
    // the last first: the end of one starts the next
    dispose () { for (const abort of [...open].reverse()) abort(); kill(); }
  };
}

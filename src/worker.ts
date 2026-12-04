/** Worker entry: one check or one reprocessing per message. */
import type { Raster } from './core/raster.ts';
import { runCheck } from './check.ts';
import type { CheckOptions, CheckResult, Stage } from './check.ts';
import type { MeshPayload } from './mesh.ts';
import { sized } from './payload.ts';
import type { RectifyOptions } from './rectify.ts';
import { reprocess } from './reprocess.ts';
import type { ReprocessedPayload } from './reprocess.ts';
import { LIB } from './version.ts';

/** RGBA, the buffer transferred. */
export interface PixelBuffer { width: number; height: number; data: ArrayBuffer }
export type WorkerRequest = { id: number; op: 'check'; raster: PixelBuffer; options: CheckOptions }
  | { id: number; op: 'reprocess'; raster: PixelBuffer; mesh: MeshPayload; options: RectifyOptions }
  | { id: number; op: 'ping' };
export type WorkerReply = { id: number; stage: Stage; partial: CheckResult }
  | { id: number; done: true; result: CheckResult }
  | { id: number; done: true; image: PixelBuffer; payload: ReprocessedPayload }
  | { id: number; error: { name: string; message: string } } | { id: number; pong: true; lib: string };

export function handle (req: WorkerRequest, post: (m: WorkerReply, transfer?: Transferable[]) => void): void {
  try {
    if (req.op === 'ping') { post({ id: req.id, pong: true, lib: LIB }); return; }
    if (!sized(req.raster.width, req.raster.height, req.raster.data.byteLength)) throw Object.assign(new Error('the pixels are not the size said'), { name: 'BadPixels' });
    const raster: Raster = { width: req.raster.width, height: req.raster.height, channels: 4, data: new Uint8Array(req.raster.data) };
    if (req.op === 'reprocess') {
      const { image, payload } = reprocess(raster, req.mesh, req.options);
      const data = image.data.buffer as ArrayBuffer;
      post({ id: req.id, done: true, image: { width: image.width, height: image.height, data }, payload }, [data]);
      return;
    }
    // the preview goes with the last reply only
    const result = runCheck(raster, req.options, (stage, { preview: _, ...partial }) => post({ id: req.id, stage, partial }));
    post({ id: req.id, done: true, result }, result.preview === undefined ? [] : [result.preview.data.buffer as ArrayBuffer]);
  } catch (e) {
    post({ id: req.id, error: e instanceof Error ? { name: e.name, message: e.message } : { name: 'Error', message: String(e) } });
  }
}

interface Scope { WorkerGlobalScope?: unknown; onmessage: ((e: { data: WorkerRequest }) => void) | null; postMessage: (m: unknown, transfer?: Transferable[]) => void }
const scope = globalThis as unknown as Scope;
// a browser worker: node's own workers have no such name
if (scope.WorkerGlobalScope !== undefined) scope.onmessage = (e) => handle(e.data, (m, transfer) => scope.postMessage(m, transfer ?? []));

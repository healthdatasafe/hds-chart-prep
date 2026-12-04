/** The files to upload. */
import type { Rgba } from '../client.ts';
import type { MeshPayload } from '../mesh.ts';
import type { ReprocessedPayload } from '../reprocess.ts';
import { canvas, free, sha256Of } from './decode.ts';
import type { Ctx } from './decode.ts';

/** `quality`: JPEG, 0.95 by default: the picture is already a second encode of the original. `maxBytes`: of the encoded picture. */
export interface FinishOptions { quality?: number; maxBytes?: number; signal?: AbortSignal }
/** `blob`: the reprocessed picture; none when it could not be made or is too large, and `payload` is then the original's mesh alone. `json`: the payload as a file. */
export interface Finished { blob?: Blob; json: Blob; payload: ReprocessedPayload | MeshPayload }

/** The quality of the second try, when the first is over `maxBytes`. */
const SECOND = 0.85;

async function encoded (ctx: Ctx, quality: number): Promise<Blob | null> {
  const c = ctx.canvas;
  const blob = 'convertToBlob' in c ? await c.convertToBlob({ type: 'image/jpeg', quality }) : await new Promise<Blob | null>((resolve) => { c.toBlob(resolve, 'image/jpeg', quality); });
  return blob?.type === 'image/jpeg' ? blob : null;
}

/**
 * Encodes what `client.reprocess` gave, and writes the file's sha256 into the payload before the payload becomes a file. Needs a secure
 * context. Rejects only on `signal`.
 */
export async function finishReprocessed (result: { image: Rgba; payload: ReprocessedPayload }, options: FinishOptions = {}): Promise<Finished> {
  const { quality = 0.95, maxBytes = Infinity, signal } = options; const { image } = result;
  const file = (payload: Finished['payload'], blob?: Blob): Finished => ({ ...(blob === undefined ? {} : { blob }), json: new Blob([JSON.stringify(payload)], { type: 'application/json' }), payload });
  signal?.throwIfAborted();
  let ctx: Ctx | null = null; let blob: Blob | null = null; let sha256 = '';
  try {
    ctx = canvas(image.width, image.height);
    ctx.putImageData(new ImageData(image.data as Uint8ClampedArray<ArrayBuffer>, image.width, image.height), 0, 0);
    blob = await encoded(ctx, quality);
    if (blob !== null && blob.size > maxBytes && quality > SECOND && signal?.aborted !== true) blob = await encoded(ctx, SECOND);
    if (blob !== null && blob.size <= maxBytes && signal?.aborted !== true) sha256 = await sha256Of(blob);
  } catch { blob = null; } finally { if (ctx !== null) free(ctx.canvas); }
  signal?.throwIfAborted();
  if (blob === null || sha256 === '') return file(result.payload.original);
  return file({ ...result.payload, picture: { ...result.payload.picture, sha256 } }, blob);
}

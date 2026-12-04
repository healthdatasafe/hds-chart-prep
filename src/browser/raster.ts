/** The pixels of a canvas or of image data. Apart from finish.ts, so that the client entry holds nothing more of the browser's. */
import type { Rgba } from '../client.ts';
import type { MeshPayload } from '../mesh.ts';

export type PixelSource = ImageData | HTMLCanvasElement | OffscreenCanvas;

const unreadable = (why: string, cause?: unknown): Error => Object.assign(new Error(`the pixels cannot be read: ${why}`, { cause }), { name: 'PixelsUnreadable' });

/**
 * The pixels, copied: `client.check` and `client.reprocess` take them away, so one call for each. `file.sha256`: of the file the host
 * encodes from that canvas; it goes into the payload. Throws PixelsUnreadable: it says nothing of the picture, which may well be sent.
 */
export function rasterOf (source: PixelSource, file: { sha256?: string } = {}): Rgba & { picture: MeshPayload['picture'] } {
  const { width, height } = source; let data: Uint8ClampedArray;
  try {
    if ('getContext' in source) {
      const ctx = source.getContext('2d') as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
      if (ctx === null) throw unreadable('no 2d context');
      data = ctx.getImageData(0, 0, width, height).data as Uint8ClampedArray;
    } else data = source.data.slice() as Uint8ClampedArray;
  } catch (e) { throw (e as Error).name === 'PixelsUnreadable' ? e : unreadable((e as Error).name, e); }
  // a canvas whose memory was taken back reads as transparent
  let i = 3;
  while (i < data.length && data[i] === 0) i += 4;
  if (i >= data.length) throw unreadable('nothing in them');
  return { width, height, data, picture: { width, height, ...(file.sha256 === undefined ? {} : { sha256: file.sha256 }) } };
}

/** A picture file as pixels, as displayed. */
import type { Size } from '../geometry.ts';
import type { MeshPayload } from '../mesh.ts';
import { bareReport } from '../report.ts';
import type { QualityReport } from '../report.ts';
import { FC_35X6 } from '../template.ts';
import { LIMITS } from '../thresholds.ts';
import { readHeader, sniffType } from './header.ts';

export type DecodeRefusal = 'decode-failed' | 'decode-unsupported' | 'decode-too-large';
export type DecodeWhy = 'heic' | 'type' | 'mirrored' | 'megapixels';

export class DecodeRefused extends Error {
  readonly code: DecodeRefusal;
  readonly why?: DecodeWhy;
  constructor (code: DecodeRefusal, why?: DecodeWhy, cause?: unknown) {
    super(`${code}${why === undefined ? '' : ` (${why})`}`, { cause });
    this.name = 'DecodeRefused';
    this.code = code;
    this.why = why;
  }
}

export interface DecodeOptions {
  /** The check's long side, default 1700: the pixels returned are larger (`decodeSize`), the worker shrinks them. Give the check the same. */
  workSide?: number;
  /** Pixels decoded whole whatever their long side. Default `NATIVE_PIXELS`. */
  nativePixels?: number;
  maxPixels?: number;
  accept?: string[];
  /** SHA-256 of the file in `picture`. Needs a secure context. */
  fingerprint?: boolean;
}
export interface DecodedPixels { raster: { width: number; height: number; data: Uint8ClampedArray }; picture: MeshPayload['picture']; type: string }
/** `full`: the picture at its own size (24 megapixels at most by default: more cannot reach the reprocessed picture), decoded again. */
export interface Decoded extends DecodedPixels { full: (options?: { maxPixels?: number }) => Promise<DecodedPixels> }

export type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export function canvas (width: number, height: number): Ctx {
  const c = typeof OffscreenCanvas === 'undefined' ? Object.assign(document.createElement('canvas'), { width, height }) : new OffscreenCanvas(width, height);
  const ctx = c.getContext('2d', { willReadFrequently: true }) as Ctx | null;
  if (ctx === null) throw new DecodeRefused('decode-failed');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

/** Gives the canvas's memory back at once: some browsers count it per page and free it late. */
export function free (c: Ctx['canvas']): void { c.width = 0; c.height = 0; }

/** The bitmap at a smaller size, in halves first: one large step would skip the thin lines. */
function scaled (bitmap: ImageBitmap, width: number, height: number): Uint8ClampedArray {
  let from: ImageBitmap | Ctx['canvas'] = bitmap;
  while (from.width / 2 > width) {
    const half = canvas(Math.round(from.width / 2), Math.round(from.height / 2));
    half.drawImage(from, 0, 0, half.canvas.width, half.canvas.height);
    if (from !== bitmap) free(from as Ctx['canvas']);
    from = half.canvas;
  }
  const ctx = canvas(width, height);
  ctx.drawImage(from, 0, 0, width, height);
  if (from !== bitmap) free(from as Ctx['canvas']);
  const { data } = ctx.getImageData(0, 0, width, height);
  free(ctx.canvas);
  return data;
}

/** A 12-megapixel photograph is decoded whole: 52 MB of pixels at most go to the worker. */
export const NATIVE_PIXELS = 13e6;

/**
 * The size a picture is decoded to for a check at `workSide`: its own when its long side is at most twice that or its pixels at most
 * `nativePixels`, else a long side of twice that. Never the work size: the worker shrinks the rest of the way by area, as a server does,
 * since a browser's scaler can move a chart's lines by a row.
 */
export function decodeSize (width: number, height: number, workSide = 1700, nativePixels = NATIVE_PIXELS): { width: number; height: number } {
  const long = Math.max(width, height); const side = 2 * workSide;
  if (long <= side || width * height <= nativePixels) return { width, height };
  const short = Math.max(1, Math.round(Math.min(width, height) * side / long));
  return width >= height ? { width: side, height: short } : { width: short, height: side };
}

/** The bitmap at its own size, or at what `maxPixels` allows, in strips: a phone's canvas cannot hold every picture whole. */
function whole (bitmap: ImageBitmap, maxPixels: number): { width: number; height: number; data: Uint8ClampedArray } {
  const s = Math.min(1, Math.sqrt(maxPixels / (bitmap.width * bitmap.height)));
  const width = Math.round(bitmap.width * s); const height = Math.round(bitmap.height * s); const strip = Math.min(height, 1024);
  const out = new Uint8ClampedArray(width * height * 4); const step = bitmap.height / height;
  const ctx = canvas(width, strip);
  for (let y = 0; y < height; y += strip) {
    const h = Math.min(strip, height - y);
    ctx.drawImage(bitmap, 0, y * step, bitmap.width, h * step, 0, 0, width, h);
    out.set(ctx.getImageData(0, 0, width, h).data, y * width * 4);
  }
  free(ctx.canvas);
  return { width, height, data: out };
}

/** A JPEG of 2 by 1 grey pixels whose tag turns it into 1 by 2. */
export function taggedPixel (): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob('/9j/4QAiRXhpZgAATU0AKgAAAAgAAQESAAMAAAABAAYAAAAAAAD/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAALCAABAAIBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AP//Z'), (c) => c.charCodeAt(0));
}

let tag: Promise<boolean> | null = null;
/** Whether this browser applies the orientation tag when it decodes; asked once, at the first picture with a tag. */
function appliesTag (): Promise<boolean> {
  tag ??= createImageBitmap(new Blob([taggedPixel()], { type: 'image/jpeg' }), { imageOrientation: 'from-image' })
    .then((b) => { const turned = b.width === 1 && b.height === 2; b.close(); return turned; }, () => false);
  return tag;
}

/** The SHA-256 of a file, hexadecimal: what a payload's `picture.sha256` holds. Needs a secure context. */
export async function sha256Of (file: Blob): Promise<string> {
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
  return Array.from(sum, (v) => v.toString(16).padStart(2, '0')).join('');
}

/** JPEG and PNG by default; mirrored and oversized pictures are refused before any decoding. Throws DecodeRefused. */
export async function decodeForCheck (file: Blob, options: DecodeOptions = {}): Promise<Decoded> {
  const { workSide = 1700, nativePixels = NATIVE_PIXELS, maxPixels = LIMITS.maxMegapixels[0] * 1e6, accept = ['image/jpeg', 'image/png'], fingerprint = false } = options;
  const head = new Uint8Array(await file.slice(0, 128 * 1024).arrayBuffer());
  const type = sniffType(head);
  if (!accept.includes(type)) throw new DecodeRefused('decode-unsupported', type === 'image/heic' ? 'heic' : 'type');
  const { width, height, orientation } = readHeader(head);
  if (width !== undefined && height !== undefined && width * height > maxPixels) throw new DecodeRefused('decode-too-large', 'megapixels');
  if ([2, 4, 5, 7].includes(orientation)) throw new DecodeRefused('decode-unsupported', 'mirrored');

  if (orientation !== 1 && !await appliesTag()) throw new DecodeRefused('decode-failed');

  let picture: MeshPayload['picture'] = { width: 0, height: 0 };
  const decode = async <T>(use: (b: ImageBitmap) => T): Promise<T> => {
    let bitmap: ImageBitmap;
    try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { throw new DecodeRefused('decode-failed', undefined, e); }
    try {
      if (bitmap.width * bitmap.height > maxPixels) throw new DecodeRefused('decode-too-large', 'megapixels');
      // a browser that leaves the tag out would put every coordinate in another frame
      if (width !== undefined && orientation >= 5 && bitmap.width === width && width !== height) throw new DecodeRefused('decode-failed');
      return use(bitmap);
    } finally { bitmap.close(); }
  };
  const raster = await decode((b) => {
    picture = { width: b.width, height: b.height, ...(orientation === 1 ? {} : { exifOrientation: orientation }) };
    const { width: w, height: h } = decodeSize(b.width, b.height, workSide, nativePixels);
    return w === b.width && h === b.height ? whole(b, w * h) : { width: w, height: h, data: scaled(b, w, h) };
  });
  if (fingerprint) {
    picture.sha256 = await sha256Of(file);
  }
  return { raster, picture, type, full: async ({ maxPixels: most = 24e6 } = {}) => ({ raster: await decode((b) => whole(b, most)), picture, type }) };
}

/** The report of a file that could not be decoded: one check, a block. */
export function reportOfRefusal (e: DecodeRefused, picture: Size = { width: 0, height: 0 }): QualityReport {
  return bareReport(FC_35X6.id, { code: e.code, level: 'block', basis: 'certain', provisional: false, ...(e.why === undefined ? {} : { detail: e.why }) }, picture, { width: 0, height: 0 });
}

/** Damage done to a picture, for tests. */
import type { Raster } from '../core/raster.ts';

export function crop (r: Raster, x0: number, y0: number, x1: number, y1: number): Raster {
  x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0)); x1 = Math.min(r.width, Math.round(x1)); y1 = Math.min(r.height, Math.round(y1));
  const w = x1 - x0; const h = y1 - y0; const c = r.channels; const out = new Uint8Array(w * h * c);
  for (let y = 0; y < h; y++) out.set(r.data.subarray(((y + y0) * r.width + x0) * c, ((y + y0) * r.width + x0 + w) * c), y * w * c);
  return { width: w, height: h, channels: c, data: out };
}

/** Gaussian blur of `sigma` px over the pixel columns from `x0` to `x1`. */
export function blur (r: Raster, sigma: number, x0 = 0, x1 = r.width): Raster {
  if (sigma <= 0) return r;
  const { width: w, height: h, channels: c } = r; const R = Math.ceil(3 * sigma);
  const k = Array.from({ length: 2 * R + 1 }, (_, i) => Math.exp(-((i - R) ** 2) / (2 * sigma * sigma)));
  const sum = k.reduce((a, b) => a + b, 0);
  const pass = (src: Uint8Array, horizontal: boolean): Uint8Array => {
    const out = new Uint8Array(src);
    for (let y = 0; y < h; y++) {
      for (let x = horizontal ? 0 : x0; x < (horizontal ? w : x1); x++) {
        for (let q = 0; q < Math.min(3, c); q++) {
          let v = 0;
          for (let i = -R; i <= R; i++) {
            const xx = horizontal ? Math.min(w - 1, Math.max(0, x + i)) : x; const yy = horizontal ? y : Math.min(h - 1, Math.max(0, y + i));
            v += k[i + R] * src[(yy * w + xx) * c + q];
          }
          out[(y * w + x) * c + q] = Math.round(v / sum);
        }
      }
    }
    return out;
  };
  const both = pass(pass(r.data, true), false);
  const out = new Uint8Array(r.data);
  for (let y = 0; y < h; y++) out.set(both.subarray((y * w + x0) * c, (y * w + x1) * c), (y * w + x0) * c);
  return { ...r, data: out };
}

export function blank (w: number, h: number, v = 255): Raster {
  return { width: w, height: h, channels: 4, data: new Uint8Array(w * h * 4).fill(v) };
}

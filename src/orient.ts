/** The tilt of a page from the direction of its edges, and a rotation by any angle. */
import { gray, shrink } from './core/raster.ts';
import type { Raster } from './core/raster.ts';
import type { Pose } from './geometry.ts';

/** Tilt of the page's lines in degrees, clockwise, -45 to 45 (modulo 90); `strength`: the peak's share of the edge weight. */
export function estimateAngle (raster: Raster, maxSide = 700): { deg: number; strength: number } | null {
  const { image: im } = shrink(raster, maxSide);
  const g = gray(im); const { width: w, height: h } = im;
  const BINS = 360; const hist = new Float64Array(BINS); let total = 0;
  for (let y = 1; y + 1 < h; y++) {
    for (let x = 1; x + 1 < w; x++) {
      const i = y * w + x;
      const gx = g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - 1] - g[i + w - 1];
      const gy = g[i + w - 1] + 2 * g[i + w] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - w] - g[i - w + 1];
      const m = Math.hypot(gx, gy);
      if (m < 60) continue;
      const a = ((Math.atan2(gy, gx) * 180 / Math.PI) % 90 + 90) % 90;
      hist[Math.min(BINS - 1, Math.floor(a * BINS / 90))] += m; total += m;
    }
  }
  if (total === 0) return null;
  const R = 6; const at = (k: number): number => hist[((k % BINS) + BINS) % BINS];
  let best = 0; let top = -1;
  for (let k = 0; k < BINS; k++) {
    let s = 0;
    for (let d = -R; d <= R; d++) s += at(k + d) * (1 - Math.abs(d) / (R + 1));
    if (s > top) { top = s; best = k; }
  }
  // the peak's centre, each bin weighted by its square
  let weight = 0; let offset = 0; let near = 0;
  for (let d = -R; d <= R; d++) { const v = at(best + d); weight += v * v; offset += v * v * d; near += v; }
  let deg = (best + 0.5 + (weight === 0 ? 0 : offset / weight)) * 90 / BINS;
  if (deg > 45) deg -= 90;
  return { deg, strength: near / total };
}

/** Long side of the copy the tilt is corrected on, at most. Shrunk by a whole factor: uneven blocks bend thin lines. */
const SMALL = 900;

/**
 * The tilt, corrected: a single estimate leans towards 0, so the small copy is rotated by it and looked at again, until little is
 * left. `residual`: what the last look still saw.
 */
export function estimateTilt (raster: Raster): { deg: number; residual: number; strength: number } | null {
  const long = Math.max(raster.width, raster.height);
  const small = shrink(raster, long / Math.ceil(long / SMALL)).image;
  const first = estimateAngle(small, SMALL);
  if (first === null) return null;
  let deg = first.deg; let residual = first.deg;
  for (let round = 0; round < 4 && Math.abs(residual) >= 0.5; round++) {
    const next = estimateAngle(preRotate(small, -deg).image, Infinity);
    if (next === null) break;
    residual = next.deg; deg += residual;
  }
  // more than a half quarter turn is a quarter turn less: the search tries them all
  if (Math.abs(deg) > 45) deg -= 90 * Math.sign(deg);
  return { deg, residual, strength: first.strength };
}

/** The raster rotated by `deg` clockwise about its centre: bilinear, canvas grown to fit, white around. */
export function preRotate (raster: Raster, deg: number): { image: Raster; pose: Pose } {
  const t = deg * Math.PI / 180; const c = Math.cos(t); const s = Math.sin(t);
  const { width: w, height: h, channels: ch, data: d } = raster;
  const W = Math.ceil(Math.abs(w * c) + Math.abs(h * s)); const H = Math.ceil(Math.abs(w * s) + Math.abs(h * c));
  const out = new Uint8Array(W * H * ch).fill(255);
  for (let y = 0; y < H; y++) {
    const v = y + 0.5 - H / 2;
    for (let x = 0; x < W; x++) {
      const u = x + 0.5 - W / 2;
      const sx = u * c + v * s + w / 2 - 0.5; const sy = v * c - u * s + h / 2 - 0.5;
      const x0 = Math.floor(sx); const y0 = Math.floor(sy);
      if (x0 < 0 || y0 < 0 || x0 + 1 >= w || y0 + 1 >= h) continue;
      const fx = sx - x0; const fy = sy - y0; const p = (y0 * w + x0) * ch; const n = p + w * ch; const o = (y * W + x) * ch;
      for (let q = 0; q < ch; q++) out[o + q] = (1 - fy) * ((1 - fx) * d[p + q] + fx * d[p + ch + q]) + fy * ((1 - fx) * d[n + q] + fx * d[n + ch + q]) + 0.5;
    }
  }
  return { image: { width: W, height: H, channels: ch, data: out }, pose: { preRotationDeg: deg, source: { width: w, height: h }, rotated: { width: W, height: H } } };
}

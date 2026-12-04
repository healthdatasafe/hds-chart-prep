/** Straightens a page through its mesh: each mesh cell is warped onto a regular lattice, so tilt, perspective and a fold go. */
import type { Grid } from './core/grid.ts';
import { sample } from './core/raster.ts';
import type { Pt, Raster } from './core/raster.ts';
import { dist, median, nodesOf } from './geometry.ts';

/**
 * The size of a column, and of each line's height, in the output: `max` (the default) the widest the column is anywhere on the grid,
 * so that no part of it has fewer pixels than in the picture; `median` the middle one, which shrinks the parts of the chart nearer the
 * camera; a number from 0 to 1, that quantile of them (0.95: the 95th percentile).
 */
export type Scale = 'median' | 'max' | number;
export interface RectifyOptions {
  /** Strip kept around the grid, in columns. */
  margin?: number;
  /** Longest side of the output; 0 = the picture's own resolution. */
  maxSide?: number;
  scale?: Scale;
}
/**
 * `xs`, `ys`: the lattice in pixels of `image` (RGBA), its first and last values the edges of the strip. `capped`: the factor `maxSide`
 * applied, 1 when it did not.
 */
export interface Rectified { image: Raster; xs: number[]; ys: number[]; capped: number }

/** The point past `p`, seen from `q`, by `length`. */
function past (p: Pt, q: Pt, length: number): Pt {
  const k = length / Math.max(1, dist(p, q));
  return [p[0] + (p[0] - q[0]) * k, p[1] + (p[1] - q[1]) * k];
}

/** The nodes and a strip of `margin` columns around them: one more node on every side, following the outer cells. */
export function grown (nodes: Pt[][], margin: number): { nodes: Pt[][]; pitch: number; strip: number } {
  const lines = nodes.length; const cols = nodes[0].length - 1;
  const pitch = median(nodes.flatMap((row) => row.slice(1).map((p, c) => dist(p, row[c])))); const strip = margin * pitch;
  const grow = (row: Pt[]): Pt[] => [past(row[0], row[1], strip), ...row, past(row[cols], row[cols - 1], strip)];
  return { nodes: [nodes[0].map((p, c) => past(p, nodes[2][c], strip)), ...nodes, nodes[lines - 1].map((p, c) => past(p, nodes[lines - 3][c], strip))].map(grow), pitch, strip };
}

/** Samples a side per output pixel when the output is smaller than the picture: their mean is the area's. */
const fineness = (k: number): number => Math.min(4, Math.ceil(1 / k - 1e-9));

/** The `q` quantile of `a`, between its values: 0.5 is the median. */
export function quantile (a: number[], q: number): number {
  const s = [...a].sort((x, y) => x - y); const at = q * (s.length - 1); const i = Math.floor(at);
  return i + 1 < s.length ? s[i] + (s[i + 1] - s[i]) * (at - i) : s[i];
}

/**
 * The output's column width and line heights, in pixels of the picture: per axis the chosen quantile of the widths each column has along
 * every line, and of the heights each line has across every column.
 */
export function latticeSize (nodes: Pt[][], scale: Scale = 'max'): { pitch: number; heights: number[] } {
  const q = scale === 'median' ? 0.5 : scale === 'max' ? 1 : scale;
  if (!(q >= 0 && q <= 1)) throw new RangeError(`scale ${scale}`);
  return {
    pitch: quantile(nodes.flatMap((row) => row.slice(1).map((p, c) => dist(p, row[c]))), q),
    heights: nodes.slice(1).map((row, r) => quantile(row.map((p, c) => dist(p, nodes[r][c])), q))
  };
}

/** `nodes` in pixels of `page`, in any turn: the output is upright when the nodes are in the chart's own order. */
export function warp (page: Raster, nodes: Pt[][], options: RectifyOptions = {}): Rectified {
  const margin = options.margin ?? 1.5; const maxSide = options.maxSide ?? 0;
  const cols = nodes[0].length - 1; const { nodes: mesh } = grown(nodes, margin);
  const { pitch, heights } = latticeSize(nodes, options.scale);
  // the strip is `margin` columns of the output: that is how the way back (original.ts) finds it
  const M = margin * pitch;
  const long = Math.max((cols + 2 * margin) * pitch, heights.reduce((a, b) => a + b, 0) + 2 * M);
  const k = maxSide > 0 ? Math.min(1, maxSide / long) : 1;
  const xs = [0]; for (let c = 0; c <= cols; c++) xs.push((M + c * pitch) * k); xs.push(xs[cols + 1] + M * k);
  const ys = [0, M * k]; for (const h of heights) ys.push(ys[ys.length - 1] + h * k); ys.push(ys[ys.length - 1] + M * k);
  const W = Math.round(xs[xs.length - 1]); const H = Math.round(ys[ys.length - 1]);
  const out = new Uint8Array(W * H * 4).fill(255);
  const { width: w, height: h, channels: ch, data: d } = page;
  const q1 = ch === 1 ? 0 : 1; const q2 = ch === 1 ? 0 : 2;
  const n = fineness(k);
  if (n > 1) return { image: averaged(page, mesh, xs, ys, W, H, n), xs, ys, capped: k };
  let r = 0;
  for (let y = 0; y < H; y++) {
    while (r + 2 < ys.length && y + 0.5 >= ys[r + 1]) r++;
    const t = (y + 0.5 - ys[r]) / (ys[r + 1] - ys[r]);
    const A = mesh[r]; const B = mesh[r + 1];
    for (let c = 0; c + 1 < xs.length; c++) {
      const xa = Math.max(0, Math.ceil(xs[c] - 0.5)); const xb = Math.min(W, Math.ceil(xs[c + 1] - 0.5));
      const lx = A[c][0] + (B[c][0] - A[c][0]) * t; const ly = A[c][1] + (B[c][1] - A[c][1]) * t;
      const rx = A[c + 1][0] + (B[c + 1][0] - A[c + 1][0]) * t; const ry = A[c + 1][1] + (B[c + 1][1] - A[c + 1][1]) * t;
      const span = xs[c + 1] - xs[c]; const dx = (rx - lx) / span; const dy = (ry - ly) / span;
      for (let x = xa; x < xb; x++) {
        const s = x + 0.5 - xs[c];
        const sx = lx + dx * s - 0.5; const sy = ly + dy * s - 0.5;
        const x0 = Math.floor(sx); const y0 = Math.floor(sy);
        if (x0 < 0 || y0 < 0 || x0 + 1 >= w || y0 + 1 >= h) continue;
        const fx = sx - x0; const fy = sy - y0; const p = (y0 * w + x0) * ch; const n = p + w * ch;
        const a = (1 - fx) * (1 - fy); const b = fx * (1 - fy); const e = (1 - fx) * fy; const f = fx * fy;
        const o = (y * W + x) * 4;
        out[o] = a * d[p] + b * d[p + ch] + e * d[n] + f * d[n + ch] + 0.5;
        out[o + 1] = a * d[p + q1] + b * d[p + ch + q1] + e * d[n + q1] + f * d[n + ch + q1] + 0.5;
        out[o + 2] = a * d[p + q2] + b * d[p + ch + q2] + e * d[n + q2] + f * d[n + ch + q2] + 0.5;
      }
    }
  }
  return { image: { width: W, height: H, channels: 4, data: out }, xs, ys, capped: k };
}

/** The same, each output pixel the mean of n by n samples. Outside the page: white. */
function averaged (page: Raster, mesh: Pt[][], xs: number[], ys: number[], W: number, H: number, n: number): Raster {
  const out = new Uint8Array(W * H * 4).fill(255);
  const sum = new Float32Array(W * 3); const px = new Uint8Array(3);
  let r = 0;
  for (let y = 0; y < H; y++) {
    sum.fill(0);
    for (let j = 0; j < n; j++) {
      const v = y + (j + 0.5) / n;
      while (r + 2 < ys.length && v >= ys[r + 1]) r++;
      const t = (v - ys[r]) / (ys[r + 1] - ys[r]); const A = mesh[r]; const B = mesh[r + 1];
      let c = 0;
      for (let i = 0; i < W * n; i++) {
        const u = (i + 0.5) / n;
        while (c + 2 < xs.length && u >= xs[c + 1]) c++;
        const s = (u - xs[c]) / (xs[c + 1] - xs[c]);
        const lx = A[c][0] + (B[c][0] - A[c][0]) * t; const ly = A[c][1] + (B[c][1] - A[c][1]) * t;
        const rx = A[c + 1][0] + (B[c + 1][0] - A[c + 1][0]) * t; const ry = A[c + 1][1] + (B[c + 1][1] - A[c + 1][1]) * t;
        sample(page, lx + (rx - lx) * s, ly + (ry - ly) * s, px, 0);
        const o = Math.floor(i / n) * 3;
        sum[o] += px[0]; sum[o + 1] += px[1]; sum[o + 2] += px[2];
      }
    }
    for (let x = 0; x < W; x++) for (let q = 0; q < 3; q++) out[(y * W + x) * 4 + q] = sum[x * 3 + q] / (n * n) + 0.5;
  }
  return { width: W, height: H, channels: 4, data: out };
}

export const rectify = (grid: Grid, options: RectifyOptions = {}): Rectified => warp(grid.page, nodesOf(grid), options);

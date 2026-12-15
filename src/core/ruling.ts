/** Line tools for any printed table: ink masks, near-vertical lines, regular runs of them, horizontal line profiles. */
import { gray } from './raster.ts';
import type { Pt, Raster } from './raster.ts';

/** Masks of a page: long vertical ink, long horizontal ink, all ink. */
export interface Maps { w: number; h: number; v: Uint8Array; hz: Uint8Array; thick: Uint8Array }

/** Pixels darker than their surroundings. */
export function inkOf (g: Uint8Array, w: number, h: number): Uint8Array {
  const I = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < w; x++) { s += g[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + s; } }
  const R = Math.max(8, Math.round(Math.max(w, h) / 90));
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - R); const y1 = Math.min(h, y + R + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - R); const x1 = Math.min(w, x + R + 1);
      const m = (I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
      if (g[y * w + x] < m * 0.93 - 2) out[y * w + x] = 1;
    }
  }
  return out;
}

/** Keeps ink belonging to long, thin, nearly vertical strokes. Lengths in px. */
export function runMask (ink: Uint8Array, w: number, h: number, len: number, maxThick: number): Uint8Array {
  const up = new Uint16Array(w * h); const down = new Uint16Array(w * h);
  const at = (a: Uint16Array, x: number, y: number): number => (x < 0 || x >= w || y < 0 || y >= h ? 0 : a[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ink[y * w + x] === 1) up[y * w + x] = 1 + Math.max(at(up, x, y - 1), at(up, x - 1, y - 1) - 2, at(up, x + 1, y - 1) - 2, 0);
  for (let y = h - 1; y >= 0; y--) for (let x = 0; x < w; x++) if (ink[y * w + x] === 1) down[y * w + x] = 1 + Math.max(at(down, x, y + 1), at(down, x - 1, y + 1) - 2, at(down, x + 1, y + 1) - 2, 0);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let x = 0;
    while (x < w) {
      if (ink[y * w + x] === 0) { x++; continue; }
      let e = x; while (e < w && ink[y * w + e] === 1) e++;
      if (e - x <= maxThick) for (let q = x; q < e; q++) if (up[y * w + q] + down[y * w + q] - 1 >= len) out[y * w + q] = 1;
      x = e;
    }
  }
  return out;
}

/** Swaps rows and columns. */
export function transpose (a: Uint8Array, w: number, h: number): Uint8Array {
  const o = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[x * h + y] = a[y * w + x];
  return o;
}

/** The masks of a raster. */
export function mapsOf (im: Raster): Maps {
  const { width: w, height: h } = im;
  const ink = inkOf(gray(im), w, h);
  const long = Math.max(w, h);
  const thickMax = Math.max(6, Math.round(long / 130));
  const v = runMask(ink, w, h, Math.round(long / 52), thickMax);
  const hz = transpose(runMask(transpose(ink, w, h), h, w, Math.round(long / 60), thickMax), h, w);
  return { w, h, v, hz, thick: ink };
}

/** A line given by its x at the first and last pixel rows, and its strength. */
export interface VLine { a: number; b: number; s: number }

/** Votes over slope and position, then keeps local maxima. */
export function verticalLines (m: Maps, y0: number, y1: number): VLine[] {
  const { w, h, v } = m;
  const slopes: number[] = []; for (let t = -0.36; t <= 0.361; t += 0.01) slopes.push(t);
  const ym = (y0 + y1) / 2;
  const acc = slopes.map(() => new Float32Array(w));
  for (let y = y0; y < y1; y += 1) {
    for (let x = 0; x < w; x++) {
      if (v[y * w + x] === 0) continue;
      for (let k = 0; k < slopes.length; k++) { const c = Math.round(x - slopes[k] * (y - ym)); if (c >= 0 && c < w) acc[k][c]++; }
    }
  }
  const best = new Float32Array(w); const bk = new Int16Array(w);
  for (let c = 0; c < w; c++) {
    for (let k = 0; k < slopes.length; k++) {
      const q = acc[k][c] + 0.6 * ((c > 0 ? acc[k][c - 1] : 0) + (c + 1 < w ? acc[k][c + 1] : 0));
      if (q > best[c]) { best[c] = q; bk[c] = k; }
    }
  }
  const need = (y1 - y0) * 0.35;
  const out: VLine[] = [];
  for (let c = 1; c + 1 < w; c++) {
    if (best[c] < need) continue;
    let top = true;
    for (let d = -5; d <= 5; d++) if (c + d >= 0 && c + d < w && (best[c + d] > best[c] || (best[c + d] === best[c] && d < 0))) { top = false; break; }
    if (!top) continue;
    const t = slopes[bk[c]];
    out.push({ a: c + t * (0 - ym), b: c + t * (h - ym), s: best[c] });
  }
  const strong = out.map((l) => l.s).sort((a, b) => b - a)[Math.min(out.length - 1, 24)] ?? 0;
  return out.filter((l) => l.s >= strong * 0.5);
}

/** x of a line at a height. */
export const xAt = (l: VLine, y: number, h: number): number => l.a + (l.b - l.a) * y / h;

/** Picks the longest run of lines with a regular step and numbers them from 0. */
export function chain (lines: VLine[], yRef: number, h: number, w: number): Array<{ i: number; line: VLine }> {
  const xs = lines.map((l) => xAt(l, yRef, h));
  const diffs: number[] = [];
  for (let k = 1; k < xs.length; k++) { const d = xs[k] - xs[k - 1]; if (d > w / 130) diffs.push(d); }
  if (diffs.length < 8) return [];
  let bestChain: Array<{ i: number; line: VLine }> = [];
  let bestValue = 0;
  const sorted = [...diffs].sort((a, b) => a - b);
  const seeds = new Set<number>();
  for (const q of [0.15, 0.3, 0.4, 0.5, 0.6, 0.75]) seeds.add(sorted[Math.floor(sorted.length * q)]);
  for (const d0 of seeds) {
    for (let start = 0; start < xs.length; start += Math.max(1, Math.floor(xs.length / 14))) {
      const walk = (dir: 1 | -1): Array<{ i: number; k: number }> => {
        const out: Array<{ i: number; k: number }> = [];
        let x = xs[start]; let d = d0; let i = 0; let miss = 0; let lastX = x; let lastI = 0;
        while (miss <= 2) {
          i += dir; x = lastX + dir * d * Math.abs(i - lastI);
          let b = -1; let bd = d * 0.24;
          for (let k = 0; k < xs.length; k++) { const e = Math.abs(xs[k] - x); if (e < bd) { bd = e; b = k; } }
          if (b === -1) { miss++; continue; }
          const step = Math.abs(xs[b] - lastX) / Math.abs(i - lastI);
          d = 0.75 * d + 0.25 * step;
          lastX = xs[b]; lastI = i; miss = 0; out.push({ i, k: b });
        }
        return out;
      };
      const all = [...walk(-1).reverse(), { i: 0, k: start }, ...walk(1)];
      const span = all[all.length - 1].i - all[0].i + 1;
      const value = all.length - 0.8 * (span - all.length);
      if (value > bestValue) { bestValue = value; bestChain = all.map((e) => ({ i: e.i, line: lines[e.k] })); }
    }
  }
  const par = [0, 1].map((k) => bestChain.filter((e) => Math.abs(e.i) % 2 === k));
  const mean = par.map((l) => (l.length === 0 ? 0 : l.reduce((a, e) => a + e.line.s, 0) / l.length));
  if (bestChain.length > 44 || Math.min(mean[0], mean[1]) < 0.5 * Math.max(mean[0], mean[1])) {
    if (bestChain.length > 44) bestChain = (mean[0] >= mean[1] ? par[0] : par[1]).map((e) => ({ i: Math.floor(e.i / 2), line: e.line }));
  }
  const min = Math.min(...bestChain.map((e) => e.i));
  return bestChain.map((e) => ({ i: e.i - min, line: e.line }));
}

/** Fits positions along an axis seen in perspective, as a function of the index. */
export function projective1d (pts: Array<[number, number]>): (i: number) => number {
  const n = pts.length; let A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; const b = [0, 0, 0];
  for (const [i, x] of pts) { const row = [i, 1, -i * x]; for (let k = 0; k < 3; k++) { b[k] += row[k] * x; for (let j = 0; j < 3; j++) A[k][j] += row[k] * row[j]; } }
  A = A.map((r) => [...r]);
  const s = solve3(A, b);
  if (s === null || n < 4) return (i) => pts[0][1] + (pts[n - 1][1] - pts[0][1]) * (i - pts[0][0]) / (pts[n - 1][0] - pts[0][0]);
  return (i) => (s[0] * i + s[1]) / (s[2] * i + 1);
}
/** A 3 by 3 linear system. */
export function solve3 (A: number[][], b: number[]): [number, number, number] | null {
  const d = (m: number[][]): number => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = d(A); if (Math.abs(D) < 1e-9) return null;
  const c = (k: number): number => d(A.map((r, i) => r.map((v, j) => (j === k ? b[i] : v))));
  return [c(0) / D, c(1) / D, c(2) / D];
}

/** How much of a segment has mask pixels within `tol` px. */
export function support (mask: Uint8Array, w: number, h: number, p: Pt, q: Pt, vertical: boolean, tol: number): number {
  const n = Math.max(2, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1])));
  // only the points that can meet the picture are looked at: the same share, the same count of points, without walking far outside it
  let from = 0; let to = n - 1;
  for (const [a, b, lo, hi] of [[p[0], q[0], vertical ? -tol - 2 : -2, vertical ? w + tol + 1 : w + 1], [p[1], q[1], vertical ? -2 : -tol - 2, vertical ? h + 1 : h + tol + 1]]) {
    if (a === b) { if (a < lo || a > hi) return 0; continue; }
    const k0 = (lo - a) / (b - a) * (n - 1); const k1 = (hi - a) / (b - a) * (n - 1);
    from = Math.max(from, Math.floor(Math.min(k0, k1))); to = Math.min(to, Math.ceil(Math.max(k0, k1)));
  }
  let hit = 0;
  for (let k = from; k <= to; k++) {
    const x = p[0] + (q[0] - p[0]) * k / (n - 1); const y = p[1] + (q[1] - p[1]) * k / (n - 1);
    for (let d = -tol; d <= tol; d++) {
      const xx = Math.round(vertical ? x + d : x); const yy = Math.round(vertical ? y : y + d);
      if (xx >= 0 && yy >= 0 && xx < w && yy < h && mask[yy * w + xx] === 1) { hit++; break; }
    }
  }
  return hit / n;
}

/** Strength and slope of a horizontal line at each y, between two column lines. */
export interface RowProfile { s: Float32Array; m: Float32Array; xc: number; x0: (y: number) => number; x1: (y: number) => number }

/** Scans every y with a range of slopes. */
export function rowProfile (m: Maps, left: VLine, right: VLine, globalSlope: number): RowProfile {
  const s = new Float32Array(m.h); const sl = new Float32Array(m.h);
  for (let y = 0; y < m.h; y++) {
    const xa = xAt(left, y, m.h); const xb = xAt(right, y, m.h); const xc = (xa + xb) / 2;
    const n = 36;
    for (let t = globalSlope - 0.14; t <= globalSlope + 0.141; t += 0.0125) {
      let hit = 0;
      for (let k = 0; k <= n; k++) {
        const x = Math.round(xa + (xb - xa) * (0.04 + 0.92 * k / n)); const yy = Math.round(y + t * (x - xc));
        if (x < 0 || x >= m.w || yy < 1 || yy + 1 >= m.h) continue;
        if (m.hz[yy * m.w + x] === 1 || m.hz[(yy - 1) * m.w + x] === 1 || m.hz[(yy + 1) * m.w + x] === 1) hit++;
      }
      const f = hit / (n + 1);
      if (f > s[y]) { s[y] = f; sl[y] = t; }
    }
  }
  return { s, m: sl, xc: 0, x0: (y) => xAt(left, y, m.h), x1: (y) => xAt(right, y, m.h) };
}

/** Local maxima of a profile. */
export function peaks (p: RowProfile, min: number, gap: number): Array<{ y: number; s: number; m: number }> {
  const out: Array<{ y: number; s: number; m: number }> = [];
  for (let y = 1; y + 1 < p.s.length; y++) {
    if (p.s[y] < min) continue;
    let top = true;
    for (let d = -gap; d <= gap; d++) { const q = p.s[y + d] ?? 0; if (q > p.s[y] || (q === p.s[y] && d < 0)) { top = false; break; } }
    if (!top) continue;
    let e = y; while (e + 1 < p.s.length && p.s[e + 1] === p.s[y]) e++;
    out.push({ y: (y + e) / 2, s: p.s[y], m: p.m[Math.round((y + e) / 2)] });
  }
  return out;
}

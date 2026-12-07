/** Finds the printed lattice of a page: a header line of boxes, then rows of two boxes, whichever way the page is turned by 90 degrees. */
import { gray, rotate, shrink } from './raster.ts';
import type { Pt, Raster } from './raster.ts';

/** Id of the only layout this finder knows. */
export const TEMPLATE = 'fc-35x6';
export const COLS = 35;
export const ROWS = 6;
/** How many horizontal lines the layout prints. */
const HLINES = 2 + ROWS * 2;

/** A located lattice. `mesh` is in pixels of `page`, which is the input after `turns` quarter turns clockwise; its first index is the line, top to bottom, its second the column line. `quality` and `lineSupport` are shares, 0 to 1. */
export interface Grid {
  template: typeof TEMPLATE;
  turns: 0 | 1 | 2 | 3;
  page: Raster;
  mesh: Pt[][];
  cols: number;
  rows: number;
  quality: number;
  lineSupport: number[];
}
/** Why a page has no located lattice. `detail` is for logs. */
export interface GridRefusal { refused: 'no-grid' | 'partial-grid'; detail: string; quality?: number; seen?: number; side?: 'left' | 'bottom' | 'right' | 'top' }

/** Masks of a page: long vertical ink, long horizontal ink, all ink. */
export interface Maps { w: number; h: number; v: Uint8Array; hz: Uint8Array; thick: Uint8Array }

/** Pixels darker than their surroundings. */
function inkOf (g: Uint8Array, w: number, h: number): Uint8Array {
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
function runMask (ink: Uint8Array, w: number, h: number, len: number, maxThick: number): Uint8Array {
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
function transpose (a: Uint8Array, w: number, h: number): Uint8Array {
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
const xAt = (l: VLine, y: number, h: number): number => l.a + (l.b - l.a) * y / h;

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
function projective1d (pts: Array<[number, number]>): (i: number) => number {
  const n = pts.length; let A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; const b = [0, 0, 0];
  for (const [i, x] of pts) { const row = [i, 1, -i * x]; for (let k = 0; k < 3; k++) { b[k] += row[k] * x; for (let j = 0; j < 3; j++) A[k][j] += row[k] * row[j]; } }
  A = A.map((r) => [...r]);
  const s = solve3(A, b);
  if (s === null || n < 4) return (i) => pts[0][1] + (pts[n - 1][1] - pts[0][1]) * (i - pts[0][0]) / (pts[n - 1][0] - pts[0][0]);
  return (i) => (s[0] * i + s[1]) / (s[2] * i + 1);
}
/** A 3 by 3 linear system. */
function solve3 (A: number[][], b: number[]): [number, number, number] | null {
  const d = (m: number[][]): number => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = d(A); if (Math.abs(D) < 1e-9) return null;
  const c = (k: number): number => d(A.map((r, i) => r.map((v, j) => (j === k ? b[i] : v))));
  return [c(0) / D, c(1) / D, c(2) / D];
}

/** How much of a segment has mask pixels within `tol` px. */
function support (mask: Uint8Array, w: number, h: number, p: Pt, q: Pt, vertical: boolean, tol: number): number {
  const n = Math.max(2, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1])));
  let hit = 0;
  for (let k = 0; k < n; k++) {
    const x = p[0] + (q[0] - p[0]) * k / (n - 1); const y = p[1] + (q[1] - p[1]) * k / (n - 1);
    for (let d = -tol; d <= tol; d++) {
      const xx = Math.round(vertical ? x + d : x); const yy = Math.round(vertical ? y : y + d);
      if (xx >= 0 && yy >= 0 && xx < w && yy < h && mask[yy * w + xx] === 1) { hit++; break; }
    }
  }
  return hit / n;
}

/** Strength and slope of a horizontal line at each y, between two column lines. */
interface RowProfile { s: Float32Array; m: Float32Array; xc: number; x0: (y: number) => number; x1: (y: number) => number }

/** Scans every y with a range of slopes. */
function rowProfile (m: Maps, left: VLine, right: VLine, globalSlope: number): RowProfile {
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
function peaks (p: RowProfile, min: number, gap: number): Array<{ y: number; s: number; m: number }> {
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

/** Positions of the horizontal lines as a small parametric model. */
interface RowModel { y0: number; P: number; q: number; f: number; hd: number; score: number; rows: number }

/** Where the model puts a line. */
function rowY (md: RowModel, r: number): number {
  const t = r === 0 ? -md.hd : Math.floor((r - 1) / 2) + ((r - 1) % 2 === 0 ? 0 : md.f);
  return md.y0 + md.P * t + md.q * t * t;
}

/** Searches the parameters that explain the peaks. */
function fitRows (pk: Array<{ y: number; s: number }>, h: number, colW: number): RowModel | null {
  let best: RowModel | null = null;
  const near = (y: number, tol: number): number => { let b = 0; for (const p of pk) { const e = Math.abs(p.y - y); if (e < tol) b = Math.max(b, p.s * (1 - 0.5 * e / tol)); } return b; };
  for (let i = 0; i < pk.length; i++) {
    for (let j = i + 1; j < pk.length; j++) {
      for (let k = 1; k <= ROWS; k++) {
        const P = (pk[j].y - pk[i].y) / k;
        if (P < colW * 2 || P > colW * 6.5) continue;
        for (let start = 0; start + k <= ROWS; start++) {
          const y0 = pk[i].y - start * P;
          if (y0 < 0) continue;
          for (const hd of [0.2, 0.24, 0.28, 0.32]) {
            for (const f of [0.42, 0.46, 0.5, 0.54, 0.58]) {
              for (const q of [0, -0.01 * P, 0.01 * P]) {
                const md: RowModel = { y0: y0 + q * 0, P, q, f, hd, score: 0, rows: ROWS };
                let sc = 0; let visible = 0;
                for (let r = 0; r < HLINES; r++) { const y = rowY(md, r); if (y < 0 || y >= h) { sc -= 0.25; continue; } visible++; sc += near(y, P * 0.045) - 0.25; }
                if (visible >= 5 && (best === null || sc > best.score)) { md.score = sc; best = md; }
              }
            }
          }
        }
      }
    }
  }
  return best;
}

/** How much more colourful the upper boxes are than the lower ones. */
function stampContrast (im: Raster, mesh: Pt[][], rows: number, cols: number): number {
  const sat = (r: number, c: number): number => {
    let s = 0; let n = 0;
    for (let a = 0.25; a < 0.8; a += 0.25) {
      for (let b = 0.2; b < 0.75; b += 0.25) {
        const x = mesh[r][c][0] + (mesh[r][c + 1][0] - mesh[r][c][0]) * a + (mesh[r + 1][c][0] - mesh[r][c][0]) * b;
        const y = mesh[r][c][1] + (mesh[r + 1][c][1] - mesh[r][c][1]) * b + (mesh[r][c + 1][1] - mesh[r][c][1]) * a;
        const xx = Math.round(x); const yy = Math.round(y);
        if (xx < 0 || yy < 0 || xx >= im.width || yy >= im.height) continue;
        const o = (yy * im.width + xx) * im.channels; const R = im.data[o]; const G = im.data[o + 1]; const B = im.data[o + 2];
        const mx = Math.max(R, G, B); s += mx === 0 ? 0 : (mx - Math.min(R, G, B)) / mx; n++;
      }
    }
    return n === 0 ? 0 : s / n;
  };
  let d = 0; let n = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { d += sat(1 + r * 2, c) - sat(2 + r * 2, c); n++; }
  return n === 0 ? 0 : d / n;
}

/** One quarter turn with a lattice, and the cues used to judge it. */
interface Candidate { grid: Grid; value: number; numbered: number; contrast: number; overTop: number; leftCut: string | null; rightCut?: number; seen: number }

/** Builds the lattice of the input turned by `turns`, or says why it cannot. */
function tryOrientation (full: Raster, turns: 0 | 1 | 2 | 3): Candidate | GridRefusal {
  const page = rotate(full, turns);
  const { image: im, scale } = shrink(page, 1700);
  const m = mapsOf(im);
  const { w, h } = m;
  const lines = verticalLines(m, Math.round(h * 0.15), Math.round(h * 0.85));
  const ch = chain(lines, h / 2, h, w);
  if (ch.length < 12) return { refused: 'no-grid', detail: `${ch.length} evenly spaced lines` };
  const maxI = Math.max(...ch.map((c) => c.i));
  const fa = projective1d(ch.map((c) => [c.i, c.line.a])); const fb = projective1d(ch.map((c) => [c.i, c.line.b]));
  const lat = (i: number): VLine => {
    const own = ch.find((c) => c.i === i);
    const a = fa(i); const b = fb(i);
    if (own !== undefined && Math.abs(own.line.a - a) + Math.abs(own.line.b - b) < 0.5 * Math.abs(fa(1) - fa(0))) return { a: own.line.a * 0.5 + a * 0.5, b: own.line.b * 0.5 + b * 0.5, s: own.line.s };
    return { a, b, s: 0 };
  };
  const colW = (xAt(lat(maxI), h / 2, h) - xAt(lat(0), h / 2, h)) / maxI;
  const inkWidth = (l: VLine): number => {
    let s = 0; let n = 0;
    for (let y = Math.round(h * 0.2); y < h * 0.8; y += 3) {
      const x = Math.round(xAt(l, y, h)); let a = 0;
      for (let d = -7; d <= 7; d++) { const xx = x + d; if (xx >= 0 && xx < w && m.v[y * w + xx] === 1) a++; }
      if (a > 0) { s += a; n++; }
    }
    return n < 5 ? 0 : s / n;
  };
  const widths = Array.from({ length: maxI + 1 }, (_, i) => inkWidth(lat(i)));
  const hSpan = (i: number): number => {
    const l = lat(i); const r = lat(i + 1); let hit = 0;
    for (let y = 0; y < h; y++) { const x = Math.round(xAt(l, y, h) * 0.5 + xAt(r, y, h) * 0.5); if (x >= 0 && x < w && m.hz[y * w + x] === 1) hit++; }
    return hit;
  };
  const spans = Array.from({ length: maxI }, (_, i) => hSpan(i));
  const medSpan = [...spans].sort((a, b) => a - b)[Math.floor(spans.length / 2)];
  let lo = 0; let hi = maxI;
  while (lo < hi && spans[lo] < medSpan * 0.4) lo++;
  while (hi > lo && spans[hi - 1] < medSpan * 0.4) hi--;
  const lineYs = (i: number): number[] => {
    const l = lat(i); const r = lat(i + 1); const out: number[] = []; let from = -1;
    for (let y = 0; y <= h; y++) {
      const x = Math.round((xAt(l, y, h) + xAt(r, y, h)) / 2); const on = y < h && x >= 0 && x < w && m.hz[y * w + x] === 1;
      if (on && from < 0) from = y;
      if (!on && from >= 0) { out.push((from + y - 1) / 2); from = -1; }
    }
    return out;
  };
  if (hi < maxI && hi - lo < COLS && hi - lo >= 14) {
    const need = Math.min(HLINES, ...Array.from({ length: hi - lo }, (_, k) => lineYs(lo + k).length));
    if (need >= 8) {
      for (let prev = lineYs(hi - 1); hi < maxI && hi - lo < COLS; hi++) {
        const own = lineYs(hi);
        if (own.filter((y) => prev.some((z) => Math.abs(y - z) <= Math.max(3, colW * 0.14))).length < need) break;
        prev = own;
      }
    }
  }
  let bestOff = -1; let bestScore = -Infinity;
  const found = hi - lo;
  const ownLine = (i: number): boolean => ch.some((c) => c.i === i);
  const thin = [...widths].filter((x) => x > 0).sort((a, b) => a - b)[Math.floor(widths.filter((x) => x > 0).length / 2)] ?? 0;
  let label: number | undefined;
  for (let k = lo; k <= lo + 2 && k + 4 <= hi && label === undefined; k++) {
    if (ownLine(k) && widths[k] >= LABEL_FRAME * thin && !ownLine(k + 1) && widths[k + 1] === 0 && ownLine(k + 2) && ownLine(k + 3) && ownLine(k + 4)) label = k + 2;
  }
  if (found === COLS) bestOff = lo;
  else {
    for (let off = hi - COLS; off <= lo + 6; off++) {
      let s = 0; let n = 0; let o = 0; let k = 0;
      for (let i = Math.max(lo, off); i <= Math.min(hi, off + COLS); i++) { const d = i - off; if (d % 7 === 0) { s += widths[i]; n++; } else { o += widths[i]; k++; } }
      const contrast = n === 0 || k === 0 ? -1 : s / n - o / k;
      const overhang = Math.abs(Math.min(0, lo - off)) + Math.max(0, hi - (off + COLS)) + (off < lo ? (lo - off) * 0.4 : 0);
      const v = contrast - overhang * 0.25;
      if (v > bestScore) { bestScore = v; bestOff = off; }
    }
  }
  const labelMoved = label !== undefined && label !== bestOff;
  if (label !== undefined && !(labelMoved && Math.min(hi, label + COLS) - label >= COLS)) bestOff = label;
  const first = bestOff; const last = Math.min(hi, bestOff + COLS);
  if (first < lo) {
    const xl = xAt(lat(lo), h / 2, h);
    let on = 0;
    for (let y = 0; y < h; y++) { const x = Math.round(xAt(lat(lo), y, h) - colW * 0.5); if (x >= 0 && x < w && m.hz[y * w + x] === 1) on++; }
    if (xl >= colW * 0.6 && on < medSpan * 0.5) return { refused: 'partial-grid', detail: 'first column line not found' };
    const n = lo - first; const unseen = COLS - found;
    const count = (unseen - n) % 7 === 0 ? String(unseen) : n + 7 > unseen ? String(n) : `${n} or 7 more; ${unseen} columns not seen`;
    return { refused: 'partial-grid', detail: `left columns missing (${count})`, seen: found };
  }
  const leftMargin = xAt(lat(first), h / 2, h);
  const cols = last - first;
  if (cols < COLS && leftMargin < colW * 0.6) return { refused: 'partial-grid', detail: `${cols} columns, left edge not visible`, seen: found };
  let leftCut: string | null = cols < COLS && first > lo && label === undefined ? 'left columns missing (ruled columns left of the first column)' : null;
  if (cols < 14) return { refused: 'partial-grid', detail: `${cols} columns` };
  const V = Array.from({ length: cols + 1 }, (_, c) => lat(first + c));

  const blocks: Array<[number, number]> = [];
  for (let c = 0; c < cols; c += 7) if (Math.min(cols, c + 7) - c >= 3) blocks.push([c, Math.min(cols, c + 7)]);
  const profs = blocks.map(([a, b]) => rowProfile(m, V[a], V[b], 0));
  const pks = profs.map((p) => peaks(p, 0.45, Math.max(3, Math.round(colW * 0.18))));
  const mid = pks.map((p, i) => ({ i, n: p.length + p.reduce((a, q) => a + q.s, 0) })).sort((a, b) => b.n - a.n);
  let model: RowModel | null = null; let ref = -1;
  for (const { i } of mid) { const md = fitRows(pks[i], h, colW); if (md !== null && (model === null || md.score > model.score)) { model = md; ref = i; } }
  if (model === null || model.score < 3) return { refused: 'no-grid', detail: `row pattern not found (${model?.score.toFixed(1) ?? 'none'})` };
  const ys: number[][] = blocks.map(() => new Array<number>(HLINES).fill(NaN));
  const slopes: number[][] = blocks.map(() => new Array<number>(HLINES).fill(0));
  const snap = (b: number, r: number, y: number, tol: number): void => {
    let e = tol; let pick: { y: number; s: number; m: number } | undefined;
    for (const p of pks[b]) { const d = Math.abs(p.y - y) - p.s * tol * 0.2; if (Math.abs(p.y - y) < tol && d < e) { e = d; pick = p; } }
    ys[b][r] = pick?.y ?? NaN; if (pick !== undefined) slopes[b][r] = pick.m;
  };
  const fill = (b: number, guess: number[]): void => {
    const pts = ys[b].map((y, r) => [guess[r], y - guess[r]] as [number, number]).filter(([, d]) => !Number.isNaN(d));
    if (pts.length < 3) { for (let r = 0; r < HLINES; r++) if (Number.isNaN(ys[b][r])) ys[b][r] = guess[r]; return; }
    const n = pts.length; const mx = pts.reduce((a, p) => a + p[0], 0) / n; const my = pts.reduce((a, p) => a + p[1], 0) / n;
    const sxx = pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0); const sxy = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0);
    const k = sxx === 0 ? 0 : sxy / sxx;
    const lin = (g: number): number => g + my + k * (g - mx);
    for (let r = 0; r < HLINES; r++) if (Number.isNaN(ys[b][r]) || Math.abs(ys[b][r] - lin(guess[r])) > (model as RowModel).P * 0.12) ys[b][r] = lin(guess[r]);
  };
  const guess0 = Array.from({ length: HLINES }, (_, r) => rowY(model as RowModel, r));
  for (let r = 0; r < HLINES; r++) snap(ref, r, guess0[r], model.P * 0.07);
  fill(ref, guess0);
  const slopeOf = (b: number): number => { const s = slopes[b].filter((x) => x !== 0).sort((x, y) => x - y); return s.length === 0 ? 0 : s[Math.floor(s.length / 2)]; };
  for (const dir of [-1, 1]) {
    for (let b = ref + dir; b >= 0 && b < blocks.length; b += dir) {
      const from = b - dir; const y = h / 2;
      const dx = (xAt(V[blocks[b][0]], y, h) + xAt(V[blocks[b][1]], y, h)) / 2 - (xAt(V[blocks[from][0]], y, h) + xAt(V[blocks[from][1]], y, h)) / 2;
      let bestShift = 0; let bv = -1;
      for (let sh = -model.P * 0.22; sh <= model.P * 0.22; sh += 1) {
        let v = 0;
        for (let r = 0; r < HLINES; r++) { const g = ys[from][r] + slopeOf(from) * dx + sh; const s = profs[b].s[Math.round(g)] ?? 0; v += s * s; }
        v -= Math.abs(sh) / model.P * 0.6;
        if (v > bv) { bv = v; bestShift = sh; }
      }
      const g = ys[from].map((yy) => yy + slopeOf(from) * dx + bestShift);
      for (let r = 0; r < HLINES; r++) snap(b, r, g[r], model.P * 0.075);
      fill(b, g);
    }
  }
  const centre = (b: number, y: number): number => (xAt(V[blocks[b][0]], y, h) + xAt(V[blocks[b][1]], y, h)) / 2;
  const yAt = (r: number, x: number): number => {
    const cs = blocks.map((_, b) => [centre(b, ys[b][r]), ys[b][r]] as [number, number]);
    if (cs.length === 1) return cs[0][1] + slopeOf(0) * (x - cs[0][0]);
    if (x <= cs[0][0]) return cs[0][1] + (slopes[0][r] !== 0 ? slopes[0][r] : (cs[1][1] - cs[0][1]) / (cs[1][0] - cs[0][0])) * (x - cs[0][0]);
    for (let k = 1; k < cs.length; k++) if (x <= cs[k][0]) return cs[k - 1][1] + (cs[k][1] - cs[k - 1][1]) * (x - cs[k - 1][0]) / (cs[k][0] - cs[k - 1][0]);
    const n = cs.length - 1;
    return cs[n][1] + (slopes[n][r] !== 0 ? slopes[n][r] : (cs[n][1] - cs[n - 1][1]) / (cs[n][0] - cs[n - 1][0])) * (x - cs[n][0]);
  };
  const mesh: Pt[][] = Array.from({ length: HLINES }, (_, r) => V.map((l) => { let y = ys[Math.min(blocks.length - 1, Math.floor(V.indexOf(l) / 7))][r]; let x = xAt(l, y, h); for (let k = 0; k < 3; k++) { y = yAt(r, x); x = xAt(l, y, h); } return [x, y] as Pt; }));
  for (let c = 0; c <= cols; c++) {
    const off: number[] = [];
    for (let r = 0; r + 1 < HLINES; r++) {
      const p = mesh[r][c]; const q = mesh[r + 1][c]; let bo = 0; let bv = 0.35;
      for (let d = -Math.round(colW * 0.22); d <= Math.round(colW * 0.22); d++) {
        const v = support(m.v, w, h, [p[0] + d, p[1] + 3], [q[0] + d, q[1] - 3], true, 1) - Math.abs(d) / colW * 0.5;
        if (v > bv) { bv = v; bo = d; }
      }
      off.push(bo);
    }
    for (let r = 0; r < HLINES; r++) { const win = off.slice(Math.max(0, r - 2), Math.min(off.length, r + 2)).sort((a, b) => a - b); mesh[r][c] = [mesh[r][c][0] + win[Math.floor(win.length / 2)], mesh[r][c][1]]; }
  }
  let rows = 0;
  for (let r = 0; r < ROWS; r++) if (mesh[2 + r * 2 + 1].every((p) => p[1] < h + colW * 0.3)) rows = r + 1; else break;
  if (cols < COLS && leftCut === null && label === undefined) {
    let n2 = 0; let s2 = 0;
    for (let r = 0; r < 2 + rows * 2; r++) {
      const p = mesh[r][0]; const q = mesh[r][1]; const len = Math.hypot(p[0] - q[0], p[1] - q[1]); if (len < 2) continue;
      const ux = (p[0] - q[0]) / len; const uy = (p[1] - q[1]) / len;
      const toEdge = ux < -1e-6 ? (p[0] - 2) / -ux : Infinity;
      const d1 = Math.min(colW * 0.5, toEdge);
      if (d1 < colW * 0.27) continue;
      const a: Pt = [p[0] + ux * colW * 0.15, p[1] + uy * colW * 0.15]; const b: Pt = [p[0] + ux * d1, p[1] + uy * d1];
      n2++; if (support(m.hz, w, h, a, b, false, 2) > 0.5) s2++;
    }
    if (n2 >= 4 && s2 / n2 >= 0.5) leftCut = 'left columns missing (the horizontal lines run on left of the first column)';
  }
  const rightCut = label !== undefined && cols < COLS;
  const lineSupport: number[] = [];
  let hit = 0; let n = 0;
  for (let c = 0; c <= cols; c++) {
    let s = 0; let k = 0;
    for (let r = 0; r < 1 + rows * 2; r++) { const v = support(m.v, w, h, mesh[r][c], mesh[r + 1][c], true, 2); s += v > 0.45 ? 1 : 0; k++; hit += v > 0.45 ? 1 : 0; n++; }
    lineSupport.push(k === 0 ? 0 : s / k);
  }
  for (let r = 0; r < 2 + rows * 2; r++) for (let c = 0; c + 7 <= cols; c += 7) { const v = support(m.hz, w, h, mesh[r][c], mesh[r][c + 7], false, 3); hit += (v > 0.45 ? 1 : 0) * 3; n += 3; }
  const quality = hit / n;
  const contrast = stampContrast(im, mesh, rows, cols);
  const beyond = (r: number, dir: -1 | 1): number => {
    let n2 = 0; let s2 = 0;
    for (let c = 0; c <= cols; c++) {
      const p = mesh[r][c]; const q = mesh[r - dir][c]; const len = Math.hypot(p[0] - q[0], p[1] - q[1]); if (len < 2) continue;
      const ux = (p[0] - q[0]) / len; const uy = (p[1] - q[1]) / len; const L = (model as RowModel).P * 0.22;
      const a: Pt = [p[0] + ux * 6, p[1] + uy * 6]; const b: Pt = [p[0] + ux * L, p[1] + uy * L];
      if (b[1] < 0 || b[1] >= h) continue;
      n2++; if (support(m.v, w, h, a, b, true, 2) > 0.6) s2++;
    }
    return n2 < cols / 3 ? 0 : s2 / n2;
  };
  let numbered = 0;
  for (let c = 0; c < cols; c++) {
    let dark = 0; let all = 0;
    for (let a = 0.2; a <= 0.8; a += 0.04) {
      for (let b = 0.15; b <= 0.85; b += 0.05) {
        const top: Pt = [mesh[0][c][0] + (mesh[0][c + 1][0] - mesh[0][c][0]) * a, mesh[0][c][1] + (mesh[0][c + 1][1] - mesh[0][c][1]) * a];
        const bot: Pt = [mesh[1][c][0] + (mesh[1][c + 1][0] - mesh[1][c][0]) * a, mesh[1][c][1] + (mesh[1][c + 1][1] - mesh[1][c][1]) * a];
        const x = Math.round(top[0] + (bot[0] - top[0]) * b); const y = Math.round(top[1] + (bot[1] - top[1]) * b);
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        all++; dark += m.thick[y * w + x];
      }
    }
    const f = all === 0 ? 0 : dark / all;
    if (f > 0.03 && f < 0.5) numbered++;
  }
  const boxInk = (c: number): number => {
    let s2 = 0;
    for (let r = 0; r < rows; r++) {
      const p = mesh[2 + r * 2][c]; const q = mesh[3 + r * 2][c + 1]; let dark = 0; let all = 0;
      for (let x = Math.round(p[0] + colW * 0.2); x < q[0] - colW * 0.15; x++) for (let y = Math.round(p[1] + 5); y < q[1] - 8; y++) { if (x >= 0 && y >= 0 && x < w && y < h) { all++; dark += m.thick[y * w + x]; } }
      if (all > 0 && dark / all > 0.04) s2++;
    }
    return rows === 0 ? 0 : s2 / rows;
  };
  let leftRight = 0;
  for (let c = 0; c < 5; c++) leftRight += boxInk(c) - boxInk(cols - 1 - c);
  const overTop = beyond(0, -1); const over = overTop + beyond(1 + rows * 2, 1);
  const inPage = mesh.map((row) => row.map(([x, y]) => [x / scale, y / scale] as Pt));
  return { grid: { template: TEMPLATE, turns, page, mesh: inPage, cols, rows, quality, lineSupport }, value: quality + model.score / 30 + Math.max(-0.4, Math.min(0.4, contrast * 3)) + rows * 0.02 - over + 0.8 * numbered / cols + 0.12 * leftRight, numbered: numbered / cols, contrast, overTop, leftCut, ...(rightCut ? { rightCut: cols } : {}), seen: found };
}

/** Share, 0 to 1, of header boxes that must show print. */
export const HEADER_NUMBERS_MIN = 0.8;
/** Saturation difference, -1 to 1, below which a lattice is refused. */
export const STAMP_CONTRAST_MIN = -0.03;
/** Share, 0 to 1, of column lines continuing over the top from which a lattice is refused. */
export const OVER_TOP_MAX = 0.5;

/** Samples of a header box, across. */
const NUM_X = 48;
/** Samples of a header box, down. */
const NUM_Y = 32;
/** The most one column can cost, as a fraction of its width. */
const NUM_CAP = 0.15;
/** How many of the printed day numbers are narrow. */
const ONE_DIGIT = 9;
/** Cost difference, in column widths, that settles between two starts. */
const NUM_MARGIN = 0.45;
/** Share, 0 to 1, of the rows where the printed label must show. */
const LABEL_ROWS = 0.8;
/** Lead, 0 to 1, over every other column. */
const LABEL_OVER = 0.25;
/** Fewest rows that can settle it. */
const LABEL_ROWS_MIN = 3;
/** Least width, against a usual column line, of the thick rule before the printed labels. */
const LABEL_FRAME = 1.6;
/** Count of narrow numbers below which a whole width is not questioned. */
const NARROW_MIN = 2;
/** Width relative to the median that counts as narrow. */
const NARROW = 0.7;

/** A brightness lookup in a four-sided region, by fractions; -1 past the edge of the page. */
function quadGray (page: Raster, A: Pt, B: Pt, D: Pt, E: Pt): (a: number, b: number) => number {
  const { width: W, height: H, channels: k, data } = page;
  return (a, b) => {
    const x = Math.floor((A[0] * (1 - a) + B[0] * a) * (1 - b) + (E[0] * (1 - a) + D[0] * a) * b);
    const y = Math.floor((A[1] * (1 - a) + B[1] * a) * (1 - b) + (E[1] * (1 - a) + D[1] * a) * b);
    if (x < 0 || y < 0 || x >= W || y >= H) return -1;
    const o = (y * W + x) * k;
    return 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
  };
}

/** Extent of the print in each header box relative to the box, NaN for none. */
export function numberWidths (g: Pick<Grid, 'page' | 'mesh' | 'cols'>): number[] {
  return Array.from({ length: g.cols }, (_, c) => {
    const [A, B, D, E] = [g.mesh[0][c], g.mesh[0][c + 1], g.mesh[1][c + 1], g.mesh[1][c]];
    const at = quadGray(g.page, A, B, D, E);
    const ss = Math.max(1, Math.min(4, Math.round(Math.hypot(B[0] - A[0], B[1] - A[1]) * 1.6 / NUM_X)));
    const v = new Float32Array(NUM_X * NUM_Y).fill(-1);
    for (let j = 0; j < NUM_Y; j++) {
      for (let i = 0; i < NUM_X; i++) {
        let s = 0; let n = 0;
        for (let q = 0; q < ss; q++) {
          for (let r = 0; r < ss; r++) {
            const x = at(0.08 + 0.84 * (i + (q + 0.5) / ss) / NUM_X, 0.08 + 0.84 * (j + (r + 0.5) / ss) / NUM_Y);
            if (x >= 0) { s += x; n++; }
          }
        }
        if (n > 0) v[j * NUM_X + i] = s / n;
      }
    }
    const seen = [...v].filter((x) => x >= 0).sort((a, b) => a - b);
    if (seen.length < NUM_X * NUM_Y / 2) return NaN;
    const paper = seen[Math.floor(seen.length * 0.7)]; const dark = seen[Math.floor(seen.length * 0.02)];
    if (paper - dark < 14) return NaN;
    const t = dark + 0.6 * (paper - dark);
    const done = new Uint8Array(NUM_X * NUM_Y);
    let left = NUM_X; let right = -1;
    for (let k = 0; k < v.length; k++) {
      if (done[k] === 1 || v[k] < 0 || v[k] >= t) continue;
      let x0 = NUM_X; let x1 = -1; let y0 = NUM_Y; let y1 = -1; let n = 0;
      const todo = [k]; done[k] = 1;
      while (todo.length > 0) {
        const z = todo.pop() as number; const x = z % NUM_X; const y = (z - x) / NUM_X; n++;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        for (let yy = Math.max(0, y - 1); yy <= Math.min(NUM_Y - 1, y + 1); yy++) {
          for (let xx = Math.max(0, x - 1); xx <= Math.min(NUM_X - 1, x + 1); xx++) {
            const w = yy * NUM_X + xx;
            if (done[w] === 0 && v[w] >= 0 && v[w] < t) { done[w] = 1; todo.push(w); }
          }
        }
      }
      if (x0 > 0 && x1 < NUM_X - 1 && y1 - y0 + 1 >= NUM_Y * 0.25 && n >= 12) { left = Math.min(left, x0); right = Math.max(right, x1); }
    }
    return right < 0 ? NaN : (right - left + 1) / NUM_X;
  });
}

/** How badly the widths fit when the first `k` are the narrow ones. */
function startCost (widths: number[], k: number): number {
  const seen = (a: number[]): number[] => a.filter((x) => !Number.isNaN(x));
  const median = (a: number[]): number => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) / 2)];
  const one = seen(widths.slice(0, k)); const two = seen(widths.slice(k));
  if (one.length > 0 && two.length > 0 && median(one) > 0.8 * median(two)) return Infinity;
  return [one, two].reduce((s, g) => { const m = median(g); return g.reduce((a, x) => a + Math.min(NUM_CAP, Math.abs(x - m)), s); }, 0);
}

/** The starting number that the widths point to, if any. */
export function numbersStart (widths: number[]): { shown: boolean; start?: 8 | 15 } {
  const cost = Array.from({ length: widths.length + 1 }, (_, k) => startCost(widths, k));
  const best = Math.min(...cost); const first = cost[ONE_DIGIT] ?? Infinity;
  const weeks = ([[8, ONE_DIGIT - 7], [15, 0]] as const).map(([start, k]) => ({ start, cost: cost[k] })).sort((a, b) => a.cost - b.cost);
  if (weeks[0].cost + NUM_MARGIN <= first) return { shown: false, start: weeks[0].start };
  return { shown: first <= best + NUM_CAP && first + NUM_MARGIN <= weeks[0].cost };
}

/** Counts the small widths. */
function narrowNumbers (widths: number[]): number {
  const seen = widths.filter((x) => !Number.isNaN(x)).sort((a, b) => a - b);
  return seen.filter((x) => x <= NARROW * seen[Math.floor((seen.length - 1) / 2)]).length;
}

/** Whether the printed label shows where the layout has it, and nowhere else. */
export function column7Label (g: Pick<Grid, 'page' | 'mesh' | 'cols' | 'rows'>): boolean {
  const rowsOf: number[] = [];
  const share = Array.from({ length: g.cols }, (_, c) => {
    let rows = 0; let inked = 0;
    for (let r = 0; r < g.rows; r++) {
      const at = quadGray(g.page, g.mesh[2 + r * 2][c], g.mesh[2 + r * 2][c + 1], g.mesh[3 + r * 2][c + 1], g.mesh[3 + r * 2][c]);
      const all: number[] = [];
      for (let a = 0.1; a < 0.9; a += 0.03) for (let b = 0.1; b < 0.95; b += 0.03) { const x = at(a, b); if (x >= 0) all.push(x); }
      if (all.length < 100) continue;
      const paper = all.sort((x, y) => x - y)[Math.floor(all.length * 0.6)];
      let dark = 0; let n = 0;
      for (let a = 0.15; a < 0.85; a += 0.02) for (let b = 0.8; b < 0.95; b += 0.015) { const x = at(a, b); if (x >= 0) { n++; if (x < paper * 0.8) dark++; } }
      rows++; if (n > 0 && dark / n > 0.06) inked++;
    }
    rowsOf.push(rows);
    return rows === 0 ? 0 : inked / rows;
  });
  return rowsOf[6] >= LABEL_ROWS_MIN && share[6] >= LABEL_ROWS && share.every((x, c) => c === 6 || x + LABEL_OVER <= share[6]);
}

/** Indexed by quarter turns: where the left of the turned page was. */
const PICTURE_SIDE = ['left', 'bottom', 'right', 'top'] as const;

/** The three placement cues together. */
const placed = (g: Candidate): boolean => g.numbered >= HEADER_NUMBERS_MIN && g.overTop < OVER_TOP_MAX && g.contrast >= STAMP_CONTRAST_MIN;

/** Tries the four quarter turns and returns the best lattice when every check passes, else a refusal. */
export function findGrid (image: Raster): Grid | GridRefusal {
  let best: Candidate | null = null; let none: GridRefusal | null = null;
  interface Cut { detail: string; seen: number; turns: 0 | 1 | 2 | 3 }
  const cuts: Cut[] = [];
  const seeCut = (detail: string, seen: number, turns: 0 | 1 | 2 | 3): void => { cuts.push({ detail, seen, turns }); };
  for (const turns of [0, 1, 2, 3] as const) {
    const g = tryOrientation(image, turns);
    if ('refused' in g) {
      if (g.refused === 'no-grid') none = g; else seeCut(g.detail, g.seen ?? 0, turns);
      continue;
    }
    if (g.leftCut !== null && g.grid.quality >= 0.72) seeCut(g.leftCut, g.seen, turns);
    if (best === null || g.value > best.value) best = g;
  }
  const most = (cs: Cut[]): Cut | null => cs.reduce<Cut | null>((a, c) => (a === null || c.seen > a.seen ? c : a), null);
  const said = (c: Cut): GridRefusal => ({ refused: 'partial-grid', detail: `${c.detail}; picture side cut: ${PICTURE_SIDE[c.turns]}`, side: PICTURE_SIDE[c.turns] });
  if (best === null) {
    const c = most(cuts);
    return c === null ? none ?? { refused: 'no-grid', detail: 'no orientation' } : c.seen >= 14 ? said(c) : { refused: 'partial-grid', detail: c.detail };
  }
  const b: Candidate = best;
  const cutRefusal = (): GridRefusal | null => {
    if (b.leftCut !== null && b.contrast >= STAMP_CONTRAST_MIN && b.overTop < OVER_TOP_MAX) return said({ detail: b.leftCut, seen: b.seen, turns: b.grid.turns });
    const c = most(cuts.filter((x) => x.seen >= 14 && x.turns !== b.grid.turns && (x.turns - b.grid.turns) % 2 === 0));
    return c === null ? null : said(c);
  };
  if (best.grid.quality < 0.72) return { refused: 'no-grid', detail: 'mesh not supported by lines', quality: best.grid.quality };
  if (best.rightCut !== undefined) {
    const detail = `right columns missing (${COLS - best.rightCut}; the printed label column on the left)`;
    if (best.contrast < STAMP_CONTRAST_MIN || best.overTop >= OVER_TOP_MAX) return { refused: 'partial-grid', detail };
    const side = PICTURE_SIDE[(best.grid.turns + 2) % 4];
    return { refused: 'partial-grid', detail: `${detail}; picture side cut: ${side}`, side };
  }
  if (best.leftCut !== null) return cutRefusal() ?? { refused: 'partial-grid', detail: best.leftCut };
  if (!placed(best)) {
    if (best.grid.cols < COLS) { const r = cutRefusal(); if (r !== null) return r; }
    const why = [`header numbers seen in ${Math.round(best.numbered * best.grid.cols)} of ${best.grid.cols} columns`, ...(best.overTop >= OVER_TOP_MAX ? ['column lines run on above the header'] : []), ...(best.contrast < STAMP_CONTRAST_MIN ? ['the stamps are not over the descriptions'] : [])];
    return { refused: 'partial-grid', detail: `grid placement not proven: ${why.join(', ')}`, quality: best.grid.quality };
  }
  if (best.grid.rows === 0) return { refused: 'partial-grid', detail: 'no complete row', quality: best.grid.quality };
  const widths = numberWidths(best.grid); const days = numbersStart(widths);
  if (best.grid.cols < COLS) {
    if (days.start === 15 && column7Label(best.grid)) return { refused: 'partial-grid', detail: 'grid placement not proven: the header\'s numbers and the printed label disagree', quality: best.grid.quality };
    if (days.start !== undefined) return said({ detail: `left columns missing (${days.start === 8 ? '7' : '14 or more'}: the header's numbers do not start at 1)`, seen: best.seen, turns: best.grid.turns });
    if (!days.shown && !column7Label(best.grid)) return { refused: 'partial-grid', detail: `grid placement not proven: ${best.grid.cols} columns, the header's numbers do not show the first`, quality: best.grid.quality };
  } else if (days.start !== undefined && narrowNumbers(widths) >= NARROW_MIN) {
    return { refused: 'partial-grid', detail: 'grid placement not proven: the header\'s numbers do not start at 1', quality: best.grid.quality };
  }
  return best.grid;
}

/** Corners of a box, clockwise from the upper left. */
export function cellQuad (g: Grid, row: number, col: number, part: 'stamp' | 'description' | 'whole'): [Pt, Pt, Pt, Pt] {
  const top = 1 + row * 2 + (part === 'description' ? 1 : 0);
  const bot = part === 'stamp' ? top + 1 : part === 'description' ? top + 1 : top + 2;
  return [g.mesh[top][col], g.mesh[top][col + 1], g.mesh[bot][col + 1], g.mesh[bot][col]];
}

/** Interleaved 8-bit samples, first row at the top. */
export interface Raster { width: number; height: number; channels: 1 | 3 | 4; data: Uint8Array }
/** A 3 by 3 matrix, row by row. */
export type Mat3 = [number, number, number, number, number, number, number, number, number];
/** x to the right, y down, in px. */
export type Pt = [number, number];

/** Weighted brightness, 0 to 255. */
export function gray (r: Raster): Uint8Array {
  const n = r.width * r.height; const out = new Uint8Array(n); const c = r.channels; const d = r.data;
  if (c === 1) { out.set(d.subarray(0, n)); return out; }
  for (let i = 0, j = 0; i < n; i++, j += c) out[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
  return out;
}

/** Averages blocks of pixels so that no side exceeds `max` px. Never enlarges. */
export function shrink (r: Raster, max: number): { image: Raster; scale: number } {
  const s = Math.min(1, max / Math.max(r.width, r.height));
  if (s === 1) return { image: r, scale: 1 };
  const w = Math.round(r.width * s); const h = Math.round(r.height * s); const c = r.channels;
  const out = new Uint8Array(w * h * c);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y / s); const y1 = Math.max(y0 + 1, Math.min(r.height, Math.floor((y + 1) / s)));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x / s); const x1 = Math.max(x0 + 1, Math.min(r.width, Math.floor((x + 1) / s)));
      for (let q = 0; q < c; q++) {
        let v = 0; let k = 0;
        for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { v += r.data[(yy * r.width + xx) * c + q]; k++; }
        out[(y * w + x) * c + q] = v / k;
      }
    }
  }
  return { image: { width: w, height: h, channels: c, data: out }, scale: s };
}

/** Turns by a multiple of 90 degrees, clockwise. */
export function rotate (r: Raster, turns: 0 | 1 | 2 | 3): Raster {
  if (turns === 0) return r;
  const { width: w, height: h, channels: c, data: d } = r;
  const W = turns === 2 ? w : h; const H = turns === 2 ? h : w;
  const out = new Uint8Array(W * H * c);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const X = turns === 1 ? h - 1 - y : turns === 2 ? w - 1 - x : y;
      const Y = turns === 1 ? x : turns === 2 ? h - 1 - y : w - 1 - x;
      const a = (y * w + x) * c; const b = (Y * W + X) * c;
      for (let q = 0; q < c; q++) out[b + q] = d[a + q];
    }
  }
  return { width: W, height: H, channels: c, data: out };
}

/** Maps a point through a homography. */
export function applyH (H: Mat3, x: number, y: number): Pt {
  const w = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
}

/** Matrix inverse. */
export function invert3 (m: Mat3): Mat3 {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h; const B = -(d * i - f * g); const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}

/** Gaussian elimination, null when singular. */
export function solve (A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; if (f !== 0) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / M[r][r]; }
  return x;
}

/** The homography that best maps one point list onto another. */
export function fitH (src: Pt[], dst: Pt[]): Mat3 | null {
  const norm = (p: Pt[]): { f: (q: Pt) => Pt; m: Mat3 } => {
    const cx = p.reduce((a, q) => a + q[0], 0) / p.length; const cy = p.reduce((a, q) => a + q[1], 0) / p.length;
    const d = p.reduce((a, q) => a + Math.hypot(q[0] - cx, q[1] - cy), 0) / p.length;
    const s = d > 0 ? Math.SQRT2 / d : 1;
    return { f: (q) => [(q[0] - cx) * s, (q[1] - cy) * s], m: [s, 0, -s * cx, 0, s, -s * cy, 0, 0, 1] };
  };
  const a = norm(src); const b = norm(dst);
  const AtA = Array.from({ length: 8 }, () => new Array<number>(8).fill(0)); const Atb = new Array<number>(8).fill(0);
  const push = (row: number[], v: number): void => { for (let i = 0; i < 8; i++) { Atb[i] += row[i] * v; for (let j = 0; j < 8; j++) AtA[i][j] += row[i] * row[j]; } };
  for (let i = 0; i < src.length; i++) {
    const [x, y] = a.f(src[i]); const [u, v] = b.f(dst[i]);
    push([x, y, 1, 0, 0, 0, -x * u, -y * u], u);
    push([0, 0, 0, x, y, 1, -x * v, -y * v], v);
  }
  const h = solve(AtA, Atb);
  if (h === null) return null;
  return mul(mul(invert3(b.m), [...h, 1] as Mat3), a.m);
}

/** Matrix product. */
export function mul (a: Mat3, b: Mat3): Mat3 {
  const o = new Array<number>(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
  return o as Mat3;
}

/** Interpolated colour at a position, written into `out` from `o`. */
export function sample (r: Raster, x: number, y: number, out: Uint8Array | number[], o: number): void {
  const sx = x - 0.5; const sy = y - 0.5; const w = r.width; const h = r.height; const c = r.channels; const d = r.data;
  const x0 = Math.floor(sx); const y0 = Math.floor(sy);
  if (x0 < 0 || y0 < 0 || x0 + 1 >= w || y0 + 1 >= h) {
    if (sx > -2 && sy > -2 && sx < w + 1 && sy < h + 1) {
      const xx = Math.min(w - 1, Math.max(0, Math.round(sx))); const yy = Math.min(h - 1, Math.max(0, Math.round(sy)));
      const p = (yy * w + xx) * c;
      if (c === 1) { out[o] = d[p]; out[o + 1] = d[p]; out[o + 2] = d[p]; } else { out[o] = d[p]; out[o + 1] = d[p + 1]; out[o + 2] = d[p + 2]; }
    } else { out[o] = 255; out[o + 1] = 255; out[o + 2] = 255; }
    return;
  }
  const fx = sx - x0; const fy = sy - y0; const p = (y0 * w + x0) * c; const s = w * c;
  const a = (1 - fx) * (1 - fy); const b = fx * (1 - fy); const e = (1 - fx) * fy; const f = fx * fy;
  if (c === 1) {
    const v = a * d[p] + b * d[p + 1] + e * d[p + s] + f * d[p + s + 1] + 0.5;
    out[o] = v; out[o + 1] = v; out[o + 2] = v;
    return;
  }
  for (let q = 0; q < 3; q++) out[o + q] = a * d[p + q] + b * d[p + c + q] + e * d[p + s + q] + f * d[p + s + c + q] + 0.5;
}

/** Cuts a four-sided region into a w by h picture. */
export function cropQuad (r: Raster, quad: [Pt, Pt, Pt, Pt], w: number, h: number): Raster {
  const H = fitH([[0, 0], [w, 0], [w, h], [0, h]], quad);
  const out = new Uint8Array(w * h * 3);
  if (H === null) return { width: w, height: h, channels: 3, data: out };
  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = H;
  const rw = r.width; const rh = r.height; const c = r.channels; const d = r.data; const s = rw * c;
  for (let y = 0, o = 0; y < h; y++) {
    const Y = y + 0.5; const h1y = h1 * Y; const h4y = h4 * Y; const h7y = h7 * Y;
    for (let x = 0; x < w; x++, o += 3) {
      const X = x + 0.5;
      const ww = h6 * X + h7y + h8;
      const sx = (h0 * X + h1y + h2) / ww - 0.5; const sy = (h3 * X + h4y + h5) / ww - 0.5;
      const x0 = Math.floor(sx); const y0 = Math.floor(sy);
      if (x0 < 0 || y0 < 0 || x0 + 1 >= rw || y0 + 1 >= rh) {
        if (sx > -2 && sy > -2 && sx < rw + 1 && sy < rh + 1) {
          const xx = Math.min(rw - 1, Math.max(0, Math.round(sx))); const yy = Math.min(rh - 1, Math.max(0, Math.round(sy)));
          const p = (yy * rw + xx) * c;
          if (c === 1) { out[o] = d[p]; out[o + 1] = d[p]; out[o + 2] = d[p]; } else { out[o] = d[p]; out[o + 1] = d[p + 1]; out[o + 2] = d[p + 2]; }
        } else { out[o] = 255; out[o + 1] = 255; out[o + 2] = 255; }
        continue;
      }
      const fx = sx - x0; const fy = sy - y0; const p = (y0 * rw + x0) * c;
      const a = (1 - fx) * (1 - fy); const b = fx * (1 - fy); const e = (1 - fx) * fy; const f = fx * fy;
      if (c === 1) {
        const v = a * d[p] + b * d[p + 1] + e * d[p + s] + f * d[p + s + 1] + 0.5;
        out[o] = v; out[o + 1] = v; out[o + 2] = v;
      } else {
        out[o] = a * d[p] + b * d[p + c] + e * d[p + s] + f * d[p + s + c] + 0.5;
        out[o + 1] = a * d[p + 1] + b * d[p + c + 1] + e * d[p + s + 1] + f * d[p + s + c + 1] + 0.5;
        out[o + 2] = a * d[p + 2] + b * d[p + c + 2] + e * d[p + s + 2] + f * d[p + s + c + 2] + 0.5;
      }
    }
  }
  return { width: w, height: h, channels: 3, data: out };
}

/** Second classifier of the upper box: it votes only on pixels outside pen strokes, and checks a white one for the printed figure. */
import type { Grid } from './grid.ts';
import type { Raster } from './raster.ts';
import type { StickerColour } from './types.ts';

/** Column width in px under which its figure test is not trusted. */
export const A_MIN_PX = 30;

/** Hue in degrees, saturation 0 to 1, value 0 to 255. */
function hsv (r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const d = mx - mn;
  let h = 0;
  if (d > 0) { if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
  return [h, mx === 0 ? 0 : d / mx, mx];
}

/** Average RGB over the lightest 20 % of a picture. */
export function paperOf (c: Raster): [number, number, number] {
  const px: number[][] = []; for (let i = 0; i < c.data.length; i += 3) px.push([c.data[i] + c.data[i + 1] + c.data[i + 2], c.data[i], c.data[i + 1], c.data[i + 2]]);
  px.sort((a, b) => b[0] - a[0]); const n = Math.max(1, Math.floor(px.length / 5)); const s = [0, 0, 0];
  for (let k = 0; k < n; k++) for (let q = 0; q < 3; q++) s[q] += px[k][q + 1];
  return [s[0] / n, s[1] / n, s[2] / n];
}

/** Where the dark strokes of the upper box lie, as shares of it. */
export interface Marks { tall: number; wide: number; blue: number; dark: number; centre: number; rows: number }

/** Measures those strokes against the paper colour. */
export function marksOf (stamp: Raster, paper: [number, number, number]): Marks {
  const { width: w, height: h } = stamp; const N = w * h;
  const lum = new Float32Array(N); const hue = new Float32Array(N); const sat = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const r = Math.min(255, stamp.data[i * 3] / paper[0] * 250); const g = Math.min(255, stamp.data[i * 3 + 1] / paper[1] * 250); const b = Math.min(255, stamp.data[i * 3 + 2] / paper[2] * 250);
    lum[i] = 0.3 * r + 0.59 * g + 0.11 * b; const [hh, s] = hsv(r, g, b); hue[i] = hh; sat[i] = s;
  }
  const x0 = Math.round(w * 0.08); const x1 = Math.round(w * 0.92); const y0 = Math.round(h * 0.06); const y1 = Math.round(h * 0.9);
  const lums: number[] = []; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) lums.push(lum[y * w + x]);
  lums.sort((a, b) => a - b); const base = lums[Math.floor(lums.length * 0.6)] ?? 200;
  let n = 0; let blue = 0; let dsum = 0; let minX = w; let maxX = 0; let minY = h; let maxY = 0; let cx = 0; const rowHit = new Uint8Array(h);
  const b0 = Math.round(w * 0.2); const b1 = Math.round(w * 0.8);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * w + x; if (!(lum[i] < base - 55 && (sat[i] < 0.45 || lum[i] < 70 || (hue[i] >= 190 && hue[i] <= 270)))) continue;
      n++; dsum += lum[i]; cx += x; if (x >= b0 && x < b1 && rowHit[y] < 255) rowHit[y]++;
      if (hue[i] >= 190 && hue[i] <= 270 && sat[i] > 0.2) blue++;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  if (n === 0) return { tall: 0, wide: 0, blue: 0, dark: 255, centre: 0, rows: 0 };
  let rows = 0; for (let y = y0; y < y1; y++) rows += rowHit[y] >= 2 ? 1 : 0;
  return { tall: (maxY - minY + 1) / (y1 - y0), wide: (maxX - minX + 1) / (x1 - x0), blue: blue / n, dark: dsum / n, centre: Math.abs(cx / n - w / 2) / w, rows: rows / (y1 - y0) };
}

/** Its answer: colour, figure seen, confidence 0 to 1, mean colour left after strokes, share of stroke pixels. */
export interface ReadA { colour: StickerColour; baby: boolean; confidence: number; mean: [number, number, number]; drawShare: number; marks?: Marks; votes?: Record<string, number>; paleLight?: true }
/** `guard`: the figure test on white; `pale`: the light-green rule. */
export interface OptionsA { guard?: boolean; pale?: boolean }

/** Share of stroke rows under which a white box holds no sticker. */
export const GUARD_NONE_ROWS = 0.3;
/** Share of stroke rows a figure needs. */
export const GUARD_BABY_ROWS = 0.75;
/** Width share a figure needs. */
export const GUARD_BABY_WIDE = 0.4;
/** How far from the middle a figure may sit. */
export const GUARD_CENTRE = 0.2;

/** Classifies the upper box from the pixels left once strokes are taken out. */
export function stickerA (stamp: Raster, paper: [number, number, number], options: OptionsA = {}): ReadA {
  const GUARD = options.guard !== false;
  const { width: w, height: h } = stamp; const N = w * h;
  const rgb = new Float32Array(N * 3); const lum = new Float32Array(N); const sat = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const r = Math.min(255, stamp.data[i * 3] / paper[0] * 250); const g = Math.min(255, stamp.data[i * 3 + 1] / paper[1] * 250); const b = Math.min(255, stamp.data[i * 3 + 2] / paper[2] * 250);
    rgb[i * 3] = r; rgb[i * 3 + 1] = g; rgb[i * 3 + 2] = b; lum[i] = 0.3 * r + 0.59 * g + 0.11 * b; sat[i] = hsv(r, g, b)[1];
  }
  const inner = (x: number, y: number): boolean => x >= w * 0.12 && x <= w * 0.88 && y >= h * 0.1 && y <= h * 0.85;
  const lums: number[] = []; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inner(x, y)) lums.push(lum[y * w + x]);
  lums.sort((a, b) => a - b); const base = lums[Math.floor(lums.length * 0.6)] ?? 200;
  const core = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (lum[i] < base - 55 && (sat[i] < 0.45 || lum[i] < 70)) core[i] = 1;
  const stroke = new Uint8Array(N);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!core[y * w + x]) continue;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; const yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h && sat[yy * w + xx] < 0.45) stroke[yy * w + xx] = 1; }
    }
  }
  const votes: Record<string, number> = { red: 0, green: 0, lightgreen: 0, yellow: 0, white: 0 };
  let n = 0; let inn = 0; let coreIn = 0; const sum = [0, 0, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!inner(x, y)) continue; inn++;
      const i = y * w + x; if (core[i]) coreIn++;
      if (stroke[i]) continue;
      const [hh, s, v] = hsv(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]); n++;
      sum[0] += rgb[i * 3]; sum[1] += rgb[i * 3 + 1]; sum[2] += rgb[i * 3 + 2];
      if (s > 0.42 && (hh < 22 || hh > 335)) votes.red++;
      else if (s > 0.30 && hh >= 22 && hh < 72 && v > 120) votes.yellow++;
      else if (s > 0.16 && hh >= 72 && hh < 200) { if (v < 150 && s > 0.35) votes.green++; else votes.lightgreen++; } else if (s <= 0.12 && v > 150) votes.white++;
    }
  }
  const drawShare = coreIn / Math.max(1, inn);
  const mean: [number, number, number] = [sum[0] / Math.max(1, n), sum[1] / Math.max(1, n), sum[2] / Math.max(1, n)];
  const shares: Record<string, number> = Object.fromEntries(Object.entries(votes).map(([k, v]) => [k, v / Math.max(1, n)]));
  const out = (a: Omit<ReadA, 'votes'>): ReadA => ({ ...a, votes: shares });
  const top = Object.entries(votes).sort((a, b) => b[1] - a[1])[0];
  let conf = top[1] / Math.max(1, n);
  if (n < inn * 0.3 || conf < 0.35) return out({ colour: 'unknown', baby: false, confidence: conf, mean, drawShare });
  const colour = (top[0] === 'lightgreen' ? 'green' : top[0]) as StickerColour;
  if (colour === 'white') {
    if (drawShare < 0.04) return out({ colour: 'none', baby: false, confidence: Math.min(conf, 1 - drawShare * 10), mean, drawShare });
    conf = Math.min(conf, drawShare >= 0.08 ? 1 : 0.6);
    if (GUARD) {
      const m = marksOf(stamp, paper);
      if (m.rows < GUARD_NONE_ROWS) return out({ colour: 'none', baby: false, confidence: 0.85, mean, drawShare, marks: m });
      if (m.rows < GUARD_BABY_ROWS || m.wide < GUARD_BABY_WIDE || m.centre > GUARD_CENTRE) return out({ colour: 'unknown', baby: false, confidence: 0.5, mean, drawShare, marks: m });
      return out({ colour: 'white', baby: true, confidence: conf, mean, drawShare, marks: m });
    }
    return out({ colour: 'white', baby: true, confidence: conf, mean, drawShare });
  }
  const baby = colour === 'red' ? false : top[0] === 'lightgreen' ? drawShare >= 0.04 : drawShare >= 0.06;
  if (top[0] === 'lightgreen' && drawShare < 0.04) conf = Math.min(conf, 0.6);
  if (options.pale === true && colour === 'green' && conf < 0.8) {
    const p = paleGreen(mean);
    if (p !== null) return out({ colour: 'green', baby: p.light || drawShare >= 0.04, confidence: 0.85, mean, drawShare, ...(p.light && drawShare < 0.04 ? { paleLight: true as const } : {}) });
  }
  return out({ colour, baby, confidence: conf, mean, drawShare });
}

/** CIE Lab of an sRGB colour. */
export function labOf (rgb: [number, number, number]): [number, number, number] {
  const lin = (c: number): number => { const v = Math.max(0, Math.min(255, c)) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = rgb.map(lin);
  const X = 0.4124 * r + 0.3576 * g + 0.1805 * b; const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b; const Z = 0.0193 * r + 0.1192 * g + 0.9505 * b;
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(X / 0.9505); const fy = f(Y); const fz = f(Z / 1.089);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** Greatest a* (CIE Lab) of a green. */
export const PALE_A_MAX = -10;
/** b* (CIE Lab) from which a green is called yellow. */
export const PALE_B_MAX = 40;
/** L (CIE Lab) from which a green is the light one. */
export const PALE_LIGHT = 50;

/** For an average colour: green or not, and if green, light or not. */
export function paleGreen (mean: [number, number, number]): { light: boolean } | null {
  const [L, a, b] = labOf(mean);
  return a <= PALE_A_MAX && b < PALE_B_MAX ? { light: L >= PALE_LIGHT } : null;
}

/** Median width, in px, of the columns along the first horizontal line. */
export function columnPx (g: Grid): number {
  const spans: number[] = [];
  for (let c = 0; c < g.cols; c++) spans.push(Math.hypot(g.mesh[0][c + 1][0] - g.mesh[0][c][0], g.mesh[0][c + 1][1] - g.mesh[0][c][1]));
  return spans.sort((a, b) => a - b)[spans.length >> 1] ?? 0;
}

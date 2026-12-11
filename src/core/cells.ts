/** Crops of boxes, and the colour of what is stuck on them. */
import { cellQuad } from './grid.ts';
import type { Grid } from './grid.ts';
import { cropQuad } from './raster.ts';
import type { Pt, Raster } from './raster.ts';
import type { Sticker } from './types.ts';

/** A point between two points. */
const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** A part of a four-sided region, bounds as fractions. */
export function inset (q: [Pt, Pt, Pt, Pt], l: number, t: number, r: number, b: number): [Pt, Pt, Pt, Pt] {
  const at = (x: number, y: number): Pt => lerp(lerp(q[0], q[1], x), lerp(q[3], q[2], x), y);
  return [at(l, t), at(r, t), at(r, b), at(l, b)];
}

/** Lengths of the upper and left edges. */
export function side (q: [Pt, Pt, Pt, Pt]): { w: number; h: number } {
  return { w: Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]), h: Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]) };
}

/** The lower box as a picture `width` px wide, less its border and any printed label. */
export function descriptionCrop (g: Grid, row: number, col: number, width: number): Raster {
  const q = inset(cellQuad(g, row, col, 'description'), 0.07, 0.035, 0.94, col === 6 ? 0.83 : 0.965);
  const s = side(q);
  return cropQuad(g.page, q, width, Math.max(8, Math.round(width * s.h / s.w)));
}

/** The main part of the upper box as a picture `width` px wide. */
export function stampCrop (g: Grid, row: number, col: number, width: number): Raster {
  const q = inset(cellQuad(g, row, col, 'stamp'), 0.05, 0.03, 0.97, 0.80);
  const s = side(q);
  return cropQuad(g.page, q, width, Math.round(width * s.h / s.w));
}

/** Hue in degrees, saturation 0 to 1, value 0 to 255. */
function hsv (r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const d = mx - mn;
  let h = 0;
  if (d > 0) { if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
  return [h, mx === 0 ? 0 : d / mx, mx];
}

/** Colour of the blank paper beside a box. */
function paperNear (g: Grid, row: number, col: number): [number, number, number] {
  return brightestFifth(descriptionCrop(g, row, col, 40));
}

/** Average RGB over the lightest 20 % of a crop, ranked by r + g + b. */
export function brightestFifth (c: Raster): [number, number, number] {
  const d = c.data; const N = Math.floor(d.length / 3);
  const n = Math.max(1, Math.floor(N / 5));
  const hist = new Uint32Array(766);
  for (let i = 0; i < N * 3; i += 3) hist[d[i] + d[i + 1] + d[i + 2]]++;
  let b = 765; let above = 0;
  while (b > 0 && above + hist[b] < n) { above += hist[b]; b--; }
  let tie = n - above;
  const s = [0, 0, 0];
  for (let i = 0; i < N * 3; i += 3) {
    const v = d[i] + d[i + 1] + d[i + 2];
    if (v > b || (v === b && tie > 0)) { if (v === b) tie--; s[0] += d[i]; s[1] += d[i + 1]; s[2] += d[i + 2]; }
  }
  return [s[0] / n, s[1] / n, s[2] / n];
}

/** Share, 0 to 1, of the upper box that departs from its median colour. */
function offColour (g: Grid, row: number, col: number): number {
  const c = stampCrop(g, row, col, 96);
  const x0 = Math.round(c.width * 0.16); const x1 = Math.round(c.width * 0.84); const y0 = Math.round(c.height * 0.14); const y1 = Math.round(c.height * 0.80);
  const med = [0, 1, 2].map((q) => { const v: number[] = []; for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) v.push(c.data[(y * c.width + x) * 3 + q]); return v.sort((a, b) => a - b)[v.length >> 1]; });
  let n = 0; let dark = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * c.width + x) * 3; n++;
      let far = 0;
      for (let q = 0; q < 3; q++) far = Math.max(far, Math.abs(med[q] - c.data[i + q]));
      if (far > OFF) dark++;
    }
  }
  return dark / Math.max(1, n);
}

/** Departure, in 8-bit levels, that counts. */
export const OFF = 42;

/** Classifies the upper box by a vote of its pixels after removing the light. */
export function stickerOf (g: Grid, row: number, col: number): { sticker: Sticker; confidence: number; drawn: number } {
  const c = stampCrop(g, row, col, 44);
  const p = paperNear(g, row, col);
  const votes: Record<string, number> = { red: 0, green: 0, lightgreen: 0, yellow: 0, white: 0, dark: 0 };
  let n = 0; let edge = 0; let lumSum = 0;
  const { width: w, height: h } = c;
  const lum = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      const r = Math.min(255, c.data[i] / p[0] * 250); const gg = Math.min(255, c.data[i + 1] / p[1] * 250); const b = Math.min(255, c.data[i + 2] / p[2] * 250);
      lum[y * w + x] = 0.3 * r + 0.59 * gg + 0.11 * b;
      if (x < w * 0.12 || x > w * 0.88 || y < h * 0.1 || y > h * 0.85) continue;
      const [hh, s, v] = hsv(r, gg, b);
      n++; lumSum += lum[y * w + x];
      if (v < 70 && s < 0.35) votes.dark++;
      else if (s > 0.42 && (hh < 22 || hh > 335)) votes.red++;
      else if (s > 0.38 && hh >= 22 && hh < 72 && v > 120) votes.yellow++;
      else if (s > 0.16 && hh >= 72 && hh < 200) { if (v < 150 && s > 0.35) votes.green++; else votes.lightgreen++; } else if (s <= 0.3 && v > 150) votes.white++;
    }
  }
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) if (x >= w * 0.15 && x <= w * 0.85 && Math.abs(lum[y * w + x + 1] - lum[y * w + x - 1]) > 45) edge++;
  const edgeShare = edge / Math.max(1, n);
  const drawn = offColour(g, row, col);
  const top = Object.entries(votes).filter(([k]) => k !== 'dark').sort((a, b) => b[1] - a[1])[0];
  const conf = top[1] / Math.max(1, n);
  void lumSum;
  if (conf < 0.35) return { sticker: { colour: 'unknown' }, confidence: conf, drawn };
  switch (top[0]) {
    case 'red': return { sticker: { colour: 'red' }, confidence: conf, drawn };
    case 'green': return { sticker: { colour: 'green' }, confidence: conf, drawn };
    case 'lightgreen': return { sticker: { colour: 'green', baby: true }, confidence: conf, drawn };
    case 'yellow': return { sticker: edgeShare > 0.06 ? { colour: 'yellow', baby: true } : { colour: 'yellow' }, confidence: conf, drawn };
    default: return edgeShare > 0.035 || votes.dark / n > 0.03 ? { sticker: { colour: 'white', baby: true }, confidence: conf, drawn } : { sticker: { colour: 'none' }, confidence: conf, drawn };
  }
}

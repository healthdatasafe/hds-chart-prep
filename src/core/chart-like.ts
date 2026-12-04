/** Tells whether a refused page could still be a chart, from its lines, text direction and colours. */
import { chain, findGrid, mapsOf, verticalLines } from './grid.ts';
import type { Maps, VLine } from './grid.ts';
import { rotate, shrink } from './raster.ts';
import type { Raster } from './raster.ts';

/** The three answers. */
export type ChartLike = 'chart' | 'doubt' | 'not-chart';
/** An answer, a text for logs and the numbers behind it. */
export interface ChartLikeResult { verdict: ChartLike; why: string; features?: ChartLikeFeatures }

/** Line counts for an outright yes. */
export const CHART_LINES = 20; export const CHART_CROSS = 8;
/** Line counts for a maybe. */
export const DOUBT_LINES = 12; export const DOUBT_RAW = 24; export const DOUBT_CROSS = 5;
/** Shares, 0 to 1, of text following the rules that make a page a table, with and without colour. */
export const TABLE_ALONG = 0.9; export const TABLE_ALONG_GRAY = 0.95;
/** Values from which a page shows a mark of the layout: relative width, count, per mille. */
export const MARK_WEEK = 0.3; export const MARK_SQUARES = 8; export const MARK_COLOUR = 50;

/** Counts (lines, raw, cross, squares), px (pitch), shares (along, week) and per mille (colour). */
export interface ChartLikeFeatures {
  lines: number;
  raw: number;
  cross: number;
  pitch: number;
  along: number;
  week: number;
  squares: number;
  colour: number;
}

/** x of a line at a height. */
const xAt = (l: VLine, y: number, h: number): number => l.a + (l.b - l.a) * y / h;
/** The middle value, 0 for none. */
const median = (xs: number[]): number => { const s = [...xs].sort((a, b) => a - b); return s.length === 0 ? 0 : s[Math.floor(s.length / 2)]; };

/** Strength of a thickness pattern with a period of seven against its neighbours. */
function weekSpecificity (m: Maps, ch: Array<{ i: number; line: VLine }>): number {
  if (ch.length < 9) return 0;
  const { w, h, v } = m;
  const width = (l: VLine): number => {
    let s = 0; let n = 0;
    for (let y = Math.round(h * 0.2); y < h * 0.8; y += 3) {
      const x = Math.round(xAt(l, y, h)); let a = 0;
      for (let d = -7; d <= 7; d++) { const xx = x + d; if (xx >= 0 && xx < w && v[y * w + xx] === 1) a++; }
      if (a > 0) { s += a; n++; }
    }
    return n < 5 ? 0 : s / n;
  };
  const ws = ch.map((e) => ({ i: e.i, v: width(e.line) }));
  const mean = ws.reduce((a, e) => a + e.v, 0) / ws.length;
  if (mean === 0) return 0;
  const avg = (xs: typeof ws): number => xs.reduce((a, e) => a + e.v, 0) / xs.length;
  const contrast = (P: number): number => {
    let best = 0;
    for (let k = 0; k < P; k++) {
      const on = ws.filter((e) => e.i % P === k); const off = ws.filter((e) => e.i % P !== k);
      if (on.length >= 2 && off.length >= 2) best = Math.max(best, (avg(on) - avg(off)) / mean);
    }
    return best;
  };
  return contrast(7) - Math.max(contrast(5), contrast(6), contrast(8), contrast(9));
}

/** Direction of the writing relative to the lattice. */
function alongShare (m: Maps): number {
  const { w, h } = m;
  const near = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (m.v[y * w + x] === 0 && m.hz[y * w + x] === 0) continue;
      for (let yy = Math.max(0, y - 2); yy <= Math.min(h - 1, y + 2); yy++) for (let xx = Math.max(0, x - 2); xx <= Math.min(w - 1, x + 2); xx++) near[yy * w + xx] = 1;
    }
  }
  const ink = (x: number, y: number): boolean => m.thick[y * w + x] === 1 && near[y * w + x] === 0;
  const runs = (vertical: boolean): number => {
    let total = 0;
    const A = vertical ? w : h; const B = vertical ? h : w;
    for (let a = 0; a < A; a++) {
      let start = -1; let last = -1; let n = 0;
      const flush = (): void => { if (start >= 0 && last - start + 1 >= 35) total += n; start = -1; n = 0; };
      for (let b = 0; b < B; b++) {
        if (!(vertical ? ink(a, b) : ink(b, a))) continue;
        if (start >= 0 && b - last > 4) flush();
        if (start < 0) start = b;
        last = b; n++;
      }
      flush();
    }
    return total;
  };
  const along = runs(true); const across = runs(false);
  return along / Math.max(1, along + across);
}

/** Saturated pixels, and blobs of them with the proportions of a box. */
function colourOf (im: Raster, pitch: number): { colour: number; squares: number } {
  const { width: w, height: h, channels: c } = im;
  if (c < 3) return { colour: 0, squares: 0 };
  const sat = new Uint8Array(w * h); let k = 0;
  for (let i = 0; i < w * h; i++) {
    const R = im.data[i * c]; const G = im.data[i * c + 1]; const B = im.data[i * c + 2];
    const mx = Math.max(R, G, B);
    if (mx > 80 && (mx - Math.min(R, G, B)) / mx > 0.4) { sat[i] = 1; k++; }
  }
  let squares = 0;
  if (pitch > 0) {
    const stack: number[] = [];
    for (let i = 0; i < w * h; i++) {
      if (sat[i] !== 1) continue;
      let x0 = w; let x1 = 0; let y0 = h; let y1 = 0; let n = 0;
      sat[i] = 2; stack.push(i);
      while (stack.length > 0) {
        const j = stack.pop() as number; const x = j % w; const y = (j - x) / w; n++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && sat[j - 1] === 1) { sat[j - 1] = 2; stack.push(j - 1); }
        if (x + 1 < w && sat[j + 1] === 1) { sat[j + 1] = 2; stack.push(j + 1); }
        if (y > 0 && sat[j - w] === 1) { sat[j - w] = 2; stack.push(j - w); }
        if (y + 1 < h && sat[j + w] === 1) { sat[j + w] = 2; stack.push(j + w); }
      }
      const bw = x1 - x0 + 1; const bh = y1 - y0 + 1;
      if (n >= 30 && bw >= 0.45 * pitch && bw <= 1.3 * pitch && bh >= 0.45 * pitch && bh <= 3 * pitch && n / (bw * bh) > 0.45) squares++;
    }
  }
  return { colour: 1000 * k / (w * h), squares };
}

/** Computes every feature of a page. */
export function chartLikeFeatures (page: Raster): ChartLikeFeatures {
  const ims = ([0, 1] as const).map((t) => shrink(rotate(page, t), 1700).image);
  const maps: Maps[] = ims.map((im) => mapsOf(im));
  const lines = maps.map((m) => verticalLines(m, Math.round(m.h * 0.15), Math.round(m.h * 0.85)));
  let best = { t: 0, ch: [] as Array<{ i: number; line: VLine }>, raw: -1 };
  for (const t of [0, 1]) {
    const m = maps[t];
    const ch = chain(lines[t], m.h / 2, m.h, m.w);
    if (ch.length > best.ch.length || (ch.length === best.ch.length && lines[t].length > best.raw)) best = { t, ch, raw: lines[t].length };
  }
  const m = maps[best.t];
  const pitch = median(best.ch.slice(1).map((e, k) => xAt(e.line, m.h / 2, m.h) - xAt(best.ch[k].line, m.h / 2, m.h)).filter((d) => d > 0));
  return { lines: best.ch.length, raw: best.raw, cross: lines[1 - best.t].length, pitch, along: alongShare(m), week: weekSpecificity(m, best.ch), ...colourOf(ims[best.t], pitch) };
}

/** Decides from the features. Pass `refusal` when the search was already done. */
export function chartLike (page: Raster, refusal?: { refused: 'no-grid' | 'partial-grid' }): ChartLikeResult {
  const r = refusal ?? (() => { const g = findGrid(page); return 'refused' in g ? g : undefined; })();
  if (r === undefined) return { verdict: 'chart', why: 'grid' };
  const f = chartLikeFeatures(page);
  const why = `${r.refused}, lattice ${f.lines} even / ${f.raw} long / ${f.cross} across, text ${f.along.toFixed(2)} along, week ${f.week.toFixed(2)}, ${f.squares} squares, colour ${f.colour.toFixed(1)}‰`;
  const marked = f.week >= MARK_WEEK || f.squares >= MARK_SQUARES || f.colour >= MARK_COLOUR;
  if (f.lines > 0 && f.along >= (f.colour < 1 ? TABLE_ALONG_GRAY : TABLE_ALONG) && !marked) return { verdict: 'not-chart', why: `ruled table: ${why}`, features: f };
  if (f.lines >= CHART_LINES && f.cross >= CHART_CROSS) return { verdict: 'chart', why, features: f };
  if (r.refused === 'partial-grid') return { verdict: 'doubt', why, features: f };
  if ((f.lines >= DOUBT_LINES || f.raw >= DOUBT_RAW) && f.cross >= DOUBT_CROSS) return { verdict: 'doubt', why, features: f };
  return { verdict: 'not-chart', why, features: f };
}

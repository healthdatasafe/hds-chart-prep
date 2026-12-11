/** Tells whether a refused page could still be a chart, from its lines, text direction and colours. */
import { chain, mapsOf, verticalLines, xAt } from './ruling.ts';
import type { Maps, VLine } from './ruling.ts';
import { alongShare, colourOf, weekSpecificity } from './marks.ts';
import { findGrid } from './grid.ts';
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

/** The middle value, 0 for none. */
const median = (xs: number[]): number => { const s = [...xs].sort((a, b) => a - b); return s.length === 0 ? 0 : s[Math.floor(s.length / 2)]; };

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

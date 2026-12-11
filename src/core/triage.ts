/** Picks the printed form of a page before any form reader runs; one form is recognised by positive cues, the other is the fallback. */
import { chain, mapsOf, peaks, rowProfile, verticalLines } from './ruling.ts';
import { latticeOf } from './span.ts';
import { rotate, shrink } from './raster.ts';
import type { Raster } from './raster.ts';

/** The two answers. */
export type TriageForm = 'creighton' | 'marquette';

/** Numbers behind an answer: the quarter turn, lines in the run, steps with rules, how many column groups were measured, how many show the cue, total cue units. */
export interface TriageEvidence {
  turn: 0 | 1;
  lines: number;
  span: number;
  blocks: number;
  rhythmBlocks: number;
  units: number;
}

/** An answer, whether cues or the fallback gave it, which rule fired, the numbers, and the distance to the threshold in column groups. */
export interface Triage {
  form: TriageForm;
  basis: 'signature' | 'default';
  route?: 'rhythm' | 'columns';
  evidence: TriageEvidence | null;
  margin: number;
}

/** Width of a column group. */
export const BLOCK_COLS = 7;
/** Two rules closer than this, in column steps, count once. */
export const SPLIT_GAP = 0.45;
/** Range, in column steps, of the gap between two writing rules. */
export const LINE_GAP_MIN = 0.55; export const LINE_GAP_MAX = 1.25;
/** Range of the wider gap of a coloured header, and its least ratio to the widest writing gap beside it. */
export const BAND_GAP_MIN = 1.2; export const BAND_GAP_MAX = 2.1; export const BAND_OVER = 1.1;
/** Writing gaps between two header gaps. */
export const RUN_MIN = 3; export const RUN_MAX = 5;
/** Cue units a column group needs. */
export const UNITS_PER_BLOCK = 2;
/** Column groups with the cue that decide. */
export const RHYTHM_BLOCKS = 3;
/** Second rule: width of the ruled area in steps, and the cue units it needs. */
export const SPAN_MIN = 39; export const SPAN_MAX = 41; export const SPAN_UNITS = 3;

/** Counts header-bounded groups of writing gaps in one column group. */
export function rhythmUnits (ys: number[]): number {
  const kept: number[] = [];
  for (const y of ys) if (kept.length === 0 || y - kept[kept.length - 1] >= SPLIT_GAP) kept.push(y);
  const gaps = kept.slice(1).map((y, k) => y - kept[k]);
  const bands = gaps.flatMap((g, k) => (g >= BAND_GAP_MIN && g <= BAND_GAP_MAX ? [k] : []));
  let n = 0;
  for (let b = 1; b < bands.length; b++) {
    const run = gaps.slice(bands[b - 1] + 1, bands[b]);
    if (run.length < RUN_MIN || run.length > RUN_MAX || run.some((g) => g < LINE_GAP_MIN || g > LINE_GAP_MAX)) continue;
    if (Math.min(gaps[bands[b - 1]], gaps[bands[b]]) >= BAND_OVER * Math.max(...run)) n++;
  }
  return n;
}

/** Measures one quarter turn, or nothing when it shows no regular run. */
function evidenceIn (page: Raster, turn: 0 | 1): TriageEvidence | null {
  const { image: im } = shrink(rotate(page, turn), 1700);
  const m = mapsOf(im); const { w, h } = m;
  const ch = chain(verticalLines(m, Math.round(h * 0.15), Math.round(h * 0.85)), h / 2, h, w);
  if (ch.length < 12) return null;
  const L = latticeOf(m, ch);
  let blocks = 0; let rhythmBlocks = 0; let units = 0;
  for (let a = L.lo; a + 3 <= L.hi; a += BLOCK_COLS) {
    const p = rowProfile(m, L.lat(a), L.lat(Math.min(L.hi, a + BLOCK_COLS)), 0);
    const u = rhythmUnits(peaks(p, 0.45, Math.max(3, Math.round(L.colW * 0.18))).map((q) => q.y / L.colW));
    blocks++; units += u; if (u >= UNITS_PER_BLOCK) rhythmBlocks++;
  }
  return { turn, lines: ch.length, span: L.hi - L.lo, blocks, rhythmBlocks, units };
}

/** Looks at two quarter turns and keeps the stronger. */
export function triage (page: Raster): Triage {
  const seen = ([0, 1] as const).map((t) => evidenceIn(page, t)).filter((e): e is TriageEvidence => e !== null);
  const best = seen.reduce<TriageEvidence | null>((a, e) => (a === null || e.rhythmBlocks > a.rhythmBlocks || (e.rhythmBlocks === a.rhythmBlocks && e.units > a.units) ? e : a), null);
  const blocks = best?.rhythmBlocks ?? 0;
  if (best !== null && blocks >= RHYTHM_BLOCKS) return { form: 'marquette', basis: 'signature', route: 'rhythm', evidence: best, margin: blocks - RHYTHM_BLOCKS + 1 };
  const wide = seen.find((e) => e.span >= SPAN_MIN && e.span <= SPAN_MAX && e.units >= SPAN_UNITS);
  if (wide !== undefined) return { form: 'marquette', basis: 'signature', route: 'columns', evidence: wide, margin: wide.units - SPAN_UNITS + 1 };
  return { form: 'creighton', basis: 'default', evidence: best, margin: RHYTHM_BLOCKS - blocks };
}

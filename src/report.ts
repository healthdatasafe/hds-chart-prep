/** The quality report: its types, and how it is built from what is known so far. */
import type { ChartLike } from './core/chart-like.ts';
import type { GridRefusal } from './core/grid.ts';
import type { Side, Size, Turns } from './geometry.ts';
import type { GateFacts } from './gates.ts';
import type { MessageCode } from './messages/index.ts';
import { refusalOf } from './refusal.ts';
import type { Template } from './template.ts';
import { DEFAULT_POLICY, LIMITS } from './thresholds.ts';
import type { ThresholdName, Thresholds } from './thresholds.ts';
import { LIB } from './version.ts';

export type Level = 'pass' | 'info' | 'warn' | 'block' | 'skipped';
export type Basis = 'certain' | 'reader-refuses' | 'threshold' | 'measure-only';
export type CheckCode = 'decode-failed' | 'decode-unsupported' | 'decode-too-large' | 'too-small' | 'low-resolution' | 'not-a-chart'
  | 'form-not-supported' | 'no-grid' | 'chart-cut' | 'columns-missing' | 'rows-missing' | 'rows-covered' | 'placement-not-proven' | 'tilted' | 'too-tilted' | 'blurred' | 'too-dark'
  | 'uneven-light' | 'not-checked';

/** `side`: side of the picture as displayed. `columns`, `rows`: the chart's own numbers, from 1, inclusive. */
export interface Region { side?: Side; columns?: [number, number]; rows?: [number, number] }
export interface Check {
  code: CheckCode;
  level: Level;
  basis: Basis;
  region?: Region;
  value?: number;
  unit?: 'px' | 'px/column' | 'pitch' | 'grey' | 'share' | 'count' | 'megapixel' | 'ms' | 'degree';
  /** null: measured, no threshold yet. */
  threshold?: number | null;
  provisional: boolean;
  /** The finder's refusal text: logs only, never shown to a person. */
  detail?: string;
}
/**
 * Which printed form the page is, before any grid search. `basis`: `signature`, cues of the form were seen; `default`, none were, and
 * the page is checked as the layout this lib reads. `margin`: how far the cues are from the threshold, in column groups (1 at least).
 */
export interface FormFacts { id: 'creighton' | 'marquette'; basis: 'signature' | 'default'; margin: number }
export interface QualityReport {
  /** 2: `form` and the `form-not-supported` check (1 had neither). */
  v: 2;
  lib: string;
  /** The layout the picture was checked against; `none` when its form has no layout here (`form-not-supported`). */
  template: string;
  /** Absent when the form was not looked at (a check stopped before it). */
  form?: FormFacts;
  verdict: 'ok' | 'warn' | 'block' | 'unchecked';
  coverage: 'full' | 'cheap';
  grid: 'found' | 'partial' | 'none' | 'not-run';
  turns?: Turns;
  cols?: number;
  rows?: number;
  quality?: number;
  /** `proven` only with a located grid. `not-proven`: no turn is reported, applied or guessed. */
  orientation: { state: 'proven' | 'not-proven' | 'not-run'; via?: 'plain' | 'pre-rotation'; preRotationDeg?: number; estimateDeg?: number };
  picture: Size;
  work: Size;
  /** In pixels of the uploaded picture. */
  pxPerColumn?: number;
  /** In pixels of the work raster: what the pixel measures saw. */
  pxPerColumnWork?: number;
  tiltDeg?: number;
  /** Every check, passed and skipped ones included. */
  checks: Check[];
  /** Worst first; what the host shows. */
  messages: Array<{ code: MessageCode; params?: Record<string, string | number> }>;
  ms: { total: number; probe: number; form?: number; grid?: number; gates?: number; cells?: number };
}

/**
 * A located grid. `right`, `bottom`: the sides of the picture those of the chart face. `preRotationDeg`: found on a rotated copy.
 * `covered`: of the rows not located, the last ones hidden inside the picture (a sheet over them), not cut by its edge.
 */
export interface GridFacts {
  turns: Turns;
  cols: number;
  rows: number;
  covered?: number;
  quality: number;
  pxPerColumn: number;
  pxPerColumnWork: number;
  tiltDeg: number;
  right: Side;
  bottom: Side;
  preRotationDeg?: number;
}

/** What a check knows at one moment. */
export interface Known {
  template: Template;
  thresholds: Thresholds;
  policy?: Partial<Record<CheckCode, Level>>;
  picture: Size;
  work: Size;
  /** Grey level of the page's paper, before the grid. */
  paper?: number;
  form?: FormFacts;
  grid?: GridFacts;
  refusal?: GridRefusal;
  /** Refused as it is and on a level copy, by enough for the tilt to be the reason, unless it is no chart: the level copy's refusal. */
  tilted?: GridRefusal;
  chart?: ChartLike;
  estimateDeg?: number;
  gates?: GateFacts;
  /** The check stopped before its end, for want of time: a search it needed was not run. */
  stopped?: { ms: number; budgetMs: number };
  ms: QualityReport['ms'];
}

type Extra = Partial<Omit<Check, 'code' | 'level' | 'basis'>>;

function checksOf (k: Known): Check[] {
  const { grid, refusal } = k; const rotated = grid?.preRotationDeg;
  const t = k.thresholds; const policy = { ...DEFAULT_POLICY, ...k.policy }; const out: Check[] = [];
  const provisional = (name: ThresholdName): Pick<Check, 'threshold' | 'provisional'> => ({ threshold: t[name], provisional: LIMITS[name][1] });
  /** `fired`: null when it could not be looked at. */
  const add = (code: CheckCode, basis: Basis, fired: boolean | null, extra: Extra = {}): void => {
    out.push({ code, level: fired === null ? 'skipped' : fired ? policy[code] : 'pass', basis, provisional: false, ...extra });
  };
  // there are pixels: it was decoded
  for (const code of ['decode-failed', 'decode-unsupported'] as const) add(code, 'certain', false);
  const mp = k.picture.width * k.picture.height / 1e6;
  add('decode-too-large', 'certain', mp > t.maxMegapixels, { value: mp, unit: 'megapixel', ...provisional('maxMegapixels') });

  const long = Math.max(k.picture.width, k.picture.height); const px = grid?.pxPerColumn;
  if (px === undefined) add('too-small', 'threshold', long < t.minLongSide, { value: long, unit: 'px', ...provisional('minLongSide') });
  else add('too-small', 'threshold', px < t.pxBlock, { value: px, unit: 'px/column', ...provisional('pxBlock') });
  add('low-resolution', 'threshold', px === undefined ? null : px >= t.pxBlock && px < t.pxWarn, px === undefined ? provisional('pxWarn') : { value: px, unit: 'px/column', ...provisional('pxWarn') });

  const r = refusal === undefined ? null : refusalOf(refusal);
  const notChart = k.chart === 'not-chart' && (k.tilted !== undefined || r?.code === 'no-grid');
  // a refusal of a picture this tilted is put down to the tilt; a cut seen on the level copy is as true as on a level picture
  const tooTilted = k.tilted !== undefined && !notChart;
  const level = tooTilted && k.tilted !== undefined ? refusalOf(k.tilted) : null;
  const refused = (code: CheckCode, fired: boolean, region?: Region): void => {
    // without the search that was called for, a refusal is no block
    const looked = (grid !== undefined || refusal !== undefined) && !tooTilted && !(k.stopped !== undefined && policy[code] === 'block');
    add(code, 'reader-refuses', looked ? fired : null, { provisional: true, ...(looked && fired ? { detail: refusal?.detail } : {}), ...(looked && fired && region !== undefined ? { region } : {}) });
  };
  refused('not-a-chart', notChart);
  // the form, told before any search: a page of another form has no grid to look for
  const other = k.form?.id === 'marquette';
  add('form-not-supported', 'reader-refuses', k.form === undefined ? null : other, { provisional: true, ...(other ? { value: k.form?.margin, unit: 'count' as const } : {}) });
  refused('no-grid', r?.code === 'no-grid' && !notChart);
  if (level?.code === 'chart-cut' && level.side !== undefined) add('chart-cut', 'reader-refuses', true, { provisional: true, detail: k.tilted?.detail, region: { side: level.side } });
  else refused('chart-cut', r?.code === 'chart-cut' && !notChart, r?.side === undefined ? undefined : { side: r.side });
  refused('placement-not-proven', r?.code === 'placement-not-proven' && !notChart);

  const { cols, rows, weekEvery } = k.template;
  const missing = (code: 'columns-missing' | 'rows-missing', have: number | undefined, want: number, side: Side | undefined): void => {
    const n = have === undefined ? null : want - have;
    if (n === null || n <= 0) { add(code, 'threshold', n === null ? null : false, n === null ? {} : { value: n, unit: 'count', threshold: 0 }); return; }
    const region: Region = { side, [code === 'columns-missing' ? 'columns' : 'rows']: [want - n + 1, want] };
    add(code, 'threshold', true, { value: n, unit: 'count', threshold: 0, region });
  };
  missing('columns-missing', grid?.cols, cols, grid?.right);
  // rows hidden inside the picture are said apart from rows past its edge: no side, the photo is not cut there
  const covered = grid?.covered ?? 0;
  missing('rows-missing', grid === undefined ? undefined : grid.rows + covered, rows, grid?.bottom);
  if (grid === undefined || covered === 0) add('rows-covered', 'threshold', grid === undefined ? null : false, grid === undefined ? {} : { value: 0, unit: 'count', threshold: 0 });
  else add('rows-covered', 'threshold', true, { value: covered, unit: 'count', threshold: 0, region: { rows: [grid.rows + 1, grid.rows + covered] } });
  add('too-tilted', 'reader-refuses', grid === undefined && refusal === undefined ? null : tooTilted, tooTilted ? { value: Math.abs(k.estimateDeg ?? 0), unit: 'degree', ...provisional('tiltBlock'), detail: refusal?.detail } : provisional('tiltBlock'));
  add('tilted', 'threshold', grid === undefined ? null : rotated !== undefined, rotated === undefined ? provisional('tiltMin') : { value: Math.abs(rotated), unit: 'degree', ...provisional('tiltMin') });

  // the blur limit does not hold for resampled pixels: not looked at on a rotated page
  const seen = k.gates === undefined || rotated !== undefined ? [] : k.gates.blur.filter((b) => b.rise !== null);
  const blurred = seen.filter((b) => (b.rise as number) > t.blurWarn);
  const worst = [...seen].sort((a, b) => (b.rise as number) - (a.rise as number)).slice(0, 1);
  if (seen.length === 0) add('blurred', 'threshold', null, provisional('blurWarn'));
  for (const b of blurred.length > 0 ? blurred : worst) {
    const from = Math.floor((b.columns[0] - 1) / weekEvery) * weekEvery + 1;
    add('blurred', 'threshold', blurred.length > 0, { value: b.rise as number, unit: 'pitch', region: { columns: [from, b.columns[1]] }, ...provisional('blurWarn') });
  }
  const paper = k.gates?.paper ?? k.paper;
  const dark = paper === undefined ? null : paper < t.darkPaper;
  // on a located chart a measure; when nothing is found, worth saying first
  if (dark === true && grid === undefined && k.policy?.['too-dark'] === undefined) policy['too-dark'] = 'warn';
  add('too-dark', 'threshold', dark, paper === undefined ? provisional('darkPaper') : { value: paper, unit: 'grey', ...provisional('darkPaper') });
  const light = k.gates?.light; const lit = light !== undefined && !Number.isNaN(light);
  add('uneven-light', 'measure-only', lit ? true : null, { provisional: true, threshold: null, ...(lit ? { value: light, unit: 'share' as const } : {}) });
  add('not-checked', 'threshold', k.stopped !== undefined, { provisional: true, ...(k.stopped === undefined ? {} : { value: k.stopped.ms, unit: 'ms' as const, threshold: k.stopped.budgetMs, ...(refusal === undefined ? {} : { detail: refusal.detail }) }) });
  return out;
}

function messagesOf (checks: Check[], none: boolean): QualityReport['messages'] {
  const rank = (c: Check): number => (none && c.code === 'too-dark' ? 0 : c.level === 'block' ? 1 : 2);
  const shown = checks.filter((c) => c.level === 'block' || c.level === 'warn').sort((a, b) => rank(a) - rank(b));
  const out: QualityReport['messages'] = [];
  for (const c of shown) {
    if (c.code === 'uneven-light' || out.some((m) => m.code === c.code)) continue;
    const side = c.region?.side;
    const code: MessageCode = c.code === 'chart-cut' && side !== undefined ? 'chart-cut-side' : c.code;
    // the form is named in the message: the only other form told apart is Marquette's
    if (c.code === 'form-not-supported') { out.push({ code, params: { form: 'Marquette' } }); continue; }
    out.push(side === undefined ? { code } : { code, params: { side } });
  }
  return out.length === 0 ? [{ code: 'ok' }] : out;
}

function finish (report: Omit<QualityReport, 'verdict' | 'messages'>): QualityReport {
  const has = (l: Level): boolean => report.checks.some((c) => c.level === l);
  const verdict = has('block') ? 'block' : report.coverage === 'cheap' ? 'unchecked' : has('warn') ? 'warn' : 'ok';
  return { ...report, verdict, messages: messagesOf(report.checks, report.grid === 'none') };
}

/** The report of what is known. Plain JSON. */
export function reportOf (k: Known): QualityReport {
  const { grid, refusal } = k; const other = k.form?.id === 'marquette';
  return finish({
    v: 2,
    lib: LIB,
    template: other ? 'none' : k.template.id,
    ...(k.form === undefined ? {} : { form: { ...k.form } }),
    // a page of another form is fully checked once its form is known
    coverage: k.stopped === undefined && (other || refusal !== undefined || k.gates !== undefined) ? 'full' : 'cheap',
    grid: grid !== undefined ? 'found' : refusal === undefined ? 'not-run' : refusal.refused === 'partial-grid' ? 'partial' : 'none',
    ...(grid === undefined ? {} : { turns: grid.turns, cols: grid.cols, rows: grid.rows, quality: grid.quality }),
    orientation: {
      state: grid !== undefined ? 'proven' : refusal !== undefined ? 'not-proven' : 'not-run',
      ...(grid === undefined ? {} : grid.preRotationDeg === undefined ? { via: 'plain' as const } : { via: 'pre-rotation' as const, preRotationDeg: grid.preRotationDeg }),
      ...(k.estimateDeg === undefined ? {} : { estimateDeg: k.estimateDeg })
    },
    picture: { ...k.picture },
    work: { ...k.work },
    ...(grid === undefined ? {} : { pxPerColumn: grid.pxPerColumn, pxPerColumnWork: grid.pxPerColumnWork, tiltDeg: grid.tiltDeg }),
    checks: checksOf(k),
    ms: { ...k.ms }
  });
}

/** A report of one check, when there is nothing else to say: a file not decoded, no answer in time. */
export function bareReport (template: string, check: Check, picture: Size, work: Size, ms = 0): QualityReport {
  return finish({ v: 2, lib: LIB, template, coverage: 'cheap', grid: 'not-run', orientation: { state: 'not-run' }, picture, work, checks: [check], ms: { total: ms, probe: 0 } });
}

/** A report cut short from outside: its time was over. A report whose checks are complete stays as it is. */
export function cutShort (report: QualityReport, ms: number, budgetMs: number): QualityReport {
  if (report.coverage === 'full') return report;
  const { verdict: _v, messages: _m, ...rest } = report;
  const checks = report.checks.map((c) => (c.code === 'not-checked' ? { ...c, level: 'warn' as const, value: ms, unit: 'ms' as const, threshold: budgetMs } : c));
  return finish({ ...rest, checks });
}

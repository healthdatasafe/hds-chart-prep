/** The whole check of one picture, in one pass. */
import { gray, shrink } from './core/raster.ts';
import type { FindGridOptions, Grid, GridRefusal } from './core/grid.ts';
import type { Raster } from './core/raster.ts';
import { triage } from './core/triage.ts';
import { cellMap } from './cell-map.ts';
import type { CellMap } from './cell-map.ts';
import { engineOf } from './engine.ts';
import type { TemplateEngine } from './engine.ts';
import { gridFacts } from './facts.ts';
import { gates, pagePaper } from './gates.ts';
import { apply, footprintOf, nodesOf, pictureSide, skewOf, toPicture } from './geometry.ts';
import type { Pose } from './geometry.ts';
import { meshJson } from './mesh.ts';
import type { MeshPayload } from './mesh.ts';
import { estimateTilt, preRotate } from './orient.ts';
import { rectify } from './rectify.ts';
import type { RectifyOptions } from './rectify.ts';
import { reportOf } from './report.ts';
import type { CheckCode, Known, Level, QualityReport } from './report.ts';
import { FC_35X6 } from './template.ts';
import type { Template } from './template.ts';
import { DEFAULT_BUDGET_MS, thresholdsWith } from './thresholds.ts';
import type { Thresholds } from './thresholds.ts';

export interface AssessOptions {
  template?: Template;
  /** The picture that will be uploaded, as displayed. Default: the raster's own size. */
  picture?: MeshPayload['picture'];
  /** A raster longer than this is shrunk first. Default 1700; 0 = never. */
  workSide?: number;
  /**
   * Already located: the search is not run again. A grid or a grid refusal still has its form told first; a `FormRefusal` (from
   * `locate`) is the answer itself.
   */
  located?: Grid | GridRefusal | FormRefusal;
  /** Budget in ms for the whole check; 0 = none. Default 5000. */
  budgetMs?: number;
  thresholds?: Partial<Thresholds>;
  policy?: Partial<Record<CheckCode, Level>>;
  /** Clock. Default performance.now. */
  now?: () => number;
}
export interface CheckOptions extends AssessOptions {
  cells?: 'none' | 'stickers';
  prefill?: boolean;
  /** Search again on a rotated copy when the plain search refuses. Default true. */
  autoRotate?: boolean;
  preview?: RectifyOptions | false;
  decoder?: MeshPayload['work']['decoder'];
}
export interface CheckResult { report: QualityReport; mesh?: MeshPayload; cells?: CellMap; preview?: { width: number; height: number; data: Uint8ClampedArray } }
export type Stage = 'cheap' | 'form' | 'grid' | 'gates' | 'cells' | 'preview';

/** Time of a full search over the time of one grey conversion of the same raster. */
const SEARCH_PER_PROBE = 180;
/** Time of telling the form over the time of one grey conversion (measured: about 80, the search about 180). */
const FORM_PER_PROBE = 80;

/** A page whose printed form has no layout here, told before any search: `margin` in column groups. */
export interface FormRefusal { refused: 'form-not-supported'; form: 'marquette'; margin: number }
export const isFormRefusal = (x: unknown): x is FormRefusal => typeof x === 'object' && x !== null && (x as { refused?: unknown }).refused === 'form-not-supported';

/**
 * Refusals of the core's texture exit: the search stopped after the picture's first two quarter turns, with no face-on search, for
 * want of any ruled line either way. A chart's lines run its height or its width, so such a page is reported as no chart without
 * `chartLike` (0.1 to 0.25 s on desktop).
 */
const UNRULED = new WeakSet<GridRefusal>();

/** The search, its refusal marked when it is the texture exit (told by the quarter turns it searched). */
function searchOf (engine: TemplateEngine, raster: Raster, o?: FindGridOptions): Grid | GridRefusal {
  let picture = 0; let faceOn = 0;
  const g = engine.findGrid(raster, { ...o, searched: (on) => { if (on === 'face-on') faceOn++; else picture++; } });
  if ('refused' in g && picture === 2 && faceOn === 0) UNRULED.add(g);
  return g;
}

/** The form of a raster, then the grid of it in one of its four quarter turns, or a refusal. The raster is not shrunk here. */
export function locate (raster: Raster, options: { template?: Template } = {}): Grid | GridRefusal | FormRefusal {
  const t = triage(raster);
  if (t.form === 'marquette') return { refused: 'form-not-supported', form: 'marquette', margin: t.margin };
  return searchOf(engineOf(options.template ?? FC_35X6), raster);
}

/**
 * A `no-grid` this close to the core's lattice bar (0.72) is a near miss, not a missing grid: the lines are there, and the
 * resampling to the work size decided (a browser's JPEG decoder put bench chart-v1-03 at 0.720, another at 0.729; the Reader,
 * from its own scale, reads it whole). One more look at a slightly larger copy before the picture is blocked.
 */
export const NEAR_GRID_QUALITY = 0.7;
/** The second look's long side, over the work side. */
export const SECOND_LOOK = 1.06;

/** The second look's search, when the first refused with a near miss: its grid, or null (no look, or refused again). */
export function secondLook (raster: Raster, first: Grid | GridRefusal, workSide: number, search: (r: Raster) => Grid | GridRefusal): Grid | null {
  if (!('refused' in first) || first.refused !== 'no-grid' || first.quality === undefined || first.quality < NEAR_GRID_QUALITY) return null;
  const side = Math.round(workSide * SECOND_LOOK);
  if (workSide === 0 || Math.max(raster.width, raster.height) <= workSide) return null;
  const again = search(shrink(raster, side).image);
  return 'refused' in again ? null : again;
}

/** `missed`: a second search was called for and not run. `refusedAt`: the second search, refused too. */
interface Turned { located: Grid | GridRefusal; pose?: Pose; estimateDeg?: number; missed?: true; refusedAt?: { image: Raster; refusal: GridRefusal } }

/** How much of the picture there must be beside the grid's own start, in columns, for it to be the chart's. */
const LEFT_MARGIN = 0.6;

/**
 * A grid found on a rotated copy, short of columns: the copied search wants room beside it, and the copy's white corners are room
 * enough. So the room is asked for in the picture itself.
 */
export function cutByEdge (g: Grid, pose: Pose, cols: number): GridRefusal | null {
  if (g.cols >= cols) return null;
  const map = toPicture(g, pose);
  const inside = nodesOf(g).every(([p, q]) => {
    const [u, v] = apply(map, [p[0] + (p[0] - q[0]) * LEFT_MARGIN, p[1] + (p[1] - q[1]) * LEFT_MARGIN]);
    return u >= 0 && u <= 1 && v >= 0 && v <= 1;
  });
  return inside ? null : { refused: 'partial-grid', detail: `${g.cols} columns, left edge not visible in the picture`, side: pictureSide(g, 'left', pose) };
}

/**
 * After a refusal of the plain search: rotate by the tilt and search; refused again, two more angles beside it; then once more by
 * what the mesh found says is left.
 */
export function searchRotated (work: Raster, plain: GridRefusal, search: (r: Raster, o?: FindGridOptions) => Grid | GridRefusal, cols: number, t: Thresholds, allowed: () => boolean): Turned {
  // the copy's white corners are outside the picture: rows there are cut by its edge, never covered
  const find = ({ image, pose }: { image: Raster; pose: Pose }): Grid | GridRefusal => { const g = search(image, { picture: footprintOf(pose) }); return 'refused' in g ? g : cutByEdge(g, pose, cols) ?? g; };
  const tilt = estimateTilt(work);
  if (tilt === null) return { located: plain };
  const estimateDeg = tilt.deg;
  if (Math.abs(tilt.deg) < t.tiltMin) return { located: plain, estimateDeg };
  if (!allowed()) return { located: plain, estimateDeg, missed: true };
  const sign = tilt.residual < 0 ? -1 : 1;
  let refusal = plain; let refusedAt: Turned['refusedAt'];
  for (const deg of [tilt.deg, tilt.deg + sign * t.tiltStep, tilt.deg - sign * t.tiltStep]) {
    if (refusedAt !== undefined && !allowed()) break;
    const first = preRotate(work, -deg); const a = find(first);
    if ('refused' in a) {
      refusedAt ??= { image: first.image, refusal: a };
      // it says more only when the plain search saw nothing
      if (refusal.refused === 'no-grid' && a.refused === 'partial-grid') refusal = a;
      continue;
    }
    const rest = skewOf(a).tilt;
    if (Math.abs(rest) >= t.refineMin && allowed()) {
      const second = preRotate(work, -deg - rest); const b = find(second);
      if (!('refused' in b) && b.quality >= a.quality && b.cols >= a.cols && b.rows >= a.rows) return { located: b, pose: second.pose, estimateDeg };
    }
    return { located: a, pose: first.pose, estimateDeg };
  }
  return { located: refusal, estimateDeg, refusedAt };
}

/** The time of one `gray` in ms: the middle of three samples, each as many runs as take 8 ms (a few at most). */
function probeOf (work: Raster, now: () => number): { ms: number; grey: Uint8Array } {
  let grey: Uint8Array = new Uint8Array(0);
  const samples = [0, 1, 2].map(() => {
    const from = now(); let runs = 0; let spent = 0;
    do { grey = gray(work); runs++; spent = now() - from; } while (spent < 8 && runs < 10);
    return spent / runs;
  });
  return { ms: samples.sort((x, y) => x - y)[1], grey };
}

export function runCheck (raster: Raster, options: CheckOptions = {}, onStage: (stage: Stage, partial: CheckResult) => void = () => {}): CheckResult {
  const now = options.now ?? (() => performance.now()); const t0 = now();
  const template = options.template ?? FC_35X6; const engine = engineOf(template); const thresholds = thresholdsWith(options.thresholds);
  const picture = options.picture ?? { width: raster.width, height: raster.height };
  const budgetMs = options.budgetMs ?? DEFAULT_BUDGET_MS; const workSide = options.workSide ?? 1700;
  const left = (): number => (budgetMs === 0 ? Infinity : budgetMs - (now() - t0));
  const work = workSide === 0 ? raster : shrink(raster, workSide).image;

  const { ms: probe, grey } = probeOf(work, now);
  const known: Known = { template, thresholds, policy: options.policy, picture: { width: picture.width, height: picture.height }, work: { width: work.width, height: work.height }, paper: pagePaper(grey), ms: { total: 0, probe } };
  const result: CheckResult = { report: undefined as unknown as QualityReport };
  const stage = (name?: Stage): void => {
    known.ms.total = now() - t0;
    result.report = reportOf(known);
    if (name !== undefined) onStage(name, { ...result });
  };
  stage('cheap');
  if (result.report.verdict === 'block') return result;

  const given = options.located;
  const predicted = SEARCH_PER_PROBE * probe; const formCost = isFormRefusal(given) ? 0 : FORM_PER_PROBE * probe;
  const search = given === undefined ? predicted : 0;
  if (search > left()) {
    known.stopped = { ms: now() - t0 + search, budgetMs };
    stage();
    return result;
  }
  // the form first: a page of another form gets no search, and no grid is ever proposed on it. When only the search fits the
  // budget, it runs without the form (the report has no `form`): a slow device gets no new `not-checked`, the server tells the form
  let a = now();
  if (isFormRefusal(given)) known.form = { id: 'marquette', basis: 'signature', margin: given.margin };
  else if (formCost + search <= left()) { const t = triage(work); known.form = { id: t.form, basis: t.basis, margin: t.margin }; }
  if (known.form !== undefined) {
    known.ms.form = now() - a;
    if (known.form.id === 'marquette') { stage('form'); return result; }
    stage('form');
  }
  a = now();
  // what a search takes, learnt as they run: the prediction may be short on a busy device
  let cost = predicted;
  const find = (r: Raster, o?: FindGridOptions): Grid | GridRefusal => { const from = now(); const g = searchOf(engine, r, o); cost = Math.max(cost, now() - from); return g; };
  let turned: Turned = { located: (given as Grid | GridRefusal | undefined) ?? find(work) };
  if (options.located === undefined && cost <= left()) {
    const again = secondLook(raster, turned.located, workSide, find);
    if (again !== null) turned = { located: again };
  }
  if ('refused' in turned.located && options.located === undefined && options.autoRotate !== false) {
    turned = searchRotated(work, turned.located, find, template.cols, thresholds, () => cost <= left());
  }
  const { located, pose } = turned;
  known.estimateDeg = turned.estimateDeg;
  if ('refused' in located) {
    known.refusal = located;
    if (turned.missed === true) known.stopped = { ms: now() - t0 + cost, budgetMs };
    else if (turned.refusedAt !== undefined && Math.abs(turned.estimateDeg ?? 0) >= thresholds.tiltBlock) {
      known.tilted = turned.refusedAt.refusal;
      known.chart = engine.chartLike(turned.refusedAt.image, turned.refusedAt.refusal).verdict;
    } else if (located.refused === 'no-grid') known.chart = UNRULED.has(located) ? 'not-chart' : engine.chartLike(work, located).verdict;
    known.ms.grid = now() - a;
    stage('grid');
    return result;
  }
  known.ms.grid = now() - a;
  known.grid = gridFacts(located, picture, pose);
  result.mesh = meshJson(located, picture, options.decoder, pose);
  stage('grid');

  a = now();
  known.gates = gates(located, gray(located.page), thresholds.minContrast);
  known.ms.gates = now() - a;
  stage('gates');
  if (options.cells !== 'none') {
    a = now();
    result.cells = cellMap(located, { prefill: options.prefill, pxPerColumnWork: known.grid.pxPerColumnWork, pose, thresholds: options.thresholds });
    known.ms.cells = now() - a;
    stage('cells');
  }
  if (options.preview !== undefined && options.preview !== false) {
    const { image } = rectify(located, options.preview);
    result.preview = { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data.buffer) };
    stage('preview');
  }
  return result;
}

/** The report alone, the plain search only. */
export function assess (raster: Raster, options: AssessOptions = {}): QualityReport {
  return runCheck(raster, { ...options, cells: 'none', autoRotate: false, preview: false }).report;
}

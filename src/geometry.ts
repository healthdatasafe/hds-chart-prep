/** Distances on a located grid, and the one map from its page back to the picture. */
import type { Footprint, Grid } from './core/grid.ts';
import type { Pt } from './core/raster.ts';
import { hLines, templateById } from './template.ts';

export type Side = 'left' | 'right' | 'top' | 'bottom';
export type Turns = 0 | 1 | 2 | 3;
export interface Size { width: number; height: number }
/** How the page a grid was found on relates to the work raster: rotated by `preRotationDeg` clockwise about its centre. */
export interface Pose { preRotationDeg: number; source: Size; rotated: Size }

export function median (a: number[]): number {
  if (a.length === 0) return NaN;
  const s = [...a].sort((x, y) => x - y); const m = s.length >> 1;
  return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}
export const dist = (p: Pt, q: Pt): number => Math.hypot(q[0] - p[0], q[1] - p[1]);

/** The grid's nodes: its horizontal lines, each with its column lines. */
export function nodesOf (g: Grid): Pt[][] {
  return g.mesh.slice(0, hLines(templateById(g.template), g.rows)).map((row) => row.slice(0, g.cols + 1));
}

/** Median width of a column and height of a cycle row, in pixels of the grid's page. */
export function pitchOf (g: Grid): { col: number; row: number } {
  const m = nodesOf(g); const step = templateById(g.template).rowBoxes.length;
  const heights: number[] = [];
  for (let k = 1; k + step < m.length; k += step) m[k].forEach((p, c) => heights.push(dist(p, m[k + step][c])));
  return { col: median(m.flatMap((row) => row.slice(1).map((p, c) => dist(p, row[c])))), row: median(heights) };
}

/** How far a grid is from straight: the worst node of each line off the line's mean, in columns; `tilt` in degrees clockwise. */
export function skewOf (g: Grid): { h: number; v: number; tilt: number; pitch: number } {
  const m = nodesOf(g); const pitch = pitchOf(g).col;
  const worst = (a: number[]): number => { const u = a.reduce((x, y) => x + y, 0) / a.length; return Math.max(...a.map((x) => Math.abs(x - u))); };
  const h = Math.max(...m.map((row) => worst(row.map((p) => p[1])))) / pitch;
  const v = Math.max(...m[0].map((_, c) => worst(m.map((row) => row[c][0])))) / pitch;
  const mid = m[m.length >> 1]; const last = mid[mid.length - 1];
  return { h, v, tilt: Math.atan2(last[1] - mid[0][1], last[0] - mid[0][0]) * 180 / Math.PI, pitch };
}

/** x' = a x + b y + c, y' = d x + e y + f */
export type Affine = [number, number, number, number, number, number];
export const apply = (m: Affine, [x, y]: Pt): Pt => [m[0] * x + m[1] * y + m[2], m[3] * x + m[4] * y + m[5]];
const compose = (n: Affine, m: Affine): Affine => [
  n[0] * m[0] + n[1] * m[3], n[0] * m[1] + n[1] * m[4], n[0] * m[2] + n[1] * m[5] + n[2],
  n[3] * m[0] + n[4] * m[3], n[3] * m[1] + n[4] * m[4], n[3] * m[2] + n[4] * m[5] + n[5]
];

/** Width and height of the picture the grid search ran on (the turn undone). */
export const searchedSize = (g: Grid): Size => (g.turns % 2 === 0 ? { width: g.page.width, height: g.page.height } : { width: g.page.height, height: g.page.width });

/** From pixels of the rotated copy to pixels of the raster it was rotated from: the pre-rotation undone. */
function unrotate (pose: Pose): Affine {
  const t = pose.preRotationDeg * Math.PI / 180; const c = Math.cos(t); const s = Math.sin(t);
  const cx = pose.rotated.width / 2; const cy = pose.rotated.height / 2;
  return [c, s, pose.source.width / 2 - c * cx - s * cy, -s, c, pose.source.height / 2 + s * cx - c * cy];
}

/** The raster a rotated copy was made from, as the grid search takes it: the copy's white corners are outside it, never a sheet. */
export function footprintOf (pose: Pose): Footprint {
  return { H: [...unrotate(pose), 0, 0, 1], width: pose.source.width, height: pose.source.height };
}

/** From pixels of the grid's page to the picture as displayed, 0..1: the turn undone, then the pre-rotation, then the scale. */
export function toPicture (g: Grid, pose?: Pose): Affine {
  const W = g.page.width; const H = g.page.height;
  const unturn: Affine = ([[1, 0, 0, 0, 1, 0], [0, 1, 0, -1, 0, W], [-1, 0, W, 0, -1, H], [0, -1, H, 1, 0, 0]] as Affine[])[g.turns];
  const size = pose?.source ?? searchedSize(g);
  const scale: Affine = [1 / size.width, 0, 0, 0, 1 / size.height, 0];
  if (pose === undefined) return compose(scale, unturn);
  return compose(scale, compose(unrotate(pose), unturn));
}

/** Which side of the displayed picture a side of the upright chart faces most. */
export function pictureSide (g: Grid, side: Side, pose?: Pose): Side {
  const m = toPicture(g, pose); const size = pose?.source ?? searchedSize(g);
  const [dx, dy] = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] }[side];
  const u = (m[0] * dx + m[1] * dy) * size.width; const v = (m[3] * dx + m[4] * dy) * size.height;
  return Math.abs(u) >= Math.abs(v) ? (u < 0 ? 'left' : 'right') : (v < 0 ? 'top' : 'bottom');
}

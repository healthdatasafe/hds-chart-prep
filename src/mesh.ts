/** The located grid as a payload in the frame of the uploaded picture, and back. */
import type { Grid } from './core/grid.ts';
import { rotate } from './core/raster.ts';
import type { Pt, Raster } from './core/raster.ts';
import { apply, dist, median, nodesOf, searchedSize, toPicture } from './geometry.ts';
import type { Pose, Size, Turns } from './geometry.ts';
import { sameFile, validMesh } from './payload.ts';
import { templateById } from './template.ts';
import { LIMITS } from './thresholds.ts';
import { LIB } from './version.ts';

export interface MeshPayload {
  v: 1;
  kind: 'hds-chart-mesh';
  lib: string;
  template: string;
  /** Frame of `nodes`: the uploaded picture as displayed (orientation tag applied), x right, y down, both 0..1. `sha256`: of its file, hexadecimal. */
  picture: { width: number; height: number; exifOrientation?: number; sha256?: string };
  /** The raster the mesh was found on (before the turn), and how it was decoded. */
  work: { width: number; height: number; decoder: 'canvas' | 'jpeg-js' | 'pngjs' | 'other' };
  /** Quarter turns clockwise that make the displayed picture upright. The nodes are not turned. */
  turns: Turns;
  /** Degrees clockwise the picture was rotated before the search, 0 for none: upright = rotated by this, then by `turns`. */
  preRotationDeg: number;
  cols: number;
  rows: number;
  quality: number;
  /** Per column line, the share of it drawn under the mesh, 3 decimals. */
  lineSupport: number[];
  /** nodes[line][column line] = [x, y], 5 decimals; lines from the top of the header. */
  nodes: Array<Array<[number, number]>>;
}

export class MeshMismatch extends Error {
  constructor (message: string) { super(message); this.name = 'MeshMismatch'; }
}

const round5 = (v: number): number => Math.round(v * 1e5) / 1e5;

/** `pose`: how the grid's page relates to the work raster; none when the grid was found on the work raster itself. */
export function meshJson (grid: Grid, picture: MeshPayload['picture'], decoder: MeshPayload['work']['decoder'] = 'other', pose?: Pose): MeshPayload {
  const map = toPicture(grid, pose); const size = pose?.source ?? searchedSize(grid);
  return {
    v: 1,
    kind: 'hds-chart-mesh',
    lib: LIB,
    template: grid.template,
    picture: { ...picture },
    work: { width: size.width, height: size.height, decoder },
    turns: grid.turns,
    preRotationDeg: pose?.preRotationDeg ?? 0,
    cols: grid.cols,
    rows: grid.rows,
    quality: grid.quality,
    lineSupport: grid.lineSupport.slice(0, grid.cols + 1).map((v) => Math.round(v * 1000) / 1000),
    nodes: nodesOf(grid).map((row) => row.map((p) => apply(map, p).map(round5) as Pt))
  };
}

/** The payload and the size, the file not looked at. */
export function fits (mesh: MeshPayload, page: Size): 'same' | 'scaled' | 'mismatch' {
  if (!validMesh(mesh)) return 'mismatch';
  const { width, height } = mesh.picture;
  if (page.width === width && page.height === height) return 'same';
  const s = Math.max(page.width, page.height) / Math.max(width, height);
  return Math.abs(page.width - width * s) <= 1 && Math.abs(page.height - height * s) <= 1 ? 'scaled' : 'mismatch';
}

/**
 * 'same': the page has the payload's size; 'scaled': the same shape, each side within 1 px. A mismatch: a malformed payload, and a
 * sha256 that is not the same on both sides. A payload that has one needs the caller's, and the caller's needs the payload's. With none
 * on either side the size alone decides, and another picture of that size passes: a server gives the sha256 of what it received.
 */
export function checkMesh (mesh: MeshPayload, page: Size, file: { sha256?: string } = {}): 'same' | 'scaled' | 'mismatch' {
  if (!validMesh(mesh)) return 'mismatch';
  const { sha256 } = mesh.picture;
  return (sha256 === undefined && file.sha256 === undefined) || sameFile(sha256, file.sha256) ? fits(mesh, page) : 'mismatch';
}

/**
 * How far two meshes of the same picture are apart, in columns of the first; `dx`, `dy`: their mean along the picture's axes. null
 * when their columns or rows differ, or one is malformed. A server compares its own mesh of the original with the one received.
 */
export function meshDistance (a: MeshPayload, b: MeshPayload): { p95: number; max: number; dx: number; dy: number } | null {
  if (!validMesh(a) || !validMesh(b) || a.cols !== b.cols || a.rows !== b.rows) return null;
  const { width: w, height: h } = a.picture; const at = ([x, y]: Pt): Pt => [x * w, y * h];
  const pitch = median(a.nodes.flatMap((row) => row.slice(1).map((p, c) => dist(at(p), at(row[c])))));
  const moves = a.nodes.flatMap((row, r) => row.map((p, c): Pt => { const q = b.nodes[r][c]; return [(q[0] - p[0]) * w / pitch, (q[1] - p[1]) * h / pitch]; }));
  const d = moves.map(([x, y]) => Math.hypot(x, y)).sort((x, y) => x - y);
  const mean = (i: 0 | 1): number => moves.reduce((s, m) => s + m[i], 0) / moves.length;
  return { p95: d[Math.floor(d.length * 0.95)], max: d[d.length - 1], dx: mean(0), dy: mean(1) };
}

/** Whether two meshes of a picture place the same grid: within the limits `meshP95` and `meshMax`, in columns. */
export function meshAgrees (a: MeshPayload, b: MeshPayload): boolean {
  const d = meshDistance(a, b);
  return d !== null && d.p95 <= LIMITS.meshP95[0] && d.max <= LIMITS.meshMax[0];
}

/** What is wrong, for the error. */
export const mismatch = (mesh: MeshPayload, page: Size): MeshMismatch => {
  return new MeshMismatch(validMesh(mesh) ? `page ${page.width}x${page.height}, mesh of ${mesh.picture.width}x${mesh.picture.height}` : 'malformed mesh');
};

/** The payload as a grid on `page` (the displayed picture). `checkMesh` first: only the payload and the size are checked here, else MeshMismatch is thrown. */
export function gridFromMesh (mesh: MeshPayload, page: Raster): Grid {
  if (fits(mesh, page) === 'mismatch') throw mismatch(mesh, page);
  const turned = rotate(page, mesh.turns);
  const at = ([x, y]: Pt): Pt => {
    const [u, v] = [[x, y], [1 - y, x], [1 - x, 1 - y], [y, 1 - x]][mesh.turns];
    return [u * turned.width, v * turned.height];
  };
  return {
    template: templateById(mesh.template).id as Grid['template'],
    turns: mesh.turns,
    page: turned,
    mesh: mesh.nodes.map((row) => row.map(at)),
    cols: mesh.cols,
    rows: mesh.rows,
    quality: mesh.quality,
    lineSupport: [...mesh.lineSupport]
  };
}

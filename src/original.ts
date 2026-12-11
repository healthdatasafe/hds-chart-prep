/** From the reprocessed picture back to the original: the inverse of the warp that drew it (rectify.ts). */
import type { Pt } from './core/raster.ts';
import { MeshMismatch } from './mesh.ts';
import type { MeshPayload } from './mesh.ts';
import { validLattice, validMesh } from './payload.ts';
import { grown } from './rectify.ts';
import type { ReprocessedPayload } from './reprocess.ts';
import { templateById } from './template.ts';

/** A box in percent of a picture as displayed: from its left edge, from its top edge, across, down. */
export type Box = [number, number, number, number];

/** The cell a position falls in, the last one for anything past it, and how far into it (0..1). */
function cellOf (edges: number[], v: number): [number, number] {
  let i = 0;
  while (i + 2 < edges.length && v >= edges[i + 1]) i++;
  const span = edges[i + 1] - edges[i];
  return [i, span > 0 ? (v - edges[i]) / span : 0];
}

/** Maps a point of the reprocessed picture to the original, both 0..1. In the strip around the grid it follows the outer cells, and may leave the original. */
export function toOriginal (payload: ReprocessedPayload): (p: Pt) => Pt {
  if (!validLattice(payload)) throw new MeshMismatch('malformed lattice');
  const { width, height } = payload.original.picture; const { xs, ys } = payload.lattice; const cols = xs.length - 1;
  const mesh = grown(payload.original.nodes.map((row) => row.map(([x, y]): Pt => [x * width, y * height])), xs[0] * cols / (xs[cols] - xs[0])).nodes;
  const across = [0, ...xs, xs[cols] + xs[0]]; const down = [0, ...ys, ys[ys.length - 1] + ys[0]];
  return ([u, v]) => {
    const [c, s] = cellOf(across, u); const [r, t] = cellOf(down, v);
    const at = (k: 0 | 1): number => {
      const left = mesh[r][c][k] + (mesh[r + 1][c][k] - mesh[r][c][k]) * t; const right = mesh[r][c + 1][k] + (mesh[r + 1][c + 1][k] - mesh[r][c + 1][k]) * t;
      return left + (right - left) * s;
    };
    return [at(0) / width, at(1) / height];
  };
}

/** A side of a box, in percent: as it is when the picture holds it, else the part held, rounded inwards to hundredths. */
function side (from: number, to: number): [number, number] {
  const size = to - from;
  if (from >= 0 && to <= 100 && from + size <= 100) return [from, size];
  const a = Math.max(0, Math.ceil(from * 100 - 1e-9) / 100) + 0;
  let s = Math.round(Math.floor(Math.min(100, to) * 100 + 1e-9) - a * 100) / 100;
  while (s > 0 && a + s > 100) s = Math.round(s * 100 - 1) / 100;
  return [a, s];
}

/** The upright box around points (0..1), the part of it in the picture; null when there is none. */
function around (points: Pt[]): Box | null {
  const xs = points.map((p) => p[0] * 100); const ys = points.map((p) => p[1] * 100);
  const [x, w] = side(Math.min(...xs), Math.max(...xs)); const [y, h] = side(Math.min(...ys), Math.max(...ys));
  return w > 0 && h > 0 ? [x, y, w, h] : null;
}

/** The box of the original around the corners of a box of the reprocessed picture; null when it lies off the original. */
export function boxToOriginal (payload: ReprocessedPayload, [x, y, w, h]: Box): Box | null {
  const map = toOriginal(payload);
  return around([[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([u, v]) => map([u / 100, v / 100])));
}

/** The box of the original around a day of a cycle row (`row` and `col` counted from 0: every box of it); null when there is none, or off the original. */
export function cellBoxInOriginal (payload: ReprocessedPayload | MeshPayload, row: number, col: number): Box | null {
  const mesh = validMesh(payload) ? payload : validLattice(payload) ? payload.original : null;
  if (mesh === null) throw new MeshMismatch('malformed payload');
  if (![row, col].every(Number.isInteger) || row < 0 || col < 0 || row >= mesh.rows || col >= mesh.cols) return null;
  const n = templateById(mesh.template).rowBoxes.length; const top = mesh.nodes[1 + row * n]; const bottom = mesh.nodes[1 + (row + 1) * n];
  return around([top[col], top[col + 1], bottom[col + 1], bottom[col]]);
}

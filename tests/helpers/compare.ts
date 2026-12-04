/** Distances between meshes, in columns. */
import type { MeshPayload } from '../../src/mesh.ts';
import { dist, median } from '../../src/geometry.ts';
import { checkLattice } from '../../src/reprocess.ts';
import type { ReprocessedPayload } from '../../src/reprocess.ts';
import type { Pt, Raster } from '../../src/core/raster.ts';
import { cellQuad } from '../../src/core/grid.ts';
import type { Grid } from '../../src/core/grid.ts';

/** A file's sha256. */
export const SHA = 'ab12'.repeat(16);
/** The payload once its host has written the file's sha256. */
export const complete = (p: ReprocessedPayload): ReprocessedPayload => ({ ...p, picture: { ...p.picture, sha256: SHA } });
/** The lattice check of a picture whose file is the payload's: the print alone decides. */
export const latticeSays = (p: ReprocessedPayload, page: Raster): string => checkLattice(complete(p), page, { sha256: SHA });

/**
 * A day's box in percent of the unturned picture, the part of it in the picture, as the finder this lib was copied from gives it (its
 * `cellBox`, which the lib does not copy), written again here: the reference the lib's own boxes are held to.
 */
export function boxOf (g: Grid, row: number, col: number): [number, number, number, number] {
  const W = g.page.width; const H = g.page.height;
  const pts = cellQuad(g, row, col, 'whole').map(([x, y]) => { const u = x / W; const v = y / H; return [[u, v], [v, 1 - u], [1 - u, 1 - v], [1 - v, u]][g.turns]; });
  const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1]); const l = Math.min(...xs); const t = Math.min(...ys);
  const box: [number, number, number, number] = [l * 100, t * 100, (Math.max(...xs) - l) * 100, (Math.max(...ys) - t) * 100];
  const r2 = (n: number): number => Math.round(n * 100) / 100;
  const [x, y, w, h] = box.map(r2);
  if (x >= 0 && y >= 0 && x + w <= 100 && y + h <= 100) return box;
  const side = (from: number, size: number): [number, number] => {
    const a = Math.max(0, Math.ceil(from * 100 - 1e-9) / 100) + 0;
    let s = r2(Math.floor(Math.min(100, from + size) * 100 + 1e-9) / 100 - a);
    while (s > 0 && a + s > 100) s = r2(s - 0.01);
    return [a, s];
  };
  const [cx, cw] = side(box[0], box[2]); const [cy, ch] = side(box[1], box[3]);
  return [cx, cy, Math.max(0, cw), Math.max(0, ch)];
}

export const pixels = (m: MeshPayload): Pt[][] => m.nodes.map((row) => row.map(([x, y]) => [x * m.picture.width, y * m.picture.height]));
export const pitchOfNodes = (n: Pt[][]): number => median(n.flatMap((row) => row.slice(1).map((p, c) => dist(p, row[c]))));

/** Every node's distance, in columns of `want`. */
export function offsets (got: Pt[][], want: Pt[][]): number[] {
  if (got.length !== want.length || got.some((row, r) => row.length !== want[r].length)) return [Infinity];
  const pitch = pitchOfNodes(want);
  return got.flatMap((row, r) => row.map((p, c) => dist(p, want[r][c]) / pitch));
}
export const p95 = (a: number[]): number => [...a].sort((x, y) => x - y)[Math.floor(a.length * 0.95)];

/** Points of a w by h picture after its rotation by `deg` clockwise about its centre into a W by H canvas. */
export function rotated (n: Pt[][], w: number, h: number, W: number, H: number, deg: number): Pt[][] {
  const t = deg * Math.PI / 180; const c = Math.cos(t); const s = Math.sin(t);
  return n.map((row) => row.map(([x, y]): Pt => { const u = x - w / 2; const v = y - h / 2; return [u * c - v * s + W / 2, u * s + v * c + H / 2]; }));
}

/** The picture that goes up: turned, straightened, from the full-resolution original, with the lattice it was drawn on. */
import type { Grid, GridRefusal } from './core/grid.ts';
import { mapsOf } from './core/ruling.ts';
import type { Maps } from './core/ruling.ts';
import { shrink } from './core/raster.ts';
import type { Pt, Raster } from './core/raster.ts';
import type { Pose, Size } from './geometry.ts';
import { MeshMismatch, fits, meshJson, mismatch } from './mesh.ts';
import type { MeshPayload } from './mesh.ts';
import { sameFile, validLattice } from './payload.ts';
import { warp } from './rectify.ts';
import type { RectifyOptions } from './rectify.ts';
import { templateById } from './template.ts';
import { LIMITS } from './thresholds.ts';
import { LIB } from './version.ts';

export interface ReprocessedPayload {
  v: 1;
  kind: 'hds-chart-reprocessed';
  lib: string;
  template: string;
  /** The reprocessed picture. `sha256`: of the file that is uploaded, hexadecimal. The host must write it once the file is encoded: `checkLattice` refuses a payload without. */
  picture: { width: number; height: number; sha256?: string };
  /** The mesh in the original's frame. */
  original: MeshPayload;
  /** The grid's lines, 0..1 of the reprocessed picture. */
  lattice: { xs: number[]; ys: number[] };
  cols: number;
  rows: number;
  quality: number;
  /** In pixels of the reprocessed picture. */
  pxPerColumn: number;
}

export class NotLocated extends Error {
  constructor (detail: string) { super(`no located grid: ${detail}`); this.name = 'NotLocated'; }
}

/** A grid found on `page` or on a smaller copy of it; `pose` as the check gave it. */
export interface Located { grid: Grid | GridRefusal; pose?: Pose; decoder?: MeshPayload['work']['decoder'] }

const round6 = (v: number): number => Math.round(v * 1e6) / 1e6;

/**
 * `page`: the original as displayed, at its own size. Throws without a located grid: a turn is never guessed. The payload is not
 * complete before the host has written `picture.sha256`. By default no column and no line has fewer pixels than in `page`
 * (`scale: 'max'`), unless the output's long side would be over `maxSide` (4000): `capped` is then the factor applied, else 1.
 */
export function reprocess (page: Raster, from: MeshPayload | Located, options: RectifyOptions = {}): { image: Raster; payload: ReprocessedPayload; capped: number } {
  const located = typeof from === 'object' && from !== null && 'grid' in from ? from : null;
  if (located !== null && 'refused' in located.grid) throw new NotLocated(located.grid.detail);
  const mesh = located !== null ? meshJson(located.grid as Grid, { width: page.width, height: page.height }, located.decoder, located.pose) : from as MeshPayload;
  if (fits(mesh, page) === 'mismatch') throw mismatch(mesh, page);
  const nodes = mesh.nodes.map((row) => row.map(([x, y]) => [x * page.width, y * page.height] as Pt));
  const { image, xs, ys, capped } = warp(page, nodes, { margin: options.margin ?? 3, maxSide: options.maxSide ?? 4000, scale: options.scale ?? 'max' });
  return {
    image,
    capped,
    payload: {
      v: 1,
      kind: 'hds-chart-reprocessed',
      lib: LIB,
      template: mesh.template,
      picture: { width: image.width, height: image.height },
      original: mesh,
      // the size is whole pixels: without a strip the last line may be a hair past it
      lattice: { xs: xs.slice(1, -1).map((x) => Math.min(1, round6(x / image.width))), ys: ys.slice(1, -1).map((y) => Math.min(1, round6(y / image.height))) },
      cols: mesh.cols,
      rows: mesh.rows,
      quality: mesh.quality,
      pxPerColumn: Math.round((xs[2] - xs[1]) * 100) / 100
    }
  };
}

/** The payload as a grid on the reprocessed picture. `checkLattice` first: only the payload and the size are checked here. */
export function gridFromLattice (payload: ReprocessedPayload, page: Raster): Grid {
  if (!validLattice(payload)) throw new MeshMismatch('malformed lattice');
  const { xs, ys } = payload.lattice;
  if (!sameSize(payload, page)) throw new MeshMismatch(`page ${page.width}x${page.height}, lattice of ${payload.picture.width}x${payload.picture.height}`);
  return {
    template: templateById(payload.template).id as Grid['template'],
    turns: 0,
    page,
    mesh: ys.map((y) => xs.map((x) => [x * page.width, y * page.height] as Pt)),
    cols: payload.cols,
    rows: payload.rows,
    quality: payload.quality,
    lineSupport: [...payload.original.lineSupport]
  };
}

const sameSize = (payload: ReprocessedPayload, page: Size): boolean => page.width === payload.picture.width && page.height === payload.picture.height;

/** Share of the steps from `a` to `b` (along one axis) with a mask pixel within `tol` px across. */
export function drawn (mask: Uint8Array, w: number, h: number, vertical: boolean, at: number, a: number, b: number, tol: number): number {
  const n = Math.max(2, Math.round(b - a)); let hit = 0;
  for (let k = 0; k < n; k++) {
    const along = Math.round(a + (b - a) * k / (n - 1));
    for (let d = -tol; d <= tol; d++) {
      const x = vertical ? Math.round(at + d) : along; const y = vertical ? along : Math.round(at + d);
      if (x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1) { hit++; break; }
    }
  }
  return hit / n;
}

/** Share of the header boxes with print in them, under the lattice: none of it there when the page is upside down or a line off. */
function printed (m: Maps, xs: number[], ys: number[]): number {
  let boxes = 0;
  for (let c = 0; c + 1 < xs.length; c++) {
    const w = xs[c + 1] - xs[c]; const h = ys[1] - ys[0]; let dark = 0; let all = 0;
    for (let x = Math.ceil(xs[c] + 0.2 * w); x < Math.min(m.w, xs[c] + 0.8 * w); x++) {
      for (let y = Math.ceil(ys[0] + 0.15 * h); y < Math.min(m.h, ys[0] + 0.85 * h); y++) { all++; dark += m.thick[y * m.w + x]; }
    }
    if (dark > 0.03 * all && dark < 0.5 * all) boxes++;
  }
  return boxes / (xs.length - 1);
}

/**
 * How well the print lies under the lattice: the share of its segments drawn, the header's print; `frame`, of the four outer lines
 * the worst one, is for logs: it tells how exact one line is, not whether the lattice is the picture's.
 */
export function latticeSupport (payload: ReprocessedPayload, page: Raster): { share: number; frame: number; header: number } {
  const { image } = shrink(page, 1700);
  const m = mapsOf(image); const { w, h } = m;
  const xs = payload.lattice.xs.map((x) => x * w); const ys = payload.lattice.ys.map((y) => y * h);
  const step = templateById(payload.template).weekEvery;
  let hit = 0; let n = 0;
  const shareOf = (found: boolean[], weight: number): number => {
    const k = found.filter(Boolean).length;
    hit += k * weight; n += found.length * weight;
    return found.length === 0 ? 0 : k / found.length;
  };
  const columns = xs.map((x) => shareOf(ys.slice(1).map((y, r) => drawn(m.v, w, h, true, x, ys[r], y, 2) > 0.45), 1));
  const rows = ys.map((y) => {
    const spans: boolean[] = [];
    for (let c = 0; c + step < xs.length; c += step) spans.push(drawn(m.hz, w, h, false, y, xs[c], xs[c + step], 3) > 0.45);
    return shareOf(spans, 3);
  });
  return { share: n === 0 ? 0 : hit / n, frame: Math.min(columns[0], columns[columns.length - 1], rows[0], rows[rows.length - 1]), header: printed(m, xs, ys) };
}

/**
 * Whether the picture was drawn on this lattice: the payload, the size, the file, then the print under the lattice. `file.sha256`:
 * of the bytes received; a mismatch when it, or the payload's, is missing or another: the print alone would let a resized picture of
 * another chart pass, or one upside down. It cannot tell a grid placed a column or a week off: the picture was drawn from that very grid. For that a server
 * compares its own search of the original with `payload.original` (`meshDistance`).
 */
export function checkLattice (payload: ReprocessedPayload, page: Raster, file: { sha256: string }): 'ok' | 'mismatch' | 'unsupported' {
  if (!validLattice(payload) || !sameSize(payload, page) || !sameFile(payload.picture.sha256, (file as typeof file | undefined)?.sha256)) return 'mismatch';
  const s = latticeSupport(payload, page);
  return s.share >= LIMITS.latticeShare[0] && s.header >= LIMITS.latticeHeader[0] ? 'ok' : 'unsupported';
}

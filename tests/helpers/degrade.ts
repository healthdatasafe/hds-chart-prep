/** Damage done to a picture at test time. */
import { nodesOf } from '../../src/geometry.ts';
import type { Grid } from '../../src/core/grid.ts';
import { pitchOf } from '../../src/geometry.ts';
import type { Pt, Raster } from '../../src/core/raster.ts';
import { blank, blur, crop } from '../../src/testing/transforms.ts';

export { blank, blur, crop };

/** The picture less its first or last `n` columns or last `n` rows (cut a quarter of a column into what stays). Upright grids only. */
export function cut (r: Raster, g: Grid, side: 'left' | 'right' | 'bottom', n: number): Raster {
  const m = nodesOf(g); const quarter = 0.25 * pitchOf(g).col;
  const xs = (c: number): number => m.reduce((a, row) => a + row[c][0], 0) / m.length;
  const ys = (l: number): number => m[l].reduce((a, p) => a + p[1], 0) / m[l].length;
  if (side === 'left') return crop(r, xs(n) - quarter, 0, r.width, r.height);
  if (side === 'right') return crop(r, 0, 0, xs(g.cols - n) + quarter, r.height);
  return crop(r, 0, 0, r.width, ys(m.length - 1 - 2 * n) + quarter);
}

/** Every channel but alpha multiplied. */
export function darken (r: Raster, f: number): Raster {
  return { ...r, data: r.data.map((v, i) => (r.channels === 4 && i % 4 === 3 ? v : v * f)) };
}

/** The homography taking `from[i]` to `to[i]`, four points each. */
function homography (from: Pt[], to: Pt[]): (p: Pt) => Pt {
  const A: number[][] = [];
  from.forEach(([x, y], i) => {
    const [u, v] = to[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  });
  for (let c = 0; c < 8; c++) {
    const p = A.slice(c).reduce((best, row, i) => (Math.abs(row[c]) > Math.abs(A[best][c]) ? c + i : best), c);
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k];
    }
  }
  const h = A.map((row, i) => row[8] / row[i]);
  return ([x, y]) => { const w = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]; };
}

/** Where `inPerspective` puts the image's corners (TL, TR, BR, BL), in the picture's pixels. */
function perspectiveCorners (w: number, h: number, far: number, side: 'right' | 'top'): Pt[] {
  const W = Math.round(w * 1.05); const H = Math.round(h * 1.1); const x0 = 0.03 * W; const y0 = 0.04 * H;
  if (side === 'top') { const inset = w * (1 - far) / 2; return [[x0 + inset, y0], [x0 + w - inset, y0], [x0 + w, y0 + 0.85 * h], [x0, y0 + 0.85 * h]]; }
  const top = h * (1 - far) / 2;
  return [[x0, y0], [x0 + 0.85 * w, y0 + top], [x0 + 0.85 * w, y0 + h - top], [x0, y0 + h]];
}

/** `inPerspective`'s map: the image's pixels to the picture's. */
export const perspectiveMap = (image: Raster, far: number, side: 'right' | 'top' = 'right'): ((p: Pt) => Pt) => homography([[0, 0], [image.width, 0], [image.width, image.height], [0, image.height]], perspectiveCorners(image.width, image.height, far, side));

/**
 * The picture seen in perspective, white around: its left side nearer the camera, its right side shrunk to `far` of its height; or
 * (`top`) its bottom side nearer, its top side shrunk to `far` of its width.
 */
export function inPerspective (image: Raster, far: number, side: 'right' | 'top' = 'right'): Raster {
  const { width: w, height: h, channels: ch } = image; const W = Math.round(w * 1.05); const H = Math.round(h * 1.1);
  const corners = perspectiveCorners(w, h, far, side);
  const back = homography(corners, [[0, 0], [w, 0], [w, h], [0, h]]);
  const data = new Uint8Array(W * H * 4).fill(255);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const [sx, sy] = back([x + 0.5, y + 0.5]); const x0 = Math.floor(sx - 0.5); const y0 = Math.floor(sy - 0.5);
      if (x0 < 0 || y0 < 0 || x0 + 1 >= w || y0 + 1 >= h) continue;
      const fx = sx - 0.5 - x0; const fy = sy - 0.5 - y0;
      for (let q = 0; q < 3; q++) {
        const at = (i: number, j: number): number => image.data[((y0 + j) * w + x0 + i) * ch + (ch === 1 ? 0 : q)];
        data[(y * W + x) * 4 + q] = (1 - fy) * ((1 - fx) * at(0, 0) + fx * at(1, 0)) + fy * ((1 - fx) * at(0, 1) + fx * at(1, 1)) + 0.5;
      }
    }
  }
  return { width: W, height: H, channels: 4, data };
}

/** The picture moved by whole pixels, white where nothing comes in. */
export function shift (r: Raster, dx: number, dy: number): Raster {
  const out = blank(r.width, r.height); const c = r.channels; const w = r.width;
  for (let y = Math.max(0, dy); y < Math.min(r.height, r.height + dy); y++) {
    const from = Math.max(0, -dx); const to = Math.min(w, w - dx);
    out.data.set(r.data.subarray(((y - dy) * w + from) * c, ((y - dy) * w + to) * c), (y * w + from + dx) * c);
  }
  return out;
}

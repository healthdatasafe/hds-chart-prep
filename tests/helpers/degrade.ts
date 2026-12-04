/** Damage done to a picture at test time. */
import { nodesOf } from '../../src/geometry.ts';
import type { Grid } from '../../src/core/grid.ts';
import { pitchOf } from '../../src/geometry.ts';
import type { Raster } from '../../src/core/raster.ts';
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

/** The picture moved by whole pixels, white where nothing comes in. */
export function shift (r: Raster, dx: number, dy: number): Raster {
  const out = blank(r.width, r.height); const c = r.channels; const w = r.width;
  for (let y = Math.max(0, dy); y < Math.min(r.height, r.height + dy); y++) {
    const from = Math.max(0, -dx); const to = Math.min(w, w - dx);
    out.data.set(r.data.subarray(((y - dy) * w + from) * c, ((y - dy) * w + to) * c), (y * w + from + dx) * c);
  }
  return out;
}

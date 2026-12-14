/**
 * The perspective of a ruled page: its near-vertical lines meet at one point and its near-horizontal lines at
 * another (a point at infinity when they are parallel). The line through both points is the page's horizon; sent back to infinity,
 * and the two directions to the picture's axes, the page is seen face on, its scale kept at the picture's centre. A guess for a search
 * to run on again, never a placement. No form in mind.
 */
import { applyH, invert3, mul, sample } from './raster.ts';
import type { Mat3, Raster } from './raster.ts';
import { transpose, verticalLines } from './ruling.ts';
import type { Maps, VLine } from './ruling.ts';

/** A family of lines is taken to meet at one point when this many of them do, at least. */
const PENCIL_MIN = 8;
/** A line of the family passes this far from the family's point at most, in pixels at the page's far edge (or 3 times the median). */
const PENCIL_OFF = 2;
/**
 * The largest over the smallest scale across the picture: below this no warp. A far side 0.85 of the near side measures about 1.22 on a
 * drawn chart, and the search places it as it is; 0.8 measures 1.32. The synthetic phone pictures measure 1.12 to 1.13: a refusal of
 * theirs is for another reason (a 1000 px copy), and stays one.
 */
export const SLANT_MIN = 1.2;
/** Above this the horizon is too near the picture for a warp. */
export const SLANT_MAX = 3;
/** The two directions are this far from one another at least (the sine of their angle). */
const CROSS_MIN = 0.5;
/** Long side of the warped picture at most: the search's own work size. */
const WARP_SIDE = 1700;

type V3 = [number, number, number];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * The point the lines x = a + (b - a) y / h meet at, homogeneous (third 0: parallel lines): b = α a + β fitted, weighted by each
 * line's strength, lines far off it left out. Null when fewer than `PENCIL_MIN` lines agree.
 */
export function pencil (lines: VLine[], h: number): V3 | null {
  let keep = lines;
  for (let round = 0; round < 5; round++) {
    if (keep.length < PENCIL_MIN) return null;
    let sw = 0; let sa = 0; let sb = 0; let saa = 0; let sab = 0;
    for (const l of keep) { sw += l.s; sa += l.s * l.a; sb += l.s * l.b; saa += l.s * l.a * l.a; sab += l.s * l.a * l.b; }
    const ma = sa / sw; const mb = sb / sw; const vaa = saa / sw - ma * ma;
    if (!(vaa > 1)) return null;
    const alpha = (sab / sw - ma * mb) / vaa; const beta = mb - alpha * ma;
    const off = keep.map((l) => Math.abs(l.b - alpha * l.a - beta));
    const med = [...off].sort((x, y) => x - y)[keep.length >> 1];
    const next = keep.filter((_, k) => off[k] <= Math.max(PENCIL_OFF, 3 * med));
    if (next.length === keep.length || round === 4) return next.length < PENCIL_MIN ? null : [beta, h, 1 - alpha];
    keep = next;
  }
  return null;
}

/**
 * `H`: the work picture's pixels to the warped picture's, `width` × `height` (long side `WARP_SIDE` at most); `slant`: the largest
 * over the smallest scale across the picture. Null without two families of lines, or with a slant below `SLANT_MIN` or above
 * `SLANT_MAX`.
 */
export interface Rectifier { H: Mat3; width: number; height: number; slant: number }

export function rectifier (m: Maps): Rectifier | null {
  const { w, h } = m;
  const down = pencil(verticalLines(m, Math.round(h * 0.15), Math.round(h * 0.85)), h);
  if (down === null) return null;
  const across = pencil(verticalLines({ w: h, h: w, v: transpose(m.hz, w, h), hz: m.v, thick: m.thick }, Math.round(w * 0.15), Math.round(w * 0.85)), w);
  if (across === null) return null;
  // both points about the picture's centre
  const cx = w / 2; const cy = h / 2;
  const a: V3 = [down[0] - cx * down[2], down[1] - cy * down[2], down[2]];
  const b: V3 = [across[1] - cx * across[2], across[0] - cy * across[2], across[2]];
  const l = cross(a, b);
  if (l[2] === 0) return null;
  const l0 = l[0] / l[2]; const l1 = l[1] / l[2];
  const depth = [[-cx, -cy], [cx, -cy], [cx, cy], [-cx, cy]].map(([x, y]) => l0 * x + l1 * y + 1);
  if (Math.min(...depth) <= 0) return null;
  const slant = Math.max(...depth) / Math.min(...depth);
  if (slant < SLANT_MIN || slant > SLANT_MAX) return null;
  // the horizon to infinity: the points become the two directions, each sent to its axis at unit length
  let dv = [a[0], a[1]]; let dh = [b[0], b[1]];
  if (dv[1] < 0) dv = [-dv[0], -dv[1]];
  if (dh[0] < 0) dh = [-dh[0], -dh[1]];
  const nv = Math.hypot(dv[0], dv[1]); const nh = Math.hypot(dh[0], dh[1]);
  dv = [dv[0] / nv, dv[1] / nv]; dh = [dh[0] / nh, dh[1] / nh];
  const det = dh[0] * dv[1] - dv[0] * dh[1];
  if (!(Math.abs(det) >= CROSS_MIN)) return null;
  const centre: Mat3 = [1, 0, -cx, 0, 1, -cy, 0, 0, 1];
  const horizon: Mat3 = [1, 0, 0, 0, 1, 0, l0, l1, 1];
  const axes: Mat3 = [dv[1] / det, -dv[0] / det, 0, -dh[1] / det, dh[0] / det, 0, 0, 0, 1];
  const G = mul(axes, mul(horizon, centre));
  const corners = [[0, 0], [w, 0], [w, h], [0, h]].map(([x, y]) => applyH(G, x, y));
  const x0 = Math.min(...corners.map((p) => p[0])); const x1 = Math.max(...corners.map((p) => p[0]));
  const y0 = Math.min(...corners.map((p) => p[1])); const y1 = Math.max(...corners.map((p) => p[1]));
  const s = Math.min(1, WARP_SIDE / Math.max(x1 - x0, y1 - y0));
  return { H: mul([s, 0, -s * x0, 0, s, -s * y0, 0, 0, 1], G), width: Math.ceil((x1 - x0) * s), height: Math.ceil((y1 - y0) * s), slant };
}

/** `r` seen through `H` (its pixels to the result's) as a `width` × `height` RGB picture, white where it does not reach (`sample`). */
export function warp (r: Raster, H: Mat3, width: number, height: number): Raster {
  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = invert3(H);
  const out = new Uint8Array(width * height * 3);
  for (let y = 0, o = 0; y < height; y++) {
    const Y = y + 0.5;
    for (let x = 0; x < width; x++, o += 3) {
      const X = x + 0.5; const z = h6 * X + h7 * Y + h8;
      if (z <= 0) { out[o] = 255; out[o + 1] = 255; out[o + 2] = 255; continue; }
      sample(r, (h0 * X + h1 * Y + h2) / z, (h3 * X + h4 * Y + h5) / z, out, o);
    }
  }
  return { width, height, channels: 3, data: out };
}

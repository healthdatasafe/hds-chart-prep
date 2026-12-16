/** Finds the printed lattice of a page: a header line of boxes, then rows of two boxes, whichever way the page is turned by 90 degrees. */
import { chain, mapsOf, peaks, rowProfile, support, verticalLines, xAt } from './ruling.ts';
import type { Maps, VLine } from './ruling.ts';
import { rectifier, warp } from './perspective.ts';
import { latticeOf } from './span.ts';
import { applyH, invert3, mul, rotate, shrink } from './raster.ts';
import type { Mat3, Pt, Raster } from './raster.ts';

/** Id of the only layout this finder knows. */
export const TEMPLATE = 'fc-35x6';
export const COLS = 35;
export const ROWS = 6;
/** How many horizontal lines the layout prints. */
const HLINES = 2 + ROWS * 2;

/** A located lattice. `mesh` is in pixels of `page`, which is the input after `turns` quarter turns clockwise; its first index is the line, top to bottom, its second the column line. `quality` and `lineSupport` are shares, 0 to 1. */
export interface Grid {
  template: typeof TEMPLATE;
  turns: 0 | 1 | 2 | 3;
  page: Raster;
  mesh: Pt[][];
  cols: number;
  rows: number;
  /** Of the rows not located, the last ones hidden inside the picture (a sheet over them); absent when none. */
  covered?: number;
  quality: number;
  lineSupport: number[];
  /** The picture taken, when the raster searched was made from it by a transform (`FindGridOptions.picture`). */
  picture?: Footprint;
}
/** Why a page has no located lattice. `detail` is for logs. */
export interface GridRefusal { refused: 'no-grid' | 'partial-grid'; detail: string; quality?: number; seen?: number; side?: 'left' | 'bottom' | 'right' | 'top' }

/** Positions of the horizontal lines as a small parametric model. */
interface RowModel { y0: number; P: number; q: number; f: number; hd: number; score: number; rows: number }

/** Where the model puts a line. */
function rowY (md: RowModel, r: number): number {
  const t = r === 0 ? -md.hd : Math.floor((r - 1) / 2) + ((r - 1) % 2 === 0 ? 0 : md.f);
  return md.y0 + md.P * t + md.q * t * t;
}

/** Searches the parameters that explain the peaks. */
function fitRows (pk: Array<{ y: number; s: number }>, h: number, colW: number): RowModel | null {
  let best: RowModel | null = null;
  const near = (y: number, tol: number): number => { let b = 0; for (const p of pk) { const e = Math.abs(p.y - y); if (e < tol) b = Math.max(b, p.s * (1 - 0.5 * e / tol)); } return b; };
  for (let i = 0; i < pk.length; i++) {
    for (let j = i + 1; j < pk.length; j++) {
      for (let k = 1; k <= ROWS; k++) {
        const P = (pk[j].y - pk[i].y) / k;
        if (P < colW * 2 || P > colW * 6.5) continue;
        for (let start = 0; start + k <= ROWS; start++) {
          const y0 = pk[i].y - start * P;
          if (y0 < 0) continue;
          for (const hd of [0.2, 0.24, 0.28, 0.32]) {
            for (const f of [0.42, 0.46, 0.5, 0.54, 0.58]) {
              for (const q of [0, -0.01 * P, 0.01 * P]) {
                const md: RowModel = { y0: y0 + q * 0, P, q, f, hd, score: 0, rows: ROWS };
                let sc = 0; let visible = 0;
                for (let r = 0; r < HLINES; r++) { const y = rowY(md, r); if (y < 0 || y >= h) { sc -= 0.25; continue; } visible++; sc += near(y, P * 0.045) - 0.25; }
                if (visible >= 5 && (best === null || sc > best.score)) { md.score = sc; best = md; }
              }
            }
          }
        }
      }
    }
  }
  return best;
}

/** How much more colourful the upper boxes are than the lower ones. */
function stampContrast (im: Raster, mesh: Pt[][], rows: number, cols: number): number {
  const sat = (r: number, c: number): number => {
    let s = 0; let n = 0;
    for (let a = 0.25; a < 0.8; a += 0.25) {
      for (let b = 0.2; b < 0.75; b += 0.25) {
        const x = mesh[r][c][0] + (mesh[r][c + 1][0] - mesh[r][c][0]) * a + (mesh[r + 1][c][0] - mesh[r][c][0]) * b;
        const y = mesh[r][c][1] + (mesh[r + 1][c][1] - mesh[r][c][1]) * b + (mesh[r][c + 1][1] - mesh[r][c][1]) * a;
        const xx = Math.round(x); const yy = Math.round(y);
        if (xx < 0 || yy < 0 || xx >= im.width || yy >= im.height) continue;
        const o = (yy * im.width + xx) * im.channels; const R = im.data[o]; const G = im.data[o + 1]; const B = im.data[o + 2];
        const mx = Math.max(R, G, B); s += mx === 0 ? 0 : (mx - Math.min(R, G, B)) / mx; n++;
      }
    }
    return n === 0 ? 0 : s / n;
  };
  let d = 0; let n = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { d += sat(1 + r * 2, c) - sat(2 + r * 2, c); n++; }
  return n === 0 ? 0 : d / n;
}

/** A mesh's `quality` and `lineSupport` on the line masks of its work raster. */
function meshQuality (m: Maps, mesh: Pt[][], cols: number, rows: number): { quality: number; lineSupport: number[] } {
  const { w, h } = m;
  const lineSupport: number[] = [];
  let hit = 0; let n = 0;
  for (let c = 0; c <= cols; c++) {
    let s = 0; let k = 0;
    for (let r = 0; r < 1 + rows * 2; r++) { const v = support(m.v, w, h, mesh[r][c], mesh[r + 1][c], true, 2); s += v > 0.45 ? 1 : 0; k++; hit += v > 0.45 ? 1 : 0; n++; }
    lineSupport.push(k === 0 ? 0 : s / k);
  }
  for (let r = 0; r < 2 + rows * 2; r++) for (let c = 0; c + 7 <= cols; c += 7) { const v = support(m.hz, w, h, mesh[r][c], mesh[r][c + 7], false, 3); hit += (v > 0.45 ? 1 : 0) * 3; n += 3; }
  return { quality: hit / n, lineSupport };
}

/** The least share of one horizontal line of a mesh on the horizontal mask, over its segments inside the picture (lines half out skipped). */
function rowLines (m: Maps, mesh: Pt[][], cols: number, rows: number): number {
  const { w, h } = m;
  const inside = ([x, y]: Pt): boolean => x >= 0 && y >= 0 && x < w && y < h;
  let least = 1;
  for (let r = 0; r < 2 + rows * 2; r++) {
    let s = 0; let k = 0;
    for (let c = 0; c < cols; c++) if (inside(mesh[r][c]) && inside(mesh[r][c + 1])) { s += support(m.hz, w, h, mesh[r][c], mesh[r][c + 1], false, 3); k++; }
    if (k * 2 >= cols) least = Math.min(least, s / k);
  }
  return least;
}

/** The picture taken that an image was made from by a turn or a warp: `H` maps the image's pixels to its pixels. Outside it: white fill. */
export interface Footprint { H: Mat3; width: number; height: number }

/** A point of an image in the picture taken, or null when it is not in front of it. */
function onPicture (f: Footprint, [x, y]: Pt): Pt | null {
  const z = f.H[6] * x + f.H[7] * y + f.H[8];
  return z <= 0 ? null : [(f.H[0] * x + f.H[1] * y + f.H[2]) / z, (f.H[3] * x + f.H[4] * y + f.H[5]) / z];
}

/** How far a point lies past the edge of the picture taken that the chart's bottom faces, in work pixels (negative inside). */
function pastBottom (f: Footprint, toPicture: (p: Pt) => Pt | null, p: Pt): number {
  const q = toPicture(p); const r = toPicture([p[0], p[1] + 1]);
  if (q === null || r === null) return Infinity;
  const dx = r[0] - q[0]; const dy = r[1] - q[1];
  if (Math.abs(dx) > Math.abs(dy)) return (dx > 0 ? q[0] - f.width : -q[0]) / Math.abs(dx);
  return (dy > 0 ? q[1] - f.height : -q[1]) / Math.abs(dy);
}

/**
 * Per row of a mesh, how many of its box halves show no line on any side and no ink inside: hidden under something laid on the page.
 * Halves not wholly in the picture taken (`within`) are not counted: a transform's white fill is no sheet.
 */
function coveredParts (m: Maps, mesh: Pt[][], cols: number, rows: number, within: (p: Pt) => boolean): number[] {
  const { w, h } = m;
  const inside = (p: Pt): boolean => p[0] >= 0 && p[1] >= 0 && p[0] < w && p[1] < h && within(p);
  return Array.from({ length: rows }, (_, r) => {
    let n = 0;
    for (let c = 0; c < cols; c++) {
      for (const top of [1 + r * 2, 2 + r * 2]) {
        const A = mesh[top][c]; const B = mesh[top][c + 1]; const D = mesh[top + 1][c + 1]; const E = mesh[top + 1][c];
        if (![A, B, D, E].every(inside)) continue;
        if (support(m.hz, w, h, A, B, false, 2) >= COVER_LINE || support(m.hz, w, h, E, D, false, 2) >= COVER_LINE ||
          support(m.v, w, h, A, E, true, 2) >= COVER_LINE || support(m.v, w, h, B, D, true, 2) >= COVER_LINE) continue;
        let dark = 0; let all = 0;
        for (let a = 0.15; a < 0.86; a += 0.05) {
          for (let b = 0.15; b < 0.86; b += 0.05) {
            const x = Math.round((A[0] * (1 - a) + B[0] * a) * (1 - b) + (E[0] * (1 - a) + D[0] * a) * b);
            const y = Math.round((A[1] * (1 - a) + B[1] * a) * (1 - b) + (E[1] * (1 - a) + D[1] * a) * b);
            if (x >= 0 && y >= 0 && x < w && y < h) { all++; dark += m.thick[y * w + x]; }
          }
        }
        if (all > 0 && dark / all < COVER_INK) n++;
      }
    }
    return n;
  });
}

/** One quarter turn with a lattice, and the cues used to judge it. */
interface Candidate { grid: Grid; value: number; numbered: number; contrast: number; overTop: number; rowLines: number; leftCut: string | null; label?: true; rightCut?: number; seen: number; covered: number[] }

/** Builds the lattice of the input turned by `turns`, or says why it cannot. */
function tryOrientation (full: Raster, turns: 0 | 1 | 2 | 3, moves35 = false, picture?: Footprint): Candidate | GridRefusal {
  const page = rotate(full, turns);
  const { image: im, scale } = shrink(page, 1700);
  const m = mapsOf(im);
  const { w, h } = m;
  const toPicture = picture === undefined ? null : (p: Pt): Pt | null => onPicture(picture, turnPt([p[0] / scale, p[1] / scale], (4 - turns) % 4, page.width, page.height));
  const within = (p: Pt): boolean => { if (toPicture === null || picture === undefined) return true; const q = toPicture(p); return q !== null && q[0] >= 0 && q[1] >= 0 && q[0] <= picture.width && q[1] <= picture.height; };
  const lines = verticalLines(m, Math.round(h * 0.15), Math.round(h * 0.85));
  const ch = chain(lines, h / 2, h, w);
  // a refusal for want of the lattice or the row pattern, in a quarter turn with no ruled line: texture's
  const rowless = (detail: string): GridRefusal => { const r: GridRefusal = { refused: 'no-grid', detail }; if (!ruled(m, lines)) UNRULED.add(r); return r; };
  if (ch.length < 12) return rowless(`${ch.length} evenly spaced lines`);
  const { lat, maxI, colW, widths, medSpan, lo, hi: ruledHi } = latticeOf(m, ch);
  let hi = ruledHi;
  const lineYs = (i: number): number[] => {
    const l = lat(i); const r = lat(i + 1); const out: number[] = []; let from = -1;
    for (let y = 0; y <= h; y++) {
      const x = Math.round((xAt(l, y, h) + xAt(r, y, h)) / 2); const on = y < h && x >= 0 && x < w && m.hz[y * w + x] === 1;
      if (on && from < 0) from = y;
      if (!on && from >= 0) { out.push((from + y - 1) / 2); from = -1; }
    }
    return out;
  };
  if (hi < maxI && hi - lo < COLS && hi - lo >= 14) {
    const need = Math.min(HLINES, ...Array.from({ length: hi - lo }, (_, k) => lineYs(lo + k).length));
    if (need >= 8) {
      for (let prev = lineYs(hi - 1); hi < maxI && hi - lo < COLS; hi++) {
        const own = lineYs(hi);
        if (own.filter((y) => prev.some((z) => Math.abs(y - z) <= Math.max(3, colW * 0.14))).length < need) break;
        prev = own;
      }
    }
  }
  let bestOff = -1; let bestScore = -Infinity;
  const found = hi - lo;
  const ownLine = (i: number): boolean => ch.some((c) => c.i === i);
  const thin = [...widths].filter((x) => x > 0).sort((a, b) => a - b)[Math.floor(widths.filter((x) => x > 0).length / 2)] ?? 0;
  let label: number | undefined;
  for (let k = lo; k <= lo + 2 && k + 4 <= hi && label === undefined; k++) {
    if (ownLine(k) && widths[k] >= LABEL_FRAME * thin && !ownLine(k + 1) && widths[k + 1] === 0 && ownLine(k + 2) && ownLine(k + 3) && ownLine(k + 4)) label = k + 2;
  }
  if (found === COLS) bestOff = lo;
  else {
    for (let off = hi - COLS; off <= lo + 6; off++) {
      let s = 0; let n = 0; let o = 0; let k = 0;
      for (let i = Math.max(lo, off); i <= Math.min(hi, off + COLS); i++) { const d = i - off; if (d % 7 === 0) { s += widths[i]; n++; } else { o += widths[i]; k++; } }
      const contrast = n === 0 || k === 0 ? -1 : s / n - o / k;
      const overhang = Math.abs(Math.min(0, lo - off)) + Math.max(0, hi - (off + COLS)) + (off < lo ? (lo - off) * 0.4 : 0);
      const v = contrast - overhang * 0.25;
      if (v > bestScore) { bestScore = v; bestOff = off; }
    }
  }
  const labelMoved = label !== undefined && label !== bestOff;
  if (label !== undefined && (moves35 || !(labelMoved && Math.min(hi, label + COLS) - label >= COLS))) bestOff = label;
  const first = bestOff; const last = Math.min(hi, bestOff + COLS);
  // a cut is said of ruling only: lattice steps whose blocks hold, most of them, more horizontal lines than a printed block, or that
  // hold a printed block's row pattern in fewer than two blocks, are texture
  const texture = (): GridRefusal | null => {
    const ps: Array<Array<{ y: number; s: number }>> = [];
    for (let a = lo; a + 3 <= hi; a += 7) ps.push(peaks(rowProfile(m, lat(a), lat(Math.min(hi, a + 7)), 0), 0.45, Math.max(3, Math.round(colW * 0.18))));
    if (ps.filter((p) => p.length > ROW_PEAKS_MAX).length * 2 > ps.length) return rowless(TEXTURE);
    let fit = 0;
    for (const p of ps.filter((q) => q.length <= ROW_PEAKS_MAX).sort((a, b) => b.length - a.length)) {
      const md = fitRows(p, h, colW);
      if (md !== null && md.score >= 3 && ++fit >= Math.min(ROW_BLOCKS_MIN, ps.length)) return null;
    }
    return rowless(NO_ROWS);
  };
  // no first column found: no offset tried (more lines than the layout's columns and a week to spare), or none scored
  if (found !== COLS && bestScore === -Infinity && bestOff < lo) return texture() ?? { refused: 'no-grid', detail: `no first column found (${found} evenly spaced lines)` };
  if (first < lo) {
    const xl = xAt(lat(lo), h / 2, h);
    let on = 0;
    for (let y = 0; y < h; y++) { const x = Math.round(xAt(lat(lo), y, h) - colW * 0.5); if (x >= 0 && x < w && m.hz[y * w + x] === 1) on++; }
    if (xl >= colW * 0.6 && on < medSpan * 0.5) return texture() ?? { refused: 'partial-grid', detail: 'first column line not found' };
    const n = lo - first; const unseen = COLS - found;
    const count = (unseen - n) % 7 === 0 ? String(unseen) : n + 7 > unseen ? String(n) : `${n} or 7 more; ${unseen} columns not seen`;
    return texture() ?? { refused: 'partial-grid', detail: `left columns missing (${count})`, seen: found };
  }
  const leftMargin = xAt(lat(first), h / 2, h);
  const cols = last - first;
  if (cols < COLS && leftMargin < colW * 0.6) return texture() ?? { refused: 'partial-grid', detail: `${cols} columns, left edge not visible`, seen: found };
  let leftCut: string | null = cols < COLS && first > lo && label === undefined ? 'left columns missing (ruled columns left of the first column)' : null;
  if (cols < 14) return texture() ?? { refused: 'partial-grid', detail: `${cols} columns` };
  const V = Array.from({ length: cols + 1 }, (_, c) => lat(first + c));

  const blocks: Array<[number, number]> = [];
  for (let c = 0; c < cols; c += 7) if (Math.min(cols, c + 7) - c >= 3) blocks.push([c, Math.min(cols, c + 7)]);
  const profs = blocks.map(([a, b]) => rowProfile(m, V[a], V[b], 0));
  const pks = profs.map((p) => peaks(p, 0.45, Math.max(3, Math.round(colW * 0.18))));
  const mid = pks.map((p, i) => ({ i, n: p.length + p.reduce((a, q) => a + q.s, 0) })).filter(({ i }) => pks[i].length <= ROW_PEAKS_MAX).sort((a, b) => b.n - a.n);
  if (mid.length === 0) return rowless(TEXTURE);
  let model: RowModel | null = null; let ref = -1;
  for (const { i } of mid) { const md = fitRows(pks[i], h, colW); if (md !== null && (model === null || md.score > model.score)) { model = md; ref = i; } }
  if (model === null || model.score < 3) return rowless(`row pattern not found (${model?.score.toFixed(1) ?? 'none'})`);
  const ys: number[][] = blocks.map(() => new Array<number>(HLINES).fill(NaN));
  const slopes: number[][] = blocks.map(() => new Array<number>(HLINES).fill(0));
  const snap = (b: number, r: number, y: number, tol: number): void => {
    let e = tol; let pick: { y: number; s: number; m: number } | undefined;
    for (const p of pks[b]) { const d = Math.abs(p.y - y) - p.s * tol * 0.2; if (Math.abs(p.y - y) < tol && d < e) { e = d; pick = p; } }
    ys[b][r] = pick?.y ?? NaN; if (pick !== undefined) slopes[b][r] = pick.m;
  };
  const fill = (b: number, guess: number[]): void => {
    const pts = ys[b].map((y, r) => [guess[r], y - guess[r]] as [number, number]).filter(([, d]) => !Number.isNaN(d));
    if (pts.length < 3) { for (let r = 0; r < HLINES; r++) if (Number.isNaN(ys[b][r])) ys[b][r] = guess[r]; return; }
    const n = pts.length; const mx = pts.reduce((a, p) => a + p[0], 0) / n; const my = pts.reduce((a, p) => a + p[1], 0) / n;
    const sxx = pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0); const sxy = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0);
    const k = sxx === 0 ? 0 : sxy / sxx;
    const lin = (g: number): number => g + my + k * (g - mx);
    for (let r = 0; r < HLINES; r++) if (Number.isNaN(ys[b][r]) || Math.abs(ys[b][r] - lin(guess[r])) > (model as RowModel).P * 0.12) ys[b][r] = lin(guess[r]);
  };
  const guess0 = Array.from({ length: HLINES }, (_, r) => rowY(model as RowModel, r));
  for (let r = 0; r < HLINES; r++) snap(ref, r, guess0[r], model.P * 0.07);
  fill(ref, guess0);
  const slopeOf = (b: number): number => { const s = slopes[b].filter((x) => x !== 0).sort((x, y) => x - y); return s.length === 0 ? 0 : s[Math.floor(s.length / 2)]; };
  for (const dir of [-1, 1]) {
    for (let b = ref + dir; b >= 0 && b < blocks.length; b += dir) {
      const from = b - dir; const y = h / 2;
      const dx = (xAt(V[blocks[b][0]], y, h) + xAt(V[blocks[b][1]], y, h)) / 2 - (xAt(V[blocks[from][0]], y, h) + xAt(V[blocks[from][1]], y, h)) / 2;
      let bestShift = 0; let bv = -1;
      for (let sh = -model.P * 0.22; sh <= model.P * 0.22; sh += 1) {
        let v = 0;
        for (let r = 0; r < HLINES; r++) { const g = ys[from][r] + slopeOf(from) * dx + sh; const s = profs[b].s[Math.round(g)] ?? 0; v += s * s; }
        v -= Math.abs(sh) / model.P * 0.6;
        if (v > bv) { bv = v; bestShift = sh; }
      }
      const g = ys[from].map((yy) => yy + slopeOf(from) * dx + bestShift);
      for (let r = 0; r < HLINES; r++) snap(b, r, g[r], model.P * 0.075);
      fill(b, g);
    }
  }
  const centre = (b: number, y: number): number => (xAt(V[blocks[b][0]], y, h) + xAt(V[blocks[b][1]], y, h)) / 2;
  const yAt = (r: number, x: number): number => {
    const cs = blocks.map((_, b) => [centre(b, ys[b][r]), ys[b][r]] as [number, number]);
    if (cs.length === 1) return cs[0][1] + slopeOf(0) * (x - cs[0][0]);
    if (x <= cs[0][0]) return cs[0][1] + (slopes[0][r] !== 0 ? slopes[0][r] : (cs[1][1] - cs[0][1]) / (cs[1][0] - cs[0][0])) * (x - cs[0][0]);
    for (let k = 1; k < cs.length; k++) if (x <= cs[k][0]) return cs[k - 1][1] + (cs[k][1] - cs[k - 1][1]) * (x - cs[k - 1][0]) / (cs[k][0] - cs[k - 1][0]);
    const n = cs.length - 1;
    return cs[n][1] + (slopes[n][r] !== 0 ? slopes[n][r] : (cs[n][1] - cs[n - 1][1]) / (cs[n][0] - cs[n - 1][0])) * (x - cs[n][0]);
  };
  const mesh: Pt[][] = Array.from({ length: HLINES }, (_, r) => V.map((l) => { let y = ys[Math.min(blocks.length - 1, Math.floor(V.indexOf(l) / 7))][r]; let x = xAt(l, y, h); for (let k = 0; k < 3; k++) { y = yAt(r, x); x = xAt(l, y, h); } return [x, y] as Pt; }));
  for (let c = 0; c <= cols; c++) {
    const off: number[] = [];
    for (let r = 0; r + 1 < HLINES; r++) {
      const p = mesh[r][c]; const q = mesh[r + 1][c]; let bo = 0; let bv = 0.35;
      for (let d = -Math.round(colW * 0.22); d <= Math.round(colW * 0.22); d++) {
        const v = support(m.v, w, h, [p[0] + d, p[1] + 3], [q[0] + d, q[1] - 3], true, 1) - Math.abs(d) / colW * 0.5;
        if (v > bv) { bv = v; bo = d; }
      }
      off.push(bo);
    }
    for (let r = 0; r < HLINES; r++) { const win = off.slice(Math.max(0, r - 2), Math.min(off.length, r + 2)).sort((a, b) => a - b); mesh[r][c] = [mesh[r][c][0] + win[Math.floor(win.length / 2)], mesh[r][c][1]]; }
  }
  let rows = 0;
  for (let r = 0; r < ROWS; r++) {
    if (mesh[2 + r * 2 + 1].every((p) => p[1] < h + colW * 0.3 && (toPicture === null || picture === undefined || pastBottom(picture, toPicture, p) < colW * 0.3))) rows = r + 1; else break;
  }
  if (cols < COLS && leftCut === null && label === undefined) {
    let n2 = 0; let s2 = 0;
    for (let r = 0; r < 2 + rows * 2; r++) {
      const p = mesh[r][0]; const q = mesh[r][1]; const len = Math.hypot(p[0] - q[0], p[1] - q[1]); if (len < 2) continue;
      const ux = (p[0] - q[0]) / len; const uy = (p[1] - q[1]) / len;
      const toEdge = ux < -1e-6 ? (p[0] - 2) / -ux : Infinity;
      const d1 = Math.min(colW * 0.5, toEdge);
      if (d1 < colW * 0.27) continue;
      const a: Pt = [p[0] + ux * colW * 0.15, p[1] + uy * colW * 0.15]; const b: Pt = [p[0] + ux * d1, p[1] + uy * d1];
      n2++; if (support(m.hz, w, h, a, b, false, 2) > 0.5) s2++;
    }
    if (n2 >= 4 && s2 / n2 >= 0.5) leftCut = 'left columns missing (the horizontal lines run on left of the first column)';
  }
  const rightCut = label !== undefined && cols < COLS;
  const { quality, lineSupport } = meshQuality(m, mesh, cols, rows);
  const contrast = stampContrast(im, mesh, rows, cols);
  const beyond = (r: number, dir: -1 | 1): number => {
    let n2 = 0; let s2 = 0;
    for (let c = 0; c <= cols; c++) {
      const p = mesh[r][c]; const q = mesh[r - dir][c]; const len = Math.hypot(p[0] - q[0], p[1] - q[1]); if (len < 2) continue;
      const ux = (p[0] - q[0]) / len; const uy = (p[1] - q[1]) / len; const L = (model as RowModel).P * 0.22;
      const a: Pt = [p[0] + ux * 6, p[1] + uy * 6]; const b: Pt = [p[0] + ux * L, p[1] + uy * L];
      if (b[1] < 0 || b[1] >= h) continue;
      n2++; if (support(m.v, w, h, a, b, true, 2) > 0.6) s2++;
    }
    return n2 < cols / 3 ? 0 : s2 / n2;
  };
  let numbered = 0;
  for (let c = 0; c < cols; c++) {
    let dark = 0; let all = 0;
    for (let a = 0.2; a <= 0.8; a += 0.04) {
      for (let b = 0.15; b <= 0.85; b += 0.05) {
        const top: Pt = [mesh[0][c][0] + (mesh[0][c + 1][0] - mesh[0][c][0]) * a, mesh[0][c][1] + (mesh[0][c + 1][1] - mesh[0][c][1]) * a];
        const bot: Pt = [mesh[1][c][0] + (mesh[1][c + 1][0] - mesh[1][c][0]) * a, mesh[1][c][1] + (mesh[1][c + 1][1] - mesh[1][c][1]) * a];
        const x = Math.round(top[0] + (bot[0] - top[0]) * b); const y = Math.round(top[1] + (bot[1] - top[1]) * b);
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        all++; dark += m.thick[y * w + x];
      }
    }
    const f = all === 0 ? 0 : dark / all;
    if (f > 0.03 && f < 0.5) numbered++;
  }
  const boxInk = (c: number): number => {
    let s2 = 0;
    for (let r = 0; r < rows; r++) {
      const p = mesh[2 + r * 2][c]; const q = mesh[3 + r * 2][c + 1]; let dark = 0; let all = 0;
      for (let x = Math.round(p[0] + colW * 0.2); x < q[0] - colW * 0.15; x++) for (let y = Math.round(p[1] + 5); y < q[1] - 8; y++) { if (x >= 0 && y >= 0 && x < w && y < h) { all++; dark += m.thick[y * w + x]; } }
      if (all > 0 && dark / all > 0.04) s2++;
    }
    return rows === 0 ? 0 : s2 / rows;
  };
  let leftRight = 0;
  for (let c = 0; c < 5; c++) leftRight += boxInk(c) - boxInk(cols - 1 - c);
  const overTop = beyond(0, -1); const over = overTop + beyond(1 + rows * 2, 1);
  const inPage = mesh.map((row) => row.map(([x, y]) => [x / scale, y / scale] as Pt));
  return { grid: { template: TEMPLATE, turns, page, mesh: inPage, cols, rows, quality, lineSupport }, value: quality + model.score / 30 + Math.max(-0.4, Math.min(0.4, contrast * 3)) + rows * 0.02 - over + 0.8 * numbered / cols + 0.12 * leftRight, numbered: numbered / cols, contrast, overTop, rowLines: rowLines(m, mesh, cols, rows), leftCut, ...(labelMoved && bestOff === label ? { label: true as const } : {}), ...(rightCut ? { rightCut: cols } : {}), seen: found, covered: coveredParts(m, mesh, cols, rows, within) };
}

/** Share, 0 to 1, of header boxes that must show print. */
export const HEADER_NUMBERS_MIN = 0.8;
/** Saturation difference, -1 to 1, below which a lattice is refused. */
export const STAMP_CONTRAST_MIN = -0.03;
/** Share, 0 to 1, of column lines continuing over the top from which a lattice is refused. */
export const OVER_TOP_MAX = 0.5;

/** Samples of a header box, across. */
const NUM_X = 48;
/** Samples of a header box, down. */
const NUM_Y = 32;
/** The most one column can cost, as a fraction of its width. */
const NUM_CAP = 0.15;
/** How many of the printed day numbers are narrow. */
const ONE_DIGIT = 9;
/** Cost difference, in column widths, that settles between two starts. */
const NUM_MARGIN = 0.45;
/** Share, 0 to 1, of the rows where the printed label must show. */
const LABEL_ROWS = 0.8;
/** Lead, 0 to 1, over every other column. */
const LABEL_OVER = 0.25;
/** Fewest rows that can settle it. */
const LABEL_ROWS_MIN = 3;
/** Least width, against a usual column line, of the thick rule before the printed labels. */
const LABEL_FRAME = 1.6;
/** Count of narrow numbers below which a whole width is not questioned. */
const NARROW_MIN = 2;
/** Width relative to the median that counts as narrow. */
const NARROW = 0.7;

/** A brightness lookup in a four-sided region, by fractions; -1 past the edge of the page. */
function quadGray (page: Raster, A: Pt, B: Pt, D: Pt, E: Pt): (a: number, b: number) => number {
  const { width: W, height: H, channels: k, data } = page;
  return (a, b) => {
    const x = Math.floor((A[0] * (1 - a) + B[0] * a) * (1 - b) + (E[0] * (1 - a) + D[0] * a) * b);
    const y = Math.floor((A[1] * (1 - a) + B[1] * a) * (1 - b) + (E[1] * (1 - a) + D[1] * a) * b);
    if (x < 0 || y < 0 || x >= W || y >= H) return -1;
    const o = (y * W + x) * k;
    return 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
  };
}

/** Extent of the print in each header box relative to the box, NaN for none. */
export function numberWidths (g: Pick<Grid, 'page' | 'mesh' | 'cols'>): number[] {
  return Array.from({ length: g.cols }, (_, c) => {
    const [A, B, D, E] = [g.mesh[0][c], g.mesh[0][c + 1], g.mesh[1][c + 1], g.mesh[1][c]];
    const at = quadGray(g.page, A, B, D, E);
    const ss = Math.max(1, Math.min(4, Math.round(Math.hypot(B[0] - A[0], B[1] - A[1]) * 1.6 / NUM_X)));
    const v = new Float32Array(NUM_X * NUM_Y).fill(-1);
    for (let j = 0; j < NUM_Y; j++) {
      for (let i = 0; i < NUM_X; i++) {
        let s = 0; let n = 0;
        for (let q = 0; q < ss; q++) {
          for (let r = 0; r < ss; r++) {
            const x = at(0.08 + 0.84 * (i + (q + 0.5) / ss) / NUM_X, 0.08 + 0.84 * (j + (r + 0.5) / ss) / NUM_Y);
            if (x >= 0) { s += x; n++; }
          }
        }
        if (n > 0) v[j * NUM_X + i] = s / n;
      }
    }
    const seen = [...v].filter((x) => x >= 0).sort((a, b) => a - b);
    if (seen.length < NUM_X * NUM_Y / 2) return NaN;
    const paper = seen[Math.floor(seen.length * 0.7)]; const dark = seen[Math.floor(seen.length * 0.02)];
    if (paper - dark < 14) return NaN;
    const t = dark + 0.6 * (paper - dark);
    const done = new Uint8Array(NUM_X * NUM_Y);
    let left = NUM_X; let right = -1;
    for (let k = 0; k < v.length; k++) {
      if (done[k] === 1 || v[k] < 0 || v[k] >= t) continue;
      let x0 = NUM_X; let x1 = -1; let y0 = NUM_Y; let y1 = -1; let n = 0;
      const todo = [k]; done[k] = 1;
      while (todo.length > 0) {
        const z = todo.pop() as number; const x = z % NUM_X; const y = (z - x) / NUM_X; n++;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        for (let yy = Math.max(0, y - 1); yy <= Math.min(NUM_Y - 1, y + 1); yy++) {
          for (let xx = Math.max(0, x - 1); xx <= Math.min(NUM_X - 1, x + 1); xx++) {
            const w = yy * NUM_X + xx;
            if (done[w] === 0 && v[w] >= 0 && v[w] < t) { done[w] = 1; todo.push(w); }
          }
        }
      }
      if (x0 > 0 && x1 < NUM_X - 1 && y1 - y0 + 1 >= NUM_Y * 0.25 && n >= 12) { left = Math.min(left, x0); right = Math.max(right, x1); }
    }
    return right < 0 ? NaN : (right - left + 1) / NUM_X;
  });
}

/** How badly the widths fit when the first `k` are the narrow ones. */
function startCost (widths: number[], k: number): number {
  const seen = (a: number[]): number[] => a.filter((x) => !Number.isNaN(x));
  const median = (a: number[]): number => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) / 2)];
  const one = seen(widths.slice(0, k)); const two = seen(widths.slice(k));
  if (one.length > 0 && two.length > 0 && median(one) > 0.8 * median(two)) return Infinity;
  return [one, two].reduce((s, g) => { const m = median(g); return g.reduce((a, x) => a + Math.min(NUM_CAP, Math.abs(x - m)), s); }, 0);
}

/** The starting number that the widths point to, if any. */
export function numbersStart (widths: number[]): { shown: boolean; start?: 8 | 15 } {
  const cost = Array.from({ length: widths.length + 1 }, (_, k) => startCost(widths, k));
  const best = Math.min(...cost); const first = cost[ONE_DIGIT] ?? Infinity;
  const weeks = ([[8, ONE_DIGIT - 7], [15, 0]] as const).map(([start, k]) => ({ start, cost: cost[k] })).sort((a, b) => a.cost - b.cost);
  if (weeks[0].cost + NUM_MARGIN <= first) return { shown: false, start: weeks[0].start };
  return { shown: first <= best + NUM_CAP && first + NUM_MARGIN <= weeks[0].cost };
}

/** Counts the small widths. */
function narrowNumbers (widths: number[]): number {
  const seen = widths.filter((x) => !Number.isNaN(x)).sort((a, b) => a - b);
  return seen.filter((x) => x <= NARROW * seen[Math.floor((seen.length - 1) / 2)]).length;
}

/** Whether the printed label shows where the layout has it, and nowhere else. */
export function column7Label (g: Pick<Grid, 'page' | 'mesh' | 'cols' | 'rows'>): boolean {
  const rowsOf: number[] = [];
  const share = Array.from({ length: g.cols }, (_, c) => {
    let rows = 0; let inked = 0;
    for (let r = 0; r < g.rows; r++) {
      const at = quadGray(g.page, g.mesh[2 + r * 2][c], g.mesh[2 + r * 2][c + 1], g.mesh[3 + r * 2][c + 1], g.mesh[3 + r * 2][c]);
      const all: number[] = [];
      for (let a = 0.1; a < 0.9; a += 0.03) for (let b = 0.1; b < 0.95; b += 0.03) { const x = at(a, b); if (x >= 0) all.push(x); }
      if (all.length < 100) continue;
      const paper = all.sort((x, y) => x - y)[Math.floor(all.length * 0.6)];
      let dark = 0; let n = 0;
      for (let a = 0.15; a < 0.85; a += 0.02) for (let b = 0.8; b < 0.95; b += 0.015) { const x = at(a, b); if (x >= 0) { n++; if (x < paper * 0.8) dark++; } }
      rows++; if (n > 0 && dark / n > 0.06) inked++;
    }
    rowsOf.push(rows);
    return rows === 0 ? 0 : inked / rows;
  });
  return rowsOf[6] >= LABEL_ROWS_MIN && share[6] >= LABEL_ROWS && share.every((x, c) => c === 6 || x + LABEL_OVER <= share[6]);
}

/** Indexed by quarter turns: where the left of the turned page was. */
const PICTURE_SIDE = ['left', 'bottom', 'right', 'top'] as const;

/** The three placement cues together. */
const placed = (g: Candidate): boolean => g.numbered >= HEADER_NUMBERS_MIN && g.overTop < OVER_TOP_MAX && g.contrast >= STAMP_CONTRAST_MIN;

/**
 * `pastLine`: a whole lattice may be shifted to start right of the printed side column. `picture`: the picture taken, when the image
 * is a turned copy of it with white around: that white is outside the picture, never a sheet over the chart.
 */
export interface FindGridOptions {
  pastLine?: boolean;
  picture?: Footprint;
  /** Told of each quarter turn searched, on the picture or on its face-on guess: for tests that count searches rather than time them. */
  searched?: (on: 'picture' | 'face-on', turns: 0 | 1 | 2 | 3) => void;
}
/** The search, then after a refusal with no cut seen, the search again on a face-on guess of a picture shot at a slant. */
export function findGrid (image: Raster, o: FindGridOptions = {}): Grid | GridRefusal {
  const kept = (g: Grid | GridRefusal): Grid | GridRefusal => ('refused' in g || o.picture === undefined ? g : { ...g, picture: o.picture });
  const plain = searchGrid(image, o);
  if (!('refused' in plain) || TEXTURED.has(plain) || !(plain.refused === 'no-grid' || plain.detail.startsWith(NOT_PROVEN))) return kept(plain);
  return kept(slanted(image, o) ?? plain);
}

/** A block of 7 columns shows at most this many horizontal lines to be fitted rows: the printed lines and what writing adds; texture shows more. */
const ROW_PEAKS_MAX = 24;
/** The refusal of a quarter turn whose every block is texture. */
const TEXTURE = `row pattern not found (more than ${ROW_PEAKS_MAX} lines in every block)`;
/** A cut is said only when this many of its blocks (all of them when fewer) hold the row pattern: one block of texture can fit it by chance. */
const ROW_BLOCKS_MIN = 2;
/** The refusal of a quarter turn about to say a cut whose blocks do not hold the row pattern: texture too. */
const NO_ROWS = 'row pattern not found (no block of the ruled columns holds a chart\'s rows)';
/** The search's refusals of a picture that is texture every way round: no face-on search runs on them. */
const TEXTURED = new WeakSet<GridRefusal>();
/**
 * A quarter turn holds a ruled line when one of its lines lies on ink in one stretch of this many times the lines' middle spacing: a
 * chart's lines run its height or its width (every placed chart 20.5 or more); texture's only a few cells (17.3 at most measured).
 */
const RULED_RUN = 16;
/** Refusals for want of the lattice or the row pattern, of a quarter turn that holds no ruled line: texture too. */
const UNRULED = new WeakSet<GridRefusal>();
/** The refusal of a picture whose first two quarter turns are so refused. */
const NO_RULING = 'row pattern not found (no ruled line either way: texture)';

/** Whether lines of a quarter turn hold a ruled line (`RULED_RUN`). */
function ruled (m: Maps, lines: VLine[]): boolean {
  const { w, h, thick } = m;
  const xs = lines.map((l) => xAt(l, h / 2, h)).sort((a, b) => a - b);
  const gaps = xs.slice(1).map((x, i) => x - xs[i]).sort((a, b) => a - b);
  if (gaps.length === 0) return false;
  const need = RULED_RUN * gaps[gaps.length >> 1];
  const inked = (x: number, y: number): boolean => x >= 0 && x < w && thick[y * w + x] === 1;
  for (const l of lines) {
    let from = 0; let last = -Infinity;
    for (let y = 0; y < h; y++) {
      const x = Math.round(xAt(l, y, h));
      if (!inked(x - 1, y) && !inked(x, y) && !inked(x + 1, y)) continue;
      if (y - last > 3) from = y;
      last = y;
      if (y - from + 1 >= need) return true;
    }
  }
  return false;
}
/** The least share of a mesh's segments on a line. */
const QUALITY_MIN = 0.72;
/** Every line of a placed mesh lies on the page's horizontal lines this much at least (`rowLines`): a line put between them gives 0. */
const ROW_LINE_MIN = 0.15;
/** A side of a box half is drawn when this share of it lies on a line (`coveredParts`). */
const COVER_LINE = 0.3;
/** A box half holds no ink when less than this share of its inside is dark. */
const COVER_INK = 0.01;
/** The last rows with this many hidden box halves or more, each of them, are not located: hidden under a sheet, not left blank. */
const COVER_MIN = 6;
/** How a refusal's detail starts when a mesh is found and its placement is not proven. */
const NOT_PROVEN = 'grid placement not proven';

/** Whether the horizontal lines go on past column line `c` (away from `toward`), half of them or more, from 0.15 to 0.5 of a column out. */
function runsOn (m: Maps, mesh: Pt[][], rows: number, c: number, toward: number): boolean {
  let n = 0; let on = 0;
  for (let r = 0; r < 2 + rows * 2; r++) {
    const p = mesh[r][c]; const q = mesh[r][toward]; const len = Math.hypot(p[0] - q[0], p[1] - q[1]); if (len < 2) continue;
    const ux = (p[0] - q[0]) / len; const uy = (p[1] - q[1]) / len;
    const a: Pt = [p[0] + ux * len * 0.15, p[1] + uy * len * 0.15]; const b: Pt = [p[0] + ux * len * 0.5, p[1] + uy * len * 0.5];
    if (b[0] < 0 || b[1] < 0 || b[0] >= m.w || b[1] >= m.h) continue;
    n++; if (support(m.hz, m.w, m.h, a, b, false, 2) > 0.5) on++;
  }
  return n >= 4 && on / n >= 0.5;
}

/** A point of a `w` by `h` picture in the picture turned by `turns` quarter turns clockwise. */
function turnPt ([x, y]: Pt, turns: number, w: number, h: number): Pt {
  return turns === 0 ? [x, y] : turns === 1 ? [h - y, x] : turns === 2 ? [w - x, h - y] : [y, w - x];
}

/**
 * The picture warped to a face-on guess (`perspective.ts`) and searched again with every check; the grid found taken back to the
 * picture only with all 35 columns, the header's numbers showing day 1 first, every node of its rows in the picture, the picture's own
 * lines under it, its stamps over its descriptions and its frame closed on both sides. Else null.
 */
function slanted (image: Raster, o: FindGridOptions): Grid | null {
  const { image: im, scale } = shrink(image, 1700);
  const r = rectifier(mapsOf(im));
  if (r === null) return null;
  const canvas = warp(im, r.H, r.width, r.height);
  const toImage = mul([1 / scale, 0, 0, 0, 1 / scale, 0, 0, 0, 1], invert3(r.H));
  const picture: Footprint = o.picture === undefined ? { H: toImage, width: image.width, height: image.height } : { ...o.picture, H: mul(o.picture.H, toImage) };
  const g = searchGrid(canvas, { ...o, picture }, true);
  if ('refused' in g || g.cols < COLS || g.rows === 0) return null;
  if (!numbersStart(numberWidths(g)).shown) return null;
  const back = invert3(r.H);
  const page = rotate(image, g.turns);
  const mesh = g.mesh.map((row) => row.map((p) => {
    const [x, y] = turnPt(p, (4 - g.turns) % 4, g.page.width, g.page.height);
    const [u, v] = applyH(back, x, y);
    return turnPt([u / scale, v / scale], g.turns, image.width, image.height);
  }));
  const colW = mesh[1].slice(1).map((p, c) => Math.hypot(p[0] - mesh[1][c][0], p[1] - mesh[1][c][1])).sort((a, b) => a - b)[COLS >> 1];
  const out = colW * 0.3;
  for (let k = 0; k < 2 + g.rows * 2; k++) if (mesh[k].some(([x, y]) => !(x >= -out && y >= -out && x <= page.width + out && y <= page.height + out))) return null;
  const { image: pim, scale: ps } = shrink(page, 1700);
  const work = mesh.map((row) => row.map(([x, y]): Pt => [x * ps, y * ps]));
  const pm = mapsOf(pim);
  const { quality, lineSupport } = meshQuality(pm, work, g.cols, g.rows);
  if (quality < QUALITY_MIN || stampContrast(pim, work, g.rows, g.cols) < STAMP_CONTRAST_MIN) return null;
  if (runsOn(pm, work, g.rows, 0, 1) || runsOn(pm, work, g.rows, COLS, COLS - 1)) return null;
  return { template: TEMPLATE, turns: g.turns, page, mesh, cols: g.cols, rows: g.rows, ...(g.covered === undefined ? {} : { covered: g.covered }), quality, lineSupport };
}

/** Tries the four quarter turns and returns the best lattice when every check passes, else a refusal. `faceOn`: on a face-on guess. */
function searchGrid (image: Raster, o: FindGridOptions, faceOn = false): Grid | GridRefusal {
  let best: Candidate | null = null; let none: GridRefusal | null = null;
  /** `contrast`: for a cut seen on a mesh, its stamps' colour less its descriptions' (positive the page's right way up). */
  interface Cut { detail: string; seen: number; turns: 0 | 1 | 2 | 3; contrast?: number }
  const cuts: Cut[] = [];
  const seeCut = (detail: string, seen: number, turns: 0 | 1 | 2 | 3, contrast?: number): void => { cuts.push({ detail, seen, turns, ...(contrast === undefined ? {} : { contrast }) }); };
  let textures = 0; let unruled = 0;
  for (const turns of [0, 1, 2, 3] as const) {
    // the first two quarter turns without the lattice or the row pattern and with no ruled line: the other two hold the same lines
    if (turns === 2 && unruled === 2) { const r: GridRefusal = { refused: 'no-grid', detail: NO_RULING }; TEXTURED.add(r); return r; }
    o.searched?.(faceOn ? 'face-on' : 'picture', turns);
    const g = tryOrientation(image, turns, o.pastLine === true, o.picture);
    if ('refused' in g) {
      if (g.refused === 'no-grid') { none = g; if (g.detail === TEXTURE || g.detail === NO_ROWS) textures++; if (UNRULED.has(g)) unruled++; } else seeCut(g.detail, g.seen ?? 0, turns);
      continue;
    }
    if (g.leftCut !== null && g.grid.quality >= QUALITY_MIN) seeCut(g.leftCut, g.seen, turns, g.contrast);
    if (best === null || g.value > best.value) best = g;
  }
  const most = (cs: Cut[]): Cut | null => cs.reduce<Cut | null>((a, c) => (a === null || c.seen > a.seen ? c : a), null);
  const said = (c: Cut): GridRefusal => ({ refused: 'partial-grid', detail: `${c.detail}; picture side cut: ${PICTURE_SIDE[c.turns]}`, side: PICTURE_SIDE[c.turns] });
  // texture every way round: no lattice to warp to a face-on guess either
  if (textures === 4 && none !== null) { TEXTURED.add(none); return none; }
  if (best === null) {
    const c = most(cuts);
    return c === null ? none ?? { refused: 'no-grid', detail: 'no orientation' } : c.seen >= 14 ? said(c) : { refused: 'partial-grid', detail: c.detail };
  }
  const b: Candidate = best;
  const cutRefusal = (): GridRefusal | null => {
    if (b.leftCut !== null && b.contrast >= STAMP_CONTRAST_MIN && b.overTop < OVER_TOP_MAX) return said({ detail: b.leftCut, seen: b.seen, turns: b.grid.turns });
    const c = most(cuts.filter((x) => x.seen >= 14 && x.turns !== b.grid.turns && (x.turns - b.grid.turns) % 2 === 0));
    if (c === null) return null;
    // the best candidate the right way up, the cut's own mesh not: its left, seen upside down, is the chart's right (same picture side)
    if (b.contrast >= STAMP_CONTRAST_MIN && c.contrast !== undefined && c.contrast < STAMP_CONTRAST_MIN) return said({ ...c, detail: 'right columns missing (the cut seen with the page upside down)' });
    return said(c);
  };
  if (best.grid.quality < QUALITY_MIN) return { refused: 'no-grid', detail: 'mesh not supported by lines', quality: best.grid.quality };
  if (best.rightCut !== undefined) {
    const detail = `right columns missing (${COLS - best.rightCut}; the printed label column on the left)`;
    if (best.contrast < STAMP_CONTRAST_MIN || best.overTop >= OVER_TOP_MAX) return { refused: 'partial-grid', detail };
    const side = PICTURE_SIDE[(best.grid.turns + 2) % 4];
    return { refused: 'partial-grid', detail: `${detail}; picture side cut: ${side}`, side };
  }
  if (best.leftCut !== null) return cutRefusal() ?? { refused: 'partial-grid', detail: best.leftCut };
  if (!placed(best)) {
    if (best.grid.cols < COLS) { const r = cutRefusal(); if (r !== null) return r; }
    const why = [`header numbers seen in ${Math.round(best.numbered * best.grid.cols)} of ${best.grid.cols} columns`, ...(best.overTop >= OVER_TOP_MAX ? ['column lines run on above the header'] : []), ...(best.contrast < STAMP_CONTRAST_MIN ? ['the stamps are not over the descriptions'] : [])];
    return { refused: 'partial-grid', detail: `grid placement not proven: ${why.join(', ')}`, quality: best.grid.quality };
  }
  // rows that do not follow the page (seen from the top or the bottom at a slant): not proven, so the face-on search runs
  if (best.rowLines < ROW_LINE_MIN) return { refused: 'partial-grid', detail: `grid placement not proven: a horizontal line of the mesh is off the page's lines (${best.rowLines.toFixed(2)})`, quality: best.grid.quality };
  // last rows hidden under a sheet inside the picture: not located, as rows past its edge (their boxes would be taken as blank)
  let hidden = best.grid.rows;
  while (hidden > 0 && best.covered[hidden - 1] >= COVER_MIN) hidden--;
  if (hidden < best.grid.rows) best = { ...best, grid: { ...best.grid, rows: hidden, covered: best.grid.rows - hidden } };
  if (best.grid.rows === 0) return { refused: 'partial-grid', detail: 'no complete row', quality: best.grid.quality };
  const widths = numberWidths(best.grid); const days = numbersStart(widths);
  if (best.grid.cols < COLS) {
    if (days.start === 15 && column7Label(best.grid)) return { refused: 'partial-grid', detail: 'grid placement not proven: the header\'s numbers and the printed label disagree', quality: best.grid.quality };
    if (days.start !== undefined) return said({ detail: `left columns missing (${days.start === 8 ? '7' : '14 or more'}: the header's numbers do not start at 1)`, seen: best.seen, turns: best.grid.turns });
    if (!days.shown && !column7Label(best.grid)) return { refused: 'partial-grid', detail: `grid placement not proven: ${best.grid.cols} columns, the header's numbers do not show the first`, quality: best.grid.quality };
  } else if (best.label === true && !days.shown) {
    return { refused: 'partial-grid', detail: 'grid placement not proven: the label column found, the header\'s numbers do not show day 1 first', quality: best.grid.quality };
  } else if (days.start !== undefined && narrowNumbers(widths) >= NARROW_MIN) {
    return { refused: 'partial-grid', detail: 'grid placement not proven: the header\'s numbers do not start at 1', quality: best.grid.quality };
  }
  return best.grid;
}

/** Corners of a box, clockwise from the upper left. */
export function cellQuad (g: Grid, row: number, col: number, part: 'stamp' | 'description' | 'whole'): [Pt, Pt, Pt, Pt] {
  const top = 1 + row * 2 + (part === 'description' ? 1 : 0);
  const bot = part === 'stamp' ? top + 1 : part === 'description' ? top + 1 : top + 2;
  return [g.mesh[top][col], g.mesh[top][col + 1], g.mesh[bot][col + 1], g.mesh[bot][col]];
}

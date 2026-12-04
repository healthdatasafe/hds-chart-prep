/** Measures of a picture: paper level, blur on the printed lines, light. */
import type { Grid } from './core/grid.ts';
import type { Pt, Raster } from './core/raster.ts';
import { engineOf } from './engine.ts';
import { dist, median, nodesOf, pitchOf } from './geometry.ts';
import { templateById } from './template.ts';

/** The grey level 90 % of the pixels are under or at: the page's paper, roughly. */
export function pagePaper (grey: Uint8Array): number {
  const hist = new Uint32Array(256);
  for (const v of grey) hist[v]++;
  let n = grey.length * 0.9; let v = 0;
  while (v < 255 && (n -= hist[v]) > 0) v++;
  return v;
}

export interface BlurBlock { columns: [number, number]; samples: number; rise: number | null }

function bilinear (g: Uint8Array, w: number, h: number, x: number, y: number): number {
  const sx = x - 0.5; const sy = y - 0.5; const x0 = Math.floor(sx); const y0 = Math.floor(sy);
  if (x0 < 0 || y0 < 0 || x0 + 1 >= w || y0 + 1 >= h) return NaN;
  const fx = sx - x0; const fy = sy - y0; const p = y0 * w + x0;
  return (1 - fx) * (1 - fy) * g[p] + fx * (1 - fy) * g[p + 1] + (1 - fx) * fy * g[p + w] + fx * fy * g[p + w + 1];
}

/** Steps from 10 to 90 % of the way up one side of a line's minimum; null when that side is too flat or does not recover. */
function riseOf (f: number[], i0: number, dir: 1 | -1, paper: number, minContrast: number): number | null {
  const contrast = paper - f[i0];
  if (contrast < minContrast) return null;
  const low = f[i0] + 0.1 * contrast; const high = f[i0] + 0.9 * contrast;
  let from: number | null = null;
  for (let i = i0; i + dir >= 0 && i + dir < f.length; i += dir) {
    const a = f[i]; const b = f[i + dir]; const at = (l: number): number => Math.abs(i - i0) + (l - a) / (b - a);
    if (from === null && a <= low && b > low) from = at(low);
    if (a < high && b >= high) return at(high) - (from ?? 0);
  }
  return null;
}

/** Blur per block of `weekEvery` columns: the median rise across its column lines, in column pitches. */
export function blurBlocks (grid: Grid, grey: Uint8Array, minContrast: number): BlurBlock[] {
  const nodes = nodesOf(grid); const pitch = pitchOf(grid).col; const week = templateById(grid.template).weekEvery;
  const { width: w, height: h } = grid.page;
  const step = Math.max(0.2, Math.min(0.5, pitch / 120)); const n = Math.round(0.5 * pitch / step); const near = Math.round(0.15 * pitch / step);
  const out: BlurBlock[] = [];
  for (let c0 = 0; c0 < grid.cols; c0 += week) {
    const c1 = Math.min(grid.cols, c0 + week); const rises: number[] = [];
    for (let c = c0; c <= c1; c++) {
      for (let r = 0; r + 1 < nodes.length; r++) {
        const p = nodes[r][c]; const q = nodes[r + 1][c]; const L = dist(p, q);
        if (L < 4) continue;
        const across: Pt = [(q[1] - p[1]) / L, (p[0] - q[0]) / L];
        for (const t of [0.25, 0.5, 0.75]) {
          const cx = p[0] + (q[0] - p[0]) * t; const cy = p[1] + (q[1] - p[1]) * t;
          const f: number[] = [];
          for (let k = -n; k <= n; k++) f.push(bilinear(grey, w, h, cx + across[0] * k * step, cy + across[1] * k * step));
          if (f.some(Number.isNaN)) continue;
          let i0 = n; for (let i = n - near; i <= n + near; i++) if (f[i] < f[i0]) i0 = i;
          for (const dir of [-1, 1] as const) {
            const a = i0 + dir * Math.round(0.2 * pitch / step); const b = i0 + dir * Math.round(0.33 * pitch / step);
            const paper = median(f.slice(Math.max(0, Math.min(a, b)), Math.max(0, Math.max(a, b) + 1)));
            const rise = Number.isNaN(paper) ? null : riseOf(f, i0, dir, paper, minContrast);
            if (rise !== null) rises.push(rise * step / pitch);
          }
        }
      }
    }
    out.push({ columns: [c0 + 1, c1], samples: rises.length, rise: rises.length === 0 ? null : median(rises) });
  }
  return out;
}

/** Pixel indices of a regular sample of a box, its outer tenth left out. */
function sampleBox (page: Raster, [tl, tr, br, bl]: [Pt, Pt, Pt, Pt]): number[] {
  const out: number[] = [];
  for (let a = 0.15; a < 0.9; a += 0.1) {
    for (let b = 0.15; b < 0.9; b += 0.1) {
      const x = Math.floor((1 - b) * (tl[0] + (tr[0] - tl[0]) * a) + b * (bl[0] + (br[0] - bl[0]) * a));
      const y = Math.floor((1 - b) * (tl[1] + (tr[1] - tl[1]) * a) + b * (bl[1] + (br[1] - bl[1]) * a));
      if (x >= 0 && y >= 0 && x < page.width && y < page.height) out.push(y * page.width + x);
    }
  }
  return out;
}

export interface GateFacts {
  blur: BlurBlock[];
  /** Median paper grey of the description boxes. */
  paper: number;
  /** Paper of the darkest block of columns over that of the brightest. */
  light: number;
}

export function gates (grid: Grid, grey: Uint8Array, minContrast: number): GateFacts {
  const template = templateById(grid.template); const { cellQuad } = engineOf(template);
  const papers: number[] = []; const blocks: number[][] = [];
  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.cols; col++) {
      const box = sampleBox(grid.page, cellQuad(grid, row, col, 'description')).map((i) => grey[i]).sort((a, b) => a - b);
      if (box.length > 0) { const p = box[Math.floor(box.length * 0.9)]; papers.push(p); (blocks[Math.floor(col / template.weekEvery)] ??= []).push(p); }
    }
  }
  const levels = blocks.filter((b) => b !== undefined).map(median);
  return {
    blur: blurBlocks(grid, grey, minContrast),
    paper: median(papers),
    light: levels.length === 0 ? NaN : Math.min(...levels) / Math.max(1, ...levels)
  };
}

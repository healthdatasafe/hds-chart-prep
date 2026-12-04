/**
 * A chart drawn from scratch: a lattice, day numbers, squares of colour, strokes. Nothing of any printed form is in it, and no word.
 * Runs in Node and in a page. For tests.
 */
import type { Raster } from '../core/raster.ts';

type Rgb = [number, number, number];
/** 3 by 5 figures, one row of bits per character. */
const FONT: string[] = ['75557', '26227', '71747', '71717', '55711', '74717', '74757', '71122', '75757', '75717'];

export interface DrawnSquare { row: number; col: number; colour: 'red' | 'green' | 'yellow' }
/** `nodes`: every line's crossing, in pixels, as a mesh. */
export interface Drawn { image: Raster; nodes: Array<Array<[number, number]>>; squares: DrawnSquare[] }

/** A chart nobody can place: its day numbers taken out. */
export function withoutHeader ({ image, nodes }: Drawn): Raster {
  const data = image.data.slice();
  for (let y = Math.round(nodes[0][0][1]) + 4; y < Math.round(nodes[1][0][1]) - 4; y++) data.fill(250, y * image.width * 4, (y + 1) * image.width * 4);
  return { ...image, data };
}

/** A repeatable sequence of numbers from 0 to 1. */
function sequence (seed: number): () => number {
  let s = seed;
  return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
}

export function drawChart (options: { width?: number; seed?: number; rows?: number } = {}): Drawn {
  const { width = 2200, seed = 7, rows = 6 } = options;
  const pitch = Math.round(width / 38); const x0 = Math.round(1.5 * pitch); const y0 = Math.round(1.5 * pitch);
  const heads = Math.round(0.8 * pitch); const stamp = Math.round(1.65 * pitch); const text = Math.round(1.95 * pitch);
  const ys = [y0, y0 + heads];
  for (let r = 0; r < rows; r++) ys.push(ys[ys.length - 1] + stamp, ys[ys.length - 1] + stamp + text);
  const height = ys[ys.length - 1] + Math.round(1.5 * pitch);
  const data = new Uint8Array(width * height * 4).fill(255);
  for (let i = 0; i < width * height; i++) { data[i * 4] = 250; data[i * 4 + 1] = 249; data[i * 4 + 2] = 246; }
  const box = (x: number, y: number, w: number, h: number, [r, g, b]: Rgb): void => {
    for (let j = Math.max(0, Math.round(y)); j < Math.min(height, Math.round(y + h)); j++) {
      for (let i = Math.max(0, Math.round(x)); i < Math.min(width, Math.round(x + w)); i++) { const o = (j * width + i) * 4; data[o] = r; data[o + 1] = g; data[o + 2] = b; }
    }
  };
  const INK: Rgb = [40, 40, 48]; const PEN: Rgb = [45, 55, 120];
  const stroke = (xa: number, ya: number, xb: number, yb: number, t: number, c: Rgb): void => {
    const n = Math.ceil(Math.hypot(xb - xa, yb - ya));
    for (let k = 0; k <= n; k++) box(xa + (xb - xa) * k / n - t / 2, ya + (yb - ya) * k / n - t / 2, t, t, c);
  };
  const figure = (d: number, x: number, y: number, u: number, c: Rgb): void => {
    [...FONT[d]].forEach((bits, j) => { for (let i = 0; i < 3; i++) if ((Number(bits) >> (2 - i)) % 2 === 1) box(x + i * u, y + j * u, u, u, c); });
  };
  const number = (n: number, cx: number, cy: number, u: number, c: Rgb): void => {
    const s = String(n); const w = s.length * 4 * u - u;
    [...s].forEach((d, k) => figure(Number(d), cx - w / 2 + k * 4 * u, cy - 2.5 * u, u, c));
  };
  const xs = Array.from({ length: 36 }, (_, c) => x0 + c * pitch);
  const next = sequence(seed); const squares: DrawnSquare[] = [];
  const COLOURS: Record<DrawnSquare['colour'], Rgb> = { red: [214, 48, 52], green: [44, 122, 66], yellow: [240, 208, 64] };
  for (let r = 0; r < rows; r++) {
    const last = 24 + Math.floor(next() * 8);
    for (let c = 0; c < last; c++) {
      const x = xs[c]; const top = ys[1 + 2 * r]; const mid = ys[2 + 2 * r];
      const colour = c < 5 ? 'red' : next() < 0.8 ? 'green' : 'yellow';
      squares.push({ row: r, col: c, colour });
      box(x + 0.1 * pitch, top + 0.08 * pitch, 0.8 * pitch, 0.78 * stamp, COLOURS[colour]);
      // strokes of a pen, and a figure now and then
      const lines = 1 + Math.floor(next() * 3);
      for (let k = 0; k < lines; k++) {
        const y = mid + (0.25 + 0.4 * k) * pitch; let px = x + 0.2 * pitch;
        for (let q = 0; q < 4; q++) { const qx = px + 0.15 * pitch; stroke(px, y + (next() - 0.5) * 0.25 * pitch, qx, y + (next() - 0.5) * 0.25 * pitch, Math.max(2, pitch / 22), PEN); px = qx; }
      }
      if (next() < 0.4) number(1 + Math.floor(next() * 8), x + pitch / 2, mid + 1.55 * pitch, Math.max(1, Math.round(pitch / 20)), PEN);
    }
  }
  for (let c = 0; c < 35; c++) number(c + 1, xs[c] + pitch / 2, (ys[0] + ys[1]) / 2, Math.max(1, Math.round(pitch / 13)), INK);
  const thin = Math.max(2, Math.round(pitch / 28)); const thick = Math.max(4, Math.round(pitch / 13));
  xs.forEach((x, c) => { const t = c % 7 === 0 ? thick : thin; box(x - t / 2, ys[0] - thick / 2, t, ys[ys.length - 1] - ys[0] + thick, INK); });
  ys.forEach((y, l) => { const t = l === 0 || l % 2 === 1 ? thick : thin; box(xs[0] - thick / 2, y - t / 2, xs[35] - xs[0] + thick, t, INK); });
  return { image: { width, height, channels: 4, data }, nodes: ys.map((y) => xs.map((x) => [x, y] as [number, number])), squares };
}

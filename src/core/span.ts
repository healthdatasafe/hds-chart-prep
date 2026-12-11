/** The regular lattice under a run of lines, and which of its steps carry horizontal rules. */
import { projective1d, xAt } from './ruling.ts';
import type { Maps, VLine } from './ruling.ts';

/** Lattice line by index, last index, step in px, ink width per line, and the first and past-last step crossed by rules. */
export interface Lattice {
  lat: (i: number) => VLine;
  maxI: number;
  colW: number;
  widths: number[];
  medSpan: number;
  lo: number;
  hi: number;
}

/** Fills the gaps of a run in perspective, then trims steps with little horizontal ink at both ends. */
export function latticeOf (m: Maps, ch: Array<{ i: number; line: VLine }>): Lattice {
  const { w, h } = m;
  const maxI = Math.max(...ch.map((c) => c.i));
  const fa = projective1d(ch.map((c) => [c.i, c.line.a])); const fb = projective1d(ch.map((c) => [c.i, c.line.b]));
  const lat = (i: number): VLine => {
    const own = ch.find((c) => c.i === i);
    const a = fa(i); const b = fb(i);
    if (own !== undefined && Math.abs(own.line.a - a) + Math.abs(own.line.b - b) < 0.5 * Math.abs(fa(1) - fa(0))) return { a: own.line.a * 0.5 + a * 0.5, b: own.line.b * 0.5 + b * 0.5, s: own.line.s };
    return { a, b, s: 0 };
  };
  const colW = (xAt(lat(maxI), h / 2, h) - xAt(lat(0), h / 2, h)) / maxI;
  const inkWidth = (l: VLine): number => {
    let s = 0; let n = 0;
    for (let y = Math.round(h * 0.2); y < h * 0.8; y += 3) {
      const x = Math.round(xAt(l, y, h)); let a = 0;
      for (let d = -7; d <= 7; d++) { const xx = x + d; if (xx >= 0 && xx < w && m.v[y * w + xx] === 1) a++; }
      if (a > 0) { s += a; n++; }
    }
    return n < 5 ? 0 : s / n;
  };
  const widths = Array.from({ length: maxI + 1 }, (_, i) => inkWidth(lat(i)));
  const hSpan = (i: number): number => {
    const l = lat(i); const r = lat(i + 1); let hit = 0;
    for (let y = 0; y < h; y++) { const x = Math.round(xAt(l, y, h) * 0.5 + xAt(r, y, h) * 0.5); if (x >= 0 && x < w && m.hz[y * w + x] === 1) hit++; }
    return hit;
  };
  const spans = Array.from({ length: maxI }, (_, i) => hSpan(i));
  const medSpan = [...spans].sort((a, b) => a - b)[Math.floor(spans.length / 2)];
  let lo = 0; let hi = maxI;
  while (lo < hi && spans[lo] < medSpan * 0.4) lo++;
  while (hi > lo && spans[hi - 1] < medSpan * 0.4) hi--;
  return { lat, maxI, colW, widths, medSpan, lo, hi };
}

/** Advisory facts per box: where it is on the picture, what sticker its pixels show. */
import type { Grid } from './core/grid.ts';
import { columnPx } from './core/sticker-a.ts';
import type { Sticker } from './core/types.ts';
import { engineOf } from './engine.ts';
import { apply, pitchOf, toPicture } from './geometry.ts';
import type { Pose } from './geometry.ts';
import { templateById } from './template.ts';
import { thresholdsWith } from './thresholds.ts';
import type { Thresholds } from './thresholds.ts';

/** `row`, `col` from 0. `box`: % of the displayed picture: left, top, width, height. */
export interface CellFacts {
  row: number;
  col: number;
  box: [number, number, number, number];
  sticker: Sticker;
  confidence: number;
  drawn: number;
  /** Present only when the rules allow it. */
  prefill?: { colour: 'red' | 'green'; babyHint?: true };
}
export interface CellMap {
  v: 1;
  template: string;
  advisory: true;
  prefill: 'on' | 'off-low-resolution' | 'off-rotated' | 'off-disabled';
  cells: CellFacts[];
}
export interface CellMapOptions { prefill?: boolean; pxPerColumnWork?: number; pose?: Pose; thresholds?: Partial<Thresholds> }

function prefillOf (s: Sticker, confidence: number, min: number): CellFacts['prefill'] {
  if (confidence < min) return undefined;
  if (s.colour === 'red') return { colour: 'red' };
  if (s.colour === 'green') return s.baby === true ? { colour: 'green', babyHint: true } : { colour: 'green' };
  return undefined;
}

export function cellMap (grid: Grid, options: CellMapOptions = {}): CellMap {
  const engine = engineOf(templateById(grid.template)); const t = thresholdsWith(options.thresholds);
  const px = options.pxPerColumnWork ?? pitchOf(grid).col;
  const prefill = options.prefill === false ? 'off-disabled' : options.pose !== undefined ? 'off-rotated' : px < t.prefillPx ? 'off-low-resolution' : 'on';
  const map = toPicture(grid, options.pose); const lattice = columnPx(grid);
  const cells: CellFacts[] = [];
  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.cols; col++) {
      const pts = engine.cellQuad(grid, row, col, 'whole').map((p) => apply(map, p));
      const xs = pts.map((p) => p[0] * 100); const ys = pts.map((p) => p[1] * 100);
      const l = Math.min(...xs); const top = Math.min(...ys);
      const { sticker, confidence, drawn, lightOnly } = engine.readSticker(grid, row, col, lattice);
      const fill = prefill === 'on' && !lightOnly ? prefillOf(sticker, confidence, t.prefillConfidence) : undefined;
      cells.push({ row, col, box: [l, top, Math.max(...xs) - l, Math.max(...ys) - top], sticker, confidence, drawn, ...(fill === undefined ? {} : { prefill: fill }) });
    }
  }
  return { v: 1, template: grid.template, advisory: true, prefill, cells };
}

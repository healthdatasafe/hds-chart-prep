/** What sticker a box's pixels show: the stroke-free classifier, with the other one's figure for a yellow on a small picture. */
import { descriptionCrop, stampCrop, stickerOf } from './core/cells.ts';
import type { Grid } from './core/grid.ts';
import { A_MIN_PX, columnPx, paperOf, stickerA } from './core/sticker-a.ts';
import type { Sticker } from './core/types.ts';

/** `drawn`: as `stickerOf` gives it. `lightOnly`: a green whose figure is told by its lightness alone, not by strokes; never prefilled. */
export interface StickerRead { sticker: Sticker; confidence: number; drawn: number; lightOnly: boolean }

/** `px`: the lattice's column width as the engine measures it (`columnPx`), passed in so a page computes it once. */
export function readSticker (grid: Grid, row: number, col: number, px: number = columnPx(grid)): StickerRead {
  const a = stickerA(stampCrop(grid, row, col, 44), paperOf(descriptionCrop(grid, row, col, 40)), { pale: true });
  const s = stickerOf(grid, row, col);
  const lightOnly = a.colour === 'green' && a.baby && a.drawShare < 0.04;
  let baby = a.baby && a.colour !== 'none' && a.colour !== 'unknown';
  if (px < A_MIN_PX && a.colour === 'yellow') baby = s.sticker.baby === true;
  return { sticker: baby ? { colour: a.colour, baby: true } : { colour: a.colour }, confidence: a.confidence, drawn: s.drawn, lightOnly };
}

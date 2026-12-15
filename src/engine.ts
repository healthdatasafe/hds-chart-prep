/** The code that finds and reads each template, by its id. */
import { stickerOf } from './core/cells.ts';
import { chartLike } from './core/chart-like.ts';
import { cellQuad, findGrid } from './core/grid.ts';
import type { FindGridOptions, Grid, GridRefusal } from './core/grid.ts';
import type { Raster } from './core/raster.ts';
import { readSticker } from './sticker.ts';
import { FC_35X6, UnknownTemplate } from './template.ts';

export interface TemplateEngine {
  /** `options.picture`: the raster is a rotated copy of that picture (`geometry.ts` `footprintOf`). */
  findGrid: (raster: Raster, options?: FindGridOptions) => Grid | GridRefusal;
  chartLike: typeof chartLike;
  stickerOf: typeof stickerOf;
  readSticker: typeof readSticker;
  cellQuad: typeof cellQuad;
}

const ENGINES: Record<string, TemplateEngine> = { [FC_35X6.id]: { findGrid, chartLike, stickerOf, readSticker, cellQuad } };

export function engineOf (template: { id: string }): TemplateEngine {
  if (!Object.hasOwn(ENGINES, template.id)) throw new UnknownTemplate(template.id);
  return ENGINES[template.id];
}

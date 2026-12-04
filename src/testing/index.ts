/** Synthetic pictures for a host's tests: one for each state, drawn here, that the library itself judges so. */
import type { Raster } from '../core/raster.ts';
import { preRotate } from '../orient.ts';
import type { CheckCode } from '../report.ts';
import type { Status } from '../status.ts';
import { drawChart, withoutHeader } from './draw-chart.ts';
import { blank, blur, crop } from './transforms.ts';

export { drawChart, withoutHeader } from './draw-chart.ts';
export type { Drawn, DrawnSquare } from './draw-chart.ts';
export { blank, blur, crop } from './transforms.ts';

export type PictureState = 'ok' | 'blurred' | 'columns-missing' | 'chart-cut' | 'too-small' | 'no-grid' | 'not-a-chart' | 'too-tilted';
/** What `checkPicture` says of each. */
export const STATES: Record<PictureState, { status: Status; codes: CheckCode[] }> = {
  ok: { status: 'ok', codes: [] },
  blurred: { status: 'advice', codes: ['blurred'] },
  'columns-missing': { status: 'advice', codes: ['columns-missing'] },
  'chart-cut': { status: 'blocked', codes: ['chart-cut'] },
  'too-small': { status: 'blocked', codes: ['too-small'] },
  'no-grid': { status: 'blocked', codes: ['no-grid'] },
  'not-a-chart': { status: 'blocked', codes: ['not-a-chart'] },
  'too-tilted': { status: 'blocked', codes: ['too-tilted'] }
};

function draw (state: PictureState): Raster {
  if (state === 'too-small') return drawChart({ width: 480 }).image;
  if (state === 'not-a-chart') return blank(1200, 900);
  const chart = drawChart({ width: 1700 }); const { image, nodes } = chart;
  const pitch = nodes[0][1][0] - nodes[0][0][0];
  switch (state) {
    case 'blurred': return blur(image, 2.8, Math.round(0.7 * image.width));
    case 'columns-missing': return crop(image, 0, 0, nodes[0][31][0] + 0.25 * pitch, image.height);
    case 'chart-cut': return crop(image, nodes[0][3][0] - 0.25 * pitch, 0, image.width, image.height);
    case 'no-grid': return blur(image, 3);
    case 'too-tilted': return preRotate(withoutHeader(chart), 20).image;
    default: return image;
  }
}

/** The picture of a state, RGBA, a new one at each call: a check may take its pixels away. */
export function pictureOf (state: PictureState): { width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> } {
  const { width, height, data } = draw(state);
  return { width, height, data: Uint8ClampedArray.from(data) };
}

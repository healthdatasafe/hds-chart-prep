/** Where every number comes from. Not loaded by the checks themselves. */
import { LIMITS } from './thresholds.ts';
import type { ThresholdName } from './thresholds.ts';

export interface Threshold { value: number; evidence: string; provisional: boolean }

/** Each starts with where it comes from: Synthetic, Arithmetic, Server limit or Definition (checked by scripts/check-public.mjs). */
const EVIDENCE: Record<ThresholdName, string> = {
  maxMegapixels: 'Server limit: a larger picture is refused.',
  minLongSide: 'Arithmetic: 35 columns of 14 px.',
  pxBlock: 'Synthetic flat captures lose registration at about 13 px per column.',
  pxWarn: 'Synthetic phone captures are refused as misplaced from 16 to 28 px per column. Capture guidance, no reading signal.',
  blurWarn: 'Synthetic, share of the pitch. At 59 px per column: 4.5 px; the grid is lost at 0.125. On a 1700 px copy: 0.054 undamaged, 0.075 at a blur of 2 px (at 2200), 0.097 at 3.',
  minContrast: 'Synthetic: grey levels between a printed line and its paper, below which its edge is not used.',
  darkPaper: 'Synthetic: paper grey, as the server has it. A dark page can still be located: a measure, no warning, unless nothing is found.',
  prefillPx: 'Synthetic: below it the grid slips and the drawing test fails with a high confidence.',
  prefillConfidence: 'Synthetic red and green stickers have 0.87 or more. Real, keyed by eye (244 boxes, 22 pages): 76 of 77 pre-fills right, the wrong one a figure hinted on a plain green.',
  tiltMin: 'Synthetic, degrees: the plain search bears about 10; below 3 the estimate changes nothing.',
  tiltStep: 'Synthetic, degrees on each side of the tilt, tried after a refusal: the tilt is off by 2 at most, so a try on each side is a last resort.',
  tiltBlock: 'Synthetic, degrees from which a refusal is put down to the tilt: the plain search bears about 10.',
  refineMin: 'Arithmetic, degrees: below it a second rotation moves a node by a fifth of a column at most.',
  latticeShare: 'Definition: the copied search takes no mesh with less of its segments drawn. Synthetic: 0.92 or more; a quarter-column shift 0.3.',
  meshP95: 'Definition, columns: 95 of 100 nodes of two meshes of a picture within a quarter of a column.',
  meshMax: 'Definition, columns: every node within half a column, or it may be the next line.',
  latticeHeader: 'Definition: the copied search takes no mesh with less of its header printed. Synthetic: 1.0; upside down 0.06 or less.'
};

export const THRESHOLDS = Object.fromEntries(Object.entries(LIMITS).map(([k, [value, provisional]]) => [k, { value, provisional, evidence: EVIDENCE[k as ThresholdName] }])) as Record<ThresholdName, Threshold>;

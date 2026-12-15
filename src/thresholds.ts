/** Every number a check compares with; where each comes from is in evidence.ts. */
import type { CheckCode, Level } from './report.ts';

/** The value, and whether it is provisional. */
export const LIMITS = {
  maxMegapixels: [60, false],
  minLongSide: [490, true],
  pxBlock: [14, true],
  pxWarn: [22, true],
  blurWarn: [0.08, true],
  minContrast: [30, true],
  darkPaper: [140, true],
  prefillPx: [30, true],
  prefillConfidence: [0.8, true],
  tiltMin: [3, true],
  tiltStep: [4, true],
  tiltBlock: [8, true],
  refineMin: [0.3, true],
  latticeShare: [0.72, true],
  latticeHeader: [0.8, true],
  meshP95: [0.25, true],
  meshMax: [0.5, true]
} as const;

export type ThresholdName = keyof typeof LIMITS;
export type Thresholds = Record<ThresholdName, number>;

export function thresholdsWith (own: Partial<Thresholds> = {}): Thresholds {
  const all = Object.fromEntries(Object.entries(LIMITS).map(([k, [value]]) => [k, value])) as Thresholds;
  return { ...all, ...own };
}

/** For the whole check, in ms. */
export const DEFAULT_BUDGET_MS = 5000;

/** The level of a check that fires. */
export const DEFAULT_POLICY: Record<CheckCode, Level> = {
  'decode-failed': 'block',
  'decode-unsupported': 'block',
  'decode-too-large': 'block',
  'too-small': 'block',
  'low-resolution': 'warn',
  'not-a-chart': 'block',
  'form-not-supported': 'block',
  'no-grid': 'block',
  'chart-cut': 'block',
  'columns-missing': 'warn',
  'rows-missing': 'warn',
  'rows-covered': 'warn',
  'placement-not-proven': 'block',
  tilted: 'info',
  'too-tilted': 'block',
  blurred: 'warn',
  'too-dark': 'info',
  'uneven-light': 'info',
  'not-checked': 'warn'
};

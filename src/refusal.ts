/** The finder's refusal text as a code. The only place that reads it. */
import type { GridRefusal } from './core/grid.ts';
import type { Side } from './geometry.ts';

export type RefusalCode = 'no-grid' | 'chart-cut' | 'placement-not-proven';

/** `side`, in the searched picture's frame, only when the finder gives one. */
export function refusalOf (r: GridRefusal): { code: RefusalCode; side?: Side } {
  if (r.refused === 'no-grid') return { code: 'no-grid' };
  if (r.detail.startsWith('grid placement not proven')) return { code: 'placement-not-proven' };
  // nothing is cut there: the line the days are counted from was not seen
  if (r.detail === 'first column line not found') return { code: 'placement-not-proven' };
  return { code: 'chart-cut', ...(r.side !== undefined ? { side: r.side } : {}) };
}

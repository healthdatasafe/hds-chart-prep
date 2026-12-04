/** Forms as data. The code that finds each of them is in engine.ts. */

export interface Template {
  id: string;
  cols: number;
  rows: number;
  /** A thick column line every so many columns. */
  weekEvery: number;
  /** Boxes of one cycle row, top to bottom; one horizontal line under each. Header: one box above the first row. */
  rowBoxes: Array<'stamp' | 'description'>;
  /** Printed marks inside boxes, as regions to ignore (fractions of the box). */
  furniture: Array<{ id: string; col: number; box: 'stamp' | 'description'; x: [number, number]; y: [number, number] }>;
}

export const FC_35X6: Template = {
  id: 'fc-35x6',
  cols: 35,
  rows: 6,
  weekEvery: 7,
  rowBoxes: ['stamp', 'description'],
  furniture: [{ id: 'day7-label', col: 6, box: 'description', x: [0, 1], y: [0.83, 1] }]
};

const TEMPLATES: Record<string, Template> = { [FC_35X6.id]: FC_35X6 };

export class UnknownTemplate extends Error {
  constructor (id: string) { super(`unknown template: ${id}`); this.name = 'UnknownTemplate'; }
}

export const knownTemplate = (id: string): boolean => Object.hasOwn(TEMPLATES, id);

export function templateById (id: string): Template {
  if (!knownTemplate(id)) throw new UnknownTemplate(id);
  return TEMPLATES[id];
}

/** Horizontal lines of a page with `rows` cycle rows: the header's two, then one under each box. */
export const hLines = (template: Template, rows: number): number => 2 + rows * template.rowBoxes.length;

/**
 * Whether a received payload is what it says: types, counts, ranges. Nothing here throws, or allocates by what the payload claims.
 * A version is closed: version 1 has these fields and no other. A new field is a new version, and a version that is not known is
 * refused, so that nothing in a payload goes unread by whoever accepts it.
 */
import type { MeshPayload } from './mesh.ts';
import type { ReprocessedPayload } from './reprocess.ts';
import { hLines, knownTemplate, templateById } from './template.ts';

/** The copied search gives no grid of fewer columns. */
const MIN_COLS = 14;

type Json = Record<string, unknown>;
const object = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const number = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && v >= min && v <= max;
const whole = (v: unknown, min: number, max: number): v is number => number(v, min, max) && Number.isInteger(v);
const numbers = (v: unknown, length: number, min: number, max: number): v is number[] => Array.isArray(v) && v.length === length && v.every((x) => number(x, min, max));
const rising = (v: number[]): boolean => v.every((x, i) => i === 0 || x > v[i - 1]);
const sum = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{64}$/i.test(v);
const size = (v: Json): boolean => whole(v.width, 1, 1e5) && whole(v.height, 1, 1e5);
/** A library and its version: `name@version`. */
const library = (v: unknown): v is string => typeof v === 'string' && v.length <= 80 && /^[a-z][a-z0-9]*(-[a-z0-9]+)*@[0-9][0-9A-Za-z.+-]*$/.test(v);

const COMMON = ['v', 'kind', 'lib', 'template', 'picture', 'cols', 'rows', 'quality'];
/** The fields of version 1. Both kinds' pictures may have a sha256; the original's, the orientation tag that was applied too. */
const V1 = {
  mesh: [...COMMON, 'work', 'turns', 'preRotationDeg', 'lineSupport', 'nodes'],
  lattice: [...COMMON, 'original', 'lattice', 'pxPerColumn'],
  picture: ['width', 'height', 'sha256'],
  work: ['width', 'height', 'decoder'],
  lines: ['xs', 'ys']
};
const DECODERS = ['canvas', 'jpeg-js', 'pngjs', 'other'];
/** A mirrored picture is refused before any of this. */
const ORIENTATIONS = [1, 3, 6, 8];
const only = (v: Json, fields: string[]): boolean => Object.keys(v).every((k) => fields.includes(k));

/** Whether two sha256 are there, well formed, and the same. */
export const sameFile = (a: unknown, b: unknown): boolean => sum(a) && sum(b) && a.toLowerCase() === b.toLowerCase();

/** Whole positive sizes, and four bytes for each pixel of them. */
export const sized = (width: number, height: number, bytes: number): boolean => [width, height].every((v) => Number.isInteger(v) && v > 0) && bytes === width * height * 4;

/** What both kinds share; null when wrong. */
function counts (p: Json, kind: string, fields: string[], ofPicture: string[]): { cols: number; lines: number } | null {
  if (p.v !== 1 || p.kind !== kind || !only(p, fields) || !library(p.lib) || typeof p.template !== 'string' || !knownTemplate(p.template)) return null;
  const t = templateById(p.template);
  if (!whole(p.cols, MIN_COLS, t.cols) || !whole(p.rows, 1, t.rows) || !number(p.quality, 0, 1)) return null;
  const { picture } = p;
  if (!object(picture) || !only(picture, ofPicture) || !size(picture) || (picture.sha256 !== undefined && !sum(picture.sha256))) return null;
  if (picture.exifOrientation !== undefined && !ORIENTATIONS.includes(picture.exifOrientation as number)) return null;
  return { cols: p.cols, lines: hLines(t, p.rows) };
}

export function validMesh (p: unknown): p is MeshPayload {
  if (!object(p)) return false;
  const n = counts(p, 'hds-chart-mesh', V1.mesh, [...V1.picture, 'exifOrientation']); const { work } = p;
  if (n === null || !whole(p.turns, 0, 3) || !number(p.preRotationDeg, -360, 360) || !object(work) || !only(work, V1.work) || !size(work) || !DECODERS.includes(work.decoder as string) || !numbers(p.lineSupport, n.cols + 1, 0, 1)) return false;
  return Array.isArray(p.nodes) && p.nodes.length === n.lines && p.nodes.every((row) => Array.isArray(row) && row.length === n.cols + 1 && row.every((q) => numbers(q, 2, -0.5, 1.5)));
}

export function validLattice (p: unknown): p is ReprocessedPayload {
  if (!object(p)) return false;
  const n = counts(p, 'hds-chart-reprocessed', V1.lattice, V1.picture);
  if (n === null || !number(p.pxPerColumn, 0, 1e5) || !object(p.lattice) || !only(p.lattice, V1.lines) || !validMesh(p.original)) return false;
  const { xs, ys } = p.lattice;
  return numbers(xs, n.cols + 1, 0, 1) && numbers(ys, n.lines, 0, 1) && rising(xs) && rising(ys) &&
    p.original.template === p.template && p.original.cols === p.cols && p.original.rows === p.rows;
}

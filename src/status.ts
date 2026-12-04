/** What a check comes to, in the four words a host records, and the pointer it records them in. */
import { rasterOf } from './browser/raster.ts';
import type { PixelSource } from './browser/raster.ts';
import type { CheckOptions, CheckResult } from './check.ts';
import type { ChartPrepClient, Rgba } from './client.ts';
import { bareReport } from './report.ts';
import type { CheckCode, QualityReport } from './report.ts';
import { FC_35X6 } from './template.ts';
import { LIB } from './version.ts';

export type Status = 'ok' | 'advice' | 'blocked' | 'not-run';
/** Why there is no answer. unsupported: no worker can be made here; failed: it broke; timeout: no time left. */
export type Why = 'unsupported' | 'failed' | 'timeout';
/** `codes`: what was seen of the picture, the blocking ones first, 8 at most. `why`: with not-run, always and only. */
export interface Outcome { status: Status; codes: CheckCode[]; why?: Why }
/** With not-run, the report alone: no mesh, no cells. */
export type Checked = Outcome & CheckResult;

const STATUS = { ok: 'ok', warn: 'advice', block: 'blocked', unchecked: 'not-run' } as const;

export function outcomeOf (report: QualityReport): Outcome {
  // not-checked says nothing of the picture
  const at = (level: string): CheckCode[] => report.checks.filter((c) => c.level === level && c.code !== 'not-checked').map((c) => c.code);
  const status = STATUS[report.verdict];
  return { status, codes: [...new Set([...at('block'), ...at('warn')])].slice(0, 8), ...(status === 'not-run' ? { why: 'timeout' as const } : {}) };
}

type Pixels = Rgba & { picture?: CheckOptions['picture'] };
type Options = NonNullable<Parameters<ChartPrepClient['check']>[1]> & { sha256?: string };

/** Pixels the client may take away. Image data looks like them, but is the host's. */
const taken = (source: Pixels | PixelSource): Pixels => ('getContext' in source || (typeof ImageData !== 'undefined' && source instanceof ImageData) ? rasterOf(source as PixelSource) : source as Pixels);

/**
 * A check that always ends in an answer; `report.messages` is what to show. A canvas or image data is read here, and stays the host's;
 * plain pixels are taken away. `sha256`: of the file the host uploads. Rejects only with an AbortError, when the host ended it; a signal of
 * `AbortSignal.timeout` is a time-out, and counts the wait for the calls before this one.
 */
export async function checkPicture (client: Pick<ChartPrepClient, 'check'>, source: Pixels | PixelSource, { sha256, ...options }: Options = {}): Promise<Checked> {
  const { width, height } = source;
  let picture = options.picture ?? (source as Pixels).picture ?? { width, height };
  if (sha256 !== undefined) picture = { ...picture, sha256 };
  try {
    const result = await client.check(taken(source), { decoder: 'canvas', ...options, picture });
    const outcome = outcomeOf(result.report);
    return outcome.status === 'not-run' ? { ...outcome, report: result.report } : { ...outcome, ...result };
  } catch (e) {
    const { name } = e as Error; const late = name === 'AbortError' && options.signal?.reason?.name === 'TimeoutError';
    if (name === 'AbortError' && !late) throw e;
    const report = bareReport((options.template ?? FC_35X6).id, { code: 'not-checked', level: 'warn', basis: 'threshold', provisional: true }, { width: picture.width, height: picture.height }, { width, height });
    return { status: 'not-run', codes: [], why: late ? 'timeout' : name === 'NoWorker' ? 'unsupported' : 'failed', report };
  }
}

/** The names of the three files, fixed. */
export const FILES = { original: 'chart.jpg', reprocessed: 'chart-reprocessed.jpg', payload: 'chart-prep.json' } as const;

export interface Pointer {
  v: 1;
  lib: string;
  files: { original: typeof FILES.original; reprocessed?: typeof FILES.reprocessed; payload?: typeof FILES.payload };
  check: { status: Status; codes: string[]; sentAnyway?: true; why?: Why };
}

/**
 * What is recorded beside the files, whole, at each step: first with the original alone, again once the others are there. `reprocessed`
 * is left out without a payload, `sentAnyway` without a block.
 */
export function pointerOf (outcome: Outcome, { reprocessed = false, payload = false, sentAnyway = false }: { reprocessed?: boolean; payload?: boolean; sentAnyway?: boolean } = {}): Pointer {
  const { status, codes, why = 'failed' } = outcome;
  return {
    v: 1,
    lib: LIB,
    files: { original: FILES.original, ...(payload && reprocessed ? { reprocessed: FILES.reprocessed } : {}), ...(payload ? { payload: FILES.payload } : {}) },
    check: { status, codes: [...new Set(codes)].slice(0, 8), ...(status === 'blocked' && sentAnyway ? { sentAnyway } : {}), ...(status === 'not-run' ? { why } : {}) }
  };
}

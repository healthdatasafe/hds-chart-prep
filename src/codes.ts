/** The codes of the reports, messages and payloads, as lists a reader checks what it receives against. */
import type { MessageCode } from './messages/index.ts';
import type { MeshPayload } from './mesh.ts';
import type { CheckCode } from './report.ts';
import type { ReprocessedPayload } from './reprocess.ts';

// a record of the type's every member: a code added to the type and not here does not compile
const CHECKS: Record<CheckCode, true> = {
  'decode-failed': true,
  'decode-unsupported': true,
  'decode-too-large': true,
  'too-small': true,
  'low-resolution': true,
  'not-a-chart': true,
  'form-not-supported': true,
  'no-grid': true,
  'chart-cut': true,
  'placement-not-proven': true,
  'columns-missing': true,
  'rows-missing': true,
  'rows-covered': true,
  'too-tilted': true,
  tilted: true,
  blurred: true,
  'too-dark': true,
  'uneven-light': true,
  'not-checked': true
};
const OTHER_MESSAGES: Record<Exclude<MessageCode, CheckCode>, true> = { ok: true, 'chart-cut-side': true, retake: true, send: true, 'send-anyway': true };
const KINDS: Record<MeshPayload['kind'] | ReprocessedPayload['kind'], true> = { 'hds-chart-mesh': true, 'hds-chart-reprocessed': true };

/** Every `code` of a report's `checks`, in the order a report lists them. */
export const CHECK_CODES = Object.freeze(Object.keys(CHECKS) as CheckCode[]);
/** Every `code` of a report's `messages`, and of the texts: the checks but `uneven-light`, then the texts that are no finding. */
export const MESSAGE_CODES = Object.freeze([...CHECK_CODES.filter((c) => c !== 'uneven-light'), ...Object.keys(OTHER_MESSAGES)] as MessageCode[]);
/** The `kind` of each payload: the original's mesh, the reprocessed picture's lattice. */
export const PAYLOAD_KINDS = Object.freeze(Object.keys(KINDS) as Array<MeshPayload['kind'] | ReprocessedPayload['kind']>);

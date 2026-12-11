/** What a person reads, per code and language. */
import type { Side } from '../geometry.ts';
import type { CheckCode } from '../report.ts';
import { en } from './en.ts';
import { fr } from './fr.ts';
import { ptBR } from './pt-BR.ts';

export type MessageCode = Exclude<CheckCode, 'uneven-light'> | 'ok' | 'chart-cut-side' | 'retake' | 'send' | 'send-anyway';
export type Locale = 'en' | 'fr' | 'pt-BR';
export interface Messages { texts: Record<MessageCode, string>; sides: Record<Side, string> }

/** Plain data: a host may copy a table as it is. Two holes: `{side}`, filled from `sides`, and `{form}`, a form's own name. */
export { en, fr, ptBR };
export const MESSAGES: Record<Locale, Messages> = { en, fr, 'pt-BR': ptBR };

/** `params.side` (a side) is said in the language's own words. */
export function messageFor (code: MessageCode, locale: Locale, params: Record<string, string | number> = {}): string {
  const { texts, sides } = MESSAGES[locale];
  return texts[code].replace(/\{(\w+)\}/g, (all, name: string) => {
    const v = params[name];
    return v === undefined ? all : name === 'side' ? sides[v as Side] ?? String(v) : String(v);
  });
}

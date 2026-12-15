import type { Messages } from './index.ts';

export const en = {
  texts: {
    ok: 'The picture looks good.',
    'decode-failed': 'Take a new photo. This one cannot be opened.',
    'decode-unsupported': 'Choose a JPEG or PNG photo. This file cannot be read.',
    'decode-too-large': 'Take a smaller photo. This one is too large.',
    'too-small': 'Move closer. The chart must fill the photo.',
    'low-resolution': 'Move closer if you can. The chart is small in the photo.',
    'not-a-chart': 'Photograph the whole chart, sharp, in good light. We cannot see it.',
    'form-not-supported': 'Only Creighton charts can be read for now. This one is a {form} chart.',
    'no-grid': 'Lay the chart flat, in good light, and photograph the whole page.',
    'too-dark': 'Take the photo again in better light. It is too dark.',
    'chart-cut': 'Photograph the whole chart. Part of it is outside the photo.',
    'chart-cut-side': 'Photograph the whole chart. It seems cut off {side}.',
    'columns-missing': 'Check the photo. Some columns are missing {side}.',
    'rows-missing': 'Check the photo. Some rows are missing {side}.',
    'rows-covered': 'Check the photo. Some rows are covered or not visible.',
    'placement-not-proven': 'Photograph the whole chart, flat, a little closer. The days are not clear.',
    tilted: 'Keep the chart straight in the photo. It is easier to read.',
    'too-tilted': 'Photograph the chart straight. It is tilted.',
    blurred: 'Hold still and take the photo again. It looks blurred.',
    'not-checked': 'Send the photo if it looks good. It was not checked on this device.',
    retake: 'Take another photo',
    send: 'Send',
    'send-anyway': 'Send anyway'
  },
  sides: { left: 'on the left', right: 'on the right', top: 'at the top', bottom: 'at the bottom' }
} satisfies Messages;

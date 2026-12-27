// The beta script's S2 (the opening), from docs/superpowers/specs/2026-12-01-beta-build-script.md. The script is the
// source: every string here is copied from it exactly (beta roadmap rule: quote, never reword). A line missing from it
// is added to the script first, marked `(added by spine)`. Pure data, and the one filler the opening's lines need.

import { tr } from '../../core/i18n';
import { testLabel } from '../book';

/** S2: the opening's lines by script id. `{n}` is the test number, `{p}` a pause. */
export const S2 = {
  'open.black': 'Test #{n} started.',
  'open.wake': '…OK.{p} Bot, get up.',
  'open.moved': 'Good. It moves.',
  'open.moved_late': "There we go.{p} Thought I'd have to restart it.",
  'open.people': "The bot went to meet the neighbours.{p} I've been meaning to do that myself. Since March.",
  'open.button': "The bot went to see about a button.{p} I'd have gone too.",
  'open.board_hint': "There's a list on the board.{p} The bot could do the list. Or something more interesting.",
  'open.backtowork': 'Back to work.',
  'open.idle2': 'Again?',
  'open.idle3': "Fine. I'm writing it down.",
  'open.dusk1': "OK. I'm home. Let me read the log…",
  'open.build1': "First build. Let's see if it breaks.",
} as const;

export type S2Id = keyof typeof S2;

/**
 * A script line as it is shown: `{n}` as the test number (`001`), each `{p}` (a pause, for the typed captions of a
 * later stage) as a space.
 */
export function spoken(text: string, test: number): string {
  return tr(text).replace(/\{n\}/g, testLabel(test)).replace(/\{p2?\}/g, ' ').replace(/\s+/g, ' ').trim();
}

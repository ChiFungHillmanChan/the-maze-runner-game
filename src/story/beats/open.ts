import { hasFlag, setFlag } from '../../people/state';
import type { Beat, StoryCtx, StoryCue } from '../beat';
import { S2, spoken } from '../script/s2';
import { NEXT_LINE } from '../script/s6';
import type { StorySave } from '../state';

// The beta's opening (beta spec §16; script S2, S6.1; beta stage 01). A New Game opens on black, `Test #{n} started.`
// (Game's opening black, main.ts's caption), then you wake on day 1 at 12:00 and the dev says open.wake. A run that
// comes after an ending wakes to the dev's first line for it instead (S6.1), set on its save by game/carry: No Response's
// says open.idle2, then open.idle3. Day 1's clock waits for your first input (game/testStart). The old opening (Found,
// Rook's talk, the tour) is no longer registered.

/** Flag: this run's first waking has been said (set on day 1; a save from it keeps it). */
export const WOKE = 'open.woke';

/**
 * The line a waking says, its test number filled in: the opener's (S6.1) when the save has one, No Response's by how
 * often this test reached it (the first time it wakes as a New Game does), else open.wake. Null when a waking past
 * day 1 has nothing to answer.
 */
export function wakeLine(story: StorySave, firstWaking: boolean): string | null {
  const o = story.opener;
  if (o === 'idle') return spoken(story.idles >= 3 ? S2['open.idle3'] : story.idles === 2 ? S2['open.idle2'] : S2['open.wake'], story.test);
  const next = o === null ? undefined : NEXT_LINE[o];
  if (next !== undefined) return spoken(next, story.test);
  return firstWaking ? spoken(S2['open.wake'], story.test) : null;
}

/** The opening: on a run's first step, its waking line, once; the opener is then spent. */
export function openBeat(): Beat {
  let said = false;
  return {
    id: 'open',
    step(c: StoryCtx, _inputs, out: StoryCue[]) {
      if (said) return;
      said = true;
      const first = c.tp.day === 1 && !hasFlag(c.people, WOKE);
      const line = wakeLine(c.story, first);
      if (first) setFlag(c.people, WOKE, 1);
      c.story.opener = null;
      if (line !== null) out.push({ kind: 'say', who: null, text: line });
    },
  };
}

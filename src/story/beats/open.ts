import { hasFlag, setFlag } from '../../people/state';
import type { Beat, StoryCtx, StoryCue } from '../beat';
import { testLabel } from '../book';
import { S2, type S2Id } from '../script/s2';
import { NEXT_LINE, REPEAT_LINES } from '../script/s6';
import type { StorySave } from '../state';

// The beta's opening (beta spec §16; script S2, S6.1, S6.2; beta stages 01 and 03). A New Game opens on black, `Test #{n}
// started.` typed over it (game/devVoice opening), then you wake on day 1 at 12:00 and the dev says open.wake. A run that
// comes after an ending wakes to the dev's first line for it instead (S6.1), set on its save by game/carry, and to its
// repeat line once the book has it twice (S6.2); No Response's says open.idle2, then open.idle3. The line is the dev's:
// a `say` cue as the dev, typed in the dev's caption with its markup. Day 1's clock waits for your first input
// (game/testStart). The old opening (Found, Rook's talk, the tour) is no longer registered.

/** Flag: this run's first waking has been said (set on day 1; a save from it keeps it). */
export const WOKE = 'open.woke';

/** A waking's line: its script id (`next.<ending>`, `again.<ending>.2` or `.3` for S6), its markup, its test number. */
export interface WakeLine {
  id: string;
  text: string;
  fills: { n: string };
}

/**
 * The line a waking says: the opener's when the save has one (S6.1; S6.2's once the book holds that ending `times` times,
 * this one with them: the 2nd time's line, then the 3rd+ one), No Response's by how often this test reached it (the
 * first time it wakes as a New Game does), else open.wake. Null when a waking past day 1 has nothing to answer.
 */
export function wakeLine(story: StorySave, firstWaking: boolean, times = 1): WakeLine | null {
  const fills = { n: testLabel(story.test) };
  const o = story.opener;
  if (o === 'idle') {
    const id: S2Id = story.idles >= 3 ? 'open.idle3' : story.idles === 2 ? 'open.idle2' : 'open.wake';
    return { id, text: S2[id], fills };
  }
  if (o !== null && o !== 'late' && times >= 2) return { id: `again.${o}.${times >= 3 ? 3 : 2}`, text: REPEAT_LINES[o][times >= 3 ? 1 : 0], fills };
  const next = o === null ? undefined : NEXT_LINE[o];
  if (next !== undefined) return { id: `next.${o}`, text: next, fills };
  return firstWaking ? { id: 'open.wake', text: S2['open.wake'], fills } : null;
}

/** The opening: on a run's first step, its waking line as the dev, once; the opener is then spent. */
export function openBeat(): Beat {
  let said = false;
  return {
    id: 'open',
    step(c: StoryCtx, _inputs, out: StoryCue[]) {
      if (said) return;
      said = true;
      const first = c.tp.day === 1 && !hasFlag(c.people, WOKE);
      const o = c.story.opener;
      const line = wakeLine(c.story, first, o === null ? 1 : c.book?.[o]?.times ?? 1);
      if (first) setFlag(c.people, WOKE, 1);
      c.story.opener = null;
      if (line !== null) out.push({ kind: 'say', who: 'dev', id: line.id, text: line.text, fills: line.fills });
    },
  };
}

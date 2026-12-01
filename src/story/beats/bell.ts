import { onRoster, rosterOf } from '../../people/roster';
import type { Beat } from '../beat';
import { PHASE_START, absOf, ctOf } from '../devlog';
import { S9 } from '../script/s9';

// The bell (beta spec §7.8, S9 kit.bell): Kit rings the bell tower at 18:00, and calls it, while Kit is on the roster.
// A step that crosses 18:00 says it once; a jump over it (a sleep, a Continue) says nothing.

/** The longest step that still counts as crossing 18:00, in game seconds: a jump is not a crossing. */
const CROSS_MAX = 5;

export function bellBeat(): Beat {
  let last = -1;
  return {
    id: 'bell',
    step(c, _inputs, out) {
      const now = absOf(c.tp.day, ctOf(c.tp)), bell = absOf(c.tp.day, PHASE_START.dusk);
      const crossed = last >= 0 && last < bell && now >= bell && now - last <= CROSS_MAX;
      last = now;
      if (crossed && onRoster(rosterOf(c.people), 'kit')) out.push({ kind: 'say', who: 'kit', text: S9['kit.bell'] });
    },
  };
}

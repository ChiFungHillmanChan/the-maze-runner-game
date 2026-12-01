import { cycleSeconds } from '../../people/routine';
import type { Beat, PropView, StoryCtx, StoryCue, StoryInput, StoryUse } from '../beat';
import { LOOK_PROMPT, TWENTY_FIRST_REACH, twentyFirstSpot } from '../husks';
import { COUNT_AT, twentyFirstComes } from './count';
import { CACHE_PRIORITY } from './rescue';

// The twenty-first (spec 7, 10.3; stage 4 Decisions 7 and 8): once your own Husk's touch (ending 11) is in the book,
// and before ending 19 is, a twenty-first stands past the light at a dusk count of twenty. Looking at it is ending 19.
// It is the count's one too many: while the stolen gun is out there is no count (beats/count), and so no twenty-first.

/**
 * The twenty-first: from COUNT_AT s into dusk to its end, when twentyFirstComes holds, Sol's Husk stands at
 * twentyFirstSpot, facing the fire. Within TWENTY_FIRST_REACH it can be looked at (Use, verb "Look"), which is ending
 * 19, once a day. Never while the stolen gun is out (`gunOut`: its line is live), as the count is not said then.
 */
export function twentyFirstBeat(gunOut: () => boolean = () => false): Beat {
  /** The day the figure was last looked at. */
  let looked = 0;
  /** Whether the figure stands now: dusk, from COUNT_AT on, at a count the twenty-first comes to, with no stolen gun out. */
  const stands = (c: StoryCtx): boolean =>
    !gunOut() && c.tp.phase === 'dusk' && c.tp.t >= COUNT_AT && twentyFirstComes(c.book, c.people, c.tp.day, cycleSeconds(c.tp));
  return {
    id: 'twentyfirst',
    step(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]) {
      if (looked === c.tp.day || !inputs.some((i) => i.kind === 'use' && i.use === 'twentyfirst') || !stands(c)) return;
      looked = c.tp.day;
      out.push({ kind: 'ending', n: 19, site: { site: twentyFirstSpot() } }); // its movie is filmed at the figure's spot (stage 10)
    },
    props(c: StoryCtx): readonly PropView[] {
      if (!stands(c)) return [];
      const s = twentyFirstSpot();
      return [{ id: 'husk21', state: 'standing', x: s.x, z: s.z, yaw: s.yaw }];
    },
    uses(c: StoryCtx): readonly StoryUse[] {
      if (!stands(c)) return [];
      const s = twentyFirstSpot();
      if (Math.hypot(c.player.x - s.x, c.player.z - s.z) > TWENTY_FIRST_REACH) return [];
      return [{ use: 'twentyfirst', x: s.x, z: s.z, reach: TWENTY_FIRST_REACH, priority: CACHE_PRIORITY, prompt: LOOK_PROMPT, verb: 'Look' }];
    },
  };
}

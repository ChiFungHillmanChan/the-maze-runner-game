import { hasFlag, setFlag } from '../../people/state';
import type { Beat, StoryCtx, StoryUse } from '../beat';
import { GARDEN_SPOT } from '../deep';
import { SITE_REACH, climbSite } from '../deepSites';
import { F, remembers } from '../ids';

// Kit's route up the north wall (stage 10, ending 14): once Kit remembers, she has chalked a way up beside the north
// gate. One toast names it, and from then on it can be climbed by day. From the top the maze has the shape of a garden:
// the movie's top view is a drawn prop off the grid (GARDEN_SPOT), never the live maze. A pure step over the flags.

export const CLIMB = { prompt: "Climb Kit's route", verb: 'Climb' } as const;
export const KIT_CHALK = 'Kit has chalked a way up the north wall, beside the gate.';

/** Over a talk (0) and a keepsake's take beside it. */
const PRIORITY = 2;

const chalked = (c: StoryCtx): boolean => remembers(c.people.story.flags, 'kit');
/** The route is offered: Kit remembers, it is day, and nobody is talking. */
const open = (c: StoryCtx): boolean => chalked(c) && c.tp.phase === 'day' && c.talking === null;

export function climbBeat(): Beat {
  return {
    id: 'deep.climb',
    step(c, inputs, out) {
      if (!chalked(c)) return;
      if (!hasFlag(c.people, F.kitChalk)) {
        setFlag(c.people, F.kitChalk, c.tp.day);
        out.push({ kind: 'toast', text: KIT_CHALK });
      }
      if (!open(c) || !inputs.some((i) => i.kind === 'use' && i.use === 'climbWall')) return;
      const at = climbSite();
      if (Math.hypot(c.player.x - at.x, c.player.z - at.z) > SITE_REACH) return;
      out.push({ kind: 'ending', n: 14, site: { site: at, garden: GARDEN_SPOT } });
    },
    uses(c): readonly StoryUse[] {
      if (!open(c)) return [];
      const at = climbSite();
      return [{ use: 'climbWall', x: at.x, z: at.z, reach: SITE_REACH, priority: PRIORITY, ...CLIMB }];
    },
  };
}

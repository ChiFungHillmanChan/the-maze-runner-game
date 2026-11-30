import { hasFlag, setFlag } from '../../people/state';
import type { Beat, PropView, StoryCtx, StoryUse } from '../beat';
import { SAP_ARMED, SITE_REACH, sapSite } from '../deepSites';
import { F, remembers } from '../ids';

// Sol's sap root at the forest's edge (stage 10, ending 16): once Sol remembers, his note points to a root that weeps a
// pale sap. A taste gives a line and, for SAP_ARMED s, the choice to drink it all and forget: ending 16 is never one
// stray key press. The armed count lives only in the beat. A pure step over the flags.

export const TASTE = { prompt: 'Taste the sap', verb: 'Taste' } as const;
export const DRINK = { prompt: 'Drink it all, and forget', verb: 'Drink' } as const;
export const SOL_NOTE = "Sol's note, in his own hand: 'The root by the forest edge. Don't.'";
export const SAP_TASTE = 'Pale sap beads on the root. It smells of rain, and of nothing at all.';

const TASTE_PRIORITY = 1, DRINK_PRIORITY = 2;

const noted = (c: StoryCtx): boolean => remembers(c.people.story.flags, 'sol');
/** The root can be used: Sol remembers, it is day or dusk, and nobody is talking. */
const open = (c: StoryCtx): boolean => noted(c) && (c.tp.phase === 'day' || c.tp.phase === 'dusk') && c.talking === null;

export function sapBeat(): Beat {
  /** Seconds the drink still stands after a taste; 0 when it does not. */
  let armed = 0;
  return {
    id: 'deep.sap',
    step(c, inputs, out) {
      if (!noted(c)) {
        armed = 0;
        return;
      }
      if (!hasFlag(c.people, F.solNote)) {
        setFlag(c.people, F.solNote, c.tp.day);
        out.push({ kind: 'toast', text: SOL_NOTE });
      }
      // The count runs down before this step's taste, so a taste always leaves the whole of it.
      armed = Math.max(0, armed - c.dt);
      if (!open(c)) return;
      const at = sapSite();
      if (Math.hypot(c.player.x - at.x, c.player.z - at.z) > SITE_REACH) return;
      for (const i of inputs) {
        if (i.kind !== 'use') continue;
        if (i.use === 'tasteSap') {
          out.push({ kind: 'say', who: null, text: SAP_TASTE });
          armed = SAP_ARMED;
        } else if (i.use === 'drinkSap' && armed > 0) {
          armed = 0;
          out.push({ kind: 'ending', n: 16 });
        }
      }
    },
    uses(c): readonly StoryUse[] {
      if (!open(c)) return [];
      const at = sapSite();
      return armed > 0
        ? [{ use: 'drinkSap', x: at.x, z: at.z, reach: SITE_REACH, priority: DRINK_PRIORITY, ...DRINK }]
        : [{ use: 'tasteSap', x: at.x, z: at.z, reach: SITE_REACH, priority: TASTE_PRIORITY, ...TASTE }];
    },
    props(c): readonly PropView[] {
      if (!noted(c)) return [];
      const at = sapSite();
      return [{ id: 'sap', state: 'weeping', x: at.x, z: at.z, yaw: at.yaw }];
    },
  };
}

import { isAlive } from '../../people/lives';
import type { Beat, StageCall, StoryCtx, StoryHud, StoryUse } from '../beat';
import { endingOpen } from '../book';
import { isBelow, mouthAt } from '../burrow';
import type { DeepState } from '../deep';
import { aim, targetSlot } from '../targets';

// Hollis comes with you (stage 10, the true ending's walk): with the other nineteen endings in the book, Hollis can be
// asked to come along. He follows until the next dawn, down into the roots and up again, and the guide points at the
// way down. What happens at the heart is the burrow beat's (ending 20). Who follows lives only in the DeepState.
// Not with the stolen gun out: nobody talks to someone holding it (game/people gunToast), and Hollis comes no further.

export const ASK_HOLLIS = { prompt: 'Ask Hollis to come with you', verb: 'Ask' } as const;
export const HOLLIS_COMES = "I know the way down. I've been before.";
/** How far (m) behind you Hollis walks. */
export const FOLLOW_GAP = 1.6;

const ASK_REACH = 2;
/** Over his talk, which is 0. */
const ASK_PRIORITY = 1;
const WAY_DOWN = 'The way down';

/**
 * Hollis where he can be asked: alive, on stage and not away, with the true ending open, nobody talking, no stolen gun
 * out (`gunOut`), and not with you yet.
 */
function askable(c: StoryCtx, deep: DeepState, gunOut: boolean): { x: number; z: number } | null {
  if (gunOut || deep.withHollis || c.talking !== null || !endingOpen(c.book ?? {}, 20) || !isAlive(c.people, 'hollis')) return null;
  return c.poses.find((p) => p.id === 'hollis' && p.onStage && p.activity !== 'away') ?? null;
}

/** `gunOut`: whether the stolen gun is out (its line is live). Hollis is not asked then, and one asked before stops following. */
export function giveBackBeat(deep: DeepState, gunOut: () => boolean = () => false): Beat {
  const slot = targetSlot('giveback');
  return {
    id: 'deep.giveback',
    step(c, inputs, out) {
      for (const i of inputs) {
        if (i.kind === 'dawn') deep.withHollis = false;
        else if (i.kind === 'use' && i.use === 'askHollis') {
          const at = askable(c, deep, gunOut());
          if (!at || Math.hypot(c.player.x - at.x, c.player.z - at.z) > ASK_REACH) continue;
          deep.withHollis = true;
          out.push({ kind: 'say', who: 'hollis', text: HOLLIS_COMES });
        }
      }
      if (deep.withHollis && (gunOut() || !isAlive(c.people, 'hollis'))) deep.withHollis = false;
    },
    uses(c): readonly StoryUse[] {
      const at = askable(c, deep, gunOut());
      return at ? [{ use: 'askHollis', x: at.x, z: at.z, reach: ASK_REACH, priority: ASK_PRIORITY, ...ASK_HOLLIS }] : [];
    },
    stage(): readonly StageCall[] {
      return deep.withHollis ? [{ id: 'hollis', role: { kind: 'follow', spacing: FOLLOW_GAP } }] : [];
    },
    hud(c): Partial<StoryHud> {
      // Above, the guide points at the way down; below, the burrow's own beat has the way.
      if (!deep.withHollis || isBelow(c.player.x, c.player.z)) return {};
      const m = mouthAt(c.world);
      return { target: aim(slot, m.x, m.z, WAY_DOWN) };
    },
  };
}

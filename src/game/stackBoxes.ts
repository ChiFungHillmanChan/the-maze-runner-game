import type { WallBox } from '../core/wallBoxes';
import { stackAt, type Stack } from '../story/stacks';
import type { BoxSource } from './collision';

// The stacks' collision on the ground (beta 15c): a stack of logs (beta spec §9.2, story/stacks) stands on its cell's
// centre, and you walk round it, not through it. Its box is its logs' footprint (render/deepProps' logs are 1.1 m long,
// laid crosswise in turn), whatever its height: nobody steps over a log. On a wall top or a stack's top the story's top
// walk holds you (Game: NO_BOXES), so none of this is in the way up there; and a climb is offered from its side
// (story/stacks nearStack), where this stops you.

/** Half a stack's footprint on the ground: half a log's length. */
export const STACK_FOOT = 0.55;
/** Stacks this near a point (m) are looked at for its collision: a box's corner and the widest step. */
const NEAR = 3;

/** A stack's box on the ground. */
export function stackBox(s: Stack): WallBox {
  const at = stackAt(s);
  return { minX: at.x - STACK_FOOT, maxX: at.x + STACK_FOOT, minZ: at.z - STACK_FOOT, maxZ: at.z + STACK_FOOT, line: 'x', moving: false };
}

/** The player's collision (`live`) with the stacks near each point added; with no stacks, `live` itself. */
export function withStacks(live: BoxSource, stacks: readonly Stack[]): BoxSource {
  if (stacks.length === 0) return live;
  return (x, z) => {
    const out = live(x, z);
    let added: WallBox[] | null = null;
    for (const s of stacks) {
      const at = stackAt(s);
      if (Math.abs(at.x - x) > NEAR || Math.abs(at.z - z) > NEAR) continue;
      (added ??= [...out]).push(stackBox(s));
    }
    return added ?? out;
  };
}

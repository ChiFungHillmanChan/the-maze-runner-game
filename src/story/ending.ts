import type { NpcId } from '../people/cast';
import type { StoryCtx } from './beat';

// Who is at the fire when the council sits and when the exit's night begins (stage 6). The column and the roll call are
// the exit's own: beats/exit and story/exitStand.

/** Who is in the base (P4-X20): everyone in `poses` but those out past the gate (`away`). Sleepers are present: they wake and join. */
export function presentIds(c: Pick<StoryCtx, 'poses'>): NpcId[] {
  return c.poses.filter((p) => p.activity !== 'away').map((p) => p.id);
}

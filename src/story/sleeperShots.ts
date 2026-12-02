import type { TimePoint } from '../core/clock';
import type { NpcId } from '../people/cast';
import type { HuskOwner } from '../people/husks';
import type { Flags } from './missions';
import { burrowSight, isBelow } from './burrow';
import { bedsOf, inBed } from './cutBeds';

// The delete tool below (beta 15e, spec §10.6 and §8.4): `_cut/`'s sleepers are targets. While you are below at bed time,
// each Husk asleep in its bed (cutBeds inBed: not rescued, not deleted) with no burrow wall between it and you can be
// shot; the hit is the tool's own deletion (game/deleteTool). Pure.

export interface SleeperTarget {
  husk: number;
  owner: HuskOwner;
  x: number;
  z: number;
}

/** The sleepers a shot from (x, z) can meet now (`extra`: story.husks.extra; `flags`: the run's), in bed order. */
export function sleepersInSight(x: number, z: number, extra: readonly NpcId[], flags: Flags, tp: TimePoint): SleeperTarget[] {
  if (!isBelow(x, z)) return [];
  const out: SleeperTarget[] = [];
  for (const b of bedsOf(extra)) {
    if (inBed(b, flags, tp) && burrowSight(x, z, b.spot.x, b.spot.z)) out.push({ husk: b.husk, owner: b.owner, x: b.spot.x, z: b.spot.z });
  }
  return out;
}

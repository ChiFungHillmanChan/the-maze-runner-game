import type { TimePoint } from '../core/clock';
import { BASE_PROPS } from '../core/baseLayout';
import type { Spot } from '../people/places';
import { remyPlace, type RosterSave } from '../people/roster';
import { LIFT_OUT } from './lift';

// Remy (NPC_10, the v0.2 protagonist) restored (beta 15e): brought back from `_cut/` he takes his place on the roster by
// the reserve rules (people/roster arrive), and stands in the base by day. Where he stands. Pure.

const fire = BASE_PROPS.find((p) => p.id === 'campfire')!;
/** Metres from the campfire's centre: outside the people's ring of seats (2.6 and 3.2 m, people/places). */
const FIRE_GAP = 4.2;
/** The side of the fire he stands on: south-west of it, towards the cross paths, clear of the shelter to its east. */
const FIRE_SIDE = (3 * Math.PI) / 4;
const byFire = { x: fire.x + FIRE_GAP * Math.cos(FIRE_SIDE), z: fire.z + FIRE_GAP * Math.sin(FIRE_SIDE) };

/** On the roster: by the campfire, facing it. */
export const REMY_BY_FIRE: Readonly<Spot> = Object.freeze({ ...byFire, yaw: Math.atan2(fire.x - byFire.x, -(fire.z - byFire.z)) });
/** Waiting for the board's Cut… or Wait, or with the reserves: a step east of the lift's door, facing the yard. */
export const REMY_BY_LIFT: Readonly<Spot> = Object.freeze({ x: LIFT_OUT.x + 1.4, z: LIFT_OUT.z + 0.6, yaw: LIFT_OUT.yaw });

/** Where Remy stands now: by the fire on the roster, by the lift waiting or held in reserve; nowhere at night or before. */
export function remySpot(r: RosterSave, tp: TimePoint): Readonly<Spot> | null {
  if (tp.phase === 'night') return null;
  const place = remyPlace(r);
  return place === null ? null : place === 'slot' ? REMY_BY_FIRE : REMY_BY_LIFT;
}

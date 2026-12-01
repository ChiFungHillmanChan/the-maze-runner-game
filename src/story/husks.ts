import { BASE_PROPS, BASE_SOLIDS } from '../core/baseLayout';
import { HUSK_LOOKS, MAX_HUSKS, OWN_HUSK } from '../people/husks';
import type { Spot } from '../people/places';

// Your own Husk and the twenty-first (spec 7, 10.3; stage 4 Decisions 6 and 7). Pure: which ending a catch is, and
// where the twenty-first stands at the dusk count.

/**
 * The twenty-first's figure (the old dusk count, retired in beta stage 01): Sol is no Husk's owner in the beta, so it
 * stands as an id no Husk of a run has (past MAX_HUSKS and debug H's first).
 */
export const TWENTY_FIRST = MAX_HUSKS + 1;
/** The twenty-first wears Sol's look. */
export const TWENTY_FIRST_LOOK = HUSK_LOOKS.sol;
/** Metres from the campfire's centre: the edge of the light. */
export const TWENTY_FIRST_R = 5.5;
/** Metres from the figure within which it can be looked at. */
export const TWENTY_FIRST_REACH = 2.2;
export const LOOK_PROMPT = 'Look at the one past the light';

/** Metres a spot must stand clear of every solid box in the base. */
const CLEAR = 0.5;

/**
 * The ending a catch is: Stand-In (`double`) for your own Husk's touch while you are not sprinting; null for every other
 * catch, which is no ending but a rollback to this morning (beta spec §7.1). The beta's own Stand-In rule (the same Husk
 * a third time, S6.3) is the stage that builds it.
 */
export function catchEnding(catcher: number | null, sprinting: boolean): 'double' | null {
  return catcher === OWN_HUSK && !sprinting ? 'double' : null;
}

const FIRE = BASE_PROPS.find((p) => p.id === 'campfire')!;

let spot: Spot | null = null;

/**
 * The first of 8 bearings from due east, clockwise seen from above with north (-z) up, TWENTY_FIRST_R from the
 * campfire's BASE_PROPS centre, clear of every BASE_SOLIDS box by 0.5 m, facing the fire. The base never changes, so it is
 * worked out once.
 */
export function twentyFirstSpot(): Spot {
  if (spot) return { ...spot };
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    const x = FIRE.x + TWENTY_FIRST_R * Math.cos(a), z = FIRE.z + TWENTY_FIRST_R * Math.sin(a);
    const clear = BASE_SOLIDS.every((b) => x < b.minX - CLEAR || x > b.maxX + CLEAR || z < b.minZ - CLEAR || z > b.maxZ + CLEAR);
    if (!clear) continue;
    spot = Object.freeze({ x, z, yaw: Math.atan2(FIRE.x - x, -(FIRE.z - z)) + 0 });
    return { ...spot };
  }
  throw new Error('no spot at the edge of the light is clear of the base');
}

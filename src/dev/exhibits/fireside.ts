import { CAMPFIRE, FIRESIDE } from '../bench';
import { baseView } from './whole';

// The whole base from the fireside spot, 1.7 m up, looking at the campfire as the game's base shots do (src/dev/shots.ts:
// FIRESIDE toward CAMPFIRE, pitched down PITCH): the fire ring and its seats, the shelter, the huts beyond. See whole.ts.

/** The game shots' pitch at the fireside (shots.ts's base views), in radians: down. */
export const PITCH = -0.12;
const EYE = 1.7;
const ahead = Math.hypot(CAMPFIRE.x - FIRESIDE.x, CAMPFIRE.z - FIRESIDE.z);

export default baseView('fireside', [FIRESIDE.x, EYE, FIRESIDE.z], [CAMPFIRE.x, EYE + Math.tan(PITCH) * ahead, CAMPFIRE.z]);

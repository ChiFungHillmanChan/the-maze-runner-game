import type { NpcId } from '../people/cast';
import type { Spot } from '../people/places';
import { boxSite } from './box';

// The stolen-gun line (stage 7, spec 6.3, 7.1 and 10.3): the right password opens the box early, you take the gun, and
// Ivo blocks you. Where you and he stand. Task 5 adds the line's state and what a shot does to it. Pure.

/** Who blocks you on the line (spec 6.3). */
export const BLOCKER: NpcId = 'ivo';
/** Metres from you to Ivo at the block. */
export const BLOCK_GAP = 4;
/** Seconds with no way on before the last bullet. */
export const TRAPPED_SECONDS = 3;

/** The yaw that faces along (x, z): forward is (sin yaw, -cos yaw). `+ 0` keeps a yaw of -0 at 0. */
const yawAlong = (x: number, z: number): number => Math.atan2(x, -z) + 0;

/**
 * Where you stand with the gun: boxSite().spot turned round to face the yard. And where Ivo stands in your way:
 * BLOCK_GAP m ahead of you, facing you. Copies, made afresh.
 */
export function blockSpots(): { you: Spot; blocker: Spot } {
  const { spot } = boxSite();
  const fx = -Math.sin(spot.yaw), fz = Math.cos(spot.yaw); // your forward once turned round: away from the box
  return {
    you: { x: spot.x, z: spot.z, yaw: yawAlong(fx, fz) },
    blocker: { x: spot.x + fx * BLOCK_GAP, z: spot.z + fz * BLOCK_GAP, yaw: yawAlong(-fx, -fz) },
  };
}

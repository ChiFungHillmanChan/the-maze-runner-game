import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import type { Pt } from '../story/beat';
import { burrowBoxes, isBelow } from '../story/burrow';
import { LIFT, LIFT_SPOT } from '../story/lift';
import type { BoxSource } from './collision';

// Below the roots in the run (stage 10, spec 5.7): what Game changes while the player, or the eye that films the frame,
// is in the burrow (story/burrow isBelow). The cave is off the grid, so the maze's walls are not its walls, and it is
// always dark, so the hour above is not its light. The burrow's beat (story/beats/burrow) holds the night, refuses
// sleep and rations the lantern through the story's rules; this is only the light and the collision.

/**
 * The light below: the held night's (Decision 11), whatever the hour above. So the night's 25 m fog and 35 m far plane
 * stand, and a weak machine never draws the cave to a day's distance (Review Focus 3).
 */
export const BELOW_LIGHT: TimePoint = Object.freeze({ day: 1, phase: 'night', t: CONFIG.FINAL.holdAt });

/** The lowest hanging cable in render/burrow/lab. The chase keeps its usual indoor clearance beneath it. */
export const BURROW_HEADROOM = 2.58;

/** Drawn heights of the landing in render/base/yard. Ease over each lip within a footstep, leaving collision flat. */
const DECK = 0.42, CURB = 0.45, INNER = LIFT.hatch - 0.35;
export function liftDeckY(x: number, z: number): number {
  const d = Math.max(Math.abs(x - LIFT_SPOT.x), Math.abs(z - LIFT_SPOT.z));
  if (d >= LIFT.hatch + CONFIG.PLAYER.radius) return 0;
  if (d <= INNER - 0.1) return DECK;
  if (d < INNER) {
    const t = (INNER - d) / 0.1;
    return CURB + (DECK - CURB) * t * t * (3 - 2 * t);
  }
  if (d <= LIFT.hatch) return CURB;
  const t = (d - LIFT.hatch) / CONFIG.PLAYER.radius;
  return CURB * (1 - t * t * (3 - 2 * t));
}

/** The time of day to light the frame by: BELOW_LIGHT when the eye is below, else `fallback`. */
export function lightPoint(eye: Pt, fallback: TimePoint): TimePoint {
  return isBelow(eye.x, eye.z) ? BELOW_LIGHT : fallback;
}

/** The player's collision: the burrow's below, the maze's (`live`) elsewhere. */
export function stepBoxes(below: boolean, live: BoxSource): BoxSource {
  return below ? burrowBoxes : live;
}

/**
 * Whether the hand lantern is lit in a frame (beta 15c). In play, as the player has it, and never out in the grey (stage
 * 09: no hands there). While a scene films (`shot`, its camera's eye) it is held off (BG-3: it would travel with the
 * film's camera and light whatever it looks at), but where that eye is below: the cave has no light of its own, so a
 * scene filmed there (Stand-In's NPC_10's bed, Recycle Bin's beds) is lit by it at the film's eye, as the player's own
 * lantern lights it in play, or the frame is black. The player's lantern is left as it was: only its light is shown.
 */
export function lanternShown(on: boolean, shot: Pt | null, inGrey: boolean): boolean {
  if (inGrey) return false;
  return shot === null ? on : isBelow(shot.x, shot.z);
}

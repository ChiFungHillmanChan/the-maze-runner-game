import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import type { Pt } from '../story/beat';
import { burrowBoxes, isBelow } from '../story/burrow';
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

/** The time of day to light the frame by: BELOW_LIGHT when the eye is below, else `fallback`. */
export function lightPoint(eye: Pt, fallback: TimePoint): TimePoint {
  return isBelow(eye.x, eye.z) ? BELOW_LIGHT : fallback;
}

/** The player's collision: the burrow's below, the maze's (`live`) elsewhere. */
export function stepBoxes(below: boolean, live: BoxSource): BoxSource {
  return below ? burrowBoxes : live;
}

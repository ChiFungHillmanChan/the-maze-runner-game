import type * as THREE from 'three';
import { corridorFog, placeShare, type Rgb } from '../maze/pure/shade';
import type { Sky } from '../sky';

// The fog's colour by where the eye stands (stage 3 Task 15): the Sky's in the Yard, the corridor's in the maze (corridorFog:
// at a low sun the shade's cool hue, by day and by night the Sky's own), blended over PLACE_BLEND metres at the Yard's edge
// and the outer wall (placeShare). A pure function of the Sky and the place, so a hard cut, a respawn or a jump gets the
// new place's colour on its first frame, and the same place always gets the same colour (story rule 1, SR-1(a)). The fog's
// distances are the Sky's, untouched (M6). The scene writes it from the final camera, at the draw (F-1), and the sky dome
// takes it as its low haze, up to about 30°, so the fog meets the dome without a seam (SR-1(d)).

/**
 * The dome's low haze runs from the horizon to HAZE_LOW_FROM (sin 24°) in the placed colour, and turns to the Sky's own by
 * HAZE_LOW_TO (sin 34°): as high as a wall's top stands at the far plane, so the slot of sky over a corridor keeps the Sky's
 * warmth at dusk while the haze behind the walls' far tops is the fog's.
 */
export const HAZE_LOW_FROM = Math.sin((24 * Math.PI) / 180), HAZE_LOW_TO = Math.sin((34 * Math.PI) / 180);

/** corridorFog's colour, written each call: made once, so a frame makes nothing. */
const CORRIDOR: Rgb = [0, 0, 0];

/**
 * The fog's colour at (x, z) under `sky`, in linear light, written into `out` and returned: mix(sky.fogColor,
 * corridorFog(sky), placeShare(x, z)). Makes nothing.
 */
export function placedFog(sky: Sky, x: number, z: number, out: THREE.Color): THREE.Color {
  out.setHex(sky.fogColor);
  const u = placeShare(x, z);
  if (u <= 0) return out;
  corridorFog(sky, CORRIDOR);
  out.r += (CORRIDOR[0] - out.r) * u;
  out.g += (CORRIDOR[1] - out.g) * u;
  out.b += (CORRIDOR[2] - out.b) * u;
  return out;
}

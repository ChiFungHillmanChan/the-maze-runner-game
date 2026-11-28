import type * as THREE from 'three';
import { CONFIG } from '../../config';
import { cellCenter, cellIdx, edgeBetween, edgeCells } from '../../core/grid';
import { corridorFog, placeShare, type Rgb } from '../maze/pure/shade';
import type { Sky } from '../sky';

// The fog's colour by where the eye stands (stage 3 Task 15): the Sky's in the Yard, the corridor's in the maze (corridorFog:
// at a low sun the shade's cool hue, by day and by night the Sky's own), blended over PLACE_BLEND metres at the Yard's edge
// and the outer wall (placeShare). A pure function of the Sky and the place, so a hard cut, a respawn or a jump gets the
// new place's colour on its first frame, and the same place always gets the same colour (story rule 1, SR-1(a)). The fog's
// distances are the Sky's, untouched (M6). The scene writes it from the final camera, at the draw (F-1), and the sky dome
// takes it as its low haze, up to about 30°, so the fog meets the dome without a seam (SR-1(d)).
//
// Near the Yard's gates the corridor's share is held off (placedShare): one fog colour serves the whole view, so an eye
// in a gate's corridor, looking back, would see the warm Yard through the doorway in the corridor's cool haze. Within
// GATE_NEAR of a gate the fog stays the Sky's; the hold ramps away by GATE_FAR, with no step (SR-1(a)); from GATE_FAR
// on, the share is placeShare's, as before. Only the Yard's four gates: not the sealed block's core door or its exit.

/**
 * The dome's low haze runs from the horizon to HAZE_LOW_FROM (sin 24°) in the placed colour, and turns to the Sky's own by
 * HAZE_LOW_TO (sin 34°): as high as a wall's top stands at the far plane, so the slot of sky over a corridor keeps the Sky's
 * warmth at dusk while the haze behind the walls' far tops is the fog's.
 */
export const HAZE_LOW_FROM = Math.sin((24 * Math.PI) / 180), HAZE_LOW_TO = Math.sin((34 * Math.PI) / 180);

/**
 * The gate's hold, in metres from a Yard gate's middle: the placed share is 0, the Sky's fog, to GATE_NEAR (3 cells of
 * CONFIG.CELL, gate-dusk's spot: the doorway reads warm from there), and ramps linearly to placeShare's by GATE_FAR
 * (about 5 cells). The ramp is 9 m, not 8: at 8 m the colour steps by a just-visible display level per 0.1 m at its far
 * end at the worst low sun (1.03 levels; 9 m, 0.91), where the colour is darkest and sRGB is steepest. Tuned from the
 * pictures: the walk-in test in placedFog.test.ts keeps any tuning under one level.
 */
export const GATE_NEAR = 12, GATE_FAR = 21;

/**
 * The Yard's four gates: the middle of each gate's edge, in world metres. The edges are mazeGen's gateEdges (the Yard's
 * edge cell at the middle of each side and the maze cell beyond it; the same rule as people/places' GATE_CELLS), from
 * CONFIG's Yard and the grid: the same whatever the seed. Made once.
 */
const YARD_MID = (CONFIG.YARD_MIN + CONFIG.YARD_MAX) / 2;
function gateMiddle(a: number, b: number): Readonly<{ x: number; z: number }> {
  const [p, q] = edgeCells(edgeBetween(a, b)).map(cellCenter);
  return Object.freeze({ x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 });
}
export const YARD_GATES: readonly Readonly<{ x: number; z: number }>[] = Object.freeze([
  gateMiddle(cellIdx(YARD_MID, CONFIG.YARD_MIN), cellIdx(YARD_MID, CONFIG.YARD_MIN - 1)),
  gateMiddle(cellIdx(CONFIG.YARD_MAX, YARD_MID), cellIdx(CONFIG.YARD_MAX + 1, YARD_MID)),
  gateMiddle(cellIdx(YARD_MID, CONFIG.YARD_MAX), cellIdx(YARD_MID, CONFIG.YARD_MAX + 1)),
  gateMiddle(cellIdx(CONFIG.YARD_MIN, YARD_MID), cellIdx(CONFIG.YARD_MIN - 1, YARD_MID)),
]);

/**
 * The corridor's share of the fog at (x, z): placeShare, held off near a Yard gate by the distance r to the nearest
 * gate's middle, (r − GATE_NEAR) / (GATE_FAR − GATE_NEAR), clamped. The smaller of two continuous ramps, so continuous.
 * Pure; makes nothing.
 */
export function placedShare(x: number, z: number): number {
  const u = placeShare(x, z);
  if (u <= 0) return 0;
  let r2 = Infinity;
  for (let i = 0; i < YARD_GATES.length; i++) {
    const dx = x - YARD_GATES[i].x, dz = z - YARD_GATES[i].z, d2 = dx * dx + dz * dz;
    if (d2 < r2) r2 = d2;
  }
  const cap = (Math.sqrt(r2) - GATE_NEAR) / (GATE_FAR - GATE_NEAR);
  return cap >= u ? u : cap <= 0 ? 0 : cap;
}

/** corridorFog's colour, written each call: made once, so a frame makes nothing. */
const CORRIDOR: Rgb = [0, 0, 0];

/**
 * The fog's colour at (x, z) under `sky`, in linear light, written into `out` and returned: mix(sky.fogColor,
 * corridorFog(sky), placedShare(x, z)). Makes nothing.
 */
export function placedFog(sky: Sky, x: number, z: number, out: THREE.Color): THREE.Color {
  out.setHex(sky.fogColor);
  const u = placedShare(x, z);
  if (u <= 0) return out;
  corridorFog(sky, CORRIDOR);
  out.r += (CORRIDOR[0] - out.r) * u;
  out.g += (CORRIDOR[1] - out.g) * u;
  out.b += (CORRIDOR[2] - out.b) * u;
  return out;
}

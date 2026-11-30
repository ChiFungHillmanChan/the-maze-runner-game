import { CONFIG } from '../config';
import { BASE_SOLIDS } from '../core/baseLayout';
import { placeSpot, type Spot } from '../people/places';
import { gateLines, insideGate } from './sites';

// The deep's two fixed places in the base (stage 10): Kit's chalked route up the north wall (ending 14) and the sap
// root at the forest's edge (ending 16). The same in every world, so nothing about seeds or saves changes. Pure.

/** How near (m) either place is used from. */
export const SITE_REACH = 1.6;
/** Seconds a taste of the sap leaves "Drink it all" standing: ending 16 is never one stray key press. */
export const SAP_ARMED = 15;

/** Kit's route stands this far (m) into the yard from the north wall's line. */
const CLIMB_IN = 1.2;
/** The root is this far (m) along the forest edge's facing, then on in steps until it is clear of every trunk. */
const SAP_ALONG = 2, SAP_STEP = 0.5, SAP_CLEAR = 0.5, SAP_TRIES = 40;

/** Kit's route: one cell east of the north gate's opening, 1.2 m into the yard, facing the north wall. */
export function climbSite(): Spot {
  const o = insideGate(gateLines()[0], 0);
  return { x: o.x + CONFIG.CELL, z: o.z + CLIMB_IN, yaw: 0 };
}

/** Whether (x, z) is `by` m or more from every solid of the base. */
const clearOf = (x: number, z: number, by: number): boolean =>
  BASE_SOLIDS.every((b) => Math.hypot(Math.max(b.minX - x, 0, x - b.maxX), Math.max(b.minZ - z, 0, z - b.maxZ)) >= by);

let sap: Spot | null = null;

/** The sap root: placeSpot('forestEdge', 0), 2 m along its facing, or further in 0.5 m steps until 0.5 m clear of BASE_SOLIDS. */
export function sapSite(): Spot {
  if (!sap) {
    const s = placeSpot('forestEdge', 0), dx = Math.sin(s.yaw), dz = -Math.cos(s.yaw);
    sap = { x: s.x + dx * SAP_ALONG, z: s.z + dz * SAP_ALONG, yaw: s.yaw };
    for (let i = 0; i < SAP_TRIES; i++) {
      const d = SAP_ALONG + i * SAP_STEP, x = s.x + dx * d, z = s.z + dz * d;
      if (!clearOf(x, z, SAP_CLEAR)) continue;
      sap = { x, z, yaw: s.yaw };
      break;
    }
  }
  return { x: sap.x, z: sap.z, yaw: sap.yaw };
}

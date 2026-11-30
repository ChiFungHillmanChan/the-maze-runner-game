import { CONFIG } from '../config';
import { BASE_SOLIDS, PINE_REACH, TREES, treeKind } from '../core/baseLayout';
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
/**
 * The root is this far (m) along the forest's edge from its first spot, to one side then the other, then on in steps
 * until it stands in the open: SAP_CLEAR m clear of every solid, SAP_OPEN m out from under every pine's boughs (it is
 * 1.1 m across), and the SAP_FROM m you come to it from, out of the trees, under none (BG-1).
 */
const SAP_ALONG = 2, SAP_STEP = 0.5, SAP_CLEAR = 0.5, SAP_TRIES = 40, SAP_OPEN = 1, SAP_FROM = 3;

/** Kit's route: one cell east of the north gate's opening, 1.2 m into the yard, facing the north wall. */
export function climbSite(): Spot {
  const o = insideGate(gateLines()[0], 0);
  return { x: o.x + CONFIG.CELL, z: o.z + CLIMB_IN, yaw: 0 };
}

/** Whether (x, z) is `by` m or more from every solid of the base. */
const clearOf = (x: number, z: number, by: number): boolean =>
  BASE_SOLIDS.every((b) => Math.hypot(Math.max(b.minX - x, 0, x - b.maxX), Math.max(b.minZ - z, 0, z - b.maxZ)) >= by);

/** How far (x, z) is out from under the nearest pine's boughs: under 0 is under them. A broadleaf's leaves are overhead. */
const boughs = (x: number, z: number): number =>
  TREES.reduce((least, t, i) => (treeKind(i) === 'pine' ? Math.min(least, Math.hypot(t.x - x, t.z - z) - PINE_REACH * t.r) : least), Infinity);

/** Whether (x, z) is in the open: SAP_CLEAR m clear of every solid, and `out` m out from under every pine's boughs. */
const inOpen = (x: number, z: number, out: number): boolean => clearOf(x, z, SAP_CLEAR) && boughs(x, z) >= out;

let sap: Spot | null = null;

/**
 * The sap root: on the forest edge's own line, the nearest place to placeSpot('forestEdge', 0) from 2 m off (first
 * towards its right hand, as it faces the trees), in 0.5 m steps, that stands in the open with the way to it open. It
 * faces the trees as that spot does. With no such place it stands 2 m along, as near the spot as it can.
 */
export function sapSite(): Spot {
  if (!sap) {
    const s = placeSpot('forestEdge', 0), ax = Math.cos(s.yaw), az = Math.sin(s.yaw), bx = -Math.sin(s.yaw), bz = Math.cos(s.yaw);
    /** The way to (x, z) from SAP_FROM m behind it, out of the trees: open at every quarter metre. */
    const wayOpen = (x: number, z: number): boolean => {
      for (let back = SAP_STEP / 2; back <= SAP_FROM; back += SAP_STEP / 2) if (!inOpen(x + bx * back, z + bz * back, 0)) return false;
      return true;
    };
    sap = { x: s.x + ax * SAP_ALONG, z: s.z + az * SAP_ALONG, yaw: s.yaw };
    search: for (let i = 0; i < SAP_TRIES; i++) {
      for (const side of [1, -1]) {
        const d = side * (SAP_ALONG + i * SAP_STEP), x = s.x + ax * d, z = s.z + az * d;
        if (!inOpen(x, z, SAP_OPEN) || !wayOpen(x, z)) continue;
        sap = { x, z, yaw: s.yaw };
        break search;
      }
    }
  }
  return { x: sap.x, z: sap.z, yaw: sap.yaw };
}

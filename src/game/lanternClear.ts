import { CONFIG } from '../config';
import { segmentEntry, type WallBox } from '../core/wallBoxes';

// The lantern held back from the wall you face (fix/lantern-near-wall). The lantern is a point light with the physical
// inverse-square falloff, so a wall a hand's breadth in front of it took ~70 times the light it takes at 3 m and the
// tone map turned it white: first person a step from a wall, or climbing one, the screen went white; third person a white
// blot hung round you. Now, with a wall ahead nearer than CONFIG.LANTERN_NEAR, the light (not what you see of the lantern)
// slides back toward you along the way you face, as far as the room behind allows, and what that cannot make up is taken
// off its strength (the same inverse square), so the wall ahead is lit as from LANTERN_NEAR, warm and not white. The walls
// beside you, and everything with no wall close ahead, are lit as before: the light is where the lantern is. Pure.

export interface Pt3 {
  x: number;
  y: number;
  z: number;
}

/** Metres the slid light keeps from a wall behind it. */
export const BACK_MARGIN = 0.3;

/** Where the light goes and its strength's share (1 is the lantern's own). */
export interface LanternHeld extends Pt3 {
  scale: number;
}

/**
 * The share of the ground segment a→b before it first meets a box (grown by `grow`; furniture passed over), 1 for none.
 * A box `a` already stands within `grow` of stops it only when the segment heads into it: the wall a slide back leaves,
 * or one alongside, does not.
 */
function firstHit(ax: number, az: number, bx: number, bz: number, boxes: readonly WallBox[], grow: number): number {
  let hit = 1;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i]!;
    if (b.furniture) continue;
    let u = segmentEntry(ax, az, bx, bz, b, grow);
    if (u === 0 && grow > 0) {
      const qx = ax < b.minX ? b.minX : ax > b.maxX ? b.maxX : ax, qz = az < b.minZ ? b.minZ : az > b.maxZ ? b.maxZ : az;
      if ((qx - ax) * (bx - ax) + (qz - az) * (bz - az) <= 1e-9) u = 1; // not heading into it
    }
    if (u < hit) hit = u;
  }
  return hit;
}

/**
 * The lantern's light at `at`, facing the ground direction (dirX, dirZ) (unit length; the camera's): with a wall ahead
 * nearer than `near`, slid back along that direction toward the eye until `near` from it, as far as BACK_MARGIN short of
 * any wall behind, and its strength scaled by (reach / near)^2 for what the slide could not make up. Written to `out`.
 * With no wall that near ahead, or above the walls (on a wall's top), it is `at` exactly, at full strength.
 */
export function holdBack(at: Readonly<Pt3>, dirX: number, dirZ: number, boxes: readonly WallBox[], near: number, out: LanternHeld): LanternHeld {
  out.x = at.x;
  out.y = at.y;
  out.z = at.z;
  out.scale = 1;
  if (at.y >= CONFIG.WALL_H || boxes.length === 0) return out;
  const ahead = firstHit(at.x, at.z, at.x + dirX * near, at.z + dirZ * near, boxes, 0) * near;
  if (ahead >= near) return out;
  let back = near - ahead;
  const behind = firstHit(at.x, at.z, at.x - dirX * back, at.z - dirZ * back, boxes, BACK_MARGIN);
  back *= behind;
  out.x = at.x - dirX * back;
  out.z = at.z - dirZ * back;
  const reach = ahead + back;
  if (reach < near) out.scale = reach <= 0 ? 0 : (reach / near) ** 2;
  return out;
}

/**
 * Approximate a hooded lamp without another light or shadow pass. In open space, bias the effective
 * source down the path, reducing spill on the carrier. Ease to the actual hand before the wall guard
 * takes over. A sweep with a margin also prevents crossing a jamb at a grazing angle.
 */
export function castLantern(at: Readonly<Pt3>, dirX: number, dirZ: number, boxes: readonly WallBox[], out: LanternHeld): LanternHeld {
  const near = CONFIG.LANTERN_NEAR, range = near + 2;
  const room = firstHit(at.x, at.z, at.x + dirX * range, at.z + dirZ * range, boxes, BACK_MARGIN) * range;
  const u = Math.max(0, Math.min(1, (room - near - 0.2) / 1.5));
  if (!u) return holdBack(at, dirX, dirZ, boxes, near, out);
  const weight = u * u * (3 - 2 * u);
  out.x = at.x + dirX * 1.18 * weight;
  out.z = at.z + dirZ * 1.18 * weight;
  out.y = at.y - 0.12 * weight;
  out.scale = 1 - 0.46 * weight;
  return out;
}

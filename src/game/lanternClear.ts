import { CONFIG } from '../config';
import { segmentEntry, type WallBox } from '../core/wallBoxes';

// The lantern held back from the wall you face (fix/lantern-near-wall). The lantern is a point light with the physical
// inverse-square falloff, so a wall a hand's breadth in front of it took ~70 times the light it takes at 3 m and the
// tone map turned it white: first person a step from a wall, or climbing one, the screen went white; third person a white
// blot hung round you. Now, with a wall ahead nearer than CONFIG.LANTERN_NEAR, the light (not what you see of the lantern)
// slides back toward you along the way you face, as far as the room behind allows, and what that cannot make up is taken
// off its strength (the same inverse square), so the wall ahead is lit as from LANTERN_NEAR, warm and not white. A wall
// beside you did the same the length of a corridor walked along its side, and in third person so did your own back, the
// light a hand's breadth from it (two of two blind players, round 6): the light stands LANTERN_SIDE off every wall it can
// see in either view, and in third person goes over your head sooner than through you. With no wall close, it is where
// the lantern is. Pure.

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

const smooth = (u: number): number => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

/**
 * Moves the light along the ground until it is `clear` m from every wall, or halfway between two that stand closer, and
 * returns how far from the nearest it ends (`clear` at most). With a facing (`dirX`, `dirZ`; 0, 0 for none) only the walls
 * beside it count: the ones ahead and behind are holdBack's. Furniture is passed over.
 */
function standOff(out: Pt3, dirX: number, dirZ: number, boxes: readonly WallBox[], clear: number): number {
  for (let pass = 0; ; pass++) {
    let d = clear, nx = 0, nz = 0;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i]!;
      if (b.furniture) continue;
      const dx = out.x - Math.min(b.maxX, Math.max(b.minX, out.x)), dz = out.z - Math.min(b.maxZ, Math.max(b.minZ, out.z));
      const r = Math.hypot(dx, dz);
      if (r >= d || r < 1e-6 || Math.abs(dx * dirX + dz * dirZ) > r * Math.SQRT1_2) continue;
      d = r;
      nx = dx / r;
      nz = dz / r;
    }
    if (d >= clear || pass === 3) return d;
    const span = 2 * clear, across = firstHit(out.x, out.z, out.x + nx * span, out.z + nz * span, boxes, 0) * span;
    const push = Math.min(clear - d, Math.max(0, (across - d) / 2));
    out.x += nx * push;
    out.z += nz * push;
  }
}

/** The inverse square's share of its strength a light `d` from a wall keeps, to light it as from `clear`. */
const share = (d: number, clear: number): number => (d >= clear ? 1 : (d / clear) ** 2);

/**
 * First person. The lantern's light at `at`, facing the ground direction (dirX, dirZ) (unit length; the camera's): first
 * LANTERN_SIDE clear of the walls beside it; then, with a wall ahead nearer than `near`, slid back along that direction
 * toward the eye until `near` from it, as far as BACK_MARGIN short of any wall behind. Its strength is scaled by the
 * inverse square for what the two moves could not make up, the lesser of them. Written to `out`. With no wall that near,
 * or above the walls (on a wall's top), it is `at` exactly, at full strength.
 */
export function holdBack(at: Readonly<Pt3>, dirX: number, dirZ: number, boxes: readonly WallBox[], near: number, out: LanternHeld): LanternHeld {
  out.x = at.x;
  out.y = at.y;
  out.z = at.z;
  out.scale = 1;
  if (at.y >= CONFIG.WALL_H || boxes.length === 0) return out;
  const side = share(standOff(out, dirX, dirZ, boxes, CONFIG.LANTERN_SIDE), CONFIG.LANTERN_SIDE);
  const { x, z } = out;
  const ahead = firstHit(x, z, x + dirX * near, z + dirZ * near, boxes, 0) * near;
  let reach = near;
  if (ahead < near) {
    let back = near - ahead;
    back *= firstHit(x, z, x - dirX * back, z - dirZ * back, boxes, BACK_MARGIN);
    out.x = x - dirX * back;
    out.z = z - dirZ * back;
    reach = Math.max(0, ahead + back);
  }
  out.scale = Math.min(side, share(reach, near));
  return out;
}

/** Third person: how far down the path the light is thrown (m), its strength there, and, close to a wall ahead, the one that lights it as from LANTERN_NEAR. */
const THROW = 1.18, STRENGTH = 0.54, STRENGTH_CLOSE = (CONFIG.LANTERN_SIDE / CONFIG.LANTERN_NEAR) ** 2;
/** How far the light rises (m) to pass over you, begun at BODY_FAR from your middle along the ground, all of it at BODY_NEAR. */
const RISE = 1.4, BODY_FAR = 1.1, BODY_NEAR = 0.5;

/**
 * Third person: a hooded lamp, approximated without another light or shadow pass. In open space the light is thrown down
 * the path, reducing spill on `body`, whose hand `at` is. A wall ahead shortens the throw and the strength; every wall is
 * stood off by LANTERN_SIDE; and where that brings the light to the body it goes over the head, no higher than `roof`.
 */
export function castLantern(at: Readonly<Pt3>, dirX: number, dirZ: number, boxes: readonly WallBox[], out: LanternHeld, body: Readonly<{ x: number; z: number }>, roof = Infinity): LanternHeld {
  const side = CONFIG.LANTERN_SIDE, reach = THROW + side, walled = at.y < CONFIG.WALL_H;
  const room = walled ? firstHit(at.x, at.z, at.x + dirX * reach, at.z + dirZ * reach, boxes, 0) * reach : reach;
  const ahead = Math.max(0, room - side);
  out.x = at.x + dirX * ahead;
  out.z = at.z + dirZ * ahead;
  out.y = at.y - 0.12;
  out.scale = STRENGTH_CLOSE + (STRENGTH - STRENGTH_CLOSE) * smooth(ahead / THROW);
  if (walled) out.scale *= share(standOff(out, 0, 0, boxes, side), side);
  const near = Math.hypot(out.x - body.x, out.z - body.z);
  out.y = Math.max(out.y, Math.min(roof, out.y + RISE * smooth((BODY_FAR - near) / (BODY_FAR - BODY_NEAR))));
  return out;
}

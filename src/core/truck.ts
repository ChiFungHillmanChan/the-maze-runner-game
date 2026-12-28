import { CONFIG } from '../config';
import { DIRS, type Dir } from './grid';

// The old truck (stage 9): her shape and her places in the base, the lesson's posts, the four gate mouths, and the
// numbers the gate trap is made of. Pure: the run (game/truck) and the drawing (render/truck) read it.

/** Where she stands. Yaw 0 faces -z; forward is (sin yaw, -cos yaw), right is (cos yaw, sin yaw). */
export interface TruckPose {
  x: number;
  z: number;
  yaw: number;
}

/**
 * What a use of the truck does: drive her yourself, ride beside Lio, take the lesson, get out, or only look; and on a
 * wreck day, load the wreck's crates onto her or set them down at the store (SP-7).
 */
export type TruckAct = 'drive' | 'ride' | 'lesson' | 'out' | 'look' | 'broken' | 'load' | 'unload';
export type Seat = 'driver' | 'passenger';

/** Half her length: the nose is at +3.0 along. */
export const HALF_L = 3.0;
/** Half her width. */
export const HALF_W = 1.4;
/** Where the cab meets the bed, along. */
export const TRUCK_JOIN = 0.8;
export const SEAT_ALONG = 1.4;
/** The driver sits at -0.5 (left), the passenger at +0.5. */
export const SEAT_SIDE = 0.5;
/** Where you are set down, either side. */
export const DOOR_SIDE = 2.0;
/** The cab's use reach. */
export const TRUCK_REACH = 3.0;
/** Her bay by the workshop. */
export const TRUCK_HOME: Readonly<TruckPose> = Object.freeze({ x: -32, z: 44, yaw: 0 });

/** The point `along` her forward and `side` to her right of her centre. */
export function truckPoint(p: TruckPose, along: number, side = 0): { x: number; z: number } {
  const fx = Math.sin(p.yaw), fz = -Math.cos(p.yaw), rx = Math.cos(p.yaw), rz = Math.sin(p.yaw);
  return { x: p.x + fx * along + rx * side, z: p.z + fz * along + rz * side };
}

type Pt = { x: number; z: number };

/** Her four corners: front-left, front-right, rear-right, rear-left. */
export function truckCorners(p: TruckPose): [Pt, Pt, Pt, Pt] {
  return [truckPoint(p, HALF_L, -HALF_W), truckPoint(p, HALF_L, HALF_W), truckPoint(p, -HALF_L, HALF_W), truckPoint(p, -HALF_L, -HALF_W)];
}

export const seatOf = (p: TruckPose, s: Seat): Pt => truckPoint(p, SEAT_ALONG, s === 'driver' ? -SEAT_SIDE : SEAT_SIDE);
export const doorSpot = (p: TruckPose, s: Seat): Pt => truckPoint(p, SEAT_ALONG, s === 'driver' ? -DOOR_SIDE : DOOR_SIDE);

/** Her open bonnet, where the parts are fitted. */
export const FIT_POINT: Readonly<Pt> = Object.freeze(truckPoint(TRUCK_HOME, 3.6));

/** The lesson's three posts, rounded in this order. */
export const LESSON_POSTS: readonly Pt[] = Object.freeze([
  Object.freeze({ x: 0, z: 30 }), Object.freeze({ x: 30, z: 0 }), Object.freeze({ x: 0, z: -30 }),
]);
export const POST_REACH = 5;
export const BAY_REACH = 3.5;
export const BAY_STOP = 0.3;

/** The base's edge, at the outer walls' centre line: half of its 35 cells. */
export const YARD_EDGE: number = (CONFIG.CELL * (CONFIG.YARD_MAX - CONFIG.YARD_MIN + 1)) / 2;
export const outOfYard = (x: number, z: number): boolean => Math.abs(x) > YARD_EDGE || Math.abs(z) > YARD_EDGE;

/** A gate's mouth on the base's edge: (ox, oz) points out of the base, and yaw faces out. */
export interface GateMouth {
  x: number;
  z: number;
  ox: number;
  oz: number;
  yaw: number;
}

export const GATE_MOUTHS: Readonly<Record<Dir, GateMouth>> = Object.freeze({
  N: Object.freeze({ x: 0, z: -YARD_EDGE, ox: 0, oz: -1, yaw: 0 }),
  E: Object.freeze({ x: YARD_EDGE, z: 0, ox: 1, oz: 0, yaw: Math.PI / 2 }),
  S: Object.freeze({ x: 0, z: YARD_EDGE, ox: 0, oz: 1, yaw: Math.PI }),
  W: Object.freeze({ x: -YARD_EDGE, z: 0, ox: -1, oz: 0, yaw: -Math.PI / 2 }),
});

/** The gate whose mouth is nearest (x, z). */
export function nearestGate(x: number, z: number): Dir {
  let best: Dir = DIRS[0], bestD = Infinity;
  for (const d of DIRS) {
    const g = GATE_MOUTHS[d], dist = Math.hypot(g.x - x, g.z - z);
    if (dist < bestD) { best = d; bestD = dist; }
  }
  return best;
}

/** A jammed truck's centre, this far inside the mouth: her cab in the maze cell, her bed in the base. */
export const JAM_IN = 0.8;
/** Where you stand after the jam, this far outside the mouth. */
export const SHUT_OUT_OUT = 3.0;

/** Into (-π, π]. */
export function wrapAngle(a: number): number {
  let r = a % (2 * Math.PI);
  if (r <= -Math.PI) r += 2 * Math.PI;
  else if (r > Math.PI) r -= 2 * Math.PI;
  return r;
}

/** Her pose wedged in gate `g`, facing out: the point where the cab meets the bed sits on the mouth. */
export function jamPose(g: Dir): TruckPose {
  const m = GATE_MOUTHS[g];
  return { x: m.x - m.ox * JAM_IN, z: m.z - m.oz * JAM_IN, yaw: m.yaw };
}

/** Where you stand once she jams in gate `g`: outside the mouth, facing her. */
export function shutOutSpot(g: Dir): TruckPose {
  const m = GATE_MOUTHS[g];
  return { x: m.x + m.ox * SHUT_OUT_OUT, z: m.z + m.oz * SHUT_OUT_OUT, yaw: wrapAngle(m.yaw + Math.PI) };
}

/** Gate `g`'s outer point: the mouth, 2 m out. The night lure calls the Husks there. */
export function gateOuter(g: Dir): Pt {
  const m = GATE_MOUTHS[g];
  return { x: m.x + m.ox * 2, z: m.z + m.oz * 2 };
}

/** The numbers of driving, Lio's driving, the ram, the lure and the gate trap. */
export const TRUCK_RULES = {
  /** Barred and outside at night, from this many seconds in, you die (ending 10). */
  shutOutAt: 20,
  lureEvery: 6,
  lureRadius: 60,
  /** Lio takes the wheel only within this many metres of her centre. */
  lioReach: 25,
  /** Lio brakes when the point this far ahead of the nose is outside the base. */
  lioLook: 8,
  ramSpeed: 2.5,
  ramLead: 1.6,
  ramR: 1.6,
  /** At the gates' closing, a truck within this many metres of a mouth is dragged back to her bay. */
  gateClear: 8,
  personGrow: 0.4,
  /** A player more than this far from the seat at a step's start has been moved: the drive ends. */
  jumpEnds: 2,
  lioSpeed: 5,
  lioReverse: 2,
} as const;

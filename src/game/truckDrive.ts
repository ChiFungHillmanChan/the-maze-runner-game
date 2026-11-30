import { HALF_L, HALF_W, truckPoint, wrapAngle, type TruckPose } from '../core/truck';
import type { StoryCam } from '../render/scene';
import type { BoxSource, WallBox } from './collision';

// The truck's driving maths (stage 9): speed and steering, her rectangle pushed out of the wall boxes, the player
// pushed out of her, and the chase camera. No three: the run (game/truck) steps it and Game films from chaseCam.

/** render/scene's VIEW_FOV, kept here so this file loads no three (the test holds the two equal). */
const VIEW_FOV = 70;

export interface TruckState extends TruckPose {
  /** m/s along her forward; negative is reversing. */
  speed: number;
}

/** Each -1..1; steer > 0 turns right (yaw grows). */
export interface DriveInput {
  throttle: number;
  steer: number;
}

export const DRIVE = { max: 7, reverse: 3, accel: 3, brake: 8, coast: 2, wheelbase: 3.6, steer: 0.6, substep: 0.25 } as const;

/** Her speed after `dt` s of `throttle`: braking stops at 0, then it goes toward throttle × max (or × reverse). */
export function nextSpeed(speed: number, throttle: number, dt: number): number {
  if (throttle > 0) {
    if (speed < 0) return Math.min(0, speed + DRIVE.brake * dt);
    const target = throttle * DRIVE.max;
    return speed < target ? Math.min(target, speed + DRIVE.accel * dt) : Math.max(target, speed - DRIVE.coast * dt);
  }
  if (throttle < 0) {
    if (speed > 0) return Math.max(0, speed - DRIVE.brake * dt);
    const target = throttle * DRIVE.reverse;
    return speed > target ? Math.max(target, speed - DRIVE.accel * dt) : Math.min(target, speed + DRIVE.coast * dt);
  }
  return speed > 0 ? Math.max(0, speed - DRIVE.coast * dt) : Math.min(0, speed + DRIVE.coast * dt);
}

/** Radians a second: speed / wheelbase × tan(steer × DRIVE.steer). */
export function yawRate(speed: number, steer: number): number {
  return (speed / DRIVE.wheelbase) * Math.tan(steer * DRIVE.steer);
}

/** Overlaps at or under this are touching, not overlapping. */
const TOUCH = 1e-9;

/**
 * The smallest overlap of her rectangle and `b` over the four axes (hers and the box's), and the push that clears it.
 * A depth at or under 0 means they are apart.
 */
function sat(p: TruckPose, b: WallBox): { depth: number; x: number; z: number } {
  const fx = Math.sin(p.yaw), fz = -Math.cos(p.yaw), rx = Math.cos(p.yaw), rz = Math.sin(p.yaw);
  const bx = (b.minX + b.maxX) / 2, bz = (b.minZ + b.maxZ) / 2;
  const hx = (b.maxX - b.minX) / 2, hz = (b.maxZ - b.minZ) / 2;
  let depth = Infinity, px = 0, pz = 0;
  const axes: readonly (readonly [number, number])[] = [[fx, fz], [rx, rz], [1, 0], [0, 1]];
  for (const [ax, az] of axes) {
    const tc = p.x * ax + p.z * az, tr = HALF_L * Math.abs(fx * ax + fz * az) + HALF_W * Math.abs(rx * ax + rz * az);
    const bc = bx * ax + bz * az, br = hx * Math.abs(ax) + hz * Math.abs(az);
    const down = tc + tr - (bc - br); // moving her by -axis this far clears it
    const up = bc + br - (tc - tr); // moving her by +axis this far clears it
    const d = Math.min(down, up);
    if (d <= 0) return { depth: d, x: 0, z: 0 };
    if (d < depth) {
      depth = d;
      const s = down <= up ? -d : d;
      px = ax * s;
      pz = az * s;
    }
  }
  return { depth, x: px, z: pz };
}

/** The smallest move that takes her rectangle out of `b` (the separating-axis test over her two axes and the box's two), or null when they don't overlap. */
export function rectBoxPush(p: TruckPose, b: WallBox): { x: number; z: number } | null {
  const s = sat(p, b);
  return s.depth <= TOUCH ? null : { x: s.x, z: s.z };
}

const sameBox = (a: WallBox, b: WallBox): boolean =>
  a === b || (a.minX === b.minX && a.maxX === b.maxX && a.minZ === b.minZ && a.maxZ === b.maxZ);

/** The boxes around her: `src` asked at her nose, centre and tail, each box once. */
export function truckBoxes(p: TruckPose, src: BoxSource): WallBox[] {
  const out: WallBox[] = [];
  const nose = truckPoint(p, HALF_L), tail = truckPoint(p, -HALF_L);
  for (const q of [nose, p, tail]) for (const b of src(q.x, q.z)) if (!out.some((o) => sameBox(o, b))) out.push(b);
  return out;
}

/** Whether her rectangle overlaps any of `boxes` by more than `slack` m. */
export function overlapsTruck(p: TruckPose, boxes: readonly WallBox[], slack = 0.01): boolean {
  return boxes.some((b) => sat(p, b).depth > slack);
}

/**
 * One step of driving: the speed first, then substeps of at most DRIVE.substep m, each turning then moving. After each,
 * up to three passes push her out of the walls; any push stops her (a bump), and a substep that still leaves her in a
 * wall is undone. The steps stop at the first bump.
 */
export function stepTruck(t: TruckState, input: DriveInput, dt: number, src: BoxSource): { bumped: boolean } {
  t.speed = nextSpeed(t.speed, input.throttle, dt);
  const n = Math.max(1, Math.ceil(Math.abs(t.speed * dt) / DRIVE.substep));
  const h = dt / n;
  const rate = yawRate(t.speed, input.steer);
  for (let i = 0; i < n; i++) {
    const px = t.x, pz = t.z, pyaw = t.yaw;
    t.yaw = wrapAngle(t.yaw + rate * h);
    t.x += Math.sin(t.yaw) * t.speed * h;
    t.z -= Math.cos(t.yaw) * t.speed * h;
    const boxes = truckBoxes(t, src);
    let pushed = false;
    for (let pass = 0; pass < 3; pass++) {
      let any = false;
      for (const b of boxes) {
        const d = rectBoxPush(t, b);
        if (!d) continue;
        t.x += d.x;
        t.z += d.z;
        any = true;
      }
      if (!any) break;
      pushed = true;
    }
    if (pushed) {
      t.speed = 0;
      if (overlapsTruck(t, truckBoxes(t, src))) {
        t.x = px;
        t.z = pz;
        t.yaw = pyaw;
      }
      return { bumped: true };
    }
  }
  return { bumped: false };
}

/** Into her frame: `a` along her forward, `s` to her right. */
function local(p: TruckPose, x: number, z: number): { a: number; s: number } {
  const dx = x - p.x, dz = z - p.z;
  return { a: dx * Math.sin(p.yaw) - dz * Math.cos(p.yaw), s: dx * Math.cos(p.yaw) + dz * Math.sin(p.yaw) };
}

/** A circle of radius `r` at (x, z), pushed out of her rectangle; unchanged when it is clear of her. */
export function pushOutOfTruck(p: TruckPose, x: number, z: number, r: number): { x: number; z: number } {
  const { a, s } = local(p, x, z);
  let na: number, ns: number;
  if (Math.abs(a) <= HALF_L && Math.abs(s) <= HALF_W) {
    // Inside: out by the nearer side.
    const pa = HALF_L + r - Math.abs(a), ps = HALF_W + r - Math.abs(s);
    if (pa < ps) { na = (a < 0 ? -1 : 1) * (HALF_L + r); ns = s; }
    else { na = a; ns = (s < 0 ? -1 : 1) * (HALF_W + r); }
  } else {
    const ca = Math.min(HALF_L, Math.max(-HALF_L, a)), cs = Math.min(HALF_W, Math.max(-HALF_W, s));
    const d = Math.hypot(a - ca, s - cs);
    if (d >= r) return { x, z };
    na = ca + ((a - ca) / d) * r;
    ns = cs + ((s - cs) / d) * r;
  }
  return truckPoint(p, na, ns);
}

/** Whether (x, z) lies in her rectangle grown by `grow`: all of it, or only its front (along ≥ 0) or rear (along ≤ 0) half. */
export function inTruck(p: TruckPose, x: number, z: number, grow: number, half: 'all' | 'front' | 'rear' = 'all'): boolean {
  const { a, s } = local(p, x, z);
  if (Math.abs(a) > HALF_L + grow || Math.abs(s) > HALF_W + grow) return false;
  return half === 'all' || (half === 'front' ? a >= 0 : a <= 0);
}

export const CHASE = { dist: 7.5, lookY: 1.6, base: 0.3, minElev: 0.05, maxElev: 1.2, minDist: 2.5, gap: 0.3 } as const;

/** Where the ray from (ox, oz) along unit (dx, dz) enters `b`, or Infinity when it never does at or after 0. */
function rayEnter(ox: number, oz: number, dx: number, dz: number, b: WallBox): number {
  let lo = -Infinity, hi = Infinity;
  for (const [o, d, min, max] of [[ox, dx, b.minX, b.maxX], [oz, dz, b.minZ, b.maxZ]] as const) {
    if (Math.abs(d) < 1e-12) {
      if (o <= min || o >= max) return Infinity;
      continue;
    }
    const t1 = (min - o) / d, t2 = (max - o) / d;
    lo = Math.max(lo, Math.min(t1, t2));
    hi = Math.min(hi, Math.max(t1, t2));
  }
  return lo < hi && lo >= 0 ? lo : Infinity;
}

/**
 * The chase camera: `CHASE.dist` behind her by the view's yaw, raised by CHASE.base - pitch (clamped), looking at her
 * centre at CHASE.lookY. A wall box between her centre and the camera pulls it in, to CHASE.minDist at least.
 */
export function chaseCam(p: TruckPose, yaw: number, pitch: number, src: BoxSource): StoryCam {
  const elev = Math.min(CHASE.maxElev, Math.max(CHASE.minElev, CHASE.base - pitch));
  const bx = -Math.sin(yaw), bz = Math.cos(yaw);
  let hd = CHASE.dist * Math.cos(elev);
  const camX = p.x + bx * hd, camZ = p.z + bz * hd;
  let hit = Infinity;
  const seen: WallBox[] = [];
  for (const q of [{ x: camX, z: camZ }, p]) {
    for (const b of src(q.x, q.z)) {
      if (seen.some((o) => sameBox(o, b))) continue;
      seen.push(b);
      hit = Math.min(hit, rayEnter(p.x, p.z, bx, bz, b));
    }
  }
  let y = CHASE.lookY + CHASE.dist * Math.sin(elev);
  if (hit < hd) {
    hd = Math.max(CHASE.minDist, hit - CHASE.gap);
    y = CHASE.lookY + hd * Math.tan(elev);
  }
  return { x: p.x + bx * hd, y, z: p.z + bz * hd, lookX: p.x, lookY: CHASE.lookY, lookZ: p.z, fov: VIEW_FOV };
}

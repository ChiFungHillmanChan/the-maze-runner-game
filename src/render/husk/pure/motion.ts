// The Husk's motion as numbers: the POSE section of the approved mockup (docs/superpowers/specs/2026-11-29-husk-motion/
// mockup-motion.html), typed. Pure: no three.js, no DOM, no clock of its own (the caller hands in the time), no allocation
// per call (module scratch only), so the game can run it per figure per frame and hand the numbers to instanced data.
// tests/render/huskMotion.test.ts runs the mockup's own text beside this and holds every channel to it within 1e-9.
//
//   huskPose(state, t, gait, speed, seed, out)  the pose `t` s into `state` (one of STATES), written into out
//     gait   the figure's stride clock, in cycles. Each frame the caller adds (metres moved) / cycleLength(state, speed),
//            so stride length x phase = distance moved and a planted foot or hand stays put on the ground (no skating)
//     speed  ground speed in m/s, plus about 0.45 m per radian when it turns on the spot (so it steps round)
//     seed   the figure's own phase (rig.ts idlePhase), so no two figures move in step
//   crossfade(a, b, w, out) and blendWeight(t, dur)  the blend from one state's pose into the next
//   STATES[state] = { dur, next, blend }  one-shots end after dur s and go on to next; loops have dur 0
//   (motionDriver.ts drives all of this per figure.)
//
// The Pose: 20 numbers, radians and metres. The figure faces -z; its left is -x.
//   hipL/R, shoulderLX/RX  + swings the limb forward       kneeL/R, elbowL/R  + bends it
//   shoulderLZ/RZ          + spreads the arm outward        waist, bodyPitch   + tips forward (waist: above the hips)
//   neckX + nods down   neckY + turns to its left   neckZ + tilts to its left      bodyRoll + leans to its left
//   bob   the pelvis up from standing, m               fwd   the pelvis forward of the figure's root, m
//   crack the glow in the cracks, 0 dark .. 1 overload  sink  0 standing .. 1 buried (RIG.bury m under)
// Derived by the renderer, not stored: the feet stay level (ankle = -(hip - bodyPitch - knee)); the legs cancel the
// pelvis's roll (they hang plumb, so a rocking body never slides a planted foot sideways).
// On the joints (three.js Euler XYZ unless said): pelvis (-bodyPitch, 0, bodyRoll) at (0, hipY + bob, -fwd), all under a
// sink offset of -sink * RIG.bury; waist x -waist; neck YXZ (-neckX, neckY, neckZ); shoulders (shoulderX, 0, -shoulderLZ |
// +shoulderRZ); elbows x +elbow; hips x +hip under a z -bodyRoll counter-roll; knees x -knee.
// The legs' maths is in the figure's side plane (f forward, y up, from its root on the ground). The arms' is solved in
// 3D through those same rotations, so a planted hand holds in all three axes.
//
// Where this differs from the mockup's text (the numbers do not): its per-call closures and array literal are plain
// functions and a counted loop here, and Math.hypot is a sum of squares under Math.sqrt (V8's Math.hypot allocates a
// FixedDoubleArray on every call); the module-level arrows are function declarations.

/** The game's HuskMode states plus the night's moments. */
export type MotionState =
  | 'rise' | 'patrol' | 'investigate' | 'spot' | 'drop' | 'chase' | 'search'
  | 'sniff' | 'flush' | 'stunned' | 'flee' | 'burn' | 'sink' | 'caught';

/** The figure's pose: radians and metres (see the head of this file for each channel's sense). */
export interface Pose {
  hipL: number; hipR: number; kneeL: number; kneeR: number;
  shoulderLX: number; shoulderLZ: number; shoulderRX: number; shoulderRZ: number;
  elbowL: number; elbowR: number;
  waist: number; neckX: number; neckY: number; neckZ: number;
  bodyPitch: number; bodyRoll: number; bob: number; fwd: number;
  crack: number; sink: number;
}
export type PoseKey = keyof Pose;

/** A one-shot's length (0: it loops until told otherwise), what it goes on to, and how long it fades in, in seconds. */
export interface StateSpec {
  readonly dur: number;
  readonly next: MotionState | null;
  readonly blend: number;
}

/** Somewhere to write a point: a plain array or a typed one. */
export type Vec = { [i: number]: number };

export const POSE_KEYS: readonly PoseKey[] = Object.freeze<PoseKey[]>(['hipL', 'hipR', 'kneeL', 'kneeR', 'shoulderLX', 'shoulderLZ',
  'shoulderRX', 'shoulderRZ', 'elbowL', 'elbowR', 'waist', 'neckX', 'neckY', 'neckZ', 'bodyPitch', 'bodyRoll', 'bob', 'fwd',
  'crack', 'sink']);

/** Each channel's index in a packed pose (packPose), in POSE_KEYS order. */
export const P = Object.freeze({
  hipL: 0, hipR: 1, kneeL: 2, kneeR: 3, shoulderLX: 4, shoulderLZ: 5, shoulderRX: 6, shoulderRZ: 7, elbowL: 8, elbowR: 9,
  waist: 10, neckX: 11, neckY: 12, neckZ: 13, bodyPitch: 14, bodyRoll: 15, bob: 16, fwd: 17, crack: 18, sink: 19,
} as const satisfies Record<PoseKey, number>);
/** Numbers in a packed pose. */
export const POSE_LEN = 20;

/** The figure's joints at rest (huskC's own measures): heights, lengths, and the rest lean of each bone (rad). */
export const RIG = Object.freeze({
  hipY: 1.03, hipX: 0.12, thigh: 0.47, shin: 0.48, ankleY: 0.08, legReach: 0.91,
  waistUp: 0.09, shoulderUp: 0.83, neckUp: 0.94, shoulderX: 0.28, shoulderBack: 0.01, armOut: 0.015,
  upper: 0.66, fore: 1.03, upperRest: -0.03, foreRest: 0.14, headRest: 0.15,
  bury: 2.7,
});

/** What each channel may reach. huskPose clamps to these; nothing in it should need to. */
export const POSE_LIMITS: Readonly<Record<PoseKey, readonly [number, number]>> = Object.freeze({
  hipL: [-1.3, 2.7], hipR: [-1.3, 2.7], kneeL: [-0.02, 2.6], kneeR: [-0.02, 2.6],
  shoulderLX: [-1.4, 3.4], shoulderRX: [-1.4, 3.4], shoulderLZ: [-0.4, 1.4], shoulderRZ: [-0.4, 1.4],
  elbowL: [-0.2, 2.6], elbowR: [-0.2, 2.6], waist: [-0.6, 1.2], neckX: [-1.4, 1.0], neckY: [-1.2, 1.2], neckZ: [-0.8, 0.8],
  bodyPitch: [-0.6, 1.4], bodyRoll: [-0.4, 0.4], bob: [-1.0, 0.3], fwd: [-0.8, 1.0], crack: [0, 1], sink: [0, 1],
});

/** The game's HuskMode states plus the night's moments. dur 0: it loops until told otherwise. blend: s to fade in. */
export const STATES: Readonly<Record<MotionState, StateSpec>> = Object.freeze({
  rise: { dur: 2.3, next: 'patrol', blend: 0 },
  patrol: { dur: 0, next: null, blend: 0.35 },
  investigate: { dur: 0, next: null, blend: 0.4 },
  spot: { dur: 2.0, next: 'drop', blend: 0.25 },
  drop: { dur: 0.45, next: 'chase', blend: 0.05 },
  chase: { dur: 0, next: null, blend: 0.18 },
  search: { dur: 0, next: null, blend: 0.35 },
  sniff: { dur: 0, next: null, blend: 0.5 },
  flush: { dur: 1.7, next: 'stunned', blend: 0.25 },
  stunned: { dur: 1.9, next: 'patrol', blend: 0.1 },
  flee: { dur: 0, next: null, blend: 0.16 },
  burn: { dur: 6.0, next: 'rise', blend: 0.2 },
  sink: { dur: 3.6, next: 'rise', blend: 0.3 },
  caught: { dur: 1.7, next: 'patrol', blend: 0.12 },
});

/** The walks: duty (share of a stride a foot is down), step lift, hip height cap, the dip after each footfall, the
 *  rock over the planted foot, the lean, where the head looks (world pitch), the arms, the cracks. */
interface Gait {
  readonly duty: number; readonly lift: number; readonly cap: number; readonly dip: number; readonly roll: number;
  readonly pitch: number; readonly waist: number; readonly head: number; readonly arm: number; readonly armFwd: number;
  readonly elbow: number; readonly splay: number; readonly crack: number; readonly jerk: number;
}
const GAIT: Readonly<Record<'patrol' | 'investigate' | 'search' | 'flee', Gait>> = Object.freeze({
  patrol: { duty: 0.55, lift: 0.16, cap: 0.94, dip: 0.035, roll: 0.075, pitch: 0.08, waist: 0.06, head: 0.08,
    arm: 0.13, armFwd: 0.02, elbow: 0.12, splay: 0.1, crack: 0.3, jerk: 1 },
  investigate: { duty: 0.52, lift: 0.15, cap: 0.93, dip: 0.03, roll: 0.05, pitch: 0.17, waist: 0.12, head: -0.02,
    arm: 0.08, armFwd: 0.15, elbow: 0.3, splay: 0.12, crack: 0.4, jerk: 0 },
  search: { duty: 0.6, lift: 0.1, cap: 0.95, dip: 0.02, roll: 0.03, pitch: 0.06, waist: 0.04, head: 0.12,
    arm: 0.04, armFwd: 0, elbow: 0.12, splay: 0.1, crack: 0.2, jerk: 0 },
  flee: { duty: 0.38, lift: 0.2, cap: 0.86, dip: 0.04, roll: 0.05, pitch: 0.42, waist: 0.3, head: 0.35,
    arm: 0.3, armFwd: 0.1, elbow: 0.5, splay: 0.15, crack: 0.32, jerk: 0 },
});

/** A keyframe track [[t, v], ...]: eased between keys, held outside them. */
type Track = readonly (readonly [number, number])[];
type RiseKey = 'sink' | 'B' | 'W' | 'roll' | 'bob' | 'fwd' | 'head' | 'crack';

// The rise out of the burrow: hands first, then the haul, a knee, and up.
const RISE_K: Readonly<Record<RiseKey, Track>> = Object.freeze({
  sink: [[0, 1], [0.92, 1], [1.6, 0.3], [1.9, 0.1], [2.3, 0]],
  B: [[0, 0.3], [0.92, 0.35], [1.6, 0.6], [1.9, 0.45], [2.3, 0.08]],
  W: [[0, 0.15], [1.6, 0.25], [1.9, 0.18], [2.3, 0.06]],
  roll: [[0, 0], [0.92, 0], [1.3, 0.05], [1.8, -0.06], [2.3, 0]],
  bob: [[0, -0.12], [1.6, -0.24], [1.9, -0.2], [2.3, -0.09]],
  fwd: [[0, 0], [1.6, 0.18], [1.9, 0.12], [2.3, 0]],
  head: [[0, 0.5], [1.6, 0.6], [1.9, 0.4], [2.3, 0.08]],
  crack: [[0, 0.12], [0.3, 0.35], [0.62, 0.6], [1.0, 0.7], [1.55, 0.9], [2.0, 0.6], [2.3, 0.36]],
} as const);
/** How far out to the side the hands grip the rim (m): about the shoulders' width, so the haul works straight back. */
const RISE_GRIP_LAT = 0.34;
/** When the hands break the ground and grip (s into the rise), for the renderer's rubble. */
export const RISE_HANDS = Object.freeze({ breakR: 0.25, gripR: 0.62, breakL: 0.55, gripL: 0.92 });
const FLUSH_FOLD = 0.6;

const PI = Math.PI, TAU = 2 * Math.PI;

/** A fresh pose, all zeros. Allocates: make one per figure, once, never per frame. */
export function newPose(): Pose {
  return {
    hipL: 0, hipR: 0, kneeL: 0, kneeR: 0, shoulderLX: 0, shoulderLZ: 0, shoulderRX: 0, shoulderRZ: 0, elbowL: 0, elbowR: 0,
    waist: 0, neckX: 0, neckY: 0, neckZ: 0, bodyPitch: 0, bodyRoll: 0, bob: 0, fwd: 0, crack: 0, sink: 0,
  };
}

/** One limb's place over a stride (stepAt). */
interface Step { f: number; y: number; stance: boolean; s: number }

// ---- Scratch, made once: nothing between the per-call markers below makes an array, object or closure.
/** ik2's answer: the first bone's angle and the bend. */
const IK = [0, 0];
/** The arm's target and chain, three.js axes (x to the figure's right, y up, z back). */
const AV = [0, 0, 0], AC = [0, 0, 0];
/** An arm's angles [x, z, e], to mix between two solutions. */
const ARM_A = [0, 0, 0], ARM_B = [0, 0, 0];
/** flush's fingertips. */
const TIP = [0, 0, 0];
const FOOT_L: Step = { f: 0, y: 0, stance: true, s: 0 }, FOOT_R: Step = { f: 0, y: 0, stance: true, s: 0 };
const HAND_L: Step = { f: 0, y: 0, stance: true, s: 0 }, HAND_R: Step = { f: 0, y: 0, stance: true, s: 0 };
/** Whole poses the states mix through (drop's spot and landing, search's stand). */
const SCR_A = newPose(), SCR_B = newPose();

// ---- per call
function clampN(x: number, a: number, b: number): number { return Math.min(b, Math.max(a, x)); }
function sat(x: number): number { return clampN(x, 0, 1); }
function lerpN(a: number, b: number, t: number): number { return a + (b - a) * t; }
function ss(a: number, b: number, x: number): number { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); }
function frac(x: number): number { return x - Math.floor(x); }
/** A hit at x = 0 that peaks (1) at x = w and dies away: smooth from the start, so nothing snaps on the frame it lands. */
function pulseAt(x: number, w: number): number { if (x <= 0) return 0; const u = x / w; return u * u * Math.exp(2 - 2 * u); }
function bump(x: number, w: number): number { return x > 0 && x < w ? Math.sin(PI * x / w) : 0; }
function easeOutBack(x: number): number { const c = 1.9, u = x - 1; return 1 + (c + 1) * u * u * u + c * u * u; }
/** An angle wrapped into (-pi, pi] (the mockup's armIK closure `wrap`). */
function wrapPi(a: number): number { return Math.atan2(Math.sin(a), Math.cos(a)); }
/** Lengths, for Math.hypot (which allocates in V8): the same to float precision at these sizes. */
function len2(x: number, y: number): number { return Math.sqrt(x * x + y * y); }
function len3(x: number, y: number, z: number): number { return Math.sqrt(x * x + y * y + z * z); }
function phash(n: number, s: number): number {
  let h = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((s | 0) + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x27d4eb2d); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** a's 20 numbers into out, field by field (see clampPose: no computed-key writes on the per-frame path). */
export function copyPose(a: Pose, out: Pose): Pose {
  out.hipL = a.hipL;
  out.hipR = a.hipR;
  out.kneeL = a.kneeL;
  out.kneeR = a.kneeR;
  out.shoulderLX = a.shoulderLX;
  out.shoulderLZ = a.shoulderLZ;
  out.shoulderRX = a.shoulderRX;
  out.shoulderRZ = a.shoulderRZ;
  out.elbowL = a.elbowL;
  out.elbowR = a.elbowR;
  out.waist = a.waist;
  out.neckX = a.neckX;
  out.neckY = a.neckY;
  out.neckZ = a.neckZ;
  out.bodyPitch = a.bodyPitch;
  out.bodyRoll = a.bodyRoll;
  out.bob = a.bob;
  out.fwd = a.fwd;
  out.crack = a.crack;
  out.sink = a.sink;
  return out;
}
/** A smooth 0..1 over a blend of `dur` s. */
export function blendWeight(t: number, dur: number): number { return dur <= 0 ? 1 : ss(0, dur, t); }
/** a toward b by w, channel by channel. */
export function crossfade(a: Pose, b: Pose, w: number, out: Pose): Pose {
  out.hipL = a.hipL + (b.hipL - a.hipL) * w;
  out.hipR = a.hipR + (b.hipR - a.hipR) * w;
  out.kneeL = a.kneeL + (b.kneeL - a.kneeL) * w;
  out.kneeR = a.kneeR + (b.kneeR - a.kneeR) * w;
  out.shoulderLX = a.shoulderLX + (b.shoulderLX - a.shoulderLX) * w;
  out.shoulderLZ = a.shoulderLZ + (b.shoulderLZ - a.shoulderLZ) * w;
  out.shoulderRX = a.shoulderRX + (b.shoulderRX - a.shoulderRX) * w;
  out.shoulderRZ = a.shoulderRZ + (b.shoulderRZ - a.shoulderRZ) * w;
  out.elbowL = a.elbowL + (b.elbowL - a.elbowL) * w;
  out.elbowR = a.elbowR + (b.elbowR - a.elbowR) * w;
  out.waist = a.waist + (b.waist - a.waist) * w;
  out.neckX = a.neckX + (b.neckX - a.neckX) * w;
  out.neckY = a.neckY + (b.neckY - a.neckY) * w;
  out.neckZ = a.neckZ + (b.neckZ - a.neckZ) * w;
  out.bodyPitch = a.bodyPitch + (b.bodyPitch - a.bodyPitch) * w;
  out.bodyRoll = a.bodyRoll + (b.bodyRoll - a.bodyRoll) * w;
  out.bob = a.bob + (b.bob - a.bob) * w;
  out.fwd = a.fwd + (b.fwd - a.fwd) * w;
  out.crack = a.crack + (b.crack - a.crack) * w;
  out.sink = a.sink + (b.sink - a.sink) * w;
  return out;
}
/**
 * Each channel into its POSE_LIMITS, 0 if not finite. Field by field, as copyPose and crossfade: a computed-key write
 * (`o[POSE_KEYS[i]] = v`) stores each double as a new heap number in V8, about half the walking Husk's garbage.
 */
export function clampPose(o: Pose): Pose {
  const L = POSE_LIMITS;
  let v: number;
  v = o.hipL; o.hipL = Number.isFinite(v) ? Math.min(L.hipL[1], Math.max(L.hipL[0], v)) : 0;
  v = o.hipR; o.hipR = Number.isFinite(v) ? Math.min(L.hipR[1], Math.max(L.hipR[0], v)) : 0;
  v = o.kneeL; o.kneeL = Number.isFinite(v) ? Math.min(L.kneeL[1], Math.max(L.kneeL[0], v)) : 0;
  v = o.kneeR; o.kneeR = Number.isFinite(v) ? Math.min(L.kneeR[1], Math.max(L.kneeR[0], v)) : 0;
  v = o.shoulderLX; o.shoulderLX = Number.isFinite(v) ? Math.min(L.shoulderLX[1], Math.max(L.shoulderLX[0], v)) : 0;
  v = o.shoulderLZ; o.shoulderLZ = Number.isFinite(v) ? Math.min(L.shoulderLZ[1], Math.max(L.shoulderLZ[0], v)) : 0;
  v = o.shoulderRX; o.shoulderRX = Number.isFinite(v) ? Math.min(L.shoulderRX[1], Math.max(L.shoulderRX[0], v)) : 0;
  v = o.shoulderRZ; o.shoulderRZ = Number.isFinite(v) ? Math.min(L.shoulderRZ[1], Math.max(L.shoulderRZ[0], v)) : 0;
  v = o.elbowL; o.elbowL = Number.isFinite(v) ? Math.min(L.elbowL[1], Math.max(L.elbowL[0], v)) : 0;
  v = o.elbowR; o.elbowR = Number.isFinite(v) ? Math.min(L.elbowR[1], Math.max(L.elbowR[0], v)) : 0;
  v = o.waist; o.waist = Number.isFinite(v) ? Math.min(L.waist[1], Math.max(L.waist[0], v)) : 0;
  v = o.neckX; o.neckX = Number.isFinite(v) ? Math.min(L.neckX[1], Math.max(L.neckX[0], v)) : 0;
  v = o.neckY; o.neckY = Number.isFinite(v) ? Math.min(L.neckY[1], Math.max(L.neckY[0], v)) : 0;
  v = o.neckZ; o.neckZ = Number.isFinite(v) ? Math.min(L.neckZ[1], Math.max(L.neckZ[0], v)) : 0;
  v = o.bodyPitch; o.bodyPitch = Number.isFinite(v) ? Math.min(L.bodyPitch[1], Math.max(L.bodyPitch[0], v)) : 0;
  v = o.bodyRoll; o.bodyRoll = Number.isFinite(v) ? Math.min(L.bodyRoll[1], Math.max(L.bodyRoll[0], v)) : 0;
  v = o.bob; o.bob = Number.isFinite(v) ? Math.min(L.bob[1], Math.max(L.bob[0], v)) : 0;
  v = o.fwd; o.fwd = Number.isFinite(v) ? Math.min(L.fwd[1], Math.max(L.fwd[0], v)) : 0;
  v = o.crack; o.crack = Number.isFinite(v) ? Math.min(L.crack[1], Math.max(L.crack[0], v)) : 0;
  v = o.sink; o.sink = Number.isFinite(v) ? Math.min(L.sink[1], Math.max(L.sink[0], v)) : 0;
  return o;
}
/** The pose's 20 numbers into out from `offset`, in POSE_KEYS order (P holds each one's index). */
export function packPose(p: Pose, out: Float32Array, offset = 0): Float32Array {
  out[offset] = p.hipL; out[offset + 1] = p.hipR; out[offset + 2] = p.kneeL; out[offset + 3] = p.kneeR;
  out[offset + 4] = p.shoulderLX; out[offset + 5] = p.shoulderLZ; out[offset + 6] = p.shoulderRX; out[offset + 7] = p.shoulderRZ;
  out[offset + 8] = p.elbowL; out[offset + 9] = p.elbowR; out[offset + 10] = p.waist; out[offset + 11] = p.neckX;
  out[offset + 12] = p.neckY; out[offset + 13] = p.neckZ; out[offset + 14] = p.bodyPitch; out[offset + 15] = p.bodyRoll;
  out[offset + 16] = p.bob; out[offset + 17] = p.fwd; out[offset + 18] = p.crack; out[offset + 19] = p.sink;
  return out;
}

/** Metres per stride cycle (one footfall of each foot) at `v` m/s: longer strides as it goes faster. */
export function cycleLength(state: MotionState, v: number): number {
  const a = Math.abs(v);
  if (state === 'chase' || state === 'drop' || state === 'caught') return 1.2 + 0.24 * a;
  if (state === 'flee') return 1.3 + 0.2 * a;
  return 1.2 + 0.32 * a;
}

/** A keyframe track [[t, v], ...]: eased between keys, held outside them. */
function track(t: number, k: Track): number {
  if (t <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) if (t < k[i][0]) {
    const t0 = k[i - 1][0], v0 = k[i - 1][1], u = (t - t0) / (k[i][0] - t0);
    return v0 + (k[i][1] - v0) * u * u * (3 - 2 * u);
  }
  return k[k.length - 1][1];
}

function setBody(o: Pose, B: number, W: number, bob: number, fwd: number, roll: number, sink: number): void {
  o.bodyPitch = B; o.waist = W; o.bob = bob; o.fwd = fwd; o.bodyRoll = roll; o.sink = sink;
}

/** Two bones from a joint at (jf, jy) to a target: the first bone's angle from straight down (+ forward) and the bend. */
function ik2(jf: number, jy: number, tf: number, ty: number, L1: number, L2: number, kneeFwd: boolean): number[] {
  const df = tf - jf, dy = ty - jy;
  const d = clampN(len2(df, dy), Math.abs(L1 - L2) + 0.02, (L1 + L2) * 0.999);
  let line = Math.atan2(df, -dy);
  if (!kneeFwd && line < -2.0) line += TAU;
  const a = Math.acos(clampN((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1));
  const b = Math.acos(clampN((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1));
  IK[0] = kneeFwd ? line + a : line - a; IK[1] = PI - b;
  return IK;
}
/** The hip's height for leg s on the body's frame (legIK and ankleAt share it). */
function hipHeight(o: Pose, s: number): number {
  return RIG.hipY + o.bob + s * RIG.hipX * Math.sin(o.bodyRoll) * Math.cos(o.bodyPitch);
}
/** Leg s (-1 left, 1 right) with its ankle at (tf, ty), on the ground's frame (own: in the body's frame, sinking with it). */
function legIK(o: Pose, s: number, tf: number, ty: number, own: boolean): void {
  const hy = hipHeight(o, s);
  const r = ik2(o.fwd, hy, tf, ty + (own ? 0 : o.sink * RIG.bury), RIG.thigh, RIG.shin, true);
  if (s < 0) { o.hipL = r[0] + o.bodyPitch; o.kneeL = r[1]; } else { o.hipR = r[0] + o.bodyPitch; o.kneeR = r[1]; }
}
// The arm is solved exactly as three.js composes the rig, so a planted hand stays put in all three axes: the target
// goes into the waist's frame back through the body's pitch, roll and waist bend; there the elbow's bend comes from
// the reach, the spread from the target's side offset, and the swing from what is left. Axes as three.js: x to the
// figure's right, y up, z back (it faces -z). The chain only gets shorter as the elbow bends, so the bend is bisected.
function rotX(v: number[], a: number): number[] { const c = Math.cos(a), n = Math.sin(a), y = v[1] * c - v[2] * n; v[2] = v[1] * n + v[2] * c; v[1] = y; return v; }
function rotZ(v: number[], a: number): number[] { const c = Math.cos(a), n = Math.sin(a), x = v[0] * c - v[1] * n; v[1] = v[0] * n + v[1] * c; v[0] = x; return v; }
/** Arm s's chain from the shoulder to the fingertips at elbow bend e, in the shoulder's own frame. */
function armChain(s: number, e: number, out: number[]): number[] {
  const a1 = RIG.upperRest, a2 = a1 + e + RIG.foreRest;
  out[0] = s * RIG.armOut;
  out[1] = -(RIG.upper * Math.cos(a1) + RIG.fore * Math.cos(a2));
  out[2] = -(RIG.upper * Math.sin(a1) + RIG.fore * Math.sin(a2));
  return out;
}
/** The target (tf forward, ty up, lat out to arm s's side) on the ground's frame, into AV, from the shoulder in the
 *  waist's frame. */
function armTarget(o: Pose, s: number, tf: number, ty: number, lat: number): number[] {
  const v = AV;
  v[0] = s * lat; v[1] = ty + o.sink * RIG.bury - RIG.hipY - o.bob; v[2] = o.fwd - tf;
  rotX(v, o.bodyPitch); rotZ(v, -o.bodyRoll);
  v[1] -= RIG.waistUp; rotX(v, o.waist);
  v[0] -= s * RIG.shoulderX; v[1] -= RIG.shoulderUp; v[2] -= RIG.shoulderBack;
  return v;
}
/** The elbow bend that makes arm s's chain d long (the chain only shortens as it bends, so this is smooth in d). */
function armBend(s: number, d: number): number {
  let lo = -RIG.foreRest, hi = 2.6;
  for (let i = 0; i < 24; i++) { const m = 0.5 * (lo + hi); armChain(s, m, AC); if (len3(AC[0], AC[1], AC[2]) > d) lo = m; else hi = m; }
  return 0.5 * (lo + hi);
}
function armSet(o: Pose, s: number, x: number, z: number, e: number): void {
  if (s < 0) { o.shoulderLX = x; o.shoulderLZ = z; o.elbowL = e; } else { o.shoulderRX = x; o.shoulderRZ = z; o.elbowR = e; }
}
/** With the bend e and spread z set, the swing that points arm s's chain at AV in the side plane. */
function armAim(o: Pose, s: number, e: number, z: number): void {
  rotZ(armChain(s, e, AC), s * z);
  let x = Math.atan2(-AV[2], -AV[1]) - Math.atan2(-AC[2], -AC[1]);
  x = Math.atan2(Math.sin(x), Math.cos(x)); if (x < -2.0) x += TAU;
  armSet(o, s, x, z, e);
}
/** Arm s with its fingertips at (tf forward, ty up, lat out to its own side) on the ground's frame, exactly: for hands
 *  on something. The elbow bends back. Out of reach, it points straight at the target. */
function armIK(o: Pose, s: number, tf: number, ty: number, lat: number): void {
  const v = armTarget(o, s, tf, ty, lat), e = armBend(s, len3(v[0], v[1], v[2]));
  armChain(s, e, AC);
  // The spread that puts the chain's side offset on the target's: k cos z + cy sin z = side; the root nearer zero.
  // (Out of reach the target is scaled in to the chain's length, so its direction still holds.)
  const cy = -AC[1], R = len2(RIG.armOut, cy), ph = Math.atan2(RIG.armOut, cy);
  const sc = Math.min(1, len3(AC[0], AC[1], AC[2]) / Math.max(1e-6, len3(v[0], v[1], v[2])));
  const w = Math.asin(clampN(s * v[0] * sc / Math.max(R, 1e-6), -1, 1));
  const z1 = wrapPi(w - ph), z2 = wrapPi(PI - w - ph);
  // A folded arm reaches barely sideways, so its spread would flail for a few centimetres; it keeps a calm spread
  // instead (the hand gives a little to the side).
  const L = POSE_LIMITS.shoulderLZ, trust = ss(0.05, 0.18, R);
  armAim(o, s, e, clampN(lerpN(0.15, Math.abs(z1) <= Math.abs(z2) ? z1 : z2, trust), L[0], L[1]));
}
/** Arm s's fingertips at (tf forward, ty up) with the spread held at z: for reaches through the air (the side
 *  offset is what the spread makes it; the bend allows for it). */
function armReach(o: Pose, s: number, tf: number, ty: number, z: number): void {
  armTarget(o, s, tf, ty, RIG.shoulderX + RIG.armOut);
  const ds = len2(AV[1], AV[2]);
  let e = armBend(s, ds);
  for (let i = 0; i < 3; i++) { armChain(s, e, AC); e = armBend(s, len2(ds, RIG.armOut * Math.cos(z) - AC[1] * Math.sin(z))); }
  armAim(o, s, e, z);
}
/** Arm s's angles from a over to b by w (a, b: [x, z, e]). */
function armMix(o: Pose, s: number, a: number[], b: number[], w: number): void {
  armSet(o, s, lerpN(a[0], b[0], w), lerpN(a[1], b[1], w), lerpN(a[2], b[2], w));
}
function armGet(o: Pose, s: number, out: number[]): number[] {
  out[0] = s < 0 ? o.shoulderLX : o.shoulderRX; out[1] = s < 0 ? o.shoulderLZ : o.shoulderRZ; out[2] = s < 0 ? o.elbowL : o.elbowR;
  return out;
}
/** Arm s hanging plumb from the leaning body, swung `swing` forward. */
function armHang(o: Pose, s: number, swing: number, splay: number, elbow: number): void {
  armSet(o, s, o.bodyPitch + o.waist + swing, splay, elbow);
}

/** Where the pose puts arm s's fingertips (-1 left, 1 right) on the ground's frame: [forward, up, out to its side]
 *  (armIK's inverse). Uses the arm scratch: read out before the next pose call. */
export function fingertipAt(o: Pose, s: number, out: Vec): Vec {
  const x = s < 0 ? o.shoulderLX : o.shoulderRX, z = s < 0 ? o.shoulderLZ : o.shoulderRZ, e = s < 0 ? o.elbowL : o.elbowR, v = AV;
  armChain(s, e, v); rotZ(v, s * z); rotX(v, x);
  v[0] += s * RIG.shoulderX; v[1] += RIG.shoulderUp; v[2] += RIG.shoulderBack;
  rotX(v, -o.waist); v[1] += RIG.waistUp;
  rotZ(v, o.bodyRoll); rotX(v, -o.bodyPitch);
  out[0] = o.fwd - v[2]; out[1] = v[1] + RIG.hipY + o.bob - o.sink * RIG.bury; out[2] = s * v[0];
  return out;
}
/** Where the pose puts leg s's ankle (-1 left, 1 right) on the ground's frame: [forward, up, out to its side]. legIK's
 *  inverse, in the same side plane (the hip at fwd, hipHeight; the leg plumb under it); the side is the hip's own,
 *  the legs cancelling the body's roll. A standing foot's ankle is RIG.ankleY up. */
export function ankleAt(o: Pose, s: number, out: Vec): Vec {
  const a1 = (s < 0 ? o.hipL : o.hipR) - o.bodyPitch, a2 = a1 - (s < 0 ? o.kneeL : o.kneeR);
  out[0] = o.fwd + RIG.thigh * Math.sin(a1) + RIG.shin * Math.sin(a2);
  out[1] = hipHeight(o, s) - RIG.thigh * Math.cos(a1) - RIG.shin * Math.cos(a2) - o.sink * RIG.bury;
  out[2] = RIG.hipX * Math.cos(o.bodyRoll);
  return out;
}
/** neckX that holds the head at world pitch `p` (+ looking down) on the body as it leans. */
function headAt(o: Pose, p: number): number { return p - RIG.headRest - (o.bodyPitch + o.waist); }

/** One limb's place over a stride: in stance it slides back at the ground's speed; in swing it lifts and comes through. */
function stepAt(p: number, duty: number, E: number, lift: number, out: Step): Step {
  if (p < duty) { out.f = E - 2 * E * (p / duty); out.y = 0; out.stance = true; out.s = p / duty; }
  else {
    // The swing leaves and meets the ground still moving back with it (most of the way), so the foot neither jerks
    // into the swing nor slaps to a stop: a Hermite ease whose end slopes are part of the stance's.
    const s = (p - duty) / (1 - duty), m = -0.6 * (1 - duty) / duty, e = s * s * (3 - 2 * s) + m * (2 * s * s * s - 3 * s * s + s);
    // Picked up a little early and put down firmly, at a finite speed both ends (no snap at toe-off).
    out.f = -E + 2 * E * e; out.y = lift * Math.sin(PI * s) * (1.35 - 0.35 * s) / 1.18; out.stance = false; out.s = s;
  }
  return out;
}

/** headJerk's angle for hold i (the mockup's closure `look`): ahead about a third of the time. */
function headLook(i: number, k0: number, amp: number): number {
  return phash(i + k0, 11) < 0.35 ? 0 : (phash(i + k0, 12) - 0.5) * 2 * amp;
}
/** The head: still, then a sharp stone jerk to a new angle every `hold` s (ahead about a third of the time). */
function headJerk(t: number, seed: number, amp: number, hold: number): number {
  const k0 = Math.floor(seed * 7.3), x = t / hold + frac(seed * 0.37), k = Math.floor(x), f = (x - k) * hold;
  const a0 = headLook(k - 1, k0, amp), a1 = headLook(k, k0, amp);
  return a0 + (a1 - a0) * easeOutBack(sat(f / 0.13));
}

/** A soft minimum, never above the hard one, so the hand-over from one foot's limit to the other's has no kink (the
 *  mockup's closure `smin` in walk). */
function smin(p: number, q: number): number { return 0.5 * (p + q - Math.sqrt((p - q) * (p - q) + 0.0016)); }
/** Upright on two legs, its stride tied to the distance moved. Leaves the feet's targets in FOOT_L and FOOT_R. */
function walk(o: Pose, t: number, gait: number, v: number, seed: number, g: Gait, state: MotionState): Pose {
  const a = Math.abs(v), m = ss(0.02, 0.4, a), S = cycleLength(state, a), E = g.duty * S * 0.5 * m;
  const pL = frac(gait), pR = frac(gait + 0.5);
  stepAt(pL, g.duty, E, g.lift * m, FOOT_L); stepAt(pR, g.duty, E, g.lift * m, FOOT_R);
  FOOT_L.y += RIG.ankleY; FOOT_R.y += RIG.ankleY;
  // The pelvis rides as high as the feet let it (an inverted pendulum over the planted foot), knees never quite straight,
  // and drops a little after each footfall: the weight landing.
  const L2 = RIG.legReach * RIG.legReach;
  let h = smin(smin(g.cap, FOOT_L.y + Math.sqrt(Math.max(0, L2 - FOOT_L.f * FOOT_L.f))), FOOT_R.y + Math.sqrt(Math.max(0, L2 - FOOT_R.f * FOOT_R.f)));
  const strike = Math.max(pulseAt(pL, 0.06), pulseAt(pR, 0.06)) * m;
  h -= g.dip * strike;
  const roll = g.roll * m * Math.sin(TAU * (gait - 0.04));
  setBody(o, g.pitch + 0.03 * strike, g.waist, h - RIG.hipY, 0, roll, 0);
  legIK(o, -1, FOOT_L.f, FOOT_L.y, false); legIK(o, 1, FOOT_R.f, FOOT_R.y, false);
  // Arms: heavy pendulums against the legs, hanging plumb as the body rocks (a beat late).
  const c = Math.cos(TAU * (gait - 0.07)), sw = g.arm * m * c, lag = g.roll * m * Math.sin(TAU * (gait - 0.12)) * 0.9;
  armHang(o, -1, g.armFwd - sw, g.splay + lag, g.elbow + 0.08 * m * Math.max(0, -c));
  armHang(o, 1, g.armFwd + sw, g.splay - lag, g.elbow + 0.08 * m * Math.max(0, c));
  o.neckX = headAt(o, g.head) + 0.05 * strike;
  o.neckY = g.jerk ? headJerk(t, seed, 0.55, 2.3) : 0;
  o.neckZ = -0.45 * roll;
  o.crack = g.crack + 0.12 * strike + 0.03 * Math.sin(2.3 * t + seed);
  return o;
}

/** On all fours: a heavy gallop. The legs strike at 0 and 0.1 of the stride, the hands at 0.5 and 0.62. */
function crawl(o: Pose, t: number, gait: number, v: number, seed: number): Pose {
  const a = Math.abs(v), m = ss(0.1, 1.6, a), S = cycleLength('chase', a), duty = 0.42, E = duty * S * 0.5 * m;
  const B = 0.95 + 0.06 * m * Math.cos(TAU * (gait - 0.58)), W = 0.2 + 0.07 * m * Math.sin(TAU * (gait - 0.3));
  const roll = 0.035 * m * Math.sin(TAU * (gait - 0.05));
  setBody(o, B, W, -0.3 + 0.035 * m * Math.sin(TAU * (gait + 0.2)), -0.42, roll, 0);
  stepAt(frac(gait), duty, E, 0.16 * m, FOOT_L); stepAt(frac(gait - 0.1), duty, E, 0.16 * m, FOOT_R);
  legIK(o, -1, -0.34 + FOOT_L.f, RIG.ankleY + FOOT_L.y, false); legIK(o, 1, -0.34 + FOOT_R.f, RIG.ankleY + FOOT_R.y, false);
  stepAt(frac(gait - 0.5), duty, E, 0.28 * m, HAND_L); stepAt(frac(gait - 0.62), duty, E, 0.28 * m, HAND_R);
  const rL = HAND_L.stance ? 0 : 0.12 * m * Math.sin(PI * HAND_L.s), rR = HAND_R.stance ? 0 : 0.12 * m * Math.sin(PI * HAND_R.s);
  armIK(o, -1, 0.95 + HAND_L.f + rL, HAND_L.y, 0.4); armIK(o, 1, 0.95 + HAND_R.f + rR, HAND_R.y, 0.4);
  o.neckX = headAt(o, 0.27); o.neckY = 0.05 * Math.sin(TAU * gait); o.neckZ = -0.6 * roll;
  const slam = Math.max(pulseAt(frac(gait - 0.5), 0.05), pulseAt(frac(gait - 0.62), 0.05)) * m;
  o.crack = 0.84 + 0.1 * slam + 0.03 * Math.sin(3.1 * t + seed);
  return o;
}

/** Just landed on all fours (k: the slam's squash, 0..1). */
function crawlLand(o: Pose, k: number): Pose {
  setBody(o, 1.0 + 0.05 * k, 0.22, -0.31 - 0.06 * k, -0.42, 0, 0);
  legIK(o, -1, -0.28, RIG.ankleY, false); legIK(o, 1, -0.42, RIG.ankleY, false);
  armIK(o, -1, 1.12, 0, 0.42); armIK(o, 1, 1.02, 0, 0.4);
  o.neckX = headAt(o, 0.27) + 0.1 * k; o.neckY = 0; o.neckZ = 0;
  o.crack = 0.85 + 0.15 * k;
  return o;
}

function riseArm(o: Pose, s: number, t: number, delay: number, grip: number, release: number): void {
  const u = t - delay, hang = o.bodyPitch + o.waist + 0.05;
  armSet(o, s, hang, 0.1, 0.25);
  if (u <= 0) return;
  if (u < 0.45) {
    // Up from hanging (under the ground, unseen) to the punch, which breaks the surface at u 0.25: the arm swings up in
    // its joints, then the hand drives up a straight line.
    armGet(o, s, ARM_A);
    armReach(o, s, 0.5, lerpN(-0.1, 0.36, ss(0.15, 0.45, u)), 0.2);
    if (u < 0.15) { armGet(o, s, ARM_B); armMix(o, s, ARM_A, ARM_B, ss(0, 0.15, u)); }
    return;
  }
  if (u < 0.62) {
    // Over to the grip: the reach's angles hand over to the exact grip's (both on the same path) as the hand lands.
    const k = ss(0.45, 0.62, u), tf = lerpN(0.5, grip, k), ty = lerpN(0.36, 0.02, k) + 0.16 * Math.sin(PI * k);
    armReach(o, s, tf, ty, lerpN(0.2, 0.3, k)); armGet(o, s, ARM_A);
    armIK(o, s, tf, ty, RISE_GRIP_LAT); armGet(o, s, ARM_B);
    armMix(o, s, ARM_A, ARM_B, k);
    return;
  }
  armIK(o, s, grip, 0.02, RISE_GRIP_LAT);
  const r = ss(release, release + 0.35, t);
  if (r > 0) {
    if (s < 0) { o.shoulderLX = lerpN(o.shoulderLX, hang, r); o.shoulderLZ = lerpN(o.shoulderLZ, 0.1, r); o.elbowL = lerpN(o.elbowL, 0.12, r); }
    else { o.shoulderRX = lerpN(o.shoulderRX, hang, r); o.shoulderRZ = lerpN(o.shoulderRZ, 0.1, r); o.elbowR = lerpN(o.elbowR, 0.12, r); }
  }
}
function rise(o: Pose, t: number, seed: number): Pose {
  setBody(o, track(t, RISE_K.B), track(t, RISE_K.W), track(t, RISE_K.bob), track(t, RISE_K.fwd), track(t, RISE_K.roll), track(t, RISE_K.sink));
  riseArm(o, 1, t, 0, 1.72, 1.65);
  riseArm(o, -1, t, 0.3, 1.62, 1.8);
  // The legs dangle in the hole; the right knee comes up onto the rim, then the left foot, then it stands on them.
  const kR = ss(1.62, 1.92, t), kL = ss(1.88, 2.18, t);
  legIK(o, 1, 0.38, RIG.ankleY, false); o.hipR = lerpN(0.4, o.hipR, kR); o.kneeR = lerpN(0.7, o.kneeR, kR);
  legIK(o, -1, -0.1, RIG.ankleY, false); o.hipL = lerpN(0.3, o.hipL, kL); o.kneeL = lerpN(0.55, o.kneeL, kL);
  o.neckX = headAt(o, track(t, RISE_K.head)); o.neckY = 0.12 * Math.sin(TAU * t * 0.7) * (1 - ss(1.9, 2.3, t)); o.neckZ = -0.3 * o.bodyRoll;
  o.crack = track(t, RISE_K.crack) + 0.05 * Math.sin(9 * t + seed) * ss(0.9, 1.2, t) * (1 - ss(1.9, 2.3, t));
  return o;
}

/**
 * Stops dead; the head snaps round to the player; a beat of stillness; it rears back and screams, cracks flaring.
 * `vt` is the clock its tremble runs on (t unless given): the game plays the scream about 3 times as fast (motionDriver's
 * SPOT_REMAP), and on that clock the shake's 17 and 11 Hz would be 50 and 34, above what a 60 fps screen can show.
 */
function spot(o: Pose, t: number, seed: number, vt = t): Pose {
  const rear = ss(0.85, 1.2, t), on = ss(1.15, 1.3, t);
  const shake = on * (Math.sin(vt * 107) * 0.6 + Math.sin(vt * 71 + seed) * 0.4);
  const B = lerpN(0.12, -0.22, rear), W = lerpN(0.08, -0.18, rear);
  setBody(o, B, W, lerpN(-0.08, -0.04, rear), lerpN(0, -0.06, rear), 0.012 * shake, 0);
  legIK(o, -1, 0.12, RIG.ankleY, false); legIK(o, 1, -0.1, RIG.ankleY, false);
  const ax = lerpN(B + W + 0.05, 1.25, rear) + 0.025 * shake;
  armSet(o, -1, ax, lerpN(0.1, 0.55, rear), lerpN(0.12, 0.75, rear));
  armSet(o, 1, ax, lerpN(0.1, 0.55, rear), lerpN(0.12, 0.75, rear));
  const snap = sat((t - 0.27) / 0.13);
  o.neckY = t < 0.27 ? 0.45 : 0.45 * (1 - easeOutBack(snap));
  o.neckX = lerpN(headAt(o, 0.1) - 0.08 * bump(t - 0.27, 0.2), -0.8, rear) + 0.03 * shake;
  o.neckZ = 0.02 * shake;
  o.crack = t < 0.4 ? 0.36 : t < 0.85 ? lerpN(0.36, 0.22, ss(0.4, 0.6, t)) : lerpN(0.22, 1, ss(0.88, 1.15, t)) - 0.08 * on * (0.5 + 0.5 * Math.sin(vt * 53));
  return o;
}

/** Pitches forward onto all fours; the hands slam the ground at 0.28 s. */
function drop(o: Pose, t: number, seed: number): Pose {
  if (t >= 0.28) return crawlLand(o, pulseAt(t - 0.28, 0.07));
  const A = spot(SCR_A, 2.0, seed), L = crawlLand(SCR_B, 0), u = sat(t / 0.28), e = u * u;
  crossfade(A, L, e, o);
  legIK(o, -1, lerpN(0.12, -0.28, e), RIG.ankleY + 0.1 * Math.sin(PI * e), false);
  legIK(o, 1, lerpN(-0.1, -0.42, e), RIG.ankleY + 0.1 * Math.sin(PI * e), false);
  o.crack = 1;
  return o;
}

/** Stands back up slowly off its hands, then turns on the spot (the caller turns it) with slow sweeps of the head. */
function search(o: Pose, t: number, gait: number, v: number, seed: number): Pose {
  if (t < 1.5) return searchStand(o, t, seed);
  walk(o, t, gait, v, seed, GAIT.search, 'search');
  const u = t - 1.5;
  o.neckY = 0.75 * Math.sin(TAU * u / 3.4); o.neckX += 0.05 * Math.sin(TAU * u / 1.7);
  o.crack = 0.18 + 0.03 * Math.sin(1.3 * t + seed);
  // Out of the stand-up into the shuffling turn without a step.
  if (t < 1.8) crossfade(searchStand(SCR_A, 1.5, seed), o, ss(1.5, 1.8, t), o);
  return o;
}
/** Search's first 1.5 s: up off all fours, the hands pushing off the ground, to standing. */
function searchStand(o: Pose, t: number, seed: number): Pose {
  const g = GAIT.search;
  const u1 = ss(0.45, 1.05, t), u2 = ss(1.0, 1.5, t);
  setBody(o, lerpN(lerpN(1.0, 0.55, u1), g.pitch, u2), lerpN(lerpN(0.22, 0.15, u1), g.waist, u2),
    lerpN(lerpN(-0.31, -0.17, u1), g.cap - RIG.hipY, u2), lerpN(lerpN(-0.42, -0.2, u1), 0, u2), 0, 0);
  const sL = ss(0.85, 1.25, t), sR = ss(1.05, 1.45, t);
  legIK(o, -1, lerpN(-0.28, 0, sL), RIG.ankleY + 0.1 * Math.sin(PI * sL), false);
  legIK(o, 1, lerpN(-0.42, 0, sR), RIG.ankleY + 0.1 * Math.sin(PI * sR), false);
  // The hands push off the ground (they come away once it is out of their reach), then hang.
  armIK(o, -1, 1.12, 0, 0.42); armIK(o, 1, 1.02, 0, 0.4);
  const hx = o.bodyPitch + o.waist, rel = ss(0.95, 1.45, t);
  o.shoulderLX = lerpN(o.shoulderLX, hx, rel); o.elbowL = lerpN(o.elbowL, g.elbow, rel); o.shoulderLZ = lerpN(o.shoulderLZ, g.splay, rel);
  o.shoulderRX = lerpN(o.shoulderRX, hx, rel); o.elbowR = lerpN(o.elbowR, g.elbow, rel); o.shoulderRZ = lerpN(o.shoulderRZ, g.splay, rel);
  o.neckX = lerpN(headAt(o, 0.27), headAt(o, g.head), u2); o.neckY = 0; o.neckZ = 0;
  o.crack = lerpN(lerpN(0.85, 0.5, ss(0, 0.5, t)) + 0.1 * bump(t - 0.5, 0.6), 0.2, u2);
  return o;
}

/** Bends at the waist to the vines, head close, sniffing in short bursts; a hand comes up to feel them. */
function sniff(o: Pose, t: number, seed: number): Pose {
  const inU = ss(0, 0.7, t), lean = 0.06 * ss(0.7, 4, t);
  const B = lerpN(0.06, 0.22, inU), W = lerpN(0.04, 0.72 + lean, inU) + 0.02 * Math.sin(TAU * 0.45 * t) * inU;
  setBody(o, B, W, lerpN(-0.08, -0.13, inU), lerpN(0, -0.12, inU), 0, 0);
  const st = ss(0.05, 0.55, t);
  legIK(o, -1, lerpN(0, 0.2, st), RIG.ankleY + 0.09 * Math.sin(PI * st), false); legIK(o, 1, lerpN(0, -0.04, st), RIG.ankleY, false);
  const feel = ss(1.4, 2.2, t) * (1 - ss(3.0, 3.7, t));
  armHang(o, -1, 0.08 * inU, 0.12, 0.2);
  armHang(o, 1, 0.08 * inU + 1.0 * feel, 0.12 + 0.1 * feel, 0.2 + 0.5 * feel);
  const c = frac(t / 1.3), sn = c < 0.45 ? Math.max(0, Math.sin(TAU * c / 0.15)) : 0;
  o.neckX = lerpN(headAt(o, 0.12), headAt(o, 0.6), inU) + 0.06 * sn * inU;
  o.neckY = 0.15 * Math.sin(TAU * t / 2.6 + 1) * inU; o.neckZ = 0.1 * Math.sin(TAU * t / 3.1) * inU;
  o.crack = 0.28 + 0.08 * sn * inU;
  return o;
}

/** Rears back, arms cocked, drives both arms into the vines and tears them apart outward. */
function flush(o: Pose, t: number, seed: number): Pose {
  const r = ss(0, 0.3, t), d = ss(0.45, 0.66, t), tear = ss(0.72, 1.15, t), back = ss(1.2, 1.7, t);
  const up1 = ss(0.12, 0.32, t), up2 = ss(0.3, 0.45, t);
  const B = lerpN(lerpN(lerpN(lerpN(0.22, -0.15, r), 0.06, d), 0.12, tear), 0.08, back);
  const W = lerpN(lerpN(lerpN(lerpN(0.78, -0.1, r), 0.16, d), 0.06, tear), 0.05, back);
  setBody(o, B, W, lerpN(-0.13 + 0.05 * r, -0.1, d), lerpN(lerpN(lerpN(-0.12, -0.2, r), -0.06, d), 0, tear), 0, 0);
  legIK(o, -1, 0.2, RIG.ankleY, false); legIK(o, 1, -0.04, RIG.ankleY, false);
  const T = B + W;
  // Left then right, as the mockup's `for (const s of [-1, 1])`, without the array.
  for (let s = -1; s <= 1; s += 2) {
    // Cocked: the arms go up wide and straight, then fold behind the head (so the hands stay clear of the wall); then
    // the drive swings them over and down into the vines, the elbows folding through the swing (so the hands never
    // pass the vines) and opening onto them.
    const cx = lerpN(lerpN(T + 0.08, T + 1.3, up1), 2.6, up2), cz = lerpN(lerpN(0.12, 1.3, up1), 0.35, up2), ce = lerpN(0.2, 1.4, up2);
    armSet(o, s, cx, cz, ce);
    if (d > 0) {
      armGet(o, s, ARM_A);
      armReach(o, s, 1.2, 1.25, 0.12); armGet(o, s, ARM_B);
      armMix(o, s, ARM_A, ARM_B, d);
      if (s < 0) o.elbowL += FLUSH_FOLD * Math.sin(PI * d); else o.elbowR += FLUSH_FOLD * Math.sin(PI * d);
    }
    // The tear: hands kept on the vines' face while they rip outward (from where the drive put them), then pulled
    // back; then the arms drop.
    if (tear > 0) { fingertipAt(o, s, TIP); armIK(o, s, lerpN(1.2, 0.95, tear * tear), lerpN(1.25, 1.05, tear), lerpN(TIP[2], 1.2, tear)); }
    const dx = s < 0 ? o.shoulderLX : o.shoulderRX, de = s < 0 ? o.elbowL : o.elbowR, dz = s < 0 ? o.shoulderLZ : o.shoulderRZ;
    armSet(o, s, lerpN(dx, T + 0.05, back), lerpN(dz, 0.12, back), lerpN(de, 0.15, back));
  }
  o.neckX = lerpN(lerpN(lerpN(lerpN(headAt(o, 0.6), -0.25 - T, r), headAt(o, 0.3), d), headAt(o, 0.12), tear), headAt(o, 0.08), back);
  o.neckY = 0; o.neckZ = 0.08 * Math.sin(TAU * 2.2 * t) * tear * (1 - back);
  o.crack = lerpN(lerpN(lerpN(lerpN(0.3, 0.7, r), 1, d), 0.85, tear), 0.4, back);
  return o;
}

/** Staggers back a step, wobbles on buckling knees with its head lolling for a second, then snaps out of it. */
function stunned(o: Pose, t: number, seed: number): Pose {
  const hit = ss(0, 0.4, t), mid = ss(0.4, 0.8, t), rec = ss(1.45, 1.75, t), wob = ss(0.35, 0.6, t) * (1 - rec);
  const p = Math.max(0, t - 0.4), fade = Math.exp(-p * 0.6);
  const roll = 0.11 * wob * fade * Math.sin(TAU * 1.4 * p);
  const B = lerpN(lerpN(lerpN(0.1, -0.18, hit), 0.02 + 0.06 * Math.sin(TAU * 1.1 * p) * wob, mid), 0.08, rec);
  const W = lerpN(lerpN(lerpN(0.06, -0.08, hit), 0.1, mid), 0.06, rec);
  setBody(o, B, W, lerpN(lerpN(lerpN(-0.09, -0.06, hit), -0.15 + 0.03 * Math.sin(TAU * 1.1 * p) * wob, mid), -0.1, rec),
    lerpN(lerpN(0, -0.3, hit), -0.2, mid), roll, 0);
  const sb = ss(0.02, 0.38, t);
  legIK(o, -1, 0.2, RIG.ankleY, false); legIK(o, 1, lerpN(-0.04, -0.42, sb), RIG.ankleY + 0.14 * Math.sin(PI * sb), false);
  const fl = bump(t, 0.9);
  armHang(o, -1, 0.4 * fl, 0.12 + 0.35 * fl + 1.2 * roll, 0.2 + 0.3 * fl);
  armHang(o, 1, 0.4 * fl, 0.12 + 0.35 * fl - 1.2 * roll, 0.2 + 0.3 * fl);
  const loll = wob, lp = Math.max(0, t - 0.45);
  const lx = lerpN(headAt(o, 0.08), lerpN(headAt(o, -0.35), headAt(o, 0.55 + 0.15 * Math.sin(TAU * 0.7 * lp)), ss(0.25, 0.6, t)), ss(0, 0.12, t));
  o.neckX = lerpN(lx, headAt(o, 0.08) - 0.1 * bump(t - 1.45, 0.3), rec);
  o.neckZ = 0.5 * Math.sin(TAU * 0.62 * lp + 0.3) * loll;
  o.neckY = 0.25 * Math.sin(TAU * 0.45 * lp) * loll;
  o.crack = lerpN(0.12 + 0.3 * Math.pow(phash(Math.floor(t * 14), Math.floor(seed * 100)), 2), 0.35, rec);
  return o;
}

/** Driven off by fire: flinches with an arm up, whirls round (the caller turns it), and scuttles off hunched. */
function flee(o: Pose, t: number, gait: number, v: number, seed: number): Pose {
  walk(o, t, gait, v, seed, GAIT.flee, 'flee');
  const fl = 1 - ss(0.35, 0.9, t), T = o.bodyPitch + o.waist;
  o.shoulderRX = lerpN(T + 1.0, T + 1.7, fl); o.elbowR = lerpN(1.7, 1.9, fl); o.shoulderRZ = lerpN(0.3, 0.35, fl);
  o.shoulderLX = lerpN(o.shoulderLX, T + 1.1, fl); o.elbowL = lerpN(o.elbowL, 1.3, fl);
  const back = frac((t - 1.0) / 2.6) * 2.6;
  o.neckY = t > 1.0 ? -0.85 * bump(back, 0.55) : 0;
  o.neckX += 0.15 * fl;
  o.crack = 0.3 + 0.12 * phash(Math.floor(t * 9), 7) + 0.15 * fl;
  return o;
}

/** The trap's fire: it writhes and stamps, rears, the cracks overloading; freezes at 2.2 s; the glow dies from 2.75 s. */
function burn(o: Pose, t: number, seed: number): Pose {
  const tc = Math.min(t, 2.2);
  const w = ss(0.15, 0.6, tc) * (1 - ss(1.7, 2.05, tc)), rear = ss(1.7, 2.15, tc), jolt = ss(0, 0.2, tc);
  const s1 = Math.sin(TAU * 0.9 * tc), s2 = Math.sin(TAU * 1.3 * tc + 0.5), s3 = Math.sin(TAU * 1.7 * tc + 1.0), s4 = Math.sin(TAU * 3.1 * tc);
  const B = lerpN(lerpN(0.08, -0.06, jolt) + w * (-0.06 + 0.14 * s1), -0.38, rear);
  const W = lerpN(w * 0.16 * s3, -0.24, rear);
  setBody(o, B, W, lerpN(-0.1 + w * 0.04 * s1, -0.04, rear), 0, lerpN(w * (0.15 * s2 + 0.05 * s4), 0.03, rear), 0);
  const k = w * (1 - rear);
  legIK(o, -1, 0.12, RIG.ankleY + 0.14 * k * Math.max(0, Math.sin(TAU * 1.5 * tc)), false);
  legIK(o, 1, -0.12, RIG.ankleY + 0.14 * k * Math.max(0, Math.sin(TAU * 1.5 * tc + PI)), false);
  const fl = ss(0.1, 0.5, tc), hang = B + W + 0.1;
  armSet(o, -1, lerpN(lerpN(hang, 1.35 + 0.85 * Math.sin(TAU * 1.1 * tc), fl), 2.75, rear),
    lerpN(lerpN(0.12, 0.45 + 0.3 * Math.sin(TAU * 0.8 * tc + 1), fl), 0.62, rear), lerpN(lerpN(0.15, 0.9 + 0.6 * Math.sin(TAU * 1.4 * tc), fl), 0.45, rear));
  armSet(o, 1, lerpN(lerpN(hang, 1.35 + 0.85 * Math.sin(TAU * 1.1 * tc + 2.2), fl), 2.75, rear),
    lerpN(lerpN(0.12, 0.45 + 0.3 * Math.sin(TAU * 0.8 * tc + 2.7), fl), 0.62, rear), lerpN(lerpN(0.15, 0.9 + 0.6 * Math.sin(TAU * 1.4 * tc + 1.8), fl), 0.45, rear));
  o.neckX = lerpN(lerpN(headAt(o, 0.08), -0.45 + 0.3 * Math.sin(TAU * 1.4 * tc), fl), -0.85, rear);
  o.neckZ = lerpN(0.35 * Math.sin(TAU * 0.8 * tc) * fl, 0.05, rear);
  o.neckY = lerpN(0.4 * Math.sin(TAU * 0.6 * tc) * fl, 0, rear);
  o.crack = t < 2.75 ? Math.min(1, 0.55 + 0.45 * ss(0, 1.9, t) + 0.05 * Math.sin(t * 41)) : 1 - ss(2.75, 3.8, t);
  return o;
}

/** Dawn: it slows and sags, then sinks as into mud, its arms reaching up, the last of it to go under; buried from 2.8 s. */
function sinkPose(o: Pose, t: number, gait: number, v: number, seed: number): Pose {
  walk(o, t, gait, v, seed, GAIT.patrol, 'patrol');
  const sag = ss(0, 0.8, t), settle = ss(0.4, 0.8, t);
  const fL = lerpN(FOOT_L.f, 0, settle), yL = lerpN(FOOT_L.y, RIG.ankleY, settle), fR = lerpN(FOOT_R.f, 0, settle), yR = lerpN(FOOT_R.y, RIG.ankleY, settle);
  const nx = o.neckX;
  setBody(o, lerpN(o.bodyPitch, 0.28, sag), lerpN(o.waist, 0.4, sag), lerpN(o.bob, -0.22, sag), 0,
    lerpN(o.bodyRoll, 0, sag) + 0.05 * Math.sin(TAU * 0.45 * t) * ss(0.8, 1.4, t), ss(0.8, 2.8, t));
  legIK(o, -1, fL, yL, true); legIK(o, 1, fR, yR, true);
  const up = 2.3 * ss(0.9, 1.9, t) - 0.9 * ss(2.55, 3.0, t), T = o.bodyPitch + o.waist;
  armSet(o, -1, lerpN(o.shoulderLX, T + 0.06, sag) + up, lerpN(0.1, 0.12, sag) + 0.06 * up, lerpN(o.elbowL, 0.2, sag) + 0.05 * up);
  armSet(o, 1, lerpN(o.shoulderRX, T + 0.06, sag) + up, lerpN(0.1, 0.12, sag) + 0.06 * up, lerpN(o.elbowR, 0.2, sag) + 0.05 * up);
  o.neckX = lerpN(nx, headAt(o, 0.5), sag); o.neckY = lerpN(o.neckY, 0, sag); o.neckZ = 0.1 * Math.sin(TAU * 0.3 * t) * sag;
  o.crack = lerpN(o.crack, 0.08, ss(0.3, 2.6, t));
  return o;
}

/** The last lunge: up off its hands, both arms out at the player, the grip closing; then a held, trembling beat. */
function caught(o: Pose, t: number, seed: number): Pose {
  const u = ss(0, 0.28, t), g = ss(0.26, 0.5, t), sh = t > 0.5 ? 0.012 * Math.sin(t * 90) : 0;
  const B = lerpN(0.7, 0.42, u), W = 0.22, k = ss(0.22, 0.48, t);
  // The lunge: a long step in with the left foot, then the right drags up behind as the body carries on over it.
  setBody(o, B, W, lerpN(-0.25, -0.15, u), lerpN(-0.2, 0.12, u) + 0.24 * ss(0.25, 0.5, t), sh, 0);
  legIK(o, -1, lerpN(-0.1, 0.42, u), RIG.ankleY + 0.12 * Math.sin(PI * u), false);
  legIK(o, 1, lerpN(-0.32, -0.02, k), RIG.ankleY + 0.05 * Math.sin(PI * k), false);
  const reach = B + W + 1.27 - RIG.upperRest;
  armSet(o, -1, reach + sh, lerpN(0.3, -0.06, g), lerpN(0.08, 0.45, g));
  armSet(o, 1, reach - sh, lerpN(0.3, -0.06, g), lerpN(0.08, 0.45, g));
  o.neckX = headAt(o, 0.05) + sh; o.neckY = 0; o.neckZ = 0;
  o.crack = Math.min(1, 0.85 + 0.15 * pulseAt(t - 0.26, 0.2) + 0.05 * Math.sin(t * 9));
  return o;
}

/** The pose, unclamped (the checks read this). `vt`: the clock the scream's tremble runs on, t unless given (see spot). */
export function huskPoseRaw(state: MotionState, t: number, gait: number, speed: number, seed: number, out: Pose, vt = t): Pose {
  switch (state) {
    case 'rise': return rise(out, t, seed);
    case 'patrol': return walk(out, t, gait, speed, seed, GAIT.patrol, state);
    case 'investigate': walk(out, t, gait, speed, seed, GAIT.investigate, state); out.neckY = 0.4 * Math.sin(TAU * t / 3.0 + seed); return out;
    case 'spot': return spot(out, t, seed, vt);
    case 'drop': return drop(out, t, seed);
    case 'chase': return crawl(out, t, gait, speed, seed);
    case 'search': return search(out, t, gait, speed, seed);
    case 'sniff': return sniff(out, t, seed);
    case 'flush': return flush(out, t, seed);
    case 'stunned': return stunned(out, t, seed);
    case 'flee': return flee(out, t, gait, speed, seed);
    case 'burn': return burn(out, t, seed);
    case 'sink': return sinkPose(out, t, gait, speed, seed);
    case 'caught': return caught(out, t, seed);
    default: return walk(out, t, gait, speed, seed, GAIT.patrol, 'patrol');
  }
}
/** The pose of `state`, `t` s in, clamped to POSE_LIMITS (a channel that is not finite comes out 0); `vt` as huskPoseRaw's. */
export function huskPose(state: MotionState, t: number, gait: number, speed: number, seed: number, out: Pose, vt = t): Pose {
  return clampPose(huskPoseRaw(state, t, gait, speed, seed, out, vt));
}
// ---- end of per call

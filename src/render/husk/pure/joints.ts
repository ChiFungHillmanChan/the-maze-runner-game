// The Husk's 13 rigid parts as numbers: the approved motion mockup's joint layout (docs/superpowers/specs/2026-11-29-husk-
// motion/mockup-motion.html: PIV, JOINT_OF, buildRig and applyPose), composed without three.js. Pure: no three, no DOM, no
// clock, no allocation per call (module scratch only), so the herd runs it per figure per frame into its joint texture.
// tests/render/husk/joints.test.ts holds every part to the mockup's own three.js rig, run from its text, within 1e-5.
//
// Each part's transform maps a vertex authored in figure rest space (the figure stands on y = 0 facing -z, its left -x)
// to where the pose puts it, still in the figure's frame (three's instance matrix places the figure after). It is the
// part's joint's matrixWorld times the inverse of its bind (the joint's place at rest, PIV): a mat3x4, three rows of
// [R | t], row-major, 12 numbers. A figure's 13 of them, in JOINTS order, are one row of the herd's joint texture
// (JOINT_LEN * 3 RGBA texels: row k of part p at texel p * 3 + k).
//
// The joints, as applyPose sets them (three.js Euler XYZ unless said), each placed at its pivot less its parent's:
//   sink    y -sink * RIG.bury, holding everything
//   pelvis  at (0, hipY + bob, -fwd), turned (-bodyPitch, 0, bodyRoll)
//   waist   x -waist                       neck  YXZ (-neckX, neckY, neckZ)
//   shoulders (shoulderX, 0, -shoulderLZ | +shoulderRZ)                  elbows  x +elbow
//   hips    z -bodyRoll (the counter-roll: the legs hang plumb), then x +hip   knees  x -knee
//   ankles  x clamp(-(hip - bodyPitch - knee), -1, 1): the feet stay level
// The parts follow them (JOINT_OF): the torso the waist, the head the neck, the upper arms the shoulders, the forearms
// the elbows, the thighs the hips, the shins the knees, the feet the ankles; the pelvis its own.

import { CORE_AT, type V3 } from './frame';
import { P, RIG, type Vec } from './motion';

/** The parts in texel order: each one's index is its aPart, and a parent comes before its children. */
export const JOINTS = Object.freeze([
  'pelvis', 'torso', 'head', 'upperL', 'foreL', 'upperR', 'foreR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR',
] as const);
export type Part = (typeof JOINTS)[number];
/** How many parts a figure has: a joint texture row holds JOINT_LEN * 3 texels. */
export const JOINT_LEN = 13;
/** Numbers in one part's transform (a mat3x4), and in a figure's 13. */
export const JOINT_FLOATS = 12;
export const POSED_FLOATS = JOINT_LEN * JOINT_FLOATS;
/** Each part's index in JOINTS: its aPart. */
export const PART = Object.freeze({
  pelvis: 0, torso: 1, head: 2, upperL: 3, foreL: 4, upperR: 5, foreR: 6, thighL: 7, shinL: 8, footL: 9, thighR: 10, shinR: 11, footR: 12,
} as const satisfies Record<Part, number>);

/** The joints' pivots at rest, in the figure's frame (the mockup's PIV, its sides written out: L is s = -1). */
export const PIV = Object.freeze({
  pelvis: [0, 1.03, 0], waist: [0, 1.12, 0], neck: [0, 2.06, 0],
  hipL: [-1 * 0.12, 1.03, -0.01], hipR: [1 * 0.12, 1.03, -0.01],
  kneeL: [-1 * 0.12, 0.56, -0.01], kneeR: [1 * 0.12, 0.56, -0.01],
  ankleL: [-1 * 0.12, 0.08, -0.01], ankleR: [1 * 0.12, 0.08, -0.01],
  shoulderL: [-1 * 0.28, 1.95, 0.01], shoulderR: [1 * 0.28, 1.95, 0.01],
  elbowL: [-1 * 0.31, 1.29, 0.03], elbowR: [1 * 0.31, 1.29, 0.03],
} as const satisfies Record<string, V3>);
export type Joint = keyof typeof PIV;

/** The joint each part follows (the mockup's JOINT_OF). */
export const JOINT_OF = Object.freeze({
  pelvis: 'pelvis', torso: 'waist', head: 'neck', upperL: 'shoulderL', upperR: 'shoulderR', foreL: 'elbowL', foreR: 'elbowR',
  thighL: 'hipL', thighR: 'hipR', shinL: 'kneeL', shinR: 'kneeR', footL: 'ankleL', footR: 'ankleR',
} as const satisfies Record<Part, Joint>);

/** The part each part's joint hangs from (-1: the sink, the figure's root). */
const PARENT: Readonly<Record<Part, Part | null>> = {
  pelvis: null, torso: 'pelvis', head: 'torso', upperL: 'torso', foreL: 'upperL', upperR: 'torso', foreR: 'upperR',
  thighL: 'pelvis', shinL: 'thighL', footL: 'shinL', thighR: 'pelvis', shinR: 'thighR', footR: 'shinR',
};

/** Each part's pivot (its joint's place at rest), three numbers a part in JOINTS order: what its bind undoes. */
export const PART_PIVOT: Float64Array = new Float64Array(JOINT_LEN * 3);
/** Each part's joint's place less its parent's (buildRig's joint position), three numbers a part. */
const OFFSET = new Float64Array(JOINT_LEN * 3);
for (let i = 0; i < JOINT_LEN; i++) {
  const part = JOINTS[i], piv = PIV[JOINT_OF[part]], up = PARENT[part], at = up === null ? [0, 0, 0] : PIV[JOINT_OF[up]];
  for (let c = 0; c < 3; c++) {
    PART_PIVOT[i * 3 + c] = piv[c];
    OFFSET[i * 3 + c] = piv[c] - at[c];
  }
}

const PELVIS = PART.pelvis, TORSO = PART.torso, HEAD = PART.head;
/** The core's place in the waist's frame (buildRig's core.position). */
const CORE_X = CORE_AT[0] - PIV.waist[0], CORE_Y = CORE_AT[1] - PIV.waist[1], CORE_Z = CORE_AT[2] - PIV.waist[2];

/** Each part's joint's matrixWorld in the figure's frame, rows [R | t]: the scratch, made once. */
const W = new Float64Array(JOINT_LEN * JOINT_FLOATS);

// ---- per call
/** W[d] = W[p] · T(OFFSET[d]): the joint placed at its pivot less its parent's, not yet turned. */
function place(d: number, p: number): void {
  const a = p * 12, b = d * 12, x = OFFSET[d * 3], y = OFFSET[d * 3 + 1], z = OFFSET[d * 3 + 2];
  for (let r = 0; r < 3; r++) {
    const o = a + r * 4, q = b + r * 4, m0 = W[o], m1 = W[o + 1], m2 = W[o + 2];
    W[q] = m0; W[q + 1] = m1; W[q + 2] = m2;
    W[q + 3] = m0 * x + m1 * y + m2 * z + W[o + 3];
  }
}
/** W[d]'s turn times a turn of `a` about its own x (three's Euler: R = Rx · Ry · Rz for XYZ, Ry · Rx · Rz for YXZ). */
function turnX(d: number, a: number): void {
  const c = Math.cos(a), s = Math.sin(a);
  for (let r = 0; r < 3; r++) { const i = d * 12 + r * 4, u = W[i + 1], v = W[i + 2]; W[i + 1] = u * c + v * s; W[i + 2] = v * c - u * s; }
}
function turnY(d: number, a: number): void {
  const c = Math.cos(a), s = Math.sin(a);
  for (let r = 0; r < 3; r++) { const i = d * 12 + r * 4, u = W[i], v = W[i + 2]; W[i] = u * c - v * s; W[i + 2] = u * s + v * c; }
}
function turnZ(d: number, a: number): void {
  const c = Math.cos(a), s = Math.sin(a);
  for (let r = 0; r < 3; r++) { const i = d * 12 + r * 4, u = W[i], v = W[i + 1]; W[i] = u * c + v * s; W[i + 1] = v * c - u * s; }
}
/** The pelvis under the sink, and the waist: what the torso, the head and the arms hang from. */
function body(pose: Float32Array, at: number): void {
  const o = PELVIS * 12;
  W[o] = 1; W[o + 1] = 0; W[o + 2] = 0; W[o + 3] = 0;
  W[o + 4] = 0; W[o + 5] = 1; W[o + 6] = 0; W[o + 7] = PIV.pelvis[1] + pose[at + P.bob] - pose[at + P.sink] * RIG.bury;
  W[o + 8] = 0; W[o + 9] = 0; W[o + 10] = 1; W[o + 11] = -pose[at + P.fwd];
  turnX(PELVIS, -pose[at + P.bodyPitch]);
  turnZ(PELVIS, pose[at + P.bodyRoll]);
  place(TORSO, PELVIS);
  turnX(TORSO, -pose[at + P.waist]);
}
/** An arm from the waist: the shoulder turned (x, 0, z), the elbow bent by e. */
function arm(upper: number, fore: number, x: number, z: number, e: number): void {
  place(upper, TORSO);
  turnX(upper, x);
  turnZ(upper, z);
  place(fore, upper);
  turnX(fore, e);
}
/** A leg from the pelvis: the counter-roll and the hip, the knee, the ankle keeping the foot level. */
function leg(thigh: number, shin: number, foot: number, roll: number, pitch: number, hip: number, knee: number): void {
  place(thigh, PELVIS);
  turnZ(thigh, -roll);
  turnX(thigh, hip);
  place(shin, thigh);
  turnX(shin, -knee);
  place(foot, shin);
  turnX(foot, Math.min(1.0, Math.max(-1.0, -(hip - pitch - knee))));
}
/** Part p's transform into out at `at`: its joint's world times the inverse of its bind, so t less R · pivot. */
function unbind(p: number, out: Float32Array, at: number): void {
  const x = PART_PIVOT[p * 3], y = PART_PIVOT[p * 3 + 1], z = PART_PIVOT[p * 3 + 2];
  for (let r = 0; r < 3; r++) {
    const i = p * 12 + r * 4, q = at + r * 4, a = W[i], b = W[i + 1], c = W[i + 2];
    out[q] = a; out[q + 1] = b; out[q + 2] = c; out[q + 3] = W[i + 3] - (a * x + b * y + c * z);
  }
}

/**
 * The 13 parts' transforms under the packed pose at pose[poseAt..] (motion.ts' POSE_LEN numbers in P's order), written
 * into out[outAt..outAt + POSED_FLOATS), JOINTS order, each three rows of [R | t]. The pose's crack is not read.
 */
export function composeJoints(pose: Float32Array, poseAt: number, out: Float32Array, outAt: number): void {
  const pitch = pose[poseAt + P.bodyPitch], roll = pose[poseAt + P.bodyRoll];
  body(pose, poseAt);
  place(HEAD, TORSO);
  turnY(HEAD, pose[poseAt + P.neckY]);
  turnX(HEAD, -pose[poseAt + P.neckX]);
  turnZ(HEAD, pose[poseAt + P.neckZ]);
  arm(PART.upperL, PART.foreL, pose[poseAt + P.shoulderLX], -pose[poseAt + P.shoulderLZ], pose[poseAt + P.elbowL]);
  arm(PART.upperR, PART.foreR, pose[poseAt + P.shoulderRX], pose[poseAt + P.shoulderRZ], pose[poseAt + P.elbowR]);
  leg(PART.thighL, PART.shinL, PART.footL, roll, pitch, pose[poseAt + P.hipL], pose[poseAt + P.kneeL]);
  leg(PART.thighR, PART.shinR, PART.footR, roll, pitch, pose[poseAt + P.hipR], pose[poseAt + P.kneeR]);
  for (let p = 0; p < JOINT_LEN; p++) unbind(p, out, outAt + p * 12);
}

/** The rest pose's 13 transforms (every one the identity: the figure as authored) into out[outAt..]. */
export function restJoints(out: Float32Array, outAt: number): void {
  for (let p = 0; p < JOINT_LEN; p++) {
    const q = outAt + p * 12;
    for (let c = 0; c < 12; c++) out[q + c] = c === 0 || c === 5 || c === 10 ? 1 : 0;
  }
}

/**
 * The chest's core under the packed pose at pose[poseAt..]: CORE_AT carried by the torso (the waist's joint), in the
 * figure's frame, into out[0..2]. For the pool's lights, so the light rides the moving chest.
 */
export function coreAt(pose: Float32Array, poseAt: number, out: Vec): void {
  body(pose, poseAt);
  const o = TORSO * 12;
  for (let r = 0; r < 3; r++) {
    const i = o + r * 4;
    out[r] = W[i] * CORE_X + W[i + 1] * CORE_Y + W[i + 2] * CORE_Z + W[i + 3];
  }
}
// ---- end of per call

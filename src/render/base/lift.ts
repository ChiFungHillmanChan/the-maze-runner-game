import * as THREE from 'three';
import { HATCH_WINCH } from '../../core/baseLayout';

// The hatch's lift, as numbers: the sheave over the shaft, the winch's drum beside it, the plane the rope runs in, and the
// pure maths the parts and their turning are built from. All in the hatch's frame (render/base/solid's frameOf): x along
// its front, +z out of it, the origin at its middle on the ground. Imports only three and the layout, so base.ts and yard.ts
// share these without importing each other.

const T = HATCH_WINCH.turn;

/** The sheave's axle height. */
export const PULLEY_Y = 4.05;
/** The rope's radius round the sheave (the groove's bottom). */
export const SHEAVE_R = 0.4;
/** The rope's radius round the drum (the coil's). */
export const COIL_R = 0.2;
/** The drum's axle height. */
export const DRUM_Y = 0.75;
/** The rope's own radius. */
export const ROPE_R = 0.035;
/** The capping beam's underside. */
export const BEAM_Y = 4.55;

type V3 = readonly [number, number, number];

/** The run direction, level, away from the shaft toward the winch. */
export const RUN: V3 = [Math.sin(T), 0, Math.cos(T)];
/** The axle direction of both wheels: ŷ × RUN. */
export const AXLE: V3 = [Math.cos(T), 0, -Math.sin(T)];
/** The sheave's middle: SHEAVE_R along the run from the shaft's axis, so the rope hangs on that axis. */
export const SHEAVE_AT: V3 = [SHEAVE_R * RUN[0], PULLEY_Y, SHEAVE_R * RUN[2]];
/** The drum's middle: the winch's reach along the run. */
export const DRUM_AT: V3 = [HATCH_WINCH.reach * RUN[0], DRUM_Y, HATCH_WINCH.reach * RUN[2]];

const UP = new THREE.Vector3(0, 1, 0);

/** A frame in the hatch frame: turned by T about y, then moved to `at`. Its local x is AXLE and its local z is RUN. */
export function turnedFrame(at: V3): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(at[0], at[1], at[2]), new THREE.Quaternion().setFromAxisAngle(UP, T), new THREE.Vector3(1, 1, 1));
}

/** The most a rope point's step round the sheave may be, metres. */
const ARC_STEP = 0.09;

/**
 * The rope's static run, in the hatch frame: from its tangent point on the drum's coil, straight up to its tangent point on
 * the sheave, over the sheave's top, and down to the hanging point (0, PULLEY_Y, 0) on the shaft's axis. The line is the
 * upper external tangent of the two circles, found in the run plane (s along RUN, y up).
 */
export function ropeRun(): THREE.Vector3[] {
  const c1s = SHEAVE_R, c1y = PULLEY_Y, c2s = HATCH_WINCH.reach, c2y = DRUM_Y;
  const ds = c2s - c1s, dy = c2y - c1y, len = Math.hypot(ds, dy);
  const ux = ds / len, uy = dy / len;
  const cosA = (SHEAVE_R - COIL_R) / len, sinA = Math.sqrt(1 - cosA * cosA);
  // The two candidate normals, cosA·û ± sinA·û⊥ with û⊥ = (−û.y, û.s): the one that leans up and out.
  let ns = 0, ny = 0;
  for (const sg of [1, -1]) {
    const s = cosA * ux - sg * sinA * uy, y = cosA * uy + sg * sinA * ux;
    if (s > 0 && y > 0) { ns = s; ny = y; }
  }
  const at = (s: number, y: number): THREE.Vector3 => new THREE.Vector3(s * RUN[0], y, s * RUN[2]);
  const out = [at(c2s + COIL_R * ns, c2y + COIL_R * ny), at(c1s + SHEAVE_R * ns, c1y + SHEAVE_R * ny)];
  // Over the sheave from the tangent point (angle a0) up through π/2 to π, where the rope hangs.
  const a0 = Math.atan2(ny, ns);
  const steps = Math.ceil(((Math.PI - a0) * SHEAVE_R) / ARC_STEP);
  for (let i = 1; i < steps; i++) {
    const a = a0 + ((Math.PI - a0) * i) / steps;
    out.push(at(c1s + SHEAVE_R * Math.cos(a), c1y + SHEAVE_R * Math.sin(a)));
  }
  out.push(new THREE.Vector3(0, PULLEY_Y, 0));
  return out;
}

/**
 * The turn of the sheave and of the drum, in radians about AXLE (right-handed), when `travel` metres of rope (≥ 0) have been
 * paid out past the car's top stop: the rope's speed over each wheel's radius, both turning backward.
 */
export function wheelTurns(travel: number): { sheave: number; drum: number } {
  return { sheave: -travel / SHEAVE_R, drum: -travel / COIL_R };
}

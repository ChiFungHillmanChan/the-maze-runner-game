import { blinkAmount } from '../../../people/faces';

// Life after the mixer, as numbers (no three.js): a person breathes, shifts their weight, looks at the player within
// about 4 m (the eyes first, then the head after them, eased) and blinks. lifeStep runs per person per frame, so it
// makes nothing: it writes the frame's numbers into the caller's LifeState and LifeOut. applyLife (../life.ts) puts them
// on the bones and on the face's holders.

/**
 * The look's reach and limits, in metres, radians and seconds:
 *   - range: the eye is looked at from nearer than this;
 *   - headYawMax, headPitchMax: the most the neck and head turn together, off the body's facing;
 *   - neckShare: the neck's share of that turn, the head taking the rest;
 *   - eyeYawMax, eyePitchMax: the most the eyes turn in the head (the body shader's own clamp);
 *   - easeS: the head's exponential ease to its target, its time constant;
 *   - behind: past this angle off the facing, there is no look.
 */
export const LIFE = { range: 4, headYawMax: 1.0, headPitchMax: 0.45, neckShare: 0.4, eyeYawMax: 0.35, eyePitchMax: 0.25, easeS: 0.35, behind: 2.1 } as const;

/** One person's look, kept from frame to frame: the head's turn (with the neck's), and the eyes' in the head. */
export interface LifeState { yaw: number; pitch: number; eyeYaw: number; eyePitch: number }

/**
 * One frame's life, for applyLife: breath and sway each in [-1, 1]; the neck's and the head's own shares of the look
 * and the eyes' turn in the head, in radians (yaw + toward the body's +x, its left; pitch + up); the blink, 0 open to
 * 1 shut.
 */
export interface LifeOut {
  breath: number; sway: number;
  neckYaw: number; neckPitch: number; headYaw: number; headPitch: number;
  eyeYaw: number; eyePitch: number;
  blink: number;
}

// LIFE's numbers, read once: the per-call code reads no field of an object (tests/render/husk/joints.test.ts).
const RANGE = LIFE.range, HEAD_YAW_MAX = LIFE.headYawMax, HEAD_PITCH_MAX = LIFE.headPitchMax, NECK_SHARE = LIFE.neckShare;
const EYE_YAW_MAX = LIFE.eyeYawMax, EYE_PITCH_MAX = LIFE.eyePitchMax, EASE_S = LIFE.easeS, BEHIND = LIFE.behind;

/** The eyes' ease to their target while they look: four times the head's, so they get there first and it follows. */
const EYE_EASE_S = EASE_S / 4;
/** A breath's length, in seconds (15 a minute), and a sway's, a slow shift of weight from foot to foot. */
const BREATH_S = 4, SWAY_S = 7;
/** How far each person's own pace is off those, at most, either way: a share of the length, from the seed. */
const PACE_SPREAD = 0.1;

const TAU = 2 * Math.PI;
const TWO_32 = 4294967296;

// ---- per call

/** `v` clamped to [-max, max]. */
function clampTo(v: number, max: number): number {
  return v > max ? max : v < -max ? -max : v;
}

/**
 * One person's life for one frame: their look stepped `dt` seconds on (`s`), and the frame's numbers into `out`.
 *
 *   - `t`: the people view's seconds, which breath, sway and blink are pure functions of; `seed`: the person's own
 *     (blinkSeed), which gives them their own phase and pace.
 *   - `(dx, dy, dz)`: the eye (the player's, or the camera's) less the head, in the world.
 *   - `facing`: the body's world yaw, as its root's rotation.y (three's turn about +y; the model faces +z, so it faces
 *     (sin facing, 0, cos facing)).
 *   - `standing`: false for a body sitting, lying or kneeling, whose weight does not shift: its sway is 0.
 *
 * The look: an eye nearer than LIFE.range and no more than LIFE.behind off the facing is looked at. The head (the neck
 * its share, LIFE.neckShare) eases to the eye's bearing and rise, clamped to LIFE.headYawMax and headPitchMax, by an
 * exponential ease of LIFE.easeS; the eyes lead, easing four times as fast to what the head has yet to turn, clamped
 * to eyeYawMax and eyePitchMax, so they get there first and come back to the head's front as it arrives. With no look
 * (too far, behind, or no eye), the head and the eyes both ease back to the front at the head's pace: no step is ever
 * more than dt/easeS of the gap, so nothing snaps, and an eye passing behind the body (Review Focus 4) is let go of
 * there, never chased round through ±180°.
 */
export function lifeStep(s: LifeState, t: number, dt: number, seed: number, dx: number, dy: number, dz: number, facing: number, standing: boolean, out: LifeOut): void {
  const time = Number.isFinite(t) ? t : 0;
  // Breath and sway: slow sines, each person's own phase and pace from the seed's two halves.
  const a = (seed >>> 0) / TWO_32, b = (Math.imul(seed, 0x9e3779b1) >>> 0) / TWO_32;
  out.breath = Math.sin(TAU * (time / (BREATH_S * (1 + PACE_SPREAD * (2 * a - 1))) + a));
  out.sway = standing ? Math.sin(TAU * (time / (SWAY_S * (1 + PACE_SPREAD * (2 * b - 1))) + b)) : 0;
  out.blink = blinkAmount(seed, t);

  // The look's target: the eye's bearing off the facing and its rise, if it is near and not behind.
  let lookYaw = 0, lookPitch = 0, looking = false;
  const flat = Math.sqrt(dx * dx + dz * dz);
  if (Math.sqrt(flat * flat + dy * dy) < RANGE) {
    let bearing = 0;
    if (flat > 1e-9) {
      bearing = Math.atan2(dx, dz) - facing;
      bearing -= TAU * Math.round(bearing / TAU); // into [-π, π]
    }
    if (bearing <= BEHIND && bearing >= -BEHIND) {
      looking = true;
      lookYaw = bearing;
      lookPitch = Math.atan2(dy, flat);
    }
  }

  // The head eases to its share of the look; the eyes to what it has still to turn, faster, or home with it.
  const k = dt > 0 ? 1 - Math.exp(-dt / EASE_S) : 0;
  s.yaw += (clampTo(lookYaw, HEAD_YAW_MAX) - s.yaw) * k;
  s.pitch += (clampTo(lookPitch, HEAD_PITCH_MAX) - s.pitch) * k;
  if (looking) {
    const kEye = dt > 0 ? 1 - Math.exp(-dt / EYE_EASE_S) : 0;
    s.eyeYaw += (clampTo(lookYaw - s.yaw, EYE_YAW_MAX) - s.eyeYaw) * kEye;
    s.eyePitch += (clampTo(lookPitch - s.pitch, EYE_PITCH_MAX) - s.eyePitch) * kEye;
  } else {
    s.eyeYaw -= s.eyeYaw * k;
    s.eyePitch -= s.eyePitch * k;
  }

  out.neckYaw = NECK_SHARE * s.yaw;
  out.headYaw = s.yaw - out.neckYaw;
  out.neckPitch = NECK_SHARE * s.pitch;
  out.headPitch = s.pitch - out.neckPitch;
  out.eyeYaw = s.eyeYaw;
  out.eyePitch = s.eyePitch;
}

// ---- end of per call

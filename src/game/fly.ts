import { CONFIG } from '../config';
import { N } from '../core/grid';
import type { StoryCam } from '../render/scene';
import { VIEW_FOV } from '../render/scene';
import { LOOK_RATE, type MoveInput, type PlayerState } from './player';

/**
 * The dev god mode's flight (?debug=1 in a dev build, the V key): the camera flies free, through walls, and the player
 * goes with it (x and z), so the Husks, the music and the use prompts follow where you fly; V again lands you there.
 */

/** Metres a second at a plain flight; Shift flies FLY.boost times that. */
export const FLY = {
  speed: 14,
  boost: 6,
  /** The eye never goes below this, nor above `ceiling`. */
  floor: 0.3,
  ceiling: 700,
  /** How far past the maze's edge the flight may go, in metres. */
  margin: 300,
  /** Nearly straight up or down, so the maze can be looked at from above. */
  maxPitch: 1.55,
} as const;

/** The flight: the eye's height. x and z are the player's own. */
export interface FlyState {
  y: number;
}

/** What one flight step reads: the walk's keys, and Space (rise) and C (sink) held. */
export interface FlyInput extends Pick<MoveInput, 'forward' | 'strafe' | 'sprint' | 'lookDX' | 'lookDY'> {
  rise?: boolean;
  sink?: boolean;
}

const HALF = (N * CONFIG.CELL) / 2;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Takes off from where the player stands, eye height `eye`. */
export function takeOff(p: PlayerState, eye: number): FlyState {
  p.crouched = false;
  return { y: eye };
}

/**
 * One step of flight: look as the walk does (but nearly straight up or down), then fly where the eye looks, W and S
 * along the look itself, A and D level, Space and C straight up and down. No walls, no stamina, no noise.
 */
export function stepFly(p: PlayerState, fly: FlyState, input: FlyInput, dt: number, sensitivity = LOOK_RATE): void {
  p.yaw += input.lookDX * sensitivity;
  p.pitch = clamp(p.pitch - input.lookDY * sensitivity, -FLY.maxPitch, FLY.maxPitch);
  const speed = FLY.speed * (input.sprint ? FLY.boost : 1) * dt;
  const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw), cp = Math.cos(p.pitch), sp = Math.sin(p.pitch);
  const f = input.forward, s = input.strafe, u = (input.rise ? 1 : 0) - (input.sink ? 1 : 0);
  // forward along the look (sin yaw cos pitch, sin pitch, -cos yaw cos pitch); right (cos yaw, 0, sin yaw); up +y.
  let dx = f * sy * cp + s * cy, dy = f * sp + u, dz = -f * cy * cp + s * sy;
  const len = Math.hypot(dx, dy, dz);
  if (len > 1) (dx /= len), (dy /= len), (dz /= len);
  const lim = HALF + FLY.margin;
  p.x = clamp(p.x + dx * speed, -lim, lim);
  p.z = clamp(p.z + dz * speed, -lim, lim);
  fly.y = clamp(fly.y + dy * speed, FLY.floor, FLY.ceiling);
  p.crouched = false;
  p.noisy = false;
  p.winded = false;
  p.stamina = 1;
}

/** The camera for a flight frame, written into `out`: at the eye, looking the player's way. */
export function flyCamera(p: PlayerState, fly: FlyState, out: StoryCam): StoryCam {
  const cp = Math.cos(p.pitch);
  out.x = p.x;
  out.y = fly.y;
  out.z = p.z;
  out.lookX = p.x + Math.sin(p.yaw) * cp;
  out.lookY = fly.y + Math.sin(p.pitch);
  out.lookZ = p.z - Math.cos(p.yaw) * cp;
  out.fov = VIEW_FOV;
  return out;
}

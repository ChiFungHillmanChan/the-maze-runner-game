import { CONFIG } from '../config';
import { cellCenter } from '../core/grid';
import { resolveCircle, type BoxSource } from './collision';

export interface PlayerState {
  x: number;
  z: number;
  /** 0 faces north (-z); grows clockwise seen from above. */
  yaw: number;
  pitch: number;
  /** 0..1 */
  stamina: number;
  /** Seconds since the player last sprinted. */
  sinceSprint: number;
  /** True on a step where the player sprinted: Husks within the noise radius hear it. */
  noisy: boolean;
  /** Shift held with the bar empty: no sprint, however far the bar refills, until Shift is let go (like the R10 breath latch). */
  winded: boolean;
}

export interface MoveInput {
  /** -1..1 */
  forward: number;
  /** -1..1, positive is right */
  strafe: number;
  sprint: boolean;
  lookDX: number;
  lookDY: number;
}

/** Radians of turn per pixel of mouse travel at sensitivity 1. */
export const LOOK_RATE = 0.0022;
/** How far (radians) the player can look up or down from level: about 80°. */
export const MAX_PITCH = 1.4;
/** Longest single move between collision checks; well under a wall's 0.6 m thickness plus the radius. */
const MAX_SUBSTEP = 0.25;

export function newPlayer(c: number): PlayerState {
  const ctr = cellCenter(c);
  return { x: ctr.x, z: ctr.z, yaw: 0, pitch: 0, stamina: 1, sinceSprint: 0, noisy: false, winded: false };
}

export function stepPlayer(p: PlayerState, input: MoveInput, boxes: BoxSource, dt: number, sensitivity = LOOK_RATE): void {
  const P = CONFIG.PLAYER;
  p.yaw += input.lookDX * sensitivity;
  p.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, p.pitch - input.lookDY * sensitivity));

  // forward = (sin yaw, -cos yaw), right = (cos yaw, sin yaw); diagonals are not faster.
  const len = Math.hypot(input.forward, input.strafe);
  const moving = len > 0;
  const scale = len > 1 ? 1 / len : 1;
  const f = input.forward * scale, s = input.strafe * scale;
  const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw);
  const dirX = f * sin + s * cos;
  const dirZ = -f * cos + s * sin;

  if (!input.sprint) p.winded = false;
  else if (p.stamina <= 0) p.winded = true;
  // A sprint under way runs on to an empty bar; a new one needs sprintResume, so a tap on a near-empty bar is quiet.
  const enough = p.noisy ? p.stamina > 0 : p.stamina >= P.sprintResume;
  const sprinting = input.sprint && !p.winded && enough && moving;
  const speed = sprinting ? P.sprint : P.walk;
  const dx = dirX * speed * dt, dz = dirZ * speed * dt;
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / MAX_SUBSTEP));
  for (let i = 0; i < n; i++) {
    const r = resolveCircle(p.x + dx / n, p.z + dz / n, P.radius, boxes(p.x, p.z));
    p.x = r.x;
    p.z = r.z;
  }

  if (sprinting) {
    p.stamina = Math.max(0, p.stamina - dt / P.sprintSeconds);
    p.sinceSprint = 0;
  } else {
    p.sinceSprint += dt;
    if (p.sinceSprint >= P.regenDelay) p.stamina = Math.min(1, p.stamina + dt / P.regenSeconds);
  }
  p.noisy = sprinting;
}

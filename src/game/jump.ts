import { CONFIG } from '../config';
import { resolveCircle, type BoxSource } from './collision';
import type { MoveInput, PlayerState } from './player';

// The jump (Space, or the touch Jump button): a flight of CONFIG.JUMP.air s on a parabola, with the feet back at the
// take-off height as it ends. On the wall tops it is a long jump, 2 cells from a walk and 3 from a sprint, the way the
// walk leans; on the ground a hop at the speed you had, walls and all. Where it lands is the story's (beats/climb: a top
// within reach, or a fall); Game steps the flight and lifts the eye and your figure by its height. Pure.

/** Metres per second per second, the flight's fall. */
export const GRAVITY = 9.8;

/** A jump in the air: `t` s since take-off, the move each second, its peak and its height now over the take-off. */
export interface Flight {
  t: number;
  duration: number;
  vx: number;
  vz: number;
  /** The height at the middle of the flight: GRAVITY times air squared over 8 (1.225 m for a second). */
  peak: number;
  /** The height over the take-off now: 0 as it starts and as it lands. */
  h: number;
  /** A long jump, off a top (walkCells or sprintCells); else a hop. */
  long: boolean;
}

/** The way `p` walks with `move` (a unit vector, or 0, 0 standing still), and how hard the stick leans (at most 1). */
function walkDir(p: Pick<PlayerState, 'yaw'>, move: Pick<MoveInput, 'forward' | 'strafe'>): { x: number; z: number; lean: number } {
  const len = Math.hypot(move.forward, move.strafe);
  if (len === 0) return { x: 0, z: 0, lean: 0 };
  const f = move.forward / len, s = move.strafe / len, sin = Math.sin(p.yaw), cos = Math.cos(p.yaw);
  // As stepPlayer: forward = (sin yaw, -cos yaw), right = (cos yaw, sin yaw).
  return { x: f * sin + s * cos, z: -f * cos + s * sin, lean: Math.min(1, len) };
}

/**
 * A jump from where `p` stands, walking with `move`. `sprinting`: the step before it sprinted (PlayerState.noisy). On a
 * top (`onTop`) it carries walkCells or sprintCells cells the way the walk goes, however lightly the stick leans; on the
 * ground it keeps the walk's own speed (a crouch's, a sprint's, a half-leaned stick's). Standing still it goes up and
 * down where it is.
 */
export function startJump(p: PlayerState, move: Pick<MoveInput, 'forward' | 'strafe'>, sprinting: boolean, onTop: boolean): Flight {
  const J = CONFIG.JUMP, P = CONFIG.PLAYER, d = walkDir(p, move);
  const long = onTop || !J.groundHop;
  const speed = long
    ? ((sprinting ? J.sprintCells : J.walkCells) * CONFIG.CELL) / J.air
    : (sprinting ? P.sprint : p.crouched ? CONFIG.CROUCH.walk : P.walk) * p.paceScale * d.lean;
  return { t: 0, duration: J.air, vx: d.x * speed + 0, vz: d.z * speed + 0, peak: (GRAVITY * J.air ** 2) / 8, h: 0, long };
}

/** `dt` s more of `f`: its height then, and whether it has landed (never past its duration). */
export function stepFlight(f: Flight, dt: number): { h: number; landed: boolean } {
  const air = f.duration;
  f.t = f.t + dt >= air - 1e-9 ? air : f.t + dt;
  const u = f.t / air;
  f.h = f.t >= air ? 0 : 4 * f.peak * u * (1 - u);
  return { h: f.h, landed: f.t >= air };
}

/** Longest single move between collision checks, as stepPlayer's. */
const MAX_SUBSTEP = 0.25;

/**
 * One step of `p` in the air: carried by `f` for what is left of its flight within `dt`, through the walls `boxes` give
 * (the ground's), or through nothing (null: up on the tops, where the story says what holds you). Its height and
 * whether it landed, as stepFlight.
 */
export function flyStep(p: PlayerState, f: Flight, boxes: BoxSource | null, dt: number): { h: number; landed: boolean } {
  const used = Math.max(0, Math.min(dt, f.duration - f.t));
  const dx = f.vx * used, dz = f.vz * used;
  if (boxes === null) {
    p.x += dx;
    p.z += dz;
  } else {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / MAX_SUBSTEP));
    for (let i = 0; i < n; i++) {
      const r = resolveCircle(p.x + dx / n, p.z + dz / n, CONFIG.PLAYER.radius, boxes(p.x, p.z));
      p.x = r.x;
      p.z = r.z;
    }
  }
  return stepFlight(f, dt);
}

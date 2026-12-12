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
  /** Crouching (ruling C3): slower and quieter, and low cover hides them from the whisperers (people/cover). */
  crouched: boolean;
  /**
   * A full bar sprints for PLAYER.sprintSeconds times this: 1, or MEALS.sprintBonus the day after a meal (people/state
   * sprintScaleOn; base life sets it each step).
   */
  sprintScale: number;
  /** What the story's rules let the walk be (StoryRules.pace, followRules): 1, or RESCUE.pace while Ivo is carried. Every speed is times this. */
  paceScale: number;
  /** Whether the story's rules let the player sprint at all (StoryRules.sprint): Shift is a walk while it says no. */
  sprintAllowed: boolean;
}

/** The story's rules (StoryRules, from StorySystem.rules()) for the walk: Game sets them on the player each step. */
export function followRules(p: PlayerState, rules: { readonly pace: number; readonly sprint: boolean }): void {
  p.paceScale = rules.pace;
  p.sprintAllowed = rules.sprint;
}

export interface MoveInput {
  /** -1..1 */
  forward: number;
  /** -1..1, positive is right */
  strafe: number;
  sprint: boolean;
  lookDX: number;
  lookDY: number;
  /** C or the Crouch button, once per press: crouch, or stand up again. */
  crouch: boolean;
  /**
   * Space or the touch Jump button, once per press (game/jump: Game flies it; stepPlayer leaves it be). Input.poll sets
   * it only on a press, so a frame made by hand may leave it out, as none.
   */
  jump?: boolean;
}

/** Radians of turn per pixel of mouse travel at sensitivity 1. */
export const LOOK_RATE = 0.0022;
/** How far (radians) the player can look up or down from level: about 80°. */
export const MAX_PITCH = 1.4;
/** Longest single move between collision checks; well under a wall's 0.6 m thickness plus the radius. */
const MAX_SUBSTEP = 0.25;

export function newPlayer(c: number): PlayerState {
  const ctr = cellCenter(c);
  return { x: ctr.x, z: ctr.z, yaw: 0, pitch: 0, stamina: 1, sinceSprint: 0, noisy: false, winded: false, crouched: false, sprintScale: 1,
    paceScale: 1, sprintAllowed: true,
  };
}

/**
 * The look alone, as a step turns it: yaw by the mouse's (or a finger's) x travel, pitch by its y, held to MAX_PITCH.
 * Nothing else moves: the gun's step at the exit (StoryRules.armed) turns the view and never walks.
 */
export function lookOnly(p: PlayerState, input: Pick<MoveInput, 'lookDX' | 'lookDY'>, sensitivity = LOOK_RATE): void {
  p.yaw += input.lookDX * sensitivity;
  p.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, p.pitch - input.lookDY * sensitivity));
}

/** New bursts need the start threshold. A running one can spend the last of the bar. */
export function maySprint(p: PlayerState, running: boolean): boolean {
  return p.sprintAllowed && !p.winded && (running ? p.stamina > 0 : p.stamina >= CONFIG.PLAYER.sprintResume);
}

/** Effort and hearing are independent. A long jump reserves its effort on departure. */
export function effort(p: PlayerState, dt: number, sprint: boolean): void {
  const P = CONFIG.PLAYER;
  if (sprint) {
    p.stamina = Math.max(0, p.stamina - dt / (P.sprintSeconds * p.sprintScale));
    if (p.stamina < 1e-10) {
      p.stamina = 0;
      p.winded = true;
    }
    p.sinceSprint = 0;
  } else {
    p.sinceSprint += dt;
    const allowed = Math.min(dt, Math.max(0, p.sinceSprint - P.regenDelay));
    p.stamina = Math.min(1, p.stamina + allowed / P.regenSeconds);
  }
}

/** Optional inertial drive. A caller with no drive requests a constant-speed step. */
export interface GroundDrive {
  running: boolean;
  advance(p: PlayerState, boxes: BoxSource, dt: number, vx: number, vz: number): boolean;
}

/** One grounded step. The drive reports whether the runner is pushing against a solid surface. */
export function stepPlayer(p: PlayerState, input: MoveInput, boxes: BoxSource, dt: number, sensitivity = LOOK_RATE, drive?: GroundDrive): void {
  const P = CONFIG.PLAYER;
  if (input.crouch) p.crouched = !p.crouched;
  if (input.sprint) p.crouched = false;
  if (sensitivity) lookOnly(p, input, sensitivity);
  if (!input.sprint) p.winded = false;
  else if (p.stamina <= 0) p.winded = true;
  const len = Math.hypot(input.forward, input.strafe);
  const sprinting = input.sprint && len > 0 && maySprint(p, drive?.running ?? p.noisy);
  const speed = (sprinting ? P.sprint : p.crouched ? CONFIG.CROUCH.walk : P.walk) * p.paceScale / Math.max(1, len);
  const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw);
  const vx = (input.forward * sin + input.strafe * cos) * speed;
  const vz = (-input.forward * cos + input.strafe * sin) * speed;
  let blocked = false;
  if (drive) {
    drive.running = sprinting;
    blocked = drive.advance(p, boxes, dt, vx, vz);
  } else {
    const dx = vx * dt, dz = vz * dt;
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / MAX_SUBSTEP));
    for (let i = 0; i < n; i++) {
      const r = resolveCircle(p.x + dx / n, p.z + dz / n, P.radius, boxes(p.x, p.z));
      p.x = r.x;
      p.z = r.z;
    }
  }
  if (!blocked || !sprinting) effort(p, dt, sprinting);
  p.noisy = sprinting && !blocked;
}

/** Up from the bedroll at dawn (ruling P2-R21): standing where they lay, as a new run, a Continue and a reload start. */
export function wakeUp(p: PlayerState): void {
  p.crouched = false;
}

/**
 * The eye's height `dt` s on from `current`: easing at a steady rate to CROUCH.eye while crouched, or back up to
 * PLAYER.eye, taking CROUCH.ease s for the whole way and stopping there.
 */
export function eyeHeight(current: number, crouched: boolean, dt: number): number {
  const stand = CONFIG.PLAYER.eye, low = CONFIG.CROUCH.eye;
  const step = ((stand - low) / CONFIG.CROUCH.ease) * dt;
  return crouched ? Math.max(low, current - step) : Math.min(stand, current + step);
}

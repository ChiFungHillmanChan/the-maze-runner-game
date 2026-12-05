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

/**
 * One step of the player: look, then the walk. A crouch press toggles the crouch first; a sprint press then stands them
 * up, so a crouched player walks at CROUCH.walk and never sprints, and one who presses Shift stands and sprints in the
 * same step. (The stick sends no sprint while crouched, so on touch only Stand gets them up: touchFrame, P2-R20.)
 */
export function stepPlayer(p: PlayerState, input: MoveInput, boxes: BoxSource, dt: number, sensitivity = LOOK_RATE): void {
  const P = CONFIG.PLAYER;
  if (input.crouch) p.crouched = !p.crouched;
  if (input.sprint) p.crouched = false;
  lookOnly(p, input, sensitivity);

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
  const sprinting = input.sprint && p.sprintAllowed && !p.winded && enough && moving;
  const speed = (sprinting ? P.sprint : p.crouched ? CONFIG.CROUCH.walk : P.walk) * p.paceScale;
  const dx = dirX * speed * dt, dz = dirZ * speed * dt;
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / MAX_SUBSTEP));
  for (let i = 0; i < n; i++) {
    const r = resolveCircle(p.x + dx / n, p.z + dz / n, P.radius, boxes(p.x, p.z));
    p.x = r.x;
    p.z = r.z;
  }

  if (sprinting) {
    p.stamina = Math.max(0, p.stamina - dt / (P.sprintSeconds * p.sprintScale));
    p.sinceSprint = 0;
  } else {
    p.sinceSprint += dt;
    if (p.sinceSprint >= P.regenDelay) p.stamina = Math.min(1, p.stamina + dt / P.regenSeconds);
  }
  p.noisy = sprinting;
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

import type * as THREE from 'three';

// Footfalls: the moments a walking figure's feet touch the ground, as events a frame's steps and dust read. Each stride's
// clip sets its feet down at the same points of its cycle (FOOT_DOWN), whoever plays it and at whatever rate, so a
// figure whose clip's phase passed one over its mixer's step this frame put that foot down: the figure puts the event in
// the frame's ring (FootRing), where that foot is in the world. Your figure does (render/playerFigure), and so do the
// people near the eye that are fully animated (render/people); the game clears the ring once a frame and reads it.

/** The motions whose feet come down as they go: the strides. */
export type FootMotion = 'walk' | 'jog' | 'crouchWalk' | 'carry' | 'carryRun';

/**
 * Where in each stride's cycle (0–1 of its clip) each foot touches down: the left foot's, then the right's (feetOf's
 * order). Measured on the kit's skinned feet (tests/render/footfall: within 0.02 of where each body's foot meets the
 * ground on its way into its longest planted stretch, every body for the walk and the run, the player's two for the
 * rest). The carry gaits step as Walk and Run do; crouchWalk is Walk with the pelvis lowered. The Run's right foot meets
 * the ground at 0.19 and sinks through it to 0.32: it comes down at 0.19.
 */
export const FOOT_DOWN: Readonly<Record<FootMotion, readonly [number, number]>> = Object.freeze({
  walk: [0.567, 0.041],
  jog: [0.66, 0.19],
  crouchWalk: [0.57, 0.047],
  carry: [0.567, 0.041],
  carryRun: [0.66, 0.19],
});

/** One foot set down: where (the foot's place in the world, flat), at a run or not, and whose (−1: the player; else the person's place in CAST). */
export interface FootEvent {
  x: number;
  z: number;
  run: boolean;
  who: number;
}

/** The events a frame's ring holds: past them, a frame's further touch-downs are dropped. */
export const RING_SLOTS = 64;

/** A figure's feet: its left and right Foot bones, found once when it is made; null for a body without one. */
export type Feet = readonly [THREE.Object3D | null, THREE.Object3D | null];

/** The Foot bones' names, left then right: three's loader keeps the dot in some and drops it from others (as the Fists'). */
const FOOT_BONES = [['FootL', 'Foot.L'], ['FootR', 'Foot.R']] as const;

/** The Foot bones under `root` (Feet), looked up by name: once, when the figure is made. */
export function feetOf(root: THREE.Object3D): Feet {
  const foot = (names: readonly [string, string]): THREE.Object3D | null => root.getObjectByName(names[0]) ?? root.getObjectByName(names[1]) ?? null;
  return [foot(FOOT_BONES[0]), foot(FOOT_BONES[1])];
}

/**
 * A frame's touch-downs: RING_SLOTS events made once, here, and written in place. The game clears it once a frame
 * (clear), the figures push what they put down, and what comes past its slots in a frame is dropped. Neither makes
 * anything.
 */
export class FootRing {
  readonly events: FootEvent[];
  /** How many of `events` this frame put down, from the first. */
  count = 0;

  constructor() {
    this.events = Array.from({ length: RING_SLOTS }, (): FootEvent => ({ x: 0, z: 0, run: false, who: 0 }));
  }

  clear(): void {
    this.count = 0;
  }

  push(x: number, z: number, run: boolean, who: number): void {
    if (this.count >= RING_SLOTS) return;
    const e = this.events[this.count++];
    e.x = x;
    e.z = z;
    e.run = run;
    e.who = who;
  }
}

/**
 * Whether a clip whose phase went from `from` to `to` (each 0–1 of its cycle) passed `at`: forward over (from, to], or,
 * where `to` is less, round past 1 to 0, over (from, 1) and [0, to]. A phase on its mark counts on the frame that reaches
 * it, and once; a clip that stood still (from = to) passed nothing.
 */
export function crossed(from: number, to: number, at: number): boolean {
  return from <= to ? from < at && at <= to : at > from || at <= to;
}

/** How far `a` is into its clip's cycle, 0–1: its time over its clip's duration. */
export function phaseOf(a: THREE.AnimationAction): number {
  return a.time / a.getClip().duration;
}

/** The stride `motion` is (FOOT_DOWN's), or null for a motion whose feet do not go over the ground. */
export function paceOf(motion: string): FootMotion | null {
  return motion === 'walk' || motion === 'jog' || motion === 'crouchWalk' || motion === 'carry' || motion === 'carryRun' ? motion : null;
}

/**
 * Pushes into `ring` the feet of a figure whose stride `pace` went from phase `from` to `to` over this frame's mixer step:
 * each foot whose FOOT_DOWN it passed (crossed), at a run as `run` says (by default for the jog and carryRun: the
 * people's; yours is your sprint, R33), `who`'s, where that foot's bone is in the world (`feet`'s, or the figure's `root`
 * where the body has none), read into `at`. It makes nothing.
 */
export function putFeet(
  ring: FootRing, pace: FootMotion, from: number, to: number, feet: Feet, root: THREE.Object3D, who: number, at: THREE.Vector3,
  run = pace === 'jog' || pace === 'carryRun',
): void {
  const down = FOOT_DOWN[pace];
  for (let k = 0; k < 2; k++) {
    if (!crossed(from, to, down[k])) continue;
    (feet[k] ?? root).getWorldPosition(at);
    ring.push(at.x, at.z, run, who);
  }
}

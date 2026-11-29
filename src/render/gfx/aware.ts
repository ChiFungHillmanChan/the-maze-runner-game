import type * as THREE from 'three';
import type { Sky } from '../sky';
import type { GraphicsValues } from './settings';

// Things that follow the sky and the graphics values: a builder's object is made aware of what it wants to hear, and the
// scene hooks (stage 2) tell every aware thing under a root when the sky or the values change. Some handlers run every
// frame: `eye` before each draw, `sky` each time the sky is applied (the game applies it every frame), and `dim` on each
// frame of a story scene's dark. Those make no object, array, closure or string. Only a thing joining or leaving the
// scene allocates (awareIn, the scene's list), and `graphics` runs only when the values change.
//
// The contract. three tells only a child's direct parent that it joined or left, so the scene walks only its own children
// as they join and leave. A thing must be under its root before the root joins the scene, and the root leaving is what
// stops it. One added under a group already in the scene is never heard; one taken out of such a group stays listed and
// goes on hearing; a child of the scene moved under another group in it is dropped. The sky and graphics handlers never
// add or remove the scene's children: a change in the middle of the walk would skip an entry or tell one twice.

/**
 * The camera drawing this frame, on the ground (the herd's view cull): `x` and `z` are its forward on the ground, of unit
 * length, or (0, 0) when it looks within about 0.06° of straight up or down (or stands under the floor); `halfTan` is
 * the tangent of half its horizontal field of view, tan(fov / 2) × aspect; `eyeY` is its height over the floor (its
 * world y: the floor is at 0), which sets how far its view spills onto the ground outside that width.
 */
export interface GroundAhead {
  x: number;
  z: number;
  halfTan: number;
  eyeY: number;
}

export interface Aware {
  /** Called with the sky when the scene's sky is applied. */
  sky?(s: Sky): void;
  /** Called with the graphics values when they change (and once when the thing is added). */
  graphics?(v: Readonly<GraphicsValues>): void;
  /**
   * Called with a story scene's dimming share `k` (the scene's own floor to 1) when the scene dims the lights: on those frames
   * only, after the sky. It writes from what this frame's `sky` set, never multiplying in, so two calls never compound and a
   * frame with no scene is undimmed by the sky alone. It must make no object, array or closure: it runs every frame of a scene.
   */
  dim?(k: number): void;
  /**
   * Called with where the eye is (x and z, in metres) before each draw, by a page that moves the eye (the maze look page).
   * `ahead`, when given, is which way the drawing camera faces on the ground and how wide it sees: a holder the caller
   * makes once and writes each frame, so a handler copies its numbers and never keeps it. It must make no object, array
   * or closure: it runs every frame.
   */
  eye?(x: number, z: number, ahead?: Readonly<GroundAhead>): void;
}

const KEY = 'aware';

/** Marks `o` as hearing `a`, and returns it. */
export function makeAware<T extends THREE.Object3D>(o: T, a: Aware): T {
  o.userData[KEY] = a;
  return o;
}

/** Every aware thing under `root`, the root included, each once. It allocates: call it when a thing is added, never per frame. */
export function awareIn(root: THREE.Object3D): Aware[] {
  const out: Aware[] = [];
  root.traverse((o) => {
    const a = o.userData[KEY] as Aware | undefined;
    if (a) out.push(a);
  });
  return out;
}

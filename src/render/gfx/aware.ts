import type * as THREE from 'three';
import type { Sky } from '../sky';
import type { GraphicsValues } from './settings';

// Things that follow the sky and the graphics values: a builder's object is made aware of what it wants to hear, and the
// scene hooks (stage 2) tell every aware thing under a root when the sky or the values change. Nothing here runs per frame.

export interface Aware {
  /** Called with the sky when the scene's sky is applied. */
  sky?(s: Sky): void;
  /** Called with the graphics values when they change (and once when the thing is added). */
  graphics?(v: Readonly<GraphicsValues>): void;
  /**
   * Called with where the eye is (x and z, in metres) before each draw, by a page that moves the eye (the maze look page).
   * It must make no object, array or closure: it runs every frame.
   */
  eye?(x: number, z: number): void;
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

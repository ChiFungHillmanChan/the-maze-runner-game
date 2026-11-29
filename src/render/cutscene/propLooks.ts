import * as THREE from 'three';
import { flatGain, projectUv } from '../gfx/projectUv';
import { sessionSurfaces, type Surfaces } from '../gfx/surfaces';

// The story's props in look C (task C5): the stones, slabs, trap logs, sockets and timbers wear the painted sets of the
// maze, the base and the yard, projected by the box projection (their merged parts carry no texture coordinates), with
// the colour each was authored in kept as its mean (flatGain divides the set's own mean out). The story's view
// (storyProps) wears what `body` hands out and adds `warm` to the scene, so the run's compile and both warms build each
// material's program and depth program at the start: a prop shown mid-scene compiles nothing.
//
// Not here: the core (its crystal keeps its own emissive material, PC4), for which `body` is null. The trap's logs wear
// the bark in every state, lit too (the base's fire stands over them, not cones: the logs are the same material through
// set, lit and burnt, and nothing new compiles).

/** The kinds of story prop; the same as storyProps' own `Kind`. */
export type PropKind = 'stone' | 'slab' | 'trap' | 'core' | 'socket' | 'timber';

/** The set each prop kind wears: the maze's dressed stone for what is maze stone, the base's timber for the beams, the yard's bark for the trap's logs. */
export const PROP_SETS = { stone: 'mazerock', slab: 'mazerock', socket: 'mazerock', timber: 'timber', trap: 'bark' } as const;

export interface PropLooks {
  /**
   * The material a prop's body wears in that state: null for the core in every state (PC4), so it keeps its own. The trap's
   * logs wear the same bark in every state, lit too. The same object every call.
   */
  body(kind: PropKind, state: string): THREE.MeshStandardMaterial | null;
  /** One hidden, shadow-casting twin per material `body` hands out, for the warms to build their programs from. */
  readonly warm: THREE.Group;
  /** Frees the materials and the twins' geometry, never the session's set textures. */
  dispose(): void;
}

/** One triangle with the layout mergeParts gives a prop (position, normal, colour; Float32, non-indexed). */
function twinGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0.001, 0, 0, 0, 0.001, 0]), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array([1, 1, 1, 1, 1, 1, 1, 1, 1]), 3));
  return g;
}

export function propLooks(s: Surfaces = sessionSurfaces()): PropLooks {
  const made = new Map<string, THREE.MeshStandardMaterial>();
  const warm = new THREE.Group();
  warm.name = 'storyPropWarm';
  const geometry = twinGeometry();
  for (const name of new Set(Object.values(PROP_SETS))) {
    const set = s.set(name);
    const mat = projectUv(new THREE.MeshStandardMaterial({
      map: set.map, normalMap: set.normalMap, roughnessMap: set.roughnessMap, roughness: set.roughnessMap ? 1 : set.rough,
      metalness: 0, vertexColors: true, side: THREE.DoubleSide,
    }));
    mat.color.copy(flatGain(name));
    made.set(name, mat);
    const twin = new THREE.Mesh(geometry, mat);
    twin.name = `storyPropWarm-${name}`;
    twin.visible = false;
    twin.castShadow = twin.receiveShadow = true;
    warm.add(twin);
  }
  return {
    warm,
    body(kind, state) {
      if (kind === 'core') return null;
      return made.get(PROP_SETS[kind])!;
    },
    dispose() {
      warm.removeFromParent();
      warm.clear();
      geometry.dispose();
      for (const m of made.values()) m.dispose();
    },
  };
}

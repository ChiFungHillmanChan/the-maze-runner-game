import * as THREE from 'three';
import { BASE_PROPS } from '../../core/baseLayout';
import { baseMaterials } from '../../render/base/materials';
import { Solid } from '../../render/base/solid';
import { YARD_KINDS, addBedroll, addSeats, addYardThing } from '../../render/base/yard';
import type { Exhibit } from '../exhibit';

// The yard's things (Task 7), every one at its own place in the base: the fire ring and its seats, the hatch's curb and
// headframe, the pen, the duty board, the woodpile, the herb bed, the fields' edging and the bedroll (alone: the shelter
// is Task 6's). Built with the solid kit into four meshes (wood, stone, plaster, and the hatch lamp's glass), on the session's building sets. This
// file looks at the campfire from 8 m off; the yardthings-* files look at the others from near, with the same build.

/** All of it, as the base will draw it: one mesh per slot. Built when called, never at import. */
export function buildYardThings(): THREE.Group {
  const s = new Solid(), root = new THREE.Group(), m = baseMaterials();
  for (const p of BASE_PROPS) if ((YARD_KINDS as readonly string[]).includes(p.kind)) addYardThing(s, p);
  addSeats(s);
  addBedroll(s);
  root.add(...s.meshes(m));
  return root;
}

/** An exhibit of the same build seen from `eye` toward `target`. */
export function yardView(name: string, eye: readonly [number, number, number], target: readonly [number, number, number]): Exhibit {
  return { name, eye, target, build: buildYardThings };
}

export default yardView('yardthings', [8, 1.7, 8], [12, 0.5, 12]);

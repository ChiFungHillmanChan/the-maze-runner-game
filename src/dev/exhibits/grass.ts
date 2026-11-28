import * as THREE from 'three';
import { buildGrass } from '../../render/base/grass';
import { buildPaths } from '../../render/base/paths';
import { sessionSurfaces } from '../../render/gfx/surfaces';
import type { Exhibit } from '../exhibit';

// The yard's grass and wildflowers round the eye, and its dirt paths and plots, with nothing else, on the page's ground
// (the yard's legacy grass): from the spawn, looking north along the cross path to the hatch and beyond. grassView makes
// the others (grassfield, grassnear), the same build from other eyes.

/** The grass and the paths seen from `eye`, looking at `target`: the exhibit `name`. */
export function grassView(name: string, eye: Exhibit['eye'], target: Exhibit['target']): Exhibit {
  return {
    name,
    eye,
    target,
    build() {
      const s = sessionSurfaces(), root = new THREE.Group();
      root.add(buildGrass(s), buildPaths(s));
      return root;
    },
  };
}

export default grassView('grass', [0, 1.7, 6], [0, 1.2, -6]);

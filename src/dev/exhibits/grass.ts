import * as THREE from 'three';
import { buildGrass } from '../../render/base/grass';
import { buildPaths } from '../../render/base/paths';
import { sessionSurfaces } from '../../render/gfx/surfaces';
import type { Exhibit } from '../exhibit';

// The yard's grass and wildflowers round the eye, and its dirt paths and plots, with nothing else, on the page's ground
// (the yard's legacy grass): from the spawn, looking north along the cross path to the hatch and beyond.

const exhibit: Exhibit = {
  name: 'grass',
  eye: [0, 1.7, 6],
  target: [0, 1.2, -6],
  build() {
    const s = sessionSurfaces(), root = new THREE.Group();
    root.add(buildGrass(s), buildPaths(s));
    return root;
  },
};
export default exhibit;

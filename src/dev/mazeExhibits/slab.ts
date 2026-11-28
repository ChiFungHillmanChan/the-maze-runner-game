import * as THREE from 'three';
import { CONFIG } from '../../config';
import type { Exhibit } from '../exhibit';

// The maze look page's first exhibit, and its stand-in for the maze: a grey canyon the width of a corridor. Two walls as tall
// and thick as the game's (CONFIG.WALL_H, CONFIG.WALL_T) on the corridor's sides, an end wall and a floor, in plain grey, all
// casting and receiving shadow. By day it is dark at its foot; at night the lantern lights the near walls. It shows the page
// speaks the shots protocol and the light is the game's before any builder's work is on it.

/** The walls' centre lines: the corridor between them is CONFIG.CELL - CONFIG.WALL_T wide. */
const SIDE_X = CONFIG.CELL / 2;
/** The canyon runs from the near end (z = 10) to the far wall (z = -30). */
const NEAR_Z = 10;
const FAR_Z = -30;
const FLOOR_THICK = 0.2;

const exhibit: Exhibit = {
  name: 'slab',
  eye: [0.35, 1.7, 3.2],
  target: [0.2, 2.6, -1],
  build() {
    const grey = new THREE.MeshStandardMaterial({ color: 0x8a8a88, roughness: 0.9 });
    const root = new THREE.Group();
    const length = NEAR_Z - FAR_Z, midZ = (NEAR_Z + FAR_Z) / 2;
    const part = (name: string, w: number, h: number, d: number, x: number, y: number, z: number): void => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), grey);
      m.name = name;
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      root.add(m);
    };
    for (const sign of [-1, 1]) part(sign < 0 ? 'wall-left' : 'wall-right', CONFIG.WALL_T, CONFIG.WALL_H, length, sign * SIDE_X, CONFIG.WALL_H / 2, midZ);
    part('wall-end', CONFIG.CELL + CONFIG.WALL_T, CONFIG.WALL_H, CONFIG.WALL_T, 0, CONFIG.WALL_H / 2, FAR_Z);
    part('floor', CONFIG.CELL, FLOOR_THICK, length, 0, -FLOOR_THICK / 2, midZ);
    return root;
  },
};

export default exhibit;

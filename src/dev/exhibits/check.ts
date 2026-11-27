import * as THREE from 'three';
import type { Exhibit } from '../exhibit';

// The look page's own check: a 2 m box, a 1 m sphere and a 3 m wall in plain grey, to see the light, the shadows and the
// ground before any builder's work is on them.

const grey = new THREE.MeshStandardMaterial({ color: 0x8a8a8a, roughness: 0.9 });

const exhibit: Exhibit = {
  name: 'check',
  eye: [0, 1.7, 9],
  target: [0, 1.2, 0],
  build() {
    const root = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), grey);
    box.position.set(-2.4, 1, 0);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.5, 32, 16), grey);
    ball.position.set(0.2, 0.5, 1.6);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(3, 3, 0.3), grey);
    wall.position.set(2.2, 1.5, -1);
    for (const m of [box, ball, wall]) {
      m.castShadow = true;
      m.receiveShadow = true;
      root.add(m);
    }
    return root;
  },
};
export default exhibit;

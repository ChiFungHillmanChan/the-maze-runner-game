import * as THREE from 'three';
import { sessionSurfaces } from '../../render/gfx/surfaces';
import type { Exhibit } from '../exhibit';

// The look page's own check: a 2 m box, a 1 m sphere and a 3 m wall in the paint kit's debug checker (the `check` set,
// four squares a metre, the light ones raised and smoother), to see the light, the shadows, the ground and a texture
// set's relief and sheen before any builder's work is on them.

/** A box whose UVs are in metres on every face, so a set's 1 / metres repeat lays it at its size. */
function boxInMetres(w: number, h: number, d: number): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.getAttribute('uv');
  // Four vertices a face, in three's order +x, -x, +y, -y, +z, -z; each face's u and v span these sides.
  const spans = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let i = 0; i < uv.count; i++) {
    const [su, sv] = spans[Math.floor(i / 4)];
    uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  }
  return geo;
}

/** A sphere whose UVs are about metres: three copies round its 3.14 m girth, so the seam meets itself. */
function ballInMetres(radius: number): THREE.SphereGeometry {
  const geo = new THREE.SphereGeometry(radius, 32, 16);
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 3, uv.getY(i) * 1.5);
  return geo;
}

const exhibit: Exhibit = {
  name: 'check',
  eye: [0, 1.7, 9],
  target: [0, 1.2, 0],
  build() {
    const s = sessionSurfaces().set('check');
    const checker = new THREE.MeshStandardMaterial({
      map: s.map, normalMap: s.normalMap, roughnessMap: s.roughnessMap, roughness: s.roughnessMap ? 1 : s.rough,
    });
    const root = new THREE.Group();
    const box = new THREE.Mesh(boxInMetres(2, 2, 2), checker);
    box.position.set(-2.4, 1, 0);
    const ball = new THREE.Mesh(ballInMetres(0.5), checker);
    ball.position.set(0.2, 0.5, 1.6);
    const wall = new THREE.Mesh(boxInMetres(3, 3, 0.3), checker);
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

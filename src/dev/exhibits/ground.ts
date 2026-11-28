import * as THREE from 'three';
import { MASK_SPAN } from '../../render/gfx/paint/baseMask';
import { sessionSurfaces } from '../../render/gfx/surfaces';
import type { Exhibit } from '../exhibit';

// The ground and plant paints (Task 5) on the page's ground (the yard's legacy grass): a 3 m × 10 m strip of path, dirt
// with its ragged edge on a second UV set; a 4 m bed of furrowed soil; a 3 m trunk of bark, its grain up the trunk; a
// leaf card and a needle card standing upright; and a 4 m panel of where the yard's grass grows (basemask), north up and
// east right, as a map.

const PATH_W = 3;
const PATH_L = 10;
const BED = 4;
/** The trunk: 0.4 m across. */
const TRUNK_R = 0.2;
const TRUNK_H = 3;
const CARD = 1.5;
const PANEL = 4;
/** Just above the page's ground, so the path and the bed never fight it for depth. */
const LIFT = 0.006;

/** A flat plane, its UVs in metres (u east, v north), as a set's repeat (1 / metres) expects. */
function flat(w: number, l: number): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2), uv = geo.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w, uv.getY(i) * l);
  return geo;
}

const exhibit: Exhibit = {
  name: 'ground',
  eye: [0, 1.7, 9],
  target: [0, 0.9, 0],
  build() {
    const s = sessionSurfaces(), root = new THREE.Group();
    const dirt = s.set('dirt'), soil = s.set('soil'), bark = s.set('bark'), edge = s.set('pathedge'), mask = s.set('basemask');

    // The path: dirt in metres; its alpha on uv1, u along the path in metres and v 0..1 across it, clamped across.
    const pathGeo = flat(PATH_W, PATH_L), uv = pathGeo.getAttribute('uv'), uv1: number[] = [];
    for (let i = 0; i < uv.count; i++) uv1.push(uv.getY(i), uv.getX(i) / PATH_W);
    pathGeo.setAttribute('uv1', new THREE.Float32BufferAttribute(uv1, 2));
    edge.map.wrapT = THREE.ClampToEdgeWrapping;
    edge.map.channel = 1;
    const path = new THREE.Mesh(pathGeo, new THREE.MeshStandardMaterial({
      map: dirt.map, normalMap: dirt.normalMap, roughness: dirt.rough, alphaMap: edge.map, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    path.position.set(0, LIFT, 3);
    path.receiveShadow = true;
    path.name = 'ground:path';

    const bed = new THREE.Mesh(flat(BED, BED), new THREE.MeshStandardMaterial({ map: soil.map, normalMap: soil.normalMap, roughness: soil.rough }));
    bed.position.set(-4.6, LIFT, -0.5);
    bed.receiveShadow = true;
    bed.name = 'ground:soil';

    // The trunk: u up it in metres, v round it in metres, a whole number of copies round, so the bark meets itself.
    const trunkGeo = new THREE.CylinderGeometry(TRUNK_R, TRUNK_R, TRUNK_H, 24, 1, true), tuv = trunkGeo.getAttribute('uv');
    const round = Math.max(1, Math.round((2 * Math.PI * TRUNK_R) / bark.metres)) * bark.metres;
    for (let i = 0; i < tuv.count; i++) tuv.setXY(i, tuv.getY(i) * TRUNK_H, tuv.getX(i) * round);
    const trunk = new THREE.Mesh(trunkGeo, new THREE.MeshStandardMaterial({ map: bark.map, normalMap: bark.normalMap, roughness: bark.rough }));
    trunk.position.set(3.8, TRUNK_H / 2, -0.5);
    trunk.castShadow = trunk.receiveShadow = true;
    trunk.name = 'ground:bark';

    // The cards upright either side of the path, near the eye, a little off the ground, the card's top row (the needle's
    // stem end) at the top.
    const card = (name: 'leaf' | 'needle', w: number, x: number): THREE.Mesh => {
      const set = s.set(name), geo = new THREE.PlaneGeometry(w, CARD), cuv = geo.getAttribute('uv');
      for (let i = 0; i < cuv.count; i++) cuv.setY(i, 1 - cuv.getY(i));
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: set.map, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.78 }));
      mesh.position.set(x, 0.15 + CARD / 2, 4.2);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.name = `ground:${name}`;
      return mesh;
    };

    // The mask, lit as the rest are: its UVs over MASK_SPAN, as its repeat (1 / MASK_SPAN) expects; v runs down the panel,
    // so north is up.
    const panelGeo = new THREE.PlaneGeometry(PANEL, PANEL), puv = panelGeo.getAttribute('uv');
    for (let i = 0; i < puv.count; i++) puv.setXY(i, puv.getX(i) * MASK_SPAN, (1 - puv.getY(i)) * MASK_SPAN);
    const panel = new THREE.Mesh(panelGeo, new THREE.MeshStandardMaterial({ map: mask.map, roughness: 1 }));
    panel.position.set(0, 0.2 + PANEL / 2, -6);
    panel.name = 'ground:basemask';

    root.add(path, bed, trunk, card('leaf', CARD, -2.5), card('needle', CARD / 2, 2.3), panel);
    return root;
  },
};
export default exhibit;

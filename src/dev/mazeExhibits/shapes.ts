import * as THREE from 'three';
import { CONFIG } from '../../config';
import { chunkyBox, plantGeo, rockGeo, tuftGeo, wallGeo } from '../../render/maze/shapes';
import type { Exhibit } from '../exhibit';

// The maze look page's shapes exhibit (stage 3 Task 5): every builder of render/maze/shapes.ts, once, in plain grey, so the
// shapes read in the game's light before any texture is on them: a dressed wall (its cap and plinth), three rocks, two chunky
// stones, a tuft of grass and a plant. The stone is a stand-in, a plain MeshStandardMaterial: Task 7 wears the real sets.
// The wall is 3.2 m tall here, not the game's 30, so its cap is in view from a standing eye; its plinth, cap and sunk foot
// are the builder's own.

const WALL_LEN = 4.57;
const WALL_HEIGHT = 3.2;
/** The wall's centre line; the shapes stand in front of it (towards +z, the eye). */
const WALL_Z = -1.2;
const FLOOR_SIZE = 12;

function grey(extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: 0x8a8a88, roughness: 0.9, ...extra });
}

/** A mesh of `geo` in `material`, named `name`, casting and receiving shadow. */
function mesh(name: string, geo: THREE.BufferGeometry, material: THREE.Material, cast = true): THREE.Mesh {
  const m = new THREE.Mesh(geo, material);
  m.name = name;
  m.castShadow = cast;
  m.receiveShadow = true;
  return m;
}

/** Stands `m` scaled by `s` on the floor at (x, z), its lowest point on y = 0, turned `yaw`. */
function standOn(m: THREE.Mesh, x: number, z: number, s: THREE.Vector3Like, yaw: number): THREE.Mesh {
  m.geometry.computeBoundingBox();
  m.scale.set(s.x, s.y, s.z);
  m.rotation.y = yaw;
  m.position.set(x, -m.geometry.boundingBox!.min.y * s.y, z);
  return m;
}

const exhibit: Exhibit = {
  name: 'shapes',
  eye: [1.5, 1.2, 3],
  target: [0, 0.6, -0.4],
  build() {
    const root = new THREE.Group();
    const floor = mesh('shapes:floor', new THREE.PlaneGeometry(FLOOR_SIZE, FLOOR_SIZE).rotateX(-Math.PI / 2), grey({ color: 0x777774 }), false);
    root.add(floor);

    const wall = mesh('shapes:wall', wallGeo(WALL_LEN, CONFIG.WALL_T, WALL_HEIGHT, true), grey());
    wall.position.set(0, 0, WALL_Z);
    root.add(wall);

    const rocks: [number, number, number, number][] = [[5, -1.7, 0.2, 0.36], [18, -0.5, 0.95, 0.24], [31, 1.35, -0.05, 0.3]];
    rocks.forEach(([seed, x, z, s], i) => root.add(standOn(mesh(`shapes:rock${i}`, rockGeo(seed), grey({ color: 0x80807e })), x, z, new THREE.Vector3(s, s, s), seed)));

    const stones: [number, number, number, number, number, number][] = [[3, 0.3, -0.5, 0.55, 0.28, 0.4], [11, -1.05, -0.45, 0.4, 0.34, 0.5]];
    stones.forEach(([seed, x, z, w, h, d], i) => root.add(standOn(mesh(`shapes:stone${i}`, chunkyBox(seed), grey({ color: 0x9a9a96 })), x, z, new THREE.Vector3(w, h, d), seed * 0.1)));

    const blades = grey({ vertexColors: true, side: THREE.DoubleSide, color: 0xb0b0ac });
    root.add(standOn(mesh('shapes:tuft', tuftGeo(), blades, false), 0.7, 0.8, new THREE.Vector3(0.55, 0.55, 0.55), 0.4));
    root.add(standOn(mesh('shapes:plant', plantGeo(), grey({ side: THREE.DoubleSide, color: 0x9a9a96 })), -2.1, 0.75, new THREE.Vector3(0.7, 0.7, 0.7), 0.3));
    return root;
  },
};

export default exhibit;

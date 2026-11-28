import * as THREE from 'three';
import { FIRE_BED, buildFireFx } from '../../render/base/fire';
import { SEAT } from '../../render/characters';
import type { Exhibit } from '../exhibit';

// The fire and the air (Task 10), over a plain ring of grey stones, a bed of ash, three seat logs at SEAT.height and two
// posts 6 m tall standing in for the chimneys, with a plain grey wall 4 m behind them (the smoke is the fog's colour, so it
// shows only against something that is not: in the base it is the maze's walls and the trees): flames and embers, sparks above them, smoke from the fire and from each
// post's top, mist among the stones, and the motes. The fire's one light is the game's own (colour, strength and range
// of render/base.ts's campfireLight; no shadow), so the stones and the ground take the glow as they do in the base. The
// look page tells the effects the preset's graphics values and the sky, so Low shows flames and embers only.

/** The fire's place on the page's ground. */
const FIRE = { x: 12, y: 0, z: 12 } as const;
/** The posts' tops, where the smoke leaves the chimneys. */
const CHIMNEYS = [{ x: 16.5, y: 6, z: 16 }, { x: 8, y: 6, z: 17.5 }] as const;
/** The wall behind the chimneys: its face is 4 m past the farther post. */
const WALL_Z = 22;
const RING_R = 0.82;
const STONES = 13;
/** The game's campfire light, as render/base.ts has it (its constants are private there). */
const LIGHT = { colour: 0xff9a4a, intensity: 9, range: 11, height: 0.9 } as const;
/** A seat log's size, as the game's fire seats are (render/base.ts's LOG_RADIUS and LOG_LENGTH). */
const LOG = { radius: 0.13, length: 0.85, out: 2 } as const;

const exhibit: Exhibit = {
  name: 'fire',
  eye: [8, 1.7, 8],
  target: [12, 1, 12],
  build() {
    const root = new THREE.Group();
    const rock = new THREE.MeshStandardMaterial({ color: 0x6b655c, roughness: 0.9 });
    const ash = new THREE.MeshStandardMaterial({ color: 0x1a1410, roughness: 1 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x4a3423, roughness: 0.9 });
    const seat = new THREE.MeshStandardMaterial({ color: 0x7a5a3a, roughness: 0.9 });

    for (let i = 0; i < STONES; i++) {
      const a = (i / STONES) * Math.PI * 2;
      const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.2), rock);
      stone.position.set(FIRE.x + Math.cos(a) * RING_R, 0.1, FIRE.z + Math.sin(a) * RING_R);
      stone.rotation.set(a, a * 2, 0);
      stone.castShadow = stone.receiveShadow = true;
      root.add(stone);
    }
    const bed = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.7, 0.04, 14), ash);
    bed.position.set(FIRE.x, 0.02, FIRE.z);
    root.add(bed);
    // Logs crossed over the embers, in the bed the embers lie in.
    for (const a of [0, 2.1, 4.2]) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 1.1, 6).rotateX(Math.PI / 2 - 0.25).rotateY(a), wood);
      log.position.set(FIRE.x, FIRE_BED.low + 0.1, FIRE.z);
      log.castShadow = true;
      root.add(log);
    }
    for (const a of [0.6, 2.6, 4.6]) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(LOG.radius, LOG.radius, LOG.length, 8, 1, false, Math.PI / 8).rotateZ(Math.PI / 2).rotateY(a), seat);
      log.position.set(FIRE.x + Math.cos(a) * LOG.out, SEAT.height - LOG.radius, FIRE.z - Math.sin(a) * LOG.out);
      log.castShadow = log.receiveShadow = true;
      root.add(log);
    }
    for (const c of CHIMNEYS) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.4, c.y, 0.4), rock);
      post.position.set(c.x, c.y / 2, c.z);
      post.castShadow = post.receiveShadow = true;
      root.add(post);
    }
    const wall = new THREE.Mesh(new THREE.BoxGeometry(40, 14, 1), new THREE.MeshStandardMaterial({ color: 0x8a847a, roughness: 0.95 }));
    wall.position.set(FIRE.x + 4, 7, WALL_Z);
    wall.castShadow = wall.receiveShadow = true;
    root.add(wall);
    const light = new THREE.PointLight(LIGHT.colour, LIGHT.intensity, LIGHT.range, 2);
    light.position.set(FIRE.x, LIGHT.height, FIRE.z);
    light.castShadow = false;
    root.add(light);

    root.add(buildFireFx({ fire: FIRE, chimneys: CHIMNEYS }));
    return root;
  },
};
export default exhibit;

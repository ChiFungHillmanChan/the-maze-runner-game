import * as THREE from 'three';
import { CONFIG } from '../../config';
import { MID } from '../../core/grid';
import { SECTORS } from '../../core/sectors';
import { sessionSurfaces } from '../../render/gfx/surfaces';
import { NearDetail } from '../../render/maze/nearDetail';
import { fixtureLayout, zoneOf } from '../../render/maze/pure/layout';
import { wallGeo } from '../../render/maze/shapes';
import { canyonAware, layoutTexture, mazeMaterials } from '../../render/maze/stone';
import type { Exhibit } from '../exhibit';

// The maze look page's near exhibit (stage 3 Task 8): the mockup's corridor (the fixture layout) in its 32 dressed walls as
// long and tall as the game's (CELL + WALL_T, WALL_H), on the flags, and the near detail in it — rubble, plinth stones,
// tufts, ferns, ivy leaves and mist sheets in the 7 × 7 cells round the eye, at the preset's Detail distance — all in the
// maze's own materials (Task 7's mazeMaterials: the stone, its weathering and the canyon's light; Task 6's cards). The walls
// are one instanced draw, each in its zone's tint, as the game's are; the rubble's instance colours carry the same tint
// (pure/kit.ts). The mist sheets are clear until their material (Task 9). The eye is the mockup's close view of the wall's
// foot (maze-close-wall-base: yaw 0.74, pitch -0.3, from [0.75, 1.15, -14.6]).

/** A wall piece as the game's: a cell's side and a wall's thickness, so its ends overlap its neighbours' at the corners. */
const WALL_LEN = CONFIG.CELL + CONFIG.WALL_T;
const EYE: readonly [number, number, number] = [0.75, 1.15, -14.6];
const YAW = 0.74, PITCH = -0.3, TARGET_Y = 0.26;

/** Where the eye looks: along the mockup's yaw and pitch, down to TARGET_Y. */
function target(): [number, number, number] {
  const dx = -Math.sin(YAW) * Math.cos(PITCH), dy = Math.sin(PITCH), dz = -Math.cos(YAW) * Math.cos(PITCH), t = (TARGET_Y - EYE[1]) / dy;
  return [EYE[0] + dx * t, TARGET_Y, EYE[2] + dz * t];
}

/** The mist sheets' stand-in: drawn, compiled, and clear. */
export function clearMist(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
}

const exhibit: Exhibit = {
  name: 'near',
  eye: EYE,
  target: target(),
  build() {
    const root = new THREE.Group();
    const { layout, walls } = fixtureLayout(), map = layoutTexture(layout), M = mazeMaterials(sessionSurfaces(), map);
    const tint = M.tint(SECTORS[zoneOf(layout, MID, MID) - 1].wallColor, new THREE.Color());

    const wall = new THREE.InstancedMesh(wallGeo(WALL_LEN, CONFIG.WALL_T, CONFIG.WALL_H, true), M.wall, walls.length);
    wall.name = 'near:walls';
    const o = new THREE.Object3D();
    walls.forEach((w, i) => {
      o.position.set(w.x, 0, w.z);
      o.rotation.set(0, w.alongX ? 0 : Math.PI / 2, 0);
      o.updateMatrix();
      wall.setMatrixAt(i, o.matrix);
      wall.setColorAt(i, tint);
    });
    wall.castShadow = wall.receiveShadow = true;
    wall.computeBoundingSphere();
    wall.computeBoundingBox();
    root.add(wall);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 48).rotateX(-Math.PI / 2), M.floor);
    floor.name = 'near:floor';
    floor.position.set(2, 0, -10);
    floor.receiveShadow = true;
    root.add(floor);

    // The near detail frees the layout map with itself.
    root.add(new NearDetail(layout, { rocks: M.rock, stones: M.stones, tufts: M.tuft, plants: M.plant, leaves: M.leaf, mist: clearMist() }, map, map.light.contacts));
    return canyonAware(root);
  },
};

export default exhibit;

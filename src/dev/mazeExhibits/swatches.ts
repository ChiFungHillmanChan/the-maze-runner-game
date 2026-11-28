import * as THREE from 'three';
import { CONFIG } from '../../config';
import { SECTORS } from '../../core/sectors';
import { sessionSurfaces } from '../../render/gfx/surfaces';
import { fixtureLayout } from '../../render/maze/pure/layout';
import { PLINTH_OUT, chunkyBox, rockBed, rockGeo, wallGeo } from '../../render/maze/shapes';
import { canyonAware, layoutTexture, mazeMaterials, type LayoutTexture } from '../../render/maze/stone';
import type { Exhibit } from '../exhibit';

// The maze look page's swatches exhibit (stage 3 Task 7): the maze's stone on the session's sets, in the fixture's corridor
// (the mockup's, in zone 1), so the canyon's light is the corridor's: a dressed wall 8 m long, world-mapped, and a riding
// wall beside it (the stone rides), both the game's 30 m tall on the corridor's west wall line; the flags before them, 6 m
// across and on from under the riding wall to behind the eye; five rocks and a chunky stone along the foot. Both walls are
// tinted per instance, as the game's walls are, in the fixture's zone's tint (its moss is that zone's too). The eye stands as
// the mockup's close view does, at the wall's foot, and sees it up to 2 m or so: the plinth, the damp, the moss and the joints.

/** The corridor's west wall line (the fixture's cells are centred on x = 0, 4 m wide), and the face looking into it. */
const WALL_X = -CONFIG.CELL / 2;
const FACE_X = WALL_X + CONFIG.WALL_T / 2;
const WALL_LEN = 8;
/** The wall's middle, z = -5 to 3, and the riding wall's, z = -13 to -5. */
const WALL_Z = -1, RIDING_Z = WALL_Z - WALL_LEN;
/** How much narrower and lower a moving piece's cap and plinth are (shapes.ts's trim). */
const RIDING_TRIM = 0.005;
/** The flags: 6 m across the corridor, and along it from z = -14 to 3. */
const FLOOR_W = 6, FLOOR_FROM = RIDING_Z - WALL_LEN / 2 - 1, FLOOR_TO = 3;
/** How far a rock of scale 1 reaches from its origin across the floor (Task 8's wall clearance, 1.137 · s). */
const ROCK_REACH = 1.137;

/** A layout map's holder, freed with the group (disposeObjects frees whatever has a dispose()). */
class LayoutOwner extends THREE.Object3D {
  constructor(readonly layout: LayoutTexture) {
    super();
    this.name = 'swatches:layout';
  }

  dispose(): void {
    this.layout.dispose();
  }
}

function shadowed<T extends THREE.Mesh>(m: T, name: string, cast = true): T {
  m.name = name;
  m.castShadow = cast;
  m.receiveShadow = true;
  return m;
}

/** One wall standing on the west line at z, turned to run along z, its long face +z looking into the corridor (+x). */
function wallOn(geo: THREE.BufferGeometry, mat: THREE.Material, z: number, tint: THREE.Color, name: string): THREE.InstancedMesh {
  const m = shadowed(new THREE.InstancedMesh(geo, mat, 1), name);
  const o = new THREE.Object3D();
  o.position.set(WALL_X, 0, z);
  o.rotation.y = Math.PI / 2;
  o.updateMatrix();
  m.setMatrixAt(0, o.matrix);
  m.setColorAt(0, tint);
  m.computeBoundingSphere();
  m.computeBoundingBox();
  return m;
}

const exhibit: Exhibit = {
  name: 'swatches',
  eye: [0.75, 1.15, 2],
  // The mockup's close view turned 0.74 rad left and 0.3 down: the wall's foot 3.6 m ahead.
  target: [FACE_X, 0.03, -0.68],
  build() {
    const root = new THREE.Group();
    const fixture = fixtureLayout().layout, layout = layoutTexture(fixture);
    root.add(new LayoutOwner(layout));
    const M = mazeMaterials(sessionSurfaces(), layout);
    const zone = fixture.cells[1] - 1; // the G byte of a cell is its zone + 1
    const tint = M.tint(SECTORS[zone].wallColor, new THREE.Color());

    root.add(wallOn(wallGeo(WALL_LEN, CONFIG.WALL_T, CONFIG.WALL_H, true), M.wall, WALL_Z, tint, 'swatches:wall'));
    root.add(wallOn(wallGeo(WALL_LEN, CONFIG.WALL_T, CONFIG.WALL_H, true, RIDING_TRIM), M.riding, RIDING_Z, tint, 'swatches:riding'));

    const floorGeo = new THREE.PlaneGeometry(FLOOR_W, FLOOR_TO - FLOOR_FROM).rotateX(-Math.PI / 2);
    const floor = shadowed(new THREE.Mesh(floorGeo, M.floor), 'swatches:floor', false);
    floor.position.set(0, 0, (FLOOR_FROM + FLOOR_TO) / 2);
    root.add(floor);

    // Five rocks along the foot, each clear of the plinth by its reach, on its own bed.
    const rocks: [number, number, number][] = [[5, -3.4, 0.34], [18, -2.3, 0.22], [31, -1.15, 0.3], [44, 0.1, 0.2], [57, -4.6, 0.37]];
    rocks.forEach(([seed, z, s], i) => {
      const geo = rockGeo(seed), rock = shadowed(new THREE.Mesh(geo, M.rock), `swatches:rock${i}`);
      rock.scale.setScalar(s);
      rock.rotation.y = seed;
      rock.position.set(FACE_X + PLINTH_OUT + ROCK_REACH * s + 0.03 + (i % 2) * 0.25, s * rockBed(geo), z);
      root.add(rock);
    });

    const stone = shadowed(new THREE.Mesh(chunkyBox(3), M.stones), 'swatches:stone');
    stone.geometry.computeBoundingBox();
    stone.scale.set(0.5, 0.3, 0.38);
    stone.rotation.y = 0.35;
    stone.position.set(-0.75, -stone.geometry.boundingBox!.min.y * 0.3, -1.9);
    root.add(stone);

    return canyonAware(root);
  },
};

export default exhibit;

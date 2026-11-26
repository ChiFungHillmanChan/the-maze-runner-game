import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config';
import { edgeCenter, edgeIsVertical } from '../core/grid';
import { WALL_LENGTH } from '../core/wallBoxes';

// The lock slabs (C1): a slab rises out of the floor across a border passage at nightfall and holds until the next.
// Every slab standing is an instance of one mesh, so the locks cost one draw however many stand.

const H = CONFIG.WALL_H;

/**
 * A slab is WALL_LENGTH × WALL_T, made a few millimetres smaller as render/maze.ts makes every visual wall, so none of
 * its faces z-fights a wall it meets: as long as a vault door, and thinner than any static wall, shift wall or the core
 * door.
 */
export const SLAB_LEN = WALL_LENGTH - 0.03;
export const SLAB_T = CONFIG.WALL_T - 0.04;

/**
 * The carved bar band, in metres up a standing slab: a band from BAND_LO to BAND_HI, across the eye, cut BAND_DEPTH
 * into both faces, with a bar left standing across its middle from BAR_LO to BAR_HI, flush with the face. It runs
 * BAND_HALF either way of the slab's middle, inside the open part of the passage, so the corner squares stay plain.
 */
const BAND_LO = 1.1;
const BAND_HI = 2.5;
const BAR_LO = 1.55;
const BAR_HI = 2.05;
const BAND_DEPTH = 0.07;
const BAND_HALF = 1.45;

/** Last night's locks sinking while tonight's rise, at nightfall: twice the most one night locks. */
const SLOTS = 2 * CONFIG.LOCKS.max;

/** A box from x0 to x1 along the slab and y0 to y1 up it, `thick` through, centred on the slab's mid-plane. */
function slabBox(x0: number, x1: number, y0: number, y1: number, thick: number, heightSegments = 1): THREE.BufferGeometry {
  return new THREE.BoxGeometry(x1 - x0, y1 - y0, thick, 1, heightSegments, 1).translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
}

/**
 * One lock slab along x, its base at y 0 and its faces looking along ±z: SLAB_LEN long, SLAB_T thick and WALL_H tall,
 * with the carved bar band set into both faces. The boxes it is built from are merged into one geometry with one
 * group, so it is one draw. It carries no colour of its own: render/maze.ts finishes it in a neutral stone.
 */
export function lockGeometry(): THREE.BufferGeometry {
  const half = SLAB_LEN / 2, groove = SLAB_T - 2 * BAND_DEPTH;
  const geo = mergeGeometries([
    slabBox(-half, half, 0, BAND_LO, SLAB_T), // under the band
    slabBox(-half, half, BAND_HI, H, SLAB_T, 4), // over it, to the top
    slabBox(-half, -BAND_HALF, BAND_LO, BAND_HI, SLAB_T), // plain stone at either end of it
    slabBox(BAND_HALF, half, BAND_LO, BAND_HI, SLAB_T),
    slabBox(-BAND_HALF, BAND_HALF, BAND_LO, BAR_LO, groove), // the groove under the bar, cut into both faces
    slabBox(-BAND_HALF, BAND_HALF, BAR_HI, BAND_HI, groove), // and the one over it
    slabBox(-BAND_HALF, BAND_HALF, BAR_LO, BAR_HI, SLAB_T), // the bar
  ]);
  if (!geo) throw new Error('lockGeometry: the slab boxes did not merge');
  return geo;
}

const stand = new THREE.Object3D();
const NOWHERE = new THREE.Matrix4().makeScale(0, 0, 0);

/** The lock slabs: one InstancedMesh with a slot for every lock that can stand at once. */
export class LockSlabs {
  readonly mesh: THREE.InstancedMesh;

  /** `geometry` is a lockGeometry, finished; every slot starts empty. */
  constructor(geometry: THREE.BufferGeometry, material: THREE.Material) {
    this.mesh = new THREE.InstancedMesh(geometry, material, SLOTS);
    this.mesh.name = 'lockSlabs';
    // A slot's slab stands wherever its lock is, anywhere in the maze, so the mesh is never culled on stale bounds.
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.place([]);
  }

  /**
   * Stands slot i's slab across locks[i].edge, along the edge's line, its top pose × WALL_H above the floor and the rest
   * of it down in the floor. The slots left over are scaled to nothing. `locks` is locksAt's, which never lists more
   * locks than there are slots.
   */
  place(locks: readonly { edge: number; pose: number }[]): void {
    for (let i = 0; i < SLOTS; i++) {
      const lock = locks[i];
      if (!lock) {
        this.mesh.setMatrixAt(i, NOWHERE);
        continue;
      }
      const c = edgeCenter(lock.edge);
      stand.position.set(c.x, (lock.pose - 1) * H, c.z);
      stand.rotation.set(0, edgeIsVertical(lock.edge) ? Math.PI / 2 : 0, 0);
      stand.updateMatrix();
      this.mesh.setMatrixAt(i, stand.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

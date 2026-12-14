import { Box3, Frustum, Matrix4, Mesh, Vector3, type Camera, type DirectionalLight, type Object3D } from 'three';
import { CONFIG } from '../../config';
import { BASE_WALL_FACE } from '../../core/baseLayout';
import { N, V_EDGES, cellIdx, edgeCenter, edgeOfSide, worldToCell, type Dir, type Walls } from '../../core/grid';
import { CHUNK, CHUNKS_PER_SIDE, chunkCount } from '../chunks';
import type { MazeMeshes } from '../maze';

// The main camera sees layer 0. The sun sees both layers, so an occluded wall can still cast a visible
// shadow. Layer 30 is reserved for shader warm-up. Never override a story system's object.visible flag.
const SHADOW_ONLY = 29;

/** For stationary roots and batches only. An auto-updating ancestor marks every
 * descendant dirty even when its own transform is unchanged. Explicit writes
 * (FlatWalls) and moving descendants still propagate on the next draw. */
export function cachePlacement(object: Object3D): void {
  object.updateMatrix();
  object.matrixAutoUpdate = false;
}

/**
 * A straight line on the ground can only travel monotonically in x and z. Sweep each quadrant in that
 * order. If there's no monotone path to a cell through permanent openings it cannot be seen from any
 * point in the eye cell. The converse needn't hold: drawing a few extra cells is safe. Treat every
 * movable wall as open and honour holes cut into the permanent ones. Expand the mask two cells for
 * overlapping ends, caps, ivy and the full travel of a sliding wall. Never use above or below the maze.
 */
export class PortalMask {
  readonly chunks = new Uint8Array(chunkCount);
  private readonly reachable = new Uint8Array(N * N);

  /** Only for objects which fit entirely inside their own cell. */
  includesCell(cell: number): boolean {
    return this.reachable[cell] === 1;
  }

  build(eye: number, fixed: Walls, live: Walls): void {
    this.chunks.fill(0);
    const reach = this.reachable, ox = eye % N, oz = Math.floor(eye / N);
    for (let dz = -1; dz <= 1; dz += 2) {
      for (let dx = -1; dx <= 1; dx += 2) {
        for (let z = oz; z >= 0 && z < N; z += dz) {
          for (let x = ox; x >= 0 && x < N; x += dx) {
            const c = z * N + x;
            const h = z * (N - 1) + x - (dx > 0 ? 1 : 0);
            const v = V_EDGES + c - (dz > 0 ? N : 0);
            const seen = c === eye || (x !== ox && reach[c - dx] && !(fixed[h] && live[h]))
              || (z !== oz && reach[c - dz * N] && !(fixed[v] && live[v]));
            reach[c] = seen ? 1 : 0;
            if (!seen) continue;
            const x1 = Math.floor(Math.min(N - 1, x + 2) / CHUNK);
            const z1 = Math.floor(Math.min(N - 1, z + 2) / CHUNK);
            for (let j = Math.floor(Math.max(0, z - 2) / CHUNK); j <= z1; j++)
              for (let i = Math.floor(Math.max(0, x - 2) / CHUNK); i <= x1; i++)
                this.chunks[j * CHUNKS_PER_SIDE + i] = 1;
          }
        }
      }
    }
  }
}

// From outside the Yard a ray to a building, tree or goat must pass
// through an opening on a side facing the eye. Check actual wall edits too.
// Keep the full height and width, including the motion of the gate leaves.
function aperture(cell: number, side: Dir) {
  const edge = edgeOfSide(cell, side), { x, z } = edgeCenter(edge);
  const alongX = side === 'N' || side === 'S', half = CONFIG.CELL / 2 + 0.05;
  const dx = alongX ? half : CONFIG.WALL_T / 2, dz = alongX ? CONFIG.WALL_T / 2 : half;
  const box = new Box3(new Vector3(x - dx, -1, z - dz), new Vector3(x + dx, CONFIG.WALL_H, z + dz));
  return { cell, edge, box, alongX, sign: Math.sign(alongX ? z : x) };
}

const RIM = (() => {
  const lo = CONFIG.YARD_MIN, hi = CONFIG.YARD_MAX, rim = [];
  for (let i = lo; i <= hi; i++) {
    rim.push(aperture(cellIdx(i, lo), 'N'), aperture(cellIdx(i, hi), 'S'),
      aperture(cellIdx(lo, i), 'W'), aperture(cellIdx(hi, i), 'E'));
  }
  return rim;
})();

export class MazeVisibility {
  private readonly mask = new PortalMask();
  private readonly parts: Object3D[];
  private readonly yard: Mesh[] = [];
  private readonly openings: typeof RIM = [];
  private readonly projection = new Matrix4();
  private readonly frustum = new Frustum();
  private yardShown = true;
  private cell = -2;
  private last: Walls | null = null;

  constructor(private readonly maze: MazeMeshes, private readonly fixed: Walls, sun: DirectionalLight,
    cellProps: readonly Object3D[] = []) {
    sun.shadow.camera.layers.enable(SHADOW_ONLY);
    this.parts = [...maze.fixed, ...maze.boundary, ...maze.ivy, ...maze.grooves, ...maze.shift.meshes];
    // Recesses, vine curtains and burrow marks use padded chunk bounds.
    // A carved landmark fits in a single cell even in a corner.
    for (const group of cellProps) {
      for (const part of group.children) {
        if (part.userData.mazeChunk !== undefined || part.userData.mazeCell !== undefined) this.parts.push(part);
      }
    }
    // The instances carry placement and sliding motion. The only movement
    // of these batches themselves is FlatWalls, which writes the local matrix
    // when the level changes. Parent transforms still propagate as usual.
    for (const part of this.parts) cachePlacement(part);
  }

  /** Only the geometry confined to the Yard. Lights, actors, particles and
   * story objects have independent lifetimes and can cross its perimeter. */
  trackYard(...roots: Object3D[]): void {
    for (const root of roots) root.traverse(o => {
      if (o instanceof Mesh && o.frustumCulled && o.layers.mask === 1) this.yard.push(o);
    });
  }

  private yardInView(eye: Vector3, camera: Camera): boolean {
    const out = BASE_WALL_FACE + CONFIG.WALL_T;
    if (Math.max(Math.abs(eye.x), Math.abs(eye.z)) <= out + 0.2) return true;
    if (!this.openings.length) return false;
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const gate of this.openings) {
      if (gate.sign * (gate.alongX ? eye.z : eye.x) < BASE_WALL_FACE) continue;
      if (this.frustum.intersectsBox(gate.box)) return true;
    }
    return false;
  }

  update(eye: Vector3, walls: Walls, bypass: boolean, camera?: Camera): void {
    const enabled = !bypass && eye.y > 0 && eye.y < CONFIG.WALL_H - 2 &&
      !this.maze.finished.raised && !this.maze.exitDoorway.visible && this.maze.fixed[0]?.position.y === 0;
    const cell = enabled ? worldToCell(eye.x, eye.z) : -1;
    if (cell !== this.cell || this.last !== walls) this.rebuild(cell, walls);
    // Turning in place can reveal a gate before the eye changes cell.
    const shown = cell < 0 || !camera || this.yardInView(eye, camera);
    if (shown !== this.yardShown) {
      this.yardShown = shown;
      for (const mesh of this.yard) mesh.layers.set(shown ? 0 : SHADOW_ONLY);
    }
  }

  private rebuild(cell: number, walls: Walls): void {
    this.cell = cell;
    this.last = walls;
    this.openings.length = 0;
    if (cell >= 0) {
      this.mask.build(cell, this.fixed, walls);
      for (const gate of RIM) {
        if ((!this.fixed[gate.edge] || !walls[gate.edge]) && this.mask.includesCell(gate.cell)) this.openings.push(gate);
      }
    }
    for (const mesh of this.parts) {
      const { mazeCell, mazeChunk } = mesh.userData;
      const visible = cell < 0 || (mazeCell !== undefined ? this.mask.includesCell(mazeCell)
        : mazeChunk === undefined || this.mask.chunks[mazeChunk]);
      mesh.layers.set(visible ? 0 : SHADOW_ONLY);
    }
  }
}

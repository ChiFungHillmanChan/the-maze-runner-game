import type { DirectionalLight, Object3D, Vector3 } from 'three';
import { CONFIG } from '../../config';
import { N, V_EDGES, worldToCell, type Walls } from '../../core/grid';
import { CHUNK, CHUNKS_PER_SIDE, chunkCount } from '../chunks';
import type { MazeMeshes } from '../maze';

// The main camera sees layer 0. The sun sees both layers, so an occluded wall can still cast a visible
// shadow. Layer 30 is reserved for shader warm-up. Never override a story system's object.visible flag.
const SHADOW_ONLY = 29;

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

export class MazeVisibility {
  private readonly mask = new PortalMask();
  private readonly parts: Object3D[];
  private cell = -2;
  private last: Walls | null = null;

  constructor(private readonly maze: MazeMeshes, private readonly fixed: Walls, sun: DirectionalLight,
    cellProps: readonly Object3D[] = []) {
    sun.shadow.camera.layers.enable(SHADOW_ONLY);
    this.parts = [...maze.fixed, ...maze.boundary, ...maze.ivy, ...maze.grooves, ...maze.shift.meshes];
    // Recesses, vine curtains and burrow marks fit within the same padded
    // cell bounds as their walls. Never manage unrelated children or lights.
    for (const group of cellProps) {
      for (const part of group.children) if (part.userData.mazeChunk !== undefined) this.parts.push(part);
    }
    // The instances carry placement and sliding motion. The only movement
    // of these batches themselves is FlatWalls, which writes the local matrix
    // when the level changes. Parent transforms still propagate as usual.
    for (const part of this.parts) {
      part.updateMatrix();
      part.matrixAutoUpdate = false;
    }
  }

  update(eye: Vector3, walls: Walls, bypass: boolean): void {
    const enabled = !bypass && eye.y > 0 && eye.y < CONFIG.WALL_H - 2 &&
      !this.maze.finished.raised && !this.maze.exitDoorway.visible && this.maze.fixed[0]?.position.y === 0;
    const cell = enabled ? worldToCell(eye.x, eye.z) : -1;
    if (cell === this.cell && this.last === walls) return;
    this.cell = cell;
    this.last = walls;
    if (cell >= 0) this.mask.build(cell, this.fixed, walls);
    for (const mesh of this.parts) {
      const id = mesh.userData.mazeChunk;
      mesh.layers.set(cell < 0 || id === undefined || this.mask.chunks[id] ? 0 : SHADOW_ONLY);
    }
  }
}

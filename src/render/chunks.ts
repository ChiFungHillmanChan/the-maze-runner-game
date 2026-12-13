import * as THREE from 'three';
import { N, cellXY, gridIndex } from '../core/grid';

// The world is drawn in square chunks of cells, one instanced mesh per kind per chunk, so three.js frustum-culls by
// chunk: it does not cull inside one instanced mesh (spec §5.1). The chunk maths is pure; chunkedInstances builds the
// meshes.

/** Cells along each side of a chunk. */
export const CHUNK = 16;
/** Chunks along each side of the grid; the last row and column are cut short by the grid's edge. */
export const CHUNKS_PER_SIDE = Math.ceil(N / CHUNK);
export const chunkCount = CHUNKS_PER_SIDE ** 2;

const chunkAt = (x: number, y: number): number => Math.floor(y / CHUNK) * CHUNKS_PER_SIDE + Math.floor(x / CHUNK);
const clampIndex = (i: number): number => Math.min(N - 1, Math.max(0, i));

/** The chunk a cell lies in, row-major from the north-west. */
export function chunkOfCell(c: number): number {
  const [x, y] = cellXY(c);
  return chunkAt(x, y);
}

/** The chunk of the cell under a world point; a point off the grid (the boundary walls) counts in the nearest edge chunk. */
export function chunkOfPoint(x: number, z: number): number {
  return chunkAt(clampIndex(gridIndex(x)), clampIndex(gridIndex(z)));
}

/** Instanced meshes of one kind, split by chunk. */
export interface Chunked {
  /** One per chunk that holds any instance, in chunk order. */
  meshes: THREE.InstancedMesh[];
  /** Where instance i of the builder's list went: `meshes[chunk]`, slot `index`. */
  at: { chunk: number; index: number }[];
}

export interface ChunkOptions {
  /** Each mesh is named this plus its chunk id. */
  name: string;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

const dummy = new THREE.Object3D();

/**
 * `count` instances of `geo` in `mat`, one InstancedMesh per chunk that holds any. `place(i, o)` stands instance i by
 * setting `o`'s position, rotation and scale (o comes reset each time) and may return a colour to tint it; the
 * instance goes in the chunk under its position. Each mesh's bounding sphere is computed from its instances.
 */
export function chunkedInstances(
  geo: THREE.BufferGeometry, mat: THREE.Material, count: number,
  place: (i: number, o: THREE.Object3D) => number | void, opts: ChunkOptions,
): Chunked {
  const matrices = new Float32Array(count * 16);
  const colors: (number | undefined)[] = [];
  const chunkOf = new Int32Array(count);
  const sizes = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    dummy.position.set(0, 0, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    const color = place(i, dummy);
    dummy.updateMatrix();
    dummy.matrix.toArray(matrices, i * 16);
    colors.push(typeof color === 'number' ? color : undefined);
    const k = chunkOfPoint(dummy.position.x, dummy.position.z);
    chunkOf[i] = k;
    sizes.set(k, (sizes.get(k) ?? 0) + 1);
  }
  const tinted = colors.some((c) => c !== undefined);
  const chunks = [...sizes.keys()].sort((a, b) => a - b);
  const slot = new Map(chunks.map((k, j) => [k, j]));
  const meshes = chunks.map((k) => {
    const mesh = new THREE.InstancedMesh(geo, mat, sizes.get(k)!);
    mesh.name = `${opts.name}${k}`;
    mesh.userData.mazeChunk = k;
    mesh.castShadow = opts.castShadow ?? false;
    mesh.receiveShadow = opts.receiveShadow ?? false;
    return mesh;
  });
  const filled = new Array<number>(chunks.length).fill(0);
  const matrix = new THREE.Matrix4(), color = new THREE.Color();
  const at = Array.from(chunkOf, (k, i) => {
    const chunk = slot.get(k)!;
    const index = filled[chunk]++;
    const mesh = meshes[chunk];
    mesh.setMatrixAt(index, matrix.fromArray(matrices, i * 16));
    if (tinted) mesh.setColorAt(index, color.setHex(colors[i] ?? 0xffffff));
    return { chunk, index };
  });
  for (const mesh of meshes) mesh.computeBoundingSphere();
  return { meshes, at };
}

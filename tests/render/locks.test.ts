import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { edgeCenter, edgeIsVertical } from '../../src/core/grid';
import { buildLayout } from '../../src/core/layout';
import { WALL_LENGTH, edgeBox } from '../../src/core/wallBoxes';
import { LockSlabs, lockGeometry } from '../../src/render/locks';

const H = CONFIG.WALL_H;
const L = buildLayout(7);
/** A border passage on a vertical edge (its wall runs along z) and one on a horizontal edge (along x). */
const vertical = L.passages.find((p) => edgeIsVertical(p.edge))!.edge;
const horizontal = L.passages.find((p) => !edgeIsVertical(p.edge))!.edge;

const slabs = () => new LockSlabs(lockGeometry(), new THREE.MeshStandardMaterial());
/** Instance i's box in the world. */
function boxOf(s: LockSlabs, i: number): THREE.Box3 {
  s.mesh.geometry.computeBoundingBox();
  const mat = new THREE.Matrix4();
  s.mesh.getMatrixAt(i, mat);
  return s.mesh.geometry.boundingBox!.clone().applyMatrix4(mat);
}
/** The slots the mesh holds, whatever `count` of them are drawn. */
const slots = (s: LockSlabs) => s.mesh.instanceMatrix.count;
const scaleOf = (s: LockSlabs, i: number) => {
  const mat = new THREE.Matrix4();
  s.mesh.getMatrixAt(i, mat);
  return new THREE.Vector3().setFromMatrixScale(mat);
};

test("a slab spans its edge like a wall: WALL_LENGTH long, WALL_T thick, along the edge's line", () => {
  const s = slabs();
  s.place([{ edge: vertical, pose: 1 }, { edge: horizontal, pose: 1 }]);
  [vertical, horizontal].forEach((edge, i) => {
    const b = boxOf(s, i), wall = edgeBox(edge), c = edgeCenter(edge);
    const along = edgeIsVertical(edge) ? b.max.z - b.min.z : b.max.x - b.min.x;
    const across = edgeIsVertical(edge) ? b.max.x - b.min.x : b.max.z - b.min.z;
    // A few millimetres short of the wall box at most, as render/maze.ts nudges every visual wall so no face z-fights.
    expect(along).toBeCloseTo(WALL_LENGTH, 1);
    expect(across).toBeCloseTo(CONFIG.WALL_T, 1);
    expect((b.min.x + b.max.x) / 2).toBeCloseTo(c.x, 6);
    expect((b.min.z + b.max.z) / 2).toBeCloseTo(c.z, 6);
    for (const [lo, hi, min, max] of [[b.min.x, b.max.x, wall.minX, wall.maxX], [b.min.z, b.max.z, wall.minZ, wall.maxZ]]) {
      expect(lo).toBeGreaterThanOrEqual(min - 1e-9);
      expect(hi).toBeLessThanOrEqual(max + 1e-9);
    }
  });
});

test('its top stands pose × WALL_H above the floor', () => {
  const s = slabs();
  for (const pose of [1, 0.5, 0.1, 0.02]) {
    s.place([{ edge: horizontal, pose }]);
    const b = boxOf(s, 0);
    expect(b.max.y).toBeCloseTo(pose * H, 6);
    expect(b.max.y - b.min.y).toBeCloseTo(H, 6); // the whole slab, the rest of it still down in the floor
  }
});

test('the bar band is cut into both faces', () => {
  const geo = lockGeometry();
  geo.computeBoundingBox();
  const half = geo.boundingBox!.max.z; // the slab is built along x, its faces looking along ±z
  expect(geo.boundingBox!.min.z).toBeCloseTo(-half, 9);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  const ray = new THREE.Raycaster();
  /** How far the face on side `s` lies in from the slab's full thickness at (x, y): 0 on plain stone. */
  const cut = (x: number, y: number, s: 1 | -1): number => {
    ray.set(new THREE.Vector3(x, y, s * 5), new THREE.Vector3(0, 0, -s));
    const [hit] = ray.intersectObject(mesh);
    return half - s * hit.point.z;
  };
  // Every 5 cm up the slab, halfway between round heights, so no ray runs along an edge of the band.
  const heights = Array.from({ length: Math.round(H / 0.05) }, (_, i) => (i + 0.5) * 0.05);
  const cutAt = (x: number, s: 1 | -1) => heights.filter((y) => cut(x, y, s) > 0.01);
  const band = cutAt(0, 1);
  expect(band.length).toBeGreaterThan(0);
  expect(cutAt(0, -1)).toEqual(band); // the same band on the other face
  // In reach of the eye, and only a band: most of the slab is plain stone.
  expect(band.some((y) => Math.abs(y - CONFIG.PLAYER.eye) < 1)).toBe(true);
  expect(band.length).toBeLessThan(heights.length / 4);
  // It runs along the slab across the open part of the edge, and stops short of the corner squares at its ends.
  const open = (CONFIG.CELL - CONFIG.WALL_T) / 2;
  for (const s of [1, -1] as const) {
    for (const x of [-open / 2, open / 2]) expect(cutAt(x, s)).toEqual(band);
    for (const x of [-WALL_LENGTH / 2 + 0.05, WALL_LENGTH / 2 - 0.05]) expect(cutAt(x, s)).toEqual([]);
    // Carved, not through: there is stone behind the cut.
    for (const y of band) expect(cut(0, y, s)).toBeLessThan(half / 2);
  }
});

test('unused slabs are scaled to nothing', () => {
  const s = slabs();
  for (let i = 0; i < slots(s); i++) expect(scaleOf(s, i).length()).toBe(0); // none placed yet
  s.place([{ edge: vertical, pose: 1 }, { edge: horizontal, pose: 0.5 }]);
  expect(scaleOf(s, 0).length()).toBeGreaterThan(0);
  expect(scaleOf(s, 1).length()).toBeGreaterThan(0);
  s.place([{ edge: horizontal, pose: 0.5 }]); // the second slot's lock gone
  expect(scaleOf(s, 0).length()).toBeGreaterThan(0);
  for (let i = 1; i < slots(s); i++) expect(scaleOf(s, i).length()).toBe(0);
  s.place([]);
  for (let i = 0; i < slots(s); i++) expect(scaleOf(s, i).length()).toBe(0);
});

test('the slabs are one draw', () => {
  const s = slabs();
  expect(s.mesh).toBeInstanceOf(THREE.InstancedMesh);
  // Last night's locks sinking while tonight's rise: twice the most one night locks.
  expect(slots(s)).toBe(2 * CONFIG.LOCKS.max);
  expect(Array.isArray(s.mesh.material)).toBe(false);
  expect(s.mesh.geometry.groups.length).toBeLessThanOrEqual(1);
  // Its instances go anywhere in the maze, so its bounds are never culled against; it casts shadows as the doors do.
  expect(s.mesh.frustumCulled).toBe(false);
  expect(s.mesh.castShadow).toBe(true);
  expect(s.mesh.receiveShadow).toBe(true);
  const all = L.passages.slice(0, 2 * CONFIG.LOCKS.max).map((p) => ({ edge: p.edge, pose: 1 }));
  s.place(all);
  all.forEach(({ edge }, i) => {
    const b = boxOf(s, i), c = edgeCenter(edge);
    expect((b.min.x + b.max.x) / 2).toBeCloseTo(c.x, 6);
    expect((b.min.z + b.max.z) / 2).toBeCloseTo(c.z, 6);
  });
});

test('the mesh draws only the locks shown', () => {
  const s = slabs();
  expect(s.mesh.count).toBe(0);
  s.place([{ edge: vertical, pose: 1 }, { edge: horizontal, pose: 0.5 }]);
  expect(s.mesh.count).toBe(2);
  s.place([{ edge: horizontal, pose: 0.5 }]);
  expect(s.mesh.count).toBe(1);
  s.place([]);
  expect(s.mesh.count).toBe(0);
});

test('a still frame rewrites no matrix and uploads nothing; a change uploads once', () => {
  const s = slabs();
  const locks = [{ edge: vertical, pose: 0.5 }, { edge: horizontal, pose: 1 }];
  s.place(locks);
  const v = s.mesh.instanceMatrix.version;
  s.place(locks.map((l) => ({ ...l }))); // the same locks again, as a fresh list as locksAt may give it
  s.place(locks);
  expect(s.mesh.instanceMatrix.version).toBe(v);
  s.place([{ edge: vertical, pose: 0.6 }, locks[1]]); // one rises a little
  expect(s.mesh.instanceMatrix.version).toBe(v + 1);
  const mat = new THREE.Matrix4();
  s.mesh.getMatrixAt(0, mat);
  expect(new THREE.Vector3().setFromMatrixPosition(mat).y).toBeCloseTo(-0.4 * H, 6);
  s.place([locks[1]]); // the first lock gone: its slot is cleared, the count drops
  expect(s.mesh.instanceMatrix.version).toBeGreaterThan(v + 1);
});

test("a slab stands where the given centres say", () => {
  const s = slabs();
  const centres = new Map([[vertical, { x: 12.5, z: -3.25 }]]);
  s.place([{ edge: vertical, pose: 1 }], centres);
  const mat = new THREE.Matrix4();
  s.mesh.getMatrixAt(0, mat);
  const at = new THREE.Vector3().setFromMatrixPosition(mat);
  expect(at.x).toBeCloseTo(12.5, 9);
  expect(at.z).toBeCloseTo(-3.25, 9);
});

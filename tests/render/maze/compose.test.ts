import { readFileSync, readdirSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { CONFIG } from '../../../src/config';
import { DIRS, MID, cellIdx, gridIndex } from '../../../src/core/grid';
import { SECTORS } from '../../../src/core/sectors';
import { Surfaces } from '../../../src/render/gfx/surfaces';
import { MAZE_ADDED_CALLS_HIGH, composeCorridor, fixtureWallZone, mazeLook } from '../../../src/render/maze/compose';
import { ivyReach } from '../../../src/render/maze/farIvy';
import { NearDetail } from '../../../src/render/maze/nearDetail';
import { KIT_KINDS } from '../../../src/render/maze/pure/kit';
import { bareOn, fixtureLayout, wallOn, zoneOf } from '../../../src/render/maze/pure/layout';
import { stoneTint } from '../../../src/render/maze/pure/shade';
import { CAP_H } from '../../../src/render/maze/shapes';
import { CANYON } from '../../../src/render/maze/stone';
import { disposeObjects } from '../../../src/render/scene';
import { HIGH, LOW, drawCost, tell } from '../drawCost';

// The corridor composed (stage 3 Task 11): mazeLook, what maze.ts takes for a run (the layout map, the maze's materials, the
// ivy's pair and the near detail), and composeCorridor, the mockup's corridor (the fixture) built with it as maze.ts will
// build the maze: the walls and the ivy chunked, tinted as their zone, on the flags, with the near detail in the group.

const g = composeCorridor(new Surfaces('high', null));
const chunked = (root: THREE.Object3D, kind: string) =>
  root.children.filter((c) => new RegExp(`^${kind}\\d+$`).test(c.name)) as THREE.InstancedMesh[];
const countOf = (root: THREE.Object3D, kind: string) => chunked(root, kind).reduce((s, m) => s + m.count, 0);
const meshesIn = (root: THREE.Object3D) => {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh); });
  return out;
};

afterEach(() => vi.restoreAllMocks());

test('the maze adds what the ledger says on High', () => {
  tell(g, HIGH); g.look.near.eye(0, 0);
  const near = drawCost(g.look.near); expect(near.draws + near.casting).toBe(MAZE_ADDED_CALLS_HIGH);
  const all = drawCost(g), chunks = g.children.filter((c) => /^walls\d+$/.test(c.name)).length;
  expect(all.draws - near.draws).toBeLessThanOrEqual(2 * chunks + 1); // walls and ivy a chunk, and the floor: caps and plinths add none
  expect(all.triangles).toBeLessThan(32 * 36 + 2 + 350_000 + 5 * 2);
  expect(MAZE_ADDED_CALLS_HIGH).toBe(8);
});

test('Low draws less: no relief, three kinds of detail close in, no sheets, the same walls', () => {
  tell(g, LOW); g.look.near.eye(0, 0);
  expect(drawCost(g.look.near).draws).toBe(3); expect(CANYON.uRelief.value).toBe(0); expect(countOf(g, 'walls')).toBe(32);
  expect((g.look.near.getObjectByName('mazeMist') as THREE.InstancedMesh).count).toBe(0);
  tell(g, HIGH); g.look.near.eye(0, 0);
  expect(CANYON.uRelief.value).toBe(1);
});

test('32 walls, 5 curtains, one floor, each wall tinted as its zone', () => {
  const { layout, walls } = fixtureLayout();
  expect(g.name).toBe('mazeCorridor');
  expect(countOf(g, 'walls')).toBe(32); expect(countOf(g, 'ivy')).toBe(5);
  expect(g.children.filter((c) => c.name === 'floor')).toHaveLength(1);
  const floor = g.getObjectByName('floor') as THREE.Mesh;
  expect(floor.material).toBe(g.look.materials.floor); expect(floor.receiveShadow).toBe(true);
  // The fixture's one zone, sector 1 (stored 2): the walls take its wall colour through the stone's tint (M11).
  const zone = zoneOf(layout, MID, MID), want = stoneTint(SECTORS[zone - 1].wallColor, [0, 0, 0]), c = new THREE.Color();
  expect(zone).toBe(2);
  const at: string[] = [];
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  for (const mesh of chunked(g, 'walls')) {
    expect(mesh.material).toBe(g.look.materials.wall);
    expect(mesh.castShadow && mesh.receiveShadow).toBe(true);
    expect(mesh.customDepthMaterial).toBe(g.look.wallDepth); // its plinth's shadow stands back where the plinth does (F-8)
    for (let i = 0; i < mesh.count; i++) {
      mesh.getColorAt(i, c);
      expect([c.r - want[0], c.g - want[1], c.b - want[2]].every((v) => Math.abs(v) < 1e-6)).toBe(true);
      mesh.getMatrixAt(i, m); m.decompose(p, q, s);
      at.push(`${p.x.toFixed(3)},${p.z.toFixed(3)}`);
      // Collinear neighbours alternate a thickness 1 cm apart, as maze.ts's static walls do, so no two share a face.
      const along = Math.abs(Math.round(Math.abs(new THREE.Vector3(1, 0, 0).applyQuaternion(q).x) > 0.5 ? p.x / CONFIG.CELL : p.z / CONFIG.CELL)) % 2;
      expect(s.z).toBeCloseTo(along === 0 ? 1 : (CONFIG.WALL_T - 0.01) / CONFIG.WALL_T, 6);
    }
  }
  expect(at.sort()).toEqual(walls.map((w) => `${w.x.toFixed(3)},${w.z.toFixed(3)}`).sort());
  // Each wall is the dressed wall a cell and a wall's thickness long, short by 3 cm: 36 triangles, capped and on its plinth.
  const geo = chunked(g, 'walls')[0].geometry;
  expect(geo.index!.count / 3).toBe(36); expect(new Set(geo.getAttribute('aPart').array)).toEqual(new Set([0, 1, 2]));
  geo.computeBoundingBox(); expect(geo.boundingBox!.max.x - geo.boundingBox!.min.x).toBeCloseTo(CONFIG.CELL + CONFIG.WALL_T - 0.03, 5);
});

test('the curtains hang from under the coping, or climb from the foot, as far as each face reaches, a chunk each', () => {
  const { layout, ivy } = fixtureLayout(), m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  const curtains = chunked(g, 'ivy'), seen: string[] = [];
  for (const mesh of curtains) {
    expect(mesh.material).toBe(g.look.ivy.material); expect(mesh.geometry).toBe(g.look.ivy.geo);
    expect(mesh.castShadow).toBe(false); expect(mesh.receiveShadow).toBe(true);
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m); m.decompose(p, q, s);
      const f = ivy.find((v) => Math.abs(s.x - 2.6 * v.scale) < 1e-5 && Math.abs(s.y - ivyReach(v.cell * 4 + DIRS.indexOf(v.side), v.hanging, layout.seed)) < 1e-4)!;
      expect(f).toBeDefined();
      seen.push(`${f.cell}${f.side}`);
      const top = new THREE.Vector3(0, 0, 0).applyMatrix4(m);
      expect(top.y).toBeCloseTo(f.hanging ? CONFIG.WALL_H - CAP_H : 0, 5);
    }
  }
  expect(seen.sort()).toEqual(ivy.map((f) => `${f.cell}${f.side}`).sort());
});

test('nothing in it is a light; every geometry is finite; every tinted mesh has a colour for every instance', () => {
  let lights = 0;
  g.traverse((o) => { if ((o as THREE.Light).isLight) lights++; });
  expect(lights).toBe(0);
  for (const mesh of meshesIn(g)) {
    expect((mesh.geometry.getAttribute('position').array as Float32Array).every(Number.isFinite), mesh.name).toBe(true);
    const im = mesh as THREE.InstancedMesh;
    if (!im.isInstancedMesh) continue;
    expect((im.instanceMatrix.array as Float32Array).every(Number.isFinite), mesh.name).toBe(true);
    if (im.instanceColor) expect(im.instanceColor.count, mesh.name).toBe(im.instanceMatrix.count);
  }
  for (const mesh of chunked(g, 'walls')) expect(mesh.instanceColor).not.toBeNull();
});

test('a second look is its own: its own layout map and near detail, the session\'s textures (Review Focus 5)', () => {
  const s = new Surfaces('high', null), a = mazeLook(fixtureLayout().layout, s), b = mazeLook(fixtureLayout().layout, s);
  expect(a.near).not.toBe(b.near); expect(a.materials.wall).not.toBe(b.materials.wall); expect(a.materials.wall.map).toBe(b.materials.wall.map);
  expect(a.ivy.material).not.toBe(b.ivy.material); expect(a.ivy.material.map).toBe(b.ivy.material.map);
  expect(a.wallDepth).not.toBe(b.wallDepth);
});

test('the look\'s near detail wears the look\'s materials and hears the canyon; its mist is the sheets\' own', () => {
  const look = g.look, near = look.near;
  expect(near).toBeInstanceOf(NearDetail); expect(near.parent).toBe(g);
  expect(near.getObjectByName('canyon')).toBeDefined(); // canyonAware: the sky and the graphics values reach CANYON (F-4)
  const mat = (name: string) => (near.getObjectByName(name) as THREE.Mesh).material;
  expect(mat('nearRocks')).toBe(look.materials.rock); expect(mat('nearStones')).toBe(look.materials.stones);
  expect(mat('nearTufts')).toBe(look.materials.tuft); expect(mat('nearPlants')).toBe(look.materials.plant);
  expect(mat('nearLeaves')).toBe(look.materials.leaf);
  expect((mat('mazeMist') as THREE.Material).customProgramCacheKey()).toBe('mz:mist');
  expect(look.layout.seed).toBe(fixtureLayout().layout.seed);
  expect(KIT_KINDS).toHaveLength(6);
});

test('disposing the corridor frees its layout map, once (Review Focus 5)', () => {
  const freed: THREE.DataTexture[] = [], dispose = THREE.DataTexture.prototype.dispose;
  const isMap = (t: THREE.DataTexture, n: number) => t.image.width === n && t.image.height === 2 * n;
  vi.spyOn(THREE.DataTexture.prototype, 'dispose').mockImplementation(function (this: THREE.DataTexture) { freed.push(this); dispose.call(this); });
  const c = composeCorridor(new Surfaces('high', null)), n = fixtureLayout().layout.n;
  disposeObjects(c);
  const maps = freed.filter((t) => isMap(t, n));
  expect(maps).toHaveLength(1);
  c.look.near.dispose(); // twice: nothing more
  expect(freed.filter((t) => isMap(t, n))).toHaveLength(1);
});

test('a face kept bare (a page\'s, a hide spot\'s) is bare in the look\'s layout, and no curtain hangs on it', () => {
  const page = { cell: cellIdx(MID, MID - 1), side: 'W' as const }, ivied = fixtureLayout().ivy[1]; // hanging on the west face at z = -20
  const c = composeCorridor(new Surfaces('high', null), { bare: [page, { cell: ivied.cell, side: ivied.side }] });
  const [px, pz] = [MID, MID - 1];
  expect(wallOn(c.look.layout, px, pz, 'W')).toBe(true);
  expect(bareOn(c.look.layout, px, pz, 'W')).toBe(true); expect(bareOn(c.look.layout, px, pz, 'E')).toBe(false);
  expect(bareOn(g.look.layout, px, pz, 'W')).toBe(false); // the fixture itself is left as it was
  expect(countOf(c, 'ivy')).toBe(4);
  disposeObjects(c);
});

test('a zone given puts every maze cell in it: the walls take its tint and the stone its moss; the Yard and the fixture are left', () => {
  const s = new Surfaces('high', null), fx = fixtureLayout().layout, c = new THREE.Color();
  const ashen = composeCorridor(s, { zone: 0 }), want = stoneTint(SECTORS[0].wallColor, [0, 0, 0]);
  // The zone byte (G, the zone + 1) is the one the stone's moss and the near detail read; every other byte is the fixture's.
  for (let i = 0; i < fx.cells.length; i++) {
    expect(ashen.look.layout.cells[i]).toBe(i % 4 === 1 && fx.cells[i] !== 0 ? 1 : fx.cells[i]);
  }
  for (const mesh of chunked(ashen, 'walls')) for (let i = 0; i < mesh.count; i++) {
    mesh.getColorAt(i, c);
    expect([c.r - want[0], c.g - want[1], c.b - want[2]].every((v) => Math.abs(v) < 1e-6)).toBe(true);
  }
  expect(zoneOf(fx, MID, MID)).toBe(2); expect(zoneOf(g.look.layout, MID, MID)).toBe(2); // the fixture and the default keep theirs
  // With faces kept bare too: both hold.
  const page = { cell: cellIdx(MID, MID - 1), side: 'W' as const }, both = composeCorridor(s, { zone: 0, bare: [page] });
  expect(zoneOf(both.look.layout, MID, MID - 1)).toBe(1); expect(bareOn(both.look.layout, MID, MID - 1, 'W')).toBe(true);
  for (const z of [-1, 0.5, SECTORS.length]) expect(() => composeCorridor(s, { zone: z }), `${z}`).toThrow(/no zone/);
  disposeObjects(ashen); disposeObjects(both);
});

test('the corridor\'s wall zone is the fixture\'s own rule, named so, and no run reads it (ledger 156)', () => {
  // The fixture's rule: the larger of a wall's two cells' zones, 0 (tinted 0xffffff) only when both are the Yard's or off the
  // grid. A run's (maze.ts sectorOfEdge) differs: the first cell's sector, and YARD_WALL for any wall that touches the Yard.
  const { layout, walls } = fixtureLayout(), h = CONFIG.CELL / 2;
  for (const w of walls) {
    const [a, b] = w.alongX ? [[w.x, w.z - h], [w.x, w.z + h]] : [[w.x - h, w.z], [w.x + h, w.z]];
    expect(fixtureWallZone(layout, w.x, w.z, w.alongX)).toBe(Math.max(zoneOf(layout, gridIndex(a[0]), gridIndex(a[1])), zoneOf(layout, gridIndex(b[0]), gridIndex(b[1]))));
  }
  // A wall between a zone's cell and a Yard cell takes the zone (a run's would be the Yard's grey); off the grid, none.
  const cells = layout.cells.slice(); cells[cellIdx(MID, MID) * 4 + 1] = 0;
  const yard = { ...layout, cells };
  expect(zoneOf(yard, MID, MID)).toBe(0); expect(zoneOf(yard, MID, MID - 1)).toBe(2);
  expect(fixtureWallZone(yard, 0, -h, true)).toBe(2);
  expect(fixtureWallZone(layout, 1e4, 1e4, true)).toBe(0);
  // Fixture-only: compose.ts is the one module that names it; maze.ts builds a run's walls with its own rule.
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : /\.ts$/.test(e.name) ? [`${dir}/${e.name}`] : []));
  const naming = files('src').filter((f) => /\b(?:fixtureWallZone|wallZone)\b/.test(readFileSync(f, 'utf8')));
  expect(naming).toEqual(['src/render/maze/compose.ts']);
  expect(readFileSync('src/render/maze/compose.ts', 'utf8')).toMatch(/Fixture-only[^/]*sectorOfEdge[^/]*\*\/\nexport function fixtureWallZone\(/);
});

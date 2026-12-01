import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { createWorld } from '../../src/core/world';
import { sideKey } from '../../src/core/wallEdits';
import { buildMazeMeshes } from '../../src/render/maze';
import { makeTextures } from '../../src/render/textures';
import { DOOR_H, DOOR_W, WorldLooksView, doorwayGeometry, frameGeometry, type WorldLookState } from '../../src/render/worldLooks';
import { CONFIG } from '../../src/config';

const world = createWorld(7);
const maze = buildMazeMeshes(world, makeTextures());
const fixed = [...world.fixed.keys()].filter((e) => world.fixed[e] === 1);
const side = sideKey(world.exit.cell === 5 ? 6 : 5, 'N');

const blank = (): WorldLookState => ({
  holes: { edges: [], sides: [] }, doors: { edges: [], sides: [] }, seals: [], pink: { sides: [], on: false },
  textured: { edges: [], sides: [] }, plates: [],
});
const matrixOf = (mesh: THREE.InstancedMesh, i: number) => {
  const m = new THREE.Matrix4();
  mesh.getMatrixAt(i, m);
  return m;
};
const named = (v: WorldLooksView, name: string) => v.made.find((o) => o.name === name) as THREE.InstancedMesh | undefined;

describe('the world as it looks (render/worldLooks)', () => {
  test('a hole stands its wall down and leaves a ghost; gone again, the wall stands as it was', () => {
    const scene = new THREE.Scene(), v = new WorldLooksView(maze, scene, null);
    const ref = maze.walls.edge.get(fixed[100])!, before = matrixOf(ref.mesh, ref.index);
    v.update({ ...blank(), holes: { edges: [fixed[100]], sides: [side] } }, 0);
    expect(matrixOf(ref.mesh, ref.index).determinant()).toBe(0);
    expect(named(v, 'worldHoles')!.count).toBe(2);
    v.update(blank(), 1);
    expect(matrixOf(ref.mesh, ref.index).equals(before)).toBe(true);
    expect(v.made).toHaveLength(0);
    v.dispose();
    expect(scene.getObjectByName('worldLooks')).toBeUndefined();
  });

  test('a door: the wall gone, a doorway in its look and a pink outline; a seal: a grey wall; P2: the stone', () => {
    const scene = new THREE.Scene(), v = new WorldLooksView(maze, scene, null);
    const e = fixed[200], look = maze.walls.edge.get(e)!.look;
    v.update({ ...blank(), doors: { edges: [e], sides: [side] }, seals: [5], textured: { edges: [fixed[300]], sides: [] } }, 0);
    expect(new Set(v.made.map((o) => o.name))).toEqual(new Set(['worldDoorFrames', `worldDoors.${look}`, 'worldDoors.white', 'worldSeals', 'worldTextured']));
    expect(named(v, 'worldDoorFrames')!.count).toBe(2);
    expect(named(v, 'worldTextured')!.material).toBe(maze.walls.look.materials.wall);
    expect(matrixOf(maze.walls.edge.get(fixed[300])!.mesh, maze.walls.edge.get(fixed[300])!.index).determinant()).toBe(0);
    v.dispose();
    expect(matrixOf(maze.walls.edge.get(e)!.mesh, maze.walls.edge.get(e)!.index).determinant()).not.toBe(0);
  });

  test('the pink stretch flickers only while on; the same state builds once', () => {
    const scene = new THREE.Scene(), v = new WorldLooksView(maze, scene, null);
    const s = { ...blank(), pink: { sides: [side], on: true } };
    v.update(s, 0);
    const made = v.made[0];
    const mat = (made as THREE.Mesh).material as THREE.MeshBasicMaterial;
    const seen = new Set<number>();
    for (let t = 0; t < 4; t += 0.05) {
      v.update(s, t);
      seen.add(mat.opacity);
    }
    expect(v.made[0]).toBe(made);
    expect(seen.size).toBeGreaterThan(1);
    v.update({ ...s, pink: { sides: [side], on: false } }, 5);
    expect(mat.opacity).toBe(0);
    expect(v.made).toHaveLength(0); // off, nothing is made for it
    v.dispose();
  });

  test('the doorway leaves an opening DOOR_W by DOOR_H; the outline goes round it', () => {
    const g = doorwayGeometry(), pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(pos.getX(i)) < DOOR_W / 2 - 1e-6) expect(pos.getY(i)).toBeGreaterThanOrEqual(DOOR_H - 1e-6);
    }
    g.computeBoundingBox();
    expect(g.boundingBox!.max.y).toBeCloseTo(CONFIG.WALL_H);
    expect(g.getAttribute('aPart')).toBeDefined();
    const f = frameGeometry();
    f.computeBoundingBox();
    expect(f.boundingBox!.max.y).toBeGreaterThan(DOOR_H);
    expect(f.boundingBox!.max.z).toBeGreaterThan(CONFIG.WALL_T / 2);
  });

  // Beta 15c: the frame's inner faces lay in the jambs' and the lintel's planes, so the two fought for the same pixels
  // (the jagged inner edges in the world-door shot). Each stands a hair into the opening now.
  test("the pink frame shares no plane with the doorway: its inner faces stand into the opening, its top under the lintel's", () => {
    const pos = frameGeometry().getAttribute('position');
    const xs = new Set<number>(), ys = new Set<number>();
    for (let i = 0; i < pos.count; i++) {
      xs.add(Math.round(Math.abs(pos.getX(i)) * 1e6) / 1e6);
      ys.add(Math.round(pos.getY(i) * 1e6) / 1e6);
    }
    expect(xs.has(DOOR_W / 2)).toBe(false); // the jambs' inner faces
    expect(ys.has(DOOR_H)).toBe(false); // the lintel's underside
    expect(Math.min(...xs)).toBeLessThan(DOOR_W / 2); // into the opening
    expect(Math.min(...[...ys].filter((y) => y > 1))).toBeLessThan(DOOR_H);
    expect(Math.min(...xs)).toBeGreaterThan(DOOR_W / 2 - 0.05); // by a hair: the opening is the tool's still
  });
});

describe('the wall plates', () => {
  test('each plate is a plane facing the corridor, off its face, at its height', () => {
    const ctx = { font: '', fillStyle: '', textBaseline: '', measureText: (t: string) => ({ width: t.length * 20 }), fillRect: () => {}, fillText: () => {} };
    const make = (w: number, h: number) => ({ width: w, height: h, getContext: () => ctx }) as unknown as HTMLCanvasElement;
    const scene = new THREE.Scene(), v = new WorldLooksView(maze, scene, make);
    v.update({ ...blank(), plates: [{ text: '// TODO', x: 10, z: 20, yaw: -Math.PI / 2, pink: true, y: 8.2 }, { text: 'note', x: 0, z: 0, yaw: 0, pink: false, y: 1.6 }] }, 0);
    const plates = v.made.filter((o) => o.name === 'worldPlate') as THREE.Mesh[];
    expect(plates).toHaveLength(2);
    expect(plates[0].position.x).toBeCloseTo(10 - 0.8);
    expect(plates[0].position.y).toBeCloseTo(8.2);
    expect(plates[1].position.z).toBeCloseTo(0.04);
    expect(plates[0].visible).toBe(true);
    v.dispose();
  });
});

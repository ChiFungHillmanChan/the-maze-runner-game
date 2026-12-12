import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import { edgeCenter } from '../../../src/core/grid';
import { createWorld } from '../../../src/core/world';
import { chunkOfPoint } from '../../../src/render/chunks';
import { awareIn } from '../../../src/render/gfx/aware';
import { applyPoses, brokenLift, buildMazeMeshes } from '../../../src/render/maze';
import { makeTextures } from '../../../src/render/textures';
import { HIGH, tell } from '../drawCost';

const world = createWorld(7);
const maze = buildMazeMeshes(world, makeTextures());
const night = (t: number, broken = false) => applyPoses(maze, world, { day: 1, phase: 'night', t }, 1, false, broken);
const dusk = (t: number) => applyPoses(maze, world, { day: 1, phase: 'dusk', t }, 1);

test('the running faces have bright polished edges and a darker recessed web on both sides', () => {
  const track = maze.grooves[0].geometry, p = track.getAttribute('position'), color = track.getAttribute('color');
  for (const side of [-1, 1]) {
    const rail = Array.from({ length: p.count }, (_, i) => i).filter(i => side * p.getZ(i) > 0);
    const top = rail.filter(i => p.getY(i) > 0.02);
    expect(Math.max(...top.map(i => color.getX(i)))).toBeGreaterThan(1.9);
    expect(Math.min(...rail.map(i => color.getX(i)))).toBeLessThan(0.8);
  }
});

test('catches cross a chunk edge with their panel and leave the vacated opening empty on both axes', () => {
  tell(maze.group, HIGH);
  const iron = maze.group.getObjectByName('slideIron') as THREE.InstancedMesh;
  const arrows = maze.group.getObjectByName('slideDirection') as THREE.InstancedMesh;
  const at = (mesh: THREE.InstancedMesh, x: number, z: number) => {
    const m = new THREE.Matrix4();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      if (Math.hypot(m.elements[12] - x, m.elements[14] - z) < 1e-4) return m.elements;
    }
  };
  for (const alongX of [false, true]) {
    const p = maze.pieces.shift.find(w => w.alongX === alongX && world.states[1][w.id] === 1
      && chunkOfPoint(w.x0, w.z0) !== chunkOfPoint(w.x0 + w.dx, w.z0 + w.dz))!;
    const sample = (fraction: number) => {
      if (fraction === 0) dusk(CONFIG.DUSK - 2);
      else night(CONFIG.SHIFT_DURATION * fraction);
      const x = p.x0 + p.dx * fraction, z = p.z0 + p.dz * fraction;
      const slot = maze.shift.at[p.id], wall = new THREE.Matrix4();
      maze.shift.meshes[slot.chunk].getMatrixAt(slot.index, wall);
      expect(wall.elements.slice(12, 15)).toEqual([x, 0, z]);
      for (const a of awareIn(iron.parent!)) a.eye?.(x, z);
      const frame = at(iron, x, z)!;
      expect(frame[13]).toBeCloseTo(p.lift);
      expect(!!at(arrows, x, z)).toBe(fraction === 0.5);
      if (fraction > 0) for (const mesh of [iron, arrows]) expect(at(mesh, p.x0, p.z0)).toBeUndefined();
      return frame.slice(0, 12);
    };
    const start = sample(0);
    expect(sample(0.5)).toEqual(start);
    expect(sample(1)).toEqual(start);
  }
});

test('only the next wave rattles in the last 1.2 s, at the current rest, even across dusk', () => {
  for (const [i, at] of CONFIG.WAVE_TIMES.entries()) {
    const before = (s: number) => at === 0 ? dusk(CONFIG.DUSK - s) : night(at - s);
    before(1.21);
    expect(maze.warnings).toHaveLength(0);
    before(1.19);
    const atRisk = world.shiftWalls.filter(w => world.states[i][w.id] !== world.states[i + 1][w.id]);
    expect(maze.warnings.map(p => p.id)).toEqual(atRisk.map(w => w.id));
    for (const p of maze.warnings) {
      expect(maze.moving).not.toContain(p);
      expect(p).toMatchObject(edgeCenter(world.shiftWalls[p.id].edges[world.states[i][p.id]]));
    }
    night(at);
    expect(maze.warnings).toHaveLength(0);
    night(at + 0.5);
    expect(maze.moving.filter(p => p.id < world.shiftWalls.length).map(p => p.id)).toEqual(atRisk.map(w => w.id));
  }
  night(CONFIG.WAVE_TIMES[1] - 0.5, true);
  expect(maze.warnings).toHaveLength(0);
});

test('an idle frame skips even reading the sliders, and a mid-wave frame visits only changing walls', () => {
  const real = maze.pieces.shift;
  let visits = 0;
  maze.pieces.shift = new Proxy(real, {
    get(list, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) visits++;
      return Reflect.get(list, key, receiver);
    },
  });
  try {
    night(30);
    visits = 0;
    night(31);
    expect(visits).toBe(0);
    const at = CONFIG.WAVE_TIMES[1];
    night(at + 1);
    visits = 0;
    night(at + 2);
    const changing = world.shiftWalls.filter(w => world.states[1][w.id] !== world.states[2][w.id]);
    expect(visits).toBeLessThanOrEqual(changing.length);
    expect(changing.length).toBeGreaterThan(0);
  } finally {
    maze.pieces.shift = real;
  }
});

test('fast-forward, broken builds and rewind resync even if the intervening rest was skipped', () => {
  night(3);
  night(CONFIG.WAVE_TIMES[2] + 1);
  night(CONFIG.WAVE_TIMES[2] + CONFIG.SHIFT_DURATION);
  for (const w of world.shiftWalls) expect(maze.pieces.shift[w.id]).toMatchObject(edgeCenter(w.edges[world.states[3][w.id]]));
  night(40, true);
  expect(maze.pieces.shift[1].y).toBe(brokenLift(1));
  night(40);
  for (const w of world.shiftWalls) expect(maze.pieces.shift[w.id]).toMatchObject({ ...edgeCenter(w.edges[world.states[1][w.id]]), y: 0 });
  dusk(30);
  for (const w of world.shiftWalls) expect(maze.pieces.shift[w.id]).toMatchObject(edgeCenter(w.edges[0]));
});

import * as THREE from 'three';
import { expect, test, vi } from 'vitest';
import { CONFIG } from '../../../src/config';
import { createWorld } from '../../../src/core/world';
import { awareIn } from '../../../src/render/gfx/aware';
import { WallDust, applyPoses, buildMazeMeshes } from '../../../src/render/maze';
import { makeTextures } from '../../../src/render/textures';
import { HIGH, LOW, drawCost, tell } from '../drawCost';

const world = createWorld(7), maze = buildMazeMeshes(world, makeTextures());

test('the painted running surfaces stand above a recessed bed, still flush enough to walk across', () => {
  const g = maze.grooves[0].geometry, p = g.getAttribute('position');
  const heights = (sign: number) => Array.from({ length: p.count }, (_, i) =>
    Math.sign(p.getZ(i)) === sign && Math.abs(p.getZ(i)) > 0.27 ? p.getY(i) : 0);
  for (const side of [-1, 1]) {
    const high = Math.max(...heights(side));
    expect(high).toBeGreaterThan(0.01);
    expect(high).toBeLessThan(0.05);
  }
  expect(drawCost(maze.grooves[0]).draws).toBe(1);
});

test('the nearby ironwork unlocks before travel, follows the slab and seats at rest, all in one batch', () => {
  const mesh = maze.group.getObjectByName('slideIron') as THREE.InstancedMesh;
  expect(mesh).toBeInstanceOf(THREE.InstancedMesh);
  const p = maze.pieces.shift.find(p => world.states[1][p.id] !== 0)!;
  const eye = (x: number, z: number) => {
    for (const a of awareIn(maze.group)) a.eye?.(x, z);
  };
  const iron = (): THREE.Matrix4 => {
    eye(p.x, p.z + 1);
    const m = new THREE.Matrix4();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      if (Math.abs(m.elements[12] - p.x) < 1e-4 && Math.abs(m.elements[14] - p.z) < 1e-4) return m;
    }
    throw new Error('No ironwork over the current wall centre');
  };
  tell(maze.group, HIGH);
  const rest = iron();
  expect(drawCost(mesh)).toMatchObject({ draws: 1, casting: 0 });
  const version = mesh.instanceMatrix.version;
  iron();
  expect(mesh.instanceMatrix.version).toBe(version);
  applyPoses(maze, world, { day: 1, phase: 'dusk', t: CONFIG.DUSK - 0.2 }, 1);
  expect(iron().elements[13]).toBeGreaterThan(rest.elements[13] + 0.02);
  applyPoses(maze, world, { day: 1, phase: 'night', t: 5 }, 1);
  const moving = iron();
  expect(moving.elements[13]).toBeGreaterThan(rest.elements[13] + 0.02);
  expect(moving.elements.slice(0, 12)).toEqual(rest.elements.slice(0, 12));
  applyPoses(maze, world, { day: 1, phase: 'night', t: 12 }, 1);
  expect(iron().elements[13]).toEqual(rest.elements[13]);
  eye(0, 0);
  expect(mesh.count).toBe(0);
  tell(maze.group, LOW);
  eye(p.x, p.z);
  expect(mesh.count).toBe(0);
});

test('dev comparison mode keeps the old flat tracks and skips new local attachments and bursts', () => {
  vi.stubGlobal('location', { search: '?plainWalls' });
  try {
    const plain = buildMazeMeshes(world, makeTextures()), dust = new WallDust();
    expect(plain.group.getObjectByName('slideIron')).toBeUndefined();
    const p = plain.pieces.shift[0];
    dust.update(1 / 60, [p], 0x808080, p.x, p.z);
    expect(dust.points.visible).toBe(false);
    expect(drawCost(plain.grooves[0]).triangles).toBe(2 * plain.grooves[0].count);
    plain.near.dispose();
  } finally {
    vi.unstubAllGlobals();
  }
});

test('the warmer and cooler sectors leave their own tint on the tracks', () => {
  const warm = new THREE.Color(), cool = new THREE.Color();
  function trackColor(sector: number, target: THREE.Color) {
    const p = maze.pieces.shift.find(p => world.shiftWalls[p.id].sector === sector)!;
    const matrix = new THREE.Matrix4();
    for (const mesh of maze.grooves) for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      if (matrix.elements[12] === p.x0 + p.dx / 2 && matrix.elements[14] === p.z0 + p.dz / 2) {
        if (mesh.instanceColor) mesh.getColorAt(i, target);
        return;
      }
    }
  }
  trackColor(2, warm); // Sunscar
  trackColor(5, cool); // Duskmere
  expect(warm.r).toBeGreaterThan(warm.b);
  expect(cool.b).toBeGreaterThan(cool.r);
});

test('seeking straight into a warning leaves the affected catches raised on the first frame', () => {
  applyPoses(maze, world, { day: 1, phase: 'day', t: 1 }, 1);
  applyPoses(maze, world, { day: 1, phase: 'night', t: CONFIG.WAVE_TIMES[2] - 0.1 }, 1);
  expect(maze.warnings.length).toBeGreaterThan(0);
  expect(maze.warnings.every(p => p.lift > 0)).toBe(true);
});

test('Low keeps two track triangles per instance and no ironwork, with no rebuild on a switch', () => {
  const mesh = maze.grooves[0], geometry = mesh.geometry, material = mesh.material;
  tell(maze.group, LOW);
  expect(drawCost(mesh)).toEqual({ draws: 1, casting: 0, triangles: mesh.count * 2 });
  tell(maze.group, HIGH);
  expect(drawCost(mesh).triangles).toBeGreaterThan(mesh.count * 2);
  expect(mesh.geometry).toBe(geometry);
  expect(mesh.material).toBe(material);
});

test('on Low and High the chevrons point along the leading catch before travel, then reverse on a return slide', () => {
  const panel = maze.group.getObjectByName('slideDirection') as THREE.InstancedMesh;
  expect(panel).toBeInstanceOf(THREE.InstancedMesh);
  const p = maze.pieces.shift.find(p => world.states[1][p.id] === 1 && world.states[2][p.id] === 0)!;
  const at = (phase: 'dusk' | 'night', t: number) => {
    applyPoses(maze, world, { day: 1, phase, t }, 1);
    for (const a of awareIn(maze.group)) a.eye?.(p.x, p.z + 1);
    const m = new THREE.Matrix4();
    for (let i = 0; i < panel.count; i++) {
      panel.getMatrixAt(i, m);
      const v = m.elements;
      if (Math.abs(v[12] - p.x) < 1e-4 && Math.abs(v[14] - p.z) < 1e-4) {
        return Math.sign(v[0] * p.dx + v[2] * p.dz);
      }
    }
    return 0;
  };
  for (const level of [LOW, HIGH]) {
    tell(maze.group, level);
    expect(at('dusk', CONFIG.DUSK - 0.7)).toBe(1);
    expect(at('night', 5)).toBe(1);
    expect(at('night', CONFIG.SHIFT_DURATION)).toBe(0);
    expect(at('night', CONFIG.WAVE_TIMES[1] - 0.5)).toBe(-1);
    expect(at('night', CONFIG.WAVE_TIMES[1] + 3)).toBe(-1);
    expect(drawCost(panel)).toMatchObject({ draws: 1, casting: 0 });
    // Two plaques, each with a frame, a face and three flush inlays. Keep the active Low draw cheap.
    expect(drawCost(panel).triangles).toBeLessThanOrEqual(72 * panel.count);
  }
});

test('iron highlights break up across a textured surface', () => {
  const mesh = maze.group.getObjectByName('slideIron') as THREE.InstancedMesh;
  const material = mesh.material as THREE.MeshStandardMaterial;
  expect(material.normalMap).toBeInstanceOf(THREE.Texture);
  expect(mesh.geometry.getAttribute('uv').count).toEqual(mesh.geometry.getAttribute('position').count);
});

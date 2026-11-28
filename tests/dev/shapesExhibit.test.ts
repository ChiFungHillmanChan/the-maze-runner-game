import * as THREE from 'three';
import { expect, test } from 'vitest';
import { LOOK_DEVICE } from '../../src/dev/look';
import shapes from '../../src/dev/mazeExhibits/shapes';
import { presetValues } from '../../src/render/gfx/settings';

// The look page's shapes exhibit, built in Node: every builder once, each a mesh of its own, standing on the floor.

const built = shapes.build({ values: presetValues('high', LOOK_DEVICE) });
const meshes: THREE.Mesh[] = [];
built.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
const named = (n: string) => meshes.find((m) => m.name === `shapes:${n}`)!;
const tris = (m: THREE.Mesh) => (m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute('position').count) / 3;

test('it shows a dressed wall, three rocks, two chunky stones, a tuft and a plant, each its own draw', () => {
  expect(meshes.map((m) => m.name).sort()).toEqual([
    'shapes:floor', 'shapes:plant', 'shapes:rock0', 'shapes:rock1', 'shapes:rock2', 'shapes:stone0', 'shapes:stone1', 'shapes:tuft', 'shapes:wall',
  ]);
  expect(tris(named('wall'))).toBe(36);
  expect([0, 1, 2].map((i) => tris(named(`rock${i}`)))).toEqual([80, 80, 80]);
  expect(tris(named('tuft'))).toBe(42);
  expect(tris(named('plant'))).toBe(48);
});

test('everything stands on the floor, in front of the wall, in the eye\'s view', () => {
  for (const m of meshes) {
    if (m.name === 'shapes:floor' || m.name === 'shapes:wall') continue;
    const b = new THREE.Box3().setFromObject(m);
    expect(b.min.y, m.name).toBeCloseTo(0, 5); // standOn lifts each by its own bed (rockBed for a rock): none floats or sinks
    expect(b.min.z, m.name).toBeGreaterThan(named('wall').position.z + 0.37); // clear of the plinth's face
  }
  expect(shapes.eye[2]).toBeGreaterThan(named('wall').position.z);
});

import * as THREE from 'three';
import { expect, test } from 'vitest';
import ground from '../../src/dev/exhibits/ground';
import { LOOK_DEVICE } from '../../src/dev/look';
import { MASK_SPAN } from '../../src/render/gfx/paint/baseMask';
import { presetValues } from '../../src/render/gfx/settings';
import { sessionSurfaces } from '../../src/render/gfx/surfaces';

// The look page's ground exhibit, built in Node (no bank: the sets are their stand-ins), worn as the game will wear them.

const built = ground.build({ values: presetValues('high', LOOK_DEVICE) });
const mesh = (name: string) => built.getObjectByName(`ground:${name}`) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
const range = (geo: THREE.BufferGeometry, attr: string, k: 0 | 1) => {
  const a = geo.getAttribute(attr);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < a.count; i++) {
    const x = k === 0 ? a.getX(i) : a.getY(i);
    lo = Math.min(lo, x);
    hi = Math.max(hi, x);
  }
  return [lo, hi];
};

test('the path wears dirt in metres and its edge on the second UV set, along it in metres and clamped across it', () => {
  const s = sessionSurfaces(), path = mesh('path'), m = path.material;
  expect(ground.eye).toEqual([0, 1.7, 9]);
  expect(m.map).toBe(s.set('dirt').map);
  expect(m.alphaMap).toBe(s.set('pathedge').map);
  expect(m.alphaMap!.channel).toBe(1);
  expect(m.alphaMap!.wrapT).toBe(THREE.ClampToEdgeWrapping);
  expect(m.alphaMap!.wrapS).toBe(THREE.RepeatWrapping);
  expect(m.transparent).toBe(true);
  expect(m.depthWrite).toBe(false);
  expect(range(path.geometry, 'uv1', 0)).toEqual([0, 10]); // along: 10 m
  expect(range(path.geometry, 'uv1', 1)).toEqual([0, 1]); // across: edge to edge
  expect(range(path.geometry, 'uv', 0)).toEqual([0, 3]); // the dirt in metres
});

test('the trunk is 0.4 m across and 3 m tall, its bark a whole number of copies round, so it meets itself', () => {
  const trunk = mesh('bark'), bark = sessionSurfaces().set('bark');
  expect(trunk.material.map).toBe(bark.map);
  expect(range(trunk.geometry, 'uv', 0)).toEqual([0, 3]); // u up the trunk, in metres
  const [, round] = range(trunk.geometry, 'uv', 1);
  expect(Number.isInteger(round / bark.metres)).toBe(true);
  expect(round).toBeGreaterThan(0);
});

test('the cards stand upright, cut out at 0.45 and seen from both sides; the mask panel spans the mask', () => {
  for (const name of ['leaf', 'needle']) {
    const card = mesh(name), m = card.material;
    expect(m.map).toBe(sessionSurfaces().set(name).map);
    expect(m.alphaTest).toBe(0.45);
    expect(m.side).toBe(THREE.DoubleSide);
    const box = new THREE.Box3().setFromObject(card);
    expect(box.max.y - box.min.y).toBeCloseTo(1.5);
  }
  const panel = mesh('basemask');
  expect(panel.material.map).toBe(sessionSurfaces().set('basemask').map);
  expect(range(panel.geometry, 'uv', 0)).toEqual([0, MASK_SPAN]);
  expect(range(panel.geometry, 'uv', 1)).toEqual([0, MASK_SPAN]);
});

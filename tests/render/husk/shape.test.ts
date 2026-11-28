import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, test } from 'vitest';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  CORE_AT, CORE_COLOR, CORE_R, HUSK_H, LIGHT_AT, NECK_Y, SH_X, SH_Y, TILE_ROOT, TILE_STONE,
} from '../../../src/render/husk/pure/frame';
import { huskShape } from '../../../src/render/husk/shape';

const MOCKUP = new URL('../../../docs/superpowers/specs/2026-11-26-real-world-graphics/mockup-husks.html', import.meta.url);

/**
 * The mockup's module script, run from its source with THREE, mergeGeometries, mergeVertices and RoundedBoxGeometry passed in:
 * its helpers from `function mulberry32` to the end of `function noise3`, and its geometry from `const CORE_AT` to `const HUSK_INFO`.
 * (The file's first `function mulberry32` is the painters' script's: the slices start at the module script.)
 */
function loadMockup(): { huskC: () => { stone: THREE.BufferGeometry; root: THREE.BufferGeometry } } {
  const html = readFileSync(MOCKUP, 'utf8');
  const mod = html.slice(html.indexOf('<script type="module">'));
  const helpers = mod.slice(mod.indexOf('function mulberry32'), mod.indexOf('const gauss'));
  const geometry = mod.slice(mod.indexOf('const CORE_AT'), mod.indexOf('const HUSK_INFO'));
  const run = new Function('THREE', 'mergeGeometries', 'mergeVertices', 'RoundedBoxGeometry', `${helpers}\n${geometry}\nreturn { huskC };`);
  return run(THREE, mergeGeometries, mergeVertices, RoundedBoxGeometry);
}

const mockup = loadMockup();
const theirs = mockup.huskC();

const expectClose = (a: ArrayLike<number>, b: ArrayLike<number>, eps: number) => {
  expect(a.length).toBe(b.length);
  let worst = 0;
  for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]));
  expect(worst).toBeLessThanOrEqual(eps);
};
const scaled = (a: ArrayLike<number>, k: number) => Float32Array.from(a as ArrayLike<number>, (x) => x * k);
const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.getAttribute('position').count) / 3;
const bounds = (...gs: THREE.BufferGeometry[]) => {
  const b = new THREE.Box3();
  for (const g of gs) { g.computeBoundingBox(); b.union(g.boundingBox as THREE.Box3); }
  return b;
};

test('the stone and the root are the mockup\'s huskC(), vertex for vertex', () => {
  const ours = huskShape();
  for (const [k, tile] of [['stone', TILE_STONE], ['root', TILE_ROOT]] as const) {
    expectClose(ours[k].getAttribute('position').array, theirs[k].getAttribute('position').array, 1e-6);
    expectClose(ours[k].getAttribute('normal').array, theirs[k].getAttribute('normal').array, 1e-6);
    expectClose(ours[k].getAttribute('uv').array, scaled(theirs[k].getAttribute('uv').array, tile), 1e-6);
    expect([...ours[k].getAttribute('aRig').array]).toEqual([...theirs[k].getAttribute('aRig').array]);
  }
});

test('it is look C\'s figure: stone 4,168 and root 3,338 triangles, core 180, halo 2 (7,688 in all)', () => {
  const s = huskShape();
  expect(tris(s.stone)).toBe(4168);
  expect(tris(s.root)).toBe(3338);
  expect(tris(s.core)).toBe(180);
  expect(tris(s.halo)).toBe(2);
  expect(tris(s.stone) + tris(s.root) + tris(s.core) + tris(s.halo)).toBe(7688);
});

test('every vertex carries a rig: parts 0, ±1 and 2, weights and creep in range', () => {
  const s = huskShape();
  const seen = new Set<number>();
  for (const g of [s.stone, s.root]) {
    const a = g.getAttribute('aRig');
    expect(a.itemSize).toBe(4);
    for (let i = 0; i < a.count; i++) {
      seen.add(a.getX(i));
      expect(a.getY(i)).toBeGreaterThanOrEqual(0); expect(a.getY(i)).toBeLessThanOrEqual(1);
      expect(a.getZ(i)).toBeGreaterThanOrEqual(0); expect(a.getZ(i)).toBeLessThanOrEqual(1);
    }
  }
  expect([...seen].sort()).toEqual([-1, 0, 1, 2]);
});

test('it stands HUSK_H tall on its feet, under 1.2 m wide (husk.test.ts\'s bounds)', () => {
  const b = bounds(huskShape().stone, huskShape().root);
  expect(b.max.y).toBeCloseTo(HUSK_H, 1);
  expect(b.min.y).toBeGreaterThan(-0.02);
  expect(b.max.x - b.min.x).toBeLessThan(1.2);
});

test('the core sits in the chest\'s hollow: its sphere\'s centre is CORE_AT, its radius CORE_R', () => {
  const g = huskShape().core;
  g.computeBoundingSphere();
  const s = g.boundingSphere as THREE.Sphere;
  expect(s.center.x).toBeCloseTo(CORE_AT[0], 5);
  expect(s.center.y).toBeCloseTo(CORE_AT[1], 5);
  expect(s.center.z).toBeCloseTo(CORE_AT[2], 5);
  expect(s.radius).toBeCloseTo(CORE_R, 5);
});

test('the halo is a unit card', () => {
  const h = huskShape().halo;
  expect(h.getAttribute('position').count).toBe(4);
  const b = bounds(h);
  expect(b.max.x - b.min.x).toBeCloseTo(1, 6);
  expect(b.max.y - b.min.y).toBeCloseTo(1, 6);
});

test('it is built once a session', () => expect(huskShape()).toBe(huskShape()));

test('the frame is the game\'s: husk.ts and storyProps.ts hold the same green, husk.ts the same core, light, shoulders and bury', () => {
  const read = (f: string) => readFileSync(new URL(`../../../src/render/${f}`, import.meta.url), 'utf8');
  const husk = read('husk.ts'), story = read('storyProps.ts');
  const green = `const CORE_COLOR = 0x${CORE_COLOR.toString(16)};`;
  expect(husk).toContain(green);
  expect(story).toContain(green);
  const at = (v: readonly number[]) => `new THREE.Vector3(${v.join(', ')})`;
  expect(husk).toContain(at(CORE_AT));
  expect(husk).toContain(at(LIGHT_AT));
  expect(husk).toContain(`SHOULDER_Y = ${SH_Y};`);
  expect(husk).toContain(`SHOULDER_X = ${SH_X};`);
  expect(husk).toContain('BURY = 2.7;');
  expect(NECK_Y).toBe(2.12);
});

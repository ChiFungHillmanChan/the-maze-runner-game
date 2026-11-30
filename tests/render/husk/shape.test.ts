import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, test } from 'vitest';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  BURY, CORE_AT, CORE_COLOR, CORE_R, HUSK_H, LIGHT_AT, NECK_Y, SH_X, SH_Y, TILE_ROOT, TILE_STONE,
} from '../../../src/render/husk/pure/frame';
import { JOINTS, PART } from '../../../src/render/husk/pure/joints';
import { huskShape } from '../../../src/render/husk/shape';
import { loadMotionMockup } from './motionMockup';

const MOCKUP = new URL('../../../docs/superpowers/specs/2026-11-26-real-world-graphics/mockup-husks.html', import.meta.url);

/**
 * The look C mockup's module script, run from its source with THREE, mergeGeometries, mergeVertices and RoundedBoxGeometry
 * passed in: its helpers from `function mulberry32` to the end of `function noise3`, and its geometry from `const CORE_AT` to
 * `const HUSK_INFO`. (The file's first `function mulberry32` is the painters' script's: the slices start at the module script.)
 * Today's figure (before lane huskrig) was this one vertex for vertex, so its triangles are today's.
 */
function loadLookMockup(): { huskC: () => { stone: THREE.BufferGeometry; root: THREE.BufferGeometry } } {
  const html = readFileSync(MOCKUP, 'utf8');
  const mod = html.slice(html.indexOf('<script type="module">'));
  const helpers = mod.slice(mod.indexOf('function mulberry32'), mod.indexOf('const gauss'));
  const geometry = mod.slice(mod.indexOf('const CORE_AT'), mod.indexOf('const HUSK_INFO'));
  const run = new Function('THREE', 'mergeGeometries', 'mergeVertices', 'RoundedBoxGeometry', `${helpers}\n${geometry}\nreturn { huskC };`);
  return run(THREE, mergeGeometries, mergeVertices, RoundedBoxGeometry);
}

/** The motion mockup's figure: huskC re-rigged into its 13 parts, each part's stone and root merged (its Parts.build). */
const motion = loadMotionMockup(), theirs = motion.huskC();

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
/** Attribute `name` of `g`'s vertices in part `p`, in order. */
function ofPart(g: THREE.BufferGeometry, name: string, p: number): number[] {
  const a = g.getAttribute(name), part = g.getAttribute('aPart'), out: number[] = [];
  for (let i = 0; i < a.count; i++) if (part.getX(i) === p) for (let c = 0; c < a.itemSize; c++) out.push(a.array[i * a.itemSize + c]);
  return out;
}

/** Today's figure, look C (stage 5 Task 5, unrigged into parts): its stone's and root's triangles, and the core's 180 and the halo's 2. */
const today = loadLookMockup().huskC(), TODAY = { stone: 4168, root: 3338, core: 180, halo: 2, all: 7688 } as const;
/** The figure in 13 parts (lane huskrig): the motion mockup's. */
const RIGGED = { stone: 4168, root: 2570, core: 180, halo: 2, all: 6920 } as const;

test('each of the 13 parts\' stone and root is the motion mockup\'s huskC part, vertex for vertex, in figure rest space', () => {
  const ours = huskShape();
  expect(Object.keys(theirs).sort()).toEqual([...JOINTS].sort());
  for (const name of JOINTS) {
    for (const [k, tile] of [['stone', TILE_STONE], ['root', TILE_ROOT]] as const) {
      const want = theirs[name][k];
      if (want === undefined) {
        expect(ofPart(ours[k], 'position', PART[name]), `${name} has no ${k}`).toEqual([]);
        continue;
      }
      expectClose(ofPart(ours[k], 'position', PART[name]), want.getAttribute('position').array, 1e-6);
      expectClose(ofPart(ours[k], 'normal', PART[name]), want.getAttribute('normal').array, 1e-6);
      expectClose(ofPart(ours[k], 'uv', PART[name]), scaled(want.getAttribute('uv').array, tile), 1e-6);
    }
  }
  expect([theirs.pelvis.root, theirs.head.root]).toEqual([undefined, undefined]); // the pelvis and the head are bare stone
});

test('triangles a figure: today\'s, measured from the look C mockup today\'s figure was, and the rigged one\'s, at most 1.25 times it', () => {
  const s = huskShape();
  expect([tris(today.stone), tris(today.root)]).toEqual([TODAY.stone, TODAY.root]);
  expect([tris(s.stone), tris(s.root), tris(s.core), tris(s.halo)]).toEqual([RIGGED.stone, RIGGED.root, RIGGED.core, RIGGED.halo]);
  expect(TODAY.stone + TODAY.root + TODAY.core + TODAY.halo).toBe(TODAY.all);
  expect(RIGGED.stone + RIGGED.root + RIGGED.core + RIGGED.halo).toBe(RIGGED.all);
  expect(RIGGED.all).toBeLessThanOrEqual(TODAY.all * 1.25);
});

test('every vertex carries its part: aPart a float, one of the 13 JOINTS indices, and every part has stone', () => {
  const s = huskShape();
  for (const g of [s.stone, s.root]) {
    expect(Object.keys(g.attributes).sort()).toEqual(['aPart', 'normal', 'position', 'uv']); // the rig's aRig and the creep's aT are gone
    const a = g.getAttribute('aPart');
    expect(a.itemSize).toBe(1);
    expect(a.array).toBeInstanceOf(Float32Array);
    for (let i = 0; i < a.count; i++) expect(Number.isInteger(a.getX(i)) && a.getX(i) >= 0 && a.getX(i) < 13, `${i}`).toBe(true);
  }
  for (const name of JOINTS) expect(ofPart(s.stone, 'aPart', PART[name]).length, name).toBeGreaterThan(0);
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

/**
 * How `src` holds frame.ts's export `name`, under its own name `local`: 'import' when it imports it from frame.ts (in any
 * form, `name` or `name as local`), its own literal's numbers when it declares `local` itself (so the check reads values,
 * not formatting), or null when it has neither (a name it no longer has cannot drift).
 */
function heldBy(src: string, name: string, local: string): 'import' | number[] | null {
  for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*'[./]*husk\/pure\/frame'/g)) {
    const names = m[1].split(',').map((n) => n.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]);
    if (names.includes(name)) return 'import';
  }
  const own = new RegExp(`(?:const|,)\\s*${local}\\s*=\\s*((?:[^;,(]|\\([^)]*\\))*)`).exec(src);
  if (!own) return null;
  return [...own[1].matchAll(/(?<![\w.])-?(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)?)/g)].map((n) => Number(n[0]));
}

test('heldBy reads a frame name as imported, as its own literal\'s numbers, or as absent', () => {
  const imported = "import { BURY, CORE_COLOR, LIGHT_AT as LIGHT } from './husk/pure/frame';\nconst LIGHT_AT = new THREE.Vector3(...LIGHT);";
  expect(heldBy(imported, 'CORE_COLOR', 'CORE_COLOR')).toBe('import');
  expect(heldBy(imported, 'LIGHT_AT', 'LIGHT_AT')).toBe('import');
  expect(heldBy(imported, 'BURY', 'BURY')).toBe('import');
  const own = 'const CORE_COLOR = 0xbfff9a;\nconst CORE_AT = new THREE.Vector3(0, 1.68, -0.15);\nconst SHOULDER_Y = 1.97;\nconst BURY = 2.7;';
  expect(heldBy(own, 'CORE_COLOR', 'CORE_COLOR')).toEqual([0xbfff9a]);
  expect(heldBy(own, 'CORE_AT', 'CORE_AT')).toEqual([0, 1.68, -0.15]);
  expect(heldBy(own, 'SH_Y', 'SHOULDER_Y')).toEqual([1.97]);
  expect(heldBy(own, 'BURY', 'BURY')).toEqual([2.7]);
  expect(heldBy(own, 'SH_X', 'SHOULDER_X')).toBeNull();
  expect(heldBy('export const SH_X = 0.26, SH_Y = 1.97;', 'SH_Y', 'SH_Y')).toEqual([1.97]);
});

test('the frame is the game\'s: husk.ts holds frame.ts\'s green, core, light, shoulders and bury, by import, as the same values, or not at all; storyProps.ts the same green', () => {
  const read = (f: string) => readFileSync(new URL(`../../../src/render/${f}`, import.meta.url), 'utf8');
  const husk = read('husk.ts'), story = read('storyProps.ts');
  const names: readonly (readonly [string, string, readonly number[]])[] = [
    ['CORE_COLOR', 'CORE_COLOR', [CORE_COLOR]], ['CORE_AT', 'CORE_AT', CORE_AT], ['LIGHT_AT', 'LIGHT_AT', LIGHT_AT],
    ['SH_Y', 'SHOULDER_Y', [SH_Y]], ['SH_X', 'SHOULDER_X', [SH_X]], ['BURY', 'BURY', [BURY]],
  ];
  const seen: string[] = [];
  for (const [name, local, want] of names) {
    const held = heldBy(husk, name, local);
    seen.push(`${name}: ${Array.isArray(held) ? 'own' : held ?? 'none'}`);
    if (Array.isArray(held)) expect(held, `husk.ts's own ${local}`).toEqual([...want]);
    else expect([null, 'import']).toContain(held);
  }
  console.log(`husk.ts holds the frame as ${seen.join(', ')}`);
  // The story's core is the same green, held either way, never left out.
  const green = heldBy(story, 'CORE_COLOR', 'CORE_COLOR');
  expect(green).not.toBeNull();
  if (green !== 'import') expect(green).toEqual([CORE_COLOR]);
  expect(NECK_Y).toBe(2.12);
});

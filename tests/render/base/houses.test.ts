import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { BASE_PROPS, SHELTER, shelterWalls, type BaseProp } from '../../../src/core/baseLayout';
import { propParts } from '../../../src/render/base';
import {
  BELL_PIVOT, DOOR_H, FLOWERS, HOUSE_KINDS, PARCHMENT, SIGN_GREEN, THRESHOLD, addHouse, chimneyTops, glassAware,
} from '../../../src/render/base/houses';
import { baseMaterials } from '../../../src/render/base/materials';
import { windowGlow } from '../../../src/render/base/pure/glow';
import { SLOTS, Solid, frameOf, type Slot } from '../../../src/render/base/solid';
import { Surfaces } from '../../../src/render/gfx/surfaces';
import { skyAt } from '../../../src/render/sky';

const mats = Object.fromEntries(SLOTS.map((s) => [s, new THREE.MeshBasicMaterial() as THREE.Material])) as unknown as Record<Slot, THREE.Material>;
const HOUSES = BASE_PROPS.filter((p) => (HOUSE_KINDS as readonly string[]).includes(p.kind));
/** The kinds with a door in a wall: everything but the open shelter and the stone tower. */
const WALLED = ['cookhouse', 'healer', 'workshop', 'chartHouse', 'hut'] as const;
const first = (kind: string): BaseProp => HOUSES.find((p) => p.kind === kind)!;
/** The walls' plaster face, this far in from the footprint. */
const INSET = 0.1;

/** Half the prop's width and depth in its own frame (x along its front, z out of it). */
const footprintInFrame = (p: BaseProp): { halfW: number; halfD: number } => ({ halfW: p.w / 2, halfD: p.d / 2 });

const built = (p: BaseProp): Solid => { const s = new Solid(); addHouse(s, p); return s; };

/** A house's vertices, slot by slot, in its own frame, with their colours. */
interface Vert { p: THREE.Vector3; c: THREE.Color }
function vertsOf(p: BaseProp): Partial<Record<Slot, Vert[]>> {
  const inv = frameOf(p).invert(), out: Partial<Record<Slot, Vert[]>> = {};
  for (const m of built(p).meshes(mats)) {
    const slot = m.name.slice('base:'.length) as Slot, pos = m.geometry.getAttribute('position'), col = m.geometry.getAttribute('color');
    out[slot] = Array.from({ length: pos.count }, (_, i) => ({ p: new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(inv), c: new THREE.Color(col.getX(i), col.getY(i), col.getZ(i)) }));
  }
  return out;
}
const all = (v: Partial<Record<Slot, Vert[]>>): Vert[] => Object.values(v).flat();
const topOf = (p: BaseProp): number => built(p).bounds(Infinity).max.y;
const slotsOf = (kind: string): string[] => built(first(kind)).meshes(mats).map((m) => m.name.slice('base:'.length));
/** The vertex colour `hex` as the kit stores it (sRGB as written, no conversion). */
const sameColour = (c: THREE.Color, hex: number): boolean => {
  const want = new THREE.Color(hex);
  return Math.abs(c.r - want.r) < 1e-3 && Math.abs(c.g - want.g) < 1e-3 && Math.abs(c.b - want.b) < 1e-3;
};

/** Today's height of a prop: the highest point of what render/base.ts builds for it. */
function todaysTop(p: BaseProp): number {
  const { stone, plain } = propParts(p), b = new THREE.Box3();
  for (const q of [...stone, ...plain]) { q.geo.computeBoundingBox(); b.union(q.geo.boundingBox!); }
  return b.max.y;
}

describe('the houses', () => {
  test('the kinds are the buildings of the base', () => {
    expect(HOUSE_KINDS).toEqual(['cookhouse', 'healer', 'workshop', 'chartHouse', 'bellTower', 'hut', 'shelter']);
    expect(HOUSES.length).toBe(12);
  });

  test.each(HOUSES)('$id stands on its footprint', (p) => {
    const s = new Solid(); addHouse(s, p); const b = s.bounds(2), fp = footprintInFrame(p);
    for (const [lo, hi, half] of [[b.min.x, b.max.x, fp.halfW], [b.min.z, b.max.z, fp.halfD]] as const) {
      expect(hi).toBeLessThanOrEqual(half + 0.12); expect(lo).toBeGreaterThanOrEqual(-half - 0.12);
      if (p.solid) { expect(hi).toBeGreaterThanOrEqual(half - 0.3); expect(lo).toBeLessThanOrEqual(-half + 0.3); }
    }
  });

  test.each(HOUSES)('$id is the right height, within 0.5 m of today\'s', (p) => {
    const top = topOf(p);
    if (p.kind === 'bellTower') { expect(top).toBeGreaterThan(13.8); expect(top).toBeLessThanOrEqual(14.2); } else expect(top).toBeLessThan(10);
    expect(Math.abs(top - todaysTop(p))).toBeLessThanOrEqual(0.5);
  });

  test('every walled house has a door proud of its front, a window, and a lamp; the tower leaves room for the bell', () => {
    for (const kind of WALLED) {
      const p = first(kind), v = vertsOf(p), wall = p.d / 2 - INSET;
      // The door: wood that starts under 1 m, within 1.5 m of the front's middle, more than 0.04 m out of the wall.
      const door = (v.wood ?? []).filter((q) => q.p.y < 1 && Math.abs(q.p.x) < 1.5 && q.p.z > wall + 0.04);
      expect(door.length, kind).toBeGreaterThan(0);
      const glass = v.glass ?? [];
      // A window: a pane on a wall between knee and head height. A lamp: glass above head height out by the door.
      expect(glass.some((q) => q.p.y > 0.8 && q.p.y < 3 && (Math.abs(Math.abs(q.p.z) - wall) < 0.05 || Math.abs(Math.abs(q.p.x) - (p.w / 2 - INSET)) < 0.05)), kind).toBe(true);
      expect(glass.some((q) => q.p.y > 2.1 && q.p.z > wall + 0.1 && Math.abs(q.p.x) < 2.5), kind).toBe(true);
    }
    const tower = all(vertsOf(first('bellTower')));
    // Belfry: nothing within 0.6 m of the middle between 10.2 m and 12 m, where the bell swings.
    expect(tower.filter((q) => q.p.y > 10.2 && q.p.y < 12 && Math.hypot(q.p.x, q.p.z) < 0.6)).toEqual([]);
    // The beam the bell hangs from: wood whose underside is the pivot, across the middle.
    const beam = (vertsOf(first('bellTower')).wood ?? []).filter((q) => Math.abs(q.p.y - BELL_PIVOT) < 1e-6 && Math.abs(q.p.z) < 0.2);
    expect(Math.min(...beam.map((q) => q.p.x))).toBeLessThan(-1); expect(Math.max(...beam.map((q) => q.p.x))).toBeGreaterThan(1);
  });

  test("a door clears the tallest person and the walk's head bob; the eaves clear them by more", () => {
    // People stand about 1.75 m, the tallest about 1.80 m with the bob; a door is 2 m or more over its threshold.
    expect(DOOR_H).toBeGreaterThanOrEqual(2);
    expect(THRESHOLD).toBeGreaterThan(0);
    expect(THRESHOLD).toBeLessThan(0.25);
    for (const kind of WALLED) {
      const v = vertsOf(first(kind));
      for (const slot of ['tile', 'thatch'] as const) for (const q of v[slot] ?? []) expect(q.p.y, `${kind} ${slot}`).toBeGreaterThan(2.3);
    }
    // In front of each door, out to a step and a half, nothing hangs below 2.2 m.
    for (const kind of WALLED) {
      const p = first(kind), front = p.d / 2;
      const inWay = all(vertsOf(p)).filter((q) => Math.abs(q.p.x) < 0.45 && q.p.z > front + 0.13 && q.p.z < front + 1.8 && q.p.y < 2.2);
      expect(inWay, kind).toEqual([]);
    }
  });

  test('the slots each kind uses', () => {
    expect(slotsOf('cookhouse')).toEqual(expect.arrayContaining(['stone', 'wood', 'plaster', 'tile', 'glass']));
    expect(slotsOf('hut')).toContain('thatch'); expect(slotsOf('bellTower')).not.toContain('glass');
    expect(slotsOf('shelter')).toContain('thatch'); expect(slotsOf('shelter')).not.toContain('tile');
    for (const kind of ['healer', 'workshop', 'chartHouse'] as const) expect(slotsOf(kind), kind).toContain('tile');
  });

  test('all the houses: six draws at most, under 40,000 triangles, a chimney top above each chimney', () => {
    const s = new Solid(); for (const p of HOUSES) addHouse(s, p);
    expect(s.meshes(mats).length).toBeLessThanOrEqual(6); expect(s.triangles).toBeLessThan(40_000);
    expect(chimneyTops().length).toBeGreaterThanOrEqual(2); for (const c of chimneyTops()) expect(c.y).toBeGreaterThan(4);
    // Each top stands on its stack: stone just under it, in the world.
    const stone = s.meshes(mats).find((m) => m.name === 'base:stone')!.geometry.getAttribute('position');
    for (const c of chimneyTops()) {
      let near = false;
      for (let i = 0; i < stone.count && !near; i++) near = Math.hypot(stone.getX(i) - c.x, stone.getZ(i) - c.z) < 0.8 && stone.getY(i) < c.y && stone.getY(i) > c.y - 0.6;
      expect(near, `${c.x} ${c.z}`).toBe(true);
    }
    // One per house with a chimney: the cookhouse and the Chart House.
    const owners = chimneyTops().map((c) => HOUSES.find((p) => Math.hypot(p.x - c.x, p.z - c.z) < Math.max(p.w, p.d) / 2)!.kind);
    expect(owners.sort()).toEqual(['chartHouse', 'cookhouse']);
  });

  test('every vertex of every house is finite, and every normal a unit', () => {
    const s = new Solid(); for (const p of HOUSES) addHouse(s, p);
    for (const m of s.meshes(mats)) {
      const pos = m.geometry.getAttribute('position'), nor = m.geometry.getAttribute('normal');
      for (let i = 0; i < pos.count * 3; i++) expect(Number.isFinite(pos.array[i])).toBe(true);
      for (let i = 0; i < nor.count; i++) expect(Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i))).toBeCloseTo(1, 5);
    }
  });

  test("the bell's pivot is base.ts's (P15)", () => {
    const src = readFileSync(new URL('../../../src/render/base.ts', import.meta.url), 'utf8');
    expect(Number(/const BELL_PIVOT = ([\d.]+);/.exec(src)![1])).toBe(BELL_PIVOT);
  });

  test("the Chart House keeps its map board on its front, and its east face's middle clear for the runners' board (P2)", () => {
    const p = first('chartHouse'), v = vertsOf(p), wall = p.d / 2 - INSET, east = p.w / 2 - INSET;
    const sheet = (v.plaster ?? []).filter((q) => sameColour(q.c, PARCHMENT) && q.p.z > wall + 0.05);
    expect(sheet.length).toBeGreaterThan(0);
    const xs = sheet.map((q) => q.p.x), ys = sheet.map((q) => q.p.y);
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(2.6, 1); expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeCloseTo(1.75, 1);
    // On the east end, where the runners' board hangs (1.7 m across, 1.2 m tall, centred 1.75 m up): no window, and nothing
    // but plaster and a flat backing flush with the footprint, so the board sits on the house.
    const middle = all(v).filter((q) => q.p.x > east - 0.01 && Math.abs(q.p.z) < 0.85 && q.p.y > 1.15 && q.p.y < 2.35);
    expect((v.glass ?? []).filter((q) => q.p.x > east - 0.01 && Math.abs(q.p.z) < 1)).toEqual([]);
    for (const q of middle) expect(q.p.x).toBeLessThanOrEqual(p.w / 2 + 1e-6);
  });

  test("the healer's sign hangs out by the door above head height, and flower boxes stand under the windows (P17)", () => {
    const healer = first('healer'), v = vertsOf(healer), wall = healer.d / 2 - INSET;
    const sign = (v.wood ?? []).filter((q) => sameColour(q.c, SIGN_GREEN));
    expect(sign.length).toBeGreaterThan(0);
    for (const q of sign) { expect(q.p.y).toBeGreaterThan(2); expect(q.p.z).toBeGreaterThan(wall + 0.3); }
    for (const kind of ['cookhouse', 'healer', 'hut'] as const) {
      const p = first(kind), w = vertsOf(p), front = p.d / 2 - INSET;
      const flowers = (w.plaster ?? []).filter((q) => FLOWERS.some((f) => sameColour(q.c, f)) && q.p.y > 0.8 && q.p.y < 1.6 && q.p.z > front);
      expect(flowers.length, kind).toBeGreaterThan(0);
    }
  });

  test('the workshop is closed: its front is a wall of planks from the plinth to the eave', () => {
    const p = first('workshop'), wall = p.d / 2 - INSET, half = p.w / 2 - INSET;
    const [m] = built(p).meshes(mats).filter((q) => q.name === 'base:wood'), inv = frameOf(p).invert();
    const pos = m.geometry.getAttribute('position'), nor = m.geometry.getAttribute('normal'), n = new THREE.Vector3(), q = new THREE.Vector3();
    const face: THREE.Vector3[] = [];
    for (let i = 0; i < pos.count; i++) {
      q.fromBufferAttribute(pos, i).applyMatrix4(inv); n.fromBufferAttribute(nor, i).transformDirection(inv);
      if (Math.abs(q.z - wall) < 1e-6 && n.z > 0.99) face.push(q.clone());
    }
    expect(Math.min(...face.map((f) => f.x))).toBeLessThanOrEqual(-half + 1e-6); expect(Math.max(...face.map((f) => f.x))).toBeGreaterThanOrEqual(half - 1e-6);
    expect(Math.max(...face.map((f) => f.y))).toBeGreaterThan(3.5);
  });

  test("the shelter: a ray toward its back or a side wall meets it at its collision box's face, inside and out; its front is open", () => {
    const meshes = built(SHELTER).meshes(mats), F = frameOf(SHELTER), ray = new THREE.Raycaster();
    /** How far a ray from `from` along `dir` (both in the shelter's frame) goes before it meets the shelter. */
    const reach = (from: readonly [number, number, number], dir: readonly [number, number, number]): number => {
      ray.set(new THREE.Vector3(...from).applyMatrix4(F), new THREE.Vector3(...dir).transformDirection(F));
      return ray.intersectObjects(meshes, false)[0]?.distance ?? Infinity;
    };
    // The collision's wall boxes, in the frame: the back, then the two sides.
    const inv = F.clone().invert(), boxes = shelterWalls(SHELTER).map((b) => {
      const a = new THREE.Vector3(b.minX, 0, b.minZ).applyMatrix4(inv), c = new THREE.Vector3(b.maxX, 0, b.maxZ).applyMatrix4(inv);
      return { x0: Math.min(a.x, c.x), x1: Math.max(a.x, c.x), z0: Math.min(a.z, c.z), z1: Math.max(a.z, c.z) };
    });
    const [back, ...sides] = boxes;
    for (const y of [0.5, 1.2, 2.0]) {
      for (const x of [-1.5, 0, 1.5]) {
        expect(reach([x, y, back.z0 - 1], [0, 0, 1]), `back from behind ${x} ${y}`).toBeCloseTo(1, 1);
        expect(reach([x, y, 0], [0, 0, -1]), `back from inside ${x} ${y}`).toBeCloseTo(-back.z1, 1);
      }
      for (const side of sides) {
        const out = side.x0 > 0 ? 1 : -1, face = out > 0 ? side.x1 : side.x0, inner = out > 0 ? side.x0 : side.x1;
        for (const z of [-1.2, 0, 1.2]) {
          expect(reach([face + out, y, z], [-out, 0, 0]), `side ${out} from outside ${z} ${y}`).toBeCloseTo(1, 1);
          expect(reach([0, y, z], [out, 0, 0]), `side ${out} from inside ${z} ${y}`).toBeCloseTo(Math.abs(inner), 1);
        }
      }
      // From in front, a ray meets nothing until the back wall's inner face.
      expect(reach([0, y, SHELTER.d / 2 + 1], [0, 0, -1]), `front ${y}`).toBeCloseTo(SHELTER.d / 2 + 1 - back.z1, 1);
    }
  });

  test('tiles and thatch lie with v straight up the slope, on every roof, the shelter\'s and the spire\'s too', () => {
    const s = new Solid(); for (const p of HOUSES) addHouse(s, p);
    let checked = 0;
    for (const m of s.meshes(mats).filter((q) => q.name === 'base:tile' || q.name === 'base:thatch')) {
      const pos = m.geometry.getAttribute('position'), uv = m.geometry.getAttribute('uv'), idx = m.geometry.getIndex()!;
      const P = (i: number): THREE.Vector3 => new THREE.Vector3().fromBufferAttribute(pos, i);
      for (let t = 0; t < idx.count; t += 3) {
        const [i0, i1, i2] = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)], e1 = P(i1).sub(P(i0)), e2 = P(i2).sub(P(i0));
        const n = new THREE.Vector3().crossVectors(e1, e2), area = n.length() / 2;
        n.normalize();
        // The broad faces of a slope (not a ridge's or a pot's narrow ones, nor a flat or a downward face).
        if (area < 1 || n.y < 0.1 || n.y > 0.9999) continue;
        const dv1 = uv.getY(i1) - uv.getY(i0), dv2 = uv.getY(i2) - uv.getY(i0), a = e1.dot(e1), b = e1.dot(e2), c = e2.dot(e2), det = a * c - b * b;
        const g = e1.clone().multiplyScalar((dv1 * c - dv2 * b) / det).add(e2.clone().multiplyScalar((dv2 * a - dv1 * b) / det)); // v's gradient
        const up = new THREE.Vector3(0, 1, 0).addScaledVector(n, -n.y).normalize();
        expect(g.clone().normalize().dot(up), `${m.name} triangle ${t / 3}`).toBeGreaterThan(0.999);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(40);
  });

  test('glassAware lights the windows and lamps from the sky alone', () => {
    const m = baseMaterials(new Surfaces('high', null)), a = glassAware(m);
    for (const tp of [{ day: 1, phase: 'day', t: 300 }, { day: 1, phase: 'dusk', t: 20 }, { day: 1, phase: 'night', t: 75 }] as const) {
      const sky = skyAt(tp);
      a.sky!(sky);
      expect(m.glass.emissiveIntensity).toBe(windowGlow(sky));
    }
    expect(m.glass.emissiveIntensity).toBeGreaterThan(11);
  });

  test('a house built twice is the same, and building one sets its own frame', () => {
    const p = first('hut'), s = new Solid().at(frameOf(BASE_PROPS[0])).box('stone', 40, 0, 40, 1, 1, 1);
    addHouse(s, p);
    expect(s.bounds(2).max.x).toBeLessThan(p.w / 2 + 0.2); // bounds start again at the house
    const a = built(p).meshes(mats), b = built(p).meshes(mats);
    expect(a.map((m) => Array.from(m.geometry.getAttribute('position').array))).toEqual(b.map((m) => Array.from(m.geometry.getAttribute('position').array)));
  });
});

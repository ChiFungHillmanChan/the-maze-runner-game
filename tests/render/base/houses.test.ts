import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { BASE_PROPS, SHELTER, shelterWalls, type BaseProp } from '../../../src/core/baseLayout';
import { HOUSE_FORMS } from '../../../src/core/houseForm';
import {
  BELL_PIVOT, DOOR_H, FLOWERS, HOUSE_KINDS, PARCHMENT, SIGN_GREEN, THRESHOLD, addHouse, chartSheet, chimneyTops, glassAware, type HouseKind,
} from '../../../src/render/base/houses';
import { HouseDoors } from '../../../src/render/base/doors';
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

/**
 * Today's height of each kind: the highest point of what render/base.ts builds for it, measured (to the millimetre) and
 * pinned here so Task 13 can replace base.ts.
 */
const TODAY: Readonly<Record<HouseKind, number>> = {
  hut: 4.38, cookhouse: 5.98, chartHouse: 5.98, healer: 5.18, workshop: 6.18, shelter: 2.948, bellTower: 14,
};
/** The doors' widths (both leaves together), as the brief and today's base give them. */
const DOOR_W: Readonly<Record<(typeof WALLED)[number], number>> = { cookhouse: 1.3, healer: 1.1, workshop: 2.6, chartHouse: 1.2, hut: 0.95 };
/** The open shutters' plank colour (the mockup's M.shutter). */
const SHUTTER = 0x8a9e86;
/** How far a ray from `from` along `dir` (both in house `p`'s frame) goes before it meets the house's front faces. */
function reachIn(p: BaseProp): (from: readonly [number, number, number], dir: readonly [number, number, number]) => number {
  const meshes = built(p).meshes(mats), F = frameOf(p), ray = new THREE.Raycaster();
  return (from, dir) => {
    ray.set(new THREE.Vector3(...from).applyMatrix4(F), new THREE.Vector3(...dir).transformDirection(F));
    return ray.intersectObjects(meshes, false)[0]?.distance ?? Infinity;
  };
}
/** The chimneys in a house's own frame: where chimneyTops() stands on it. */
const chimneysOn = (p: BaseProp): THREE.Vector3[] => {
  const inv = frameOf(p).invert();
  return chimneyTops().map((c) => new THREE.Vector3(c.x, c.y, c.z).applyMatrix4(inv)).filter((c) => Math.abs(c.x) < p.w / 2 && Math.abs(c.z) < p.d / 2);
};
/** The top of a house but its chimney stacks: the highest vertex more than 0.8 m across from every chimney's middle. */
const bodyTop = (p: BaseProp): number => {
  const stacks = chimneysOn(p);
  return Math.max(...all(vertsOf(p)).filter((q) => stacks.every((c) => Math.hypot(q.p.x - c.x, q.p.z - c.z) > 0.8)).map((q) => q.p.y));
};

describe('the houses', () => {
  test('the jambs, lintel and four window reveals still close each opening behind the oak frame', () => {
    for (const kind of WALLED) {
      const p = first(kind), f = HOUSE_FORMS[kind], reach = reachIn(p);
      const z = p.d / 2 - INSET - f.wallT / 2;
      for (const sign of [-1, 1]) expect(reach([0, 1, z], [sign, 0, 0])).toBeCloseTo(f.door.w / 2, 4);
      expect(reach([0, 1, z], [0, 1, 0])).toBeCloseTo(f.door.head - 1, 4);
      for (const w of f.windows.filter(w => w.side === 'front')) for (const sign of [-1, 1]) {
        expect(reach([w.u, w.y, z], [sign, 0, 0])).toBeCloseTo(w.w / 2, 4);
        expect(reach([w.u, w.y, z], [0, sign, 0])).toBeCloseTo(w.h / 2, 4);
      }
    }
  });

  test('rafter tails carry the underside of both eaves and leave the door clear', () => {
    for (const kind of WALLED) {
      const p = first(kind), f = HOUSE_FORMS[kind], reach = reachIn(p);
      const d = p.d / 2 - INSET, pitch = Math.atan2(f.rise, d);
      const underside = f.ceiling - .18 * Math.tan(pitch) - .132 / Math.cos(pitch);
      for (const sign of [-1, 1]) {
        const y = reach([p.w / 2 - INSET - .07, 2, sign * (d + .18)], [0, 1, 0]) + 2;
        expect(y, kind).toBeCloseTo(underside, 4);
        expect(y).toBeGreaterThan(f.door.head);
      }
    }
  });

  test('the low oak rails end at the door posts, clear of the opening and flush with the frame', () => {
    for (const kind of ['cookhouse', 'healer', 'chartHouse', 'hut'] as const) {
      const p = first(kind), wall = p.d / 2 - INSET, reach = reachIn(p);
      const jamb = HOUSE_FORMS[kind].door.w / 2 + .14;
      for (const sign of [-1, 1]) for (const y of [.65, 1.13]) {
        expect(reach([sign * (jamb + .04), y, wall + .5], [0, 0, -1]), kind).toBeCloseTo(.46, 3);
      }
    }
  });

  test('the exterior wash varies with shelter and damp, without staining the inside or filling a window', () => {
    const p = first('hut'), d = p.d / 2 - INSET, v = vertsOf(p);
    const face = v.plaster!.filter(q => Math.abs(q.p.z - d) < 1e-5 && q.p.x < -.5);
    const values = face.map(q => q.c.r);
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(.22);
    const inside = v.plaster!.filter(q => Math.abs(q.p.z - d + .2) < 1e-5 && Math.abs(q.p.x) < p.w / 2 - .3);
    expect(inside.length).toBeGreaterThan(0);
    expect(inside.every(q => sameColour(q.c, 0xf2ead8))).toBe(true);
    const foot = v.stone!.filter(q => Math.abs(q.p.z - d - .12) < 1e-5 && Math.abs(q.p.x) > 1.5);
    expect(foot.some(q => q.p.y < .01 && q.c.g < .75)).toBe(true);
    expect(foot.some(q => q.p.y > .5 && q.c.g > .92)).toBe(true);
    expect(reachIn(p)([1.3, 1.6, d + .5], [0, 0, -1])).toBeCloseTo(.48, 4);
  });

  test('the tower corner blocks alternate direction and keep the mortar height of the wall', () => {
    const tower = first('bellTower'), w = tower.w / 2 - INSET, d = tower.d / 2 - INSET;
    const g = built(tower).geometry('stone')!, uv = g.getAttribute('uv'), pos = g.getAttribute('position');
    const inv = frameOf(tower).invert(), n = g.getAttribute('normal'), rows = new Map<number, number>();
    for (let i = 0; i < pos.count; i++) {
      const p = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(inv);
      if (p.x < w - .7 || p.z < d + .03 || p.z > d + .06 || p.y < .54 || p.y > 9.5) continue;
      if (new THREE.Vector3().fromBufferAttribute(n, i).transformDirection(inv).z < .99) continue;
      expect(uv.getY(i)).toBeCloseTo(p.y - .55, 4);
      const row = Math.round((p.y - .55) / .8);
      if (p.x < w) rows.set(row, w - p.x);
    }
    expect(rows.size).toBeGreaterThan(8);
    expect(rows.get(0)!).toBeGreaterThan(rows.get(1)! + .2);
  });

  test('vertical door boards use five different grains and darken towards the wet threshold', () => {
    const g = new HouseDoors(new THREE.MeshStandardMaterial()).leaves.geometry;
    const p = g.getAttribute('position'), c = g.getAttribute('color'), uv = g.getAttribute('uv');
    const cuts = new Set<number>();
    for (let i = 0; i < p.count; i++) {
      if (g.getAttribute('aPart').getX(i) !== 0 || p.getZ(i) <= 0) continue;
      if (p.getY(i) > 2) expect(c.getX(i)).toBe(1);
      if (p.getY(i) < .01) {
        cuts.add(Math.floor(uv.getY(i) / .4));
        expect(c.getX(i)).toBeLessThan(.95);
      }
    }
    expect(cuts.size).toBe(5);
  });

  test('six different repairs, trims and straw edges in local space reproduce on a second build', () => {
    const huts = HOUSES.filter(p => p.kind === 'hut');
    const signature = (p: BaseProp) => {
      const front = p.d / 2 - INSET, v = vertsOf(p);
      const coords = (points: Vert[]) => points.map(q => q.p.toArray().map(x => x.toFixed(3)).join()).join('|');
      return [
        coords(v.plaster!.filter(q => q.p.z > front && q.p.x < -.8)),
        v.wood!.filter(q => q.p.z > front && q.p.y > 2).map(q => q.c.getHex()).join(),
        coords(v.thatch!.filter(q => q.p.z > front && q.p.y < 3)),
      ];
    };
    const first = huts.map(signature);
    expect(huts.map(signature)).toEqual(first);
    for (let i = 0; i < 3; i++) expect(new Set(first.map(h => h[i])).size).toBe(6);
  });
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

  test.each(HOUSES)('$id is the right height: within 0.5 m of today\'s but for its chimney stacks', (p) => {
    const top = topOf(p);
    if (p.kind === 'bellTower') { expect(top).toBeGreaterThan(13.8); expect(top).toBeLessThanOrEqual(14.2); } else expect(top).toBeLessThan(10);
    expect(Math.abs(bodyTop(p) - TODAY[p.kind as HouseKind])).toBeLessThanOrEqual(0.5);
  });

  test("the chimney stacks stand as the mockup's do, well over the ridge, and their tops are where the smoke starts", () => {
    // The cookhouse's and the Chart House's ridges are both 5.8 m (plinth 0.55, walls 2.85 or 3.05, rise 2.4 or 2.2): the
    // stone stack rises 1.41 m over the ridge, its cap 0.1 m and its pots 0.31 m more, to 7.62 m.
    expect(chimneyTops().map((c) => c.y)).toEqual([expect.closeTo(7.62, 6), expect.closeTo(7.62, 6)]);
    for (const kind of ['cookhouse', 'chartHouse'] as const) {
      const p = first(kind), [c] = chimneysOn(p), ridge = bodyTop(p) - .213 - .021; // tile crown less its profile and overlap
      expect(ridge, kind).toBeCloseTo(5.8, 2);
      const stack = (vertsOf(p).stone ?? []).filter((q) => Math.hypot(q.p.x - c.x, q.p.z - c.z) < 0.8); // the stack's and cap's corners
      expect(Math.max(...stack.map((q) => q.p.y)) - 5.8, kind).toBeGreaterThanOrEqual(1.5);
      expect(c.y, kind).toBeLessThan(10);
      const reach = reachIn(p);
      for (const sign of [-1, 1]) {
        const x = c.x + sign * .265;
        expect(reach([x, c.y + 1, c.z], [0, -1, 0])).toBeGreaterThan(1.25);
        expect(reach([x, c.y + 1, c.z + .13], [0, -1, 0])).toBeCloseTo(1, 4);
      }
    }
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
    // Over each opening (inside its jambs, within 0.1 m of the wall's face), the lowest wood vertex above 1.5 m — the
    // leaves' tops, a ledge, a brace's end — is 2.15 m or more over the ground. A box has vertices only at its corners, so
    // the lintel, which spans the opening, is found by rays: up from head height, behind the leaf where the lintel is
    // sunk, it meets nothing below 2.15 m; and down in front of the leaf it meets the threshold's stone at 0.2 m or less.
    for (const kind of WALLED) {
      const p = first(kind), v = vertsOf(p), face = p.d / 2 - INSET, half = DOOR_W[kind] / 2 - 0.05, reach = reachIn(p);
      const over = (q: Vert): boolean => Math.abs(q.p.x) < half && Math.abs(q.p.z - face) <= 0.1;
      expect(Math.min(...(v.wood ?? []).filter((q) => over(q) && q.p.y > 1.5).map((q) => q.p.y)), kind).toBeGreaterThanOrEqual(2.15);
      for (const x of [-half, -half / 2, 0, half / 2, half]) {
        const head = 1.5 + reach([x, 1.5, face - 0.05], [0, 1, 0]), step = 1 - reach([x, 1, face + 0.11], [0, -1, 0]);
        expect(head, `${kind} head at ${x}`).toBeGreaterThanOrEqual(2.15);
        expect(head, `${kind} head at ${x}`).toBeLessThan(3); // the ray does meet the lintel
        expect(step, `${kind} threshold at ${x}`).toBeLessThanOrEqual(0.2);
        expect(step, `${kind} threshold at ${x}`).toBeGreaterThan(0); // and the threshold, above the ground
      }
    }
    // The shelter's back eave is today's 2.3 m less its overhang's fall, behind its back wall; over the wall's inner face
    // the thatch's underside is 2.3 m or more.
    {
      const meshes = built(SHELTER).meshes(mats), F = frameOf(SHELTER), inner = -SHELTER.d / 2 + 0.2 + 0.01;
      const ray = new THREE.Raycaster(new THREE.Vector3(0, 1, inner).applyMatrix4(F), new THREE.Vector3(0, 1, 0));
      expect(1 + ray.intersectObjects(meshes, false)[0].distance).toBeGreaterThanOrEqual(2.3);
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

  test("the bell's pivot is today's (P15)", () => {
    // render/base.ts hangs the bell from 12.08 m; pinned as a number so Task 13 can replace base.ts.
    expect(BELL_PIVOT).toBe(12.08);
  });

  test('open shutters flank the cookhouse\'s front windows, the healer\'s and the Chart House\'s tall one, within the footprint: hinged instances of one mesh (render/base/doors)', () => {
    /** The flagged windows: their middles along the front and their widths and heights. */
    const flagged: Record<string, readonly { u: number; w: number; h: number; y: number }[]> = {
      cookhouse: [{ u: -3.2, w: 1.0, h: 0.9, y: 1.75 }, { u: 3.2, w: 1.0, h: 0.9, y: 1.75 }],
      healer: [{ u: -2.6, w: 0.9, h: 0.9, y: 1.75 }],
      chartHouse: [{ u: -2.8, w: 0.8, h: 1.5, y: 1.75 }],
    };
    const doors = new HouseDoors(baseMaterials(new Surfaces('high', null)).wood), mesh = doors.shutters;
    mesh.geometry.computeBoundingBox();
    // Each instance's box in the frame of the house it stands nearest.
    const boxes = Array.from({ length: mesh.count }, (_, i) => {
      const m = new THREE.Matrix4();
      mesh.getMatrixAt(i, m);
      const world = mesh.geometry.boundingBox!.clone().applyMatrix4(m), mid = world.getCenter(new THREE.Vector3());
      const p = HOUSES.reduce((a, b) => (Math.hypot(b.x - mid.x, b.z - mid.z) < Math.hypot(a.x - mid.x, a.z - mid.z) ? b : a));
      return { p, box: world.applyMatrix4(frameOf(p).invert()) };
    });
    let n = 0;
    for (const [kind, wins] of Object.entries(flagged)) {
      const p = first(kind), face = p.d / 2 - INSET, mine = boxes.filter((b) => b.p === p).map((b) => b.box);
      for (const b of mine) {
        expect(b.min.z, kind).toBeGreaterThan(face); // on the front, off the plaster
        expect(b.max.z, kind).toBeLessThanOrEqual(face + 0.1 + 1e-6); // within the footprint (0.1 m out of the plaster)
      }
      for (const w of wins) for (const side of [-1, 1]) {
        // One shutter each side, w / 2 + 0.05 wide, its inner edge just past the frame, h + 0.1 tall about the pane's middle.
        const these = mine.filter((b) => side * ((b.min.x + b.max.x) / 2 - w.u) > w.w / 2 && side * ((b.min.x + b.max.x) / 2 - w.u) < w.w + 0.3);
        expect(these.length, `${kind} ${w.u} ${side}`).toBe(1);
        const [b] = these;
        expect(b.max.x - b.min.x, `${kind} ${w.u} ${side}`).toBeCloseTo(w.w / 2 + 0.05, 4);
        expect(b.max.y - b.min.y, `${kind} ${w.u} ${side}`).toBeCloseTo(w.h + 0.1, 4);
        expect((b.max.y + b.min.y) / 2, `${kind} ${w.u} ${side}`).toBeCloseTo(w.y, 4);
        n++;
      }
    }
    // None more: not on the huts (they would meet the corner post and the door's jamb), the workshop, or any end wall.
    expect(mesh.count).toBe(n);
    // One draw and one shadow call; none of it in the houses' own slots.
    expect(mesh.castShadow).toBe(true);
    for (const kind of ['cookhouse', 'healer', 'chartHouse', 'hut', 'workshop']) expect(all(vertsOf(first(kind))).filter((q) => sameColour(q.c, SHUTTER)), kind).toEqual([]);
    expect(slotsOf('cookhouse').length).toBe(5);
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

  test("the Chart House map's words lie 5 mm over its parchment", () => {
    const p = first('chartHouse'), inv = frameOf(p).invert();
    const q = chartSheet().map((c) => new THREE.Vector3(c.x, c.y, c.z).applyMatrix4(inv));
    const z = p.d / 2 - INSET + 0.095, round = (n: number): number => Math.round(n * 1e6) / 1e6;
    const want: readonly (readonly [number, number])[] = [[1.65, 1.1], [3.55, 1.1], [3.55, 2.4], [1.65, 2.4]]; // BL, BR, TR, TL
    q.forEach((v, i) => { expect([round(v.x), round(v.y), round(v.z)], `corner ${i}`).toEqual([...want[i], round(z)]); });
    // Counter-clockwise from the front: its normal points out of the wall.
    const n = new THREE.Vector3().subVectors(q[1], q[0]).cross(new THREE.Vector3().subVectors(q[3], q[0]));
    expect(n.z).toBeGreaterThan(0);
    expect(Math.abs(n.x) + Math.abs(n.y)).toBeLessThan(1e-9);
    // The parchment's own face is the sheet's 5 mm under.
    const v = vertsOf(p), face = Math.max(...(v.plaster ?? []).filter((c) => sameColour(c.c, PARCHMENT) && c.p.z > p.d / 2 - INSET + 0.05).map((c) => c.p.z));
    expect(z - face).toBeCloseTo(0.005, 6);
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


  test('a house built twice is the same, and building one sets its own frame', () => {
    const p = first('hut'), s = new Solid().at(frameOf(BASE_PROPS[0])).box('stone', 40, 0, 40, 1, 1, 1);
    addHouse(s, p);
    expect(s.bounds(2).max.x).toBeLessThan(p.w / 2 + 0.2); // bounds start again at the house
    const a = built(p).meshes(mats), b = built(p).meshes(mats);
    expect(a.map((m) => Array.from(m.geometry.getAttribute('position').array))).toEqual(b.map((m) => Array.from(m.geometry.getAttribute('position').array)));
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

  test('a story scene\'s dim takes the windows and lamps down from the sky\'s glow, never compounding (the story\'s dark)', () => {
    const m = baseMaterials(new Surfaces('high', null)), a = glassAware(m);
    const night = skyAt({ day: 1, phase: 'night', t: 75 }), glow = windowGlow(night);
    expect(glow).toBeGreaterThan(11); // lit at night: there is something to dim
    a.sky!(night);
    a.dim!(0.3);
    expect(m.glass.emissiveIntensity).toBeCloseTo(glow * 0.3, 12);
    a.dim!(0.3); // twice in a frame: written from the sky's glow, so the same
    expect(m.glass.emissiveIntensity).toBeCloseTo(glow * 0.3, 12);
    a.dim!(1);
    expect(m.glass.emissiveIntensity).toBe(glow);
    a.dim!(0.05);
    a.sky!(night); // the next frame with no scene: the sky's glow alone
    expect(m.glass.emissiveIntensity).toBe(glow);
  });
});

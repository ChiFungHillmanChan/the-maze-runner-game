import * as THREE from 'three';
import { describe, expect, test, vi } from 'vitest';
import { WALKIN_HOUSES, roomAt } from '../../../src/core/baseLayout';
import { FLOOR_Y } from '../../../src/core/houseForm';
import { BOARDS, GONE_HUT, HEARTHS, HEARTH_TOP, POT, roomItems } from '../../../src/core/houseRooms';
import { DOOR_NEAR, HouseDoors, SHUT_AFTER_S, SWING_S, type Comer } from '../../../src/render/base/doors';
import { houseGlass } from '../../../src/render/base/glass';
import { ROOM_DRAW } from '../../../src/render/base/houseLife';
import { HouseView } from '../../../src/render/base/houseView';
import { PLANK_PITCH, baseMaterials } from '../../../src/render/base/materials';
import { windowGlow } from '../../../src/render/base/pure/glow';
import { BED_AT, DUSK_AT, HUT_LATE, WAKE_AT, curtainsDrawn, fireLevel, lampLevel } from '../../../src/render/base/pure/roomLight';
import { HURT_LIFE, LIFE, LIFE_BEDS, SLEEP_LIFE, buildLife, lifeOfBeds, lifeOfKitchen, type LifePose } from '../../../src/render/base/life';
import { STEAM, STEAM_PUFFS } from '../../../src/render/base/steam';
import { BREAKFAST_FROM, SUPPER_FROM } from '../../../src/people/mealTimes';
import { LIFE_SLOTS } from '../../../src/render/base/interior';
import { LANTERN_GLASS, ROOM_FORMS, buildFurniture, buildShells, itemFrame } from '../../../src/render/base/rooms';
import { MAP_LINES } from '../../../src/render/base/houses';
import { CAST } from '../../../src/people/cast';
import { bedOf } from '../../../src/people/places';
import { Surfaces } from '../../../src/render/gfx/surfaces';
import { skyAt } from '../../../src/render/sky';
import { HIGH, LOW, tell, tellSky } from '../drawCost';

// Base detail part 6a: the walk-in houses' rooms (their shells and furniture), their light, the doors and the culling.

const view = (): HouseView => {
  const s = new Surfaces('high', null);
  return new HouseView(s, baseMaterials(s), houseGlass());
};

/** A camera at (x, z), 1.7 m up, looking toward (tx, tz), its matrices current. */
function camAt(x: number, z: number, tx: number, tz: number): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 500);
  c.position.set(x, 1.7, z);
  c.lookAt(tx, 1.5, tz);
  c.updateMatrixWorld(true);
  return c;
}
const NOBODY: Comer[] = [];
const frame = (camera: THREE.Camera, cycle: number, comers: readonly Comer[] = NOBODY, dt = 1 / 60, people: readonly LifePose[] = []) => ({ camera, cycle, seconds: 3, dt, comers, n: comers.length, people });

describe('the shells', () => {
  const shells = buildShells();
  test('three geometries (plaster, timber, stone), every vertex inside its own house, under its roof, its day share 0..1', () => {
    for (const g of [shells.plaster, shells.wood, shells.stone]) {
      const pos = g.getAttribute('position'), house = g.getAttribute('aHouse'), day = g.getAttribute('aDay');
      const inv = ROOM_FORMS.map((r) => r.frame.clone().invert()), p = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        const r = ROOM_FORMS[house.getX(i)];
        p.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(inv[r.index]);
        expect(Math.abs(p.x)).toBeLessThanOrEqual(r.ix + 0.01);
        expect(Math.abs(p.z)).toBeLessThanOrEqual(r.iz + 0.01);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(r.top + r.slope * r.iz + 0.01);
        expect(day.getX(i)).toBeGreaterThanOrEqual(0);
        expect(day.getX(i)).toBeLessThanOrEqual(1);
      }
    }
  });

  test('every house has a floor at 0.02 m: planks in the huts, healer, workshop and Chart House, flags in the cookhouse and bell tower', () => {
    const floors = (g: THREE.BufferGeometry): Set<number> => {
      const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), house = g.getAttribute('aHouse'), out = new Set<number>();
      for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getY(i) - FLOOR_Y) < 1e-4 && nor.getY(i) > 0.99) out.add(house.getX(i));
      return out;
    };
    const planks = floors(shells.wood), flags = floors(shells.stone);
    WALKIN_HOUSES.forEach((p, h) => {
      const flagged = p.kind === 'cookhouse' || p.kind === 'bellTower';
      expect(flagged ? flags.has(h) : planks.has(h), p.id).toBe(true);
    });
  });

  test('the grain runs up full-height posts and floorboards are a quarter metre wide', () => {
    const { wood } = shells, p = wood.getAttribute('position'), uv = wood.getAttribute('uv');
    const n = wood.getAttribute('normal'), ix = wood.getIndex()!;
    let uprights = 0, boards = 0;
    for (let i = 0; i < ix.count; i += 3) {
      const a = ix.getX(i), b = ix.getX(i + 1), c = ix.getX(i + 2);
      const run = Math.hypot(p.getX(c) - p.getX(b), p.getZ(c) - p.getZ(b));
      if (Math.abs(p.getY(c) - p.getY(b)) > 2 && run < .001) {
        expect(Math.abs(uv.getX(c) - uv.getX(b))).toBeCloseTo(Math.abs(p.getY(c) - p.getY(b)));
        expect(uv.getY(c)).toBeCloseTo(uv.getY(b));
        uprights++;
      }
      if (Math.abs(p.getY(a) - FLOOR_Y) < .001 && n.getY(a) > .99 && Math.abs(uv.getY(a) - uv.getY(b)) < .001) {
        expect(run * PLANK_PITCH / Math.abs(uv.getY(c) - uv.getY(b))).toBeCloseTo(.25);
        boards++;
      }
    }
    expect(Math.min(uprights, boards)).toBeGreaterThan(50);
  });

  test('stone courses meet round both fireplace corners, including the seam above the lintel', () => {
    const { stone } = shells, positions = stone.getAttribute('position'), uv = stone.getAttribute('uv');
    const normal = stone.getAttribute('normal'), house = stone.getAttribute('aHouse'), p = new THREE.Vector3();
    for (const kind of ['cookhouse', 'chartHouse'] as const) {
      const room = ROOM_FORMS.find(r => r.prop.kind === kind)!, inv = room.frame.clone().invert();
      const h = HEARTHS[kind], front = h.open < 0 ? h.x0 : h.x1;
      for (const z of [h.z0, h.z1]) {
        const corners: THREE.Vector2[] = [];
        for (let i = 0; i < positions.count; i++) {
          if (house.getX(i) !== room.index || Math.abs(normal.getY(i)) > .01) continue;
          p.fromBufferAttribute(positions, i).applyMatrix4(inv);
          if (Math.hypot(p.x - front, p.y - h.h, p.z - z) < .001) corners.push(new THREE.Vector2(uv.getX(i), uv.getY(i)));
        }
        expect(corners).toHaveLength(4);
        for (const point of corners) expect(point.distanceTo(corners[0])).toBeLessThan(.001);
      }
    }
  });

  test('the light by the openings is more than in the far corners: a hut by its window and door, its back corner least', () => {
    const g = shells.plaster, pos = g.getAttribute('position'), house = g.getAttribute('aHouse'), day = g.getAttribute('aDay');
    const h = WALKIN_HOUSES.findIndex((p) => p.id === 'hut2'), r = ROOM_FORMS[h], inv = r.frame.clone().invert(), p = new THREE.Vector3();
    let front = 0, back = 1;
    for (let i = 0; i < pos.count; i++) {
      if (house.getX(i) !== h) continue;
      p.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(inv);
      if (p.y > 2) continue;
      if (p.z > r.iz - 0.1) front = Math.max(front, day.getX(i));
      if (p.z < -r.iz + 0.1 && p.x < -r.ix + 0.1) back = Math.min(back, day.getX(i));
    }
    expect(front).toBeGreaterThan(back * 1.5);
  });

  test('the rooms cost at most 150k triangles on High and 60k on Low (part 6.8): the same build on both', () => {
    const f = buildFurniture(null);
    const tris = [shells.plaster, shells.wood, shells.stone, f.placeholders!].reduce((n, g) => n + g.getIndex()!.count / 3, 0);
    expect(tris).toBeLessThan(60_000);
  });
});

describe('when the rooms are lit (part 6.6) and the curtains drawn (6.4)', () => {
  test('lamps from dusk to bed time; a hut\'s a while past it behind its curtains; the healer\'s all night; the gone\'s hut never', () => {
    expect(lampLevel('chartHouse', 'chartHouse', GONE_HUT, DUSK_AT - 1)).toBe(0);
    expect(lampLevel('chartHouse', 'chartHouse', GONE_HUT, DUSK_AT + 20)).toBe(1);
    expect(lampLevel('chartHouse', 'chartHouse', GONE_HUT, BED_AT + 1)).toBe(0);
    expect(lampLevel('hut', 'hut2', GONE_HUT, BED_AT + HUT_LATE / 2)).toBe(1);
    expect(lampLevel('hut', 'hut2', GONE_HUT, BED_AT + HUT_LATE + 1)).toBe(0);
    expect(lampLevel('hut', GONE_HUT, GONE_HUT, DUSK_AT + 20)).toBe(0);
    for (const c of [DUSK_AT + 20, 700, 790, 820]) expect(lampLevel('healer', 'healer', GONE_HUT, c), String(c)).toBe(1);
    expect(lampLevel('healer', 'healer', GONE_HUT, 300)).toBe(0);
  });

  test('the cookhouse\'s hearth from the cook\'s start (the dawn) to after supper, embers between; no fire in a hut', () => {
    for (const c of [WAKE_AT + 10, 0, 300, 600]) expect(fireLevel('cookhouse', c), String(c)).toBe(1);
    for (const c of [700, 780]) expect(fireLevel('cookhouse', c), String(c)).toBeLessThan(0.3);
    for (const c of [700, 780]) expect(fireLevel('cookhouse', c), String(c)).toBeGreaterThan(0);
    expect(fireLevel('hut', 300)).toBe(0);
  });

  test('the huts\' curtains are open by day and at dusk, drawn from bed time to the waking', () => {
    expect(curtainsDrawn(300)).toBe(0);
    expect(curtainsDrawn(DUSK_AT + 30)).toBe(0);
    expect(curtainsDrawn(BED_AT + 10)).toBe(1);
    expect(curtainsDrawn(WAKE_AT - 1)).toBe(1);
    expect(curtainsDrawn(WAKE_AT + 10)).toBe(0);
  });
});

describe('the houses each frame (render/base/houseLife)', () => {
  const hut = WALKIN_HOUSES.findIndex((p) => p.id === 'hut2'), hutAt = ROOM_FORMS[hut].frame.elements;
  const hx = hutAt[12], hz = hutAt[14];

  test('a room is drawn only in view and within 30 m on High, 15 m on Low; with none drawn its meshes are hidden', () => {
    const v = view();
    tell(v, HIGH);
    v.update(frame(camAt(hx + 20, hz, hx, hz), 300));
    expect(v.life.shown[hut]).toBe(true);
    expect(v.shells.every((m) => m.visible)).toBe(true);
    v.update(frame(camAt(hx + 20, hz, hx + 40, hz), 300)); // looking away
    expect(v.life.shown[hut]).toBe(false);
    tell(v, LOW);
    v.update(frame(camAt(hx + 20, hz, hx, hz), 300));
    expect(v.life.shown[hut]).toBe(false);
    expect(ROOM_DRAW.near).toBe(15); expect(ROOM_DRAW.medium).toBe(20); expect(ROOM_DRAW.far).toBe(30);
    v.update(frame(camAt(hx, hz - 300, hx, hz - 400), 300));
    expect(v.life.shown.some(Boolean)).toBe(false);
    expect(v.shells.every((m) => !m.visible)).toBe(true);
  });

  test('the glass glows by each room\'s light and the sky\'s dark, and a story\'s dim never compounds', () => {
    const glass = houseGlass(), s = new Surfaces('high', null), v = new HouseView(s, baseMaterials(s), glass), night = skyAt({ day: 1, phase: 'night', t: 5 });
    tellSky(v, night);
    expect(glass.uniforms.uGlow.value).toBe(windowGlow(night));
    v.update(frame(camAt(hx + 5, hz, hx, hz), DUSK_AT + 30));
    expect(glass.uniforms.uLit.value[hut]).toBeGreaterThan(0);
    expect(glass.uniforms.uLit.value[WALKIN_HOUSES.findIndex((p) => p.id === GONE_HUT)]).toBe(0);
    v.life.dim(0.3); v.life.dim(0.3);
    expect(glass.uniforms.uDim.value).toBe(0.3);
    tellSky(v, night);
    expect(glass.uniforms.uDim.value).toBe(1);
  });
});

describe('the doors (part 6.3)', () => {
  const doors = (): HouseDoors => new HouseDoors(new THREE.MeshStandardMaterial());
  const hut = WALKIN_HOUSES.findIndex((p) => p.id === 'hut2');
  /** The hut's doorway's middle and its way out, from its leaf's own place. */
  const hutDoor = (d: HouseDoors): { x: number; z: number; ox: number; oz: number } => {
    const leaf = (d as unknown as { list: { house: number; x: number; z: number; ox: number; oz: number }[] }).list.find((l) => l.house === hut)!;
    return leaf;
  };
  const leafIndex = (d: HouseDoors): number => (d as unknown as { list: { house: number }[] }).list.findIndex((l) => l.house === hut);

  test('it swings open in 0.5 s as someone comes within 2 m heading toward it, and shuts 1.5 s after nobody is within 2 m', () => {
    const d = doors(), at = hutDoor(d), i = leafIndex(d), sound = vi.fn();
    d.sound = sound;
    const comer: Comer = { x: at.x + at.ox * (DOOR_NEAR - 0.2), z: at.z + at.oz * (DOOR_NEAR - 0.2), dx: -at.ox, dz: -at.oz };
    expect(d.isOpen(hut)).toBe(false);
    d.step(0.1, [comer], 1);
    expect(d.isOpen(hut)).toBe(true); // from its first move until it is shut
    expect(d.swingOf(i)).toBeCloseTo(0.1 / SWING_S, 6);
    expect(sound).toHaveBeenCalledWith(true, at.x, at.z);
    for (let k = 0; k < 10; k++) d.step(0.1, [comer], 1);
    expect(d.swingOf(i)).toBe(1);
    // Gone: it waits SHUT_AFTER_S, then swings shut.
    for (let k = 0; k < Math.round(SHUT_AFTER_S / 0.1) - 1; k++) d.step(0.1, [], 0);
    expect(d.swingOf(i)).toBe(1);
    d.step(0.1, [], 0);
    d.step(0.1, [], 0);
    expect(d.isOpen(hut)).toBe(true);
    for (let k = 0; k < 10; k++) d.step(0.1, [], 0);
    expect(d.swingOf(i)).toBe(0);
    expect(d.isOpen(hut)).toBe(false);
    expect(sound).toHaveBeenLastCalledWith(false, at.x, at.z);
  });

  test('someone within 2 m going away from it does not open it; standing in the doorway does', () => {
    const d = doors(), at = hutDoor(d), i = leafIndex(d);
    d.step(0.2, [{ x: at.x + at.ox * 1.6, z: at.z + at.oz * 1.6, dx: at.ox, dz: at.oz }], 1);
    expect(d.swingOf(i)).toBe(0);
    d.step(0.2, [{ x: at.x + at.ox * 0.5, z: at.z + at.oz * 0.5, dx: 0, dz: 0 }], 1);
    expect(d.swingOf(i)).toBeGreaterThan(0);
  });

  test('a leaf turns about its hinge into the room: open, its far edge is inside the walls', () => {
    const d = doors(), at = hutDoor(d), i = leafIndex(d);
    const comer: Comer = { x: at.x, z: at.z, dx: 0, dz: 0 };
    for (let k = 0; k < 20; k++) d.step(0.1, [comer], 1);
    const m = new THREE.Matrix4();
    d.leaves.getMatrixAt(i, m);
    const far = new THREE.Vector3(1.1, 1, 0.04).applyMatrix4(m), inv = ROOM_FORMS[hut].frame.clone().invert();
    far.applyMatrix4(inv);
    expect(far.z).toBeLessThan(ROOM_FORMS[hut].iz);
    expect(Math.abs(far.x)).toBeLessThan(ROOM_FORMS[hut].ix);
  });
});

describe('the furniture (part 6.5)', () => {
  test('all three made beds in the empty home keep their own unlit, striped cover over the fitted cot', () => {
    const f = buildFurniture(new Map([['cot', new THREE.BoxGeometry()]])), g = f.placeholders!;
    const home = ROOM_FORMS.find(r => r.prop.id === GONE_HUT)!;
    const [start, count] = f.spans.placeholders[home.index];
    for (const bed of roomItems(GONE_HUT, 'hut').filter(i => i.kind === 'bed')) {
      const inv = itemFrame(home, bed).invert();
      const linen = [...new Set(g.index!.array.slice(start, start + count))].filter(i => {
        const p = new THREE.Vector3().fromBufferAttribute(g.getAttribute('position'), i).applyMatrix4(inv);
        return p.y > bed.size[2] && p.y <= bed.size[2] + .055 && Math.abs(p.z) < .45 && Math.abs(p.x) < .975;
      });
      expect(linen.length).toBeGreaterThan(12);
      expect(linen.every(i => g.getAttribute('aGlow').getX(i) === 0)).toBe(true);
    }
  });
  test('the indoor chart inherits the public sectors in its own rotated frame, on the sheet', () => {
    const r = ROOM_FORMS.find(q => q.prop.kind === 'chartHouse')!;
    const paper = roomItems(r.prop.id, r.prop.kind).find(i => i.kind === 'chart')!;
    const inv = itemFrame(r, paper).invert(), f = buildFurniture(null), g = f.placeholders!;
    const [start, count] = f.spans.placeholders[r.index];
    const points = [...new Set(g.index!.array.slice(start, start + count))].map(i =>
      new THREE.Vector3().fromBufferAttribute(g.getAttribute('position'), i).applyMatrix4(inv));
    const ink = points.filter(p => p.y > paper.size[2] + .001 && p.y < paper.size[2] + .009);
    for (const [x0, y0, x1, y1] of MAP_LINES) {
      for (const [x, y] of [[x0, y0], [x1, y1]]) expect(ink.some(p => Math.hypot(x - p.x, y * .86 + p.z) < .025)).toBe(true);
    }
  });
  test('a resting blanket has a curved profile and a lower hanging hem on every occupied bed', () => {
    const g = buildLife(), life = g.getAttribute('aLife'), pos = g.getAttribute('position');
    const levels = LIFE_BEDS.map(() => new Set<number>());
    for (let i = 0; i < life.count; i++) levels[life.getX(i) - 1]?.add(Math.round(pos.getY(i) * 100));
    for (const h of levels) {
      expect(h.size).toBeGreaterThan(12);
      expect(Math.min(...h)).toBeLessThan(40);
      expect(Math.max(...h)).toBeGreaterThanOrEqual(82);
    }
  });
  test('the cover clears the measured shoulders, hips and raised knee of the largest sleeping models', () => {
    const g = buildLife(), life = g.getAttribute('aLife'), pos = g.getAttribute('position');
    const first = LIFE_BEDS[0], r = ROOM_FORMS.find(h => h.prop.id === first.house)!;
    const bed = roomItems(r.prop.id, r.prop.kind).find(b => b.spot === first.spot)!;
    const inv = itemFrame(r, bed).invert(), minimumY = [.92, .79, .85];
    const samples = [0, 0, 0];
    for (let i = 0; i < pos.count; i++) {
      if (life.getX(i) !== 1) continue;
      const p = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(inv);
      if (Math.abs(p.z) > .02 || p.y < .55) continue;
      const at = [-.44, .18, .35].findIndex(x => Math.abs(x - p.x) < .025);
      if (at >= 0) { samples[at]++; expect(p.y).toBeGreaterThan(minimumY[at]); }
    }
    expect(samples.every(n => n > 0)).toBe(true);
  });
  test('scorch and cutting wear sit on their real surfaces in the kitchen span with or without the fitted models', () => {
    const r = ROOM_FORMS.find(q => q.prop.kind === 'cookhouse')!;
    const table = roomItems(r.prop.id, r.prop.kind).find(i => i.spot === 'choppingTable')!;
    const model = new THREE.BoxGeometry();
    for (const models of [null, new Map([['cookPot', model], ['tableLong', model], ['choppingBoard', model]])]) {
      const f = buildFurniture(models), g = f.placeholders!, inv = r.frame.clone().invert();
      const [start, count] = f.spans.placeholders[r.index];
      const points = [...new Set(g.index!.array.slice(start, start + count))].map(i => {
        expect(g.getAttribute('aHouse').getX(i)).toBe(r.index);
        return new THREE.Vector3().fromBufferAttribute(g.getAttribute('position'), i).applyMatrix4(inv);
      });
      for (const [at, top, rx, rz] of [[POT, HEARTH_TOP, 0.35, 0.36], [BOARDS[1], table.y + table.size[2], 0.34, 0.23]] as const) {
        const ring = points.filter(p => Math.abs(Math.hypot((p.x - at.x) / rx, (p.z - at.z) / rz) - 1) < 0.002);
        expect(ring.length).toBeGreaterThanOrEqual(12);
        for (const p of ring) expect(Math.abs(p.y - top)).toBeLessThan(0.01);
      }
    }
  });
  test('nothing before the props file; then each thing as the file\'s model where it holds one (a synthetic file: a cot), the rest code-built', () => {
    const v = view();
    expect(v.placeholders).toBeNull();
    expect(v.models).toBeNull();
    // The bell rope is not furniture: it hangs with the rooms' life (render/base/life), hidden while it is pulled.
    const all = WALKIN_HOUSES.flatMap((p) => roomItems(p.id, p.kind)).filter((i) => i.kind !== 'bellRope'), beds = all.filter((i) => i.kind === 'bed').length;
    const atlas = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
    v.furnish(new Map([['cot', new THREE.BoxGeometry(2, 1, 4)]]), atlas);
    expect(v.models).not.toBeNull();
    expect((v.models![0].material as THREE.ShaderMaterial).uniforms.uMap.value).toBe(atlas.map);
    const f = buildFurniture(new Map([['cot', new THREE.BoxGeometry(2, 1, 4)]]));
    expect(f.counts.models).toBe(beds);
    expect(f.counts.placeholders).toBe(all.length - beds);
    // A model is fitted into its thing's box: no vertex of the beds above a bed's height.
    const pos = f.models!.getAttribute('position');
    for (let i = 0; i < pos.count; i++) expect(pos.getY(i)).toBeLessThanOrEqual(0.55 + 1e-4);
    // A second file rebuilds them, freeing the first.
    const old = v.placeholders![0].geometry, spy = vi.spyOn(old, 'dispose');
    v.furnish(new Map(), atlas);
    expect(spy).toHaveBeenCalled();
    expect(v.models).toBeNull();
    expect(v.placeholders).not.toBeNull();
  });

  test('the furniture is drawn a house at a time: a mesh a furnished house over one set of buffers, each its run, shown with its room', () => {
    const v = view();
    const atlas = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
    v.furnish(new Map([['cot', new THREE.BoxGeometry(2, 1, 4)]]), atlas);
    const f = buildFurniture(new Map([['cot', new THREE.BoxGeometry(2, 1, 4)]]));
    for (const [set, g, spans] of [[v.placeholders!, f.placeholders!, f.spans.placeholders], [v.models!, f.models!, f.spans.models]] as const) {
      // the runs tile the index, in house order, and each mesh draws its own
      let at = 0;
      for (const [start, count] of spans) {
        expect(start).toBe(at);
        at += count;
      }
      expect(at).toBe(g.getIndex()!.count);
      expect(set.length).toBe(spans.filter(([, n]) => n > 0).length);
      const index = set[0].geometry.getIndex(), position = set[0].geometry.getAttribute('position');
      for (const m of set) {
        const [start, count] = spans[m.userData.house as number];
        expect([m.geometry.drawRange.start, m.geometry.drawRange.count]).toEqual([start, count]);
        expect(m.geometry.getIndex()).toBe(index); // one index, one set of attributes: uploaded once
        expect(m.geometry.getAttribute('position')).toBe(position);
        // every vertex of its run is of its house
        const house = m.geometry.getAttribute('aHouse'), ix = m.geometry.getIndex()!;
        for (let k = start; k < start + count; k += 7) expect(house.getX(ix.getX(k))).toBe(m.userData.house);
      }
    }
    // each shown with its room alone: from 5 m off hut2, looking at it on Low, hut2's are drawn and only the shown rooms'
    const hut = WALKIN_HOUSES.findIndex((p) => p.id === 'hut2'), at = ROOM_FORMS[hut].frame.elements;
    tell(v, LOW);
    v.update(frame(camAt(at[12] + 5, at[14], at[12], at[14]), 300));
    const all = [...v.placeholders!, ...v.models!];
    expect(all.filter((m) => m.userData.house === hut).every((m) => m.visible)).toBe(true);
    for (const m of all) expect(m.visible, m.name).toBe(v.life.shown[m.userData.house as number]);
    expect(all.some((m) => !m.visible)).toBe(true);
  });

  test('a modelled lantern glows as the placeholder\'s glass does, across its glass band (LANTERN_GLASS) alone', () => {
    const f = buildFurniture(new Map([['lantern', new THREE.BoxGeometry(0.2, 1, 0.2, 1, 20, 1)]]));
    const glow = f.models!.getAttribute('aGlow');
    let lit = 0, dark = 0;
    for (let i = 0; i < glow.count; i++) {
      expect([0, -1]).toContain(glow.getX(i));
      if (glow.getX(i) === -1) lit++;
      else dark++;
    }
    expect(lit).toBeGreaterThan(0);
    expect(dark).toBeGreaterThan(0);
    expect(LANTERN_GLASS[0]).toBeLessThan(LANTERN_GLASS[1]);
    // nothing else glows
    const other = buildFurniture(new Map([['cot', new THREE.BoxGeometry(2, 1, 4)]])).models!.getAttribute('aGlow');
    for (let i = 0; i < other.count; i++) expect(other.getX(i)).toBe(0);
  });

  test('every interior mesh is one program: the same shaders, casting no shadow', () => {
    const v = view();
    v.furnish(new Map(), null);
    const ms = [...v.shells, ...v.placeholders!, v.living];
    const first = ms[0].material as THREE.ShaderMaterial;
    for (const m of ms) {
      const mat = m.material as THREE.ShaderMaterial;
      expect(mat.vertexShader).toBe(first.vertexShader);
      expect(mat.fragmentShader).toBe(first.fragmentShader);
      expect(m.castShadow).toBe(false);
    }
  });
});

describe("the rooms' life (render/base/life, part 6b)", () => {
  test('a blanket for each of the 21 beds people lie in, each of the ten in a bed of their own, the slots within the shader\'s', () => {
    expect(LIFE_BEDS).toHaveLength(21);
    expect(LIFE.rope + 1).toBeLessThanOrEqual(LIFE_SLOTS);
    // Every bed named is a real bed in its house.
    for (const b of LIFE_BEDS) {
      const h = WALKIN_HOUSES.find((p) => p.id === b.house)!;
      expect(roomItems(h.id, h.kind).some((i) => i.spot === b.spot && (i.kind === 'bed' || i.kind === 'bedBare'))).toBe(true);
    }
    // Each of the ten has their own (people/places bedOf), none shared, and the hurt's cot is nobody's.
    CAST.forEach((d, i) => {
      const b = bedOf(d.hut, d.hutSlot);
      expect(LIFE_BEDS[SLEEP_LIFE[i]]).toMatchObject({ place: b.place, slot: b.slot });
    });
    expect(new Set(SLEEP_LIFE).size).toBe(CAST.length);
    expect(SLEEP_LIFE).not.toContain(HURT_LIFE);
    expect(LIFE_BEDS[HURT_LIFE]).toMatchObject({ place: 'healerCots', slot: 1 });
  });

  test('one geometry, every vertex tagged with its life slot and its own house, inside that room', () => {
    const g = buildLife(), life = g.getAttribute('aLife'), house = g.getAttribute('aHouse'), pos = g.getAttribute('position');
    const seen = new Set<number>();
    for (let i = 0; i < life.count; i++) {
      const slot = life.getX(i) - 1;
      expect(slot).toBeGreaterThanOrEqual(0);
      expect(slot).toBeLessThan(LIFE_SLOTS);
      seen.add(slot);
      const r = ROOM_FORMS[house.getX(i)], q = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(r.frame.clone().invert());
      expect(Math.abs(q.x)).toBeLessThan(r.ix + 1e-3);
      expect(Math.abs(q.z)).toBeLessThan(r.iz + 1e-3);
      expect(q.y).toBeLessThan(r.top + 1e-3);
    }
    expect(seen.size).toBe(LIFE.rope + 1);
  });

  test('a sleeper\'s blanket shows over their own bed, the hurt\'s over the cot, the rope folds while it is pulled', () => {
    const life = new Array<number>(LIFE_SLOTS).fill(0);
    const asleep = (k: number): LifePose => ({ id: CAST[k].id, place: 'hut1Beds', activity: 'sleep', lift: 0.44, gait: 'still' });
    lifeOfBeds([asleep(0), asleep(3), { id: CAST[5].id, place: 'fields', activity: 'work', gait: 'walk' }], life);
    LIFE_BEDS.forEach((_, i) => expect(life[i]).toBe(i === SLEEP_LIFE[0] || i === SLEEP_LIFE[3] ? 1 : 0));
    expect(life[LIFE.rope]).toBe(1);
    lifeOfBeds([{ id: CAST[2].id, place: 'healerCots', activity: 'hurt', lift: 0.44, gait: 'still' }, { id: 'kit', place: 'bellTower', activity: 'ring', task: 'ring', gait: 'still' }], life);
    LIFE_BEDS.forEach((_, i) => expect(life[i]).toBe(i === HURT_LIFE ? 1 : 0));
    expect(life[LIFE.rope]).toBe(0);
  });

  test('the houses\' frame writes the blankets into the shared uniform, and the life mesh shows with the rooms', () => {
    const v = view(), hut = WALKIN_HOUSES.findIndex((p) => p.id === 'hut2'), at = ROOM_FORMS[hut].frame.elements;
    tell(v, HIGH);
    const mara = CAST.findIndex((d) => d.id === 'mara');
    v.update(frame(camAt(at[12] + 5, at[14], at[12], at[14]), BED_AT + 60, NOBODY, 1 / 60, [{ id: 'mara', place: 'hut2Beds', activity: 'sleep', lift: 0.44, gait: 'still' }]));
    const u = (v.living.material as THREE.ShaderMaterial).uniforms.uLife.value as number[];
    expect(u[SLEEP_LIFE[mara]]).toBe(1);
    expect(v.living.visible).toBe(true);
    v.update(frame(camAt(at[12], at[14] - 300, at[12], at[14] - 400), BED_AT + 60));
    expect(u[SLEEP_LIFE[mara]]).toBe(0);
    expect(v.living.visible).toBe(false);
  });
});

describe("the kitchen's life and the pot's steam (render/base/life, render/base/steam, part 6b)", () => {
  const cook = WALKIN_HOUSES.findIndex((p) => p.kind === 'cookhouse'), at = ROOM_FORMS[cook].frame.elements;
  const tamsin = (task: string, gait = 'still'): LifePose => ({ id: 'tamsin', place: 'cookhouse', activity: 'work', task, gait });

  test("your board's pieces with your chopping, the cook's with hers, the stew with the hearth's fire and the bowls through the meals", () => {
    const life = new Array<number>(LIFE_SLOTS).fill(0);
    lifeOfKitchen([tamsin('pound')], 300, true, life);
    expect([life[LIFE.board0], life[LIFE.board1], life[LIFE.pot], life[LIFE.bowls]]).toEqual([1, 1, 1, 0]);
    // Walking past her board, or stirring, she is not chopping; supper is on.
    lifeOfKitchen([tamsin('pound', 'walk')], SUPPER_FROM + 10, false, life);
    expect([life[LIFE.board0], life[LIFE.board1], life[LIFE.pot], life[LIFE.bowls]]).toEqual([0, 0, 1, 1]);
    lifeOfKitchen([tamsin('bench')], BREAKFAST_FROM + 10, false, life);
    expect(life[LIFE.board1]).toBe(0);
    expect(life[LIFE.bowls]).toBe(1);
    // The night: the hearth is embers, the pot off it.
    lifeOfKitchen([], BED_AT + 30, false, life);
    expect(life[LIFE.pot]).toBe(0);
  });

  test('the steam is one small draw over the pot, shown only while the cookhouse is drawn and its pot is on', () => {
    const v = view();
    tell(v, HIGH);
    expect(v.steam.geometry.getIndex()!.count).toBe(STEAM_PUFFS * 6);
    const m = v.steam.material as THREE.ShaderMaterial;
    expect(m.transparent).toBe(true);
    expect(m.depthWrite).toBe(false);
    expect(v.steam.castShadow).toBe(false);
    const look = camAt(at[12] + 6, at[14], at[12], at[14]);
    v.update(frame(look, 300));
    expect(v.steam.visible).toBe(true);
    expect(m.uniforms.uOn.value).toBe(1);
    v.update(frame(look, BED_AT + 30)); // the pot off the fire
    expect(v.steam.visible).toBe(false);
    v.update(frame(camAt(at[12], at[14] - 300, at[12], at[14] - 400), 300)); // the room not drawn
    expect(v.steam.visible).toBe(false);
    // Over the pot: its foot inside the cookhouse's room, above the hearth.
    const foot = m.uniforms.uFoot.value as THREE.Vector3;
    expect(roomAt(foot.x, foot.z)).toBe(cook);
    expect(foot.y).toBeGreaterThan(0.5);
    expect(STEAM.rise).toBeLessThan(1.5);
  });
});

test('every interior mesh has each attribute for every vertex: a short one is read past its end on the GPU', async () => {
  const { buildShells: shells, buildFurniture: furniture } = await import('../../../src/render/base/rooms');
  const { buildLife: life } = await import('../../../src/render/base/life');
  const s = shells() as unknown as Record<string, THREE.BufferGeometry>;
  const all: [string, THREE.BufferGeometry][] = [...Object.entries(s), ['life', life()]];
  const f = furniture(new Map()) as unknown as Record<string, THREE.BufferGeometry | null>;
  for (const [k, g] of Object.entries(f)) if (g instanceof THREE.BufferGeometry) all.push([`furniture.${k}`, g]);
  for (const [name, g] of all) {
    const n = g.getAttribute('position').count;
    for (const [attr, a] of Object.entries(g.attributes)) expect(a.count, `${name} ${attr}`).toBe(n);
  }
});

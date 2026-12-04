import * as THREE from 'three';
import { expect, test, vi } from 'vitest';
import { CONFIG } from '../../../src/config';
import { BASE_PROPS, footprint } from '../../../src/core/baseLayout';
import { FELL_ORDER } from '../../../src/people/duties';
import { dutyBoardWords } from '../../../src/people/dutyBoard';
import { BASE_CALLS_HIGH, composeBase, type BaseLook } from '../../../src/render/base/compose';
import { centreGrassOn } from '../../../src/render/base/grass';
import { HOUSE_KINDS, chimneyTops } from '../../../src/render/base/houses';
import { groundWear } from '../../../src/render/base/pure/wear';
import { troddenMask } from '../../../src/render/base/trodden';
import { YARD_KINDS } from '../../../src/render/base/yard';
import { BedsView } from '../../../src/render/crops';
import { BASE_SETS } from '../../../src/render/gfx/paint/sets';
import { Surfaces, sessionSurfaces } from '../../../src/render/gfx/surfaces';
import { skyAt } from '../../../src/render/sky';
import { HIGH, LOW, drawCost, tell, tellSky } from '../drawCost';

// The whole base in look C (Task 11): every house and yard thing on one Solid, the forest, the grass, the paths and the
// fire's effects, in one group, at the cost the plan's ledger allows (Global Constraints: 29 calls on High, the bell's
// two included).

const look = composeBase(new Surfaces('high', null));

/** The map of the named mesh's material. */
const mapOf = (root: THREE.Object3D, name: string): THREE.Texture | null =>
  ((root.getObjectByName(name) as THREE.Mesh).material as THREE.MeshStandardMaterial).map;

/** The number of dispose listeners on a texture (three's EventDispatcher keeps them in `_listeners`). */
const disposeListeners = (t: THREE.Texture): number =>
  ((t as unknown as { _listeners?: Record<string, unknown[]> })._listeners?.dispose ?? []).length;

/** The rooms' things as they show once the props file is in: here a file holding one model (base detail part 6a), so both furniture meshes draw. */
look.houses.furnish(new Map([['barrel', new THREE.BoxGeometry(1, 1, 1)]]), new THREE.MeshStandardMaterial({ map: new THREE.Texture() }));

test('the base costs what the ledger says on High', () => {
  tell(look, HIGH); look.forest.fell(1);
  const c = drawCost(look);
  // Part 6a's rooms: 9 more (the shells 3, the furniture 2, the doors and the shutters 1 and 1 shadow call each). Part
  // 6b's rooms' life and the pot's steam: 2 more draws, casting none.
  expect(BASE_CALLS_HIGH).toBe(40);
  expect(c.draws + c.casting + 2).toBeLessThanOrEqual(BASE_CALLS_HIGH); // + 2: the bell, drawn and casting, stays base.ts's
  expect(c.draws).toBeLessThanOrEqual(28); expect(c.casting).toBeLessThanOrEqual(10);
  // The rooms' 150k on High (part 6.8) on top of the base's own.
  expect(c.triangles).toBeLessThan(40_000 + 30_000 + 200_000 + 240_000 + 3_000 + 2_000 + 150_000);
});

test("the base's words are its own mesh, drawn and not casting", () => {
  const words = look.getObjectByName('baseWords') as THREE.Mesh;
  expect(words).toBeTruthy();
  expect(words.castShadow).toBe(false);
  expect(look.words).toBe(words);
});

test('a second base paints its own words', () => {
  const s = new Surfaces('high', null), a = composeBase(s), b = composeBase(s);
  expect(a.words.painter.texture).not.toBe(b.words.painter.texture);
  const n = b.words.painter.paints;
  a.words.show(dutyBoardWords(5, ['Walk to the outer vault door and back.'], ['Rook']));
  expect(a.words.painter.painted).toContain('Day 5.');
  expect(b.words.painter.paints).toBe(n);
  expect(b.words.painter.painted).not.toContain('Day 5.');
});

test('Low draws less: short grass, thin leaves, no haze', () => {
  tell(look, LOW); const c = drawCost(look);
  expect(c.triangles).toBeLessThan(40_000 + 30_000 + 120_000 + 27_000 + 3_000 + 2_000); expect(c.draws).toBeLessThanOrEqual(27); // part 6b: + the rooms' life and the steam
  tell(look, HIGH);
});

test('every prop of the base is built once: houses and yard things, and no CageView (P2)', () => {
  const kinds = new Set(BASE_PROPS.map((p) => p.kind));
  expect([...kinds].every((k) => (HOUSE_KINDS as readonly string[]).includes(k) || (YARD_KINDS as readonly string[]).includes(k))).toBe(true);
  expect(look.getObjectByName('base:tile')).toBeTruthy(); expect(look.getObjectByName('baseGrass')).toBeTruthy();
  expect(look.getObjectByName('basePaths')).toBeTruthy(); expect(look.getObjectByName('fireFlames')).toBeTruthy();
  // The stores' landing (the curb and its deck of planks) is a yard thing here; a wreck's crates beside it (CageView,
  // named 'cage') stay base.ts's, as do the bell, the crops and the goats.
  expect(look.getObjectByName('cage')).toBeUndefined();
  expect(look.name).toBe('baseLook');
  // One mesh a slot for every house and yard thing together (S1): each slot's mesh once.
  for (const slot of ['plaster', 'wood', 'tile', 'thatch', 'stone', 'glass']) {
    const named: THREE.Object3D[] = [];
    look.traverse((o) => { if (o.name === `base:${slot}`) named.push(o); });
    expect(named, slot).toHaveLength(1);
  }
});

test('the composed base draws no lift: over the stores\' landing nothing stands above its 0.45 m curb (SP-4)', () => {
  // Spec 5.2: "There is no cage." Every vertex of the houses' and yard things' meshes over the landing's footprint: the
  // old headframe's posts, beam and pulley stood to 4.65 m here.
  const landing = footprint(BASE_PROPS.find((p) => p.kind === 'cage')!);
  let found = 0, top = 0;
  look.traverse((o) => {
    if (!o.name.startsWith('base:') || (o as THREE.InstancedMesh).isInstancedMesh) return; // the doors and shutters stand at the houses (doors' own tests)
    const pos = (o as THREE.Mesh).geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      if (x < landing.minX - 0.2 || x > landing.maxX + 0.2 || z < landing.minZ - 0.2 || z > landing.maxZ + 0.2) continue;
      found++;
      top = Math.max(top, pos.getY(i));
    }
  });
  expect(found).toBeGreaterThan(0);
  expect(top).toBeCloseTo(0.45, 6);
});

test('the fire burns at the campfire, and smoke leaves every chimney', () => {
  const fire = BASE_PROPS.find((p) => p.kind === 'campfire')!;
  const seeds = (look.getObjectByName('fireFlames') as THREE.InstancedMesh).geometry.getAttribute('aSeed');
  for (let i = 0; i < seeds.count; i++) expect(Math.hypot(seeds.getX(i) - fire.x, seeds.getZ(i) - fire.z)).toBeLessThan(0.3);
  // The haze's puffs: the fire's column (0.9 m up), then one column a chimney, from its pots' top; the mist lies low.
  const haze = (look.getObjectByName('fireHaze') as THREE.InstancedMesh).geometry.getAttribute('aSeed');
  const high = new Set<string>(), key = (x: number, y: number, z: number): string => `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
  for (let i = 0; i < haze.count; i++) if (haze.getY(i) > 3) high.add(key(haze.getX(i), haze.getY(i), haze.getZ(i)));
  const tops = chimneyTops();
  expect(tops.length).toBeGreaterThan(0);
  expect([...high].sort()).toEqual(tops.map((t) => key(t.x, t.y, t.z)).sort());
});

test('one light of glass for the whole base, lit by the sky: one transparent pass, no depth write', () => {
  tellSky(look, skyAt({ day: 1, phase: 'night', t: 60 })); expect(look.glass.uniforms.uGlow.value).toBeGreaterThan(11);
  tellSky(look, skyAt({ day: 1, phase: 'day', t: CONFIG.DAY / 2 })); expect(look.glass.uniforms.uGlow.value).toBe(0);
  expect((look.getObjectByName('base:glass') as THREE.Mesh).material).toBe(look.glass);
  expect(look.glass.transparent).toBe(true); expect(look.glass.depthWrite).toBe(false); expect(look.glass.forceSinglePass).toBe(true);
});

test('the base\'s build lays the yard\'s own ground (its people\'s wear, its bare ground and the verge) under its grass, once: the session\'s trodden mask holds it, and a second base sends nothing more', () => {
  const tex = troddenMask(), data = tex.image.data as Uint8Array, want = new Uint8Array(data.length);
  groundWear(want);
  expect(data).toEqual(want); // `look` above was the first base built
  expect(want.some((v) => v > 0)).toBe(true);
  const grassOf = (l: BaseLook): { uTrod: { value: THREE.Texture } } => ((l.getObjectByName('baseGrass') as THREE.Mesh).material as THREE.Material).userData.grass;
  expect(grassOf(look).uTrod.value).toBe(tex);
  const v = tex.version;
  expect(grassOf(composeBase(new Surfaces('high', null))).uTrod.value).toBe(tex);
  expect(tex.version).toBe(v);
});

test("the base's own grass stands round the place the game names (yours, while the chase camera draws)", () => {
  const mesh = look.getObjectByName('baseGrass') as THREE.Mesh;
  const eye = ((mesh.material as THREE.Material).userData.grass as { uEye: { value: THREE.Vector2 } }).uEye.value;
  const cam = new THREE.PerspectiveCamera();
  cam.position.set(4, 2.65, 9.2);
  cam.updateMatrixWorld(true);
  const draw = (): number[] => {
    mesh.onBeforeRender({} as THREE.WebGLRenderer, new THREE.Scene(), cam, mesh.geometry, mesh.material as THREE.Material, null as unknown as THREE.Group);
    return [eye.x, eye.y];
  };
  expect(draw()).toEqual([4, 9.2]);
  centreGrassOn(4, 6);
  expect(draw()).toEqual([4, 6]);
  centreGrassOn(null);
  expect(draw()).toEqual([4, 9.2]);
});

test('a second base is its own: its trees stand, and it shares the session\'s textures (Review Focus 4 and 5)', () => {
  const s = new Surfaces('high', null), a = composeBase(s), b = composeBase(s);
  a.forest.fell(9); expect(b.forest.felled).toBe(0);
  const tileOf = (l: BaseLook): THREE.Material => (l.getObjectByName('base:tile') as THREE.Mesh).material as THREE.Material;
  expect(mapOf(a, 'base:tile')).toBe(mapOf(b, 'base:tile')); expect(tileOf(a)).not.toBe(tileOf(b));
});

test('a third base on the same session stacks no listener on the shared textures (Review Focus 5)', () => {
  const s = new Surfaces('high', null), a = composeBase(s);
  const maps = ['base:tile', 'base:plaster', 'basePaths'].map((n) => mapOf(a, n)!);
  const before = maps.map(disposeListeners);
  composeBase(s); composeBase(s);
  expect(maps.map(disposeListeners)).toEqual(before);
});

test('felled counts at the edges: all, over the list, negative, NaN, the same again; a new base after a felled one stands (Review Focus 4)', () => {
  const s = new Surfaces('high', null), a: BaseLook = composeBase(s);
  tell(a, HIGH);
  const standing = drawCost(a).triangles;
  a.forest.fell(FELL_ORDER.length);
  expect(a.forest.felled).toBe(FELL_ORDER.length);
  const allDown = drawCost(a);
  a.forest.fell(FELL_ORDER.length + 50);
  expect(a.forest.felled).toBe(FELL_ORDER.length); expect(drawCost(a)).toEqual(allDown);
  a.forest.fell(FELL_ORDER.length); expect(drawCost(a)).toEqual(allDown); // the same count again changes nothing
  a.forest.fell(-3); expect(a.forest.felled).toBe(0); expect(drawCost(a).triangles).toBe(standing);
  a.forest.fell(5); a.forest.fell(Number.NaN); expect(a.forest.felled).toBe(0);
  // Every tree of FELL_ORDER down still costs no more calls than the ledger: the stumps are one draw.
  a.forest.fell(FELL_ORDER.length);
  expect(allDown.draws + allDown.casting + 2).toBeLessThanOrEqual(BASE_CALLS_HIGH);
  const b = composeBase(s); expect(b.forest.felled).toBe(0);
});

test('nothing in it is a light, and every geometry is finite', () => {
  let meshes = 0;
  look.traverse((o) => {
    expect((o as THREE.Light).isLight, o.name).toBeFalsy();
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshes++;
    for (const [name, attr] of Object.entries(mesh.geometry.attributes)) {
      const a = attr as THREE.BufferAttribute;
      for (let i = 0; i < a.array.length; i++) if (!Number.isFinite(a.array[i])) throw new Error(`${mesh.name}'s ${name}[${i}] is ${a.array[i]}`);
    }
  });
  expect(meshes).toBeGreaterThanOrEqual(17);
});

test('the sets it and the fields wear are the base\'s in DRAWN_SETS, which page start paints (R12-1): none missing, none extra', () => {
  const s = new Surfaces('high', null), asked = new Set<string>();
  const set = s.set.bind(s);
  vi.spyOn(s, 'set').mockImplementation((name: string) => {
    asked.add(name);
    return set(name);
  });
  const layers = vi.spyOn(s, 'layers');
  composeBase(s);
  expect(layers).not.toHaveBeenCalled();
  // The fields' beds (render/crops' BedsView, which the run's duties build) wear the session's sets.
  const session = sessionSurfaces(), own = session.set.bind(session);
  const spy = vi.spyOn(session, 'set').mockImplementation((name: string) => {
    asked.add(name);
    return own(name);
  });
  new BedsView();
  spy.mockRestore();
  expect([...asked].sort()).toEqual([...BASE_SETS].sort());
});

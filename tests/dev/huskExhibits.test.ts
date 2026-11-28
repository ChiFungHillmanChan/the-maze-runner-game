import * as THREE from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { MID, WALL_FACE, cellCenter, cellIdx } from '../../src/core/grid';
import { BODY_IDS } from '../../src/people/bodies';
import type { Exhibit, LookRegion } from '../../src/dev/exhibit';
import {
  THREE_AT, facing, figureRegions, huskRegions, standHusks, standToday, type Stand, type V3,
} from '../../src/dev/huskExhibit';
import { LOOK_DEVICE, LOOK_TIMES } from '../../src/dev/look';
import { CORRIDOR_EYE, CORRIDOR_PITCH, CORRIDOR_YAW, LOOK_ZONE, along } from '../../src/dev/mazeExhibits/corridor';
import figures, { HIDE, HUSK_AT, PAGE, PEOPLE_AT, PERSON_H, buildFigures } from '../../src/dev/mazeExhibits/figures';
import figureshusk from '../../src/dev/mazeExhibits/figureshusk';
import figurestoday from '../../src/dev/mazeExhibits/figurestoday';
import huskaside, { ASIDE } from '../../src/dev/mazeExhibits/huskaside';
import huskclose from '../../src/dev/mazeExhibits/huskclose';
import huskcorridor from '../../src/dev/mazeExhibits/huskcorridor';
import huskdusk from '../../src/dev/mazeExhibits/huskdusk';
import husklineup from '../../src/dev/mazeExhibits/husklineup';
import threehusk from '../../src/dev/mazeExhibits/threehusk';
import threetoday from '../../src/dev/mazeExhibits/threetoday';
import { MAZE_TIMES, mazeViewTime } from '../../src/dev/mazeViews';
import { boxCorners, rectOf, type Rect } from '../../src/dev/regions';
import { KIT_URL } from '../../src/render/baked/kitUrl';
import { presetValues } from '../../src/render/gfx/settings';
import { CORE_LIGHT, CORE_RANGE, HuskMesh, buildHuskMesh } from '../../src/render/husk';
import { loadKit } from '../../src/render/kitLoad';
import { HERD_NAME, type HuskHerd } from '../../src/render/husk/herd';
import { HUSK_ATTRS } from '../../src/render/husk/materials';
import { BURY, CORE_AT, CORE_COLOR, CORE_R } from '../../src/render/husk/pure/frame';
import { EXHIBIT_CLOCK, EXHIBIT_PULSE, SPLAY, idleLayer, idlePhase, type Idle } from '../../src/render/husk/pure/rig';
import { composeCorridor } from '../../src/render/maze/compose';
import { buildHideSpots, buildPage } from '../../src/render/props';
import { VIEW_FOV, disposeObjects, viewFar } from '../../src/render/scene';
import { skyAt } from '../../src/render/sky';
import { makeTextures } from '../../src/render/textures';

// The Husk's exhibits on the maze look page (stage 5 Task 7): the Husk mockup (option C)'s four views in the maze
// mockup's corridor, and the figures corridor and three Husks down it, each with today's Husk and with look C's, for the
// night-readability regions (Task 8). Built in Node: no bank, so the sets are stand-ins, and the people's kit is not
// fetched: loadKit is held to a rejection, as Node's fetch of the kit would end (the lineup's person fails to load, and
// says so), and what it was asked for is checked.

vi.mock('../../src/render/kitLoad', async (actual) => ({
  ...(await actual<typeof import('../../src/render/kitLoad')>()),
  loadKit: vi.fn(() => Promise.reject(new Error('no kit in Node'))),
}));

const values = presetValues('high', LOOK_DEVICE);
const build = (e: Exhibit): THREE.Object3D => e.build({ values });
afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(loadKit).mockClear();
});

/** The herd under `root`, synced as a render would sync it: the root's own updateMatrixWorld. */
function herdIn(root: THREE.Object3D): THREE.Group {
  root.updateMatrixWorld();
  const h = root.getObjectByName(HERD_NAME);
  expect(h, 'a herd').toBeDefined();
  return h as THREE.Group;
}
const stoneOf = (h: THREE.Object3D): THREE.InstancedMesh => h.getObjectByName(`${HERD_NAME}:stone`) as THREE.InstancedMesh;

/** Slot `i` of the herd `h`: where it stands and turns, and its rig. */
function slot(h: THREE.Object3D, i: number): { x: number; y: number; z: number; yaw: number; limb: number[]; lean: number[]; core: number } {
  const stone = stoneOf(h), m = new THREE.Matrix4().fromArray(stone.instanceMatrix.array, i * 16);
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  m.decompose(p, q, s);
  const take = (name: string, size: number): number[] =>
    Array.from((stone.geometry.getAttribute(name).array as Float32Array).subarray(i * size, (i + 1) * size));
  return {
    x: p.x, y: p.y, z: p.z, yaw: new THREE.Euler().setFromQuaternion(q, 'YXZ').y,
    limb: take(HUSK_ATTRS.limb, 4), lean: take(HUSK_ATTRS.lean, 4), core: take(HUSK_ATTRS.core, 1)[0],
  };
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const lightsIn = (root: THREE.Object3D): THREE.PointLight[] => {
  const out: THREE.PointLight[] = [];
  root.traverse((o) => { if ((o as THREE.PointLight).isPointLight) out.push(o as THREE.PointLight); });
  return out;
};

/** Where HuskPool would put the light of a today's figure standing at `s`, facing the eye: HuskMesh.lightPosition. */
function poolLightAt(eye: V3, s: Stand): THREE.Vector3 {
  const m = new HuskMesh();
  m.position.set(s.x, 0, s.z);
  m.rotation.y = facing(eye, s.x, s.z, s.extra);
  m.body.position.y = ((s.rise ?? 1) - 1) * BURY;
  return m.lightPosition(new THREE.Vector3());
}

/** Each light as the pool's would be for the stand: its green, intensity, range and decay, no shadow, at its place. */
function expectPoolLights(lights: readonly THREE.PointLight[], eye: V3, at: readonly Stand[]): void {
  expect(lights).toHaveLength(at.length);
  at.forEach((s, i) => {
    const l = lights[i], want = poolLightAt(eye, s);
    expect(l.color.getHex()).toBe(new THREE.Color(CORE_COLOR).getHex());
    expect(l.intensity).toBeCloseTo(CORE_LIGHT * EXHIBIT_PULSE * (s.rise ?? 1), 9);
    expect(l.distance).toBe(CORE_RANGE); expect(l.decay).toBe(2); expect(l.castShadow).toBe(false);
    expect(l.position.distanceTo(want)).toBeLessThan(1e-9);
  });
}

// ---- the four views of the Husk mockup (option C) ----------------------------------------------------------------------

test('each exhibit is named for its file, and stands where the Husk mockup (option C)\'s view does', async () => {
  const modules = import.meta.glob<{ default: Exhibit }>('../../src/dev/mazeExhibits/*.ts', { eager: true });
  const names = Object.entries(modules).map(([path, m]) => [/\/([^/]+)\.ts$/.exec(path)![1], m.default.name]);
  for (const n of ['husklineup', 'huskcorridor', 'huskclose', 'huskdusk', 'figurestoday', 'figureshusk', 'threetoday', 'threehusk']) {
    expect(names).toContainEqual([n, n]);
  }
  for (const [file, name] of names) expect(name).toBe(file);

  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  for (const [e, eye, yaw, pitch, fov, husk] of [
    [husklineup, [0, 1.45, -0.9], 0, 0.06, 50, { x: 0.62, z: -6.2, extra: -0.12 }],
    [huskcorridor, [0.35, 1.7, 3.2], 0.02, 0.05, undefined, { x: 0.15, z: -8.8, extra: 0 }],
    [huskclose, [0.25, 1.7, -2.7], 0, 0.02, undefined, { x: 0.05, z: -5.7, extra: 0.7 }],
    [huskdusk, [0.3, 1.7, 0.6], 0, -0.02, undefined, { x: 0, z: -4, extra: 0.15 }],
  ] as const) {
    expect(e.eye).toEqual(eye); expect(e.fov, e.name).toBe(fov);
    const t = along(eye, yaw, pitch, 12);
    for (let k = 0; k < 3; k++) expect(e.target[k], e.name).toBeCloseTo(t[k], 9);
    expect(e.regions, e.name).toBeUndefined();
    const root = build(e), h = herdIn(root), s = slot(h, 0);
    expect((h.getObjectByName(`${HERD_NAME}:stone`) as THREE.InstancedMesh).count, e.name).toBe(1);
    expect(s.x, e.name).toBeCloseTo(husk.x, 5); expect(s.z, e.name).toBeCloseTo(husk.z, 5);
    expect(wrap(s.yaw - facing(eye, husk.x, husk.z, husk.extra)), e.name).toBeCloseTo(0, 6);
    // facing the eye, give or take the view's extra turn: the figure's −z toward it
    const ahead = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw - husk.extra);
    const toEye = new THREE.Vector3(eye[0] - husk.x, 0, eye[2] - husk.z).normalize();
    expect(ahead.dot(toEye), e.name).toBeCloseTo(1, 6);
    expect(lightsIn(root), e.name).toHaveLength(1);
    // the maze mockup's corridor, in the look's zone, as every look-page view but mossdeep
    expect(root.name).toBe('mazeCorridor');
    await e.settled?.();
    disposeObjects(root);
  }
  // the lineup's person was asked for (and, in Node, could not be fetched, which it said)
  expect(errors.mock.calls.some((c) => String(c[0]).startsWith('[shiftwall] look:'))).toBe(true);
});

test('the turn to face the eye is the mockup\'s: atan2(−(eye.x − x), −(eye.z − z)) + extra', () => {
  expect(Math.abs(facing([0, 1.7, 0], 0, -5))).toBeCloseTo(Math.PI, 9); // straight down −z from the eye: turned round to face +z
  expect(Math.abs(wrap(facing([0, 1.7, 0], 0, 5)))).toBeCloseTo(0, 9); // behind the eye: facing −z as built
  expect(facing([3, 1.7, 0], 0, 0)).toBeCloseTo(-Math.PI / 2, 9);
  expect(facing([0.35, 1.7, 3.2], -0.6, -8.8, 0.25)).toBe(Math.atan2(-(0.35 + 0.6), -(3.2 + 8.8)) + 0.25);
});

test('huskdusk\'s Husk is half out of its burrow: sunk 1.35 m at the burrow cell\'s centre, its light sunk with it', () => {
  const cell = cellIdx(MID, MID - 1), c = cellCenter(cell);
  expect([c.x, c.z]).toEqual([0, -4]);
  const root = build(huskdusk), h = herdIn(root), s = slot(h, 0);
  expect([s.x, s.y, s.z].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0, -1.35, -4]);
  expect(s.y).toBeCloseTo((0.5 - 1) * BURY, 5);
  expect(s.core).toBeCloseTo(EXHIBIT_PULSE * 0.5, 6); // the core and the halo at half, as the pool's figure at rise 0.5
  const stand = { x: 0, z: -4, extra: 0.15, rise: 0.5 };
  expectPoolLights(lightsIn(root), huskdusk.eye, [stand]);
  expect(lightsIn(root)[0].position.y).toBeCloseTo(2.5 - 1.35, 6);
  // on today's burrow mark (H10), at the cell's centre
  const marks = root.getObjectByName('burrows')!, mark = new THREE.Matrix4(), p = new THREE.Vector3();
  const meshes = marks.children.filter((m) => (m as THREE.InstancedMesh).isInstancedMesh && (m as THREE.InstancedMesh).count > 0) as THREE.InstancedMesh[];
  expect(meshes).toHaveLength(1); expect(meshes[0].count).toBe(1);
  meshes[0].getMatrixAt(0, mark);
  p.setFromMatrixPosition(mark);
  expect(p.x).toBeCloseTo(0, 6); expect(p.z).toBeCloseTo(-4, 6);
  disposeObjects(root);
});

// ---- the figures corridor, refactored, and with each Husk ----------------------------------------------------------

/** The figures exhibit's build as it was before Task 7's refactor, word for word. */
function figuresBefore(): THREE.Object3D {
  const corridor = composeCorridor(undefined, { bare: [HIDE, PAGE], zone: LOOK_ZONE }), tex = makeTextures();
  const z = (down: number): number => CORRIDOR_EYE[2] - down;
  const body = new THREE.CapsuleGeometry(0.25, PERSON_H - 2 * 0.25, 6, 16);
  const skin = new THREE.MeshStandardMaterial({ color: 0x6f6456, roughness: 0.85, metalness: 0 });
  for (const p of PEOPLE_AT) {
    const person = new THREE.Mesh(body, skin);
    person.name = `person${p.down}`;
    person.position.set(p.x, PERSON_H / 2, z(p.down));
    person.castShadow = person.receiveShadow = true;
    corridor.add(person);
  }
  const husk = buildHuskMesh();
  husk.position.set(HUSK_AT.x, 0, z(HUSK_AT.down));
  husk.rotation.y = Math.PI;
  corridor.add(husk, buildHideSpots([HIDE], tex), buildPage(PAGE, tex));
  return corridor;
}

const r6 = (xs: readonly number[]): number[] => xs.map((v) => Math.round(v * 1e6) / 1e6 + 0);

/** A material as drawn: its kind, program key and the values that colour it. */
function materialSig(m: THREE.Material): unknown {
  const s = m as THREE.MeshStandardMaterial;
  return [
    m.type, m.customProgramCacheKey(), s.color?.getHex(), s.emissive?.getHex(), s.emissiveIntensity, s.roughness, s.metalness,
    m.transparent, m.side, m.alphaTest, m.blending, m.depthWrite, Boolean(s.map), Boolean(s.normalMap),
  ];
}

/**
 * Everything under `root`, in order, as drawn: kind, name, place, turn, scale, visibility, shadows, geometry, material,
 * instances and light. `skip` leaves out an object and all under it.
 */
function drawn(root: THREE.Object3D, skip: (o: THREE.Object3D) => boolean = () => false): unknown[] {
  const out: unknown[] = [];
  const walk = (o: THREE.Object3D): void => {
    if (skip(o)) return;
    const mesh = o as THREE.Mesh & THREE.InstancedMesh, light = o as THREE.PointLight;
    const g = mesh.geometry;
    out.push({
      type: o.type, name: o.name, at: r6(o.position.toArray()), turn: r6([o.rotation.x, o.rotation.y, o.rotation.z]),
      scale: r6(o.scale.toArray()), visible: o.visible, cast: o.castShadow, receive: o.receiveShadow, order: o.renderOrder,
      geometry: g ? [g.type, g.getAttribute('position')?.count, g.index?.count ?? null] : null,
      material: mesh.material ? [mesh.material].flat().map(materialSig) : null,
      instances: mesh.isInstancedMesh ? [mesh.count, r6(Array.from(mesh.instanceMatrix.array).slice(0, mesh.count * 16))] : null,
      light: light.isLight ? [light.color.getHex(), light.intensity, light.distance, light.decay] : null,
    });
    for (const c of o.children) walk(c);
  };
  walk(root);
  return out;
}

const isHusk = (o: THREE.Object3D): boolean => o instanceof HuskMesh || o.name === HERD_NAME;

test('figures draws its people, hide spot and page as before, and one Husk through the herd', () => {
  const before = figuresBefore(), after = build(figures);
  // Everything but the Husk as before the refactor: the same meshes, names, positions and materials.
  expect(drawn(after, (o) => isHusk(o) || (o as THREE.Light).isLight)).toEqual(drawn(before, isHusk));
  // Its Husk is a herd of one at HUSK_AT, facing the eye, with the light HuskPool would give it (standHusks).
  const found: HuskMesh[] = [];
  after.traverse((o) => { if (o instanceof HuskMesh) found.push(o); });
  expect(found).toEqual([]);
  const stand = { x: HUSK_AT.x, z: CORRIDOR_EYE[2] - HUSK_AT.down }, h = herdIn(after), s = slot(h, 0);
  expect(stoneOf(h).count).toBe(1);
  expect(s.x).toBeCloseTo(stand.x, 5); expect(s.z).toBeCloseTo(stand.z, 5);
  expect(wrap(s.yaw - facing(CORRIDOR_EYE, stand.x, stand.z))).toBeCloseTo(0, 6);
  expectPoolLights(lightsIn(after), CORRIDOR_EYE, [stand]);
  disposeObjects(before, after);
});

test('the look page\'s glob takes figures.ts before huskExhibit.ts: it loads that way round too (the two import each other)', async () => {
  vi.resetModules();
  const first = (await import('../../src/dev/mazeExhibits/figures')).default;
  const { THREE_AT: three } = await import('../../src/dev/huskExhibit');
  expect(first.eye).toEqual(CORRIDOR_EYE);
  expect(three.map((s) => s.z)).toEqual(THREE_AT.map((s) => s.z));
  const root = first.build({ values });
  expect(root.getObjectByName(HERD_NAME)).toBeDefined();
  disposeObjects(root);
});

test('figurestoday and figureshusk differ only in the Husk: the same people, hide spot, page, lights and regions', () => {
  for (const e of [figurestoday, figureshusk]) {
    expect(e.eye).toEqual(figures.eye); expect(e.target).toEqual(figures.target); expect(e.fov).toBeUndefined();
  }
  expect(figureshusk.regions).toEqual(figurestoday.regions);
  expect(figurestoday.regions).toEqual(figureRegions());
  const today = build(figurestoday), husk = build(figureshusk);
  today.updateMatrixWorld();
  const h = herdIn(husk);
  expect(drawn(husk, isHusk)).toEqual(drawn(today, isHusk));
  // the people, hide spot and page are the figures exhibit's own
  const plain = build(figures);
  expect(drawn(today, (o) => isHusk(o) || (o as THREE.Light).isLight)).toEqual(drawn(plain, (o) => isHusk(o) || (o as THREE.Light).isLight));
  // one Husk each, at HUSK_AT facing the eye, with the pool's light
  const stand = { x: HUSK_AT.x, z: CORRIDOR_EYE[2] - HUSK_AT.down };
  const figs: HuskMesh[] = [];
  today.traverse((o) => { if (o instanceof HuskMesh) figs.push(o); });
  expect(figs).toHaveLength(1);
  expect([figs[0].position.x, figs[0].position.z]).toEqual([stand.x, stand.z]);
  expect(figs[0].rotation.y).toBe(facing(CORRIDOR_EYE, stand.x, stand.z));
  expect(stoneOf(h).count).toBe(1);
  const s = slot(h, 0);
  expect(s.x).toBeCloseTo(stand.x, 5); expect(s.z).toBeCloseTo(stand.z, 5);
  expect(wrap(s.yaw - figs[0].rotation.y)).toBeCloseTo(0, 6);
  expectPoolLights(lightsIn(today), CORRIDOR_EYE, [stand]);
  expectPoolLights(lightsIn(husk), CORRIDOR_EYE, [stand]);
  disposeObjects(today, husk, plain);
});

test('threetoday and threehusk stand three Husks with three lights, and differ only in the Husks', () => {
  const eyeZ = CORRIDOR_EYE[2];
  expect(THREE_AT.map((s) => [s.x, eyeZ - s.z].map((v) => Math.round(v * 1e6) / 1e6))).toEqual([[-0.6, 10], [0.5, 15], [-0.3, 20]]);
  for (const e of [threetoday, threehusk]) {
    expect(e.eye).toEqual(figures.eye); expect(e.target).toEqual(figures.target); expect(e.fov).toBeUndefined();
  }
  expect(threehusk.regions).toEqual(threetoday.regions);
  const today = build(threetoday), husk = build(threehusk);
  today.updateMatrixWorld();
  const h = herdIn(husk);
  expect(drawn(husk, isHusk)).toEqual(drawn(today, isHusk));
  // no people, hide spot or page: the corridor, the Husks and their lights
  for (const root of [today, husk]) {
    expect(root.getObjectByName('person8')).toBeUndefined(); expect(root.getObjectByName('hideSpots')).toBeUndefined();
  }
  const figs: HuskMesh[] = [];
  today.traverse((o) => { if (o instanceof HuskMesh) figs.push(o); });
  expect(figs).toHaveLength(3); expect(stoneOf(h).count).toBe(3);
  THREE_AT.forEach((at, i) => {
    expect([figs[i].position.x, figs[i].position.z]).toEqual([at.x, at.z]);
    expect(figs[i].rotation.y).toBe(facing(CORRIDOR_EYE, at.x, at.z));
    const s = slot(h, i);
    expect(s.x).toBeCloseTo(at.x, 5); expect(s.z).toBeCloseTo(at.z, 5); expect(wrap(s.yaw - figs[i].rotation.y)).toBeCloseTo(0, 6);
  });
  expectPoolLights(lightsIn(today), CORRIDOR_EYE, THREE_AT);
  expectPoolLights(lightsIn(husk), CORRIDOR_EYE, THREE_AT);
  disposeObjects(today, husk);
});

// ---- the regions -----------------------------------------------------------------------------------------------------

const HUSK_REGIONS = ['husk', 'core', 'chest', 'wall', 'floor', 'foot', 'wallfoot'];
const W = 1512, H = 945;

/** Where `r` lands from `e`'s eye on a W × H frame with the far plane at `far`: the rect, and its unclamped extent. */
function onScreen(e: Exhibit, r: LookRegion, far: number): { rect: Rect | null; inside: boolean } {
  const camera = new THREE.PerspectiveCamera(e.fov ?? VIEW_FOV, W / H, 0.1, far);
  camera.position.set(...e.eye);
  camera.lookAt(...e.target);
  camera.updateMatrixWorld();
  const corners = boxCorners(r.min, r.max).map((p) => {
    const v = new THREE.Vector3(...p).project(camera);
    return [v.x, v.y, v.z] as [number, number, number];
  });
  const inside = corners.every(([x, y, z]) => Math.abs(x) <= 1 && Math.abs(y) <= 1 && z <= 1);
  return { rect: rectOf(corners, W, H), inside };
}

test('every region of the figures and three exhibits is in the frame from their eye at 1512 × 945 (rectOf is not null)', () => {
  expect(figurestoday.regions!.map((r) => r.name)).toEqual([...HUSK_REGIONS, 'person', 'hide']);
  expect(threetoday.regions!.map((r) => r.name)).toEqual([...HUSK_REGIONS.map((n) => `${n}10`), ...HUSK_REGIONS.map((n) => `${n}20`)]);
  // the far plane each light draws to (the page's fitFarToFog): the nearest is the night's
  const fars = MAZE_TIMES.map((t) => viewFar(skyAt(LOOK_TIMES[mazeViewTime(`x-${t}`).time]).fogFar));
  for (const e of [figurestoday, figureshusk, threetoday, threehusk]) {
    for (const r of e.regions!) {
      for (const far of fars) {
        const { rect, inside } = onScreen(e, r, far);
        expect(rect, `${e.name} ${r.name} at far ${far}`).not.toBeNull();
        expect(inside, `${e.name} ${r.name} wholly in the frame and in front of the far plane ${far}`).toBe(true);
      }
    }
  }
});

test('the regions sit as the brief draws them: the core inside the torso, the chest beside the core, the wall on the Husk\'s side', () => {
  const far = viewFar(skyAt(LOOK_TIMES.night).fogFar);
  for (const [e, suffix] of [[figurestoday, ''], [threetoday, '10'], [threetoday, '20']] as const) {
    const at = (n: string): Rect => onScreen(e, e.regions!.find((r) => r.name === n + suffix)!, far).rect!;
    const husk = at('husk'), core = at('core'), chest = at('chest');
    expect(core.x0 >= husk.x0 && core.x1 <= husk.x1 && core.y0 >= husk.y0 && core.y1 <= husk.y1, `${e.name}${suffix} core in husk`).toBe(true);
    // the figure's left, which faces the eye: the screen's right of the core, level with it
    expect(chest.x0, `${e.name}${suffix} chest right of the core`).toBeGreaterThanOrEqual(core.x1 - 1);
    expect(chest.y0 < core.y1 && chest.y1 > core.y0, `${e.name}${suffix} chest level with the core`).toBe(true);
    expect(e.regions!.find((r) => r.name === `core${suffix}`)!.disc).toBe(true);
    expect(e.regions!.filter((r) => r.disc).map((r) => r.name)).toContain(`core${suffix}`);
  }
  expect(figurestoday.regions!.filter((r) => r.disc).map((r) => r.name)).toEqual(['core']);
  expect(threetoday.regions!.filter((r) => r.disc).map((r) => r.name)).toEqual(['core10', 'core20']);
});

test('huskaside: threehusk\'s 10 m Husk alone, its core 30° off the view axis (Task 8 judges the disc there too), its regions in the frame', () => {
  expect(ASIDE).toBeCloseTo(Math.PI / 6, 12);
  expect(huskaside.eye).toEqual(figures.eye);
  const core = huskaside.regions!.find((r) => r.name === 'core10')!;
  const c = new THREE.Vector3(...core.min).add(new THREE.Vector3(...core.max)).multiplyScalar(0.5), eye = new THREE.Vector3(...huskaside.eye);
  const toCore = c.clone().sub(eye).normalize(), axis = new THREE.Vector3(...huskaside.target).sub(eye).normalize();
  expect(Math.acos(toCore.dot(axis))).toBeCloseTo(ASIDE, 9);
  expect(huskaside.regions!.map((r) => r.name)).toEqual(huskRegions(figures.eye, THREE_AT[0], '10').map((r) => r.name));
  for (const far of MAZE_TIMES.map((t) => viewFar(skyAt(LOOK_TIMES[mazeViewTime(`x-${t}`).time]).fogFar))) {
    for (const r of huskaside.regions!) expect(onScreen(huskaside, r, far).inside, `${r.name} at far ${far}`).toBe(true);
  }
  // One look C Husk with its pool light, as threehusk's 10 m one.
  const root = build(huskaside), h = herdIn(root);
  expect(stoneOf(h).count).toBe(1);
  expectPoolLights(lightsIn(root), huskaside.eye, [THREE_AT[0]]);
  disposeObjects(root);
});

test('no region is behind a figure nearer the eye: each reads what it is named for', () => {
  const far = viewFar(skyAt(LOOK_TIMES.night).fogFar);
  /** A Husk's bounds standing at `s` (its arms and roots well inside ±0.35 m), and a person's (the capsule, PERSON_H tall). */
  const huskBox = (s: Stand): LookRegion => ({ name: 'a Husk', min: [s.x - 0.35, 0, s.z - 0.2], max: [s.x + 0.35, 2.6, s.z + 0.2] });
  const personBox = (p: { down: number; x: number }): LookRegion => {
    const z = CORRIDOR_EYE[2] - p.down;
    return { name: `person${p.down}`, min: [p.x - 0.25, 0, z - 0.25], max: [p.x + 0.25, PERSON_H, z + 0.25] };
  };
  const centre = (r: LookRegion): [number, number] => [(r.min[0] + r.max[0]) / 2, (r.min[2] + r.max[2]) / 2];
  const away = (e: Exhibit, r: LookRegion): number => Math.hypot(centre(r)[0] - e.eye[0], centre(r)[1] - e.eye[2]);
  for (const [e, figs] of [
    [figurestoday, [huskBox({ x: HUSK_AT.x, z: CORRIDOR_EYE[2] - HUSK_AT.down }), ...PEOPLE_AT.map(personBox)]],
    [threetoday, THREE_AT.map(huskBox)],
  ] as const) {
    for (const r of e.regions!) {
      const rect = onScreen(e, r, far).rect!;
      for (const f of figs) {
        if (away(e, f) >= away(e, r) - 0.3) continue; // the figure the region is of, or one behind it
        const b = onScreen(e, f, far).rect!;
        const overlaps = rect.x0 < b.x1 && b.x0 < rect.x1 && rect.y0 < b.y1 && b.y0 < rect.y1;
        expect(overlaps, `${e.name}'s ${r.name} is behind ${f.name} at ${away(e, f).toFixed(1)} m`).toBe(false);
      }
    }
  }
});

test('huskRegions: world boxes 0.02 m deep from the stand, the core a cube of its radius, the wall on the Husk\'s side', () => {
  const eye: V3 = [0.35, 1.7, 3.2], at = { x: -0.6, z: -8.8 }, regions = huskRegions(eye, at, 'x');
  const by = (n: string): LookRegion => regions.find((r) => r.name === `${n}x`)!;
  expect(regions.map((r) => r.name)).toEqual(HUSK_REGIONS.map((n) => `${n}x`));
  const span = (r: LookRegion): number[] => r.max.map((v, k) => Math.round((v - r.min[k]) * 1e6) / 1e6);
  expect(by('husk').min).toEqual([at.x - 0.14, 1.15, at.z - 0.01]); expect(by('husk').max).toEqual([at.x + 0.14, 2.05, at.z + 0.01]);
  // the core: CORE_AT turned with the figure toward the eye, ±CORE_R each way
  const yaw = facing(eye, at.x, at.z), c = Math.cos(yaw), s = Math.sin(yaw);
  const core = [at.x + CORE_AT[2] * s, CORE_AT[1], at.z + CORE_AT[2] * c], b = by('core');
  for (let k = 0; k < 3; k++) {
    expect((b.min[k] + b.max[k]) / 2).toBeCloseTo(core[k], 9);
    expect(b.max[k] - b.min[k]).toBeCloseTo(2 * CORE_R, 9);
  }
  expect(Math.hypot(core[0] - eye[0], core[2] - eye[2])).toBeLessThan(Math.hypot(at.x - eye[0], at.z - eye[2])); // toward the eye
  expect(by('chest').max[1] - by('chest').min[1]).toBeCloseTo(0.1, 9);
  expect((by('chest').min[1] + by('chest').max[1]) / 2).toBeCloseTo(CORE_AT[1], 9);
  // the west wall's face beside a Husk west of the middle; the floor toward the eye, 1.5 to 2.1 m out
  expect((by('wall').min[0] + by('wall').max[0]) / 2).toBeCloseTo(-WALL_FACE, 9);
  expect(span(by('wall'))).toEqual([0.02, 1, 0.6]); expect(span(by('wallfoot'))).toEqual([0.02, 0.3, 0.6]);
  expect(by('floor').min[2]).toBeCloseTo(at.z + 1.5, 9); expect(by('floor').max[2]).toBeCloseTo(at.z + 2.1, 9);
  expect(span(by('floor'))).toEqual([0.6, 0.01, 0.6]); expect(span(by('foot'))).toEqual([0.3, 0.3, 0.02]);
  // a Husk east of the middle reads the east wall; a side asked for is read whatever the Husk's
  const east = huskRegions(eye, { x: 0.5, z: -11.8 }).find((r) => r.name === 'wall')!;
  expect((east.min[0] + east.max[0]) / 2).toBeCloseTo(WALL_FACE, 9);
  const asked = huskRegions(eye, at, '', 1).filter((r) => /^wall/.test(r.name));
  for (const r of asked) expect((r.min[0] + r.max[0]) / 2).toBeCloseTo(WALL_FACE, 9);
  // the three exhibits' 20 m Husk reads the east face: the west one level with it is behind the 10 m Husk
  const wall20 = threetoday.regions!.find((r) => r.name === 'wall20')!;
  expect((wall20.min[0] + wall20.max[0]) / 2).toBeCloseTo(WALL_FACE, 9);
  const wall10 = threetoday.regions!.find((r) => r.name === 'wall10')!;
  expect((wall10.min[0] + wall10.max[0]) / 2).toBeCloseTo(-WALL_FACE, 9);
  // the person and the hide spot (figureRegions' last two): PEOPLE_AT[0]'s torso, the hide spot's face on its wall
  const [person, hide] = figureRegions().slice(-2);
  expect(person.min).toEqual([PEOPLE_AT[0].x - 0.15, 0.9, CORRIDOR_EYE[2] - PEOPLE_AT[0].down - 0.01]);
  const hc = cellCenter(HIDE.cell);
  expect((hide.min[0] + hide.max[0]) / 2).toBeCloseTo(hc.x + WALL_FACE, 9); // its east face
  expect([hide.min[1], hide.max[1], hide.min[2], hide.max[2]].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0.3, 1.6, hc.z - 0.6, hc.z + 0.6]);
});

// ---- the stands ------------------------------------------------------------------------------------------------------

test('standHusks holds each figure still: core EXHIBIT_PULSE × rise, clock EXHIBIT_CLOCK; one light each, as the pool\'s', () => {
  const eye: V3 = [0.2, 1.7, 2], at: Stand[] = [{ x: -0.4, z: -6 }, { x: 0.5, z: -9, extra: 0.3, rise: 0.25 }];
  const root = new THREE.Group(), herd: HuskHerd = standHusks(root, eye, at);
  expect(herd.root.parent).toBe(root); expect(herd.capacity).toBe(2);
  root.updateMatrixWorld();
  expect(herd.count).toBe(2);
  at.forEach((st, i) => {
    const s = slot(herd.root, i), rise = st.rise ?? 1, idle = idleLayer(EXHIBIT_CLOCK, idlePhase(i), {} as Idle);
    expect(s.x).toBeCloseTo(st.x, 5); expect(s.z).toBeCloseTo(st.z, 5); expect(s.y).toBeCloseTo((rise - 1) * BURY, 5);
    expect(wrap(s.yaw - facing(eye, st.x, st.z, st.extra))).toBeCloseTo(0, 6);
    expect(s.core).toBeCloseTo(EXHIBIT_PULSE * rise, 6);
    // arms 0: the rig's swing is the idle layer's alone, at the exhibit's clock
    expect(s.limb).toEqual(Array.from(new Float32Array([idle.armL, idle.armR, SPLAY + idle.splay, idle.headX])));
    expect(s.lean[3]).toBeCloseTo(EXHIBIT_CLOCK, 6);
  });
  expectPoolLights(lightsIn(root), eye, at);
  disposeObjects(root);
});

test('standToday stands today\'s figures at the same stands, sunk as the pool\'s, with the same lights', () => {
  const eye: V3 = [0.2, 1.7, 2], at: Stand[] = [{ x: -0.4, z: -6 }, { x: 0.5, z: -9, extra: 0.3, rise: 0.25 }];
  const root = new THREE.Group(), figs = standToday(root, eye, at);
  expect(figs).toHaveLength(2);
  figs.forEach((f, i) => {
    expect(f).toBeInstanceOf(HuskMesh); expect(f.parent).toBe(root);
    expect([f.position.x, f.position.y, f.position.z]).toEqual([at[i].x, 0, at[i].z]);
    expect(f.rotation.y).toBe(facing(eye, at[i].x, at[i].z, at[i].extra));
    expect((f as HuskMesh).body.position.y).toBeCloseTo(((at[i].rise ?? 1) - 1) * BURY, 9);
  });
  expectPoolLights(lightsIn(root), eye, at);
  disposeObjects(root);
});

test('standHusks\' source is made once: two scene.updateMatrixWorld() calls leave the same slots', () => {
  const scene = new THREE.Scene(), herd = standHusks(scene, CORRIDOR_EYE, THREE_AT);
  const source = (herd as unknown as { figures: () => readonly unknown[] }).figures;
  expect(source()).toBe(source()); // the same array, built once
  scene.updateMatrixWorld();
  const first = [0, 1, 2].map((i) => slot(herd.root, i));
  const stone = stoneOf(herd.root), version = stone.instanceMatrix.version;
  scene.updateMatrixWorld();
  expect([0, 1, 2].map((i) => slot(herd.root, i))).toEqual(first);
  expect(herd.count).toBe(3);
  expect(stone.instanceMatrix.version).toBe(version + 1); // re-marked, the same values: the sync is idempotent (H15)
  disposeObjects(scene);
});

test('the Husk exhibits ask the session for the Husk sets, so the page waits for them as for every set', () => {
  const root = build(huskcorridor), h = herdIn(root);
  const stone = stoneOf(h).material as THREE.MeshStandardMaterial;
  expect(stone.map).toBeTruthy(); // the set's stand-in until painted, never none
  expect(stone.customProgramCacheKey()).toBe('husk:stone');
  disposeObjects(root);
});

test('the lineup\'s person joins when the kit is in: settled() waits for it, and a failed load says so and still settles', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const root = build(husklineup);
  const before = root.children.length;
  await husklineup.settled!();
  // the kit as the game and bodies.ts fetch it: the whole file's bodies (loadKit refuses a list that is not the file's)
  expect(vi.mocked(loadKit)).toHaveBeenCalledTimes(1);
  expect(vi.mocked(loadKit).mock.calls[0].slice(0, 2)).toEqual([KIT_URL, BODY_IDS]);
  expect(errors).toHaveBeenCalled();
  expect(root.children.length).toBe(before); // nothing joined: the kit could not be fetched in Node
  disposeObjects(root);
});

test('a person stands facing the eye as the mockup\'s does: the model faces +z, turned by facing + π', () => {
  // standPerson turns the model (built facing +z) by figureYaw(−facing), which is facing + π: its +z toward the eye
  const eye: V3 = [0, 1.45, -0.9], x = -0.62, z = -6.1;
  const turn = facing(eye, x, z) + Math.PI;
  const ahead = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn);
  expect(ahead.dot(new THREE.Vector3(eye[0] - x, 0, eye[2] - z).normalize())).toBeCloseTo(1, 9);
  expect(wrap(turn - Math.atan2(eye[0] - x, eye[2] - z))).toBeCloseTo(0, 9); // the mockup's person: atan2(eye.x − x, eye.z − z)
});

test('buildFigures stands its Husk where placeHusk is told: HUSK_AT down the corridor', () => {
  const seen: Stand[] = [];
  const root = buildFigures((r, at) => { seen.push(at); expect(r.name).toBe('mazeCorridor'); });
  expect(seen).toEqual([{ x: HUSK_AT.x, z: CORRIDOR_EYE[2] - HUSK_AT.down }]);
  expect(root.getObjectByName('husk')).toBeUndefined();
  expect(root.getObjectByName('person8')).toBeDefined();
  disposeObjects(root);
});

test('the figures exhibits\' eye is the corridor view\'s', () => {
  const d = new THREE.Vector3(...figurestoday.target).sub(new THREE.Vector3(...figurestoday.eye)).normalize();
  expect(Math.atan2(-d.x, -d.z)).toBeCloseTo(CORRIDOR_YAW, 6); expect(Math.asin(d.y)).toBeCloseTo(CORRIDOR_PITCH, 6);
});

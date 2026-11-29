import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import { YARD_CENTRE } from '../../src/core/grid';
import { newHusk, type Husk } from '../../src/core/husk';
import { HUSK_POOL } from '../../src/game/nightFlow';
import {
  CATCH_LAG, CLOSE_RANGE, CORE_LIGHT, CORE_RANGE, HuskMesh, HuskPool, LIGHT_STEP, MAX_LAG, SINK_SECONDS, animateHusk, buildHuskMesh,
  lagLimit, lightStep, nearestLit, nearestLitInto,
} from '../../src/render/husk';
import { HERD_NAME, HuskHerd, type HerdFigure } from '../../src/render/husk/herd';
import { HUSK_ATTRS, huskMaterials } from '../../src/render/husk/materials';
import { BURY, CORE_AT, HUSK_H, LIGHT_AT } from '../../src/render/husk/pure/frame';
import { huskShape } from '../../src/render/husk/shape';
import { disposeObjects } from '../../src/render/scene';
import { HIGH, drawCost, tell } from './drawCost';

afterEach(() => vi.restoreAllMocks());

/** The box round geometries, as they stand in their own frame. */
const box = (...geos: THREE.BufferGeometry[]) => {
  const b = new THREE.Box3();
  for (const g of geos) {
    g.computeBoundingBox();
    b.union(g.boundingBox!);
  }
  return b;
};

/** Every point light under `o`. */
const pointLights = (o: THREE.Object3D) => {
  const out: THREE.PointLight[] = [];
  o.traverse((c) => { if ((c as THREE.PointLight).isPointLight) out.push(c as THREE.PointLight); });
  return out;
};

// ---- the pool's herd, as the tests read it --------------------------------------------------------------------------

const PARTS = ['stone', 'root', 'core', 'halo'] as const;

/** The pool's herd under `parent` (or the herd's root itself): its root, its four meshes, and its count, read off them all. */
function herdOf(parent: THREE.Object3D) {
  const root = parent.getObjectByName(HERD_NAME);
  expect(root, 'a herd').toBeDefined();
  const meshes = PARTS.map((p) => root!.getObjectByName(`${HERD_NAME}:${p}`) as THREE.InstancedMesh);
  return {
    root: root!, meshes,
    /** Every mesh's count, which the herd keeps equal. */
    get count(): number {
      for (const m of meshes) expect(m.count).toBe(meshes[0].count);
      return meshes[0].count;
    },
  };
}
type Herd = ReturnType<typeof herdOf>;

/** The four attributes the herd writes: the one instance matrix and the rig's. */
const uploads = (h: Herd): Record<string, THREE.BufferAttribute> => {
  const g = h.meshes[0].geometry;
  return {
    instanceMatrix: h.meshes[0].instanceMatrix, aLimb: g.getAttribute(HUSK_ATTRS.limb) as THREE.BufferAttribute,
    aLean: g.getAttribute(HUSK_ATTRS.lean) as THREE.BufferAttribute, aCore: g.getAttribute(HUSK_ATTRS.core) as THREE.BufferAttribute,
  };
};
const versions = (h: Herd): Record<string, number> =>
  Object.fromEntries(Object.entries(uploads(h)).map(([k, a]) => [k, a.version]));

/** Slot `i` as the herd wrote it: its matrix, aLimb, aLean and aCore, one after the other. */
function slot(h: Herd, i: number): number[] {
  const u = uploads(h), take = (a: THREE.BufferAttribute, n: number): number[] => Array.from((a.array as Float32Array).subarray(i * n, (i + 1) * n));
  return [...take(u.instanceMatrix, 16), ...take(u.aLimb, 4), ...take(u.aLean, 4), ...take(u.aCore, 1)];
}

/** What the slot of figure `f`, the `i`th of the pool's figures (which fixes its idle phase), holds: a herd of its own writes it. */
function slotOf(f: HerdFigure, i: number): number[] {
  const hidden = { ...f, shown: false };
  const list: HerdFigure[] = [...Array.from({ length: i }, () => hidden), f];
  const ref = new HuskHerd(1, () => list);
  ref.sync(list);
  const out = slot(herdOf(ref.root), 0);
  ref.dispose();
  return out;
}

/** Whether a lit light stands where `m`'s light would. */
const lightOn = (parent: THREE.Object3D, m: HuskMesh): boolean => {
  const at = m.lightPosition(new THREE.Vector3());
  return pointLights(parent).some((l) => l.intensity > 0 && l.position.distanceTo(at) < 1e-9);
};

const expectClose = (got: readonly number[], want: readonly number[], tol: number): void => {
  expect(got).toHaveLength(want.length);
  got.forEach((v, k) => expect(Math.abs(v - want[k]), `[${k}] ${v} against ${want[k]}`).toBeLessThanOrEqual(tol));
};

/** A Husk of its own at (x, z), facing `heading`. */
const husk = (x = 0, z = 0, heading = 0): Husk => Object.assign(newHusk(0, YARD_CENTRE), { x, z, heading });

/** `n` figures taken from `pool`, each risen at its own spot east of the origin (3 m apart) and settled on its Husk. */
function outOf(pool: HuskPool, n: number): HuskMesh[] {
  return Array.from({ length: n }, (_, i) => {
    const g = pool.acquire()!, h = husk(3 * (i + 1), 0, (i * Math.PI) / 5);
    g.emerge(h);
    for (let k = 0; k < 40; k++) animateHusk(g, h, 0.1); // fully out, settled on its Husk
    return g;
  });
}

// ---- the figure ---------------------------------------------------------------------------------------------------------

test('the figure is 2.6 m tall and under 1.2 m wide', () => {
  // now read from the herd's shape, which every Husk is drawn with
  const b = box(huskShape().stone, huskShape().root);
  expect(b.max.y).toBeCloseTo(2.6, 1);
  expect(b.max.x - b.min.x).toBeLessThan(1.2); // thin (its roots creep 1.7 cm into the floor: shape.test.ts holds its bounds)
});

test('a figure owns no light and no mesh: the pool\'s herd draws it', () => {
  const g = buildHuskMesh();
  expect(g.getObjectsByProperty('isMesh', true)).toEqual([]);
  expect(g.getObjectsByProperty('isLight', true)).toEqual([]);
  expect(g.name).toBe('husk');
  // its body's children in today's order: torso, core, the left arm's pivot and the right one
  expect(g.body.children).toHaveLength(4);
  expect(g.body.children[1].position.toArray()).toEqual([...CORE_AT]);
  expect(g.body.children[2].position.toArray()).toEqual([-0.26, 1.97, 0]);
  expect(g.body.children[3].position.toArray()).toEqual([0.26, 1.97, 0]);
});

test('today\'s figure builders are gone from husk.ts: no props import, no strand, knot, body or arm geometry, no shared parts or their colours', () => {
  const src = readFileSync(new URL('../../src/render/husk.ts', import.meta.url), 'utf8');
  expect(src).not.toMatch(/from '\.\/props'/);
  for (const name of ['strand', 'knot', 'bodyGeometry', 'armGeometry', 'sharedParts', 'Shared', 'STONE', 'STONE_DARK', 'ROOT', 'ROOT_DARK']) {
    expect(src, name).not.toMatch(new RegExp(`\\b(?:function|interface|const|let)\\s+${name}\\b`));
  }
  expect(src).not.toMatch(/\bconst CORE_AT\b/); // the core's pivot reads frame.ts's CORE_AT
  expect(src).not.toMatch(/emissiveIntensity/); // today's core material went with them (glow.test.ts's walk reads its absence)
});

test('a figure is a HerdFigure: shown, x, z, yaw, bodyY, arms, core and clock read its state', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const m = buildHuskMesh(), f: HerdFigure = m, h = husk(3, -2, 0.4);
  m.emerge(h);
  expect(f.bodyY).toBeCloseTo(-BURY, 9); // underground, as it starts
  for (let i = 0; i < 30; i++) animateHusk(m, h, 1 / 30);
  expect(f.shown).toBe(true);
  expect([f.x, f.z, f.yaw, f.bodyY]).toEqual([m.position.x, m.position.z, m.rotation.y, m.body.position.y]);
  expect([f.armL, f.armR]).toEqual([m.body.children[2].rotation.x, m.body.children[3].rotation.x]);
  expect(f.armL).not.toBe(0);
  expect(f.core).toBeCloseTo(m.lightLevel / CORE_LIGHT, 12);
  expect(f.core).toBeGreaterThan(0); expect(f.core).toBeLessThanOrEqual(1);
  const c = f.clock;
  animateHusk(m, h, 0.25);
  expect(f.clock).toBeCloseTo(c + 0.25, 12); // its pulse's clock
  m.body.visible = false;
  expect([f.shown, f.core]).toEqual([false, 0]);
  m.body.visible = true;
  m.visible = false;
  expect(f.shown).toBe(false);
});

// ---- the pool's lights ------------------------------------------------------------------------------------------------

test('the pooled Husk lights: HUSKS.lights of them, small, never casting shadows, however big the pool', () => {
  expect(CONFIG.HUSKS.lights).toBe(6);
  for (const size of [1, 10, HUSK_POOL]) {
    const scene = new THREE.Scene();
    scene.add(new THREE.PointLight(0xffffff, 1, 10)); // the scene's own light, as the lantern is
    const pool = new HuskPool(scene, size);
    const lights = pointLights(scene);
    expect(lights).toHaveLength(CONFIG.HUSKS.lights + 1);
    for (const l of lights.slice(1)) {
      expect(l.distance).toBe(CORE_RANGE);
      expect(l.castShadow).toBe(false);
      expect(l.intensity).toBe(0);
    }
    pool.dispose();
  }
});

test('a pool makes the lights it is given (the run\'s huskLights): Low\'s 3 go to the 3 nearest; never under 1 or over HUSKS.lights', () => {
  const scene = new THREE.Scene();
  const pool = new HuskPool(scene, 10, 3);
  const figs = outOf(pool, 10);
  const lights = pointLights(scene);
  expect(lights).toHaveLength(3);
  expect(lights.every((l) => l.name === 'huskLight' && l.distance === CORE_RANGE && !l.castShadow)).toBe(true);
  pool.updateLights({ x: 0, z: 0 });
  scene.updateMatrixWorld(); // the render's sync places them
  const at = new THREE.Vector3();
  [0, 1, 2].forEach((f, i) => expect(lights[i].position).toEqual(figs[f].lightPosition(at))); // the row's nearest three
  expect(lights.every((l) => l.intensity > 0)).toBe(true);
  pool.dispose();
  for (const [asked, made] of [[0, 1], [-2, 1], [2.5, 2], [CONFIG.HUSKS.lights + 4, CONFIG.HUSKS.lights]] as const) {
    const s = new THREE.Scene();
    const p = new HuskPool(s, 2, asked);
    expect(pointLights(s), `asked ${asked}`).toHaveLength(made);
    p.dispose();
  }
});

test('nearestLit: the n lit figures nearest the player, nearest first, the earlier on a tie', () => {
  const at = (x: number, lit = true) => ({ x, z: 0, lit });
  const figs = [at(9), at(-2), at(5, false), at(3), at(2), at(-9), at(1, false), at(4)];
  expect(nearestLit(figs, { x: 0, z: 0 }, 3)).toEqual([1, 4, 3]); // -2 and 2 tie: index 1 first
  expect(nearestLit(figs, { x: 0, z: 0 }, 6)).toEqual([1, 4, 3, 7, 0, 5]);
  expect(nearestLit(figs, { x: 0, z: 0 }, 20)).toEqual([1, 4, 3, 7, 0, 5]); // only the lit ones
  expect(nearestLit(figs, { x: 10, z: 0 }, 2)).toEqual([0, 7]);
  expect(nearestLit([], { x: 0, z: 0 }, 6)).toEqual([]);
  expect(nearestLit(figs, { x: 0, z: 0 }, 0)).toEqual([]);
});

test('nearestLitInto writes nearestLit\'s list into an array of its owner\'s and returns its count: the same array every call', () => {
  const at = (x: number, lit = true) => ({ x, z: 0, lit });
  const figs = [at(9), at(-2), at(5, false), at(3), at(2), at(-9), at(1, false), at(4)];
  const out = [7, 7, 7, 7, 7, 7];
  for (const [p, n] of [[0, 3], [0, 6], [10, 2], [0, 0], [-3, 6]] as const) {
    const count = nearestLitInto(figs, { x: p, z: 0 }, n, out);
    expect(out.slice(0, count), `from ${p}, ${n}`).toEqual(nearestLit(figs, { x: p, z: 0 }, n));
    expect(out).toHaveLength(6); // written in place, never grown or cut
  }
  expect(nearestLitInto([], { x: 0, z: 0 }, 6, out)).toBe(0);
});

test('a pool light pulses in LIGHT_STEPs, so on most frames it is unchanged and three uploads nothing for it; never dark while its figure glows', () => {
  expect(LIGHT_STEP).toBe(CORE_LIGHT / 48);
  expect(lightStep(0)).toBe(0);
  expect(lightStep(1e-9)).toBe(LIGHT_STEP); // a figure glowing at all has a light
  expect(lightStep(CORE_LIGHT)).toBe(CORE_LIGHT);
  for (let level = 0.001; level <= CORE_LIGHT; level += 0.0137) {
    const s = lightStep(level);
    expect(Number.isInteger(Math.round(s / LIGHT_STEP * 1e9) / 1e9), `${level}`).toBe(true);
    expect(Math.abs(s - level), `${level}`).toBeLessThanOrEqual(Math.max(LIGHT_STEP / 2, LIGHT_STEP - level) + 1e-12);
  }

  const { scene, pool, figs, lights } = standingPool(10);
  const hs = figs.map((g) => husk(g.position.x, g.position.z, -g.rotation.y));
  let moved = 0, changed = 0;
  let before = lights.map((l) => l.intensity);
  for (let f = 0; f < 180; f++) {
    figs.forEach((g, i) => animateHusk(g, hs[i], 1 / 60));
    pool.updateLights({ x: 0, z: 0 });
    scene.updateMatrixWorld();
    const now = lights.map((l) => l.intensity);
    for (let k = 0; k < lights.length; k++) {
      if (now[k] !== before[k]) changed++;
      if (now[k] > 0) moved++;
    }
    before = now;
  }
  expect(moved).toBe(180 * lights.length); // every light lit the whole time, its figure's pulse moving every frame
  expect(changed / moved).toBeLessThan(0.5); // before the steps: every light, every frame
});

/** A pool of `n` figures standing in a row east of the origin, every 3 m, fully out of the ground. */
const standingPool = (n: number) => {
  const scene = new THREE.Scene();
  const pool = new HuskPool(scene, n);
  const figs = outOf(pool, n);
  return { scene, pool, figs, lights: pointLights(scene) };
};

test('the lights go to the nearest shown figures, where each figure\'s light sat, as bright as its glow', () => {
  const { scene, pool, figs, lights } = standingPool(10);
  figs[1].body.visible = false; // frozen out of range: hidden, so never lit
  pool.updateLights({ x: 0, z: 0 });
  scene.updateMatrixWorld(); // the render's sync places them
  const lit = [0, 2, 3, 4, 5, 6];
  const at = new THREE.Vector3();
  lit.forEach((f, i) => {
    const g = figs[f];
    expect(g.lightLevel).toBeGreaterThan(0);
    expect(lights[i].intensity).toBe(lightStep(g.lightLevel));
    expect(lights[i].position).toEqual(g.lightPosition(at));
    // Above and ahead of the head: 0.7 m out along the way it faces, 2.5 m up once standing.
    const heading = -g.rotation.y;
    expect(lights[i].position.x).toBeCloseTo(g.position.x + 0.7 * Math.sin(heading));
    expect(lights[i].position.z).toBeCloseTo(g.position.z - 0.7 * Math.cos(heading));
    expect(lights[i].position.y).toBeCloseTo(2.5);
  });
  expect(figs[1].lightLevel).toBe(0);
  expect(lights.every((l) => l.intensity <= CORE_LIGHT)).toBe(true);

  // With fewer figures out than lights, the spare lights are dark; with none out, all of them.
  for (const g of figs.slice(3)) pool.release(g);
  expect(lights.filter((l) => l.intensity > 0)).toHaveLength(2); // a figure's light goes dark the moment it is released
  pool.updateLights({ x: 0, z: 0 });
  scene.updateMatrixWorld();
  expect(lights.filter((l) => l.intensity > 0)).toHaveLength(2);
  for (const g of figs.slice(0, 3)) pool.release(g);
  pool.updateLights({ x: 0, z: 0 });
  scene.updateMatrixWorld();
  expect(lights.every((l) => l.intensity === 0)).toBe(true);
});

test('a light follows its figure out of the ground', () => {
  const { scene, pool, figs, lights } = standingPool(1);
  const h = newHusk(0, YARD_CENTRE);
  figs[0].emerge(h);
  animateHusk(figs[0], h, 0.5); // a quarter of the way up
  pool.updateLights({ x: 0, z: 0 });
  scene.updateMatrixWorld();
  expect(lights[0].position.y).toBeLessThan(2.5 - 1);
  expect(lights[0].intensity).toBeLessThan(CORE_LIGHT * 0.5);
  expect(lights[0].intensity).toBeGreaterThan(0);
});

test('one pack a drawn frame: updateLights only records the player; the render\'s own sync packs the herd and places the lights, once', () => {
  const { scene, pool, figs, lights } = standingPool(4);
  const sync = vi.spyOn((pool as unknown as { herd: HuskHerd }).herd, 'sync');
  pool.updateLights({ x: 0, z: 0 }); // NightFlow, after the figures animate
  expect(sync).not.toHaveBeenCalled();
  expect(lights.every((l) => l.intensity === 0)).toBe(true); // nothing placed yet: nothing reads them before the render
  scene.updateMatrixWorld(); // the render
  expect(sync).toHaveBeenCalledTimes(1);
  expect(lightOn(scene, figs[0])).toBe(true);
  pool.updateLights({ x: 0, z: 0 });
  scene.updateMatrixWorld(); // the next drawn frame: one more
  expect(sync).toHaveBeenCalledTimes(2);
  pool.dispose();
});

test('placeLights allocates nothing: the nearest-lit list is one array, the same across frames, and the lights\' path makes no array, object, closure or string', () => {
  const { scene, pool } = standingPool(8);
  const held = (): number[] => (pool as unknown as { lit: number[] }).lit;
  const lit = held();
  expect(lit).toHaveLength(CONFIG.HUSKS.lights);
  for (let f = 0; f < 3; f++) {
    pool.updateLights({ x: f, z: 0 });
    scene.updateMatrixWorld();
    expect(held()).toBe(lit);
  }
  expect(Array.from(lit)).toEqual(nearestLit((pool as unknown as { spots: { x: number; z: number; lit: boolean }[] }).spots, { x: 2, z: 0 }, CONFIG.HUSKS.lights));
  const src = readFileSync(new URL('../../src/render/husk.ts', import.meta.url), 'utf8');
  const parts = [...src.matchAll(/\/\/ ---- the lights' update path([\s\S]*?)\/\/ ---- end of the lights' update path/g)].map((m) => m[1]);
  expect(parts).toHaveLength(2); // nearestLitInto's, and the pool's placeLights
  const code = parts.join('\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  for (const name of ['nearestLitInto(', 'groundDistSq(', 'placeLights(']) expect(code, name).toContain(name);
  expect(code).not.toMatch(/\bnew\s|=>|\bfunction\s*\(|\bArray\s*[.(]|\.(?:slice|map|filter|concat|from|assign|push|splice|reduce|forEach|bind|pop)\(|\.\.\.|\bObject\.|`|Math\.hypot\(/);
  expect(code).not.toMatch(/\breturn\s*[[{]/);
  expect(code).not.toMatch(/[=(,:?]\s*\[/);
  expect(code).not.toMatch(/[=(,:?]\s*\{/);
  pool.dispose();
});

// ---- the pool's herd --------------------------------------------------------------------------------------------------

test('the pool\'s herd draws exactly the shown figures after updateLights (Review Focus 1)', () => {
  const parent = new THREE.Group(), pool = new HuskPool(parent, 5), [a, b] = outOf(pool, 2);
  b.body.visible = false; // b frozen
  pool.updateLights({ x: 0, z: 0 });
  parent.updateMatrixWorld(); // the render's sync
  const h = herdOf(parent);
  expect(h.count).toBe(1);
  expect(slot(h, 0)).toEqual(slotOf(a, 0));
  pool.release(a);
  expect(h.count).toBe(0); // at once, not at the next updateLights
  b.body.visible = true; // b shown again, taken and given back in one frame: drawn, in slot 0
  pool.revealAll(false);
  expect(h.count).toBe(1);
  expect(slot(h, 0)).toEqual(slotOf(b, 1));
  pool.dispose();
});

test('zero-frame lag: hideHusk after updateLights is out of the herd and out of its light on that render (H15)', () => {
  // The pool's figures, lights and herd built in the game's own order: NightFlow hands HuskPool the scene, and husk.ts
  // parents them there. A light walked before the herd's root, and not refreshed by the sync, would fail the last check.
  const scene = new THREE.Scene(), pool = new HuskPool(scene, 5), [a, b] = outOf(pool, 2);
  pool.updateLights({ x: 0, z: 0 });
  scene.updateMatrixWorld(); // the frame's render
  expect(lightOn(scene, a)).toBe(true); expect(lightOn(scene, b)).toBe(true);
  const h = herdOf(scene), v = versions(h);
  a.body.visible = false; // story.ts's hideHusk, after the step
  scene.updateMatrixWorld(); // what render() does before projectObject uploads
  expect(h.count).toBe(1);
  expect(slot(h, 0)).toEqual(slotOf(b, 1)); // b's matrix and attributes in slot 0: no stale slot
  for (const k of Object.keys(v)) expect(versions(h)[k], k).toBeGreaterThan(v[k]);
  expect(lightOn(scene, a)).toBe(false); // a's light is off, or on b
  expect(lightOn(scene, b)).toBe(true);
  for (const l of pointLights(scene)) {
    expectClose(new THREE.Vector3().setFromMatrixPosition(l.matrixWorld).toArray(), l.position.toArray(), 1e-9);
  }
  pool.dispose();
});

test('the sync is idempotent: two scene.updateMatrixWorld() calls in one frame give the same arrays, the same count and the same lights', () => {
  // the shots tool and compile call it too
  const { scene, pool, figs } = standingPool(4);
  figs[2].body.visible = false;
  pool.updateLights({ x: 1, z: 0 });
  const h = herdOf(scene);
  const take = () => ({
    count: h.count, slots: [0, 1, 2].map((i) => slot(h, i)),
    lights: pointLights(scene).map((l) => [l.intensity, ...l.position.toArray(), ...l.matrixWorld.elements]),
  });
  scene.updateMatrixWorld();
  const first = take();
  expect(first.count).toBe(3);
  scene.updateMatrixWorld();
  expect(take()).toEqual(first);
  pool.dispose();
});

test('revealAll(true) puts every figure in the herd for the compile; revealAll(false) the shown ones again (Review Focus 4)', () => {
  const scene = new THREE.Scene(), pool = new HuskPool(scene, 5);
  outOf(pool, 2);
  pool.updateLights({ x: 0, z: 0 });
  scene.updateMatrixWorld();
  const h = herdOf(scene);
  expect(h.count).toBe(2);
  pool.revealAll(true); // nightFlow's warmUp, before renderer.compile: no scene walk needed
  expect(h.count).toBe(5);
  scene.updateMatrixWorld(); // compile's own walk keeps them all, and never more than its slots
  expect(h.count).toBe(5);
  expect(h.meshes[0].instanceMatrix.count).toBe(5);
  pool.revealAll(false);
  expect(h.count).toBe(2);
  pool.dispose();
});

test('the herd\'s core stands where the pool\'s light expects: lightPosition minus the core\'s instance is LIGHT_AT − CORE_AT, turned with the figure', () => {
  const { scene, pool, figs } = standingPool(3);
  pool.updateLights({ x: 0, z: 0 });
  scene.updateMatrixWorld();
  const h = herdOf(scene), core = huskShape().core;
  core.computeBoundingSphere();
  expectClose(core.boundingSphere!.center.toArray(), [...CORE_AT], 1e-6);
  const offset = new THREE.Vector3(LIGHT_AT[0] - CORE_AT[0], LIGHT_AT[1] - CORE_AT[1], LIGHT_AT[2] - CORE_AT[2]);
  figs.forEach((g, i) => {
    const m = new THREE.Matrix4().fromArray(h.meshes[2].instanceMatrix.array, i * 16);
    const at = core.boundingSphere!.center.clone().applyMatrix4(m), light = g.lightPosition(new THREE.Vector3());
    const want = offset.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), g.rotation.y);
    expectClose(light.sub(at).toArray(), want.toArray(), 1e-5);
    if (i > 0) expect(Math.abs(g.rotation.y)).toBeGreaterThan(0.1); // turned, but the first
  });
  pool.dispose();
});

test('two pools share the session\'s shape and materials, each with its own herd', () => {
  const [s1, s2] = [new THREE.Scene(), new THREE.Scene()], [p1, p2] = [new HuskPool(s1, 2), new HuskPool(s2, 3)];
  const [h1, h2] = [herdOf(s1), herdOf(s2)], m = huskMaterials(), shape = huskShape();
  PARTS.forEach((part, k) => {
    const [a, b] = [h1.meshes[k], h2.meshes[k]];
    expect(a.material).toBe(b.material);
    expect(a.geometry.index).toBe(shape[part].index);
    expect(b.geometry.getAttribute('position')).toBe(shape[part].getAttribute('position'));
    expect(a.geometry).not.toBe(b.geometry);
  });
  expect(h1.meshes.map((x) => x.material)).toEqual([m.stone, m.root, m.core, m.halo]);
  expect(h1.meshes[0].instanceMatrix).not.toBe(h2.meshes[0].instanceMatrix);
  expect([h1.meshes[0].instanceMatrix.count, h2.meshes[0].instanceMatrix.count]).toEqual([2, 3]); // the pool's size each
  // Disposed together: neither is drawn by a renderer here (ledger 82: two herds drawn at once go together).
  p1.dispose();
  p2.dispose();
});

// ---- the pool's end, and the next run ------------------------------------------------------------------------------------

/** The session's Husk materials, and every texture they hold, by property or by uniform. */
function sessionHusk(): (THREE.Material | THREE.Texture)[] {
  const m = huskMaterials(), mats = [m.stone, m.root, m.core, m.halo, m.depth];
  const maps = new Set<THREE.Texture>();
  for (const x of mats) {
    for (const v of Object.values(x)) if (v instanceof THREE.Texture) maps.add(v);
    const u = (x as THREE.ShaderMaterial).uniforms;
    if (u) for (const { value } of Object.values(u)) if (value instanceof THREE.Texture) maps.add(value);
  }
  expect(maps.size).toBeGreaterThan(0);
  return [...mats, ...maps];
}

/** Listens for a dispose event on each of `xs`; returns the ones heard and a stop. */
function hearDispose(xs: readonly THREE.EventDispatcher<{ dispose: object }>[]): { heard: unknown[]; stop: () => void } {
  const heard: unknown[] = [], off: (() => void)[] = [];
  for (const x of xs) {
    const f = (): void => void heard.push(x);
    x.addEventListener('dispose', f);
    off.push(() => x.removeEventListener('dispose', f));
  }
  return { heard, stop: () => off.forEach((o) => o()) };
}

test('the pool frees its herd: out of the scene, then its own buffers; the session\'s Husk materials and their maps get no dispose call', () => {
  const scene = new THREE.Scene(), pool = new HuskPool(scene, 4);
  outOf(pool, 2);
  pool.updateLights({ x: 0, z: 0 });
  scene.updateMatrixWorld();
  const h = herdOf(scene), shape = huskShape(), own = h.meshes.map((x) => x.geometry);
  const ears = hearDispose(sessionHusk());
  pool.dispose();
  expect(h.root.parent).toBeNull();
  own.forEach((g, k) => {
    expect(g.index, PARTS[k]).toBeNull(); // the shape's index let go of before the geometry's own dispose
    expect(Object.values(g.attributes).filter((a) => Object.values(shape[PARTS[k]].attributes).includes(a))).toEqual([]);
  });
  disposeObjects(scene); // the run's end on what is left: the figures and the lights
  expect(ears.heard).toEqual([]);
  expect(() => pool.dispose()).not.toThrow(); // a second call does nothing
  expect(ears.heard).toEqual([]);
  ears.stop();
  // A pool freed before any Husk came out.
  const idle = new HuskPool(new THREE.Scene(), 3);
  expect(() => { idle.dispose(); idle.dispose(); }).not.toThrow();
});

test('a second run after the first went with its scene (disposeObjects, the herd still in it: S6) builds, syncs and draws on the session\'s shape and materials', () => {
  // The interim path, until NightFlow frees its pool before the scene goes: a run's end frees the GPU copies of the
  // session's Husk materials, their maps and the shape's buffers (stage 2's ruling S6), and the next run uploads and
  // compiles them again. No stale buffer can be drawn: ledger 82's hazard needs two herds drawn at once, sharing the
  // shape, one freed while the other is still drawn. Runs come one after the other, so the first herd is never drawn
  // again, and the second's geometries are new objects (new vertex array state) over the same shape attributes, which
  // three uploads afresh at their first draw after the free.
  const shape = huskShape(), m = huskMaterials();
  const first = new THREE.Scene(), p1 = new HuskPool(first, 4);
  outOf(p1, 2);
  p1.updateLights({ x: 0, z: 0 });
  first.updateMatrixWorld();
  const h1 = herdOf(first);
  const ears = hearDispose([m.stone]);
  disposeObjects(first); // the run's end before the wiring: the herd is still in the scene
  expect(ears.heard).toEqual([m.stone]); // its GPU copy freed: recompiled and re-uploaded at the next run's compileAll
  ears.stop();
  const second = new THREE.Scene(), p2 = new HuskPool(second, 4), figs = outOf(p2, 3);
  p2.updateLights({ x: 0, z: 0 });
  expect(() => second.updateMatrixWorld()).not.toThrow();
  const h2 = herdOf(second);
  expect(h2.count).toBe(3);
  figs.forEach((f, i) => expect(slot(h2, i)).toEqual(slotOf(f, i)));
  tell(h2.root, HIGH);
  expect(drawCost(h2.root)).toEqual({ draws: 4, casting: 2, triangles: 3 * 7688 });
  // The session's materials and shape, still whole: the same objects, holding the same vertices.
  expect(h2.meshes.map((x) => x.material)).toEqual([m.stone, m.root, m.core, m.halo]);
  PARTS.forEach((part, k) => {
    expect(h2.meshes[k].geometry.getAttribute('position')).toBe(shape[part].getAttribute('position'));
    expect(shape[part].getAttribute('position').count).toBeGreaterThan(0);
    expect(h2.meshes[k].geometry).not.toBe(h1.meshes[k].geometry);
  });
  expect(h2.meshes[0].instanceMatrix).not.toBe(h1.meshes[0].instanceMatrix);
  p2.dispose();
});

// ---- the figure's motion ------------------------------------------------------------------------------------------------

test('the figure follows its Husk in stop-start bursts, never far behind', () => {
  const g = buildHuskMesh(), h = newHusk(0, YARD_CENTRE);
  g.emerge(h);
  const dt = 1 / 60;
  let still = 0, fast = 0;
  for (let i = 0; i < 360; i++) {
    h.x += 2.5 * dt; // patrol speed, due east
    h.heading = Math.PI / 2;
    const x0 = g.position.x;
    animateHusk(g, h, dt);
    const moved = g.position.x - x0;
    if (moved === 0) still++;
    if (moved > 2.5 * dt * 1.5) fast++;
    expect(h.x - g.position.x).toBeLessThanOrEqual(MAX_LAG + 2.5 * dt + 1e-9);
  }
  expect(still).toBeGreaterThan(60);
  expect(fast).toBeGreaterThan(30);
});

test('it rises out of the ground when it emerges and sinks back over 2 s', () => {
  // The figure's top as the herd draws it: HUSK_H above its body's sink.
  const g = buildHuskMesh(), h = newHusk(0, YARD_CENTRE), top = (): number => HUSK_H + g.bodyY;
  g.emerge(h);
  expect(top()).toBeLessThanOrEqual(0.01);
  for (let i = 0; i < 180; i++) animateHusk(g, h, 1 / 60);
  expect(top()).toBeCloseTo(2.6, 1);
  expect(g.lightLevel).toBeGreaterThan(0);
  g.sink();
  for (let t = 0; t < SINK_SECONDS - 0.1; t += 0.1) animateHusk(g, h, 0.1);
  expect(g.sunk).toBe(false);
  animateHusk(g, h, 0.2);
  expect(g.sunk).toBe(true);
  expect(top()).toBeLessThanOrEqual(0.01);
  expect(g.lightLevel).toBe(0);
});

test('the lag allowed shrinks from MAX_LAG at CLOSE_RANGE to CATCH_LAG at the catch distance', () => {
  expect(CLOSE_RANGE).toBe(4);
  expect(lagLimit(10)).toBe(MAX_LAG);
  expect(lagLimit(CLOSE_RANGE)).toBeCloseTo(MAX_LAG);
  expect(lagLimit(CONFIG.HUSK.catchDist)).toBeCloseTo(CATCH_LAG);
  expect(lagLimit(0)).toBeCloseTo(CATCH_LAG);
  expect(lagLimit(2.5)).toBeGreaterThan(CATCH_LAG);
  expect(lagLimit(2.5)).toBeLessThan(MAX_LAG);
  expect(CATCH_LAG).toBeLessThanOrEqual(0.15);
});

test('closing in at chase speed, the figure keeps up: at the catch it stands about a metre off, not 1.6', () => {
  const g = buildHuskMesh(), h = newHusk(0, YARD_CENTRE);
  g.emerge(h);
  const dt = 1 / 60;
  for (let i = 0; i < 180; i++) animateHusk(g, h, dt); // out of the ground
  const player = { x: h.x + 8, z: h.z };
  h.heading = Math.PI / 2;
  while (player.x - h.x > CONFIG.HUSK.catchDist) {
    h.x += CONFIG.HUSK.chase * dt;
    animateHusk(g, h, dt, player);
    expect(h.x - g.position.x).toBeLessThanOrEqual(lagLimit(player.x - h.x) + CONFIG.HUSK.chase * dt + 1e-9);
  }
  expect(player.x - g.position.x).toBeLessThanOrEqual(CONFIG.HUSK.catchDist + CATCH_LAG + CONFIG.HUSK.chase * dt);
});

test('the arms swing the same over the same time at any frame rate', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const armAfter = (fps: number) => {
    const g = buildHuskMesh(), h = newHusk(0, YARD_CENTRE);
    g.emerge(h);
    for (let i = 0; i < Math.round(0.1 * fps); i++) animateHusk(g, h, 1 / fps);
    return g.body.children[2].rotation.x;
  };
  const slow = armAfter(30), fast = armAfter(120);
  expect(slow).not.toBe(0);
  expect(fast).toBeCloseTo(slow, 2);
});

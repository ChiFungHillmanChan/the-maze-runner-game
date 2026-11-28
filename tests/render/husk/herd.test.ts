import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { awareIn } from '../../../src/render/gfx/aware';
import { ShadowWarm } from '../../../src/render/gfx/shadowWarm';
import { Surfaces } from '../../../src/render/gfx/surfaces';
import { HERD_NAME, HuskHerd, type HerdFigure } from '../../../src/render/husk/herd';
import { HUSK_ATTRS, HUSK_LOOK, huskMaterials } from '../../../src/render/husk/materials';
import { SPLAY, idleLayer, idlePhase, type Idle } from '../../../src/render/husk/pure/rig';
import { huskShape } from '../../../src/render/husk/shape';
import { disposeObjects } from '../../../src/render/scene';
import { HIGH, LOW, drawCost, tell } from '../drawCost';

// The herd (stage 5 Task 6): every Husk of a run in four instanced meshes, synced from the figures in its root's own
// updateMatrixWorld, which three's render() calls before projection uploads the slots (H15).

const fig = (o: Partial<HerdFigure> = {}): HerdFigure => ({ shown: true, x: 0, z: 0, yaw: 0, bodyY: 0, armL: 0, armR: 0, core: 0.82, clock: 1, ...o });
const none: HerdFigure[] = [];
const PARTS = ['stone', 'root', 'core', 'halo'] as const;
type Part = (typeof PARTS)[number];

const meshOf = (h: HuskHerd, part: Part): THREE.InstancedMesh => {
  const m = h.root.getObjectByName(`${HERD_NAME}:${part}`);
  expect(m, part).toBeInstanceOf(THREE.InstancedMesh);
  return m as THREE.InstancedMesh;
};
const attrOf = (h: HuskHerd, name: string): THREE.InstancedBufferAttribute =>
  meshOf(h, 'stone').geometry.getAttribute(name) as THREE.InstancedBufferAttribute;
const f32 = (xs: readonly number[]): number[] => Array.from(new Float32Array(xs));

function matrixAt(h: HuskHerd, i: number): THREE.Matrix4 {
  return new THREE.Matrix4().fromArray(meshOf(h, 'stone').instanceMatrix.array, i * 16);
}

/** Slot `i` as the herd wrote it: its matrix, aLimb, aLean and aCore. */
function slot(h: HuskHerd, i: number): { matrix: number[]; limb: number[]; lean: number[]; core: number } {
  const take = (a: THREE.BufferAttribute, size: number): number[] => Array.from((a.array as Float32Array).subarray(i * size, (i + 1) * size));
  return {
    matrix: take(meshOf(h, 'stone').instanceMatrix, 16), limb: take(attrOf(h, HUSK_ATTRS.limb), 4),
    lean: take(attrOf(h, HUSK_ATTRS.lean), 4), core: (attrOf(h, HUSK_ATTRS.core).array as Float32Array)[i],
  };
}

/** What the slot of figure `i` (its index among the figures, which fixes its idle phase) must hold. */
function slotOf(f: HerdFigure, i: number): ReturnType<typeof slot> {
  const idle = idleLayer(f.clock, idlePhase(i), {} as Idle);
  const m = new THREE.Matrix4().makeRotationY(f.yaw).setPosition(f.x, f.bodyY, f.z);
  return {
    matrix: f32(m.elements), limb: f32([f.armL + idle.armL, f.armR + idle.armR, SPLAY + idle.splay, idle.headX]),
    lean: f32([idle.swayX, idle.swayZ, idle.headZ, f.clock]), core: Math.fround(Math.min(1, Math.max(0, f.core))),
  };
}

const versions = (h: HuskHerd): Record<string, number> => ({
  instanceMatrix: meshOf(h, 'stone').instanceMatrix.version, aLimb: attrOf(h, HUSK_ATTRS.limb).version,
  aLean: attrOf(h, HUSK_ATTRS.lean).version, aCore: attrOf(h, HUSK_ATTRS.core).version,
});

const uploads = (h: HuskHerd): THREE.BufferAttribute[] =>
  [meshOf(h, 'stone').instanceMatrix, attrOf(h, HUSK_ATTRS.limb), attrOf(h, HUSK_ATTRS.lean), attrOf(h, HUSK_ATTRS.core)];

/** The triangles the casting meshes under `root` draw into the shadow map: their own, times their instances. */
function castTriangles(root: THREE.Object3D): number {
  let n = 0;
  root.traverseVisible((o) => {
    const m = o as THREE.InstancedMesh;
    if (m.isInstancedMesh && m.castShadow) n += ((m.geometry.index ?? m.geometry.getAttribute('position')).count / 3) * m.count;
  });
  return n;
}

describe('the herd', () => {
  test('an idle herd draws nothing', () => {
    const h = new HuskHerd(92, () => none);
    h.sync([]);
    expect(h.count).toBe(0);
    expect(drawCost(h.root)).toEqual({ draws: 0, casting: 0, triangles: 0 });
  });

  test('the shown figures, packed in order: count 3 of 5', () => {
    const f = [fig({ x: 1 }), fig({ shown: false }), fig({ x: 3, yaw: 1 }), fig({ shown: false }), fig({ x: 5, bodyY: -1.35 })];
    const h = new HuskHerd(8, () => f);
    h.sync(f);
    expect(h.count).toBe(3);
    for (const part of PARTS) expect(meshOf(h, part).count, part).toBe(3);
    const want = new THREE.Matrix4().makeRotationY(1).setPosition(3, 0, 0).elements;
    matrixAt(h, 1).elements.forEach((e, k) => expect(e, `element ${k}`).toBeCloseTo(want[k], 6));
    expect(matrixAt(h, 2).elements[13]).toBeCloseTo(-1.35, 6);
    expect([slot(h, 0), slot(h, 1), slot(h, 2)]).toEqual([slotOf(f[0], 0), slotOf(f[2], 2), slotOf(f[4], 4)]);
  });

  test('a figure hidden between frames leaves no slot behind it (Review Focus 1)', () => {
    const f = [fig({ x: 1 }), fig({ x: 2, armR: -0.3 }), fig({ x: 3, core: 0.4 })], h = new HuskHerd(8, () => f);
    h.sync(f);
    const v = versions(h);
    (f[1] as { shown: boolean }).shown = false; // a freeze, hideHusk, a release
    h.sync(f);
    expect(h.count).toBe(2);
    expect([slot(h, 0), slot(h, 1)]).toEqual([slotOf(f[0], 0), slotOf(f[2], 2)]); // the third moved up: no stale slot 1
    for (const k of Object.keys(v)) expect(versions(h)[k], k).toBeGreaterThan(v[k]);
    (f[1] as { shown: boolean }).shown = true; // given back
    h.sync(f);
    expect([slot(h, 0), slot(h, 1), slot(h, 2)]).toEqual([slotOf(f[0], 0), slotOf(f[1], 1), slotOf(f[2], 2)]);
  });

  test('zero-frame lag: a figure hidden after an explicit sync is out of the slots after one scene.updateMatrixWorld() (H15)', () => {
    const f = [fig({ x: 1 }), fig({ x: 2, armL: 0.4 }), fig({ x: 3, core: 0.5 })], scene = new THREE.Scene(), h = new HuskHerd(8, () => f);
    scene.add(h.root);
    h.sync(f);
    const v = versions(h); // instanceMatrix, aLimb, aLean, aCore
    (f[0] as { shown: boolean }).shown = false; // story.ts's hideHusk, after nightFlow's step
    scene.updateMatrixWorld(); // what render() does before projectObject uploads
    expect(h.count).toBe(2);
    expect(slot(h, 0)).toEqual(slotOf(f[1], 1));
    expect(slot(h, 1)).toEqual(slotOf(f[2], 2)); // matrix, aLimb, aLean, aCore: no stale slot
    for (const k of Object.keys(v)) expect(versions(h)[k], k).toBeGreaterThan(v[k]); // so this render's objects.update uploads them
  });

  test("the sync runs from the root's own updateMatrixWorld, then onSync, then the original: the root's children still get their matrices", () => {
    const f = [fig({ x: 1 })], scene = new THREE.Scene(), h = new HuskHerd(8, () => f);
    scene.add(h.root);
    expect(Object.prototype.hasOwnProperty.call(h.root, 'updateMatrixWorld')).toBe(true); // made once at build, on the root itself
    const seen: { count: number; rootX: number; stoneX: number }[] = [];
    h.onSync = () => seen.push({ count: h.count, rootX: h.root.matrixWorld.elements[12], stoneX: meshOf(h, 'stone').matrixWorld.elements[12] });
    h.root.position.x = 7;
    scene.updateMatrixWorld();
    expect(seen).toEqual([{ count: 1, rootX: 0, stoneX: 0 }]); // after the sync, before the original
    expect(h.root.matrixWorld.elements[12]).toBe(7);
    expect(meshOf(h, 'stone').matrixWorld.elements[12]).toBe(7); // the original ran, and walked the children
  });

  test('idempotent: two scene.updateMatrixWorld() calls in one frame give the same arrays and the same count, and onSync runs each time', () => {
    const f = [fig({ x: 1 }), fig({ shown: false }), fig({ x: 3, clock: 4.2 })], scene = new THREE.Scene(), h = new HuskHerd(8, () => f);
    scene.add(h.root);
    let syncs = 0;
    h.onSync = () => void syncs++;
    scene.updateMatrixWorld(); // the shots tool and compile call it too
    const once = { count: h.count, slots: [slot(h, 0), slot(h, 1)], versions: versions(h) };
    scene.updateMatrixWorld();
    expect({ count: h.count, slots: [slot(h, 0), slot(h, 1)] }).toEqual({ count: once.count, slots: once.slots });
    expect(syncs).toBe(2);
    // No update range on any upload attribute, ever: three then sends the whole array in one bufferSubData, with no sort and
    // no list of its own to grow. The version still rises on each sync, so each render uploads.
    for (const a of uploads(h)) expect(a.updateRanges).toHaveLength(0);
    for (const [k, v] of Object.entries(versions(h))) expect(v, k).toBeGreaterThan(once.versions[k]);
  });

  test("every herd mesh is frustumCulled false and stays visible through sync([]), a full pool and back, with every mesh's bounds behind the eye", () => {
    const full = Array.from({ length: 8 }, (_, i) => fig({ x: i })), shown: HerdFigure[] = [];
    let now: HerdFigure[] = shown;
    const scene = new THREE.Scene(), h = new HuskHerd(8, () => now);
    scene.add(h.root);
    const eye = new THREE.PerspectiveCamera(60, 1, 0.1, 50);
    eye.position.set(0, 1.5, 10);
    eye.lookAt(0, 1.5, 100); // facing away: every Husk is behind the eye
    scene.add(eye);
    const check = (n: number): void => {
      scene.updateMatrixWorld();
      expect(h.count).toBe(n);
      for (const part of PARTS) {
        const m = meshOf(h, part);
        expect([m.visible, m.frustumCulled, m.count], part).toEqual([true, false, n]); // H12: three never culls them
      }
    };
    check(0);
    now = full;
    check(8);
    // three's own frustum test, as projectObject runs it, would reject each mesh from here: only frustumCulled false keeps them.
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse));
    for (const part of PARTS) expect(frustum.intersectsObject(meshOf(h, part)), `${part} would be culled`).toBe(false);
    now = shown;
    check(0);
  });

  test('a hard cut: one sync puts every instance where its figure is now (Review Focus 2)', () => {
    const f = [fig({ x: 1, z: 2, yaw: 0.3 }), fig({ x: -4, z: 6, yaw: -1 })], h = new HuskHerd(8, () => f);
    h.sync(f);
    Object.assign(f[0], { x: 41, z: -38, yaw: 0.3 + Math.PI, bodyY: -0.6 }); // a respawn or a debug jump, 40 m
    h.sync(f);
    expect(slot(h, 0)).toEqual(slotOf(f[0], 0)); // there at once: nothing eased from the old place
    expect(slot(h, 1)).toEqual(slotOf(f[1], 1));
  });

  test("the rig's slots: today's arms plus the idle layer at idlePhase(i), today's splay, the clock and the core", () => {
    const f = [
      fig({ shown: false }), fig({ armL: 0.3, armR: -0.2, clock: 2.5, core: 0.6 }), fig({ armL: -0.7, armR: 0.1, clock: 13.75, core: 1 }),
      fig({ core: 1.4 }), fig({ core: -0.2 }),
    ];
    const h = new HuskHerd(8, () => f);
    h.sync(f);
    expect(h.count).toBe(4);
    // Each figure's phase is its own index's (idlePhase(1), not the slot's idlePhase(0)), so it keeps its phase as others hide.
    expect([slot(h, 0), slot(h, 1)]).toEqual([slotOf(f[1], 1), slotOf(f[2], 2)]);
    expect(slot(h, 0).limb[2]).toBeCloseTo(SPLAY + idleLayer(2.5, idlePhase(1), {} as Idle).splay, 6);
    expect(slot(h, 0).lean[3]).toBeCloseTo(2.5, 6); // the clock, which the creep's crawl reads
    // aCore in 0..1 always (Task 5's carry: the core and the halo multiply it raw).
    expect([slot(h, 2).core, slot(h, 3).core]).toEqual([1, 0]);
  });

  test('the pool full and more: 92 shown are all drawn; 100 figures draw the first 92 shown and never throw (Review Focus 4)', () => {
    const f = Array.from({ length: 100 }, (_, i) => fig({ x: i, shown: i !== 5 })), h = new HuskHerd(92, () => f);
    expect(() => h.sync(f.slice(0, 92).map((x) => ({ ...x, shown: true })))).not.toThrow();
    expect(h.count).toBe(92);
    expect(() => h.sync(f)).not.toThrow();
    expect(h.count).toBe(92); // never past the capacity
    expect(slot(h, 5)).toEqual(slotOf(f[6], 6)); // figure 5 hidden: the slots are the first 92 shown
    expect(slot(h, 91)).toEqual(slotOf(f[92], 92));
    for (const part of PARTS) expect(meshOf(h, part).count, part).toBe(92);
    h.sync(f.slice(0, 3)); // back
    expect(h.count).toBe(3);
  });

  test("the Husks' ledger: 4 draws and 2 casting, whatever the count; 7,688 triangles a Husk, 7,506 of them cast", () => {
    for (const n of [1, 6, 92]) {
      const f = Array.from({ length: n }, () => fig()), h = new HuskHerd(92, () => f);
      tell(h.root, HIGH);
      h.sync(f);
      expect(drawCost(h.root), `${n}`).toEqual({ draws: 4, casting: 2, triangles: 7_688 * n }); // drawCost's triangles are the colour pass's
      expect(castTriangles(h.root), `${n}`).toBe(7_506 * n); // the casting meshes' own: stone and root
    }
  });

  test('one instance matrix for the four meshes; no frustum culling; the halo drawn last', () => {
    const h = new HuskHerd(8, () => none), m = huskMaterials();
    const [stone, root, core, halo] = PARTS.map((p) => meshOf(h, p));
    for (const x of [root, core, halo]) expect(x.instanceMatrix).toBe(stone.instanceMatrix);
    expect(stone.instanceMatrix.usage).toBe(THREE.DynamicDrawUsage);
    expect([stone, root, core, halo].map((x) => x.frustumCulled)).toEqual([false, false, false, false]);
    expect([stone, root, core, halo].map((x) => x.renderOrder)).toEqual([0, 0, 0, 6]);
    expect([stone, root, core, halo].map((x) => [x.castShadow, x.receiveShadow])).toEqual([[true, true], [true, true], [false, false], [false, false]]);
    expect([stone.customDepthMaterial, root.customDepthMaterial]).toEqual([m.depth, m.depth]);
    expect([core.customDepthMaterial, halo.customDepthMaterial]).toEqual([undefined, undefined]);
    expect([stone.material, root.material, core.material, halo.material]).toEqual([m.stone, m.root, m.core, m.halo]);
    // One set of instance attributes, on all four geometries, each written as it changes.
    for (const name of Object.values(HUSK_ATTRS)) {
      const a = attrOf(h, name);
      for (const x of [root, core, halo]) expect(x.geometry.getAttribute(name), name).toBe(a);
      expect(a.usage, name).toBe(THREE.DynamicDrawUsage);
      expect([a.itemSize, a.count], name).toEqual([name === HUSK_ATTRS.core ? 1 : 4, 8]);
    }
  });

  test("two herds share the session's vertices and have their own instance attributes (Review Focus 5)", () => {
    const a = new HuskHerd(8, () => none), b = new HuskHerd(8, () => none), shape = huskShape();
    for (const part of PARTS) {
      const ga = meshOf(a, part).geometry, gb = meshOf(b, part).geometry, gs = shape[part];
      expect(ga).not.toBe(gs);
      expect(ga).not.toBe(gb);
      expect(ga.index, part).toBe(gs.index);
      expect(gb.index, part).toBe(gs.index);
      for (const name of Object.keys(gs.attributes)) {
        expect(ga.getAttribute(name), `${part} ${name}`).toBe(gs.getAttribute(name));
        expect(gb.getAttribute(name), `${part} ${name}`).toBe(gs.getAttribute(name));
      }
    }
    expect(meshOf(a, 'stone').instanceMatrix).not.toBe(meshOf(b, 'stone').instanceMatrix);
    for (const name of Object.values(HUSK_ATTRS)) expect(attrOf(a, name), name).not.toBe(attrOf(b, name));
  });

  test('a herd disposed with its scene (disposeObjects), and a new one, draws as the first did (Review Focus 5)', () => {
    const f = [fig({ x: 1 }), fig({ x: 2, yaw: 2 })];
    const run = (): { cost: ReturnType<typeof drawCost>; slots: ReturnType<typeof slot>[]; herd: HuskHerd } => {
      const scene = new THREE.Scene(), h = new HuskHerd(8, () => f);
      scene.add(h.root);
      tell(h.root, HIGH);
      scene.updateMatrixWorld();
      return { cost: drawCost(h.root), slots: [slot(h, 0), slot(h, 1)], herd: h };
    };
    const first = run();
    expect(() => disposeObjects(first.herd.root)).not.toThrow(); // the run's end
    const second = run();
    expect(second.cost).toEqual(first.cost);
    expect(second.slots).toEqual(first.slots);
    expect(meshOf(second.herd, 'stone').material).toBe(meshOf(first.herd, 'stone').material); // the session's, compiled again at the next compileAll
    expect(meshOf(second.herd, 'stone').geometry.getAttribute('position')).toBe(huskShape().stone.getAttribute('position'));
  });

  test("dispose() frees the herd's own and never the session's: the shape's index and attributes let go of first (the face layer's pattern)", () => {
    const shape = huskShape(), m = huskMaterials();
    const shared = new Set<unknown>(PARTS.flatMap((p) => [shape[p].index, ...Object.values(shape[p].attributes)]).filter((x) => x !== null)); // stone and root draw unindexed
    const a = new HuskHerd(4, () => [fig()]), b = new HuskHerd(4, () => [fig({ x: 3 })]);
    const scene = new THREE.Scene();
    scene.add(a.root, b.root);
    scene.updateMatrixWorld();
    const own = PARTS.map((p) => meshOf(a, p).geometry), rig = uploads(a).slice(1);
    // What WebGLGeometries frees on a geometry's dispose event: the index and every attribute the geometry still holds.
    const freed: unknown[] = [], heard: string[] = [];
    for (const g of own) g.addEventListener('dispose', () => void freed.push(g.index, ...Object.values(g.attributes)));
    for (const p of PARTS) meshOf(a, p).addEventListener('dispose', () => void heard.push(`mesh:${p}`)); // WebGLObjects frees instanceMatrix here
    for (const p of PARTS) shape[p].addEventListener('dispose', () => void heard.push(`shape:${p}`));
    for (const k of ['stone', 'root', 'core', 'halo', 'depth'] as const) m[k].addEventListener('dispose', () => void heard.push(`material:${k}`));
    a.root.removeFromParent(); // the owner's half: out of the scene first
    a.dispose();
    expect(freed.filter((x) => shared.has(x))).toEqual([]);
    for (const r of rig) expect(freed.filter((x) => x === r)).toHaveLength(PARTS.length); // the rig's attributes go with each own geometry
    expect(heard).toEqual(PARTS.map((p) => `mesh:${p}`));
    // The other herd still holds the whole shape, and draws as before.
    for (const p of PARTS) {
      const g = meshOf(b, p).geometry;
      expect(g.index, p).toBe(shape[p].index);
      for (const [name, attr] of Object.entries(shape[p].attributes)) expect(g.getAttribute(name), `${p}:${name}`).toBe(attr);
    }
    scene.updateMatrixWorld();
    expect(b.count).toBe(1);
    expect(slot(b, 0)).toEqual(slotOf(fig({ x: 3 }), 0));
    // A second call does nothing.
    freed.length = 0;
    heard.length = 0;
    a.dispose();
    expect([freed, heard]).toEqual([[], []]);
  });

  test("the shadow warm draw: stone and root drawn with husk:depth; core and halo only by the warm draw's forced cast", () => {
    // A stub renderer: the shadow map's switch, the render target in use, and each render's meshes as they were drawn.
    let target: THREE.WebGLRenderTarget | null = null;
    const drawn: { name: string; casts: boolean; depth: THREE.Material | undefined; shown: boolean }[][] = [];
    const renderer = {
      shadowMap: { enabled: true, needsUpdate: false },
      getRenderTarget: () => target,
      setRenderTarget: (t: THREE.WebGLRenderTarget | null) => void (target = t),
      render(scene: THREE.Scene) {
        const meshes: (typeof drawn)[number] = [];
        scene.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) meshes.push({ name: o.name, casts: o.castShadow, depth: (o as THREE.Mesh).customDepthMaterial, shown: o.visible });
        });
        drawn.push(meshes);
      },
    } as unknown as THREE.WebGLRenderer;
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), h = new HuskHerd(8, () => none), m = huskMaterials();
    scene.add(h.root, camera);
    expect(h.count).toBe(0);
    expect(new ShadowWarm().warm(renderer, scene, camera)).toBe(true);
    expect(drawn).toHaveLength(1);
    expect(drawn[0]).toEqual([
      { name: 'husks:stone', casts: true, depth: m.depth, shown: true }, { name: 'husks:root', casts: true, depth: m.depth, shown: true },
      { name: 'husks:core', casts: true, depth: undefined, shown: true }, { name: 'husks:halo', casts: true, depth: undefined, shown: true },
    ]);
    expect(PARTS.map((p) => meshOf(h, p).castShadow)).toEqual([true, true, false, false]); // put back after
  });

  test("a setting heard through the herd's root reaches the materials (huskHears); the canyon's Aware is a child", () => {
    const s = new Surfaces('high', null), h = new HuskHerd(8, () => none, s), m = huskMaterials(s);
    expect(h.root.name).toBe(HERD_NAME);
    expect(awareIn(h.root)).toHaveLength(2); // the Husk's, on the root, and the canyon's
    expect(h.root.children.filter((c) => c.name === 'canyon')).toHaveLength(1);
    tell(h.root, LOW); // Detail near: no relief
    expect([m.stone.normalScale.x, m.root.normalScale.x]).toEqual([0, 0]);
    tell(h.root, HIGH);
    expect([m.stone.normalScale.x, m.root.normalScale.x]).toEqual([HUSK_LOOK.stone.nScale, HUSK_LOOK.root.nScale]);
    expect(meshOf(h, 'stone').material).toBe(m.stone); // the Surfaces handed in, not the session's
  });
});

describe('nothing is allocated on the update path', () => {
  const src = readFileSync('src/render/husk/herd.ts', 'utf8');
  test('sync and everything it calls make no array, object, closure or string', () => {
    const from = src.indexOf('// ---- the update path'), to = src.indexOf('// ---- end of the update path');
    expect(from).toBeGreaterThan(0);
    expect(to).toBeGreaterThan(from);
    const code = src.slice(from, to).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    // three's own range list allocates (clearUpdateRanges drops its backing store; addUpdateRange makes an object): none is touched.
    expect(code).not.toMatch(/updateRanges|clearUpdateRanges|addUpdateRange/);
    for (const name of ['sync(', 'write(', 'mark(', 'frame(']) expect(code, name).toContain(name);
    expect(code).not.toMatch(/\bnew\s|=>|\bfunction\s*\(|\bArray\s*[.(]|\.(?:slice|map|filter|concat|from|assign|push|splice|reduce|forEach|bind)\(|\.\.\.|\bObject\.|`|Math\.hypot\(/);
    expect(code).not.toMatch(/\breturn\s*[[{]/);
    expect(code).not.toMatch(/[=(,:?]\s*\[/);
    expect(code).not.toMatch(/[=(,:?]\s*\{/);
  });
  test('the override is made once, at build, and there are no per-draw hooks', () => {
    expect(src.match(/root\.updateMatrixWorld\s*=/g)).toHaveLength(1);
    expect(src).not.toMatch(/onBeforeShadow|onBeforeRender/);
    expect(src).toMatch(/THREE\.Group\.prototype\.updateMatrixWorld/);
  });
});

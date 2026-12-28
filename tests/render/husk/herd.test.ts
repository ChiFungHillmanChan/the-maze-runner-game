import { readFileSync, readdirSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { awareIn, type Aware, type GroundAhead } from '../../../src/render/gfx/aware';
import { FOG_TAIL } from '../../../src/render/gfx/fogFirst';
import { ShadowWarm } from '../../../src/render/gfx/shadowWarm';
import { Surfaces } from '../../../src/render/gfx/surfaces';
import { CONFIG } from '../../../src/config';
import { CORE_RANGE, SINK_SECONDS } from '../../../src/render/husk';
import {
  CULL_ASPECT, CULL_FOV, FIGURE_H, FIGURE_R, HERD_NAME, HuskHerd, NO_RAG, SHADOW_REACH, VIEW_EDGE, VIEW_MARGIN, cullReach, inViewCone, spill,
  type HerdFigure,
} from '../../../src/render/husk/herd';
import { HUSK_ATTRS, HUSK_LOOK, huskMaterials } from '../../../src/render/husk/materials';
import { BURY, HUSK_H } from '../../../src/render/husk/pure/frame';
import { crackGain } from '../../../src/render/husk/pure/glow';
import { JOINT_LEN, PART, PART_PIVOT, POSED_FLOATS, composeJoints, restJoints } from '../../../src/render/husk/pure/joints';
import { POSE_LEN, POSE_LIMITS, P, STATES, crossfade, huskPose, newPose, packPose, type MotionState } from '../../../src/render/husk/pure/motion';
import { RAG_TRIANGLES, huskShape, huskSpheres } from '../../../src/render/husk/shape';
import { VIEW_FOV, disposeObjects } from '../../../src/render/scene';
import { skyAt, type Sky } from '../../../src/render/sky';
import { SCENES } from '../../../src/story/scenes';
import { HIGH, LOW, drawCost, tell } from '../drawCost';

// The herd (stage 5 Task 6): every Husk of a run in four instanced meshes, synced from the figures in its root's own
// updateMatrixWorld, which three's render() calls before projection uploads the slots (H15). Lane huskrig: each slot's
// pose is its row of the herd's joint texture.

const fig = (o: Partial<HerdFigure> = {}): HerdFigure => ({ shown: true, x: 0, z: 0, yaw: 0, bodyY: 0, armL: 0, armR: 0, core: 0.82, clock: 1, ...o });
const none: HerdFigure[] = [];
const PARTS = ['stone', 'root', 'core', 'halo', 'rag'] as const;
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

/** The motion's own pose: `state` at `t` s in, at gait phase `gait` and `v` m/s, packed (pure/motion.ts' POSE_LEN numbers). */
const poseOf = (state: MotionState, t: number, gait = 0.3, v = 2): Float32Array =>
  packPose(huskPose(state, t, gait, v, 0.5, newPose()), new Float32Array(POSE_LEN));
/** A figure buried by its pose: the dawn sink at its end (sink 1, RIG.bury under). */
const buried = (): Float32Array => { const p = poseOf('sink', 2.9); expect(p[P.sink]).toBe(1); return p; };

/** Row `i` of the herd's joint texture: slot i's 13 parts' transforms, three RGBA texels each. */
const jointsAt = (h: HuskHerd, i: number): number[] =>
  Array.from((h.joints.image.data as Float32Array).subarray(i * POSED_FLOATS, (i + 1) * POSED_FLOATS));

/** Slot `i` as the herd wrote it: its matrix, its joint texture row and aCore. */
function slot(h: HuskHerd, i: number): { matrix: number[]; joints: number[]; core: number } {
  return {
    matrix: Array.from((meshOf(h, 'stone').instanceMatrix.array as Float32Array).subarray(i * 16, (i + 1) * 16)),
    joints: jointsAt(h, i), core: (attrOf(h, HUSK_ATTRS.core).array as Float32Array)[i],
  };
}

/**
 * What the slot of figure `f` must hold: its yaw at its feet, on the floor when it has a pose (the pose's own sink and bob
 * lower it: the double sink ruling) and at bodyY when it has none; its pose's joints (composeJoints), or the rest's
 * (identity); its core clamped to 0..1, times its pose's crackGain.
 */
function slotOf(f: HerdFigure): ReturnType<typeof slot> {
  const m = new THREE.Matrix4().makeRotationY(f.yaw).setPosition(f.x, f.pose ? 0 : f.bodyY, f.z), j = new Float32Array(POSED_FLOATS);
  if (f.pose) composeJoints(f.pose, 0, j, 0);
  else restJoints(j, 0);
  return {
    matrix: f32(m.elements), joints: Array.from(j),
    core: Math.fround(Math.min(1, Math.max(0, f.core)) * (f.pose ? crackGain(f.pose[P.crack]) : 1)),
  };
}

const versions = (h: HuskHerd): Record<string, number> => ({
  instanceMatrix: meshOf(h, 'stone').instanceMatrix.version, aCore: attrOf(h, HUSK_ATTRS.core).version, joints: h.joints.version,
  rag: meshOf(h, 'rag').instanceColor!.version,
});

/** What the herd sends each drawn sync: the instance matrix, aCore and the rag's colours (buffer attributes), and the joint texture. */
const uploads = (h: HuskHerd): (THREE.BufferAttribute | THREE.DataTexture)[] =>
  [meshOf(h, 'stone').instanceMatrix, attrOf(h, HUSK_ATTRS.core), meshOf(h, 'rag').instanceColor!, h.joints];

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
    expect([slot(h, 0), slot(h, 1), slot(h, 2)]).toEqual([slotOf(f[0]), slotOf(f[2]), slotOf(f[4])]);
  });

  test('a figure hidden between frames leaves no slot behind it (Review Focus 1)', () => {
    const f = [fig({ x: 1 }), fig({ x: 2, armR: -0.3 }), fig({ x: 3, core: 0.4 })], h = new HuskHerd(8, () => f);
    h.sync(f);
    const v = versions(h);
    (f[1] as { shown: boolean }).shown = false; // a freeze, hideHusk, a release
    h.sync(f);
    expect(h.count).toBe(2);
    expect([slot(h, 0), slot(h, 1)]).toEqual([slotOf(f[0]), slotOf(f[2])]); // the third moved up: no stale slot 1
    for (const k of Object.keys(v)) expect(versions(h)[k], k).toBeGreaterThan(v[k]);
    (f[1] as { shown: boolean }).shown = true; // given back
    h.sync(f);
    expect([slot(h, 0), slot(h, 1), slot(h, 2)]).toEqual([slotOf(f[0]), slotOf(f[1]), slotOf(f[2])]);
  });

  test('zero-frame lag: a figure hidden after an explicit sync is out of the slots after one scene.updateMatrixWorld() (H15)', () => {
    const f = [fig({ x: 1 }), fig({ x: 2, armL: 0.4 }), fig({ x: 3, core: 0.5 })], scene = new THREE.Scene(), h = new HuskHerd(8, () => f);
    scene.add(h.root);
    h.sync(f);
    const v = versions(h); // instanceMatrix, aCore, the joint texture
    (f[0] as { shown: boolean }).shown = false; // story.ts's hideHusk, after nightFlow's step
    scene.updateMatrixWorld(); // what render() does before projectObject uploads
    expect(h.count).toBe(2);
    expect(slot(h, 0)).toEqual(slotOf(f[1]));
    expect(slot(h, 1)).toEqual(slotOf(f[2])); // matrix, joints, aCore: no stale slot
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
    // No update range on any upload, ever: three then sends each attribute's whole array in one bufferSubData and the
    // texture whole in one texSubImage2D, with no sort and no list of its own to grow. The version still rises on each
    // sync, so each render uploads.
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
    expect(slot(h, 0)).toEqual(slotOf(f[0])); // there at once: nothing eased from the old place
    expect(slot(h, 1)).toEqual(slotOf(f[1]));
  });

  test("the rig's slots (lane huskrig): a posed figure's joint row is composeJoints of its pose, on the floor; an unposed one's is the rest, at bodyY", () => {
    const walk = poseOf('patrol', 0.4), drop = poseOf('drop', 0.3), f = [
      fig({ shown: false }), fig({ x: 1, yaw: 0.4, pose: walk }), fig({ x: 2, bodyY: -0.9 }), fig({ x: 3, bodyY: -1.2, pose: drop }),
    ];
    const h = new HuskHerd(8, () => f);
    h.sync(f);
    expect(h.count).toBe(3);
    expect([slot(h, 0), slot(h, 1), slot(h, 2)]).toEqual([slotOf(f[1]), slotOf(f[2]), slotOf(f[3])]);
    // The pose's, read where it lies: the herd reads the figure's own array each sync, never a copy.
    const want = new Float32Array(POSED_FLOATS);
    composeJoints(walk, 0, want, 0);
    expect(jointsAt(h, 0)).toEqual(Array.from(want));
    walk[P.hipL] += 0.3; // the motion rewrites it in place
    h.sync(f);
    composeJoints(walk, 0, want, 0);
    expect(jointsAt(h, 0)).toEqual(Array.from(want));
    // The rest: 13 identity transforms.
    const rest = new Float32Array(POSED_FLOATS);
    restJoints(rest, 0);
    expect(jointsAt(h, 1)).toEqual(Array.from(rest));
    expect(rest.subarray(0, 12)).toEqual(new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]));
    // The double sink: a posed figure's height is its pose's alone (its matrix on the floor, whatever bodyY says), an
    // unposed one's is bodyY, as before the pose.
    expect([matrixAt(h, 0).elements[13], matrixAt(h, 1).elements[13], matrixAt(h, 2).elements[13]]).toEqual([0, f32([-0.9])[0], 0]);
  });

  test('the core: aCore in 0..1 always (Task 5\'s carry), times the pose\'s crackGain: dimmed below the walk\'s crack, never brightened', () => {
    const still = poseOf('spot', 0.7), chase = poseOf('chase', 0.5), sunk = buried();
    expect(still[P.crack]).toBeLessThan(0.3); // the spot's still beat
    expect(chase[P.crack]).toBeGreaterThan(0.3);
    const f = [fig({ core: 1.4 }), fig({ core: -0.2 }), fig({ core: 0.6, pose: still }), fig({ core: 0.6, pose: chase }), fig({ core: 1, pose: sunk })];
    const h = new HuskHerd(8, () => f);
    h.sync(f);
    expect(h.count).toBe(4); // the buried one is under the floor
    expect([slot(h, 0).core, slot(h, 1).core]).toEqual([1, 0]);
    expect(slot(h, 2).core).toBeCloseTo(0.6 * still[P.crack] / 0.3, 6);
    expect(slot(h, 3).core).toBeCloseTo(0.6, 6);
    expect([crackGain(0), crackGain(0.15), crackGain(0.3), crackGain(1), crackGain(-1)]).toEqual([0, 0.5, 1, 1, 0]);
  });

  test('the joint texture: one per herd, made at build, RGBA float, nearest, no mipmaps, not flipped; JOINT_LEN · 3 texels a row, a row a slot', () => {
    const h = new HuskHerd(92, () => none), t = h.joints;
    expect(t).toBeInstanceOf(THREE.DataTexture);
    expect([t.image.width, t.image.height]).toEqual([JOINT_LEN * 3, 92]);
    expect([t.format, t.type, t.magFilter, t.minFilter, t.generateMipmaps, t.flipY]).toEqual([THREE.RGBAFormat, THREE.FloatType, THREE.NearestFilter, THREE.NearestFilter, false, false]);
    expect((t.image.data as Float32Array).length).toBe(92 * POSED_FLOATS);
    expect(POSED_FLOATS).toBe(JOINT_LEN * 3 * 4);
    console.log(`the joint texture: ${t.image.width} x ${t.image.height} RGBA32F, ${(t.image.data as Float32Array).byteLength} bytes a whole upload`);
    // Made with every row the rest, and marked once, so its first draw (the warm's) allocates and sends it.
    const rest = new Float32Array(POSED_FLOATS);
    restJoints(rest, 0);
    for (const i of [0, 45, 91]) expect(jointsAt(h, i), `${i}`).toEqual(Array.from(rest));
    expect(t.version).toBe(1);
    expect(new HuskHerd(8, () => none).joints).not.toBe(t);
    expect(h.root.userData.joints).toBe(t); // reachable from the root alone
  });

  test('the shared uniform: each sync points the materials\' one uJoints at its own herd\'s texture, a count of 0 too (so a warm draw binds it)', () => {
    const m = huskMaterials(), a = new HuskHerd(8, () => none), b = new HuskHerd(8, () => [fig()]);
    a.sync([]);
    expect(m.joints.value).toBe(a.joints);
    b.sync([fig()]);
    expect(m.joints.value).toBe(b.joints);
    a.sync([]);
    expect(m.joints.value).toBe(a.joints);
    const s = new Surfaces('high', null), c = new HuskHerd(8, () => none, s);
    c.sync([]);
    expect(huskMaterials(s).joints.value).toBe(c.joints); // the Surfaces' own materials, the session's untouched
    expect(m.joints.value).toBe(a.joints);
  });

  test('two herds can never be drawn in one render: a second herd synced in a scene that holds a live first throws in dev, naming it', () => {
    const scene = new THREE.Scene(), a = new HuskHerd(4, () => [fig()]), b = new HuskHerd(4, () => [fig({ x: 2 })]);
    scene.add(a.root);
    scene.updateMatrixWorld();
    scene.add(b.root);
    expect(() => scene.updateMatrixWorld()).toThrow(/two Husk herds in one scene/);
    // Taken out (the owner's half of a dispose), the first no longer holds the scene: the next herd draws.
    a.root.removeFromParent();
    expect(() => scene.updateMatrixWorld()).not.toThrow();
    expect(b.count).toBe(1);
    // A herd in a group of the scene counts as in it.
    const g = new THREE.Group(), c = new HuskHerd(4, () => [fig()]);
    g.add(c.root);
    scene.add(g);
    expect(() => scene.updateMatrixWorld()).toThrow(/two Husk herds in one scene/);
    g.removeFromParent();
    // Each in a scene of its own: no conflict.
    const other = new THREE.Scene();
    other.add(c.root);
    expect(() => { other.updateMatrixWorld(); scene.updateMatrixWorld(); }).not.toThrow();
  });

  test('the pool full and more: 92 shown are all drawn; 100 figures draw the first 92 shown and never throw (Review Focus 4)', () => {
    const f = Array.from({ length: 100 }, (_, i) => fig({ x: i, shown: i !== 5 })), h = new HuskHerd(92, () => f);
    expect(() => h.sync(f.slice(0, 92).map((x) => ({ ...x, shown: true })))).not.toThrow();
    expect(h.count).toBe(92);
    expect(() => h.sync(f)).not.toThrow();
    expect(h.count).toBe(92); // never past the capacity
    expect(slot(h, 5)).toEqual(slotOf(f[6])); // figure 5 hidden: the slots are the first 92 shown
    expect(slot(h, 91)).toEqual(slotOf(f[92]));
    for (const part of PARTS) expect(meshOf(h, part).count, part).toBe(92);
    h.sync(f.slice(0, 3)); // back
    expect(h.count).toBe(3);
  });

  test("the Husks' ledger (Review Focus 2): 5 draws and 2 casting, whatever the count; 6,920 triangles a Husk and the rag's 30, 6,738 of them cast", () => {
    for (const n of [1, 6, 22]) {
      const f = Array.from({ length: n }, () => fig()), h = new HuskHerd(22, () => f);
      tell(h.root, HIGH);
      h.sync(f);
      expect(drawCost(h.root), `${n}`).toEqual({ draws: 5, casting: 2, triangles: (6_920 + RAG_TRIANGLES) * n }); // drawCost's triangles are the colour pass's
      expect(castTriangles(h.root), `${n}`).toBe(6_738 * n); // the casting meshes' own: stone and root
    }
  });

  test('one instance matrix for the five meshes; no frustum culling; the halo drawn last; the rag casts nothing', () => {
    const h = new HuskHerd(8, () => none), m = huskMaterials();
    const [stone, root, core, halo, rag] = PARTS.map((p) => meshOf(h, p));
    for (const x of [root, core, halo, rag]) expect(x.instanceMatrix).toBe(stone.instanceMatrix);
    expect(stone.instanceMatrix.usage).toBe(THREE.DynamicDrawUsage);
    expect([stone, root, core, halo, rag].map((x) => x.frustumCulled)).toEqual([false, false, false, false, false]);
    expect([stone, root, core, halo, rag].map((x) => x.renderOrder)).toEqual([0, 0, 0, 6, 0]);
    expect([stone, root, core, halo, rag].map((x) => [x.castShadow, x.receiveShadow]))
      .toEqual([[true, true], [true, true], [false, false], [false, false], [false, false]]);
    expect([stone.customDepthMaterial, root.customDepthMaterial]).toEqual([m.depth, m.depth]);
    expect([core.customDepthMaterial, halo.customDepthMaterial, rag.customDepthMaterial]).toEqual([undefined, undefined, undefined]);
    expect([stone.material, root.material, core.material, halo.material, rag.material]).toEqual([m.stone, m.root, m.core, m.halo, m.rag]);
    expect(rag.name).toBe('husks:rag');
    // The rag's own instance colour: made at build, three floats a slot, written as it changes. No other mesh has one.
    expect(rag.instanceColor).toBeInstanceOf(THREE.InstancedBufferAttribute);
    expect([rag.instanceColor!.usage, rag.instanceColor!.itemSize, rag.instanceColor!.count]).toEqual([THREE.DynamicDrawUsage, 3, 8]);
    expect([stone, root, core, halo].map((x) => x.instanceColor)).toEqual([null, null, null, null]);
    // One set of instance attributes, on all five geometries, each written as it changes.
    for (const name of Object.values(HUSK_ATTRS)) {
      const a = attrOf(h, name);
      for (const x of [root, core, halo, rag]) expect(x.geometry.getAttribute(name), name).toBe(a);
      expect(a.usage, name).toBe(THREE.DynamicDrawUsage);
      expect([a.itemSize, a.count], name).toEqual([1, 8]);
    }
    expect(Object.values(HUSK_ATTRS)).toEqual(['aCore']); // aLimb and aLean retired: the pose rides the joint texture
    for (const x of [stone, root, core, halo, rag]) expect(x.geometry.getAttribute('aLimb') ?? x.geometry.getAttribute('aLean')).toBeUndefined();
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
    expect(a.joints).not.toBe(b.joints);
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
    const first = run(), m = huskMaterials();
    let freed = 0;
    first.herd.joints.addEventListener('dispose', () => void freed++);
    expect(m.joints.value).toBe(first.herd.joints);
    expect(() => disposeObjects(first.herd.root)).not.toThrow(); // the run's end
    expect(freed).toBe(1); // its joint texture with it: disposeObjects frees the meshes, and the texture goes with the stone
    expect(m.joints.value).toBeNull();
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
    const scene = new THREE.Scene(), first = new THREE.Scene(); // a scene each: two herds are never drawn in one render
    first.add(a.root);
    scene.add(b.root);
    first.updateMatrixWorld();
    scene.updateMatrixWorld();
    const own = PARTS.map((p) => meshOf(a, p).geometry), rig = [attrOf(a, HUSK_ATTRS.core)];
    // What WebGLGeometries frees on a geometry's dispose event: the index and every attribute the geometry still holds.
    const freed: unknown[] = [], heard: string[] = [];
    for (const g of own) g.addEventListener('dispose', () => void freed.push(g.index, ...Object.values(g.attributes)));
    for (const p of PARTS) meshOf(a, p).addEventListener('dispose', () => void heard.push(`mesh:${p}`)); // WebGLObjects frees instanceMatrix here
    for (const p of PARTS) shape[p].addEventListener('dispose', () => void heard.push(`shape:${p}`));
    for (const k of ['stone', 'root', 'core', 'halo', 'depth', 'rag'] as const) m[k].addEventListener('dispose', () => void heard.push(`material:${k}`));
    a.joints.addEventListener('dispose', () => void heard.push('joints'));
    a.sync([fig()]); // a was synced last: the materials' uJoints is its texture
    expect(m.joints.value).toBe(a.joints);
    a.root.removeFromParent(); // the owner's half: out of the scene first
    a.dispose();
    expect(freed.filter((x) => shared.has(x))).toEqual([]);
    for (const r of rig) expect(freed.filter((x) => x === r)).toHaveLength(PARTS.length); // the rig's attribute goes with each own geometry
    expect(heard).toEqual(['joints', ...PARTS.map((p) => `mesh:${p}`)]); // its joint texture too, with the stone mesh
    expect(m.joints.value).toBeNull(); // let go of: no draw binds a freed texture
    b.sync([fig({ x: 3 })]);
    expect(m.joints.value).toBe(b.joints);
    // The other herd still holds the whole shape, and draws as before.
    for (const p of PARTS) {
      const g = meshOf(b, p).geometry;
      expect(g.index, p).toBe(shape[p].index);
      for (const [name, attr] of Object.entries(shape[p].attributes)) expect(g.getAttribute(name), `${p}:${name}`).toBe(attr);
    }
    scene.updateMatrixWorld();
    expect(b.count).toBe(1);
    expect(slot(b, 0)).toEqual(slotOf(fig({ x: 3 })));
    // A second call does nothing.
    freed.length = 0;
    heard.length = 0;
    a.dispose();
    expect([freed, heard]).toEqual([[], []]);
  });

  test("the shadow warm draw: stone and root drawn with husk:depth; core, halo and rag, which never cast, cast nothing in it, so no depth program is built for them (jtidy item 9)", () => {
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
    const moon = new THREE.DirectionalLight(); // the night's light, casting: the warm draw draws only under one that does
    moon.castShadow = true;
    scene.add(h.root, camera, moon);
    expect(h.count).toBe(0);
    expect(new ShadowWarm().warm(renderer, scene, camera)).toBe(true);
    expect(drawn).toHaveLength(1);
    expect(drawn[0]).toEqual([
      { name: 'husks:stone', casts: true, depth: m.depth, shown: true }, { name: 'husks:root', casts: true, depth: m.depth, shown: true },
      { name: 'husks:core', casts: false, depth: undefined, shown: true }, { name: 'husks:halo', casts: false, depth: undefined, shown: true },
      { name: 'husks:rag', casts: false, depth: undefined, shown: true },
    ]);
    expect(PARTS.map((p) => meshOf(h, p).castShadow)).toEqual([true, true, false, false, false]); // put back after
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

/** The night's FogExp2 density (fogDensity(25), the live night). */
const NIGHT = 0.05824;
/**
 * A herd of `f` in a scene under `fog`, lit by `light` (a directional light, as scene.ts's sun, or none), and its root's
 * eye hook, which scene.ts's draw() calls before each frame, and its sky hook, which applySky calls.
 */
const inScene = (
  f: HerdFigure[], fog: THREE.Fog | THREE.FogExp2 | null = new THREE.FogExp2(0x1e2a48, NIGHT),
  light: THREE.DirectionalLight | null = new THREE.DirectionalLight(),
) => {
  const scene = new THREE.Scene(), h = new HuskHerd(16, () => f);
  scene.fog = fog;
  if (light) scene.add(light);
  scene.add(h.root);
  const hooks = awareIn(h.root).filter((a) => a.eye);
  expect(hooks, 'one eye hook, on the root').toHaveLength(1);
  expect(h.root.userData.aware.eye).toBe(hooks[0].eye);
  const own = h.root.userData.aware as Aware; // the root's own: the canyon's writes the session's uniforms
  return {
    scene, h,
    eye: (x: number, z: number, ahead?: Readonly<GroundAhead>): void => hooks[0].eye!(x, z, ahead),
    sky: (s: Sky): void => own.sky?.(s),
  };
};
/** Every literal `fov: n` in the story's and the game's sources: each fov a story beat takes. */
function literalFovs(): number[] {
  const fovs: number[] = [];
  for (const dir of ['src/story', 'src/game']) {
    for (const name of readdirSync(dir, { recursive: true }) as string[]) {
      if (!name.endsWith('.ts')) continue;
      for (const m of readFileSync(`${dir}/${name}`, 'utf8').matchAll(/\bfov:\s*(\d+(?:\.\d+)?)/g)) fovs.push(Number(m[1]));
    }
  }
  return fovs;
}

describe("the rag (stage 4): each Husk wears its person's colour, at its person's height", () => {
  test("the rag's shape: 30 triangles, every vertex on the torso, round the neck and down the back, inside the torso's part sphere", () => {
    const g = huskShape().rag, part = g.getAttribute('aPart'), pos = g.getAttribute('position');
    expect(RAG_TRIANGLES).toBe(30);
    expect(g.index).toBeNull();
    expect(pos.count / 3).toBe(RAG_TRIANGLES);
    expect(Object.keys(g.attributes).sort()).toEqual(['aPart', 'normal', 'position']);
    for (let i = 0; i < part.count; i++) expect(part.getX(i)).toBe(PART.torso);
    g.computeBoundingBox();
    const b = g.boundingBox!;
    expect([b.min.y, b.max.y].every((y) => y >= 1.6 && y <= 2.1)).toBe(true);
    expect(Math.max(Math.abs(b.min.x), Math.abs(b.max.x))).toBeLessThanOrEqual(0.2 + 1e-6);
    expect(Math.max(Math.abs(b.min.z), Math.abs(b.max.z))).toBeLessThanOrEqual(0.25 + 1e-6);
    // The posed floor cull reads the torso's sphere: the rag never pokes out of it.
    const sp = huskSpheres(), k = PART.torso * 4;
    for (let i = 0; i < pos.count; i++) {
      expect(Math.hypot(pos.getX(i) - sp[k], pos.getY(i) - sp[k + 1], pos.getZ(i) - sp[k + 2]), `vertex ${i}`).toBeLessThanOrEqual(sp[k + 3]);
    }
  });

  test("a sync of two figures: the first's rag colour and size, the second's NO_RAG and 1", () => {
    const f = [fig({ x: 1, yaw: 0.7, rag: 0xb3221c, size: 1.04 }), fig({ x: 2 })], h = new HuskHerd(8, () => f);
    h.sync(f);
    const rag = meshOf(h, 'rag'), c = new THREE.Color();
    expect(rag.count).toBe(h.count);
    // The instance colour is float32: the colour three's own Color makes of the hex, to float32's rounding.
    const near = (got: THREE.Color, hex: number): void =>
      got.toArray().forEach((v, k) => expect(Math.abs(v - new THREE.Color(hex).toArray()[k]), `${hex.toString(16)} [${k}]`).toBeLessThan(1e-6));
    near(rag.getColorAt(0, c), 0xb3221c);
    near(rag.getColorAt(1, c), NO_RAG);
    expect(NO_RAG).toBe(0x5e5a52);
    const at = new THREE.Vector3(), turn = new THREE.Quaternion(), scale = new THREE.Vector3();
    matrixAt(h, 0).decompose(at, turn, scale);
    for (const v of scale.toArray()) expect(Math.abs(v - 1.04)).toBeLessThan(1e-6);
    expect([at.x, at.y, at.z]).toEqual([1, 0, 0]); // scaled about its feet: the translation is its place
    expect(Math.abs(turn.angleTo(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7)))).toBeLessThan(1e-6);
    matrixAt(h, 1).decompose(at, turn, scale);
    for (const v of scale.toArray()) expect(Math.abs(v - 1)).toBeLessThan(1e-6);
    // A size under the floor's reach: a figure of 0.95 whose top is under the floor by its own height is not packed.
    h.sync([fig({ bodyY: -HUSK_H * 0.95, size: 0.95 }), fig({ bodyY: -HUSK_H * 0.95 + 0.01, size: 0.95 })]);
    expect(h.count).toBe(1);
  });

  test("the rag's program: its own key, the stone's rig in three's standard vertex stage, tinted by three's instance colour", () => {
    const m = huskMaterials();
    expect(m.rag.customProgramCacheKey()).toBe('husk:rag');
    expect(m.rag).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect([m.rag.color.getHex(), m.rag.roughness, m.rag.metalness, m.rag.map]).toEqual([0xffffff, 0.9, 0, null]);
    const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    m.rag.onBeforeCompile(shader as never, null as never);
    expect(shader.vertexShader).toContain('#include <common>\nattribute float aPart;');
    expect(shader.vertexShader).toContain('huskJoint(');
    expect(shader.vertexShader).toContain('huskMove(');
    expect(shader.vertexShader).toContain('objectNormal = huskTurn( hJ0, hJ1, hJ2, objectNormal );');
    expect(shader.vertexShader).not.toMatch(/\baCore\b|\bvHW\b/); // no pulse, no mist: the rig alone
    expect(shader.fragmentShader).toBe(THREE.ShaderLib.standard.fragmentShader);
    expect(shader.uniforms.uJoints).toBe(m.joints);
  });
});

describe('the cull (Task 9 round 2): a figure that could not be seen is not packed', () => {
  /** `n` figures round (x, z), each `r` m out, every way round. */
  const ring = (n: number, r: number, x = 0, z = 0): HerdFigure[] =>
    Array.from({ length: n }, (_, i) => fig({ x: x + r * Math.cos((2 * Math.PI * i) / n), z: z + r * Math.sin((2 * Math.PI * i) / n), yaw: i }));

  test('a figure wholly under the floor is not packed: with no pose, bodyY + HUSK_H ≤ 0 drops it, a hair above it is drawn', () => {
    const f = [fig({ bodyY: -HUSK_H }), fig({ x: 1, bodyY: -HUSK_H + 0.01 }), fig({ x: 2, bodyY: -BURY }), fig({ x: 3 })];
    const h = new HuskHerd(8, () => f);
    h.sync(f);
    expect(h.count).toBe(2);
    expect([slot(h, 0), slot(h, 1)]).toEqual([slotOf(f[1]), slotOf(f[3])]);
    // The floor hides the whole of it: the stone, the root, the core, the halo's card and the rag all stand within HUSK_H of its feet.
    for (const part of PARTS) {
      const g = huskShape()[part];
      g.computeBoundingBox();
      expect(g.boundingBox!.max.y, part).toBeLessThanOrEqual(HUSK_H);
    }
    expect(BURY).toBeGreaterThan(HUSK_H); // a figure at the start of its rise is wholly under
  });

  test('with a pose, the pose says how far under it is (its sink, its bob, its parts\' reach): every part\'s posed sphere wholly under drops it, and bodyY is not read', () => {
    const sunk = buried(), half = poseOf('sink', 1.8), rising = poseOf('rise', 0);
    expect(half[P.sink]).toBeGreaterThan(0.2);
    expect(half[P.sink]).toBeLessThan(0.9);
    const f = [
      fig({ pose: sunk }), fig({ x: 1, pose: half }), fig({ x: 2, bodyY: -BURY, pose: poseOf('patrol', 0.2) }), fig({ x: 3, pose: rising }),
    ];
    const h = new HuskHerd(8, () => f);
    h.sync(f);
    // Posed tops, from the shape's part spheres under composeJoints: the buried one's under the floor, the rest over it.
    const top = (pose: Float32Array): number => {
      const j = new Float32Array(POSED_FLOATS), sp = huskSpheres();
      composeJoints(pose, 0, j, 0);
      let t = -Infinity;
      for (let k = 0; k < JOINT_LEN; k++) {
        const o = k * 12, c = k * 4;
        t = Math.max(t, j[o + 4] * sp[c] + j[o + 5] * sp[c + 1] + j[o + 6] * sp[c + 2] + j[o + 7] + sp[c + 3]);
      }
      return t;
    };
    expect(top(sunk)).toBeLessThanOrEqual(0);
    expect(top(half)).toBeGreaterThan(0);
    const kept = [f[1], f[2], ...(top(rising) > 0 ? [f[3]] : [])];
    expect(h.count).toBe(kept.length);
    expect(Array.from({ length: kept.length }, (_, i) => slot(h, i))).toEqual(kept.map((x) => slotOf(x)));
    // The one at bodyY −BURY stands: with a pose its height is the pose's (the double sink ruling).
    expect(matrixAt(h, 1).elements[13]).toBe(0);
    // A hair: the sink's pose lifted just over the floor is drawn, just under is not (a pose lifts the whole figure by bob).
    const lift = (dy: number): Float32Array => { const p = sunk.slice(); p[P.bob] += -top(sunk) + dy; return p; };
    for (const [dy, n] of [[0.01, 1], [-0.01, 0]] as const) {
      const g = [fig({ pose: lift(dy) })], k = new HuskHerd(2, () => g);
      k.sync(g);
      expect(k.count, `${dy}`).toBe(n);
    }
  });

  test('the shape\'s part spheres hold every vertex of their part, and the torso\'s the core: what the posed floor cull reads', () => {
    const shape = huskShape(), sp = huskSpheres();
    expect(sp).toBe(huskSpheres()); // made once
    expect(sp).toHaveLength(JOINT_LEN * 4);
    const v = new THREE.Vector3();
    for (const g of [shape.stone, shape.root]) {
      const pos = g.getAttribute('position'), part = g.getAttribute('aPart');
      for (let i = 0; i < pos.count; i++) {
        const k = part.getX(i) * 4;
        v.fromBufferAttribute(pos, i);
        expect(v.distanceTo(new THREE.Vector3(sp[k], sp[k + 1], sp[k + 2])), `${i}`).toBeLessThanOrEqual(sp[k + 3] + 1e-5);
      }
    }
    shape.core.computeBoundingSphere();
    const c = shape.core.boundingSphere!, t = 4; // the torso's: PART.torso is 1
    expect(c.center.distanceTo(new THREE.Vector3(sp[t], sp[t + 1], sp[t + 2])) + c.radius).toBeLessThanOrEqual(sp[t + 3] + 1e-5);
  });

  test('cullReach is the fog\'s reach over VIEW_EDGE, plus SHADOW_REACH and FIGURE_R: the tail\'s end over the density (FogExp2), far (Fog); Infinity with no fog', () => {
    const night = cullReach(new THREE.FogExp2(0, NIGHT));
    expect(night).toBeCloseTo(FOG_TAIL.to / NIGHT / VIEW_EDGE + SHADOW_REACH + FIGURE_R, 9);
    console.log(`the cull's reach at night: ${night.toFixed(1)} m (the fog's ${(FOG_TAIL.to / NIGHT).toFixed(2)} m)`);
    expect(cullReach(new THREE.Fog(0, 5, 40))).toBeCloseTo(40 / VIEW_EDGE + SHADOW_REACH + FIGURE_R, 9);
    expect(cullReach(null)).toBe(Infinity);
    expect(cullReach(new THREE.FogExp2(0, 0))).toBe(Infinity);
  });

  test('VIEW_EDGE: the least view depth over ground distance of anything on the eye\'s level on screen, for every camera the game takes', () => {
    // three's fog, and fog first's tail, read the view depth (the distance along the eye's axis): toward a corner, with the
    // eye pitched to put the horizon on an edge, a thing is fogged by less than its distance. The least, by brute force.
    const least = (fov: number, aspect: number): number => {
      const cam = new THREE.PerspectiveCamera(fov, aspect, 0.1, 1e4), p = new THREE.Vector3(), q = new THREE.Vector3();
      let low = Infinity;
      for (let pitch = -80; pitch <= 80; pitch += 0.5) {
        cam.rotation.set(THREE.MathUtils.degToRad(pitch), 0, 0);
        cam.updateMatrixWorld();
        for (let yaw = -89.5; yaw <= 89.5; yaw += 0.25) {
          const a = THREE.MathUtils.degToRad(yaw);
          p.set(100 * Math.sin(a), 0, -100 * Math.cos(a)); // 100 m out on the eye's level
          q.copy(p).project(cam);
          if (Math.abs(q.x) > 1 || Math.abs(q.y) > 1 || Math.abs(q.z) > 1) continue; // off screen
          low = Math.min(low, -p.applyMatrix4(cam.matrixWorldInverse).z / 100);
        }
      }
      return low;
    };
    const widest = least(CULL_FOV, CULL_ASPECT);
    expect(widest).toBeGreaterThanOrEqual(VIEW_EDGE - 1e-9);
    expect(widest).toBeLessThan(VIEW_EDGE + 0.01); // the corner is reached: the bound is tight
    expect(least(VIEW_FOV, 2.4)).toBeGreaterThanOrEqual(VIEW_EDGE); // the player's eye, to 2.4:1 (21:9 and a little)
    expect(least(CULL_FOV, 1)).toBeGreaterThanOrEqual(VIEW_EDGE);
    // CULL_FOV is the widest any camera in the game takes: the player's VIEW_FOV and every story beat's fov.
    expect(VIEW_FOV).toBeLessThanOrEqual(CULL_FOV);
    const fovs = literalFovs();
    expect(fovs.length).toBeGreaterThan(3);
    expect(Math.max(...fovs)).toBeLessThanOrEqual(CULL_FOV);
  });

  test('SHADOW_REACH is the farthest a Husk\'s shadow falls from its feet: FIGURE_H under scene.ts\'s lowest casting light (10°)', () => {
    expect(SHADOW_REACH).toBeCloseTo(FIGURE_H / Math.tan(THREE.MathUtils.degToRad(10)), 9);
    expect(readFileSync('src/render/scene.ts', 'utf8')).toContain('const SHADOW_MIN_ELEVATION = THREE.MathUtils.degToRad(10);');
    expect(FIGURE_H).toBeGreaterThanOrEqual(HUSK_H);
  });

  /** The posed figure's reach round its feet (the farthest of its parts' spheres on the ground) and its top, under `pose`. */
  const reachOf = (pose: Float32Array, j = new Float32Array(POSED_FLOATS)): { r: number; top: number } => {
    const sp = huskSpheres();
    composeJoints(pose, 0, j, 0);
    let r = 0, top = -Infinity;
    for (let k = 0; k < JOINT_LEN; k++) {
      const o = k * 12, c = k * 4, x = sp[c], y = sp[c + 1], z = sp[c + 2];
      const X = j[o] * x + j[o + 1] * y + j[o + 2] * z + j[o + 3], Y = j[o + 4] * x + j[o + 5] * y + j[o + 6] * z + j[o + 7];
      const Z = j[o + 8] * x + j[o + 9] * y + j[o + 10] * z + j[o + 11];
      r = Math.max(r, Math.sqrt(X * X + Z * Z) + sp[c + 3]);
      top = Math.max(top, Y + sp[c + 3]);
    }
    return { r, top };
  };
  /** Every state of the motion over its length (6 s for a loop), at seven gait phases, five speeds and three seeds; and halfway crossfades between every two states. */
  const motionPoses = function* (): Generator<[string, Float32Array]> {
    const states = Object.keys(STATES) as MotionState[], packed = new Float32Array(POSE_LEN), a = newPose(), b = newPose(), w = newPose();
    for (const state of states) {
      const dur = STATES[state].dur || 6;
      for (let i = 0; i <= 40; i++) for (const gait of [0, 0.13, 0.27, 0.4, 0.55, 0.7, 0.85]) for (const v of [0, 1, 2, 3.5, 5.5]) for (const seed of [0.3, 3.71, 7.2]) {
        yield [`${state} ${((dur * i) / 40).toFixed(2)} s, gait ${gait}, ${v} m/s, seed ${seed}`, packPose(huskPose(state, (dur * i) / 40, gait, v, seed, a), packed)];
      }
    }
    for (const x of states) for (const y of states) for (let i = 0; i <= 8; i++) {
      huskPose(x, ((STATES[x].dur || 6) * i) / 8, 0.27, 2, 1.1, a);
      huskPose(y, ((STATES[y].dur || 6) * (8 - i)) / 8, 0.55, 2, 2.3, b);
      yield [`${x} into ${y}, ${i}`, packPose(crossfade(a, b, 0.5, w), packed)];
    }
  };

  test('FIGURE_R holds the posed figure round its feet: past every part\'s reach down the joint chain under POSE_LIMITS (fwd moves the pelvis off its root), and the motion\'s farthest', () => {
    // The bound: |fwd| at most, then each part's sphere's farthest from its pivot plus its pivots' links back to the
    // pelvis (a turn never lengthens a link). Exact for any pose inside POSE_LIMITS.
    const sp = huskSpheres(), parent = [-1, 0, 1, 1, 3, 1, 5, 0, 7, 8, 0, 10, 11], piv = PART_PIVOT;
    const link = (k: number, p: number): number => Math.hypot(piv[k * 3] - piv[p * 3], piv[k * 3 + 1] - piv[p * 3 + 1], piv[k * 3 + 2] - piv[p * 3 + 2]);
    let chain = 0;
    for (let k = 0; k < JOINT_LEN; k++) {
      let d = Math.hypot(sp[k * 4] - piv[k * 3], sp[k * 4 + 1] - piv[k * 3 + 1], sp[k * 4 + 2] - piv[k * 3 + 2]) + sp[k * 4 + 3];
      for (let j = k; parent[j] >= 0; j = parent[j]) d += link(j, parent[j]);
      chain = Math.max(chain, d);
    }
    const fwd = Math.max(-POSE_LIMITS.fwd[0], POSE_LIMITS.fwd[1]), bound = fwd + chain;
    let far = 0, at = '';
    for (const [name, pose] of motionPoses()) { const { r } = reachOf(pose); if (r > far) { far = r; at = name; } }
    console.log(`the posed figure's reach: ${far.toFixed(2)} m in the motion (${at}); ${bound.toFixed(2)} m bound under POSE_LIMITS; FIGURE_R ${FIGURE_R} m`);
    expect(bound).toBeLessThanOrEqual(FIGURE_R);
    expect(bound).toBeGreaterThan(FIGURE_R - 0.1); // tight: widened only as far as the bound
    expect(far).toBeLessThanOrEqual(bound);
    expect(far).toBeGreaterThan(2); // the old 2 m was short: the caught lunge and the sniff reach past it
    const rest = new Float32Array(POSE_LEN);
    expect(reachOf(rest).r).toBeLessThan(1); // the rest figure stands well inside it
  });

  test('FIGURE_H is the highest the motion stands a figure (arms up in the flush and the burn), with room: it sets the shadow\'s reach and the spill', () => {
    let high = 0, at = '';
    for (const [name, pose] of motionPoses()) { const { top } = reachOf(pose); if (top > high) { high = top; at = name; } }
    console.log(`the posed figure's top: ${high.toFixed(2)} m in the motion (${at}); FIGURE_H ${FIGURE_H} m`);
    expect(high).toBeLessThanOrEqual(FIGURE_H);
    expect(high).toBeGreaterThan(HUSK_H); // the old height was short of it
    expect(FIGURE_H - high).toBeLessThan(0.2);
  });

  test('before any eye is heard, every shown figure above the floor is packed, however far', () => {
    const f = [fig({ x: 1 }), fig({ x: 500 }), fig({ z: -5000 })], { scene, h } = inScene(f);
    scene.updateMatrixWorld();
    expect(h.count).toBe(3);
  });

  test('past cullReach from the eye last heard a figure is not packed, within it it is, every way round; the eye moved, the next sync follows', () => {
    const f: HerdFigure[] = [], { scene, h, eye } = inScene(f), R = cullReach(scene.fog);
    const near = ring(8, R - 0.05, 10, -5), far = ring(8, R + 0.05, 10, -5);
    for (let i = 0; i < 8; i++) f.push(far[i], near[i]); // interleaved: the kept ones are figures 1, 3, 5 …
    eye(10, -5);
    scene.updateMatrixWorld(); // the render's sync
    expect(h.count).toBe(8);
    for (let i = 0; i < 8; i++) expect(slot(h, i), `slot ${i}`).toEqual(slotOf(f[2 * i + 1]));
    eye(10 + 3 * R, -5); // the eye gone far off: none (2R out, the ring's far side)
    scene.updateMatrixWorld();
    expect(h.count).toBe(0);
    eye(10, -5);
    h.sync(f); // release's and revealAll's own sync cull the same way
    expect(h.count).toBe(8);
  });

  test('under a linear Fog the reach is its far; with no fog the eye culls nothing', () => {
    const f = [fig({ x: 0 }), fig({ x: 300 })];
    const lin = inScene(f, new THREE.Fog(0, 1, 30));
    lin.eye(0, 0);
    lin.scene.updateMatrixWorld();
    expect(lin.h.count).toBe(1);
    const clear = inScene(f, null);
    clear.eye(0, 0);
    clear.scene.updateMatrixWorld();
    expect(clear.h.count).toBe(2);
  });

  test('a herd that keeps nothing packs count 0 and draws nothing: its 5 draws and 2 casting go to 0, and nothing is uploaded', () => {
    const f = ring(6, 300), { scene, h, eye } = inScene(f);
    tell(h.root, HIGH);
    scene.updateMatrixWorld(); // no eye yet: all six
    expect(drawCost(h.root)).toEqual({ draws: 5, casting: 2, triangles: (6_920 + RAG_TRIANGLES) * 6 });
    eye(0, 0);
    const v = versions(h);
    scene.updateMatrixWorld();
    expect(h.count).toBe(0);
    for (const part of PARTS) expect(meshOf(h, part).count, part).toBe(0);
    expect(drawCost(h.root)).toEqual({ draws: 0, casting: 0, triangles: 0 });
    expect(castTriangles(h.root)).toBe(0);
    expect(versions(h)).toEqual(v); // count 0: nothing to send
    for (const part of PARTS) { // H12: still visible and never frustum culled, so the next one in reach is drawn at once
      expect(meshOf(h, part).visible, part).toBe(true);
      expect(meshOf(h, part).frustumCulled, part).toBe(false);
    }
  });

  test('zero-frame lag kept (H15): the eye heard, then the render, and a figure come within reach is packed on that render', () => {
    const R = cullReach(new THREE.FogExp2(0, NIGHT)), f = [fig({ x: R + 5 })], { scene, h, eye } = inScene(f);
    eye(0, 0);
    scene.updateMatrixWorld();
    expect(h.count).toBe(0);
    eye(10, 0); // the eye walks 10 m toward it; draw() tells the eye, then render() syncs
    scene.updateMatrixWorld();
    expect(h.count).toBe(1);
    expect(slot(h, 0)).toEqual(slotOf(f[0]));
  });
});

describe('the view cull (Part B): a figure outside the drawing camera\'s cone, past its shadow margin, is not packed', () => {
  /** A 90° story beat's half-width at 16:9, tan(45°) × 16/9 (the player's eye at 16:9 is about 1.24). */
  const WIDE = 16 / 9;
  const ahead = (x: number, z: number, halfTan = WIDE, eyeY: number = CONFIG.PLAYER.eye): GroundAhead => ({ x, z, halfTan, eyeY });
  /** The player's half-width at 16:9. */
  const PLAYER_T = Math.tan(THREE.MathUtils.degToRad(VIEW_FOV / 2)) * (16 / 9);
  /**
   * How far (dx, dz) lies from the cone about the unit (ax, az) of half-width atan(t), the eye included: 0 inside, else
   * the distance to the nearer edge ray. Written apart from inViewCone (vectors, a clamped projection), to check it by.
   */
  const toCone = (dx: number, dz: number, ax: number, az: number, t: number): number => {
    const c = 1 / Math.sqrt(1 + t * t), s = t * c, along = dx * ax + dz * az;
    if (along > 0 && Math.abs(dx * az - dz * ax) <= t * along) return 0;
    let best = Infinity;
    for (const side of [1, -1]) {
      const ex = ax * c - side * az * s, ez = az * c + side * ax * s, k = Math.max(0, dx * ex + dz * ez); // an edge ray
      best = Math.min(best, Math.hypot(dx - k * ex, dz - k * ez));
    }
    return best;
  };
  /** The screens the sweep holds for, width over height: portrait phones and windows to 32:9. */
  const ASPECTS = [0.5, 0.75, 1, 16 / 9, 2.4, 32 / 9];
  /**
   * The sweep: the player's VIEW_FOV and every story fov (the literal scan, widest first), at each of ASPECTS, every
   * pitch from −89° to 89°, a 33 × 33 grid of screen points, from every eye height a camera at or over the floor takes:
   * the player's, standing and crouched, and each eye.up in SCENES (so a new high or low shot widens the sweep), or the
   * heights in `ups`. Each ray met with the heights 0, FIGURE_H / 2 and FIGURE_H gives a point ahead of the eye: where a
   * shadow lands (the ground, a wall) and where a Husk's body is. Each within cullReach of the night's fog must lie in the
   * cone the cull is told, or within the spill it adds; that carries H12 too, since a body point in view then puts its
   * figure within FIGURE_R and the spill of the cone. `narrow` scales the half-width the cull is told, as a bug in it
   * would, and `short` the spill. It stops at `stop` misses: the misses, how many points were tried, and the eye heights.
   */
  const sweep = (o: { narrow?: number; short?: number; stop?: number; ups?: number[]; aspects?: number[] } = {}): { misses: string[]; tried: number; ups: number[] } => {
    const { narrow = 1, short = 1, stop = 12, aspects = ASPECTS } = o;
    const fovs = [...new Set([VIEW_FOV, ...literalFovs()])].sort((a, b) => b - a);
    const every = [...new Set([CONFIG.PLAYER.eye, CONFIG.CROUCH.eye, ...Object.values(SCENES).flatMap((s) => s!.camera.map((k) => k.eye.up ?? CONFIG.PLAYER.eye))])];
    const ups = (o.ups ?? every).filter((up) => up >= 0); // under the floor the scene tells no forward (scene.test.ts): reach alone
    const heights = [0, FIGURE_H / 2, FIGURE_H];
    const reach = cullReach(new THREE.FogExp2(0, NIGHT)), N = 33, YAW = 0.6; // a yaw off the axes
    const cam = new THREE.PerspectiveCamera(VIEW_FOV, 1, 0.1, 1e4), ray = new THREE.Vector3(), fwd = new THREE.Vector3();
    cam.rotation.order = 'YXZ'; // scene.ts's
    const misses: string[] = [];
    let tried = 0;
    for (const fov of fovs) {
      for (const aspect of aspects) {
        cam.fov = fov;
        cam.aspect = aspect;
        cam.updateProjectionMatrix();
        const t = Math.tan(THREE.MathUtils.degToRad(fov / 2)) * aspect * narrow;
        for (let pitch = -89; pitch <= 89; pitch++) {
          cam.rotation.set(THREE.MathUtils.degToRad(pitch), YAW, 0);
          cam.updateMatrixWorld();
          cam.getWorldDirection(fwd);
          const l = Math.hypot(fwd.x, fwd.z), ax = fwd.x / l, az = fwd.z / l;
          for (let i = 0; i < N; i++) {
            for (let j = 0; j < N; j++) {
              ray.set(-1 + (2 * i) / (N - 1), -1 + (2 * j) / (N - 1), 0.5).unproject(cam); // the eye at the origin: a point on the ray
              for (const up of ups) {
                const allow = spill(up, t) * short;
                for (const h of heights) {
                  const s = (h - up) / ray.y;
                  if (!(s > 0)) continue; // the height is behind the eye along this ray, or level with it
                  const dx = s * ray.x, dz = s * ray.z;
                  if (dx * dx + dz * dz > reach * reach) continue;
                  tried++;
                  if (inViewCone(dx, dz, ax, az, t, allow)) continue;
                  misses.push(`fov ${fov} at ${aspect.toFixed(2)}, pitch ${pitch}°, screen (${i}, ${j}), eye ${up} m, at ${h.toFixed(2)} m: ` +
                    `${toCone(dx, dz, ax, az, t).toFixed(2)} m outside (spill ${allow.toFixed(2)})`);
                  if (misses.length >= stop) return { misses, tried, ups };
                }
              }
            }
          }
        }
      }
    }
    return { misses, tried, ups };
  };
  /** Two figures 30 m either way of the eye along z: ahead of a camera facing −z, and behind it. */
  const pair = (): HerdFigure[] => [fig({ z: -30 }), fig({ z: 30, yaw: 1 })];
  /** Slot `i`'s place on the ground: its matrix's translation x and z. */
  const slotXZ = (h: HuskHerd, i: number): number[] => {
    const e = matrixAt(h, i).elements;
    return [e[12], e[14]];
  };

  test('inViewCone keeps what is ahead and what is near; drops what is behind and far; no ground forward culls nothing', () => {
    const m = VIEW_MARGIN, t = Math.tan(Math.PI / 4) * (16 / 9);
    expect(VIEW_MARGIN).toBeCloseTo(SHADOW_REACH + FIGURE_R, 12);
    expect(inViewCone(0, -30, 0, -1, t, m)).toBe(true); // ahead
    expect(inViewCone(0, 30, 0, -1, t, m)).toBe(false); // behind, far
    expect(inViewCone(0, 30, 0, 0, t, m)).toBe(true); // no ground forward
    expect(inViewCone(-60, 60, Math.SQRT1_2, -Math.SQRT1_2, t, m)).toBe(false); // behind a forward off the axes
    expect(inViewCone(60, -60, Math.SQRT1_2, -Math.SQRT1_2, t, m)).toBe(true);
  });

  test('BR2: the shadow margin: behind within it, or past an edge ray by less than it, is kept', () => {
    const m = VIEW_MARGIN, t = Math.tan(Math.PI / 4) * (16 / 9), e = Math.atan(t), d = 40;
    expect(inViewCone(0, m - 0.01, 0, -1, t, m)).toBe(true);
    expect(inViewCone(0, m + 0.01, 0, -1, t, m)).toBe(false);
    // `k` m out from the right edge ray, 40 m along it; and the same off the left one.
    const out = (k: number): [number, number] => [d * Math.sin(e) + k * Math.cos(e), -d * Math.cos(e) + k * Math.sin(e)];
    expect(inViewCone(...out(m - 0.01), 0, -1, t, m)).toBe(true);
    expect(inViewCone(...out(m + 0.01), 0, -1, t, m)).toBe(false);
    const [nx, nz] = out(m - 0.01), [fx, fz] = out(m + 0.01);
    expect([inViewCone(-nx, nz, 0, -1, t, m), inViewCone(-fx, fz, 0, -1, t, m)]).toEqual([true, false]);
  });

  test('BR2: the margin covers the core light, so a culled figure cannot light anything in view', () => {
    expect(SHADOW_REACH).toBeGreaterThanOrEqual(CORE_RANGE); // so VIEW_MARGIN ≥ CORE_RANGE + FIGURE_R
  });

  test('BR1: the cone holds for every camera the game draws with: any point of a Husk or its shadow on screen is in it, or within the spill the cull adds', () => {
    const { misses, tried, ups } = sweep();
    console.log(`the view cone's sweep: eye heights ${Math.min(...ups)}–${Math.max(...ups)} m, ${tried} points from the floor to a Husk's height`);
    expect(ups.length).toBeGreaterThan(3);
    expect(tried).toBeGreaterThan(1_000_000);
    expect(misses).toEqual([]);
  }, 360_000); // a million points and more: its own limit, past the 5 s default it sits on when the machine is shared. Raised from 30 s: the sweep runs once per scene eye height, and the beta's twenty ending scenes added many (24 s alone at load 13). From 120 s: a hosted runner took 114 and 117 s, and a slow one 199 s.

  test('BR1: the sweep has teeth: a cone told 0.8 of the half-width fails it, and on every screen a spill 5% short does (it reaches the worst corner)', () => {
    expect(sweep({ narrow: 0.8, stop: 1 }).misses).toHaveLength(1);
    for (const aspect of ASPECTS) expect(sweep({ short: 0.95, stop: 1, aspects: [aspect] }).misses, `${aspect}`).toHaveLength(1);
  });

  test('BR1: a story camera 12 m up passes the sweep (its spill widens the cull, as for Part C\'s ending slope), and a spill 5% short still fails it', () => {
    expect(spill(12, WIDE)).toBeGreaterThan(VIEW_MARGIN - FIGURE_R); // far past what the cone alone could hold (10 m up was, under HUSK_H's reach)
    expect(sweep({ ups: [12] }).misses).toEqual([]);
    expect(sweep({ ups: [12], short: 0.95, stop: 1 }).misses).toHaveLength(1);
  });

  test('the spill is the farthest a camera sees outside its cone, from the floor to FIGURE_H: looking straight down at CULL_FOV, the bottom corner', () => {
    const T = Math.tan(THREE.MathUtils.degToRad(CULL_FOV / 2));
    for (const t of [0.6, 1, PLAYER_T, WIDE, 2.4, 32 / 9]) {
      for (const eyeY of [0, 1, CONFIG.PLAYER.eye, 2.2, 5, 12]) {
        // Straight down the view's floor is a rectangle; its corner behind the eye is T drops back and t drops across,
        // from the eye's height over the floor, or (looking up) under FIGURE_H.
        const drop = Math.max(eyeY, FIGURE_H - eyeY);
        expect(spill(eyeY, t), `${t} at ${eyeY} m`).toBeCloseTo(toCone(drop * t, drop * T, 0, -1, t), 9);
      }
    }
    // It grows with the eye's height: a higher story camera widens the cull rather than breaking it.
    expect(spill(8, WIDE)).toBeGreaterThan(spill(2.2, WIDE));
    expect(spill(CONFIG.PLAYER.eye, PLAYER_T)).toBeGreaterThan(1.82); // the review's 1.82 m at MAX_PITCH, 16:9
  });

  /** A Sky as `skyAt`'s, with its light `deg` degrees up (a shadow-casting light lower than the sky ever takes). */
  const lowSky = (deg: number): Sky => {
    const e = THREE.MathUtils.degToRad(deg);
    return { ...skyAt({ day: 2, phase: 'night', t: 60 }), sunDir: { x: Math.cos(e), y: Math.sin(e), z: 0 } };
  };

  test('I2: every moment a Husk can be out, the night from the rise to its end and the dawn sink, its shadow fits the margin: a figure casting into view is kept', () => {
    // The eye at the origin facing −z; a figure straight behind it is that far from the cone. The margin must hold the
    // shadow (FIGURE_H under the sky's light), the figure's room and the camera's spill.
    const f = [fig()], { scene, h, eye, sky } = inScene(f), t = PLAYER_T, eyeY = CONFIG.PLAYER.eye;
    const moments: [('night' | 'dawn'), number][] = [];
    for (let s = CONFIG.NIGHTS.riseAt; s <= CONFIG.NIGHT; s += 0.05) moments.push(['night', s]);
    moments.push(['night', CONFIG.NIGHT]);
    for (let s = 0; s <= SINK_SECONDS; s += 0.05) moments.push(['dawn', s]);
    const misses: string[] = [];
    let lowest = 90, long = 0;
    for (const [phase, at] of moments) {
      const s = skyAt({ day: 3, phase, t: at }), d = s.sunDir, rise = Math.atan2(d.y, Math.hypot(d.x, d.z));
      const shadow = FIGURE_H / Math.tan(rise);
      lowest = Math.min(lowest, THREE.MathUtils.radToDeg(rise));
      if (shadow > SHADOW_REACH) long++;
      sky(s);
      eye(0, 0, ahead(0, -1, t, eyeY));
      (f[0] as { z: number }).z = Math.max(shadow, SHADOW_REACH) + FIGURE_R + spill(eyeY, t) - 0.01;
      scene.updateMatrixWorld();
      if (h.count !== 1 && misses.length < 8) misses.push(`${phase} ${at.toFixed(2)} s: light ${THREE.MathUtils.radToDeg(rise).toFixed(2)}°, shadow ${shadow.toFixed(1)} m`);
    }
    console.log(`the light while Husks are out: down to ${lowest.toFixed(2)}°; ${long} of ${moments.length} moments cast past SHADOW_REACH`);
    expect(lowest).toBeLessThan(10); // the walk reaches the low light the fixed margin missed
    expect(long).toBeGreaterThan(0);
    expect(misses).toEqual([]);
  });

  test('I2: the shadow reach is the light\'s, widened only, and capped at the shadow camera\'s depth (no longer shadow is drawn)', () => {
    const eyeY = CONFIG.PLAYER.eye, t = PLAYER_T, room = FIGURE_R + spill(eyeY, t);
    // The margin's shadow reach, measured: how far behind the eye (so that far from the cone) a figure is still kept,
    // less its room and the spill. No fog, so the reach cull keeps everything.
    const reachOf = (light: THREE.DirectionalLight | null, s: Sky): number => {
      const f = [fig()], { scene, h, eye, sky } = inScene(f, null, light);
      sky(s);
      eye(0, 0, ahead(0, -1, t, eyeY));
      const kept = (z: number): boolean => {
        (f[0] as { z: number }).z = z;
        scene.updateMatrixWorld();
        return h.count === 1;
      };
      let lo = 0, hi = 500;
      for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (kept(mid)) lo = mid; else hi = mid; }
      return lo - room;
    };
    const sun = (near: number, far: number): THREE.DirectionalLight => {
      const l = new THREE.DirectionalLight();
      l.shadow.camera.near = near;
      l.shadow.camera.far = far;
      return l;
    };
    const L3 = FIGURE_H / Math.tan(THREE.MathUtils.degToRad(3));
    expect(reachOf(sun(1, 400), lowSky(60))).toBeCloseTo(SHADOW_REACH, 6); // a high light: never below today's
    expect(reachOf(sun(1, 400), lowSky(6))).toBeCloseTo(FIGURE_H / Math.tan(THREE.MathUtils.degToRad(6)), 6);
    expect(reachOf(sun(1, 400), lowSky(3))).toBeCloseTo(L3, 6);
    expect(reachOf(sun(1, 21), lowSky(3))).toBeCloseTo(20, 6); // the box's depth: far − near
    expect(reachOf(sun(1, 11), lowSky(3))).toBeCloseTo(SHADOW_REACH, 6); // a box shorter than today's reach: widen only
    expect(reachOf(null, lowSky(3))).toBeCloseTo(L3, 6); // no light to read: the light's own
    expect(reachOf(sun(1, 400), lowSky(-2))).toBeCloseTo(399, 6); // a light under the horizon: the box's depth
  });

  test('I1: the player looking 80° down, facing −z: a Husk at (12.39, 13.84), whose shadow reaches ground in the screen\'s bottom corner, is packed', () => {
    // The bottom-right corner of that view meets the ground at (1.91, 0.79) from the eye, 1.82 m outside the cone; the
    // Husk is 16.74 m from it, inside SHADOW_REACH + FIGURE_R.
    const cam = new THREE.PerspectiveCamera(VIEW_FOV, 16 / 9, 0.1, 1e3), corner = new THREE.Vector3(1, -1, 0.5);
    cam.rotation.order = 'YXZ';
    cam.rotation.set(-THREE.MathUtils.degToRad(80), 0, 0);
    cam.updateMatrixWorld();
    corner.unproject(cam).multiplyScalar(CONFIG.PLAYER.eye / -corner.y);
    expect([corner.x, corner.z].map((v) => Number(v.toFixed(2)))).toEqual([1.91, 0.79]);
    expect(toCone(corner.x, corner.z, 0, -1, PLAYER_T)).toBeCloseTo(1.82, 2);
    expect(Math.hypot(12.39 - corner.x, 13.84 - corner.z)).toBeLessThan(VIEW_MARGIN);
    const f = [fig({ x: 12.39, z: 13.84 })], { scene, h, eye } = inScene(f);
    eye(0, 0, ahead(0, -1, PLAYER_T));
    scene.updateMatrixWorld();
    expect(h.count).toBe(1);
  });

  test('a herd that hears no ahead culls by reach alone, as today; told one, then none, it goes back to reach alone', () => {
    const f = pair(), { scene, h, eye } = inScene(f);
    eye(0, 0);
    scene.updateMatrixWorld();
    expect(meshOf(h, 'stone').count).toBe(2); // figures at (0, −30) and (0, 30)
    eye(0, 0, ahead(0, -1));
    scene.updateMatrixWorld();
    expect(h.count).toBe(1);
    eye(0, 0); // the look page's and the shots tools' two numbers
    scene.updateMatrixWorld();
    expect(h.count).toBe(2);
  });

  test('a herd told the ground forward packs only the figures in the cone or its margin, in order', () => {
    const f = pair(), { scene, h, eye } = inScene(f);
    eye(0, 0, ahead(0, -1));
    h.sync(f);
    expect(meshOf(h, 'stone').count).toBe(1);
    expect(slotXZ(h, 0)).toEqual([0, -30]);
    // Behind but within the margin, ahead but past the reach, ahead and off to the side: each kept one keeps its idle phase.
    f.push(fig({ x: 3, z: 10 }), fig({ z: -(cullReach(scene.fog) + 1) }), fig({ x: -25, z: -40, yaw: 2 }));
    scene.updateMatrixWorld();
    expect(h.count).toBe(3);
    expect([slot(h, 0), slot(h, 1), slot(h, 2)]).toEqual([slotOf(f[0]), slotOf(f[2]), slotOf(f[4])]);
  });

  test('BR3: the holder is copied, not kept: changing it after eye() changes nothing until the next eye()', () => {
    const f = pair(), { scene, h, eye } = inScene(f), holder = ahead(0, -1);
    eye(0, 0, holder);
    holder.z = 1;
    h.sync(f);
    expect(slotXZ(h, 0)).toEqual([0, -30]);
    scene.updateMatrixWorld();
    expect(slotXZ(h, 0)).toEqual([0, -30]);
    eye(0, 0, holder); // the next frame's
    scene.updateMatrixWorld();
    expect(slotXZ(h, 0)).toEqual([0, 30]);
  });

  test('BR4: H12 kept: every herd mesh stays frustumCulled false and visible, with the cull keeping some, none or all', () => {
    const f = pair(), { scene, h, eye } = inScene(f);
    // [eye x, eye z, facing x, facing z, kept]: the one ahead, the other, both (each 30 m off a side, within the margin of
    // an edge ray), and none (both behind an eye 60 m up the line).
    for (const [ex, ez, x, z, n] of [[0, 0, 0, -1, 1], [0, 0, 0, 1, 1], [0, 0, 1, 0, 2], [0, -60, 0, -1, 0]]) {
      eye(ex, ez, ahead(x, z));
      h.root.updateMatrixWorld();
      expect(h.count, `${[ex, ez, x, z]}`).toBe(n);
      for (const part of PARTS) {
        const mesh = meshOf(h, part);
        expect([mesh.frustumCulled, mesh.visible, mesh.count], part).toEqual([false, true, n]);
      }
    }
    scene.updateMatrixWorld();
    expect(h.count).toBe(0);
  });

  test('BR5: H15 kept: the facing turned, then the render, and the figure now ahead is packed on that render', () => {
    const f = pair(), { scene, h, eye } = inScene(f);
    eye(0, 0, ahead(0, -1));
    scene.updateMatrixWorld(); // the render's walk
    expect([h.count, ...slotXZ(h, 0)]).toEqual([1, 0, -30]);
    eye(0, 0, ahead(0, 1)); // a turn or a hard cut: no explicit sync between
    scene.updateMatrixWorld();
    expect([h.count, ...slotXZ(h, 0)]).toEqual([1, 0, 30]);
    expect(slot(h, 0)).toEqual(slotOf(f[1]));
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
    for (const name of ['sync(', 'write(', 'mark(', 'frame(', 'cullReach(', 'fogOf(', 'inViewCone(', 'hearEye(', 'spill(', 'hearSky(', 'shadowReach(', 'boxDepth(', 'composeJoints(', 'restJoints(', 'crackGain(', 'posedTop(']) expect(code, name).toContain(name);
    // The joint texture goes up whole (needsUpdate only): three's texture range list allocates as its attributes' does.
    expect(code).toContain('this.joints.needsUpdate = true;');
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

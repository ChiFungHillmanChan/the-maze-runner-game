import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { BASE_PROPS, footprint } from '../../src/core/baseLayout';
import { CONFIG } from '../../src/config';
import {
  BROWN_GOAT, COATS, GOAT_COUNT, GOAT_KEY, GREY_GOAT, Goats, MODEL_TINTS, PART, SPEED_SPAN, STRIDE, TURN_RATE, WALK_FROM, WALK_TO, goatGeometry, goatLife,
  goatMood, goatSpeed, goatSpot, smoothYaw, strideStep, turnBetween, type GoatLife, type GoatMood,
} from '../../src/render/animals';
import { readFileSync } from 'node:fs';
import type { Aware } from '../../src/render/gfx/aware';
import { presetValues } from '../../src/render/gfx/settings';
import { GOAT_SKIN_KEY, GRAZE_DOWN, GoatRig, type GoatPoseIn } from '../../src/render/goatRig';
import { decodeProps } from '../../src/render/propsFile';
import { PropsAtlas } from '../../src/render/propsLoad';

const DEVICE = { touch: false, shortSide: 1080 };

// The goats in the pen (Task 11): a pure path each, drawn as one instanced mesh.

const PEN = footprint(BASE_PROPS.find((p) => p.kind === 'pen')!);

describe('goats', () => {
  test('goats stay in the pen', () => {
    expect(GOAT_COUNT).toBe(5);
    const inner = { minX: PEN.minX + 0.5, maxX: PEN.maxX - 0.5, minZ: PEN.minZ + 0.5, maxZ: PEN.maxZ - 0.5 };
    const bad: string[] = [];
    for (let k = 0; k < 500; k++) {
      const seconds = k * 7.31;
      for (let i = 0; i < GOAT_COUNT; i++) {
        const g = goatSpot(i, seconds, PEN);
        expect(Number.isFinite(g.x) && Number.isFinite(g.z) && Number.isFinite(g.yaw)).toBe(true);
        if (!(g.x >= inner.minX && g.x <= inner.maxX && g.z >= inner.minZ && g.z <= inner.maxZ)) bad.push(`goat ${i} at ${seconds}: ${g.x}, ${g.z}`);
      }
    }
    expect(bad.slice(0, 10), `${bad.length} outside`).toEqual([]);
  });

  test('they amble: each moves on, no faster than a walk, facing the way it goes, and no two stand together', () => {
    const DT = 0.1;
    for (let i = 0; i < GOAT_COUNT; i++) {
      let moved = 0;
      for (let t = 0; t < 120; t += DT) {
        const a = goatSpot(i, t, PEN), b = goatSpot(i, t + DT, PEN);
        const d = Math.hypot(b.x - a.x, b.z - a.z);
        expect(d / DT, `goat ${i} at ${t}`).toBeLessThan(1.2);
        moved += d;
        if (d > 1e-3) {
          // Facing along the way: the player's yaw, forward (sin yaw, -cos yaw).
          const along = ((b.x - a.x) * Math.sin(a.yaw) - (b.z - a.z) * Math.cos(a.yaw)) / d;
          expect(along, `goat ${i} at ${t}`).toBeGreaterThan(0.9);
        }
      }
      expect(moved, `goat ${i}`).toBeGreaterThan(10);
    }
    for (let t = 0; t < 600; t += 1.7) {
      for (let i = 0; i < GOAT_COUNT; i++) for (let j = i + 1; j < GOAT_COUNT; j++) {
        const a = goatSpot(i, t, PEN), b = goatSpot(j, t, PEN);
        expect(Math.hypot(a.x - b.x, a.z - b.z), `goats ${i} and ${j} at ${t}`).toBeGreaterThan(0.6);
      }
    }
  });

  test('one instanced draw of five, each placed where goatSpot says', () => {
    const goats = new Goats(PEN);
    expect(goats).toBeInstanceOf(THREE.InstancedMesh);
    expect(goats.count).toBe(GOAT_COUNT);
    goats.update(42);
    const m = new THREE.Matrix4(), at = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    for (let i = 0; i < GOAT_COUNT; i++) {
      goats.getMatrixAt(i, m);
      m.decompose(at, q, sc);
      const g = goatSpot(i, 42, PEN);
      expect(at.x).toBeCloseTo(g.x, 5);
      expect(at.z).toBeCloseTo(g.z, 5);
      expect(at.y).toBeGreaterThanOrEqual(0);
    }
    goats.dispose();
  });

  // Task 14: the goats in look C's materials. Counted before the edit: one InstancedMesh, casting and taking shadows.
  test('the goats are one instanced mesh that casts and takes shadows, in a smooth standard material', () => {
    const goats = new Goats(PEN);
    const meshes: THREE.Mesh[] = [];
    goats.traverse((o) => { if (o instanceof THREE.Mesh) meshes.push(o); });
    expect(meshes).toEqual([goats]);
    expect(goats.castShadow).toBe(true);
    expect(goats.receiveShadow).toBe(true);
    const mat = goats.material as THREE.MeshStandardMaterial;
    expect(mat).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(mat.flatShading).toBe(false);
    expect(mat.vertexColors).toBe(true);
    expect(mat.map).toBeNull();
    goats.dispose();
  });

  test("a goat takes smooth normals: its body's faces share their corners (indexed), each corner one normal", () => {
    const goats = new Goats(PEN);
    const g = goats.geometry, idx = g.getIndex()!, part = g.getAttribute('aPart');
    expect(idx).not.toBeNull();
    // Count the body's corners used by more than one of its triangles: shared, so the light rolls over them.
    const uses = new Map<number, number>();
    for (let k = 0; k < idx.count; k++) {
      const v = idx.getX(k);
      if (part.getX(v) === PART.body) uses.set(v, (uses.get(v) ?? 0) + 1);
    }
    expect([...uses.values()].filter((n) => n >= 3).length).toBeGreaterThan(50);
    goats.dispose();
  });

  // Base detail part 5: the goat is a better code-built one (horns, beard, hooves, its ears; the grey goat's torn), and
  // it is posed in the vertex shader, still one instanced draw and one shadow call. Today's was 200 triangles; this is
  // under 1500 a goat, five goats: under 7500 in the draw.
  test('the new goat: every part there, within its triangles, standing on the ground under 1.15 m', () => {
    const g = goatGeometry();
    const part = g.getAttribute('aPart'), pos = g.getAttribute('position');
    expect(g.getAttribute('aTip')).toBeDefined();
    expect(part.count).toBe(pos.count);
    const parts = new Set<number>();
    for (let i = 0; i < part.count; i++) parts.add(part.getX(i));
    expect([...parts].sort((a, b) => a - b)).toEqual(Object.values(PART).sort((a, b) => a - b));
    expect(g.getIndex()!.count / 3).toBeLessThan(1500);
    g.computeBoundingBox();
    expect(g.boundingBox!.min.y).toBeGreaterThanOrEqual(-0.002);
    expect(g.boundingBox!.min.y).toBeLessThan(0.01); // its hooves on the ground
    expect(g.boundingBox!.max.y).toBeLessThan(1.15);
    // The horns and the beard are on the head.
    let horn = 0, beard = 0;
    for (let i = 0; i < pos.count; i++) {
      if (part.getX(i) !== PART.head) continue;
      if (pos.getY(i) > 1.0) horn++;
      if (pos.getY(i) < 0.8) beard++;
    }
    expect(horn).toBeGreaterThan(0);
    expect(beard).toBeGreaterThan(0);
    g.dispose();
  });

  test('five coats, and only the grey goat has a torn ear', () => {
    const goats = new Goats(PEN);
    expect(COATS).toHaveLength(GOAT_COUNT);
    const c = new THREE.Color();
    for (let i = 0; i < GOAT_COUNT; i++) {
      goats.getColorAt(i, c);
      expect(c.getHex(), `goat ${i}`).toBe(new THREE.Color(COATS[i]).getHex());
    }
    const torn = goats.geometry.getAttribute('aTorn');
    expect(torn).toBeInstanceOf(THREE.InstancedBufferAttribute);
    for (let i = 0; i < GOAT_COUNT; i++) expect(torn.getX(i), `goat ${i}`).toBe(i === GREY_GOAT ? 1 : 0);
    goats.dispose();
  });

  test('posed in the vertex shader: its own program and depth material, the pose as instance attributes', () => {
    const goats = new Goats(PEN);
    const mat = goats.material as THREE.MeshStandardMaterial;
    expect(mat.customProgramCacheKey()).toBe(GOAT_KEY);
    expect(goats.customDepthMaterial).toBeInstanceOf(THREE.MeshDepthMaterial);
    expect(goats.customDepthMaterial!.customProgramCacheKey()).toBe(`${GOAT_KEY}:depth`);
    const shader = { vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: '', uniforms: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
    mat.onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer);
    expect(shader.vertexShader).toContain('goatPose(transformed');
    expect(shader.vertexShader).toContain('goatPose(gtP, objectNormal');
    const depth = { vertexShader: THREE.ShaderLib.depth.vertexShader, fragmentShader: '', uniforms: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
    goats.customDepthMaterial!.onBeforeCompile(depth, undefined as unknown as THREE.WebGLRenderer);
    expect(depth.vertexShader).toContain('goatPose(transformed');
    for (const name of ['aGait', 'aLife']) {
      const a = goats.geometry.getAttribute(name);
      expect(a, name).toBeInstanceOf(THREE.InstancedBufferAttribute);
      expect(a.itemSize, name).toBe(4);
      expect(a.count, name).toBe(GOAT_COUNT);
    }
    goats.dispose();
  });
});

describe("the goats' pose, pure", () => {
  test('goatSpeed is the ground covered either side; it stays a walk and falls near still when the pace drops', () => {
    for (let i = 0; i < GOAT_COUNT; i++) {
      let slow = Infinity, fast = 0;
      for (let t = 0; t < 120; t += 0.37) {
        const v = goatSpeed(i, t, PEN);
        const a = goatSpot(i, t - SPEED_SPAN / 2, PEN), b = goatSpot(i, t + SPEED_SPAN / 2, PEN);
        expect(v).toBeCloseTo(Math.hypot(b.x - a.x, b.z - a.z) / SPEED_SPAN, 9);
        slow = Math.min(slow, v);
        fast = Math.max(fast, v);
      }
      expect(fast, `goat ${i}`).toBeLessThan(1.2);
      expect(fast, `goat ${i}`).toBeGreaterThan(WALK_TO);
      expect(slow, `goat ${i}`).toBeLessThan(WALK_FROM); // it stops to graze or stand
    }
  });

  test('goatMood: the three weights sum to 1; a walking goat walks; a still one grazes or idles, each in long bouts', () => {
    const m: GoatMood = { walk: 0, graze: 0, idle: 0 };
    for (let i = 0; i < GOAT_COUNT; i++) {
      let grazed = false, idled = false;
      for (let t = 0; t < 200; t += 0.5) {
        for (const v of [0, 0.03, 0.1, 0.2, 0.5]) {
          goatMood(i, t, v, m);
          expect(m.walk + m.graze + m.idle).toBeCloseTo(1, 9);
          for (const w of [m.walk, m.graze, m.idle]) expect(w).toBeGreaterThanOrEqual(0);
        }
        expect(goatMood(i, t, 0.5, m).walk).toBe(1);
        goatMood(i, t, 0, m);
        expect(m.walk).toBe(0);
        if (m.graze > 0.9) grazed = true;
        if (m.idle > 0.9) idled = true;
      }
      expect(grazed && idled, `goat ${i}`).toBe(true);
    }
  });

  test('strideStep: the legs turn a cycle a stride of ground, none standing still, kept in 0..2π', () => {
    expect(strideStep(0, 0, 1)).toBe(0);
    expect(strideStep(1, 0, 5)).toBe(1);
    expect(strideStep(0, STRIDE / 4, 1)).toBeCloseTo(Math.PI / 2, 9);
    let p = 0;
    for (let k = 0; k < 100; k++) {
      p = strideStep(p, 0.4, 0.1);
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThan(Math.PI * 2);
    }
    // 4 m at 0.4 m/s: 4 / STRIDE cycles.
    const cycles = 4 / STRIDE;
    expect(p).toBeCloseTo((cycles - Math.floor(cycles)) * Math.PI * 2, 6);
  });

  test('smoothYaw turns the short way round, never past its target, and gets there', () => {
    expect(turnBetween(0.1, -0.1)).toBeCloseTo(0.2, 9);
    expect(turnBetween(3, -3)).toBeCloseTo(6 - Math.PI * 2, 9); // across ±π, the short way
    let y = 3;
    const target = -3; // 0.28 rad away, across π
    for (let k = 0; k < 120; k++) {
      const next = smoothYaw(y, target, 1 / 60);
      expect(Math.abs(turnBetween(target, next))).toBeLessThanOrEqual(Math.abs(turnBetween(target, y)) + 1e-12);
      expect(next).toBeGreaterThanOrEqual(y); // up through π, not back down through 0
      y = next;
    }
    expect(Math.abs(turnBetween(target, y))).toBeLessThan(0.28 * Math.exp(-TURN_RATE * 2) * 1.05);
    expect(smoothYaw(1, 2, 0)).toBe(1);
  });

  test('goatLife: an idle goat looks about, a grazing one chews, a walking one does neither; tails and ears flick now and then', () => {
    const life: GoatLife = { turn: 0, chew: 0, tail: 0, ears: 0 };
    const walking = { walk: 1, graze: 0, idle: 0 }, grazing = { walk: 0, graze: 1, idle: 0 }, idle = { walk: 0, graze: 0, idle: 1 };
    for (let i = 0; i < GOAT_COUNT; i++) {
      let turned = 0, chewed = 0, tails = 0, ears = 0;
      for (let t = 0; t < 60; t += 0.05) {
        goatLife(i, t, walking, life);
        expect(life.turn).toBeCloseTo(0, 12);
        expect(life.chew).toBeCloseTo(0, 12);
        goatLife(i, t, idle, life);
        expect(Math.abs(life.turn)).toBeLessThanOrEqual(0.7);
        turned = Math.max(turned, Math.abs(life.turn));
        goatLife(i, t, grazing, life);
        expect(life.turn).toBeCloseTo(0, 12);
        chewed = Math.max(chewed, life.chew);
        for (const v of [life.chew, life.tail, life.ears]) expect(v >= 0 && v <= 1).toBe(true);
        if (life.tail > 0.5) tails++;
        if (life.ears > 0.5) ears++;
      }
      expect(turned, `goat ${i}`).toBeGreaterThan(0.3);
      expect(chewed, `goat ${i}`).toBeGreaterThan(0.9);
      // Now and then: some of the time, never most of it.
      expect(tails, `goat ${i}`).toBeGreaterThan(0);
      expect(tails, `goat ${i}`).toBeLessThan(1200 * 0.25);
      expect(ears, `goat ${i}`).toBeGreaterThan(0);
      expect(ears, `goat ${i}`).toBeLessThan(1200 * 0.25);
    }
  });

  test('update poses each goat for its speed and mood, smooths its facing, and holds the pose beyond the animate distance', () => {
    const goats = new Goats(PEN);
    const gait = goats.geometry.getAttribute('aGait');
    goats.update(10);
    const m: GoatMood = { walk: 0, graze: 0, idle: 0 };
    for (let i = 0; i < GOAT_COUNT; i++) {
      goatMood(i, 10, goatSpeed(i, 10, PEN), m);
      expect(gait.getY(i)).toBeCloseTo(m.walk, 5);
      expect(gait.getZ(i)).toBeCloseTo(m.graze, 5);
      expect(gait.getW(i)).toBeCloseTo(m.idle, 5);
    }
    // A frame on, the facing comes round toward the way, not snapped to it.
    const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), e = new THREE.Euler();
    goats.getMatrixAt(0, mat);
    mat.decompose(p, q, s);
    const before = e.setFromQuaternion(q, 'YXZ').y;
    goats.update(10 + 1 / 60);
    goats.getMatrixAt(0, mat);
    mat.decompose(p, q, s);
    const after = e.setFromQuaternion(q, 'YXZ').y;
    expect(Math.abs(turnBetween(after, before))).toBeLessThan(0.2);
    // An eye far off: the goats still go where goatSpot says, but hold their pose.
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(PEN.maxX + 500, 2, PEN.maxZ + 500);
    cam.updateMatrixWorld();
    goats.onBeforeRender(undefined as never, undefined as never, cam, undefined as never, undefined as never, undefined as never);
    const held = Array.from({ length: GOAT_COUNT * 4 }, (_, k) => (gait.array as Float32Array)[k]);
    goats.update(30);
    expect(Array.from(gait.array as Float32Array)).toEqual(held);
    for (let i = 0; i < GOAT_COUNT; i++) {
      goats.getMatrixAt(i, mat);
      mat.decompose(p, q, s);
      expect(p.x).toBeCloseTo(goatSpot(i, 30, PEN).x, 5);
      expect(goats.animates(i)).toBe(false);
    }
    // Near again: posed again. A shadow's camera is no eye.
    cam.position.set((PEN.minX + PEN.maxX) / 2, 2, PEN.maxZ + 3);
    cam.updateMatrixWorld();
    goats.onBeforeRender(undefined as never, undefined as never, cam, undefined as never, undefined as never, undefined as never);
    const shadowCam = new THREE.OrthographicCamera();
    shadowCam.position.set(9999, 0, 9999);
    shadowCam.updateMatrixWorld();
    goats.onBeforeRender(undefined as never, undefined as never, shadowCam, undefined as never, undefined as never, undefined as never);
    for (let i = 0; i < GOAT_COUNT; i++) expect(goats.animates(i)).toBe(true);
    goats.update(30.5);
    expect(Array.from(gait.array as Float32Array)).not.toEqual(held);
    goats.dispose();
  });

  test('the animate distance follows the graphics values: Low animates nearer than High', () => {
    const goats = new Goats(PEN);
    const aware = goats.userData.aware as Aware;
    const mid = { x: (PEN.minX + PEN.maxX) / 2, z: (PEN.minZ + PEN.maxZ) / 2 };
    const cam = new THREE.PerspectiveCamera();
    const d = (CONFIG.PEOPLE.draw.animate.low + CONFIG.PEOPLE.draw.animate.high) / 2;
    cam.position.set(mid.x, 2, mid.z + d);
    cam.updateMatrixWorld();
    goats.onBeforeRender(undefined as never, undefined as never, cam, undefined as never, undefined as never, undefined as never);
    aware.graphics!(presetValues('high', DEVICE));
    const high = Array.from({ length: GOAT_COUNT }, (_, i) => goats.animates(i));
    aware.graphics!(presetValues('low', DEVICE));
    const low = Array.from({ length: GOAT_COUNT }, (_, i) => goats.animates(i));
    expect(high.filter(Boolean).length).toBeGreaterThan(low.filter(Boolean).length);
    goats.dispose();
  });

  // ---- the model (base detail batch 2): the props file's rigged goat, posed in code and skinned on the GPU

  const file = readFileSync('src/render/baked/props.bin');
  const props = () => decodeProps(new Uint8Array(file.buffer, file.byteOffset, file.byteLength));
  const still: GoatPoseIn = { clip: 0, walk: 0, down: 0, turn: 0, chew: 0.5, seconds: 0 };
  /** Rig `r`'s skin matrices for pose `p`. */
  const posed = (r: GoatRig, p: Partial<GoatPoseIn>): Float32Array => {
    const out = new Float32Array(r.joints * 16);
    r.pose({ ...still, ...p }, out, 0);
    return out;
  };
  const near = (a: Float32Array, b: Float32Array, eps = 1e-5): boolean => a.every((x, i) => Math.abs(x - b[i]) <= eps);

  test('the props file has the goat rigged: its skin, 33 joints and a looping walk of a stride a loop', () => {
    const p = props(), g = p.geometry.get('goat')!, rig = p.rigs!.get('goat')!;
    expect(g.getIndex()!.count / 3).toBeLessThanOrEqual(6000);
    expect(g.getAttribute('skinIndex').itemSize).toBe(4);
    expect(rig.names).toHaveLength(33);
    for (const n of ['Root', 'Spine_0', 'Spine_1', 'bone_4', 'bone_6', 'bone_8']) expect(rig.names, n).toContain(n);
    expect(rig.names.filter((n) => /Limb_3$/.test(n))).toHaveLength(4); // a hoof a leg
    // the clip: from 0, rising, its last key its first (a loop); a stride of a goat's walk
    expect(rig.times[0]).toBe(0);
    expect(rig.stride).toBeGreaterThan(0.2);
    expect(rig.stride).toBeLessThan(0.8);
    // it loops: its last key comes back to within about a frame's turn of its first, at every joint
    const J = rig.names.length, K = rig.times.length;
    let gap = 0;
    for (let i = 0; i < J * 4; i++) {
      const a = rig.rotations[i], b = rig.rotations[(K - 1) * J * 4 + i];
      gap = Math.max(gap, Math.min(Math.abs(a - b), Math.abs(a + b)));
    }
    expect(gap).toBeLessThan(0.05);
  });

  test('a still goat stands in the walk\'s first frame wherever its clip is, and a walking one moves its legs', () => {
    const r = new GoatRig(props().rigs!.get('goat')!);
    const first = posed(r, { clip: 0, walk: 1 });
    expect(near(posed(r, { clip: 1.1 }), first)).toBe(true);
    expect(near(posed(r, { clip: 1.1, walk: 1 }), first, 1e-3)).toBe(false);
    // stood on its hooves: none far below the ground, and its top at its size
    const rig = props().rigs!.get('goat')!, g = props().geometry.get('goat')!;
    expect(props().entries.find((e) => e.id === 'goat')!.bounds.min[1]).toBeCloseTo(0, 3);
    expect(props().entries.find((e) => e.id === 'goat')!.bounds.max[1]).toBeCloseTo(0.95, 2);
    expect(rig.root.length).toBe(16);
    expect(g.getAttribute('position').count).toBeGreaterThan(0);
  });

  test('grazing bends its neck and head down by GRAZE_DOWN; idling turns its head; the breath scales the barrel alone', () => {
    const r = new GoatRig(props().rigs!.get('goat')!);
    const head = r.rig.names.indexOf('bone_8'), base = r.rig.names.indexOf('bone_4'), muzzle = r.rig.names.indexOf('bone_9');
    const up = new THREE.Vector3(), down = new THREE.Vector3(), b = new THREE.Vector3();
    posed(r, {});
    r.jointAt(head, up);
    r.jointAt(base, b);
    posed(r, { down: 1 });
    r.jointAt(head, down);
    expect(down.y).toBeLessThan(up.y - 0.05);
    // the head turns about the neck's base, a share of GRAZE_DOWN there (the rest further up): at least that much
    const a = Math.atan2(up.y - b.y, up.z - b.z) - Math.atan2(down.y - b.y, down.z - b.z);
    expect(a).toBeGreaterThan(GRAZE_DOWN * 0.45 - 0.01);
    expect(a).toBeLessThan(GRAZE_DOWN + 0.01);
    // idle: + turns it to its left (+x, facing +z): its muzzle's joint swings that way
    posed(r, {});
    const ahead = r.jointAt(muzzle, new THREE.Vector3());
    posed(r, { turn: 0.5 });
    expect(r.jointAt(muzzle, new THREE.Vector3()).x).toBeGreaterThan(ahead.x + 0.01);
    // breath: the barrel's skin changes over a breath, a hoof's not
    const hoof = r.rig.names.indexOf('0_Left_Limb_3'), spine = r.rig.names.indexOf('Spine_1');
    const s0 = posed(r, { seconds: 0 }), s1 = posed(r, { seconds: 0.9 });
    expect(near(s0.subarray(spine * 16, spine * 16 + 16), s1.subarray(spine * 16, spine * 16 + 16))).toBe(false);
    expect(near(s0.subarray(hoof * 16, hoof * 16 + 16), s1.subarray(hoof * 16, hoof * 16 + 16))).toBe(true);
  });

  test('once the props file is in, the goats are its model: still one instanced draw of five, skinned from a bones texture', () => {
    const goats = new Goats(PEN), p = props(), atlas = new PropsAtlas(p);
    const aware = goats.userData.aware as Aware;
    aware.graphics!(presetValues('high', DEVICE));
    goats.update(42);
    goats.useProps(p, atlas);
    expect(goats.modelled).toBe(true);
    expect(goats).toBeInstanceOf(THREE.InstancedMesh);
    expect(goats.count).toBe(GOAT_COUNT);
    expect(goats.geometry.getIndex()!.count / 3).toBe(p.entries.find((e) => e.id === 'goat')!.tris);
    expect(goats.geometry.getAttribute('aRow').count).toBe(GOAT_COUNT);
    expect(goats.geometry).not.toBe(p.geometry.get('goat')); // a copy: the file's own is left as it is
    const m = goats.material as THREE.MeshStandardMaterial;
    expect(m.customProgramCacheKey()).toBe(GOAT_SKIN_KEY);
    expect(m.map).toBe(atlas.material.map);
    expect(goats.customDepthMaterial!.customProgramCacheKey()).toBe(`${GOAT_SKIN_KEY}:depth`);
    // every goat's row written, its place still goatSpot's
    const bones = goats.bones!, data = bones.image.data as Float32Array, row = goats.rig!.joints * 16;
    expect([bones.image.width, bones.image.height]).toEqual([goats.rig!.joints * 4, GOAT_COUNT]);
    for (let i = 0; i < GOAT_COUNT; i++) expect(data.subarray(i * row, (i + 1) * row).some((x) => x !== 0), `goat ${i}`).toBe(true);
    // a second arrival changes nothing
    const geo = goats.geometry;
    goats.useProps(p, atlas);
    expect(goats.geometry).toBe(geo);
    // casting on High, not on Low (as the ripe crops)
    expect(goats.castShadow).toBe(true);
    aware.graphics!(presetValues('low', DEVICE));
    expect(goats.castShadow).toBe(false);
    goats.dispose();
    atlas.dispose();
  });

  test('the bones are uploaded only when a goat is posed: none past the animate distance, none out of view on Low', () => {
    const goats = new Goats(PEN), p = props(), atlas = new PropsAtlas(p);
    const aware = goats.userData.aware as Aware;
    aware.graphics!(presetValues('low', DEVICE));
    goats.useProps(p, atlas);
    const bones = goats.bones!, mid = goats.boundingSphere!.center;
    const camera = new THREE.PerspectiveCamera(60, 1.6, 0.1, 500);
    const look = (x: number, z: number, atX: number, atZ: number) => {
      camera.position.set(x, 1.6, z);
      camera.lookAt(atX, 1, atZ);
      camera.updateMatrixWorld();
      goats.onBeforeRender(null as never, null as never, camera, null as never, null as never, null as never);
    };
    const uploads = (at: number) => {
      const v = bones.version;
      goats.update(at);
      return bones.version - v;
    };
    // near and looking at the pen: posed and uploaded
    look(mid.x, mid.z + 6, mid.x, mid.z);
    expect(uploads(50)).toBe(1);
    // far off: every goat holds its pose, nothing uploaded
    look(mid.x, mid.z + 200, mid.x, mid.z);
    expect(uploads(50.1)).toBe(0);
    // near but looking away, on Low (no goat casts): nothing uploaded
    look(mid.x, mid.z + 6, mid.x, mid.z + 60);
    expect(uploads(50.2)).toBe(0);
    // on High a goat out of view still casts a shadow into it: posed
    aware.graphics!(presetValues('high', DEVICE));
    expect(uploads(50.3)).toBe(1);
    goats.dispose();
    atlas.dispose();
  });

  test('the modelled goats are tinted near white, each a little warmer or cooler, but for one brown', () => {
    expect(MODEL_TINTS.length).toBe(GOAT_COUNT);
    MODEL_TINTS.forEach((t, i) => {
      // near white, but for the one brown goat: warmer (red over blue) and darker
      if (i === BROWN_GOAT) expect(t[0] > t[2] && Math.max(...t) < 0.85).toBe(true);
      else for (const c of t) expect(c >= 0.85 && c <= 1).toBe(true);
    });
    expect(new Set(MODEL_TINTS.map((t) => t.join())).size).toBe(GOAT_COUNT);
  });

  test('a modelled goat that starts to graze puts its head down over GRAZE_TIME s, not at once', () => {
    const goats = new Goats(PEN), p = props(), atlas = new PropsAtlas(p);
    goats.useProps(p, atlas);
    const mood = { walk: 0, graze: 0, idle: 0 };
    // the last goat's first start of a graze bout past a minute (the rig's joints are left as the last goat posed has them)
    const i = GOAT_COUNT - 1;
    let at = 60, was = 1; // a rise through 0.5 from below, not a bout already on
    for (; at < 3600; at += 0.05) {
      goatMood(i, at, goatSpeed(i, at, PEN), mood);
      if (was <= 0.5 && mood.graze > 0.5) break;
      was = mood.graze;
    }
    const head = goats.rig!.rig.names.indexOf('bone_8'), y = (): number => goats.rig!.jointAt(head, new THREE.Vector3()).y;
    goats.update(at - 2);
    for (let t = at - 2; t < at - 0.05; t += 0.05) goats.update(t);
    const top = y();
    goats.update(at + 0.25);
    const mid = y();
    for (let t = at + 0.25; t <= at + 1; t += 0.05) goats.update(t);
    const low = y();
    expect(mid).toBeLessThan(top - 0.01);
    expect(low).toBeLessThan(mid - 0.01);
    goats.dispose();
    atlas.dispose();
  });
});


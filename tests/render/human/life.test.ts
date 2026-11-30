import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { beforeAll, describe, expect, test } from 'vitest';
import { blinkAmount } from '../../../src/people/faces';
import { applyLife } from '../../../src/render/human/life';
import type { HumanUniforms } from '../../../src/render/human/lookB';
import { LIFE, lifeStep, type LifeOut, type LifeState } from '../../../src/render/human/pure/life';
import {
  applyHip, groundBody, makePose, normaliseRig, PACK_MAP, POSE_JOINTS, restorePose, retargetClip, savePose, sourceRig, type HumanRig,
} from '../../../src/render/human/rig';
import { BRAM, everyFifth, lod, lowest, parseGlb, poser, skinnedUnder, skinOf, type Skin } from './helpers';

// Life after the mixer: breath, a shift of weight, the eyes and then the head to the player within 4 m, and the blink.
// lifeStep (pure/life.ts) turns the eye's place and the clock into the frame's numbers; applyLife (life.ts) puts them on
// the bones and the face's holders, after applyHip and before groundBody.

const DT = 1 / 60;
const SEED = 0x2f6b1c3d;
const ANGLES = ['yaw', 'pitch', 'eyeYaw', 'eyePitch'] as const;

const newState = (s: Partial<LifeState> = {}): LifeState => ({ yaw: 0, pitch: 0, eyeYaw: 0, eyePitch: 0, ...s });
const newOut = (o: Partial<LifeOut> = {}): LifeOut => ({
  breath: 0, sway: 0, neckYaw: 0, neckPitch: 0, headYaw: 0, headPitch: 0, eyeYaw: 0, eyePitch: 0, blink: 0, ...o,
});
const newUniforms = (): HumanUniforms => ({ blink: { value: 0 }, jaw: { value: 0.42 }, gaze: { value: new THREE.Vector2(9, 9) } });

/**
 * The eye `dist` metres from the head, `bearing` radians off the body's facing (+ toward its own +x, its left) and
 * `rise` metres above it, as (dx, dy, dz) in the world. A body of yaw `facing` faces (sin facing, 0, cos facing).
 */
function eyeAt(dist: number, bearing: number, facing = 0, rise = 0): [number, number, number] {
  const flat = Math.sqrt(Math.max(0, dist * dist - rise * rise));
  return [flat * Math.sin(facing + bearing), rise, flat * Math.cos(facing + bearing)];
}

/** Steps `s` for `seconds` at 60 a second with the eye held still, from time `from`; returns the last time. */
function hold(s: LifeState, out: LifeOut, seconds: number, eye: [number, number, number], facing = 0, from = 0): number {
  let t = from;
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    t += DT;
    lifeStep(s, t, DT, SEED, eye[0], eye[1], eye[2], facing, true, out);
  }
  return t;
}

describe('lifeStep', () => {
  test('LIFE is as briefed', () => {
    expect(LIFE).toEqual({ range: 4, headYawMax: 1.0, headPitchMax: 0.45, neckShare: 0.4, eyeYawMax: 0.35, eyePitchMax: 0.25, easeS: 0.35, behind: 2.1 });
  });

  test('the eye at 5 m in front: no look, and a held look eases back toward 0, no step more than dt/easeS of the gap', () => {
    const s = newState(), out = newOut();
    hold(s, out, 2, eyeAt(5, 0));
    for (const k of ANGLES) expect(s[k], k).toBe(0);
    for (const k of ['neckYaw', 'neckPitch', 'headYaw', 'headPitch', 'eyeYaw', 'eyePitch'] as const) expect(out[k], k).toBe(0);

    // A look held on someone near, and then the eyes' own turn as well, before the eye walks off to 5 m.
    for (const start of [(() => { const h = newState(); hold(h, newOut(), 2, eyeAt(2, 0.5, 0, 0.6)); return h; })(),
      newState({ yaw: 0.6, pitch: -0.3, eyeYaw: 0.3, eyePitch: 0.2 })]) {
      const held = { ...start };
      for (const k of ANGLES) if (k === 'yaw' || k === 'pitch') expect(Math.abs(held[k]), k).toBeGreaterThan(0.2);
      let t = 0;
      for (let i = 0; i < 180; i++) {
        const before = { ...held };
        t += DT;
        lifeStep(held, t, DT, SEED, ...eyeAt(5, 0.5, 0, 0.6), 0, true, out);
        for (const k of ANGLES) {
          const gap = Math.abs(before[k]), step = Math.abs(held[k] - before[k]);
          expect(step, `${k} at step ${i}`).toBeLessThanOrEqual((DT / LIFE.easeS) * gap + 1e-15);
          expect(Math.abs(held[k]), `${k} at step ${i}: toward 0`).toBeLessThanOrEqual(gap);
          expect(held[k] * before[k], `${k} at step ${i}: no overshoot`).toBeGreaterThanOrEqual(0);
        }
      }
      for (const k of ANGLES) expect(Math.abs(held[k]), k).toBeLessThan(0.01);
    }
  });

  test('the eye at 2 m, 30° to the side: the head and neck turn the 30° within 2 s, the neck its share; the eyes get there first', () => {
    const look = Math.PI / 6; // 0.524 rad
    for (const facing of [0, 2.5, -3]) {
      for (const side of [1, -1]) {
        const s = newState(), out = newOut();
        let t = hold(s, out, 0.15, eyeAt(2, side * look, facing), facing);
        // The eyes' share is what they can turn (eyeYawMax, as the look is wider), the head's the whole look.
        const eyes = (side * out.eyeYaw) / Math.min(look, LIFE.eyeYawMax), head = (side * (out.headYaw + out.neckYaw)) / look;
        expect(eyes, `facing ${facing}, side ${side}: eyes at 0.15 s`).toBeGreaterThan(head + 0.3);
        expect(side * (out.headYaw + out.neckYaw + out.eyeYaw), 'the gaze is nearer the look than the head alone').toBeGreaterThan(side * (out.headYaw + out.neckYaw));
        t = hold(s, out, 2 - 0.15, eyeAt(2, side * look, facing), facing, t);
        expect(Math.abs(out.headYaw + out.neckYaw - side * look), `facing ${facing}, side ${side}`).toBeLessThan(0.02);
        expect(out.neckYaw).toBeCloseTo(LIFE.neckShare * (out.headYaw + out.neckYaw), 12);
        expect(Math.abs(out.eyeYaw), 'the eyes back to the head\'s front, the head there').toBeLessThan(0.02);
      }
    }
  });

  test('the eye walked round him in 1° steps at 2 m (Review Focus 4): the head never snaps or flips, and never turns past headYawMax', () => {
    for (const facing of [0, 2.9]) {
      for (const dir of [1, -1]) {
        const s = newState(), out = newOut();
        let prevHead = 0, prevTotal = 0, worstHead = 0, worstTotal = 0;
        for (let deg = 0; deg <= 720; deg++) { // two laps
          const eye = eyeAt(2, (dir * deg * Math.PI) / 180, facing);
          lifeStep(s, deg * DT, DT, SEED, eye[0], eye[1], eye[2], facing, true, out);
          const total = out.headYaw + out.neckYaw;
          worstHead = Math.max(worstHead, Math.abs(out.headYaw - prevHead));
          worstTotal = Math.max(worstTotal, Math.abs(total - prevTotal));
          [prevHead, prevTotal] = [out.headYaw, total];
          expect(Math.abs(out.headYaw), `${deg}°`).toBeLessThanOrEqual(LIFE.headYawMax);
          expect(Math.abs(total), `${deg}°: head and neck`).toBeLessThanOrEqual(LIFE.headYawMax + 1e-12);
          expect(Math.abs(out.eyeYaw), `${deg}°: eyes`).toBeLessThanOrEqual(LIFE.eyeYawMax + 1e-12);
        }
        expect(worstHead, `facing ${facing}, dir ${dir}: headYaw's biggest step`).toBeLessThanOrEqual(0.05);
        expect(worstTotal, `facing ${facing}, dir ${dir}: head and neck's biggest step`).toBeLessThanOrEqual(0.05);
      }
    }
  });

  test('behind (past `behind`, 2.1 rad off the facing): no look; just inside it, the head turns its most and the eyes the rest', () => {
    for (const bearing of [2.15, 2.5, Math.PI, -Math.PI + 0.01, -2.2]) {
      const s = newState(), out = newOut();
      hold(s, out, 1, eyeAt(2, bearing, 0.7), 0.7);
      for (const k of ANGLES) expect(s[k], `${bearing}: ${k}`).toBe(0);
    }
    const s = newState(), out = newOut();
    hold(s, out, 3, eyeAt(2, 2.0, 0.7), 0.7);
    expect(out.headYaw + out.neckYaw).toBeCloseTo(LIFE.headYawMax, 3);
    expect(out.eyeYaw).toBeCloseTo(LIFE.eyeYawMax, 3);
    // Out past it again: eased back, never stepped.
    const before = s.yaw;
    lifeStep(s, 3 + DT, DT, SEED, ...eyeAt(2, 2.2, 0.7), 0.7, true, out);
    expect(before - s.yaw).toBeGreaterThan(0);
    expect(before - s.yaw).toBeLessThanOrEqual((DT / LIFE.easeS) * before);
  });

  test('up and down: an eye above is looked up to (+ pitch), the head to headPitchMax and the eyes to eyePitchMax beyond it', () => {
    const s = newState(), out = newOut();
    hold(s, out, 3, eyeAt(2, 0, 0, 0.5));
    expect(out.headPitch + out.neckPitch).toBeCloseTo(Math.atan2(0.5, Math.sqrt(4 - 0.25)), 3);
    expect(out.neckPitch).toBeCloseTo(LIFE.neckShare * (out.headPitch + out.neckPitch), 12);
    const up = newState();
    hold(up, out, 3, eyeAt(3.6, 0, 0, 3));
    expect(out.headPitch + out.neckPitch).toBeCloseTo(LIFE.headPitchMax, 3);
    expect(out.eyePitch).toBeCloseTo(LIFE.eyePitchMax, 3);
    const down = newState();
    hold(down, out, 3, eyeAt(3.6, 0, 0, -3));
    expect(out.headPitch + out.neckPitch).toBeCloseTo(-LIFE.headPitchMax, 3);
    expect(out.eyePitch).toBeCloseTo(-LIFE.eyePitchMax, 3);
  });

  test('breath and sway are slow, within ±1, each person\'s own; sitting (standing = false) has no sway; the blink is blinkAmount\'s', () => {
    const s = newState(), out = newOut(), other = newOut();
    let breathLo = Infinity, breathHi = -Infinity, swayLo = Infinity, swayHi = -Infinity, apart = 0, worstStep = 0, prev = NaN;
    for (let t = 0; t < 30; t += DT) {
      lifeStep(s, t, DT, SEED, 0, 0, 9, 0, true, out);
      lifeStep(newState(), t, DT, SEED ^ 0x5bd1e995, 0, 0, 9, 0, true, other);
      breathLo = Math.min(breathLo, out.breath); breathHi = Math.max(breathHi, out.breath);
      swayLo = Math.min(swayLo, out.sway); swayHi = Math.max(swayHi, out.sway);
      apart = Math.max(apart, Math.abs(out.breath - other.breath));
      if (prev === prev) worstStep = Math.max(worstStep, Math.abs(out.sway - prev));
      prev = out.sway;
      expect(out.blink).toBe(blinkAmount(SEED, t));
      lifeStep(s, t, DT, SEED, 0, 0, 9, 0, false, out);
      expect(out.sway, `sitting at ${t}`).toBe(0);
    }
    expect([breathLo, breathHi]).toEqual([expect.closeTo(-1, 2), expect.closeTo(1, 2)]);
    expect([swayLo, swayHi]).toEqual([expect.closeTo(-1, 2), expect.closeTo(1, 2)]);
    expect(apart, 'two people breathe apart').toBeGreaterThan(0.5);
    expect(worstStep, 'the sway is slow').toBeLessThan(0.02);
  });

  test('lifeStep makes no object, array, closure or string (ruling R6: the scan of tests/render/husk/joints.test.ts)', () => {
    const src = readFileSync('src/render/human/pure/life.ts', 'utf8');
    expect(src).not.toMatch(/from 'three'|document\.|window\./); // pure
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    // lifeStep's body: from its opening brace to the brace that closes it.
    const head = code.indexOf('export function lifeStep(');
    expect(head).toBeGreaterThan(0);
    const open = code.indexOf('{', code.indexOf('): void', head));
    let depth = 0, close = open;
    for (let i = open; i < code.length; i++) {
      if (code[i] === '{') depth++;
      else if (code[i] === '}' && --depth === 0) { close = i; break; }
    }
    const body = code.slice(open + 1, close);
    expect(body).toContain('blinkAmount(');
    // Everything it calls in this file is in the per-call block, held to the same scan.
    const from = src.indexOf('// ---- per call'), to = src.indexOf('// ---- end of per call');
    expect(from).toBeGreaterThan(0);
    expect(to).toBeGreaterThan(from);
    const perCall = src.slice(from, to).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(perCall).toContain('export function lifeStep(');
    for (const part of [body, perCall]) {
      for (const re of [
        /\bnew\s/, /=\s*\[/, /\(\s*\[/, /\breturn\s*\[/, /=\s*\{/, /\(\s*\{/, /\breturn\s*\{/, // R6
        /=>|\bfunction\s*\(|\.\.\.|`|\.(?:slice|map|filter|concat|push|splice|bind)\(/, // closures, spreads, strings, arrays
      ]) expect(part).not.toMatch(re);
    }
  });
});

/**
 * A synthetic rig: our joints from Bone to the head, the shoulders and the upper arms, each a bone at its rest place with
 * no turn (as normaliseRig leaves them), under an armature node under the root.
 */
function synthRig(): HumanRig {
  const root = new THREE.Group();
  const armature = new THREE.Object3D();
  root.add(armature);
  const bones = new Map<string, THREE.Bone>();
  const add = (name: string, parent: THREE.Object3D, x: number, y: number, z: number): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    bones.set(name, b);
    return b;
  };
  const bone = add('Bone', armature, 0, 0, 0);
  const body = add('Body', bone, 0, 1.0, 0.02);
  const hips = add('Hips', body, 0, -0.04, -0.02);
  const abdomen = add('Abdomen', hips, 0, 0.09, 0);
  const torso = add('Torso', abdomen, 0, 0.07, 0);
  const neck = add('Neck', torso, 0, 0.4, 0.03);
  add('Head', neck, 0, 0.09, 0);
  for (const [side, x] of [['L', 1], ['R', -1]] as const) {
    const shoulder = add(`Shoulder${side}`, torso, 0.115 * x, 0.226, 0.02);
    const upper = add(`UpperArm${side}`, shoulder, 0.084 * x, 0.075, 0);
    add(`LowerArm${side}`, upper, 0.25 * x, 0, 0);
  }
  for (const [side, x] of [['L', 1], ['R', -1]] as const) {
    const upper = add(`UpperLeg${side}`, body, 0.11 * x, -0.05, -0.02);
    const lower = add(`LowerLeg${side}`, upper, 0, -0.45, 0);
    add(`Foot${side}`, lower, 0, -0.45, 0);
  }
  root.updateMatrixWorld(true);
  return { root, bones, hipHeight: 1, feet: [], body: [], pose: makePose(bones) };
}

const worldPos = (b: THREE.Object3D): THREE.Vector3 => b.getWorldPosition(new THREE.Vector3());
/** A bone's world forward (its +z), unit. */
const forward = (b: THREE.Object3D): THREE.Vector3 => new THREE.Vector3(0, 0, 1).applyQuaternion(b.getWorldQuaternion(new THREE.Quaternion()));
/** Every bone's local position, turn and scale, flat. */
const locals = (rig: HumanRig): number[] => [...rig.bones.values()].flatMap((b) => [...b.position.toArray(), ...b.quaternion.toArray(), ...b.scale.toArray()]);

describe('applyLife, on a synthetic rig', () => {
  test('the Torso scales by 1 + 0.012·breath; the gaze is (eyeYaw, eyePitch), the blink the blink, the jaw left alone', () => {
    const rig = synthRig(), u = newUniforms();
    applyLife(rig, newOut({ breath: 0.7, eyeYaw: 0.2, eyePitch: -0.1, blink: 0.6 }), u);
    const torso = rig.bones.get('Torso')!;
    expect(torso.scale.y).toBeCloseTo(1 + 0.012 * 0.7, 12);
    expect([u.gaze.value.x, u.gaze.value.y]).toEqual([0.2, -0.1]);
    expect(u.blink.value).toBe(0.6);
    expect(u.jaw.value).toBe(0.42);
    applyLife(rig, newOut({ breath: -1 }), u);
    expect(torso.scale.y).toBeCloseTo(1 - 0.012, 12);
  });

  test('breath fills the chest, not the head or the arms: they keep their size; the shoulders rise with it, alike', () => {
    const rig = synthRig(), u = newUniforms();
    applyLife(rig, newOut({ breath: 0 }), u);
    rig.root.updateMatrixWorld(true);
    const armsAt = ['UpperArmL', 'UpperArmR'].map((n) => worldPos(rig.bones.get(n)!));
    const torsoAt = worldPos(rig.bones.get('Torso')!);
    applyLife(rig, newOut({ breath: 1 }), u);
    rig.root.updateMatrixWorld(true);
    const s = new THREE.Vector3();
    expect(rig.bones.get('Torso')!.getWorldScale(s).toArray().map((v) => +v.toFixed(9))).toEqual([1.012, 1.012, 1.012]);
    for (const name of ['Neck', 'Head', 'ShoulderL', 'UpperArmL', 'LowerArmR']) {
      rig.bones.get(name)!.getWorldScale(s);
      for (const v of s.toArray()) expect(v, name).toBeCloseTo(1, 9);
    }
    const arms = ['UpperArmL', 'UpperArmR'].map((n) => worldPos(rig.bones.get(n)!));
    // Above what the chest's own swell gives them (1.2 % of their height over the Torso): the shoulders lift.
    arms.forEach((a, i) => expect(a.y - armsAt[i].y, `arm ${i}`).toBeGreaterThan(0.012 * (armsAt[i].y - torsoAt.y) + 0.001));
    expect(arms[0].y).toBeCloseTo(arms[1].y, 9);
    expect(arms[0].x).toBeCloseTo(-arms[1].x, 9);
  });

  test('the neck and head look in the root\'s terms: yaw about its up, pitch about its side, whatever the torso and the root do', () => {
    for (const rootYaw of [0, 0.8]) {
      const rig = synthRig(), u = newUniforms();
      rig.root.rotation.y = rootYaw;
      rig.bones.get('Torso')!.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.4); // bowed
      rig.bones.get('Abdomen')!.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.2); // and leant
      const head = rig.bones.get('Head')!;
      const pose = locals(rig);
      const restore = (): void => {
        let i = 0;
        for (const b of rig.bones.values()) {
          b.position.fromArray(pose, i); b.quaternion.fromArray(pose, i + 3); b.scale.fromArray(pose, i + 7);
          i += 10;
        }
      };
      rig.root.updateMatrixWorld(true);
      const before = forward(head);
      const rootTurn = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rootYaw, 0));

      applyLife(rig, newOut({ neckYaw: 0.2, headYaw: 0.3 }), u);
      rig.root.updateMatrixWorld(true);
      const yawed = before.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.5); // the root's up is the world's
      expect(forward(head).distanceTo(yawed), `root ${rootYaw}: yaw`).toBeLessThan(1e-9);

      restore();
      applyLife(rig, newOut({ neckPitch: 0.1, headPitch: 0.15 }), u);
      rig.root.updateMatrixWorld(true);
      // + pitch looks up: a turn of -0.25 about the root's own side (+x), in the world.
      const side = new THREE.Vector3(1, 0, 0).applyQuaternion(rootTurn);
      const pitched = before.clone().applyAxisAngle(side, -0.25);
      expect(forward(head).distanceTo(pitched), `root ${rootYaw}: pitch`).toBeLessThan(1e-9);
      expect(forward(head).y, 'looks up').toBeGreaterThan(before.y);
    }
  });

  test('sway turns the body about the ground under it, and the hips back: the pelvis moves aside, the ground under it stays', () => {
    for (const sway of [1, -1]) {
      const rig = synthRig(), u = newUniforms();
      const body = rig.bones.get('Body')!, torso = rig.bones.get('Torso')!;
      applyLife(rig, newOut({ sway: 0 }), u);
      rig.root.updateMatrixWorld(true);
      const pelvis = worldPos(body), under = new THREE.Vector3(pelvis.x, 0, pelvis.z);
      const underInBody = body.worldToLocal(under.clone());
      const bodyUp = new THREE.Vector3(0, 1, 0).applyQuaternion(body.getWorldQuaternion(new THREE.Quaternion()));
      const torsoUp = new THREE.Vector3(0, 1, 0).applyQuaternion(torso.getWorldQuaternion(new THREE.Quaternion()));
      applyLife(rig, newOut({ sway }), u);
      rig.root.updateMatrixWorld(true);
      const moved = worldPos(body).sub(pelvis);
      expect(sway * moved.x, 'aside, to the body\'s -x for + sway').toBeLessThan(-0.005);
      expect(Math.abs(moved.y), 'hardly up or down').toBeLessThan(0.001);
      expect(Math.abs(moved.z)).toBeLessThan(1e-9);
      expect(body.localToWorld(underInBody.clone()).distanceTo(under), 'the ground under the pelvis stays').toBeLessThan(1e-9);
      const bodyTilt = new THREE.Vector3(0, 1, 0).applyQuaternion(body.getWorldQuaternion(new THREE.Quaternion())).angleTo(bodyUp);
      const torsoTilt = new THREE.Vector3(0, 1, 0).applyQuaternion(torso.getWorldQuaternion(new THREE.Quaternion())).angleTo(torsoUp);
      expect(bodyTilt).toBeGreaterThan(0.005);
      expect(torsoTilt, 'the hips turn the upper body back').toBeLessThan(bodyTilt / 2);
    }
  });

  test('in R26\'s frame order, a frame the mixer leaves a joint alone (it writes only what changed) gets life once, not twice', () => {
    const rig = synthRig(), u = newUniforms();
    const out = newOut({ breath: 0.8, sway: 0.9, neckYaw: 0.2, neckPitch: 0.1, headYaw: 0.3, headPitch: 0.12 });
    savePose(rig); // the mixer's pose, its update done
    applyLife(rig, out, u);
    const once = locals(rig);
    restorePose(rig); // the next frame, the mixer writing nothing: every joint holds what the last savePose kept
    savePose(rig);
    applyLife(rig, out, u);
    expect(locals(rig)).toEqual(once);
    // A joint the mixer does write is turned from its new value.
    restorePose(rig);
    const neck = rig.bones.get('Neck')!;
    neck.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.3);
    const fresh = neck.quaternion.clone();
    savePose(rig);
    applyLife(rig, newOut(), u);
    expect(neck.quaternion.angleTo(fresh)).toBeLessThan(1e-7);
  });
});

describe('on Bram: a frame of the game (ruling R24)', () => {
  let rig: HumanRig, lod0: Skin, idle: THREE.AnimationClip, victory: THREE.AnimationClip, sitDown: THREE.AnimationClip;
  let pose: (clip: THREE.AnimationClip, time: number) => void;

  beforeAll(async () => {
    const [pack, anims, bram] = await Promise.all([parseGlb('public/characters/Casual_Male.glb'), parseGlb('public/characters/anims.glb'), parseGlb(BRAM)]);
    rig = normaliseRig(bram.scene, skinnedUnder(bram.scene));
    lod0 = skinOf(lod(bram.scene, 'lod0'));
    const src = sourceRig(pack.scene, PACK_MAP, pack.scene, rig);
    const packClip = (name: string): THREE.AnimationClip => {
      const clip = anims.animations.find((c) => c.name === name);
      if (!clip) throw new Error(`anims.glb has no ${name}`);
      return retargetClip(clip, src, PACK_MAP);
    };
    idle = packClip('Idle');
    victory = packClip('Victory'); // the library's cheer
    sitDown = packClip('SitDown');
    pose = poser(rig.root);
  }, 60_000);

  /** Bram at `time` of Idle, as a frame does it: the mixer, applyHip, applyLife (if given), then groundBody planting. */
  const frame = (time: number, out: LifeOut | null): void => {
    pose(idle, time);
    applyHip(rig);
    if (out) applyLife(rig, out, newUniforms());
    groundBody(rig, 'plant');
    rig.root.updateMatrixWorld(true);
  };

  test('in Idle with life at sway\'s peak, groundBody last keeps both feet on the ground within 1 cm, and moves neither 2.5 mm', () => {
    const at = new Float32Array(3 * lod0.count);
    const feet = (): number[] => {
      lod0.pose(at);
      return ['FootL', 'FootR'].map((foot) => lowest(lod0, at, [foot]));
    };
    let standing = 0;
    for (const time of everyFifth(idle)) {
      frame(time, null);
      const base = feet();
      // The pack's Idle lifts a foot between 0.2 s and 1.05 s, a step in place (FootR up to 3.3 cm, without life): the
      // band holds where he stands on both, and everywhere life moves neither foot by more than its sway's tilt.
      const both = base.every((h) => h >= -0.01 && h <= 0.01);
      if (both) standing++;
      for (const sway of [1, -1]) {
        frame(time, newOut({ breath: 1, sway, neckYaw: 0.15, headYaw: 0.25, headPitch: 0.1 }));
        feet().forEach((h, i) => {
          const what = `Idle at ${time}, sway ${sway}, ${i ? 'FootR' : 'FootL'}`;
          expect(Math.abs(h - base[i]), `${what}: by life`).toBeLessThanOrEqual(0.0025);
          if (!both) return;
          expect(h, what).toBeGreaterThanOrEqual(-0.01);
          expect(h, what).toBeLessThanOrEqual(0.01);
        });
      }
    }
    expect(standing, 'keys he stands on both feet').toBeGreaterThanOrEqual(15);
  });

  test('the sway moves his pelvis aside, and his feet stay where they stand', () => {
    const body = rig.bones.get('Body')!;
    const ankles = (): THREE.Vector3[] => rig.feet.map((f) => worldPos(f.foot));
    frame(0, null);
    const pelvis = worldPos(body), feet = ankles();
    for (const sway of [1, -1]) {
      frame(0, newOut({ sway }));
      expect(Math.abs(worldPos(body).x - pelvis.x), `sway ${sway}: the pelvis`).toBeGreaterThan(0.01);
      ankles().forEach((p, i) => expect(Math.hypot(p.x - feet[i].x, p.z - feet[i].z), `sway ${sway}: ankle ${i}`).toBeLessThan(0.004));
    }
  });

  test('under a real mixer, a clip that holds a joint still (Victory\'s Hips) gets life once a frame, not once more each frame', () => {
    const still = (name: string): boolean => {
      const track = victory.tracks.find((t) => t.name === name);
      if (!track) throw new Error(`Victory has no ${name}`);
      return track.values.every((v, i) => v === track.values[i % 4]);
    };
    expect(still('Hips.quaternion'), 'the premise: the mixer writes Victory\'s Hips once, then never').toBe(true);
    const u = newUniforms(), out = newOut({ sway: 1, breath: 0.5, neckYaw: 0.1, headYaw: 0.2 });
    const mixer = new THREE.AnimationMixer(rig.root);
    const action = mixer.clipAction(victory);
    action.play();
    for (let f = 0; f < 120; f++) {
      restorePose(rig);
      mixer.update(DT);
      savePose(rig);
      applyHip(rig);
      applyLife(rig, out, u);
      groundBody(rig, 'plant');
    }
    const turns = ['Bone', 'Hips', 'Neck', 'Head', 'ShoulderL', 'ShoulderR'].map((n) => rig.bones.get(n)!.quaternion.clone());
    const time = action.time;
    mixer.stopAllAction();
    mixer.uncacheRoot(rig.root);
    // The same time posed afresh, life put on once.
    pose(victory, time);
    applyHip(rig);
    applyLife(rig, out, u);
    ['Bone', 'Hips', 'Neck', 'Head', 'ShoulderL', 'ShoulderR'].forEach((n, i) => {
      const q = rig.bones.get(n)!.quaternion;
      expect(Math.abs(q.dot(turns[i])), n).toBeGreaterThan(1 - 1e-10);
    });
  });

  /**
   * Bram run through `frames` frames of R26's order (restorePose, the update, savePose, applyHip, applyLife with life
   * on, groundBody planting) on `clip` held still: the first frame updated by `first`, the rest by `dt`, the clip
   * played once and held at its last key if `once`. Every frame, Body's hip units (after savePose), its metres (after
   * applyHip) and every guarded joint's locals (after the whole frame) must be the first frame's, bit for bit.
   */
  const hold = (clip: THREE.AnimationClip, once: boolean, first: number, dt: number, frames: number): void => {
    const u = newUniforms();
    const out = newOut({ breath: 0.6, sway: 0.8, neckYaw: 0.12, neckPitch: -0.05, headYaw: 0.2, headPitch: 0.1, eyeYaw: 0.1, blink: 0.3 });
    const mixer = new THREE.AnimationMixer(rig.root);
    const action = mixer.clipAction(clip);
    if (once) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    action.play();
    const body = rig.bones.get('Body')!;
    const guarded = POSE_JOINTS.map((n) => rig.bones.get(n)!);
    const frame = (step: number): { hip: number[]; metres: number[]; pose: number[] } => {
      restorePose(rig);
      mixer.update(step);
      savePose(rig);
      const hip = body.position.toArray();
      applyHip(rig);
      const metres = body.position.toArray();
      applyLife(rig, out, u);
      groundBody(rig, 'plant');
      return { hip, metres, pose: guarded.flatMap((b) => [...b.position.toArray(), ...b.quaternion.toArray(), ...b.scale.toArray()]) };
    };
    const start = frame(first);
    if (once) expect(action.paused, 'held at its last key').toBe(true);
    expect(start.metres[1]).toBe(start.hip[1] * rig.hipHeight);
    for (let f = 1; f <= frames; f++) {
      const now = frame(dt);
      expect(now.hip, `frame ${f}: Body in hip units`).toEqual(start.hip);
      expect(now.metres, `frame ${f}: Body in metres`).toEqual(start.metres);
      expect(now.pose, `frame ${f}: every guarded joint`).toEqual(start.pose);
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(rig.root);
  };

  test('R26: SitDown held at its last key, updated by 0 s a hundred times with life on, holds still, bit for bit', () => {
    hold(sitDown, true, sitDown.duration + 1, 0, 100);
  });

  test('R26: SitDown held past its end (clampWhenFinished) and updated by 1/60 s, its Body channel still, holds still, bit for bit', () => {
    hold(sitDown, true, sitDown.duration + 1, DT, 100);
  });

  test('R26: Idle paused between two keys (updates of 0 s, as a paused game makes), its values the mixer\'s own blends, holds still', () => {
    const times = idle.tracks[0].times;
    expect(times.includes(0.3), '0.3 s falls between keys').toBe(false);
    hold(idle, false, 0.3, 0, 100);
  });
});


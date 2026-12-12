import * as THREE from 'three';
import { expect, test } from 'vitest';
import { LIFT_CONTACT, LIFT_DURATION, type AxeId, type LiftAction } from '../../src/story/lift';
import { LiftPose } from '../../src/render/figure/liftPose';
import { HAND } from '../../src/render/held';
import { PLAYER_BODY, PlayerFigure } from '../../src/render/playerFigure';
import { loadKit } from './playerHead';
import { headClearance, posedBody, step, trunkDepth, vertex } from './workPose';

const kit = loadKit();
const at = new THREE.Matrix4();

function hand(fig: PlayerFigure): THREE.Vector3 {
  const fist = fig.fist!;
  return new THREE.Vector3().copy(HAND).applyQuaternion(fist.getWorldQuaternion(new THREE.Quaternion()))
    .add(fist.getWorldPosition(new THREE.Vector3()));
}

function sample(fig: PlayerFigure, held: AxeId | null, action: LiftAction | null, seconds: number): void {
  fig.setLiftPose(held, action, seconds);
  fig.update(0, 0, 0, Math.PI, false, true, 1 / 60);
}

test.each(['man', 'woman'] as const)('lift interaction follows the palm on %s, with the feet on the floor', body => {
  const fig = new PlayerFigure(body);
  expect(fig.liftMatrix(at)).toBe(false);
  fig.setKit(kit);
  for (const item of ['bram', 'cass'] as const) {
    sample(fig, item, null, 0);
    const rest = hand(fig);
    const feet = ['FootL', 'FootR'].map(name => fig.figure!.getObjectByName(name)!);
    const first = feet.map(foot => foot.getWorldPosition(new THREE.Vector3()));
    let drift = 0;
    for (const action of ['take', 'chain', 'blocked', 'release', 'work', 'glass'] as const) {
      for (let i = 0; i <= 32; i++) {
        const t = i * LIFT_DURATION / 32;
        sample(fig, item, action, t);
        expect(fig.liftMatrix(at)).toBe(true);
        const palm = hand(fig);
        expect(new THREE.Vector3().setFromMatrixPosition(at).distanceTo(palm)).toBeLessThan(.001);
        expect(at.determinant()).toBeCloseTo(1, 5);
        feet.forEach((foot, k) => { drift = Math.max(drift, first[k].distanceTo(foot.getWorldPosition(new THREE.Vector3()))); });
        if (t === LIFT_CONTACT) expect(palm.distanceTo(rest)).toBeGreaterThan(.18);
        if (t === LIFT_DURATION) expect(palm.distanceTo(rest)).toBeLessThan(.035);
      }
    }
    expect(drift).toBeLessThan(.02);
  }
  sample(fig, null, null, 0);
  const rest = hand(fig);
  sample(fig, null, 'glass', LIFT_CONTACT);
  expect(fig.liftMatrix(at)).toBe(false);
  // The lift story requires an item for the case. Stowing it also cancels the gesture.
  expect(hand(fig).distanceTo(rest)).toBeLessThan(.04);
  sample(fig, null, 'glass', LIFT_DURATION);
  expect(hand(fig).distanceTo(rest)).toBeLessThan(.04);
  fig.dispose();
});

test('a suppressed figure, work and missing kits never show an extra prop', () => {
  const fig = new PlayerFigure('man');
  sample(fig, 'bram', 'take', LIFT_CONTACT);
  expect(fig.liftMatrix(at)).toBe(false);
  fig.setKit(kit);
  sample(fig, 'bram', 'take', LIFT_CONTACT);
  expect(fig.liftMatrix(at)).toBe(true);
  fig.update(0, 0, 0, .4, false, false, .05);
  expect(fig.liftMatrix(at)).toBe(false);
  fig.update(0, 0, 0, .4, false, true, .05, 'sit');
  expect(fig.liftMatrix(at)).toBe(false);
  sample(fig, null, null, 0);
  expect(fig.liftMatrix(at)).toBe(false);
  fig.dispose();
});

test.each(['man', 'woman'] as const)('the skinned %s keeps clearance and both planted feet during every lift gesture', body => {
  const f = posedBody(kit, PLAYER_BODY[body], kit.clips.get('idle')!);
  const pose = LiftPose.build(f.person)!;
  const feet = [...f.by.get('FootL')!, ...f.by.get('FootR')!];
  const first = feet.map(i => vertex(f, i, new THREE.Vector3()));
  const v = new THREE.Vector3();
  let drift = 0;
  for (const item of ['bram', 'cass'] as const) {
    for (const action of ['take', 'chain', 'blocked', 'release', 'work', 'glass'] as const) {
      let clearance = Infinity, depth = 0, contact = Infinity;
      for (let i = 0; i <= 32; i++) {
        const t = i * LIFT_DURATION / 32;
        step(f, t);
        pose.apply(item, action, t);
        f.person.updateMatrixWorld(true);
        f.mesh.skeleton.update();
        clearance = Math.min(clearance, headClearance(f, .04));
        depth = Math.max(depth, trunkDepth(f));
        feet.forEach((index, k) => { drift = Math.max(drift, vertex(f, index, v).distanceTo(first[k])); });
        if (t === LIFT_CONTACT && action !== 'take') {
          expect(pose.matrix(at)).toBe(true);
          const tip = item === 'bram' ? v.set(.12, .51, 0) : v.set(.13, .35, 0);
          contact = tip.applyMatrix4(at).y - (action === 'glass' ? 1.3 : action === 'work' ? .82 : .6);
        }
        pose.restore();
      }
      if (action !== 'take') expect(Math.abs(contact), action).toBeLessThan(.01);
      expect(clearance, action).toBeGreaterThanOrEqual(.03);
      expect(depth, action).toBeLessThanOrEqual(.01);
    }
  }
  expect(drift).toBeLessThan(.02);
});

test('a blocked interaction recoils and a release follows through, even on a paused or rotated frame', () => {
  const fig = new PlayerFigure('woman');
  fig.setKit(kit);
  const sampleAt = (action: LiftAction, time: number) => {
    fig.setLiftPose('bram', action, time);
    fig.update(11, .48, -23, -.55, false, true, 0);
    expect(fig.liftMatrix(at)).toBe(true);
    return new THREE.Vector3().setFromMatrixPosition(at);
  };
  expect(sampleAt('blocked', LIFT_CONTACT).distanceTo(sampleAt('release', LIFT_CONTACT))).toBeLessThan(.001);
  const rebound = sampleAt('blocked', .32);
  expect(rebound.distanceTo(sampleAt('release', .32))).toBeGreaterThan(.15);
  expect(rebound.distanceTo(sampleAt('blocked', .32))).toBeLessThan(.001);
  expect(sampleAt('blocked', LIFT_DURATION).distanceTo(sampleAt('release', LIFT_DURATION))).toBeLessThan(.001);
  fig.dispose();
});

test('the new gesture layers leave walking, crouching, jumping and the original unheld pose intact', () => {
  const yours = new PlayerFigure('man'), control = new PlayerFigure('man');
  yours.setKit(kit);
  control.setKit(kit);
  const point = new THREE.Vector3();
  for (let frame = 0; frame < 100; frame++) {
    const air = frame >= 60 && frame < 85 ? (frame - 60) / 25 : null;
    const carried = frame < 89;
    yours.setLiftPose(carried ? 'cass' : null, null, 0);
    for (const fig of [yours, control]) {
      fig.setMotionState(air, frame >= 85 ? (frame - 85) / 60 : Infinity, Infinity, 2.7);
      fig.update(0, air === null ? 0 : Math.sin(air * Math.PI), -.045 * frame, .2, frame >= 24 && frame < 50, true, 1 / 60);
    }
    expect(yours.liftMatrix(at)).toBe(carried);
    if (carried) expect(point.setFromMatrixPosition(at).distanceTo(hand(yours))).toBeLessThan(.001);
    else expect(hand(yours).distanceTo(hand(control))).toBeLessThan(.001);
    for (const foot of ['FootL', 'FootR']) {
      const reference = control.figure!.getObjectByName(foot)!.getWorldPosition(point);
      expect(yours.figure!.getObjectByName(foot)!.getWorldPosition(new THREE.Vector3()).distanceTo(reference)).toBeLessThan(.001);
    }
  }
  yours.dispose();
  control.dispose();
});

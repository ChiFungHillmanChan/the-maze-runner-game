import * as THREE from 'three';
import { expect, test } from 'vitest';
import { ChaseRig } from '../../src/game/chase';
import type { NpcPose } from '../../src/people/routine';
import { FootRing } from '../../src/render/footfall';
import { PeopleView } from '../../src/render/people';
import { PlayerFigure } from '../../src/render/playerFigure';
import { loadKit } from './playerHead';

const kit = loadKit();
const at = (bone: THREE.Object3D) => bone.getWorldPosition(new THREE.Vector3());
const toe = (bone: THREE.Object3D) => bone.localToWorld(new THREE.Vector3(0, .25, 0));
const boots = (root: THREE.Object3D) => ['FootL', 'FootR'].map(n => root.getObjectByName(n)!);

for (const actor of ['man', 'woman', 'rook', 'ivo'] as const) {
  test(`${actor} steps round a half-turn over the planted foot, quietly and across the yaw wrap`, () => {
    const figure = actor === 'man' || actor === 'woman' ? new PlayerFigure(actor) : null;
    const people = new PeopleView(), camera = new THREE.PerspectiveCamera(70, 1), ring = new FootRing();
    camera.position.set(0, 1.5, 4);
    if (figure) {
      figure.setKit(kit);
      figure.update(0, 0, 0, 0, false, true, 0);
    } else people.setKit(kit);
    const pose: NpcPose = { id: actor === 'ivo' ? 'ivo' : 'rook', x: 0, z: 0, yaw: 0,
      speed: 0, gait: 'still', onStage: true, activity: 'idle', place: 'campfire' };
    const root = figure?.figure ?? people.figure(pose.id)!.root;
    const feet = boots(root);
    for (const side of [-1, 1]) {
      const low = side > 0 && figure !== null, dt = side > 0 ? 1 / 30 : 1 / 60;
      const rate = side > 0 ? 5 : 3;
      const update = (age: number, step: number) => {
        const yaw = side * (2.6 + Math.min(Math.PI, age * rate));
        const angle = Math.atan2(Math.sin(yaw), Math.cos(yaw));
        if (figure) {
          figure.update(0, 0, 0, angle, low, true, step);
          figure.feet(ring, false);
        } else {
          // The conversation partner follows the live target over the same idle stance.
          const talk = actor === 'ivo' && age > 0 ? { id: pose.id, x: Math.sin(angle), y: 1.5, z: -Math.cos(angle) } : null;
          people.update([{ ...pose, yaw: angle }], camera, step, 'high', talk);
          people.feet(ring);
        }
      };
      for (let i = 0; i < 1 / dt; i++) update(0, dt);
      const anchors = feet.map(at), tips = feet.map(toe);
      const raised = [false, false], swings: number[] = [];
      let drift = 0, leastGap = Infinity, bothUp = 0;
      for (let i = 1; i * dt < Math.PI / rate + .8; i++) {
        update(i * dt, dt);
        const points = feet.map(at);
        leastGap = Math.min(leastGap, points[0].distanceTo(points[1]));
        bothUp = Math.max(bothUp, Math.min(points[0].y, points[1].y));
        for (const [k, foot] of feet.entries()) {
          if (foot.position.y > .052) {
            if (!raised[k]) swings.push(k);
            raised[k] = true;
          } else if (raised[k]) {
            anchors[k] = points[k];
            tips[k] = toe(foot);
            raised[k] = false;
          } else {
            drift = Math.max(drift, anchors[k].distanceTo(points[k]), tips[k].distanceTo(toe(foot)));
          }
        }
        if (i % 5 === 0) {
          const head = at(root.getObjectByName('Head')!);
          update(i * dt, 0);
          expect(at(root.getObjectByName('Head')!).distanceTo(head)).toBeLessThan(1e-6);
          feet.forEach((foot, k) => expect(at(foot).distanceTo(points[k])).toBeLessThan(1e-6));
        }
      }
      expect(swings.slice(0, 2)).toEqual(side > 0 ? [1, 0] : [0, 1]);
      expect(raised).toEqual([false, false]);
      expect(drift).toBeLessThan(.007);
      expect(leastGap).toBeGreaterThan(.20);
      expect(bothUp).toBeLessThan(.030);
      expect(ring.count).toBe(0);
      figure?.update(0, 0, 0, 0, false, false, dt);
      people.update([], camera, dt, 'high');
    }
    figure?.dispose();
    people.dispose();
  });
}

test('small looks stay planted on a moving top, a quick reversal can lead into walking, and cuts clear both', () => {
  const fig = new PlayerFigure('woman'), rig = new ChaseRig(65), ring = new FootRing(), dt = 1 / 60;
  fig.setKit(kit);
  fig.update(0, 0, 0, 0, false, true, 0);
  const feet = boots(fig.figure!), initial = feet.map(at);
  let x = 0, z = 0;
  const frame = (yaw: number, speed = 0) => {
    rig.face(speed > 0, yaw, yaw, dt);
    x += .01 + speed * Math.sin(rig.bodyYaw) * dt;
    z -= speed * Math.cos(rig.bodyYaw) * dt;
    fig.ride(.01, 0);
    fig.setMotionState(null, Infinity, 3, speed);
    fig.update(x, 0, z, rig.bodyYaw, false, true, dt);
    fig.feet(ring, false);
  };
  for (let i = 0; i < 36; i++) {
    frame(.16 * Math.sin(i * .17));
    feet.forEach((f, k) => {
      const a = at(f);
      a.x -= x;
      expect(a.distanceTo(initial[k])).toBeLessThan(.001);
    });
  }
  let before = feet.map(at), high = 0, change = 0;
  for (let i = 0; i < 28; i++) {
    frame(i < 9 ? 2.8 : -.3);
    const points = feet.map(at);
    change = Math.max(change, ...points.map((p, k) => p.distanceTo(before[k])));
    high = Math.max(high, ...points.map(p => p.y));
    expect(points[0].distanceTo(points[1])).toBeGreaterThan(.19);
    before = points;
  }
  expect(ring.count).toBe(0);
  expect(high).toBeGreaterThan(.06);
  for (let i = 0; i < 90; i++) {
    frame(-.3, 1.2);
    const points = feet.map(at);
    change = Math.max(change, ...points.map((p, k) => p.distanceTo(before[k])));
    before = points;
  }
  expect(change).toBeLessThan(.13);
  expect(ring.count).toBeGreaterThan(1);
  for (let i = 0; i < 40; i++) frame(-.3);
  for (let i = 0; i < 8; i++) frame(1.7);
  expect(Math.max(...feet.map(b => at(b).y))).toBeGreaterThan(.035);
  fig.update(10, 0, 25, 2.3, false, true, dt);
  feet.forEach(foot => expect(at(foot).y).toBeLessThan(.030));
  fig.dispose();
});

test('an arriving walker finishes putting a boot down before lifting the other to turn', () => {
  const people = new PeopleView(), camera = new THREE.PerspectiveCamera(70, 1), dt = 1 / 60;
  people.setKit(kit);
  const actor = people.figure('rook')!, mesh = actor.mesh, v = new THREE.Vector3();
  const pose: NpcPose = { id: 'rook', x: 0, z: 0, yaw: 0, speed: 1.2,
    gait: 'walk', activity: 'idle', place: 'campfire', onStage: true };
  const feet = boots(actor.root);
  const skin = mesh.geometry.getAttribute('skinIndex'), sole: number[] = [];
  for (let i = 0; i < skin.count; i++) if (feet.includes(mesh.skeleton.bones[skin.getX(i)])) sole.push(i);
  for (let i = 1; i <= 137; i++) {
    camera.position.set(0, 1.5, 4 - i * .02);
    people.update([{ ...pose, z: -i * .02 }], camera, dt, 'high');
  }
  for (let i = 1; i <= 35; i++) {
    people.update([{ ...pose, z: -137 * .02, gait: 'still', speed: 0, yaw: 5 * dt * i }], camera, dt, 'high');
    actor.root.updateMatrixWorld(true);
    let lowest = Infinity;
    for (const index of sole) lowest = Math.min(lowest, mesh.getVertexPosition(index, v).applyMatrix4(mesh.matrixWorld).y);
    expect(Math.abs(lowest)).toBeLessThan(.010);
  }
  people.dispose();
});

for (const body of ['man', 'woman'] as const) {
  test(`${body} stands on the first visible frame after leaving a held crouch out of view`, () => {
    const fig = new PlayerFigure(body), dt = 1 / 60;
    fig.setKit(kit);
    fig.update(0, 0, 0, 0, false, true, dt);
    const feet = boots(fig.figure!), idle = feet.map(at);
    for (let i = 1; i <= 52; i++) fig.update(0, 0, -i * .03, 0, true, true, dt);
    for (let i = 0; i < 30; i++) fig.update(0, 0, -1.56, 0, true, true, dt);
    fig.update(0, 0, -1.56, 0, false, false, dt);
    for (let i = 0; i < 30; i++) {
      fig.update(0, 0, -1.56, 0, false, true, dt);
      feet.forEach((foot, k) => {
        const p = at(foot);
        p.z += 1.56;
        expect(p.distanceTo(idle[k])).toBeLessThan(.005);
      });
    }
    fig.dispose();
  });

  test(`${body} can lower straight down and clear the ground with both knees in a crouched bend`, () => {
    const fig = new PlayerFigure(body), dt = 1 / 60;
    fig.setKit(kit);
    fig.update(0, 0, 0, 0, false, true, 0);
    const feet = boots(fig.figure!), idle = feet.map(at);
    const knees = ['LowerLegL', 'LowerLegR'].map(n => fig.figure!.getObjectByName(n)!);
    for (let i = 0; i < 120; i++) {
      fig.update(0, 0, 0, 0, i < 40 || i >= 80, true, dt);
      feet.forEach((f, k) => expect(at(f).distanceTo(idle[k])).toBeLessThan(.005));
    }
    let x = 0, z = 0, yaw = 0, ground = Infinity, shin = Infinity;
    for (let i = 0; i < 240; i++) {
      yaw += (i < 120 ? 3 : -3) * dt;
      x += 1.8 * Math.sin(yaw) * dt;
      z -= 1.8 * Math.cos(yaw) * dt;
      fig.update(x, 0, z, yaw, true, true, dt);
      for (let k = 0; k < 2; k++) {
        const knee = at(knees[k]).y;
        ground = Math.min(ground, knee);
        shin = Math.min(shin, knee - at(feet[k]).y);
      }
    }
    expect(ground).toBeGreaterThan(.10);
    expect(shin).toBeGreaterThan(.035);
    fig.dispose();
  });
}

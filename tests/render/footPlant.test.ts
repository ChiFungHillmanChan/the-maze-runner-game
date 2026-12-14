import * as THREE from 'three';
import { expect, test } from 'vitest';
import type { NpcPose } from '../../src/people/routine';
import { FootRing } from '../../src/render/footfall';
import { PeopleView } from '../../src/render/people';
import { PlayerFigure } from '../../src/render/playerFigure';
import { loadKit } from './playerHead';

const kit = loadKit();

for (const body of ['man', 'woman'] as const) {
  test(`${body} settles either raised boot on stopping mid-crouch without a phantom step`, () => {
    const fig = new PlayerFigure(body), ring = new FootRing();
    fig.setKit(kit);
    fig.update(0, 0, 0, 0, false, true, 0);
    const mesh = fig.figure!.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh;
    const soles: number[][] = [[], []], v = new THREE.Vector3();
    fig.updateMatrixWorld(true);
    for (let i = 0; i < mesh.geometry.getAttribute('position').count; i++) {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      if (v.y < .025) soles[v.x < 0 ? 0 : 1].push(i);
    }
    let z = 0;
    const advance = (speed: number, dt: number) => {
      z -= speed * dt;
      fig.setMotionState(null, Infinity, Infinity, speed);
      fig.update(0, 0, z, 0, true, true, dt);
      ring.clear();
      fig.feet(ring, false);
    };
    let steps = 0;
    for (const dt of [1 / 30, 1 / 60]) {
      // Stop at different points of the stride, including both swings. Restart
      // the same held clip, with no new action and no reinitialised skeleton.
      for (let stop = 0; stop < 12; stop++) {
        for (let i = 0; i < .61 / dt; i++) {
          advance(1.8, dt);
          steps += ring.count;
        }
        for (let i = 0; i < .32 / dt; i++) {
          advance(0, dt);
          expect(ring.count).toBe(0);
        }
        fig.updateMatrixWorld(true);
        for (const sole of soles) {
          let floor = Infinity;
          for (const i of sole) floor = Math.min(floor, mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).y);
          expect(Math.abs(floor), `stop ${stop}`).toBeLessThan(.005);
        }
        for (const name of ['LowerLegL', 'LowerLegR']) {
          const knee = fig.figure!.getObjectByName(name)!;
          expect(knee.getWorldPosition(v).y, name).toBeGreaterThan(.10);
        }
        const foot = fig.figure!.getObjectByName('FootR')!, held = foot.position.clone();
        advance(0, 0);
        expect(foot.position.distanceTo(held)).toBeLessThan(1e-6);
      }
    }
    expect(steps).toBeGreaterThan(24);
    fig.dispose();
  });
}

for (const body of ['man', 'woman', 'rook', 'ivo'] as const) {
  test(`${body} keeps the loaded ankle and toe in place when rounding a corner`, () => {
    const view = new PeopleView(), camera = new THREE.PerspectiveCamera(70, 1);
    const player = body === 'man' || body === 'woman' ? new PlayerFigure(body) : null;
    if (player) {
      player.setKit(kit);
      player.update(0, 0, 0, 0, false, true, 0);
    } else view.setKit(kit);
    const pose: NpcPose = { id: body === 'ivo' ? 'ivo' : 'rook', x: 0, z: 0, yaw: 0, gait: 'walk', speed: 1.2,
      activity: 'idle', place: 'campfire', onStage: true };
    const root = player?.figure ?? view.figure(pose.id)!.root;
    const feet = ['FootL', 'FootR'].map(name => root.getObjectByName(name)!);
    const ring = new FootRing(), ankle = new THREE.Vector3(), toe = new THREE.Vector3();
    const tip = (foot: THREE.Object3D) => foot.localToWorld(new THREE.Vector3(0, .25, 0));
    const dt = 1 / 60;
    let x = 0, z = 0, yaw = 3;
    for (const speed of player ? [1.2, 1.8, 4, 7] : [1.2, 3]) {
      let start = -100, down = feet[0], checks = 0;
      const crouch = speed === 1.8;
      for (let i = 0; i < 240; i++) {
        yaw += (i < 120 ? 3 : -3) * dt;
        yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
        x += speed * dt * Math.sin(yaw);
        z -= speed * dt * Math.cos(yaw);
        ring.clear();
        if (player) {
          player.update(x, 0, z, yaw, crouch, true, dt);
          player.feet(ring, speed > 4);
        } else {
          camera.position.set(x, 2, z + 4);
          camera.updateMatrixWorld(true);
          view.update([{ ...pose, x, z, yaw, speed, gait: speed > 2 ? 'jog' : 'walk' }], camera, dt, 'high');
          view.feet(ring);
        }
        if (i < 40) continue;
        if (ring.count) {
          const e = ring.events[0];
          down = feet.find(foot => {
            const p = foot.getWorldPosition(new THREE.Vector3());
            return Math.hypot(p.x - e.x, p.z - e.z) < 1e-5;
          })!;
          down.getWorldPosition(ankle);
          toe.copy(tip(down));
          start = i;
        }
        if (i - start !== (speed < 2 ? 12 : 3)) continue;
        const now = down.getWorldPosition(new THREE.Vector3());
        expect(Math.hypot(now.x - ankle.x, now.z - ankle.z), `speed ${speed}`).toBeLessThan(.016);
        const end = tip(down);
        expect(Math.hypot(end.x - toe.x, end.z - toe.z), `toe at ${speed}`).toBeLessThan(.022);
        checks++;
      }
      expect(checks).toBeGreaterThanOrEqual(5);
    }
    player?.dispose();
    view.dispose();
  });
}

test('foot contacts follow the moving top even if two simulation ticks share a frame', () => {
  const still = new PlayerFigure('woman'), riding = new PlayerFigure('woman');
  const dt = 1 / 60;
  for (const fig of [still, riding]) {
    fig.setKit(kit);
    fig.update(0, 0, 0, 0, false, true, 0);
    fig.setMotionState(null, Infinity, Infinity, 1.2);
  }
  for (let i = 1; i <= 150; i++) {
    still.update(0, 0, -i * dt * 1.2, 0, false, true, dt);
    riding.ride(dt / 4, dt / 8);
    riding.ride(dt / 4, dt / 8);
    riding.update(i * dt * .5, 0, i * dt * (.25 - 1.2), 0, false, true, dt);
    for (const name of ['FootL', 'FootR']) {
      const a = still.figure!.getObjectByName(name)!, b = riding.figure!.getObjectByName(name)!;
      expect(a.position.distanceTo(b.position)).toBeLessThan(1e-6);
    }
  }
  still.dispose();
  riding.dispose();
});

test('pausing at a straight touch-down holds the whole leg, including the first visible frame', () => {
  const view = new PeopleView(), camera = new THREE.PerspectiveCamera(70, 1);
  view.setKit(kit);
  camera.position.set(0, 2, 5);
  const root = view.figure('rook')!.root;
  const bones = ['FootL', 'FootR', 'UpperLegL', 'UpperLegR', 'LowerLegL', 'LowerLegR'].map(name => root.getObjectByName(name)!);
  for (let i = 0; i < 150; i++) {
    const pose: NpcPose = { id: 'rook', x: 0, z: -i * .02, yaw: 0, gait: 'walk', speed: 1.2,
      activity: 'idle', place: 'campfire', onStage: true };
    view.update([pose], camera, 1 / 60, 'high');
    const sampled = bones.map(b => b.quaternion.clone().normalize());
    view.update([pose], camera, 0, 'high');
    bones.forEach((bone, j) => expect(sampled[j].angleTo(bone.quaternion.clone().normalize())).toBeLessThan(1e-5));
  }
  view.dispose();
});

test('talking to someone else freezes a walker mid-bend even as conversation time advances', () => {
  const view = new PeopleView(), camera = new THREE.PerspectiveCamera(70, 1);
  view.setKit(kit);
  camera.position.set(0, 2, 5);
  const root = view.figure('rook')!.root;
  const feet = ['FootL', 'FootR'].map(name => root.getObjectByName(name)!);
  const dt = 1 / 60;
  for (let i = 0; i < 100; i++) {
    const yaw = i * 3 * dt;
    const pose: NpcPose = { id: 'rook', x: -.4 * Math.cos(yaw), z: -.4 * Math.sin(yaw), yaw, gait: 'walk',
      speed: 1.2, activity: 'idle', place: 'campfire', onStage: true };
    view.update([pose], camera, dt, 'high');
    const sampled = feet.map(foot => foot.position.clone());
    view.update([pose], camera, dt, 'high', { id: 'ivo', x: 0, z: 2, y: 1.5 });
    feet.forEach((foot, j) => expect(foot.position.distanceTo(sampled[j])).toBeLessThan(1e-5));
  }
  view.dispose();
});

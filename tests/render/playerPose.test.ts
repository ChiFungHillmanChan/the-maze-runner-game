import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { ChaseRig } from '../../src/game/chase';
import { FootRing } from '../../src/render/footfall';
import { PlayerFigure } from '../../src/render/playerFigure';
import { loadKit } from './playerHead';

const kit = loadKit();

function player(body: 'man' | 'woman') {
  const fig = new PlayerFigure(body);
  fig.setKit(kit);
  fig.update(0, 0, 0, 0, false, true, 0);
  return fig;
}

const at = (fig: PlayerFigure, name: string) => fig.figure!.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());

for (const body of ['man', 'woman'] as const) {
  test(`${body} shifts onto each planted foot while keeping the head steadier than the hips`, () => {
    for (const sprint of [false, true]) {
      const fig = player(body), ring = new FootRing();
      const speed = sprint ? CONFIG.PLAYER.sprint : CONFIG.PLAYER.walk, dt = sprint ? 1 / 120 : 1 / 60;
      let step = -Infinity, plant = new THREE.Vector3(), foot = '', contacts = 0, peakSway = 0;
      for (let i = 1; i <= 2.2 / dt; i++) {
        fig.update(0, 0, -speed * dt * i, 0, false, true, dt);
        if (i <= 1 / dt) continue; // Let the crossfade and acceleration settle.
        peakSway = Math.max(peakSway, Math.abs(at(fig, 'Head').x));
        ring.clear();
        fig.feet(ring, sprint);
        if (ring.count) {
          foot = ring.events[0].x < 0 ? 'FootL' : 'FootR';
          plant = at(fig, foot);
          step = i;
        }
        // Sample under load, 50 ms after the contact that drives sound and dust.
        if (i - step !== Math.round(0.05 / dt)) continue;
        const shift = at(fig, 'Body').x * Math.sign(plant.x);
        expect(shift).toBeGreaterThan(sprint ? 0.015 : 0.03);
        expect(shift).toBeLessThan(sprint ? 0.027 : 0.045);
        expect(at(fig, foot).distanceTo(plant)).toBeLessThan(0.005);
        contacts++;
      }
      expect(contacts).toBeGreaterThanOrEqual(4);
      expect(peakSway).toBeLessThan(sprint ? 0.024 : 0.033);
      fig.dispose();
    }
  });

  test(`${body} plants both feet through contact at 7 m/s, with a longer stride than the jog`, () => {
    const fig = player(body), ring = new FootRing(), dt = 1 / 120;
    const mesh = fig.figure!.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh;
    const vertex = new THREE.Vector3();
    // Only the sole vertices from the idle pose. The ankle blends into the shin.
    const soles: number[][] = [[], []];
    fig.updateMatrixWorld(true);
    for (let i = 0; i < mesh.geometry.getAttribute('position').count; i++) {
      mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld);
      if (vertex.y < 0.025) soles[vertex.x < 0 ? 0 : 1].push(i);
    }
    const soleAt = new THREE.Vector3(), centre = new THREE.Vector3();
    let step = -Infinity, foot = '', planted = new THREE.Vector3(), steps = 0;
    for (let i = 1; i <= 360; i++) {
      fig.update(0, 0, -7 * dt * i, 0, false, true, dt);
      if (i <= 120) continue; // beyond the start and crossfade
      ring.clear();
      fig.feet(ring, true);
      if (ring.count) {
        const event = ring.events[0];
        expect(event.run).toBe(true);
        const down = event.x < 0 ? 'FootL' : 'FootR';
        expect(down).not.toBe(foot);
        foot = down;
        step = i;
        steps++;
        planted = at(fig, foot);
      }
      // The ground passes nearly half a metre in the first 67 ms of contact.
      if (i - step <= 8) {
        const ankle = at(fig, foot);
        expect(ankle.y).toBeGreaterThan(0);
        expect(ankle.y).toBeLessThan(0.03);
        expect(ankle.distanceTo(planted), foot).toBeLessThan(0.02);
        fig.updateMatrixWorld(true);
        const sole = soles[foot === 'FootL' ? 0 : 1];
        let floor = Infinity;
        centre.set(0, 0, 0);
        for (const index of sole) {
          mesh.getVertexPosition(index, vertex).applyMatrix4(mesh.matrixWorld);
          floor = Math.min(floor, vertex.y);
          centre.add(vertex);
        }
        centre.divideScalar(sole.length);
        if (i === step) soleAt.copy(centre);
        expect(Math.abs(floor), foot).toBeLessThan(0.005);
        expect(centre.distanceTo(soleAt), foot).toBeLessThan(0.02);
      }
    }
    expect(steps).toBeGreaterThanOrEqual(8);
    expect(steps).toBeLessThanOrEqual(9);
    fig.dispose();
  });

  test(`${body} launches, tucks both legs, extends, absorbs the landing and recovers`, () => {
    const fig = player(body), dt = 1 / 60;
    const sample = (air: number | null, age = Infinity) => {
      fig.setMotionState(air, age);
      fig.update(0, 0, 0, 0, false, true, dt);
      const feet = [at(fig, 'FootL').y, at(fig, 'FootR').y];
      return { hip: at(fig, 'Body').y, low: Math.min(...feet), high: Math.max(...feet), fist: at(fig, 'FistR').y };
    };
    const idle = sample(null), launch = sample(0.16), tuck = sample(0.48), reach = sample(0.93);
    const touch = sample(null, 0), impact = sample(null, 0.085), settled = sample(null, 0.45);
    expect(launch.high - launch.low).toBeGreaterThan(0.09);
    expect(tuck.low).toBeGreaterThan(launch.low + 0.1);
    expect(tuck.high).toBeGreaterThan(0.25);
    expect(tuck.fist).toBeGreaterThan(idle.fist + 0.12);
    expect(reach.high).toBeLessThan(tuck.low - 0.08);
    expect(touch.high).toBeLessThan(0.03);
    expect(impact.high).toBeLessThan(0.03);
    expect(impact.hip).toBeLessThan(touch.hip - 0.09);
    expect(Math.abs(settled.hip - idle.hip)).toBeLessThan(0.02);
    expect(fig.fist).toBe(fig.figure!.getObjectByName('FistR'));
    fig.dispose();
  });

  test(`${body} keeps a clear split between the tucked heels and drives the opposite hand forward`, () => {
    const fig = player(body);
    fig.setMotionState(0.5, Infinity);
    fig.update(0, 0.635, 0, 0, false, true, 1 / 60);
    const left = at(fig, 'FootL'), right = at(fig, 'FootR');
    expect(Math.abs(left.z - right.z)).toBeGreaterThan(0.5);
    const front = at(fig, left.z < right.z ? 'FistR' : 'FistL');
    const back = at(fig, left.z < right.z ? 'FistL' : 'FistR');
    expect(back.z - front.z).toBeGreaterThan(0.68);
    expect(back.y).toBeGreaterThan(Math.max(left.y, right.y) + 0.2);
    // From slightly ahead on the near knee's side, the far ankle should still
    // project clear of the hips even with the default chase angle looking down.
    const rig = new ChaseRig(65);
    rig.look(true, left.z < right.z ? 1.92 : -1.92, 0, 0);
    rig.follow({ x: 0, z: 0, yaw: 0, pitch: 0 }, CONFIG.PLAYER.eye, [], 1 / 60, 0.635);
    const camera = new THREE.PerspectiveCamera(65, 1.6);
    const c = rig.cam;
    camera.position.set(c.x, c.y, c.z);
    camera.lookAt(c.lookX, c.lookY, c.lookZ);
    camera.updateMatrixWorld();
    const rear = left.z < right.z ? right : left;
    expect(Math.abs(rear.project(camera).x - at(fig, 'Body').project(camera).x)).toBeGreaterThan(0.08);
    const mesh = fig.figure!.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh;
    fig.updateMatrixWorld(true);
    const vertex = new THREE.Vector3();
    let bottom = Infinity;
    for (let i = 0; i < mesh.geometry.getAttribute('position').count; i++) {
      bottom = Math.min(bottom, mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld).y);
    }
    expect(bottom).toBeGreaterThan(0.8);
    fig.dispose();
  });
}

test('a running landing plants the leading foot through compression and resumes on the other foot', () => {
  const fig = player('man'), ring = new FootRing(), dt = 1 / 120;
  for (let i = 1; i <= 240; i++) {
    const jumping = i > 120;
    fig.setMotionState(jumping ? (i - 120) / 120 : null, Infinity, Infinity, jumping ? 0 : 7);
    fig.update(0, 0, -7 * dt * i, 0, false, true, dt);
  }
  const lead = at(fig, 'FootL').z < at(fig, 'FootR').z ? 'FootL' : 'FootR';
  const plant = at(fig, lead);
  for (let i = 0; i < 45; i++) {
    fig.setMotionState(null, dt * i, Infinity, 7);
    fig.update(0, 0, -7 * dt * (240 + i), 0, false, true, dt);
    fig.feet(ring, true);
    if (i <= 8) expect(at(fig, lead).distanceTo(plant)).toBeLessThan(0.02);
  }
  expect(ring.count).toBe(1);
  expect(Math.sign(ring.events[0].x)).toBe(-Math.sign(plant.x));
  fig.dispose();
});

test('a buffered second jump leaves the preceding impact behind', () => {
  const fig = player('woman');
  fig.setMotionState(0.15, Infinity);
  fig.update(0, 0.3, 0, 0, false, true, 1 / 60);
  const hip = at(fig, 'Body');
  fig.setMotionState(0.15, 0.085);
  fig.update(0, 0.3, 0, 0, false, true, 1 / 60);
  expect(at(fig, 'Body').distanceTo(hip)).toBeLessThan(0.001);
  fig.dispose();
});

test('a jump in motion has no steps, even at sprint speed, and a held frame never accumulates pose', () => {
  const fig = player('man'), ring = new FootRing(), dt = 1 / 60;
  for (let i = 1; i <= 60; i++) fig.update(0, 0, -7 * dt * i, 0, false, true, dt);
  for (let i = 1; i <= 60; i++) {
    fig.setMotionState(i / 60, Infinity);
    fig.update(0, 1, -7 * dt * (i + 60), 0, false, true, dt);
    fig.feet(ring, true);
    if (i === 30) {
      const held = ['Head', 'FootL', 'FootR', 'FistR'].map((name) => at(fig, name));
      for (let j = 0; j < 10; j++) fig.update(0, 1, -10.5, 0, false, true, 0);
      expect(['Head', 'FootL', 'FootR', 'FistR'].map((name) => at(fig, name))).toEqual(held);
    }
  }
  expect(ring.count).toBe(0);
  fig.dispose();
});

test('a moving support carries the player without playing a stride', () => {
  const fig = player('man'), ring = new FootRing();
  for (let i = 1; i <= 60; i++) {
    fig.setMotionState(null, Infinity, Infinity, 0);
    fig.update(i / 10, 0, 0, 0, false, true, 1 / 60);
    fig.feet(ring, false);
  }
  expect(fig.groundSpeed).toBe(0);
  expect(ring.count).toBe(0);
  fig.dispose();
});

test('a teleport to a stationary conversation clears the stride and its previous momentum immediately', () => {
  const fig = player('man'), dt = 1 / 60;
  fig.setMotionState(null, Infinity, 3, 7);
  for (let i = 1; i <= 60; i++) fig.update(0, 0, -7 * dt * i, 0, false, true, dt);
  fig.setMotionState(null, Infinity, Infinity, 0);
  for (let i = 1; i <= 24; i++) {
    fig.update(25, 0, 100, i * 0.15, false, true, dt);
    expect(at(fig, 'Body').y).toBeGreaterThan(0.55);
    expect(Math.max(at(fig, 'FootL').y, at(fig, 'FootR').y)).toBeLessThan(0.03);
  }
  fig.dispose();
});

test('returning from first person in mid-air forgets the sprint before the camera cut', () => {
  const standing = player('man'), running = player('man');
  for (let i = 1; i <= 60; i++) {
    standing.update(0, 0, 0, 0, false, true, 1 / 60);
    running.update(0, 0, -7 * i / 60, 0, false, true, 1 / 60);
  }
  for (const fig of [standing, running]) {
    fig.update(0, 0, 0, 0, false, false, 1 / 60);
    fig.setMotionState(0.95, Infinity, Infinity, 0);
    fig.update(0, 0.1, 0, 0, false, true, 1 / 60);
    for (let i = 0; i < 18; i++) {
      fig.setMotionState(null, i / 60, Infinity, 0);
      fig.update(0, 0, 0, 0, false, true, 1 / 60);
    }
  }
  // The two idle phases may differ, but neither should brake from a remembered sprint.
  expect(Math.abs(at(standing, 'Body').y - at(running, 'Body').y)).toBeLessThan(0.02);
  standing.dispose();
  running.dispose();
});

test('weight shifts forward into a sprint, banks into a turn, and settles over both feet on braking', () => {
  const fig = player('woman'), dt = 1 / 60;
  let x = 0, z = 0, yaw = 0;
  const move = (speed: number, turn = 0, frames = 1) => {
    let pitch = 0, side = 0;
    for (let i = 0; i < frames; i++) {
      yaw += turn * dt;
      const s = Math.sin(yaw), c = Math.cos(yaw);
      x += speed * s * dt;
      z -= speed * c * dt;
      fig.update(x, 0, z, yaw, false, true, dt);
      const lean = at(fig, 'Head').sub(at(fig, 'Body'));
      pitch += lean.x * s - lean.z * c;
      side += lean.x * c + lean.z * s;
    }
    return { pitch: pitch / frames, side: side / frames, height: at(fig, 'Body').y };
  };
  move(4, 0, 40);
  const walk = move(4, 0, 30);
  const start = move(7, 0, 8);
  move(7, 0, 40);
  const sprint = move(7, 0, 30);
  expect(sprint.pitch).toBeGreaterThan(walk.pitch + 0.04);
  expect(start.pitch).toBeGreaterThan(sprint.pitch + 0.018);
  expect(move(7, 3, 20).side).toBeGreaterThan(0.04);
  expect(move(7, -3, 30).side).toBeLessThan(-0.04);
  const braking = move(0, 0, 6);
  expect(Math.max(at(fig, 'FootL').y, at(fig, 'FootR').y)).toBeLessThan(0.06);
  const settled = move(0, 0, 40);
  expect(settled.height - braking.height).toBeGreaterThan(0.04);
  expect(Math.abs(settled.side)).toBeLessThan(0.01);
  fig.dispose();
});

test('as the chase arm collapses, the face and body fade together without blending or changing programs', () => {
  const fig = player('woman');
  const mesh = fig.figure!.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh;
  const material = mesh.material as THREE.MeshPhysicalMaterial;
  const version = material.version;
  function draw(distance: number) {
    fig.setMotionState(null, Infinity, distance);
    fig.update(0, 0, 0, 0, false, true, 1 / 60);
    const face = fig.faces.mesh;
    const fade = face.count ? face.geometry.getAttribute('aBlinkFade').getY(0) : 0;
    expect(material.opacity).toBeCloseTo(fade, 5);
    expect(material.transparent).toBe(false);
    expect(material.depthWrite).toBe(true);
    expect(material.version).toBe(version);
    return fade;
  }
  expect(draw(CONFIG.CHASE.bodyArm)).toBe(0);
  const near = draw(CONFIG.CHASE.bodyArm + 0.25);
  expect(near).toBeGreaterThan(0);
  expect(near).toBeLessThan(1);
  expect(draw(2)).toBe(1);
  fig.dispose();
});

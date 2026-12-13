import * as THREE from 'three';
import { expect, test } from 'vitest';
import { FLOOR_Y } from '../../src/core/houseForm';
import { ContactShadows } from '../../src/render/figure/contactShadows';
import { PeopleView, type ShownPose } from '../../src/render/people';
import { PlayerFigure } from '../../src/render/playerFigure';
import { drawCost } from './drawCost';
import { loadKit } from './playerHead';

test('the player and cookhouse crew share one draw on Low and leave no shadows when hidden', () => {
  const kit = loadKit(), people = new PeopleView(), you = new PlayerFigure('man');
  people.enableContacts();
  people.setKit(kit);
  you.setKit(kit);
  const mesh = people.getObjectByName('figureContacts') as THREE.InstancedMesh;
  const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 100);
  cam.position.set(-20, 1.7, 18);
  const pose: ShownPose = {
    id: 'tamsin', x: -20, z: 16, yaw: 0, gait: 'still', speed: 0, activity: 'idle', place: 'cookhouse', onStage: true,
  };
  const dt = 1 / 60;
  people.update([pose], cam, dt, 'low');
  you.update(-19, 0, 16, 0, false, true, dt);
  people.updateContacts(you, true);
  expect(drawCost(mesh)).toEqual({ draws: 1, casting: 0, triangles: 12 });
  expect(mesh.material).toMatchObject({ transparent: true, depthWrite: false, depthTest: true });
  expect(mesh.instanceMatrix.array[13]).toBeCloseTo(FLOOR_Y + 0.004, 5);
  expect(mesh.instanceMatrix.array[12]).toBeCloseTo(-20);
  expect(mesh.instanceMatrix.array[3 * 16 + 12]).toBeCloseTo(-19);
  people.updateContacts(you, false);
  expect(mesh.visible).toBe(false);
  you.update(-19, 0, 16, 0, false, false, dt);
  people.updateContacts(you, true);
  expect(mesh.count).toBe(3);
  for (const change of [{ staged: true }, { lift: 0.3 }, { onStage: false }]) {
    people.update([{ ...pose, ...change }], cam, dt, 'high');
    people.updateContacts(you, true);
    expect(mesh.visible).toBe(false);
  }
  you.setMotionState(0.3, Infinity);
  you.update(-19, 0, 16, 0, false, true, dt);
  people.updateContacts(you, true);
  expect(mesh.count).toBe(0);
  people.dispose();
  you.dispose();
  expect(mesh.parent).toBeNull();
});

test('a lifting foot fades out while the planted foot tracks its ankle on the yard path', () => {
  const batch = new ContactShadows(1), body = new THREE.Group(), foot = new THREE.Bone();
  body.position.set(-10, 0, 0);
  body.add(foot);
  const submit = () => {
    batch.begin();
    batch.addFigure(body, [foot, null], 1);
    batch.end();
  };
  foot.position.set(0.15, 0.12, 0.1);
  submit();
  expect(batch.mesh.count).toBe(2);
  expect(batch.mesh.instanceMatrix.array[16 + 12]).toBeCloseTo(-9.85);
  expect(batch.mesh.instanceMatrix.array[16 + 13]).toBeCloseTo(0.009, 5);
  const strength = batch.mesh.geometry.getAttribute('aStrength'), planted = strength.getX(1);
  foot.position.y = 0.24;
  submit();
  expect(strength.getX(1)).toBeLessThan(planted);
  foot.position.y = 0.36;
  submit();
  expect(batch.mesh.count).toBe(1);
  body.position.set(0, 0, 0); // the lift shaft
  submit();
  expect(batch.mesh.visible).toBe(false);
  batch.dispose();
});

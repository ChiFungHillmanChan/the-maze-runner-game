import * as THREE from 'three';
import { expect, test } from 'vitest';
import { LiftHand } from '../../src/render/liftHand';
import { CHAIN_AT, LIFT_CONTACT } from '../../src/story/lift';
import { AXE_SPOT, CASE_SPOT } from '../../src/story/beats/lift';

test.each(['bram', 'cass'] as const)('%s stays clear of the centre, grips through pickup and lines up with both props', id => {
  const scene = new THREE.Scene(), hand = new LiftHand(scene);
  const [item, palm, arm] = hand.root.children;
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, .1, 140);
  const point = new THREE.Vector3();
  const bram = id === 'bram', source = bram ? AXE_SPOT : CASE_SPOT;
  camera.position.set(source.x, 1.6, source.z + (bram ? 1 : -1));
  camera.lookAt(source.x, 1, source.z);
  camera.updateMatrixWorld();
  hand.show(id, 'take', .083, camera, null, 0, false);
  expect(arm.scale.x).toBe(1);
  expect(arm.scale.z).toBe(1);
  const elbow = arm.localToWorld(point.set(0, 1, 0)).project(camera);
  expect(elbow.y).toBeLessThan(-1);
  for (const t of [.15, .23, .28, .32, .39, .64]) {
    hand.show(id, 'take', t, camera, null, 0, false);
    expect(palm.position.distanceTo(item.position)).toBeLessThan(.001);
    expect(palm.scale.distanceTo(item.scale)).toBeLessThan(.001);
  }
  for (const aspect of [16 / 9, 4 / 3, 9 / 16]) {
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    hand.show(id, null, 0, camera, null, 0, false);
    const centre = item.localToWorld(point.set(0, bram ? .51 : .35, 0)).project(camera);
    expect(centre.x).toBeGreaterThan(.22);
    expect(centre.x).toBeLessThan(.96);
    expect(Math.abs(centre.y)).toBeLessThan(.7);
    expect(hand.root.visible && palm.visible && arm.visible).toBe(true);
  }
  for (const action of ['glass', 'chain'] as const) {
    const glass = action === 'glass', at = glass ? CASE_SPOT : CHAIN_AT;
    camera.position.set(at.x, 1.6, at.z + (glass ? -1 : 1));
    camera.lookAt(at.x, glass ? 1.3 : .6, at.z);
    camera.updateMatrixWorld();
    hand.show(id, action, LIFT_CONTACT, camera, null, 0, false);
    const contact = item.localToWorld(point.set(bram ? .12 : .13, bram ? .51 : .35, 0)).project(camera);
    expect(Math.hypot(contact.x, contact.y)).toBeLessThan(.01);
  }
  // No foreground fist left behind when the view switches.
  hand.show(id, null, 0, camera, { liftMatrix: out => { out.makeTranslation(4, 1, 3); return true; } }, 0, false);
  expect(palm.visible || arm.visible).toBe(false);
  expect(item.getWorldPosition(point).toArray()).toEqual([4, 1, 3]);
  hand.show(null, null, 0, camera, null, 0, false);
  expect(hand.root.visible).toBe(false);
  hand.dispose();
  expect(scene.children).toHaveLength(0);
});

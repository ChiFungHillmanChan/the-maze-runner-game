import { AnimationMixer, Box3, Matrix4, PerspectiveCamera, Vector3, type SkinnedMesh } from 'three';
import { expect, test } from 'vitest';
import { BODY_IDS } from '../../../src/people/bodies';
import { applyProportions, makePerson, proportionBones } from '../../../src/render/characters';
import { HAND } from '../../../src/render/held';
import { PlayerFigure } from '../../../src/render/playerFigure';
import { PeopleView } from '../../../src/render/people';
import { loadKit } from '../playerHead';
import { skinnedMeshes } from '../synthBody';

const kit = loadKit();

// The wrist's local axes, but in metres, mirrored so both hands read alike.
function span(mesh: SkinnedMesh, side: string, name: string) {
  const joints = mesh.skeleton.bones;
  const wrist = joints.find(b => b.name === 'Fist' + side)!.matrixWorld;
  const frame = new Matrix4().extractRotation(wrist).setPosition(new Vector3().setFromMatrixPosition(wrist)).invert();
  const joint = joints.findIndex(b => b.name === name + side);
  const index = mesh.geometry.getAttribute('skinIndex');
  const bounds = new Box3(), point = new Vector3();
  for (let i = 0; i < index.count; i++) {
    if (index.getX(i) !== joint) continue;
    mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld).applyMatrix4(frame);
    if (side === 'L') point.x *= -1;
    bounds.expandByPoint(point);
  }
  expect(bounds.isEmpty()).toBe(false);
  return bounds;
}

test('both hands on every body reach, curl and close around the fixed grip in the body draw', () => {
  for (const id of BODY_IDS) {
    const person = makePerson(kit.bodies.get(id)!, { skin: 0, hair: 0, shirt: 0, trousers: 0, accent: 0 });
    const meshes = skinnedMeshes(person);
    expect(meshes, id).toHaveLength(1);
    const mesh = meshes[0];
    // At four pixels per joint these fit in a 12 by 12 bone texture.
    expect(mesh.skeleton.bones.length).toBeLessThanOrEqual(36);
    const bones = proportionBones(person)!;
    const mixer = new AnimationMixer(person);
    mixer.clipAction(kit.clips.get('idle')!).play();
    mixer.update(0);
    applyProportions(bones);
    function pose(motion: 'idle' | 'jog' | 'bench') {
      bones.hands!(motion, 1);
      person.updateMatrixWorld(true);
      mesh.skeleton.update();
    }
    for (const side of ['L', 'R']) {
      pose('idle');
      const free = span(mesh, side, 'Tip');
      expect(free.max.y, id).toBeGreaterThan(.145);
      expect(free.max.y, id).toBeLessThan(.18);
      expect(free.max.z - free.min.z, id).toBeGreaterThan(.065);
      expect(span(mesh, side, 'Pad').max.z, id).toBeGreaterThan(free.max.z + .012);
      pose('jog');
      const running = span(mesh, side, 'Tip');
      expect(running.max.y, id).toBeLessThan(free.max.y - .02);
      pose('bench');
      const closed = span(mesh, side, 'Tip');
      expect(closed.max.y, id).toBeLessThan(running.max.y - .02);
      expect(closed.max.x, id).toBeLessThan(HAND.x - .01);
      expect(closed.min.y, id).toBeLessThan(HAND.y);
      expect(closed.max.y, id).toBeGreaterThan(HAND.y);
      expect(span(mesh, side, 'Finger').min.y, id).toBeGreaterThan(HAND.y + .006);
      expect(span(mesh, side, 'Pad').min.z, id).toBeGreaterThan(HAND.z);
    }
  }
});

test('the cook opens both hands for a bowl even though serving still uses the bench clip', () => {
  const view = new PeopleView(), camera = new PerspectiveCamera(70, 16 / 9, .1, 130);
  camera.position.y = 1.7;
  camera.updateMatrixWorld(true);
  view.setKit(kit);
  const cook = view.figure('tamsin')!;
  const show = (action: 'stir' | 'serve') => {
    view.update([{ id: 'tamsin', x: 0, z: -3, yaw: 0, gait: 'still', speed: 0, onStage: true,
      activity: 'work', place: 'cookhouse', task: 'bench', since: 1, action }], camera, 1 / 60, 'high');
    cook.root.updateMatrixWorld(true);
    cook.mesh.skeleton.update();
  };
  show('stir');
  expect(span(cook.mesh, 'R', 'Tip').max.y).toBeLessThan(.09);
  show('serve');
  expect(view.clipOf('tamsin')).toBe(kit.clips.get('bench'));
  for (const side of ['L', 'R']) expect(span(cook.mesh, side, 'Tip').max.y).toBeGreaterThan(.145);
  view.dispose();
});

test('the right hand grips at contact, eases on release and resets on re-entry without moving either wrist', () => {
  const fig = new PlayerFigure('man');
  fig.setKit(kit);
  function frame(held: boolean, dt: number, shown = true) {
    fig.setLiftPose(null, null, 0, held);
    fig.update(0, 0, 0, Math.PI, false, shown, dt);
    fig.updateMatrixWorld(true);
  }
  frame(false, 0);
  const joint = (name: string) => fig.figure!.getObjectByName(name)!;
  const right = joint('FingerR'), left = joint('FingerL'), relaxed = right.rotation.z;
  const wristL = joint('FistL').matrixWorld.clone(), wristR = joint('FistR').matrixWorld.clone();
  expect(relaxed).toBeLessThan(-.5);
  frame(true, 0);
  expect(right.rotation.z).toBeCloseTo(0);
  expect(left.rotation.z).toBeCloseTo(-relaxed);
  expect(joint('FistL').matrixWorld.equals(wristL)).toBe(true);
  expect(joint('FistR').matrixWorld.equals(wristR)).toBe(true);
  frame(false, .04);
  expect(right.rotation.z).toBeGreaterThan(relaxed);
  expect(right.rotation.z).toBeLessThan(0);
  frame(false, .2);
  expect(right.rotation.z).toBeCloseTo(relaxed);
  frame(true, 0);
  frame(false, 0, false);
  frame(false, 0);
  expect(right.rotation.z).toBeCloseTo(relaxed);
  fig.dispose();
});

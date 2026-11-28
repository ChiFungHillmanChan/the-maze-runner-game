import * as THREE from 'three';
import { expect, test } from 'vitest';
import { makeAware } from '../../src/render/gfx/aware';
import { HIGH, LOW, drawCost, tell, tellSky } from './drawCost';
import { skyAt } from '../../src/render/sky';

test('drawCost counts what is drawn', () => {
  const g = new THREE.Group(), box = new THREE.BoxGeometry(), m = new THREE.MeshStandardMaterial();
  const a = new THREE.Mesh(box, m); a.castShadow = true;
  const none = new THREE.InstancedMesh(box, m, 4); none.count = 0;
  const some = new THREE.InstancedMesh(box, m, 4); some.count = 3;
  const hidden = new THREE.Mesh(box, m); hidden.visible = false;
  g.add(a, none, some, hidden);
  expect(drawCost(g)).toEqual({ draws: 2, casting: 1, triangles: 12 + 36 });
});

test('drawCost counts a material array once a group, and honours the draw range', () => {
  const geo = new THREE.BoxGeometry();
  geo.clearGroups(); geo.addGroup(0, 18, 0); geo.addGroup(18, 18, 1);
  const two = new THREE.Mesh(geo, [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()]);
  const part = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  part.geometry.setDrawRange(0, 12);
  expect(drawCost(new THREE.Group().add(two, part))).toEqual({ draws: 3, casting: 0, triangles: 12 + 4 });
});

test('drawCost counts a transparent DoubleSide material twice, as three draws it (BackSide, then FrontSide), unless it is forced to one pass', () => {
  const box = new THREE.BoxGeometry(), two = (m: THREE.Material): number => drawCost(new THREE.Mesh(box, m)).draws;
  const glass = new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide });
  expect(two(glass)).toBe(2);
  expect(two(new THREE.MeshBasicMaterial({ transparent: true, side: THREE.FrontSide }))).toBe(1);
  expect(two(new THREE.MeshBasicMaterial({ transparent: false, side: THREE.DoubleSide }))).toBe(1);
  expect(two(new THREE.MeshBasicMaterial({ transparent: true, side: THREE.BackSide }))).toBe(1);
  const single = new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide });
  single.forceSinglePass = true;
  expect(two(single)).toBe(1);
  // A ShaderMaterial is forced to one pass by three itself (ShaderMaterial.js sets forceSinglePass), so it is one draw.
  expect(two(new THREE.ShaderMaterial({ transparent: true, side: THREE.DoubleSide }))).toBe(1);
  const caster = new THREE.Mesh(box, glass);
  caster.castShadow = true;
  expect(drawCost(caster)).toMatchObject({ draws: 2, casting: 1 }); // the shadow pass draws it once
  // An instanced mesh of one, and a material array: each material of a group is its own draw, and its own passes.
  const inst = new THREE.InstancedMesh(box, glass, 5);
  expect(drawCost(inst)).toEqual({ draws: 2, casting: 0, triangles: 12 * 5 * 2 });
  const geo = new THREE.BoxGeometry();
  geo.clearGroups(); geo.addGroup(0, 18, 0); geo.addGroup(18, 18, 1);
  expect(drawCost(new THREE.Mesh(geo, [glass, new THREE.MeshBasicMaterial()])).draws).toBe(3);
});

test('HIGH and LOW are the desktop presets, and tell reaches every aware thing under a root', () => {
  expect(HIGH.shadows).not.toBe('off');
  expect(LOW.shadows).not.toBe('off'); // Low on a desktop keeps 1024 px shadows; only a phone's Low has none
  expect(HIGH.grass).not.toBe(LOW.grass);
  const seen: string[] = [];
  const root = new THREE.Group().add(makeAware(new THREE.Group(), { graphics: (v) => seen.push(v.grass), sky: (s) => seen.push(`sky${s.night}`) }));
  tell(root, LOW);
  tellSky(root, skyAt({ day: 1, phase: 'day', t: 10 }));
  expect(seen).toEqual([LOW.grass, 'sky0']);
});

test('drawCost counts a plain mesh on instanced geometry by its instanceCount, capped by its instanced attributes, none at 0', () => {
  const box = new THREE.BoxGeometry(), geo = new THREE.InstancedBufferGeometry();
  geo.index = box.index;
  geo.setAttribute('position', box.getAttribute('position'));
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(10), 1));
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  geo.instanceCount = 4;
  expect(drawCost(m)).toEqual({ draws: 1, casting: 0, triangles: 12 * 4 });
  geo.instanceCount = 50; // three draws as many as its instanced attributes hold
  expect(drawCost(m).triangles).toBe(12 * 10);
  geo.instanceCount = 0; // three issues no draw at all
  expect(drawCost(m)).toEqual({ draws: 0, casting: 0, triangles: 0 });
  geo.instanceCount = Infinity; // InstancedBufferGeometry's own default: all it holds
  expect(drawCost(m).triangles).toBe(12 * 10);
});

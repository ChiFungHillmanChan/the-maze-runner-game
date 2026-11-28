import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CageView } from '../../src/render/base';
import { baseMaterials } from '../../src/render/base/materials';
import { BedsView } from '../../src/render/crops';

// The run's compile (Game.compileAll, through SceneKit.compile) walks every mesh in the scene, shown or hidden, but the
// first frame draws only the shown ones, and a program is keyed by what a material is made of, not by the object. So
// what shows long after the start (a bed turning sown or ripe at a dawn, the cage's car on its first rise) must wear a
// material that a mesh shown from the start wears too, or one made the same way. Pinned here; the browser count that
// proves it (renderer.info.programs across each event) is the shots views fields-sown, fields-ripe and cage-rise.

const mesh = (root: THREE.Object3D, name: string): THREE.Mesh => root.getObjectByName(name) as THREE.Mesh;

test('the beds: sown, ripe and the tilled stage wear the materials of meshes shown from the start', () => {
  const beds = new BedsView();
  const soil = mesh(beds, 'field1.bare').material, crops = mesh(beds, 'field3.poles').material;
  expect(mesh(beds, 'field1.bare').visible && mesh(beds, 'field3.poles').visible).toBe(true);
  for (const id of ['field1', 'field2', 'field3', 'field4']) {
    expect(mesh(beds, `${id}.tilled`).material).toBe(soil);
    expect(mesh(beds, `${id}.sown`).material).toBe(crops);
    expect(mesh(beds, `${id}.ripe`).material).toBe(crops);
    expect(mesh(beds, `${id}.ripe`).visible).toBe(false); // built hidden: only the walk of the compile reaches it
  }
  beds.dispose();
});

test("the cage: the iron is the shut leaves' material, and the timber is made as the base's wood slot is", () => {
  const cage = new CageView();
  const [wood, iron] = mesh(cage, 'cageCar').material as THREE.MeshStandardMaterial[];
  expect(mesh(cage, 'cageLeaves').visible).toBe(true);
  expect(mesh(cage, 'cageLeaves').material).toBe(iron);
  expect(mesh(cage, 'cageCar').visible).toBe(false);
  expect(mesh(cage, 'cageCrates').material).toBe(wood);
  // The same program as the houses' timber (shown from the start): the same maps, the same switches.
  const house = baseMaterials().wood;
  expect(wood.map).toBe(house.map);
  expect(wood.normalMap).toBe(house.normalMap);
  expect(wood.roughnessMap).toBe(house.roughnessMap);
  for (const k of ['vertexColors', 'flatShading', 'side', 'transparent', 'alphaTest', 'metalness', 'envMapIntensity'] as const) expect(wood[k], k).toBe(house[k]);
  cage.dispose();
});

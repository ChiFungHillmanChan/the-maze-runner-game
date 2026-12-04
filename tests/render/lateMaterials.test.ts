import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CageView } from '../../src/render/base';
import { baseMaterials } from '../../src/render/base/materials';
import { BedsView } from '../../src/render/crops';
import { partsMaterial } from '../../src/render/props';
import { mainKind } from '../../src/render/gfx/mainWarm';
import { StoryPropsView } from '../../src/render/storyProps';

// The run's compile (Game.compileAll, through SceneKit.compile) walks every mesh in the scene, shown or hidden, but the
// first frame draws only the shown ones, and a program is keyed by what a material is made of, not by the object. So
// what shows long after the start (a bed turning sown or ripe at a dawn, a wreck's crates on its day) must wear a
// material that a mesh shown from the start wears too, or one made the same way. Pinned here; the browser count that
// proves it (renderer.info.programs across each event) is the shots views fields-sown, fields-ripe and cage-rise.

const mesh = (root: THREE.Object3D, name: string): THREE.Mesh => root.getObjectByName(name) as THREE.Mesh;

test('the beds: the tilled, sown, ripe and cut looks wear the materials of meshes shown from the start', () => {
  // Base detail part 5: the bare look shows the soil and its weeds; the ridges are the soil's material, every code-built
  // plant (seedlings, crops, stubble) the weeds', and the wheat's three stages one program among them (made alike, one
  // key), hidden from the start as the compile's walk reaches them.
  const beds = new BedsView();
  const soil = mesh(beds, 'field1.soil').material, plants = mesh(beds, 'field2.weeds').material;
  expect(mesh(beds, 'field1.soil').visible && mesh(beds, 'field2.weeds').visible && mesh(beds, 'field3.poles').visible).toBe(true);
  const wheatKeys = new Set<string>();
  for (const id of ['field1', 'field2', 'field3', 'field4']) {
    expect(mesh(beds, `${id}.ridges`).material).toBe(soil);
    expect(mesh(beds, `${id}.weeds`).material).toBe(plants);
    for (const stage of ['sown', 'ripe', 'cut']) {
      const m = mesh(beds, `${id}.${stage}`);
      expect(m.visible, `${id}.${stage}`).toBe(false); // built hidden: only the walk of the compile reaches it
      if (id === 'field1') wheatKeys.add((m.material as THREE.Material).customProgramCacheKey());
      else expect(m.material, `${id}.${stage}`).toBe(plants);
    }
  }
  expect(wheatKeys.size).toBe(1);
  beds.dispose();
});

test("the landing: a wreck's crates, the one thing ever shown there, are timber made as the base's wood slot is (SP-4)", () => {
  const cage = new CageView();
  const [wood, iron] = mesh(cage, 'cageCar').material as THREE.MeshStandardMaterial[];
  // Nothing of the old lift is shown, from the start or later: its leaves, car and rope are built hidden and stay so.
  for (const name of ['cageLeaves', 'cageCar', 'cageRope']) expect(mesh(cage, name).visible, name).toBe(false);
  expect(mesh(cage, 'cageLeaves').material).toBe(iron);
  expect(mesh(cage, 'cageCrates').visible).toBe(false); // until a wreck day
  expect(mesh(cage, 'cageCrates').material).toBe(wood);
  // The same program as the houses' timber (shown from the start): the same maps, the same switches.
  const house = baseMaterials().wood;
  expect(wood.map).toBe(house.map);
  expect(wood.normalMap).toBe(house.normalMap);
  expect(wood.roughnessMap).toBe(house.roughnessMap);
  for (const k of ['vertexColors', 'flatShading', 'side', 'transparent', 'alphaTest', 'metalness', 'envMapIntensity'] as const) expect(wood[k], k).toBe(house[k]);
  cage.dispose();
});

test("the story's core, first shown mid-scene (the burn's drop), wears partsMaterial's program, and its crystal stays faceted", () => {
  // StoryPropsView builds a prop's mesh the first time the story shows it, so the core is never in the run's compile:
  // its material must key the same program as the props shown from the start (the landmarks, the exit). Roughness and
  // the emissive are uniforms, not part of the key.
  const scene = new THREE.Scene();
  const v = new StoryPropsView(scene);
  v.apply([{ id: 'core', state: 'loose', x: 0, z: 0, yaw: 0 }]);
  const core = (v as unknown as { coreMaterial: THREE.MeshStandardMaterial }).coreMaterial;
  const body = scene.getObjectByName('story-core') as THREE.Mesh;
  expect(body.material).toBe(core);
  const parts = partsMaterial();
  for (const k of ['vertexColors', 'flatShading', 'side', 'transparent', 'alphaTest', 'fog', 'map', 'normalMap', 'roughnessMap', 'emissiveMap', 'metalnessMap', 'alphaMap', 'aoMap'] as const) {
    expect(core[k], k).toBe(parts[k]);
  }
  // Faceted by its geometry, not by flat shading: every triangle's three normals are one, square to its edges.
  const pos = body.geometry.getAttribute('position'), nrm = body.geometry.getAttribute('normal');
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), m = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    n.fromBufferAttribute(nrm, i);
    for (const j of [i + 1, i + 2]) expect(m.fromBufferAttribute(nrm, j).distanceTo(n), `triangle ${i / 3}`).toBeLessThan(1e-5);
    expect(Math.abs(n.dot(b.clone().sub(a).normalize())), `triangle ${i / 3}`).toBeLessThan(1e-4);
    expect(Math.abs(n.dot(c.clone().sub(a).normalize())), `triangle ${i / 3}`).toBeLessThan(1e-4);
  }
  v.dispose();
});

test('the story props in look C: every kind and state shown wears a material whose twin was in the scene from construction', () => {
  const scene = new THREE.Scene(), v = new StoryPropsView(scene);
  const warm = scene.getObjectByName('storyPropWarm')!;
  expect(warm).toBeDefined(); // before any prop is shown: the run's compile walks it
  const twins = new Map((warm.children as THREE.Mesh[]).map((t) => [t.material, t]));
  for (const [id, state] of [['stone', 'fallen'], ['slab', 'shut'], ['slab', 'open'], ['trap', 'set'], ['trap', 'burnt'], ['socket', 'empty'], ['socket', 'filled'], ['timber', 'jammed']] as const) { // (desktop-3a final read, F2): propLooks' own list, socket empty too
    v.apply([{ id, state, x: 0, z: 0, yaw: 0 }]);
    const body = scene.getObjectByName(`story-${id}`) as THREE.Mesh;
    expect(twins.has(body.material as THREE.Material), `${id} ${state} has a twin`).toBe(true);
    expect(mainKind(body), `${id} ${state}`).toBe(mainKind(twins.get(body.material as THREE.Material)!));
  }
  // One entry runs set, lit, burnt: the logs wear the one bark all through, the lit stack's flames being the fire's (Q6).
  const trap = (state: string): THREE.Mesh => (v.apply([{ id: 'trap', state, x: 0, z: 0, yaw: 0 }]), scene.getObjectByName('story-trap') as THREE.Mesh);
  const bark = trap('set').material;
  expect(twins.has(bark as THREE.Material), 'trap set').toBe(true);
  expect(trap('lit').material, 'trap lit wears the same bark').toBe(bark);
  expect(trap('burnt').material, 'trap burnt wears bark again').toBe(bark);
  v.dispose();
  expect(scene.getObjectByName('storyPropWarm')).toBeUndefined();
});

test('the story props\' glows: every glow a prop shows wears a material whose twin was in the scene from construction', () => {
  const scene = new THREE.Scene(), v = new StoryPropsView(scene);
  const warm = scene.getObjectByName('storyGlowWarm')!;
  expect(warm).toBeDefined(); // before any prop is shown: the run's compile and the main warm reach it
  const twins = new Map((warm.children as THREE.Mesh[]).map((t) => [t.material, t]));
  expect([...twins.values()].every((t) => !t.visible)).toBe(true);
  for (const [id, state] of [['trap', 'lit'], ['core', 'loose'], ['core', 'carried'], ['core', 'socketed']] as const) {
    v.apply([{ id, state, x: 0, z: 0, yaw: 0 }]);
    const glow = scene.getObjectByName(`storyProp-${id}`)!.getObjectByName('storyGlow') as THREE.Mesh;
    expect(glow.visible, `${id} ${state} glows`).toBe(true);
    const twin = twins.get(glow.material as THREE.Material);
    expect(twin, `${id} ${state} has a twin`).toBeDefined();
    expect(mainKind(glow), `${id} ${state}`).toBe(mainKind(twin!));
  }
  v.dispose();
  expect(scene.getObjectByName('storyGlowWarm')).toBeUndefined();
});

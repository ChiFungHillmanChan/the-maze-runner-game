import * as THREE from 'three';
import { expect, test } from 'vitest';
import { mainKind } from '../../../src/render/gfx/mainWarm';
import { flatGain, PROJECT_UV_KEY } from '../../../src/render/gfx/projectUv';
import { depthKind } from '../../../src/render/gfx/shadowWarm';
import { sessionSurfaces } from '../../../src/render/gfx/surfaces';
import { part, mergeParts } from '../../../src/render/props';
import { PROP_SETS, propLooks, type PropKind } from '../../../src/render/cutscene/propLooks';

const kinds: Array<[PropKind, string]> = [['stone', 'fallen'], ['slab', 'shut'], ['slab', 'open'], ['trap', 'set'], ['trap', 'burnt'], ['socket', 'empty'], ['socket', 'filled'], ['timber', 'jammed']];

test('each prop and state wears its set, projected, its authored palette kept; the core keeps its own', () => {
  const looks = propLooks();
  for (const [kind, state] of kinds) {
    const m = looks.body(kind, state)!;
    const name = PROP_SETS[kind as keyof typeof PROP_SETS], set = sessionSurfaces().set(name);
    expect(m.map, `${kind} ${state}`).toBe(set.map);
    expect(m.normalMap, `${kind} ${state} normal`).toBe(set.normalMap);
    expect(m.roughnessMap, `${kind} ${state} roughness map`).toBe(set.roughnessMap);
    expect(m.roughness, `${kind} ${state} roughness`).toBe(set.roughnessMap ? 1 : set.rough);
    expect(m.metalness).toBe(0);
    expect(m.customProgramCacheKey()).toBe(PROJECT_UV_KEY);
    expect(m.vertexColors).toBe(true);
    expect(m.side).toBe(THREE.DoubleSide);
    expect(m.color.equals(flatGain(PROP_SETS[kind as keyof typeof PROP_SETS]))).toBe(true);
    expect(looks.body(kind, state)).toBe(m); // the same object every call
  }
  for (const state of ['loose', 'carried', 'socketed']) expect(looks.body('core', state)).toBeNull(); // PC4
  // The lit trap's logs keep the bark (its flames are the base's fire now, not cones): the very object the set trap wears, whose twin is in warm.
  expect(looks.body('trap', 'lit')).toBe(looks.body('trap', 'set'));
  expect(looks.body('trap', 'lit')).toBe(looks.body('trap', 'burnt'));
  expect(looks.body('trap', 'lit')!.map).toBe(sessionSurfaces().set('bark').map);
  expect(looks.warm.children.some((t) => (t as THREE.Mesh).material === looks.body('trap', 'lit'))).toBe(true);
  expect(looks.warm.children).toHaveLength(3);
  looks.dispose();
});

test('PC5: every material body hands out has a hidden twin in warm, of the props\' own main and depth kind', () => {
  const looks = propLooks();
  const mats = new Set(kinds.map(([k, s]) => looks.body(k, s)!));
  const twins = looks.warm.children as THREE.Mesh[];
  expect(twins.length).toBe(mats.size); // 3: stone, timber, bark
  for (const m of mats) {
    const twin = twins.find((t) => t.material === m)!;
    expect(twin.visible).toBe(false);
    expect(twin.castShadow && twin.receiveShadow).toBe(true);
    const prop = new THREE.Mesh(mergeParts([part(new THREE.BoxGeometry(1, 1, 1), 0x706a60, [0, 0, 0])]), m);
    prop.castShadow = prop.receiveShadow = true;
    expect(mainKind(twin)).toBe(mainKind(prop)); // the build's main warm draws its pipeline
    expect(depthKind(twin)).toBe(depthKind(prop)); // and the shadow warm its depth program
  }
  looks.dispose();
});

test('dispose frees all three materials and the twins\' geometry, never the session\'s textures', () => {
  const looks = propLooks(), mats = new Set(kinds.map(([k, s]) => looks.body(k, s)!));
  const twins = looks.warm.children as THREE.Mesh[], geometry = twins[0].geometry;
  expect(mats.size).toBe(3);
  let freed = 0, geometries = 0, textures = 0;
  for (const m of mats) {
    m.addEventListener('dispose', () => freed++);
    for (const t of [m.map, m.normalMap, m.roughnessMap]) t?.addEventListener('dispose', () => textures++);
  }
  geometry.addEventListener('dispose', () => geometries++);
  expect(twins.every((t) => t.geometry === geometry)).toBe(true);
  looks.dispose();
  expect(freed).toBe(3);
  expect(geometries).toBe(1);
  expect(textures).toBe(0);
  expect(looks.warm.children.length).toBe(0);
});

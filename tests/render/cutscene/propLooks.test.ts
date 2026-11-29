import * as THREE from 'three';
import { expect, test } from 'vitest';
import { mainKind } from '../../../src/render/gfx/mainWarm';
import { flatGain, PROJECT_UV_KEY } from '../../../src/render/gfx/projectUv';
import { depthKind } from '../../../src/render/gfx/shadowWarm';
import { sessionSurfaces } from '../../../src/render/gfx/surfaces';
import { part, mergeParts } from '../../../src/render/props';
import { PROP_SETS, propLooks, type PropKind } from '../../../src/render/cutscene/propLooks';

const kinds: Array<[PropKind, string]> = [['stone', 'fallen'], ['slab', 'shut'], ['slab', 'open'], ['trap', 'set'], ['trap', 'burnt'], ['socket', 'empty'], ['socket', 'filled'], ['timber', 'jammed']];

test('each prop and state wears its set, projected, its authored palette kept; the core and the lit trap keep theirs', () => {
  const looks = propLooks();
  for (const [kind, state] of kinds) {
    const m = looks.body(kind, state)!;
    expect(m.map, `${kind} ${state}`).toBe(sessionSurfaces().set(PROP_SETS[kind as keyof typeof PROP_SETS]).map);
    expect(m.customProgramCacheKey()).toBe(PROJECT_UV_KEY);
    expect(m.vertexColors).toBe(true);
    expect(m.side).toBe(THREE.DoubleSide);
    expect(m.color.equals(flatGain(PROP_SETS[kind as keyof typeof PROP_SETS]))).toBe(true);
    expect(looks.body(kind, state)).toBe(m); // the same object every call
  }
  for (const state of ['loose', 'carried', 'socketed']) expect(looks.body('core', state)).toBeNull(); // PC4
  expect(looks.body('trap', 'lit')).toBeNull();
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

test('dispose frees the materials and the twins\' geometry, never the session\'s textures', () => {
  const looks = propLooks(), m = looks.body('stone', 'fallen')!, map = m.map!;
  let freed = 0, textures = 0;
  m.addEventListener('dispose', () => freed++);
  map.addEventListener('dispose', () => textures++);
  looks.dispose();
  expect(freed).toBe(1);
  expect(textures).toBe(0);
});

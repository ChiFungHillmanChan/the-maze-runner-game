import * as THREE from 'three';
import { expect, test } from 'vitest';
import { createWorld } from '../../../src/core/world';
import { createBeyond } from '../../../src/render/beyond';
import {
  DISPLAY_HELD_GLSL, DISPLAY_HOLD_KEY, DISPLAY_SETS, holdDisplay, holdDisplaySets, isHeld,
} from '../../../src/render/gfx/unlit';
import { ACES_IN_INV, ACES_OUT_INV, FIT, EXPOSURE_BASE, glslMat3 } from '../../../src/render/gfx/tone';
import { createShaft } from '../../../src/render/shaft';

const W = createWorld(7);

/** The game's two display sets, built as the game builds them (StorySystem: createBeyond; CutscenePlayer: createShaft). */
function sets() {
  const beyond = createBeyond(W.exit), shaft = createShaft();
  const scene = new THREE.Scene();
  scene.add(beyond.group, shaft.group);
  return { scene, beyond, shaft };
}

/** Every material under `root`, once each. */
function materials(root: THREE.Object3D): Set<THREE.Material> {
  const out = new Set<THREE.Material>();
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (m) for (const x of [m].flat()) out.add(x);
  });
  return out;
}
const named = (root: THREE.Object3D, name: string): THREE.Material => (root.getObjectByName(name) as THREE.Mesh).material as THREE.Material;

test('R4-A13: the hold attaches to exactly the five display materials of beyond and shaft, built as the game builds them', () => {
  const { scene, beyond, shaft } = sets();
  const pieces = ['dawnSky', 'dawnSun', 'shaftWalls', 'shaftLampCages', 'shaftBulbs'];
  const want = new Set(pieces.map((n) => named(scene, n)));
  expect(want.size).toBe(5);
  expect(holdDisplaySets(scene)).toBe(5);
  const held = [...materials(scene)].filter(isHeld);
  expect(new Set(held)).toEqual(want); // no more, no fewer
  expect(isHeld(named(beyond.group, 'slope'))).toBe(false); // lit: it goes through ACES as the world does
  beyond.dispose();
  shaft.dispose();
});

test('the two names are the ones Phase 4 builds; a scene without the sets is no error', () => {
  const { beyond, shaft } = sets();
  expect([...DISPLAY_SETS]).toEqual([beyond.group.name, shaft.group.name]);
  const plain = new THREE.Scene();
  plain.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  expect(holdDisplaySets(plain)).toBe(0);
  expect(isHeld((plain.children[0] as THREE.Mesh).material as THREE.Material)).toBe(false);
});

test('a second find holds nothing new and sets no needsUpdate; a set added later is held then', () => {
  const scene = new THREE.Scene();
  const shaft = createShaft();
  scene.add(shaft.group);
  expect(holdDisplaySets(scene)).toBe(3);
  const versions = [...materials(scene)].map((m) => m.version);
  expect(holdDisplaySets(scene)).toBe(0);
  expect([...materials(scene)].map((m) => m.version)).toEqual(versions);
  const beyond = createBeyond(W.exit);
  scene.add(beyond.group);
  expect(holdDisplaySets(scene)).toBe(2);
});

test('holding never touches the colour, the tone mapping or the fog; setLamp still sets the colour', () => {
  const { scene, shaft } = sets();
  const before = [...materials(scene)].map((m) => {
    const b = m as THREE.MeshBasicMaterial;
    return [b.color?.getHex(), b.toneMapped, b.fog, b.blending, b.opacity];
  });
  const versions = [...materials(scene)].map((m) => m.version);
  holdDisplaySets(scene);
  expect([...materials(scene)].map((m) => {
    const b = m as THREE.MeshBasicMaterial;
    return [b.color?.getHex(), b.toneMapped, b.fog, b.blending, b.opacity];
  })).toEqual(before);
  // Held materials are recompiled once (needsUpdate), the rest are untouched.
  const after = [...materials(scene)].map((m) => m.version);
  expect(after.filter((v, i) => v !== versions[i])).toHaveLength(5);
  shaft.setLamp(0.3);
  const walls = named(scene, 'shaftWalls') as THREE.MeshBasicMaterial;
  expect(walls.color.r).toBeCloseTo(0.08 + 0.92 * 0.3, 6);
  expect(isHeld(walls)).toBe(true);
});

test('the shader change: the hold once, just before the tone mapping (and so before the fog); one program key', () => {
  const shader = { fragmentShader: THREE.ShaderLib.basic.fragmentShader, vertexShader: THREE.ShaderLib.basic.vertexShader, uniforms: {} };
  holdDisplay(shader as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer);
  const f = shader.fragmentShader;
  expect(f.split('displayHeld(').length - 1).toBe(2); // the function, and its one call
  expect(f.indexOf('gl_FragColor.rgb = displayHeld( gl_FragColor.rgb );')).toBeLessThan(f.indexOf('#include <tonemapping_fragment>'));
  expect(f.indexOf('gl_FragColor.rgb = displayHeld( gl_FragColor.rgb );')).toBeGreaterThan(f.indexOf('#include <opaque_fragment>'));
  expect(f.indexOf(DISPLAY_HELD_GLSL)).toBeLessThan(f.indexOf('void main'));
  const { scene } = sets();
  holdDisplaySets(scene);
  for (const m of [...materials(scene)].filter(isHeld)) {
    expect(m.customProgramCacheKey()).toBe(DISPLAY_HOLD_KEY);
    expect(m.onBeforeCompile).toBe(holdDisplay); // one shared function: nothing made per material
  }
});

test('the GLSL\'s numbers are the twin\'s: the inverse matrices, the fit and the exposure base', () => {
  expect(DISPLAY_HELD_GLSL).toContain(glslMat3(ACES_OUT_INV));
  expect(DISPLAY_HELD_GLSL).toContain(glslMat3(ACES_IN_INV));
  for (const n of Object.values(FIT)) expect(DISPLAY_HELD_GLSL).toContain(String(n));
  expect(DISPLAY_HELD_GLSL).toContain(`${EXPOSURE_BASE.toFixed(1)} / toneMappingExposure`);
  // The exposure is three's own uniform, declared only where three's tone mapping has not declared it (the scene target).
  expect(DISPLAY_HELD_GLSL).toMatch(/#ifndef TONE_MAPPING\s+uniform float toneMappingExposure;/);
});

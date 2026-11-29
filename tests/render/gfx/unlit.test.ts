import * as THREE from 'three';
import { expect, test } from 'vitest';
import { createWorld } from '../../../src/core/world';
import { createBeyond } from '../../../src/render/beyond';
import { PROJECT_UV_KEY, projectUvPatch } from '../../../src/render/gfx/projectUv';
import {
  DISPLAY_GAIN, DISPLAY_HELD_GLSL, DISPLAY_HELD_LINE, DISPLAY_HOLD_KEY, DISPLAY_SETS, beforeToneMapping, holdDisplay, holdDisplaySets, holdWith,
  isHeld,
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
  expect(holdDisplaySets(scene)).toBe(4); // the shaft's walls are held at their build (cutscene/shaftLook)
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
  expect(holdDisplaySets(scene)).toBe(2); // the cages and the bulbs: the walls are held at their build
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
  expect(after.filter((v, i) => v !== versions[i])).toHaveLength(4); // the shaft's walls were held at their build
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
    if (m === named(scene, 'shaftWalls')) continue; // held at their build, on their own key (cutscene/shaftLook's test)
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

// R9-4: a held material may carry its own gain on the scene target, as a `defines` entry (DISPLAY_GAIN).

/** The hold's line as it was before R9-4. */
const HELD_CALL = 'gl_FragColor.rgb = displayHeld( gl_FragColor.rgb );';

/** three's basic shader, run through holdDisplay. */
function heldBasic(): string {
  const shader = { fragmentShader: THREE.ShaderLib.basic.fragmentShader, vertexShader: THREE.ShaderLib.basic.vertexShader, uniforms: {} };
  holdDisplay(shader as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer);
  return shader.fragmentShader;
}

/**
 * `glsl` as the preprocessor leaves it with DISPLAY_GAIN defined or not: each `#ifdef DISPLAY_GAIN` block is kept or
 * dropped whole, its own #ifdef and #endif lines dropped either way; every other line is left as it is.
 */
function resolveGain(glsl: string, defined: boolean): string {
  const out: string[] = [];
  let depth = 0; // inside a DISPLAY_GAIN block: how deep in #if lines, that block's own counted
  for (const line of glsl.split('\n')) {
    if (depth === 0) {
      if (line.trim() === `#ifdef ${DISPLAY_GAIN}`) depth = 1;
      else out.push(line);
      continue;
    }
    if (/^\s*#if/.test(line)) depth++;
    else if (/^\s*#endif/.test(line) && --depth === 0) continue;
    else if (/^\s*#el/.test(line) && depth === 1) throw new Error('a DISPLAY_GAIN block has no #else');
    if (defined) out.push(line);
  }
  if (depth !== 0) throw new Error('a DISPLAY_GAIN block is not closed');
  return out.join('\n');
}

test('R9-4: the gain is in the held line, after the hold, inside #ifdef DISPLAY_GAIN, behind the linear-output test', () => {
  expect(DISPLAY_GAIN).toBe('DISPLAY_GAIN');
  const lines = DISPLAY_HELD_LINE.split('\n');
  expect(lines).toHaveLength(4);
  expect(lines[0]).toBe(HELD_CALL);
  expect(lines[1]).toBe('#ifdef DISPLAY_GAIN');
  // The compile-time test fogFirst and pageGlow use: false on the canvas (Low), where the compiler drops the line.
  expect(lines[2]).toMatch(/^\tif \( linearToOutputTexel\( vec4\( 0\.5 \) \)\.r == 0\.5 \) gl_FragColor\.rgb \*= DISPLAY_GAIN;/);
  expect(lines[3]).toBe('#endif');
  const f = heldBasic();
  expect(f.split(DISPLAY_HELD_LINE).length - 1).toBe(1);
  expect(f.indexOf(lines[2])).toBeGreaterThan(f.indexOf(HELD_CALL));
  expect(f.indexOf(lines[2])).toBeLessThan(f.indexOf('#include <tonemapping_fragment>'));
  expect(f.split(DISPLAY_GAIN).length - 1).toBe(2); // its #ifdef and its one use: nothing outside the block reads it
});

test('R9-4: without the define a held program is what it was (Low byte-identical); with it, the gain follows the hold', () => {
  const f = heldBasic();
  const before = { fragmentShader: THREE.ShaderLib.basic.fragmentShader };
  beforeToneMapping(before, DISPLAY_HELD_GLSL, HELD_CALL); // holdDisplay as it was before R9-4
  expect(resolveGain(f, false)).toBe(before.fragmentShader);
  const gain = DISPLAY_HELD_LINE.split('\n')[2];
  expect(resolveGain(f, true)).toBe(before.fragmentShader.replace(HELD_CALL, `${HELD_CALL}\n${gain}`));
});

const shaderOf = (id: 'basic' | 'standard') =>
  ({ vertexShader: THREE.ShaderLib[id].vertexShader, fragmentShader: THREE.ShaderLib[id].fragmentShader, uniforms: {} }) as unknown as THREE.WebGLProgramParametersWithUniforms;

test('holdWith: held at build with its own patch first; holdDisplaySets leaves it and holds the rest; one function a key', () => {
  const m = holdWith(new THREE.MeshBasicMaterial({ vertexColors: true }), PROJECT_UV_KEY, projectUvPatch);
  expect(isHeld(m)).toBe(true);
  expect(m.customProgramCacheKey()).toBe(`${DISPLAY_HOLD_KEY}:${PROJECT_UV_KEY}`);
  const shaft = new THREE.Group();
  shaft.name = 'shaft';
  shaft.add(new THREE.Mesh(new THREE.BoxGeometry(), m), new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  const own = m.onBeforeCompile;
  expect(holdDisplaySets(shaft)).toBe(1); // the plain one alone
  expect(holdDisplaySets(shaft)).toBe(0); // and a second call holds nothing (a restored context, a second run)
  expect(m.onBeforeCompile).toBe(own);
  const s = shaderOf('basic');
  m.onBeforeCompile(s, {} as THREE.WebGLRenderer);
  expect(s.fragmentShader).toContain('#define vMapUv pMapUv');
  expect(s.fragmentShader).toContain('gl_FragColor.rgb = displayHeld( gl_FragColor.rgb );');
  expect(holdWith(new THREE.MeshBasicMaterial(), PROJECT_UV_KEY, projectUvPatch).onBeforeCompile).toBe(own);
  expect(() => holdWith(new THREE.MeshBasicMaterial(), PROJECT_UV_KEY, () => {})).toThrow(/holdWith.*projUv/); // review M2
});

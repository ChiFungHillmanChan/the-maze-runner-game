import * as THREE from 'three';
import { expect, test } from 'vitest';
import { LOOK_DEVICE } from '../../../src/dev/look';
import {
  EARTH_CUT, EARTH_GRAIN, EARTH_SHADE, EARTH_SHARE, EDGE_GRAIN, GROUND_KEY, earthShare, yardGround, type GroundUniforms,
} from '../../../src/render/base/ground';
import { WORN_CUT } from '../../../src/render/base/pure/grassField';
import { BARE_WEAR, VERGE_WEAR, WORN_MOST } from '../../../src/render/base/pure/wear';
import { treadPath, troddenMask } from '../../../src/render/base/trodden';
import { buildPaths } from '../../../src/render/base/paths';
import { CANYON } from '../../../src/render/maze/stone';
import { MASK_SPAN } from '../../../src/render/gfx/paint/baseMask';
import { GROUND_SETS } from '../../../src/render/gfx/paint/groundSets';
import { PAINT_FLAT } from '../../../src/render/gfx/painters';
import { presetValues } from '../../../src/render/gfx/settings';
import { HIGH, LOW, drawCost, tell } from '../drawCost';
import { threeOnFakeGl } from '../fakeThree';

// The yard's ground: the plane's material, which shows the earth where the session's trodden mask says the ground is worn.

const MEDIUM = presetValues('medium', LOOK_DEVICE), ULTRA = presetValues('ultra', LOOK_DEVICE);
const map = new THREE.DataTexture(new Uint8Array([63, 102, 34, 255]), 1, 1);
const plane = (): THREE.Mesh => yardGround(new THREE.Mesh(new THREE.PlaneGeometry(140, 140).rotateX(-Math.PI / 2)), map);
const uniformsOf = (m: THREE.Mesh): GroundUniforms => (m.material as THREE.Material).userData.ground as GroundUniforms;

/** The ground's shaders, patched as three patches them (onBeforeCompile on the standard material's). */
function shadersOf(m: THREE.Mesh) {
  const lib = THREE.ShaderLib.standard;
  const shader = { vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, uniforms: THREE.UniformsUtils.clone(lib.uniforms) } as THREE.WebGLProgramParametersWithUniforms;
  (m.material as THREE.Material).onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

test('the grass and transparent path edge share one daylight bounce from missing sun, without re-sampling shadows', () => {
  const fragments = [plane(), buildPaths()].map(mesh => {
    const shader = shadersOf(mesh);
    expect(shader.uniforms.uYardDay).toBe(CANYON.uDaylight);
    const f = shader.fragmentShader;
    const section = f.slice(f.indexOf('#include <lights_fragment_end>'), f.indexOf('#include <aomap_fragment>'));
    expect(section).toContain('NUM_DIR_LIGHT_SHADOWS > 0');
    expect(section).toContain('diffuseColor.rgb * directionalLights[0].color');
    expect(section).toContain('max(vec3(0.0), yardLit - reflectedLight.directDiffuse)');
    expect(section).toContain('indirectDiffuse += yardMissing * uYardDay');
    expect(section).not.toMatch(/texture|getShadow/);
    return section;
  });
  expect(fragments[0]).toBe(fragments[1]);
});

test('the plane it was: the same map, rough, pushed toward the eye, one draw of two triangles, under its own program key', () => {
  const g = plane(), mat = g.material as THREE.MeshStandardMaterial;
  expect(mat.map).toBe(map);
  expect([mat.roughness, mat.polygonOffset, mat.polygonOffsetFactor, mat.polygonOffsetUnits]).toEqual([1, true, -1, -1]);
  expect(mat.transparent).toBe(false);
  expect(mat.customProgramCacheKey()).toBe(GROUND_KEY);
  expect(drawCost(g)).toEqual({ draws: 1, casting: 0, triangles: 2 });
});

test("it reads the session's trodden mask, the grass's own, and shows the wear at Texture quality High only: a uniform, never a program", () => {
  const g = plane(), u = uniformsOf(g);
  expect(u.uTrod.value).toBe(troddenMask());
  expect(u.uWear.value).toBe(1); // until told: High, the builders' rule
  const key = (g.material as THREE.Material).customProgramCacheKey();
  for (const [v, wear] of [[LOW, 0], [MEDIUM, 1], [HIGH, 1], [ULTRA, 1], [LOW, 0], [HIGH, 1]] as const) {
    tell(g, v);
    expect(u.uWear.value, v.textures).toBe(wear);
    expect(uniformsOf(g), 'the same uniform objects for good').toBe(u);
    expect((g.material as THREE.Material).customProgramCacheKey()).toBe(key);
  }
  expect(LOW.textures).toBe('low');
});

test('the shader: the mask where the blades read it, one fetch and only while the wear shows, the earth from where the blades start to wear', () => {
  const s = shadersOf(plane());
  expect(s.uniforms.uTrod).toBeDefined();
  expect(s.uniforms.uWear).toBeDefined();
  // The mask's uv from the world, as the grass's (gUv = gRoot / MASK_SPAN + 0.5): ground and grass wear in the same place.
  expect(s.vertexShader).toContain(`const float MASK_SPAN = ${MASK_SPAN.toFixed(1)};`);
  expect(s.vertexShader).toContain('vYardUv = (modelMatrix * vec4(transformed, 1.0)).xz / MASK_SPAN + 0.5;');
  expect(s.vertexShader.indexOf('vYardUv = ')).toBeGreaterThan(s.vertexShader.indexOf('#include <begin_vertex>'));
  const f = s.fragmentShader;
  expect(f.match(/uTrod,/g)).toHaveLength(1); // one fetch
  expect(f.match(/texture(Lod|2D)?\(\s*uTrod/g)).toEqual(['textureLod(uTrod']); // of level 0: no derivative, so it may sit in the branch
  const wear = f.indexOf('if (uWear > 0.5) {'), fetch = f.indexOf('textureLod(uTrod, vYardUv, 0.0).r');
  expect(wear).toBeGreaterThan(f.indexOf('#include <map_fragment>'));
  expect(fetch).toBeGreaterThan(wear);
  expect(fetch).toBeLessThan(f.indexOf('#include <color_fragment>'));
  expect(f).toContain('float yWorn = smoothstep(EARTH_CUT0, EARTH_CUT1, textureLod(uTrod, vYardUv, 0.0).r + EDGE_GRAIN * (1.0 - yGrain));');
  expect(f).toContain('diffuseColor.rgb = mix(diffuseColor.rgb, EARTH * mix(1.0, yGrain, EARTH_GRAIN), EARTH_SHARE * yWorn);');
  for (const [name, value] of [['EARTH_CUT0', EARTH_CUT[0]], ['EARTH_CUT1', EARTH_CUT[1]], ['EARTH_SHARE', EARTH_SHARE], ['EARTH_GRAIN', EARTH_GRAIN], ['EDGE_GRAIN', EDGE_GRAIN]] as const) {
    expect(f, name).toContain(`const float ${name} = ${value};`);
  }
});

test('the grass runs across the paths at its original scale and the larger dry patches follow the yard without another texture', () => {
  const { vertexShader, fragmentShader } = shadersOf(plane());
  const rotation = /vMapUv = mat2\(([^)]+)\) \* vMapUv/.exec(vertexShader)![1].split(',').map(Number);
  const [a, b, c, d] = rotation;
  expect(Math.abs(b)).toBeGreaterThan(0.2);
  expect(a).toBe(d);
  expect(c).toBe(-b);
  expect(a * d - b * c).toBeCloseTo(1, 4);
  expect(vertexShader).toContain('vPatchPhase = vYardUv.x');
  const samplers = (s: string): string[] => (s.match(/uniform sampler2D \w+;/g) ?? []).sort();
  expect(samplers(fragmentShader)).toEqual([...samplers(THREE.ShaderLib.standard.fragmentShader), 'uniform sampler2D uTrod;'].sort());
  const drift = fragmentShader.indexOf('fract(vPatchPhase)');
  expect(drift).toBeGreaterThan(fragmentShader.indexOf('if (uWear > 0.5)'));
  expect(drift).toBeLessThan(fragmentShader.indexOf('EARTH_SHARE * yWorn'));
});

test('dampness follows the exposed earth, stays off at Low and affects both colour and roughness', () => {
  const f = shadersOf(plane()).fragmentShader;
  expect(f.indexOf('float yDamp = 0.0;')).toBeGreaterThan(f.indexOf('#include <map_fragment>'));
  expect(f.indexOf('float yDamp = 0.0;')).toBeLessThan(f.indexOf('if (uWear > 0.5)'));
  expect(f.indexOf('yDamp = yWorn *')).toBeGreaterThan(f.indexOf('float yWorn ='));
  expect(f.indexOf('* yDamp;')).toBeGreaterThan(f.indexOf('EARTH_SHARE * yWorn'));
  expect(f.indexOf('* yDamp;')).toBeLessThan(f.indexOf('#include <color_fragment>'));
  expect(f.indexOf('roughnessFactor -= 0.39 * yDamp;')).toBeGreaterThan(f.indexOf('#include <roughnessmap_fragment>'));
});

test("the earth is the dirt's own colour, shaded: of the paths' family, darker than the dirt and far from the grass's green", () => {
  const f = shadersOf(plane()).fragmentShader;
  const dirt = GROUND_SETS.dirt.flat, earth = new THREE.Color().setRGB((dirt[0] * EARTH_SHADE) / 255, (dirt[1] * EARTH_SHADE) / 255, (dirt[2] * EARTH_SHADE) / 255, THREE.SRGBColorSpace);
  const [, r, g, b] = /const vec3 EARTH = vec3\(([\d.]+), ([\d.]+), ([\d.]+)\);/.exec(f)!.map(Number);
  expect(r).toBeCloseTo(earth.r, 5); expect(g).toBeCloseTo(earth.g, 5); expect(b).toBeCloseTo(earth.b, 5);
  expect(r).toBeGreaterThan(g); expect(g).toBeGreaterThan(b); // a brown: red over green over blue, as the dirt's flat
  expect(dirt[0]).toBeGreaterThan(dirt[1]); expect(dirt[1]).toBeGreaterThan(dirt[2]);
  expect(EARTH_SHADE).toBeGreaterThan(0.6); expect(EARTH_SHADE).toBeLessThan(1);
  const green = new THREE.Color().setRGB(PAINT_FLAT.grass[0] / 255, PAINT_FLAT.grass[1] / 255, PAINT_FLAT.grass[2] / 255, THREE.SRGBColorSpace);
  expect(f).toContain(`const float GRASS_GREEN = ${+green.g.toFixed(6)};`);
});

test('earthShare: none on ground the mask says nothing of, whatever the texel; whole on bare ground and under the trail; about half where the people have worn it through', () => {
  // The earth starts where the blades start to wear, and is whole a little under bare ground's share.
  expect(EARTH_CUT[0]).toBe(WORN_CUT[0]);
  expect(EARTH_CUT[1]).toBe(0.56);
  expect(EARTH_CUT[1]).toBeLessThan(BARE_WEAR);
  expect(EARTH_CUT[1]).toBeGreaterThan(BARE_WEAR - 0.1);
  // Unworn ground never shows earth, however dark its grass texel: the edge's grain is under the cut's foot.
  expect(EDGE_GRAIN).toBeLessThan(EARTH_CUT[0]);
  for (const grain of [0, 0.3, 1, 1.6, 2.5]) expect(earthShare(0, grain), `grain ${grain}`).toBe(0);
  // Bare ground and the trail's prints: earth, with some green left in it.
  expect(EARTH_SHARE).toBeGreaterThan(0.5); expect(EARTH_SHARE).toBeLessThan(1);
  for (const sampled of [BARE_WEAR, 1]) {
    for (const grain of [0.5, 1, 1.3]) expect(earthShare(sampled, grain), `at ${sampled}, grain ${grain}`).toBeCloseTo(EARTH_SHARE, 12);
  }
  // Where the people have worn the grass through (their most), the ground is between: dulled toward earth, not a floor of it.
  const worn = earthShare(Math.round(255 * WORN_MOST) / 255, 1);
  expect(worn).toBeGreaterThan(0.35 * EARTH_SHARE);
  expect(worn).toBeLessThan(0.65 * EARTH_SHARE);
  // The edge of bare ground, where the first blades stand: more earth than not; and in the verge's texel a little.
  const edge = earthShare((BARE_WEAR + VERGE_WEAR) / 2, 1), verge = earthShare(VERGE_WEAR, 1);
  expect(edge).toBeGreaterThan(worn);
  expect(edge).toBeGreaterThan(0.5 * EARTH_SHARE);
  expect(verge).toBeGreaterThan(0);
  expect(verge).toBeLessThan(0.15 * EARTH_SHARE);
  // A dark texel is earth before a light one: the line is ragged, by the grass texture's own grain.
  const mid = (EARTH_CUT[0] + EARTH_CUT[1]) / 2;
  expect(earthShare(mid, 0.5)).toBeGreaterThan(earthShare(mid, 1));
  expect(earthShare(mid, 1)).toBeGreaterThan(earthShare(mid, 1.5));
  expect(earthShare(mid, 1)).toBeCloseTo(EARTH_SHARE / 2, 12);
  // It rises with the wear, never falls.
  let last = 0;
  for (let v = 0; v <= 1.0001; v += 0.01) {
    const e = earthShare(v, 1);
    expect(e).toBeGreaterThanOrEqual(last);
    last = e;
  }
  // The grain the earth keeps of the texture is a part of it, not all: earth, not brown grass.
  expect(EARTH_GRAIN).toBeGreaterThan(0); expect(EARTH_GRAIN).toBeLessThan(1);
});

test("on three's own renderer: one program for the ground, the same through Low and High and a trail laid and cleared", () => {
  const renderer = threeOnFakeGl();
  renderer.capabilities.maxTextureSize = 4096; // the fake GL answers 8 for every limit; the mask is 256 px
  const scene = new THREE.Scene(), g = plane();
  scene.add(g, new THREE.HemisphereLight(0xffffff, 0x444444, 1));
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 500);
  camera.position.set(0, 1.7, 6); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
  renderer.compile(scene, camera);
  const programs = (): readonly unknown[] => [...renderer.info.programs!];
  const built = programs();
  expect(built).toHaveLength(1);
  expect((built[0] as { cacheKey: string }).cacheKey).toContain(GROUND_KEY);
  const frame = (): void => {
    renderer.render(scene, camera);
    expect(programs()).toEqual(built); // the same program object: nothing linked, nothing dropped
    expect(renderer.info.render.calls).toBe(1);
  };
  frame();
  tell(g, LOW); frame();
  expect(treadPath([{ x: 0, z: 0 }, { x: 1, z: 0 }], 2)).toBe(true); frame();
  tell(g, HIGH); frame();
  expect(treadPath([], 0)).toBe(true); frame();
});

import * as THREE from 'three';
import { expect, test } from 'vitest';
import { LOOK_DEVICE } from '../../../src/dev/look';
import {
  EARTH_GRAIN, EARTH_SHADE, EARTH_SHARE, EDGE_GRAIN, GROUND_KEY, earthShare, yardGround, type GroundUniforms,
} from '../../../src/render/base/ground';
import { TROD_CUT, WORN_CUT } from '../../../src/render/base/pure/grassField';
import { WORN_MOST } from '../../../src/render/base/pure/wear';
import { treadPath, troddenMask } from '../../../src/render/base/trodden';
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

test('the shader: the mask where the blades read it, one fetch at the top level and only while the wear shows, cut as the blades cut it', () => {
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
  expect(f).toContain('float yWorn = smoothstep(WORN_CUT0, WORN_CUT1, textureLod(uTrod, vYardUv, 0.0).r + EDGE_GRAIN * (1.0 - yGrain));');
  expect(f).toContain('diffuseColor.rgb = mix(diffuseColor.rgb, EARTH * mix(1.0, yGrain, EARTH_GRAIN), EARTH_SHARE * yWorn);');
  for (const [name, value] of [['WORN_CUT0', WORN_CUT[0]], ['WORN_CUT1', WORN_CUT[1]], ['EARTH_SHARE', EARTH_SHARE], ['EARTH_GRAIN', EARTH_GRAIN], ['EDGE_GRAIN', EDGE_GRAIN]] as const) {
    expect(f, name).toContain(`const float ${name} = ${value};`);
  }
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

test('earthShare: none on ground the mask says nothing of, whatever the texel; most of it where worn through; the dark texels first at the edge', () => {
  // Unworn ground never shows earth, however dark its grass texel: the edge's grain is under the cut's foot.
  expect(EDGE_GRAIN).toBeLessThan(WORN_CUT[0]);
  for (const grain of [0, 0.3, 1, 1.6, 2.5]) expect(earthShare(0, grain), `grain ${grain}`).toBe(0);
  // Worn through (the people's wear at its most) and under the trail: the ground is earth, with some grass left in it.
  expect(EARTH_SHARE).toBeGreaterThan(0.5); expect(EARTH_SHARE).toBeLessThan(1);
  for (const sampled of [WORN_MOST, TROD_CUT[0], 1]) {
    expect(earthShare(sampled, 1), `at ${sampled}`).toBeCloseTo(EARTH_SHARE, 12);
    expect(earthShare(sampled, 0.5), `at ${sampled}, a dark texel`).toBeCloseTo(EARTH_SHARE, 12);
  }
  expect(earthShare(WORN_MOST, 1.5), 'a light texel in worn-through ground keeps some green').toBeLessThan(EARTH_SHARE);
  // At the edge a dark texel is earth before a light one: the line is ragged, by the grass texture's own grain.
  const edge = (WORN_CUT[0] + WORN_CUT[1]) / 2;
  expect(earthShare(edge, 0.5)).toBeGreaterThan(earthShare(edge, 1));
  expect(earthShare(edge, 1)).toBeGreaterThan(earthShare(edge, 1.5));
  // It rises with the wear, never falls.
  let last = 0;
  for (let s = 0; s <= 1.0001; s += 0.01) {
    const e = earthShare(s, 1);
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

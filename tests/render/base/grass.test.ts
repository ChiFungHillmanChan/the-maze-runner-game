import * as THREE from 'three';
import { expect, test } from 'vitest';
import { GRASS_KEY, buildGrass, type GrassUniforms } from '../../../src/render/base/grass';
import { FLOWER_COLOURS, FLOWER_EVERY, PALETTE, YARD_REACH } from '../../../src/render/base/pure/grassField';
import { YARD_HALF } from '../../../src/render/gfx/paint/baseMask';
import { Surfaces } from '../../../src/render/gfx/surfaces';
import { WIND } from '../../../src/render/gfx/wind';
import { HIGH, LOW, drawCost, tell } from '../drawCost';

// The yard's grass, built in Node (no bank: its mask is its stand-in), as the game will draw it.

const grass = buildGrass(new Surfaces('high', null));
const uniformsOf = (m: THREE.InstancedMesh): GrassUniforms => (m.material as THREE.Material).userData.grass as GrassUniforms;
const radiusOf = (m: THREE.InstancedMesh): number => uniformsOf(m).uRadius.value;

/** How far out of the yard square an eye still draws the grass of `radius`. */
const GRASS_REACH = (radius: number): number => radius + YARD_REACH;

/** A camera 1.7 m up at (x, z), looking north, its world matrix up to date as three has it at a draw. */
function cameraAt(x: number, z: number): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 500);
  c.position.set(x, 1.7, z);
  c.lookAt(x, 1.2, z - 10);
  c.updateMatrixWorld(true);
  return c;
}
/** Calls the mesh's onBeforeRender as three's renderer does before it draws the mesh. */
function render(mesh: THREE.InstancedMesh, camera: THREE.Camera): void {
  mesh.onBeforeRender({} as THREE.WebGLRenderer, new THREE.Scene(), camera, mesh.geometry, mesh.material as THREE.Material, null as unknown as THREE.Group);
}

test('one draw, no shadow cast, never culled', () => {
  tell(grass, HIGH); expect(drawCost(grass)).toEqual({ draws: 1, casting: 0, triangles: 48_000 * 5 });
  expect(grass.frustumCulled).toBe(false); expect(grass.receiveShadow).toBe(true);
});

test('density changes the count, the draw range and uniforms only (Review Focus 3)', () => {
  const geo = grass.geometry, mat = grass.material;
  tell(grass, { ...HIGH, grass: 'short' });
  expect(grass.geometry).toBe(geo); expect(grass.material).toBe(mat); expect(grass.visible).toBe(true);
  expect(drawCost(grass).triangles).toBe(9_000 * 3); expect(radiusOf(grass)).toBe(8);
  tell(grass, { ...HIGH, grass: 'dense' }); expect(drawCost(grass).triangles).toBe(96_000 * 5);
});

test('it draws nothing from out in the maze, and comes back at the gate (Review Focus 2)', () => {
  tell(grass, HIGH); render(grass, cameraAt(YARD_HALF + 60, 0)); expect(grass.count).toBe(0);
  render(grass, cameraAt(0, 6)); expect(grass.count).toBe(48_000);          // render(): calls onBeforeRender as three does
});

test('out of reach and back at each density, with the density told while out of reach', () => {
  const g = buildGrass(new Surfaces('high', null));
  tell(g, LOW);
  render(g, cameraAt(YARD_HALF + GRASS_REACH(8) + 0.5, 0)); expect(g.count).toBe(0);
  render(g, cameraAt(YARD_HALF + GRASS_REACH(8) - 0.5, 0)); expect(g.count).toBe(9_000);
  render(g, cameraAt(0, -YARD_HALF - 40)); expect(g.count).toBe(0);
  tell(g, HIGH); // told while out in the maze: it shows the new count at once, then the next draw hides it again
  render(g, cameraAt(0, -YARD_HALF - 40)); expect(g.count).toBe(0);
  render(g, cameraAt(0, -YARD_HALF - 23)); expect(g.count).toBe(48_000);
  expect(drawCost(g).triangles).toBe(48_000 * 5);
});

test('untold, it draws as normal grass with flowers', () => {
  const g = buildGrass(new Surfaces('high', null)), u = uniformsOf(g);
  expect(g.count).toBe(48_000);
  expect(g.geometry.drawRange).toEqual({ start: 0, count: 15 });
  expect(u.uRadius.value).toBe(20);
  expect(u.uFlowers.value).toBe(1);
  tell(g, LOW);
  expect(g.geometry.drawRange).toEqual({ start: 15, count: 9 });
  expect(u.uFlowers.value).toBe(0);
  tell(g, HIGH);
  expect(g.geometry.drawRange).toEqual({ start: 0, count: 15 });
  expect(u.uFlowers.value).toBe(1);
});

test('one blade: seven vertices at 0, ⅓, ⅔ and the tip; the tall blade 5 triangles, the short one 3, 0.05 m wide at the foot', () => {
  const geo = grass.geometry, pos = geo.getAttribute('position'), index = [...geo.index!.array];
  expect(pos.count).toBe(7);
  expect([...Array(7).keys()].map((i) => pos.getY(i))).toEqual([0, 0, 1 / 3, 1 / 3, 2 / 3, 2 / 3, 1].map(Math.fround));
  expect(pos.getX(1) - pos.getX(0)).toBeCloseTo(0.05, 6);
  expect(pos.getX(3) - pos.getX(2)).toBeLessThan(0.05);
  expect(pos.getX(6)).toBe(0);
  expect(pos.getZ(6)).toBeCloseTo(0.16, 6); // the bend, at the tip
  expect(index.length).toBe(24);
  expect(index.slice(0, 15)).toEqual([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6]);
  expect(index.slice(15)).toEqual([0, 1, 4, 1, 5, 4, 4, 5, 6]);
  const n = geo.getAttribute('normal');
  for (let i = 0; i < 7; i++) expect([n.getX(i), n.getY(i), n.getZ(i)]).toEqual([0, 0.94, 0.34].map(Math.fround));
});

test('96,000 blades are made once, seeded, each with its seed and whether it is a flower: one in 107', () => {
  const seed = grass.geometry.getAttribute('aSeed') as THREE.InstancedBufferAttribute;
  const flower = grass.geometry.getAttribute('aFlower') as THREE.InstancedBufferAttribute;
  expect(seed.count).toBe(96_000); expect(seed.itemSize).toBe(4);
  expect(flower.count).toBe(96_000);
  expect(grass.instanceMatrix.count).toBe(96_000);
  const again = buildGrass(new Surfaces('high', null));
  expect([...(again.geometry.getAttribute('aSeed').array as Float32Array).slice(0, 400)]).toEqual([...(seed.array as Float32Array).slice(0, 400)]);
  let flowers48 = 0, flowers96 = 0;
  const palettes = new Set<number>();
  for (let i = 0; i < 96_000; i++) {
    for (const k of [0, 1, 2]) {
      const v = seed.getComponent(i, k);
      expect(v >= 0 && v < 1).toBe(true);
    }
    const w = seed.getComponent(i, 3);
    palettes.add(Math.floor(w));
    const f = flower.getX(i);
    if (f > 0) {
      expect([1, 2, 3]).toContain(f);
      if (i < 48_000) flowers48++;
      flowers96++;
    }
  }
  expect([...palettes].sort()).toEqual([0, 1, 2, 3]); // the four greens; the shader turns some dry (4, 5) where the grass is shorter
  expect(flowers48).toBe(Math.ceil(48_000 / FLOWER_EVERY)); // about 450 on High
  expect(flowers96).toBe(Math.ceil(96_000 / FLOWER_EVERY)); // about 900 on Ultra
  // Each count's blades are spread over the whole tile: the first 9,000 as evenly as all of them.
  for (const n of [9_000, 48_000]) {
    let east = 0, south = 0;
    for (let i = 0; i < n; i++) {
      if (seed.getComponent(i, 0) > 0.5) east++;
      if (seed.getComponent(i, 1) > 0.5) south++;
    }
    expect(Math.abs(east / n - 0.5)).toBeLessThan(0.02);
    expect(Math.abs(south / n - 0.5)).toBeLessThan(0.02);
  }
});

test('the mockup\'s colours', () => {
  expect(PALETTE).toEqual([0x5a7a2c, 0x6b8a34, 0x4d6a28, 0x7a8f3e, 0x8f9450, 0x9a9558]);
  expect(FLOWER_COLOURS).toEqual([0xf2f0e6, 0xe8d36a, 0xd9d4f0]);
  expect(FLOWER_EVERY).toBe(107);
});

test('its own program, which never changes in play (P5): a distinct key, no instance colour, the mask and wind by reference', () => {
  const s = new Surfaces('high', null), g = buildGrass(s), m = g.material as THREE.MeshStandardMaterial;
  expect(g.name).toBe('baseGrass');
  expect(m).toBeInstanceOf(THREE.MeshStandardMaterial);
  expect(m.customProgramCacheKey()).toBe(GRASS_KEY);
  expect(GRASS_KEY).not.toBe(new THREE.MeshStandardMaterial().customProgramCacheKey());
  expect(g.instanceColor).toBeNull(); // the colours are the shader's, from the seed: setColorAt is never called
  expect(m.roughness).toBe(0.82);
  expect(m.side).toBe(THREE.DoubleSide);
  expect(m.vertexColors).toBe(false);
  const u = uniformsOf(g);
  expect(u.uTime).toBe(WIND.uTime);
  expect(u.uMask.value).toBe(s.set('basemask').map);
  expect(g.castShadow).toBe(false);
  // It stands at the world's origin: its place in the world is the shader's, from cameraPosition.
  g.updateMatrixWorld(true);
  expect(g.matrixWorld.equals(new THREE.Matrix4())).toBe(true);
});

test('the patched shaders: every chunk it replaces is found, and they read the mask, the wind and the tile', () => {
  const g = buildGrass(new Surfaces('high', null)), m = g.material as THREE.MeshStandardMaterial, lib = THREE.ShaderLib.standard;
  const shader = { vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, uniforms: THREE.UniformsUtils.clone(lib.uniforms) } as THREE.WebGLProgramParametersWithUniforms;
  m.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  const v = shader.vertexShader, f = shader.fragmentShader;
  for (const chunk of ['#include <beginnormal_vertex>', '#include <begin_vertex>']) expect(v).not.toContain(chunk);
  expect(f).not.toContain('#include <normal_fragment_begin>');
  expect(f).toContain('float faceDirection = 1.0;'); // both faces keep the blade's normal (keepNormals)
  for (const want of ['uniform sampler2D uMask', 'attribute vec4 aSeed', 'attribute float aFlower', 'float windAt(', 'cameraPosition.xz', 'textureLod(uMask', 'mod(']) {
    expect(v).toContain(want);
  }
  expect(f).toContain('#include <color_fragment>');
  expect(f).toContain('vGrassShow');
  expect(v).toContain('texelFetch(uMask'); // grownShare: its own texel, unfiltered
  const u = uniformsOf(g);
  for (const k of ['uTime', 'uRadius', 'uFlowers', 'uMask'] as const) expect(shader.uniforms[k]).toBe(u[k]);
  // The shader's constants are the pure module's.
  expect(v).toContain('const float FORWARD = 0.45;');
});

test('telling it the values never flips visible, and each density draws its own blades', () => {
  for (const v of [LOW, HIGH, { ...HIGH, grass: 'dense' as const }, LOW]) {
    tell(grass, v);
    expect(grass.visible).toBe(true);
    expect(grass.count).toBe({ short: 9_000, normal: 48_000, dense: 96_000 }[v.grass]);
    expect(radiusOf(grass)).toBe({ short: 8, normal: 20, dense: 28 }[v.grass]);
  }
});

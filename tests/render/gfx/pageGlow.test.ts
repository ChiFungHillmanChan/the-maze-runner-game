import * as THREE from 'three';
import { expect, test } from 'vitest';
import { createWorld } from '../../../src/core/world';
import { buildBase } from '../../../src/render/base';
import {
  PAGE_GLOW_GLSL, PAGE_GLOW_KEY, PAGE_GLOW_LINE, PAGE_GLOW_NIGHT_GAIN, PageGlows, pageGlowGainOf,
} from '../../../src/render/gfx/pageGlow';
import { buildExit, buildPage } from '../../../src/render/props';
import { skyAt } from '../../../src/render/sky';
import { makeTextures } from '../../../src/render/textures';

const W = createWorld(7);
const tex = makeTextures();

/** The world's pages as Game builds them (`world.pages.map((pp) => buildPage(pp, tex))`), among the other glows. */
function world() {
  const scene = new THREE.Scene();
  const pages = W.pages.map((pp) => buildPage(pp, tex));
  scene.add(buildExit(W.exit), buildBase(tex), ...pages);
  return { scene, pages };
}

function materials(root: THREE.Object3D): Set<THREE.Material> {
  const out = new Set<THREE.Material>();
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (m) for (const x of [m].flat()) out.add(x);
  });
  return out;
}

const additive = (root: THREE.Object3D): THREE.Material[] => [...materials(root)].filter((m) => m.blending === THREE.AdditiveBlending);

test('R4-A14: the gain attaches to exactly the pages\' glows, built as the game builds them, and to no other glow', () => {
  const { scene, pages } = world();
  const glows = new PageGlows();
  const want = new Set(pages.flatMap((p) => {
    const halo = p.getObjectByName('pageGlow') as THREE.Mesh | undefined;
    return halo ? [halo.material as THREE.Material] : [];
  }));
  expect(want.size).toBe(W.pages.filter((pp) => pp.cell >= 0).length); // a page a whisperer holds hangs nowhere, with no glow
  expect(want.size).toBeGreaterThan(0);
  expect(additive(scene).length).toBeGreaterThan(want.size); // the exit's flood and the base's fire glow too
  expect(glows.attach(scene)).toBe(want.size);
  expect(new Set([...materials(scene)].filter((m) => glows.isGained(m)))).toEqual(want); // no more, no fewer
  expect(glows.attach(scene)).toBe(0); // a second find: nothing new
});

test('attaching changes no material number; one program key; a page added later is gained then', () => {
  const { scene } = world();
  const glows = new PageGlows();
  const before = additive(scene).map((m) => {
    const b = m as THREE.MeshBasicMaterial; // the base's fire is a ShaderMaterial: no colour of its own
    return [b.color?.getHex() ?? null, b.opacity, b.toneMapped, b.fog, b.blending, b.transparent, b.depthWrite];
  });
  glows.attach(scene);
  expect(additive(scene).map((m) => {
    const b = m as THREE.MeshBasicMaterial; // the base's fire is a ShaderMaterial: no colour of its own
    return [b.color?.getHex() ?? null, b.opacity, b.toneMapped, b.fog, b.blending, b.transparent, b.depthWrite];
  })).toEqual(before);
  for (const m of [...materials(scene)].filter((x) => glows.isGained(x))) expect(m.customProgramCacheKey()).toBe(PAGE_GLOW_KEY);
  const late = buildPage(W.pages.find((pp) => pp.cell >= 0)!, tex);
  scene.add(late);
  expect(glows.attach(late)).toBe(1);
});

test('the gain is a function of the Sky alone: 1 by day, PAGE_GLOW_NIGHT_GAIN at night, set with no allocation', () => {
  expect(PAGE_GLOW_NIGHT_GAIN).toBeGreaterThan(0);
  expect(PAGE_GLOW_NIGHT_GAIN).toBeLessThan(1); // the linear add reads brighter at night: the gain takes it down
  // Re-calibrated at the night's new exposure (1.6 → 0.97, Task 8) so High's page glow still reads as Low's (R4-A14).
  expect(PAGE_GLOW_NIGHT_GAIN).toBe(0.34);
  const noon = skyAt({ day: 1, phase: 'day', t: 300 }), night = skyAt({ day: 1, phase: 'night', t: 60 });
  expect(pageGlowGainOf(noon)).toBe(1);
  expect(pageGlowGainOf(night)).toBeCloseTo(PAGE_GLOW_NIGHT_GAIN, 12);
  const dusk = skyAt({ day: 1, phase: 'dusk', t: 100 });
  expect(pageGlowGainOf(dusk)).toBeCloseTo(1 + (PAGE_GLOW_NIGHT_GAIN - 1) * dusk.night, 12);
  const glows = new PageGlows();
  const u = glows.gain;
  glows.set(night);
  expect(glows.gain).toBe(u);
  expect(u.value).toBeCloseTo(PAGE_GLOW_NIGHT_GAIN, 12);
  glows.set(noon);
  expect(u.value).toBe(1);
});

test('the shader: the gain only where the program\'s output is linear (the scene target), just before the tone mapping', () => {
  const { scene } = world();
  const glows = new PageGlows();
  glows.attach(scene);
  const m = [...materials(scene)].find((x) => glows.isGained(x))!;
  const shader = { fragmentShader: THREE.ShaderLib.basic.fragmentShader, vertexShader: THREE.ShaderLib.basic.vertexShader, uniforms: {} as Record<string, THREE.IUniform> };
  m.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer);
  const f = shader.fragmentShader;
  expect(shader.uniforms.pageGlowGain).toBe(glows.gain); // one uniform object for every page
  expect(f.indexOf(PAGE_GLOW_GLSL)).toBeLessThan(f.indexOf('void main'));
  expect(f.indexOf(PAGE_GLOW_LINE)).toBeGreaterThan(f.indexOf('#include <opaque_fragment>'));
  expect(f.indexOf(PAGE_GLOW_LINE)).toBeLessThan(f.indexOf('#include <tonemapping_fragment>'));
  // The same compile-time test fogFirst uses: the canvas (Low) never sees the gain.
  expect(PAGE_GLOW_LINE).toMatch(/^if \( linearToOutputTexel\( vec4\( 0\.5 \) \)\.r == 0\.5 \) gl_FragColor\.rgb \*= pageGlowGain;/);
});

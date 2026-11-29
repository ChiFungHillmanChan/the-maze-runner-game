import type * as THREE from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { presetValues } from '../../src/render/gfx/settings';
import { createScene } from '../../src/render/scene';
import { fakeRenderer } from './fakeRenderer';

afterEach(() => {
  vi.unstubAllGlobals();
});

test('B7: the scene tells the sky dome its graphics values: Low draws the day dome without clouds, Medium with them again', () => {
  vi.stubGlobal('window', { devicePixelRatio: 2, innerWidth: 800, innerHeight: 600, addEventListener: () => {}, removeEventListener: () => {} });
  const { renderer } = fakeRenderer({ parent: { clientWidth: 1920, clientHeight: 1080 } });
  const kit = createScene(renderer, 'high');
  const dome = kit.scene.getObjectByName('skyDome') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  const cover = (): unknown => dome.material.uniforms.cloudCoverage.value;
  const device = { touch: false, shortSide: 1080 };
  expect(cover()).toBe(0.4);
  kit.applyGraphics(presetValues('low', device), 1);
  expect(cover()).toBe(0); // three's Sky skips its cloud noise at 0 (gfx/skyDome)
  kit.applyGraphics(presetValues('medium', device), 1);
  expect(cover()).toBe(0.4);
  kit.dispose();
});

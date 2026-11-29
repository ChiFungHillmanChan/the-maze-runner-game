import * as THREE from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { createScene } from '../../src/render/scene';
import { fakeRenderer } from './fakeRenderer';

// compilehole item 3 (c), the scene kit's side: the Finish rejects a compile the lost context left in flight
// (ContextLost); the kit's compile then resolves, compiling nothing again on the lost context, so Game's void callers
// and the people's hold (settleWithin) go on.

/** Node has no WebGL to bake the light from the sky with: each bake is a map of its own, made at once. */
vi.mock('../../src/render/gfx/envLight', async (orig) => {
  const real = await orig<typeof import('../../src/render/gfx/envLight')>();
  const T = await import('three');
  return { ...real, pmremBaker: () => ({ bake: () => ({ texture: new T.Texture(), dispose() {} }), timeBake: () => 1 }) };
});

afterEach(() => vi.unstubAllGlobals());

test('a compile in flight when the context is lost resolves, and compiles nothing again plainly on the lost context', async () => {
  vi.stubGlobal('window', { devicePixelRatio: 1, innerWidth: 800, innerHeight: 600, addEventListener: () => {}, removeEventListener: () => {} });
  const fake = fakeRenderer({ parent: { clientWidth: 1280, clientHeight: 720 } });
  const kit = createScene(fake.renderer, 'low');
  kit.scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
  fake.renderer.compileAsync = () => new Promise(() => {}); // three 0.187's on a context lost meanwhile: never settles
  let heard: unknown = 'pending';
  void kit.compile().then((v) => (heard = v), () => (heard = 'rejected'));
  await new Promise((go) => setTimeout(go, 0));
  const plain = fake.compiles.length;
  fake.fire('webglcontextlost');
  await new Promise((go) => setTimeout(go, 0));
  expect(heard).toBeUndefined(); // settled, kept: no unhandled rejection under Game's `void this.compileAll()`
  expect(fake.compiles.length).toBe(plain); // no plain compile on a dead context
  kit.dispose();
});

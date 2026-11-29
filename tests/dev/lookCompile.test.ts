import * as THREE from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { LOOK_TIMES } from '../../src/dev/look';
import { compileInSky } from '../../src/dev/lookSky';
import { Finish } from '../../src/render/gfx/finish';
import { createScene } from '../../src/render/scene';
import { applySky, skyAt } from '../../src/render/sky';
import { fakeRenderer } from '../render/fakeRenderer';

// compilehole item 2: the look page's show-then-compile path (mazelook's show: the sky, the lamp, then compileInSky
// through the scene kit's compile) on Low, the direct route. A second view of a stage that has drawn frames is in play,
// and the page draws no frame between a show and its shots: its compile must settle all the same. Before compilehole
// it waited for a frame that never came (the Low look-page hang: figureshusk night, then nightlit).

/** Node has no WebGL to bake the light from the sky with: each bake is a map of its own, made at once. */
vi.mock('../../src/render/gfx/envLight', async (orig) => {
  const real = await orig<typeof import('../../src/render/gfx/envLight')>();
  const T = await import('three');
  return {
    ...real,
    pmremBaker: () => ({
      bake: () => ({ texture: new T.Texture(), dispose() {} }),
      timeBake: () => 1,
    }),
  };
});

afterEach(() => vi.unstubAllGlobals());

const taskEnds = (): Promise<void> => new Promise((go) => setTimeout(go, 0));

/** A Low look page's stage on the fake renderer, its Finish's clock moved by hand: a scene kit, as stageOf makes it. */
function lowStage() {
  vi.stubGlobal('window', { devicePixelRatio: 1, innerWidth: 800, innerHeight: 600, addEventListener: () => {}, removeEventListener: () => {} });
  const fake = fakeRenderer({ parent: { clientWidth: 1280, clientHeight: 720 } });
  const view = createScene(fake.renderer, 'low');
  const clock = { now: 1000 };
  Finish.for(fake.renderer).now = () => clock.now;
  const wall = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  wall.castShadow = true;
  view.scene.add(wall); // the exhibit's build
  /** mazelook's show: the time's sky and the lamp, then its compile in that sky. */
  const show = (time: keyof typeof LOOK_TIMES, lantern: boolean): Promise<void> => {
    const sky = skyAt(LOOK_TIMES[time]);
    applySky(sky, view.lights, view.scene);
    view.setLantern(lantern);
    return compileInSky(view, sky);
  };
  /** Whether `p` has settled yet. */
  const settled = (p: Promise<unknown>): (() => boolean) => {
    let done = false;
    void p.then(() => (done = true), () => (done = true));
    return () => done;
  };
  return { view, clock, show, settled };
}

test('Low, the second view of a stage (night, then nightlit: the lamp lit, nothing new): its show settles with no frame drawn', async () => {
  const { view, clock, show, settled } = lowStage();
  await show('night', false); // the stage's first: the build's compile
  for (let i = 0; i < 30; i++, clock.now += 16) view.draw(); // its settle, frames and shot
  const nightlit = settled(show('night', true));
  await taskEnds();
  expect(nightlit()).toBe(true);
  view.dispose();
});

test('Low, a second view whose stage has a mesh new since its frames (a late part of the exhibit): its show settles in idle slices once no frame is in play, with no frame drawn', async () => {
  const { view, clock, show, settled } = lowStage();
  await show('night', false);
  for (let i = 0; i < 30; i++, clock.now += 16) view.draw();
  const late = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  late.castShadow = true;
  view.scene.add(late);
  const nightlit = settled(show('night', true));
  await taskEnds();
  clock.now += 250; // no frame since the last
  // Node has no idle callbacks: a slice is a task, the watch's 20 ms apart; time goes on, with no frame drawn
  for (let i = 0; i < 40 && !nightlit(); i++) {
    await new Promise((go) => setTimeout(go, 10));
    clock.now += 10;
  }
  expect(nightlit()).toBe(true);
  view.dispose();
});

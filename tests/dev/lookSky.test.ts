import * as THREE from 'three';
import { expect, test } from 'vitest';
import { compileInSky } from '../../src/dev/lookSky';
import { skyHooks } from '../../src/render/gfx/skyHook';
import { applySky, skyAt, type Sky } from '../../src/render/sky';
import { LOOK_TIMES } from '../../src/dev/look';

// The first compile of a scene builds the light from the sky (EnvLight.build) and leaves the dome on the night sky and the
// scene's map on the day's: only the next frame's sky sets them, and the look pages draw no frame between a show and its
// shots. So the page must set the sky again after the compile. Here the scene's hook and its compile are fakes that keep that
// behaviour: a hook that records the sky it was given last (the dome's), and a first compile that leaves "night".

function fakeView(): { view: Parameters<typeof compileInSky>[0]; dome: { sky: Sky | null }; compiles: () => number } {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0, 1, 2);
  const lights = { hemi: new THREE.HemisphereLight(), sun: new THREE.DirectionalLight() };
  const dome = { sky: null as Sky | null };
  skyHooks.set(scene, (s) => { dome.sky = s; });
  let compiles = 0;
  const compile = async (): Promise<void> => {
    if (compiles++ === 0) dome.sky = skyAt(LOOK_TIMES.night); // EnvLight.build: the dome is left at night
  };
  return { view: { scene, lights, compile }, dome, compiles: () => compiles };
}

test('after the first compile of a stage the dome and the map follow the sky shown, not the night the build leaves', async () => {
  const { view, dome } = fakeView();
  const afternoon = skyAt(LOOK_TIMES.afternoon);
  applySky(afternoon, view.lights, view.scene);
  await compileInSky(view, afternoon);
  expect(dome.sky).toBe(afternoon);
});

test('a stage compiled before is set to its sky too, and compiled once more', async () => {
  const { view, dome, compiles } = fakeView();
  await view.compile();
  const dusk = skyAt(LOOK_TIMES.dusk);
  await compileInSky(view, dusk);
  expect(dome.sky).toBe(dusk);
  expect(compiles()).toBe(2);
});

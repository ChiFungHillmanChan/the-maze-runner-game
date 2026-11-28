import type { Scene } from 'three';
import { applySky, type Sky } from '../render/sky';
import type { SceneLights } from '../render/scene';

// The look pages' compile, in the sky they show (baselook.ts, mazelook.ts).

/** The part of a scene kit the look pages compile through. */
export interface Compilable {
  scene: Scene;
  lights: SceneLights;
  compile(): Promise<unknown>;
}

/**
 * Compiles the view's scene, then sets `sky` on it again. The first compile of a scene builds its light from the sky
 * (EnvLight.build), which leaves the dome at the night sky and the scene's map at the day's, for the next frame's sky to
 * set; the game applies its sky every frame, but these pages draw no frame between a show and its shots. Without this
 * every exhibit compiled for the first time inside a show was drawn with a black sky at afternoon and a flat fog at dusk.
 */
export async function compileInSky(view: Compilable, sky: Sky): Promise<void> {
  await view.compile();
  applySky(sky, view.lights, view.scene);
}

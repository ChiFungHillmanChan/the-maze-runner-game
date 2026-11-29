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

/**
 * The look pages' one live stage. The engine has one kit per renderer: createScene binds the renderer's Finish (its passes'
 * scene, camera and light share) and dispose unbinds it, so a second kit made beside the first leaves the first drawn
 * through the second's. `switchTo` disposes the live stage before it makes another, so only one exists at any time.
 */
export class OneStage<S extends { dispose(): void }> {
  private live: { key: string; stage: S } | null = null;

  /** The live stage, if any. */
  get current(): S | null {
    return this.live?.stage ?? null;
  }

  /** The stage of `key`: the live one if it is that, else the live one is disposed and `make` makes it. */
  switchTo(key: string, make: () => S): S {
    if (this.live?.key === key) return this.live.stage;
    const old = this.live;
    this.live = null;
    old?.stage.dispose();
    const stage = make();
    this.live = { key, stage };
    return stage;
  }
}

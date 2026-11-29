import type { Sky } from '../sky';

// The sky's way into the graphics (pure: no three, no DOM). applySky (render/sky) ends by calling the function its scene
// is registered under here, with the sky it was given; createScene registers the scene's (the tone mapping's exposure,
// the fog and the sky dome) and removes it when the scene is disposed. A scene with none registered gets nothing more.

/** Each scene's sky hook, keyed by the scene. */
export const skyHooks = new WeakMap<object, (sky: Sky) => void>();

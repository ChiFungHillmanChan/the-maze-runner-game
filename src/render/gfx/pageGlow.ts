import * as THREE from 'three';
import type { Sky } from '../sky';
import { beforeToneMapping } from './unlit';

// Page glows on the scene target (Task 4, ruling R4-A14). An additive glow blends with what is behind it, which no
// shader can read: on the canvas (Low) the glow is tone-mapped and encoded, then added in display space; in the scene
// target (Medium and up) it is added in linear light and tone-mapped and encoded with what is behind it. Over a dark
// wall at night the linear add reads about twice as bright (design section 2), so pages, hidden on purpose, would be
// easier to find on Medium and up. Here a page's glow is scaled, in the scene target only, by a gain that is a
// function of the Sky alone: 1 by day (the day is left as it falls), PAGE_GLOW_NIGHT_GAIN at night, blended by the
// sky's `night`. The canvas never sees it: the gain is behind the same compile-time test of the program's output
// space that fogFirst uses. It reaches the pages' materials only at runtime (render/props.ts is not edited), by name,
// as DisplayHold does (gfx/unlit). The campfire's and the lantern's glows are left as they fall.

/**
 * The gain at full night, calibrated in the browser: a page's glow over a dark wall at night reads as on Low. Taken
 * again at Task 8's night (its exposure 1.6 to 0.97): 0.34, High's glow crop at 5 m 0.291 against Low's 0.287.
 */
export const PAGE_GLOW_NIGHT_GAIN = 0.34;

/** The gained materials' program cache key. */
export const PAGE_GLOW_KEY = 'pageGlowGain';

/** A page's group (props.ts buildPage) and its glow's mesh in it. */
const PAGE_GROUP = /^page\d+$/;
const GLOW_NAME = 'pageGlow';

/** The gain for `sky`: from the Sky alone. */
export const pageGlowGainOf = (sky: Pick<Sky, 'night'>): number => 1 + (PAGE_GLOW_NIGHT_GAIN - 1) * sky.night;

export const PAGE_GLOW_GLSL = 'uniform float pageGlowGain;';
/** Only where the program's output is linear (the scene target): a constant test, which the compiler drops. */
export const PAGE_GLOW_LINE = 'if ( linearToOutputTexel( vec4( 0.5 ) ).r == 0.5 ) gl_FragColor.rgb *= pageGlowGain; // R4-A14';

/** Whether `o` is a page's glow: the mesh buildPage names, in a page's group. */
export const isPageGlow = (o: THREE.Object3D): boolean => o.name === GLOW_NAME && PAGE_GROUP.test(o.parent?.name ?? '');

export class PageGlows {
  /** The one uniform every gained program reads: set from the Sky by the scene's sky hook. */
  readonly gain: THREE.IUniform<number> = { value: 1 };

  private readonly compile = (shader: THREE.WebGLProgramParametersWithUniforms): void => {
    shader.uniforms.pageGlowGain = this.gain;
    beforeToneMapping(shader, PAGE_GLOW_GLSL, PAGE_GLOW_LINE);
  };

  private readonly key = (): string => PAGE_GLOW_KEY;

  /** The gain from `sky`: no allocation. */
  set(sky: Pick<Sky, 'night'>): void {
    this.gain.value = pageGlowGainOf(sky);
  }

  isGained(m: THREE.Material): boolean {
    return m.onBeforeCompile === this.compile;
  }

  /** Gains every page glow under `root` not gained yet, and has each compiled again; how many it gained now. */
  attach(root: THREE.Object3D): number {
    let gained = 0;
    root.traverse((o) => {
      if (!isPageGlow(o)) return;
      for (const m of [(o as THREE.Mesh).material].flat()) {
        if (!(m instanceof THREE.MeshBasicMaterial) || this.isGained(m)) continue;
        m.onBeforeCompile = this.compile;
        m.customProgramCacheKey = this.key;
        m.needsUpdate = true;
        gained++;
      }
    });
    return gained;
  }
}

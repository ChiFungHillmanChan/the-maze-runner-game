import * as THREE from 'three';
import { ACES_IN_INV, ACES_OUT_INV, EXPOSURE_BASE, FIT, glslMat3 } from './tone';

// DisplayHold (Task 4, ruling R4-6): the story's unlit pieces keep the display colours they were authored in. With ACES
// on, a MeshBasicMaterial's colour is tone-mapped like any other, so the ending's dawn sky and sun and the lift shaft's
// walls and lamps would shift and dim. A held material runs its colour through the inverse of three's ACES at the
// exposure in force, just before the tone mapping (and so before the fog, fogFirst.ts): ACES then gives the colour back.
// The same code on both routes: on the canvas the material tone-maps, in the scene target OutputPass does, and both use
// the renderer's toneMappingExposure, which three sets by name on any program that declares it. Nothing runs per frame,
// and the materials' colours are never touched (shaft.setLamp writes them as a scene flickers the lamps). The hold
// reaches the story's materials at runtime, by their groups' names: render/shaft.ts is not edited (R4-A7), and
// render/beyond.ts only gives its sun a gain of its own, as a define set once at build (DISPLAY_GAIN, Task 9).

/** The groups whose MeshBasicMaterials are held: Phase 4's world beyond the exit door and the lift shaft. */
export const DISPLAY_SETS = ['beyond', 'shaft'] as const;

/** The held materials' program cache key: one program per kind of material, held. */
export const DISPLAY_HOLD_KEY = 'displayHold';

/** The inverse of three's ACESFilmicToneMapping at its exposure, in GLSL, from the twin's numbers (gfx/tone). */
export const DISPLAY_HELD_GLSL = /* glsl */ `
#ifndef TONE_MAPPING
	uniform float toneMappingExposure; // three sets it by name on any program that declares it
#endif
// The scene colour that ACES, at this exposure, shows as c: the inverse of three's ACESFilmicToneMapping (gfx/tone).
vec3 displayHeld( vec3 c ) {
	const mat3 HELD_OUT_INV = ${glslMat3(ACES_OUT_INV)};
	const mat3 HELD_IN_INV = ${glslMat3(ACES_IN_INV)};
	vec3 y = clamp( HELD_OUT_INV * c, 0.0, 1.0 );
	vec3 A = ${FIT.C} * y - 1.0, B = ${FIT.D} * y - ${FIT.A}, C = ${FIT.E} * y + ${FIT.B};
	vec3 v = ( - B - sqrt( max( B * B - 4.0 * A * C, 0.0 ) ) ) / ( 2.0 * A );
	return HELD_IN_INV * v * ( ${EXPOSURE_BASE.toFixed(1)} / toneMappingExposure );
}
`;

const TONE_MAPPING_CHUNK = '#include <tonemapping_fragment>';

/** Inserts `pars` before the fragment shader's main and `line` just before its tone mapping (where the fog now is). */
export function beforeToneMapping(shader: { fragmentShader: string }, pars: string, line: string): void {
  const f = shader.fragmentShader;
  if (!f.includes(TONE_MAPPING_CHUNK) || !f.includes('void main()')) throw new Error('unlit: no tone mapping to come before');
  shader.fragmentShader = f.replace('void main()', `${pars}\nvoid main()`).replace(TONE_MAPPING_CHUNK, `${line}\n\t${TONE_MAPPING_CHUNK}`);
}

/**
 * A held material's own gain on the scene target (R9-4): a `defines` entry its builder sets, a GLSL float literal
 * (beyond.ts's sun). It multiplies the held colour, behind fogFirst's test of the program's output space, so only where
 * the output is linear (the scene target); the canvas's test is false and the compiler drops it. three folds a
 * material's defines into its program key, so a gained material never shares a program with one that is not, and its
 * own key stays DISPLAY_HOLD_KEY. A constant: nothing runs per frame.
 */
export const DISPLAY_GAIN = 'DISPLAY_GAIN';

/** The hold, then the material's own gain where it has one (DISPLAY_GAIN). */
export const DISPLAY_HELD_LINE = [
  'gl_FragColor.rgb = displayHeld( gl_FragColor.rgb );',
  `#ifdef ${DISPLAY_GAIN}`,
  `\tif ( linearToOutputTexel( vec4( 0.5 ) ).r == 0.5 ) gl_FragColor.rgb *= ${DISPLAY_GAIN}; // R9-4`,
  '#endif',
].join('\n');

/** A held material's onBeforeCompile: one function, shared by every held material. */
export function holdDisplay(shader: THREE.WebGLProgramParametersWithUniforms, _renderer: THREE.WebGLRenderer): void {
  beforeToneMapping(shader, DISPLAY_HELD_GLSL, DISPLAY_HELD_LINE);
}

const holdKey = (): string => DISPLAY_HOLD_KEY;

/** A shader patch a held material runs before its hold (holdWith). */
export type HeldPatch = (shader: THREE.WebGLProgramParametersWithUniforms) => void;

/** One key's held patch: the patch it was made with, and the one onBeforeCompile and program key made for it. */
interface HeldWith {
  readonly patch: HeldPatch;
  readonly compile: (shader: THREE.WebGLProgramParametersWithUniforms, renderer: THREE.WebGLRenderer) => void;
  readonly key: () => string;
}

/** Every key holdWith has held with, and what it made for it: made the first time and kept. */
const heldWith = new Map<string, HeldWith>();

/**
 * Holds `m` now, at its build, with a patch of its own: its onBeforeCompile runs `patch`, then holdDisplay, and its
 * program key is `${DISPLAY_HOLD_KEY}:${key}`. One composed function a key, made the first time and kept, so every
 * material held with one key shares one onBeforeCompile and one program. A key reused with a different patch throws:
 * the second caller would be handed the first one's shader. isHeld is true of it, so holdDisplaySets leaves it.
 */
export function holdWith(m: THREE.MeshBasicMaterial, key: string, patch: HeldPatch): THREE.MeshBasicMaterial {
  let h = heldWith.get(key);
  if (!h) {
    const programKey = `${DISPLAY_HOLD_KEY}:${key}`;
    h = {
      patch,
      compile: (shader, renderer) => {
        patch(shader);
        holdDisplay(shader, renderer);
      },
      key: () => programKey,
    };
    heldWith.set(key, h);
  } else if (h.patch !== patch) {
    throw new Error(`holdWith: the key ${key} is held with another patch already`);
  }
  m.onBeforeCompile = h.compile;
  m.customProgramCacheKey = h.key;
  m.needsUpdate = true;
  return m;
}

/** Whether `m` is held: by holdDisplay alone, or with a patch of its own (holdWith). */
export function isHeld(m: THREE.Material): boolean {
  if (m.onBeforeCompile === holdDisplay) return true;
  for (const h of heldWith.values()) if (m.onBeforeCompile === h.compile) return true;
  return false;
}

/**
 * Holds every MeshBasicMaterial under `root`'s display sets (DISPLAY_SETS) that is not held yet, and has each compiled
 * again; how many it held now. A material held already is left alone, so a second call holds nothing and recompiles
 * nothing. A root without the sets is no error.
 */
export function holdDisplaySets(root: THREE.Object3D): number {
  let held = 0;
  root.traverse((set) => {
    if (!(DISPLAY_SETS as readonly string[]).includes(set.name)) return;
    set.traverse((o) => {
      const m = (o as Partial<THREE.Mesh>).material;
      if (!m) return;
      for (const x of [m].flat()) {
        if (!(x instanceof THREE.MeshBasicMaterial) || isHeld(x)) continue;
        x.onBeforeCompile = holdDisplay;
        x.customProgramCacheKey = holdKey;
        x.needsUpdate = true;
        held++;
      }
    });
  });
  return held;
}

import * as THREE from 'three';
import { makeAware } from '../gfx/aware';
import { MASK_SPAN } from '../gfx/paint/baseMask';
import { GROUND_SETS } from '../gfx/paint/groundSets';
import { PAINT_FLAT } from '../gfx/painters';
import type { GraphicsValues } from '../gfx/settings';
import { WORN_CUT } from './pure/grassField';
import { troddenMask } from './trodden';
import { yardBounce } from './yardLight';

// The yard's ground under its grass: the plane's own material (render/maze lays the plane). It is the yard's grass
// texture as it was, and where the ground is worn or bare (the session's trodden mask, render/base/trodden: the people's
// ways, the ground that grows no grass, and the guide trail's path) the earth shows through it, in the dirt's own
// colour, so short thin grass stands on trodden earth and not on a lawn, and no strip of lawn lies between a wall and
// the first blades. The mask is read where the blades read it (grassField's maskUv) and the earth starts where their
// wear starts (EARTH_CUT), so ground and grass wear together; the edge is broken by the grass texture's own light and
// dark, which costs no read. One fetch more a fragment, and none at Texture quality Low (`uWear`): a uniform, so the
// plane keeps the one program whatever the settings.

/** The yard ground's program key: its own, as it is patched. */
export const GROUND_KEY = 'yardGround';

/** The uniforms the yard ground's shaders read, the same objects for good. */
export interface GroundUniforms {
  /** The trodden mask: the session's (troddenMask), the grass's own `uTrod`. */
  readonly uTrod: { value: THREE.Texture };
  /** 1 while the ground shows its wear, 0 for none (Texture quality Low): then the mask is not read. */
  readonly uWear: { value: number };
}

/**
 * The mask's share the earth shows from, and the share it is whole from. It starts where the blades start to wear
 * (WORN_CUT[0]) and is whole only on bare ground and under the trail's prints: a little under pure/wear's BARE_WEAR
 * (0.6; a test holds the two together). Ground the people have worn through lies between (WORN_MOST): about half of
 * its most, so where a dozen eat and along their footpaths the ground is dulled toward earth under short thin grass,
 * and not a floor of it.
 */
export const EARTH_CUT = [WORN_CUT[0], 0.56] as const;
/** The earth's colour as a share of the dirt's own (GROUND_SETS.dirt's flat): damp and shaded between the grass's roots. */
export const EARTH_SHADE = 0.82;
/** How much of worn-through ground is earth: the rest is the grass that still grows there. */
export const EARTH_SHARE = 0.78;
/** How much of the grass texture's light and dark the earth keeps: its grain. */
export const EARTH_GRAIN = 0.76;
/**
 * How far the grass texture's dark moves the mask's share before the cut, so the worn ground's edge is ragged and not
 * the mask's smooth line. Under WORN_CUT[0]: ground the mask says nothing of never shows earth, however dark its texel.
 */
export const EDGE_GRAIN = 0.1;

/**
 * The share of the ground that is earth where the trodden mask reads `sampled` (0..1) and the grass texel is `grain`
 * times the texture's mean green (0 for black, about 1): the shader's own steps, for the tests.
 */
export function earthShare(sampled: number, grain: number): number {
  const t = Math.min(1, Math.max(0, (sampled + EDGE_GRAIN * (1 - grain) - EARTH_CUT[0]) / (EARTH_CUT[1] - EARTH_CUT[0])));
  return EARTH_SHARE * t * t * (3 - 2 * t);
}

/** A number as a GLSL float. */
const f = (x: number): string => (Number.isInteger(x) ? x.toFixed(1) : String(x));
/** An sRGB colour (0..255 a channel) times `shade`, as a GLSL vec3 in the working (linear) space. */
const linear = ([r, g, b]: readonly number[], shade = 1): THREE.Color => new THREE.Color().setRGB((r * shade) / 255, (g * shade) / 255, (b * shade) / 255, THREE.SRGBColorSpace);
const vec3Of = (c: THREE.Color): string => `vec3(${f(+c.r.toFixed(6))}, ${f(+c.g.toFixed(6))}, ${f(+c.b.toFixed(6))})`;

const VERTEX_HEAD = /* glsl */ `
varying vec2 vYardUv;
varying vec3 vPatchPhase;
const float MASK_SPAN = ${f(MASK_SPAN)};
`;

/** The mask's uv at this point of the ground (maskUv), from where it lies in the world: after begin_vertex. */
const VERTEX_UV = /* glsl */ `
vYardUv = (modelMatrix * vec4(transformed, 1.0)).xz / MASK_SPAN + 0.5;
vPatchPhase = vYardUv.x * vec3(8.7, -15.2, 32.1) + vYardUv.y * vec3(5.3, 14.1, 10.8);
#ifdef USE_MAP
  // The paths follow the yard axes. Lay the grass on the bias so no line of repeating tufts runs down a path.
  // Rotate only its colour, leaving the wear in world space.
  vMapUv = mat2(0.92106, 0.38942, -0.38942, 0.92106) * vMapUv;
#endif
`;

const FRAGMENT_HEAD = /* glsl */ `
uniform sampler2D uTrod;
uniform float uWear;
varying vec2 vYardUv;
varying vec3 vPatchPhase;
const float EARTH_CUT0 = ${f(EARTH_CUT[0])};
const float EARTH_CUT1 = ${f(EARTH_CUT[1])};
const float EARTH_SHARE = ${f(EARTH_SHARE)};
const float EARTH_GRAIN = ${f(EARTH_GRAIN)};
const float EDGE_GRAIN = ${f(EDGE_GRAIN)};
// The earth: the dirt's flat colour, shaded. The yard grass texture's mean green, which its texel is measured against.
const vec3 EARTH = ${vec3Of(linear(GROUND_SETS.dirt.flat, EARTH_SHADE))};
const float GRASS_GREEN = ${f(+linear(PAINT_FLAT.grass).g.toFixed(6))};
`;

/** The earth through the grass where the ground is worn: after map_fragment, on the grass texel. */
const FRAGMENT_WEAR = /* glsl */ `
float yDamp = 0.0;
if (uWear > 0.5) {
  // The grass texel's light and dark, about 1: its grain.
  float yGrain = diffuseColor.g / GRASS_GREEN;
  // How worn the trodden mask says the ground is here, its dark texels first.
  float yWorn = smoothstep(EARTH_CUT0, EARTH_CUT1, textureLod(uTrod, vYardUv, 0.0).r + EDGE_GRAIN * (1.0 - yGrain));
  // Broad patches of drier, paler stubble carry past the last upright blades. The three drifts have different
  // headings and scales, so their crests don't meet at the two-metre repeat of the ground map.
  vec3 yPatch = abs(2.0 * fract(vPatchPhase) - 1.0);
  float yDry = dot(smoothstep(0.0, 1.0, yPatch), vec3(0.4, 0.33, 0.27)) - 0.5;
  // The low, cooler roots hold moisture where the grass has been pressed into the clay. Dry straw
  // (more red in the grass texel) breaks up that damp line even where the wear mask is solid.
  float yStraw = diffuseColor.r - 0.45 * diffuseColor.g;
  yDamp = yWorn * (1.0 - smoothstep(-0.31, 0.12, yDry + 5.0 * yStraw + 0.48 * (yGrain - 1.0)));
  diffuseColor.rgb *= 1.0 + vec3(0.93, 0.48, 0.11) * yDry;
  diffuseColor.rgb = mix(diffuseColor.rgb, EARTH * mix(1.0, yGrain, EARTH_GRAIN), EARTH_SHARE * yWorn);
  diffuseColor.rgb *= 1.0 + vec3(0.16, 0.1, 0.04) * yWorn - vec3(0.42, 0.35, 0.25) * yDamp;
}
`;

/** Replaces `chunk` in `src`, which must hold it: a three.js that has moved its chunks fails here, not silently. */
function patch(src: string, chunk: string, by: string): string {
  if (!src.includes(chunk)) throw new Error(`the yard ground's shader patch found no ${chunk}`);
  return src.replace(chunk, by);
}

/**
 * Makes `mesh` (the yard's plane, lying in the world as the mask does) the yard's ground: its material is `map` (the
 * yard's grass texture, laid as the mesh's uvs lay it), rough, pushed a little toward the eye over the floor under it,
 * and patched to show the wear. Aware: graphics(v) shows the wear at Texture quality High and not at Low. Until told
 * it shows it (the builders' rule: High). Returns the mesh.
 */
export function yardGround<T extends THREE.Mesh>(mesh: T, map: THREE.Texture): T {
  const uniforms: GroundUniforms = { uTrod: { value: troddenMask() }, uWear: { value: 1 } };
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const v = patch(shader.vertexShader, '#include <common>', `#include <common>\n${VERTEX_HEAD}`);
    shader.vertexShader = patch(v, '#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_UV}`);
    const fr = patch(shader.fragmentShader, '#include <common>', `#include <common>\n${FRAGMENT_HEAD}`);
    const worn = patch(fr, '#include <map_fragment>', `#include <map_fragment>\n${FRAGMENT_WEAR}`);
    shader.fragmentShader = patch(worn, '#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor -= 0.39 * yDamp;');
    yardBounce(shader);
  };
  mat.customProgramCacheKey = () => GROUND_KEY;
  mat.userData.ground = uniforms;
  mesh.material = mat;
  return makeAware(mesh, {
    graphics(v: Readonly<GraphicsValues>) {
      uniforms.uWear.value = v.textures === 'high' ? 1 : 0;
    },
  });
}

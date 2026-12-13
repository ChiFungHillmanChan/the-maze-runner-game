import * as THREE from 'three';
import { leafLight } from './gfx/leafLight';
import { WIND, WIND_GLSL } from './gfx/wind';

// The sway of what grows in the fields (base detail part 5): an instanced mesh's plants bend with the session's wind
// (gfx/wind), as the yard's grass does, each by the wind at its own foot (its instance's place), more the higher a
// vertex stands: by its height squared. The bend is worked out in the world (toward +x and a little +z, the grass's
// way) and taken back into the instance's own frame before three places it, so the lit position, the shadow's lookup
// and the depth pass all see the same bent plant. An instance's matrix must be a turn and a lean (a rotation) times one
// scale, as the fields' are: its inverse is then its transpose over the scale squared.
//
// One program for every code-built plant (vertex colours and an instance colour), one for every plant drawn from the
// props file (the atlas's map), and one depth program for both: the key and the patch are the same, three's own
// parameters tell them apart.

/** The material's program key. */
export const SWAY_KEY = 'cropSway';

/** Metres a plant's top 1 m up leans at the wind's mean (windAt's 0.35): about the grass's lean, a little stiffer. */
export const SWAY_LEAN = 0.09;

/** The sway's GLSL: in place of begin_vertex, the vertex bent by the wind at its instance's foot. */
const SWAY_VERTEX = /* glsl */ `
#include <begin_vertex>
#ifdef USE_INSTANCING
{
  vec3 swFoot = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
  // Height squared in world units contributes scale squared, cancelling the
  // divisor in the inverse rotation/scale below. Keep the height local.
  float swUp = max(transformed.y, 0.0);
  vec3 swWorld = vec3(1.0, 0.0, 0.35) * (windAt(swFoot) * uSwayLean * swUp * swUp);
  // Adjacent plants take the same gust, with a little more give at the outer
  // leaves. Use their existing turn and radius, also in the depth pass.
  float swSpan2 = dot(transformed.xz, transformed.xz);
  swWorld *= 0.90 + 0.08 * clamp(instanceMatrix[0].x, -1.0, 1.0) + min(swSpan2 * 3.0, 0.25);
  transformed += transpose(mat3(instanceMatrix)) * swWorld;
}
#endif
`;

const SWAY_HEAD = /* glsl */ `
#include <common>
uniform float uTime;
uniform float uSwayLean;
${WIND_GLSL}
`;

/** Replaces `chunk` in `src`, which must hold it: a three.js that has moved its chunks fails here, not silently. */
function patch(src: string, chunk: string, by: string): string {
  if (!src.includes(chunk)) throw new Error(`the crops' sway patch found no ${chunk}`);
  return src.replace(chunk, by);
}

// Only leafy greens, leaving the bean poles, squash and dry stubble alone.
// Lift the leaf normals slightly skyward so the undersides catch soft fill.
const LEAF_SHADE = /* glsl */ `
#include <normal_fragment_begin>
float leafGreen = smoothstep(0.0, 0.07, diffuseColor.g - diffuseColor.r);
normal = normalize(normal + viewMatrix[1].xyz * (0.34 * leafGreen));
diffuseColor.rgb *= mix(vec3(1.0), vec3(0.96, 0.77, 1.04), leafGreen);
`;

/** The sway's uniforms, the same objects for good: the wind's time is WIND's, the lean is the session's one value. */
const SWAY_UNIFORMS = { uTime: WIND.uTime, uSwayLean: { value: SWAY_LEAN } };

/** Patches `m` to sway: its vertex shader bends each instance's vertices with the wind. Returns `m`. */
export function swaying<M extends THREE.Material>(m: M): M {
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, SWAY_UNIFORMS);
    shader.vertexShader = patch(patch(shader.vertexShader, '#include <common>', SWAY_HEAD), '#include <begin_vertex>', SWAY_VERTEX);
    if (m instanceof THREE.MeshStandardMaterial) {
      shader.fragmentShader = leafLight(patch(shader.fragmentShader, '#include <normal_fragment_begin>', LEAF_SHADE), 'leafGreen');
    }
  };
  m.customProgramCacheKey = () => SWAY_KEY;
  return m;
}

/**
 * The code-built plants' material: smooth and matte over their vertex colours (and each instance's colour), both faces
 * drawn, swaying.
 */
export function swayMaterial(): THREE.MeshStandardMaterial {
  return swaying(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, side: THREE.DoubleSide }));
}

/** The swaying plants' depth material, for their shadows: the same bend, so a shadow sways with its plant. */
export function swayDepth(): THREE.MeshDepthMaterial {
  return swaying(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }));
}

/**
 * A swaying material drawing with `source`'s map (the props atlas's material: render/propsLoad PropsAtlas), whatever map
 * it holds now: the atlas swaps its texture when the texture size changes, and this follows, as it reads the map from
 * `source` at every draw. Matte, both faces drawn, its instances' colours over the map.
 */
export function swayOnMap(source: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const m = swaying(new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, side: THREE.DoubleSide }));
  followMap(m, source);
  return m;
}

/** `m`'s map is `source`'s, read at each draw (three's own writes to it are dropped: the source decides). */
export function followMap(m: THREE.MeshStandardMaterial, source: THREE.MeshStandardMaterial): void {
  Object.defineProperty(m, 'map', { get: () => source.map, set: () => {}, configurable: true });
}

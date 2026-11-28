import * as THREE from 'three';

// The shadow terminator the people's programs share: the body's and the face layer's sun lookup moves out along the
// surface's normal further as the surface turns from the sun. One set of pieces, so the two programs cannot drift apart:
// the GLSL scale and its uniform, the one line of three's shadowmap_vertex they change, and the one uTermK holder.

/** uTermK: the least that clears the woven hatch the head's skull casts on the skin where it turns side-on to the sun (1 m, High). */
export const TERMINATOR_K = 5;

/**
 * Every body's and every face layer's one uTermK holder, set here once. The shadow terminator: the sun's map holds the
 * body's skull (the face layer casts nothing into it), and smooth normals on that coarse head meet the sun side-on, where
 * a push along the light moves the depth not at all. So a receiver's sun lookup moves out along its normal further as it
 * turns from the sun, to 1 + TERMINATOR_K times three's normalBias side-on and turned away. A face part (a lid, the nose) is a
 * receiver standing off the skull with its own normal, so its N.L does not measure the skull's slope to the sun: the same
 * scale clears the skull's hatch from it less well than from the skin (see the face layer's own k, when it has one).
 */
export const TERM_K: THREE.IUniform<number> = { value: TERMINATOR_K };

/** The vertex stage's uniform. */
export const TERMINATOR_UNIFORM = 'uniform float uTermK;';

/**
 * The sun's normal offset's scale: 1 facing the sun, the most side-on and turned away. The way to the sun is the shadow
 * camera's +z, minus its shadow matrix's depth row (three's box, its depth growing away from the light). After three's
 * common (saturate); the name is the body's, kept so the body's program text does not change.
 */
export const TERMINATOR_FUNCTION = /* glsl */ `// The sun's normal offset's scale: 1 facing the sun, the most side-on and turned away. The way to the sun is the shadow
// camera's +z, minus its shadow matrix's depth row (three's box, its depth growing away from the light).
float bodyTerminator( vec3 n, mat4 shadowMatrix ) {
	vec3 toSun = - normalize( vec3( shadowMatrix[ 0 ].z, shadowMatrix[ 1 ].z, shadowMatrix[ 2 ].z ) );
	return 1.0 + uTermK * ( 1.0 - saturate( dot( n, toSun ) ) );
}`;

/** Both together, for a program with no other uniforms between them (the face layer's). */
export const TERMINATOR_PARS = `${TERMINATOR_UNIFORM}\n${TERMINATOR_FUNCTION}`;

/** three's directional normal offset in shadowmap_vertex, and the scaled one; each [ i ] on its one line, as three unrolls it. */
export const THREE_DIR_OFFSET = 'shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias, 0 );';
/** The body's and the face layer's: three's line times the scale at the surface's normal. */
export const TERMINATOR_DIR_OFFSET =
  'shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * ( directionalLightShadows[ i ].shadowNormalBias * bodyTerminator( shadowWorldNormal, directionalShadowMatrix[ i ] ) ), 0 );';

/**
 * three's shadowmap_vertex chunk with its directional offset line swapped for the scaled one; the point and spot lines
 * (the fire, the lantern) are three's own. It stands in the place of `#include <shadowmap_vertex>`.
 */
export function terminatorShadowmapVertex(): string {
  const chunk = THREE.ShaderChunk.shadowmap_vertex;
  const at = chunk.indexOf(THREE_DIR_OFFSET);
  if (at < 0 || chunk.indexOf(THREE_DIR_OFFSET, at + 1) >= 0) {
    throw new Error(`terminator: three's shadowmap_vertex has ${at < 0 ? 'no' : 'more than one'} ${THREE_DIR_OFFSET}`);
  }
  return chunk.slice(0, at) + TERMINATOR_DIR_OFFSET + chunk.slice(at + THREE_DIR_OFFSET.length);
}

import * as THREE from 'three';

// Fog first (Task 4, ruling R4-1): the fog is mixed in linear light, before the tone mapping, on every route, so Low (the
// canvas) and Medium and up (the scene target) run the same arithmetic. three's materials end with tone mapping, then
// the encode, then the fog. Drawn to the canvas, the tone mapping is in the material and the fog mixes display values
// toward a fog colour that is never tone-mapped; drawn into the scene target, the material does neither and OutputPass
// tone-maps fog and all afterwards. So the two routes part, by 30-45 % in the night's fogged darks. Here the fog moves
// up into tonemapping_fragment, ahead of three's own tone mapping, and fog_fragment keeps only a comment: on both routes a
// fogged colour is then O(T(mix(L, F, f))). three hands the fog colour over in the program's output space (encoded for
// the canvas, linear for a target: WebGLMaterials.refreshFogUniforms), so it is decoded when the output is not linear.
// That test is a constant; the compiler drops the branch. The sky dome mixes its haze toward the same linear colour
// before its own tone mapping (skyDome.ts), so the far walls meet the sky without a seam on either route.

/** three 0.187's tonemapping_fragment, as shipped. */
export const STOCK_TONEMAPPING = '#if defined( TONE_MAPPING )\n\tgl_FragColor.rgb = toneMapping( gl_FragColor.rgb );\n#endif';

/** three 0.187's fog_fragment, as shipped. */
export const STOCK_FOG = [
  '#ifdef USE_FOG',
  '\t#ifdef FOG_EXP2',
  '\t\tfloat fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );',
  '\t#else',
  '\t\tfloat fogFactor = smoothstep( fogNear, fogFar, vFogDepth );',
  '\t#endif',
  '\tgl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );',
  '#endif',
].join('\n');

/** tonemapping_fragment, fog first: three's fog factor, the mix in linear light, then three's tone mapping unchanged. */
export const FOG_FIRST_TONEMAPPING = [
  '#ifdef USE_FOG',
  '\t// Fog first (gfx/fogFirst): mixed in linear light, before tone mapping, on every route.',
  '\t#ifdef FOG_EXP2',
  '\t\tfloat fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );',
  '\t#else',
  '\t\tfloat fogFactor = smoothstep( fogNear, fogFar, vFogDepth );',
  '\t#endif',
  '\t// three hands fogColor over in the output space (WebGLMaterials.refreshFogUniforms): decoded when that is not linear.',
  '\tvec3 fogLinear = fogColor;',
  '\tif ( linearToOutputTexel( vec4( 0.5 ) ).r != 0.5 ) fogLinear = sRGBTransferEOTF( vec4( fogColor, 1.0 ) ).rgb;',
  '\tgl_FragColor.rgb = mix( gl_FragColor.rgb, fogLinear, fogFactor );',
  '#endif',
  STOCK_TONEMAPPING,
].join('\n');

/** fog_fragment, fog first: nothing left to do. */
export const FOG_FIRST_FOG = '// fog: mixed before tone mapping (gfx/fogFirst)';

/**
 * Patches `chunks` (three's ShaderChunk) for fog first. Both or neither: only when both chunks are exactly three
 * 0.187's are they patched ('patched'); when both are patched already nothing happens ('already'); otherwise both are
 * left as they are ('left'), and the routes would part: the stock-text test fails a three upgrade first. Call it before
 * the first program compiles.
 */
export function installFogFirst(
  chunks: { tonemapping_fragment: string; fog_fragment: string } = THREE.ShaderChunk,
): 'patched' | 'already' | 'left' {
  if (chunks.tonemapping_fragment === FOG_FIRST_TONEMAPPING && chunks.fog_fragment === FOG_FIRST_FOG) return 'already';
  if (chunks.tonemapping_fragment !== STOCK_TONEMAPPING || chunks.fog_fragment !== STOCK_FOG) return 'left';
  chunks.tonemapping_fragment = FOG_FIRST_TONEMAPPING;
  chunks.fog_fragment = FOG_FIRST_FOG;
  return 'patched';
}

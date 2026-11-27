import * as THREE from 'three';

// Fog mixed in display space on the scene target too, as on the canvas (Task 2's fix round). three's materials run
// colorspace_fragment and then fog_fragment. Drawn to the canvas, a colour is sRGB-encoded first, and the fog colour
// uniform is in display space too, so fog mixes encoded colours. Drawn into the scene target (linear output), both are
// linear, and the mix happens in linear light: OutputPass then encodes a far lighter result, most of all for dark things
// in light fog (story-dark's mid trees went 0.08 to 0.17 in luma). Night darkness is gameplay and the story's dark is
// tuned as absolute levels, so the passes route must fog as Low does. Here, a program whose output is linear encodes the
// colour and the fog colour, mixes, and decodes; OutputPass's encode then gives back the canvas's mix. A program drawn
// to the canvas keeps the plain mix: its output space is sRGB, the test is a constant, and the compiler drops the
// branch, so Low is unchanged.
//
// For Task 4: with tone mapping on, the canvas tone-maps in the material, before the fog, while OutputPass would
// tone-map after it on the passes route. Task 4 must keep the two routes matching.

/** three 0.187's fog mix (fog_fragment): the one line replaced. */
export const PLAIN_FOG_MIX = 'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );';

/**
 * The mix as the canvas does it, for linear output: linearToOutputTexel is the identity exactly when the program's
 * output space is linear (a render target), and sRGBTransferOETF / EOTF are colorspace_pars_fragment's.
 */
export const DISPLAY_FOG_MIX = `if ( linearToOutputTexel( vec4( 0.5 ) ).r == 0.5 ) {
		// Fog parity (gfx/fogParity): linear output, mixed in display space as on the canvas.
		gl_FragColor.rgb = sRGBTransferEOTF( vec4( mix( sRGBTransferOETF( gl_FragColor ).rgb, sRGBTransferOETF( vec4( fogColor, 1.0 ) ).rgb, fogFactor ), 1.0 ) ).rgb;
	} else {
		${PLAIN_FOG_MIX}
	}`;

/** `chunk` (fog_fragment) with its mix in display space for linear output. A chunk patched already, or one without three 0.187's mix, comes back as it is. */
export function fogParityChunk(chunk: string): string {
  if (chunk.includes(DISPLAY_FOG_MIX) || !chunk.includes(PLAIN_FOG_MIX)) return chunk;
  return chunk.replace(PLAIN_FOG_MIX, DISPLAY_FOG_MIX);
}

/** Patches `chunks.fog_fragment` (three's ShaderChunk) for fog parity. Call it before the first program compiles; a second call changes nothing. */
export function installFogParity(chunks: { fog_fragment: string } = THREE.ShaderChunk): void {
  chunks.fog_fragment = fogParityChunk(chunks.fog_fragment);
}

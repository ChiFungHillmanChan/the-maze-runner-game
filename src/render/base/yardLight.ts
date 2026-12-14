import type { WebGLProgramParametersWithUniforms } from 'three';
import { CANYON } from '../maze/stone';

// The open yard sees a large patch of sky even under a moving shadow. Estimate
// the missing diffuse light from the sun facing this pixel and what actually
// landed here. Preserve the material's colour, including wear and baked shade.
// The paths and the grass beneath them must agree through the transparent edge.
export function yardBounce(shader: WebGLProgramParametersWithUniforms): void {
  const end = '#include <lights_fragment_end>';
  if (!shader.fragmentShader.includes(end)) throw new Error('Missing yard lighting anchor');
  shader.uniforms.uYardDay = CANYON.uDaylight;
  shader.fragmentShader = 'uniform float uYardDay;\n' + shader.fragmentShader.replace(end, /* glsl */ `
#include <lights_fragment_end>
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  float yardFacing = max(0.0, dot(normal, directionalLights[0].direction));
  vec3 yardLit = diffuseColor.rgb * directionalLights[0].color * (0.30 * yardFacing);
  vec3 yardMissing = max(vec3(0.0), yardLit - reflectedLight.directDiffuse);
  reflectedLight.indirectDiffuse += yardMissing * uYardDay * vec3(0.145, 0.17, 0.21);
#endif
`);
}

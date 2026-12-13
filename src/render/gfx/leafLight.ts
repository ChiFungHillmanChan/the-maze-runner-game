/** Approximate the warm light seen through thin vegetation when facing the
 * sun. Use the standard shader's view direction and shadowed diffuse light.
 * Each material supplies the fraction of leaf at that fragment. */
export function leafLight(fragment: string, share: string): string {
  const chunk = '#include <lights_fragment_end>';
  if (!fragment.includes(chunk)) throw new Error(`the leaf lighting patch found no ${chunk}`);
  return fragment.replace(chunk, /* glsl */ `
#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
  float leafBack = max(0.0, -dot(geometryViewDir, directionalLights[0].direction));
  reflectedLight.directDiffuse *= 1.0 + vec3(0.55, 0.38, 0.13) * (leafBack * leafBack * (${share}));
#endif
`);
}

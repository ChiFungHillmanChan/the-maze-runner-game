import * as THREE from 'three';

// Point lights out of reach skip their lighting (perf, 2026-12-17). three's lights_fragment_begin runs the full direct
// lighting (RE_Direct: the BRDF, sheen and clearcoat where a material has them) for every point light at every lit
// pixel, even where the light adds nothing: every point light here has a range (the lantern, the Husks' cores, the base
// fire, the story's burn), and past it getDistanceAttenuation is exactly 0, so the light's colour is 0 and three marks
// it not visible. Medium and up keep seven or eight of them in the scene at all times, most of them far from most
// pixels. Here the point lights' RE_Direct runs only for a visible light: what it skips would have added exactly zero, so
// the picture is unchanged, and the branch is coherent (whole areas of the screen are out of a light's reach together).
//
// three's chunk is changed in place, once, when this module is first imported: before any material is compiled, and
// before the stone's and the Husk's own patches read the chunk (each imports this first). Their patches put a line before
// every RE_Direct, which lands inside the braces here, so it is skipped with it.

/** The call the point lights' loop makes, as three r187 writes it. */
const RE_DIRECT = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
const POINT_START = '#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )';
const SPOT_START = '#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )';
/** In the patched chunk, so a second import (or a test's) changes nothing. */
export const LIGHT_SKIP_MARK = '/* lightSkip */';

/** `chunk` (three's lights_fragment_begin) with the point lights' RE_Direct run only for a visible light; throws if three's text moved. */
export function skipDarkPointLights(chunk: string): string {
  if (chunk.includes(LIGHT_SKIP_MARK)) return chunk;
  const from = chunk.indexOf(POINT_START), to = chunk.indexOf(SPOT_START);
  if (from < 0 || to < from) throw new Error(`lightSkip: three's lights_fragment_begin has no point-light loop where expected (three r${THREE.REVISION})`);
  const loop = chunk.slice(from, to);
  const at = loop.indexOf(RE_DIRECT);
  if (at < 0 || loop.indexOf(RE_DIRECT, at + 1) >= 0) throw new Error(`lightSkip: three's point-light loop has no single RE_Direct (three r${THREE.REVISION})`);
  const patched = `${loop.slice(0, at)}if ( directLight.visible ) { ${LIGHT_SKIP_MARK}\n\t\t${RE_DIRECT}\n\t\t}${loop.slice(at + RE_DIRECT.length)}`;
  return chunk.slice(0, from) + patched + chunk.slice(to);
}

const chunks = THREE.ShaderChunk as unknown as Record<string, string>;
chunks.lights_fragment_begin = skipDarkPointLights(chunks.lights_fragment_begin);

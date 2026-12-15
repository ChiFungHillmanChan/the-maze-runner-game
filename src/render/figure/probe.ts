import { Color, Vector4, type Vector3 } from 'three';
import { worldToCell } from '../../core/grid';
import { isYard } from '../../core/sectors';
import type { MazeLightField } from '../maze/lightField';
import { CANYON } from '../maze/stone';

export interface LightSampler {
  sampleLight(x: number, y: number, z: number, out: Color): number;
}

/** Shared solar altitude and day/night fade. Reusing it keeps the cast in step with the walls. */
export const FIGURE_DAY = CANYON.uDaylight;

// One room or corridor lookup per visible person. Faces receive the same sample as their body,
// even though all visible faces are drawn as a single instanced batch.
export class FigureLight {
  private readonly rgb = new Color();
  private readonly value = new Vector4();
  constructor(private readonly house: LightSampler, private readonly maze: MazeLightField) {}

  sample(p: Vector3): Vector4 {
    const c = worldToCell(p.x, p.z);
    if (c < 0 || p.y < -1 || p.y > 28) return this.value.set(0, 0, 0, 0);
    if (isYard(c)) {
      const weight = this.house.sampleLight(p.x, p.y + 1.25, p.z, this.rgb);
      return this.value.set(this.rgb.r, this.rgb.g, this.rgb.b, weight);
    }
    const scale = (0.58 + this.maze.sample(p.x, p.z)) * CANYON.uDim.value;
    const light = CANYON.uBounce.value;
    return this.value.set(light.r * scale, light.g * scale, light.b * scale, 0.48 * CANYON.uDaylight.value);
  }
}

// Warm bounce from the sunlit yard on people standing under the eaves. Scale only the light
// already arriving, so a black story fade stays black. A room probe takes over at the door.
export const PROBE_GLSL = /* glsl */ `
float openDay = uFigureDay * (1.0 - personLight.a);
float diffuseValue = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
float fillAmount = mix(1.0, 0.19, smoothstep(0.1, 0.55, diffuseValue));
// The normal is in view space. A floor-facing surface must still see the
// warm earth when the camera pitches up. Keep the yard out of room probes.
float figureUp = clamp( dot( normal, viewMatrix[1].xyz ), -1.0, 1.0 );
vec3 yardFill = vec3( 1.92, 1.65, 1.48 ) - figureUp * vec3( 0.93, 0.47, 0.06 );
reflectedLight.indirectDiffuse *= 1.0 + openDay * fillAmount * yardFill;
reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse,
    diffuseColor.rgb * max(vec3(0.0), personLight.rgb) * (0.74 + 0.26 * figureUp), personLight.a);
reflectedLight.directDiffuse *= 1.0 - 0.56 * personLight.a;
reflectedLight.indirectSpecular *= 1.0 - 0.6 * personLight.a;`;

import { Color, Vector4, type Vector3 } from 'three';
import { worldToCell } from '../../core/grid';
import { isYard } from '../../core/sectors';
import type { MazeLightField } from '../maze/lightField';
import { CANYON } from '../maze/stone';

export interface LightSampler {
  sampleLight(x: number, y: number, z: number, out: Color): number;
}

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

// Keep direct sources, specular highlights and skin sheen. Replace outdoor ambient light with
// the room sample. Both shaders run this before tone mapping.
export const PROBE_GLSL = /* glsl */ `
reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse,
    diffuseColor.rgb * max(vec3(0.0), personLight.rgb) * (0.74 + 0.26 * normal.y), personLight.a);
reflectedLight.directDiffuse *= 1.0 - 0.56 * personLight.a;
reflectedLight.indirectSpecular *= 1.0 - 0.6 * personLight.a;`;

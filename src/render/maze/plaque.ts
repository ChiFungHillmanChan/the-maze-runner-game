import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { pieceGeo } from './shapes';

// The stone is cut back under the setting. The rim and pins still fit inside the old 120 mm plaque.
const RECESS = 0.04;
const BED = -RECESS - 0.003;

// Same map + emissiveMap program as the pages. Sample between two linear texels to shade the amber
// glass down to burnt orange on the returns, even in an unlit corridor. All six faces share this ramp.
export const glyphGlass = new THREE.DataTexture(new Uint8Array([52, 19, 7, 255, 255, 255, 255, 255]), 2, 1);
glyphGlass.minFilter = glyphGlass.magFilter = THREE.LinearFilter;
glyphGlass.needsUpdate = true;

type Step = [radius: number, z: number, light?: number];

/** A faceted setting or inlay seen from +z. Follow the section out from the centre, starting at the
 * bottom so the three-sided insert points down. A zero inner radius closes the centre with a fan. */
function turned(sides: number, steps: Step[]): THREE.BufferGeometry {
  const xyz: number[] = [], uv: number[] = [];
  function vertex(i: number, [radius, z, light = 1]: Step): void {
    const a = (i % sides) * Math.PI * 2 / sides;
    xyz.push(radius * Math.sin(a), -radius * Math.cos(a), z);
    uv.push(0.25 + 0.5 * light, 0.5);
  }
  for (let j = 1; j < steps.length; j++) {
    const inner = steps[j - 1], outer = steps[j];
    for (let i = 0; i < sides; i++) {
      vertex(i, inner); vertex(i, outer); vertex(i + 1, outer);
      if (inner[0] > 0) {
        vertex(i, inner); vertex(i + 1, outer); vertex(i + 1, inner);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(xyz), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  g.computeVertexNormals();
  return g;
}

/** A dressed stone lintel with a raised circular lip and four hex heads on broad washers.
 * One static stone mesh per face. pieceGeo restores the stone's metre UVs throughout. */
export function lintelPlaque(length: number, depth: number, height: number): THREE.BufferGeometry {
  const stone = new RoundedBoxGeometry(length, height, depth - RECESS, 1, 0.035).translate(0, 0, -RECESS / 2);
  const parts: THREE.BufferGeometry[] = [
    stone,
    turned(32, [[0.495, BED], [0.535, 0], [0.566, -0.004], [0.616, BED]]).translate(0, 0, depth / 2),
  ];
  for (const x of [-1, 1]) for (const y of [-1, 1]) {
    const px = x * (length / 2 - 0.24), py = y * (height / 2 - 0.24);
    parts.push(
      turned(8, [[0, -0.025], [0.093, -0.025], [0.116, BED]]).translate(px, py, depth / 2),
      turned(6, [[0, 0], [0.056, -0.004], [0.077, -0.029]]).translate(px, py, depth / 2),
    );
  }
  return pieceGeo(mergeGeometries(parts).translate(0, height / 2, 0));
}

/** Keep the old silhouette and front plane. Only the edges turn back into the stone. */
export function glyphRing(gap: number): THREE.BufferGeometry {
  return turned(40, [[0.34, BED - gap, 0.1], [0.355, 0], [0.445, 0], [0.46, BED - gap, 0]]);
}

export function warningTriangle(gap: number): THREE.BufferGeometry {
  return turned(3, [[0, 0], [0.214, 0], [0.24, BED - gap, 0]]);
}

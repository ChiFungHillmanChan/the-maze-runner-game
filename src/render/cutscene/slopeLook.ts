import * as THREE from 'three';
import { STOCK_TONEMAPPING } from '../gfx/fogFirst';
import { PROJECT_UV_KEY, flatGain, projectUvPatch } from '../gfx/projectUv';
import { sessionSurfaces, type Surfaces } from '../gfx/surfaces';
import { DISPLAY_HELD_GLSL } from '../gfx/unlit';

// The ending's grass slope in look C (task C6): short grass, the `meadow` set, projected from above (the slope's
// geometry carries no texture coordinates, and its normal points up: the box projection's top face, u along the wall,
// v back toward the door, in metres). The slope's own vertex colours, its green scatter and its far haze, stay under
// the meadow and carry the palette, with the meadow's own mean divided out (flatGain, near neutral: the meadow's mean is
// a near white leaning green) so the palette the slope was authored in is kept. The mockup's ground (`turf`) was its
// soil under grass blades the slope does not have (PC8): with its dark mean divided out it read as mud and white flecks.
// The beyond's file (beyond.ts) belongs to the story session; it asks for this material in one line.

/** The painted set the slope wears. */
export const SLOPE_SET = 'meadow';

// The slope ends in the dawn's haze (BG-4): its geometry gives each vertex a share (`aHaze`, 0 near the door, 1 before any
// outer edge), and the fragment mixes that share of the sky's own low colour in, after the fog and before the tone
// mapping. The sky is held (gfx/unlit: its display colour run back through the tone mapping's inverse), so the same
// held colour is what the slope mixes toward: at a share of 1 the ground is the sky's colour to the bit, on the canvas
// (Low) and on the scene target alike, and no edge of it can be told from the sky. The Sky's fog stays on it, mixed
// first as on every material (gfx/fogFirst). One program of its own, built with the beyond; nothing runs per frame.

const TONE_MAPPING = '#include <tonemapping_fragment>';
const VERTEX_MAIN = 'void main() {';

/** The slope's program key for a haze of colour `haze`: the projection's, with the haze. */
export const slopeKey = (haze: number): string => `${PROJECT_UV_KEY}:haze:${haze.toString(16).padStart(6, '0')}`;

interface Haze {
  readonly compile: (shader: THREE.WebGLProgramParametersWithUniforms, renderer: THREE.WebGLRenderer) => void;
  readonly key: () => string;
}
const hazes = new Map<number, Haze>();

/** The patch and key for a haze of colour `haze`: made once a colour, so every slope of one haze shares one program. */
function hazeOf(haze: number): Haze {
  let h = hazes.get(haze);
  if (!h) {
    const c = new THREE.Color(haze), key = slopeKey(haze);
    const line = `gl_FragColor.rgb = mix( gl_FragColor.rgb, displayHeld( vec3( ${c.r.toFixed(6)}, ${c.g.toFixed(6)}, ${c.b.toFixed(6)} ) ), vSlopeHaze );`;
    h = {
      compile: (shader) => {
        projectUvPatch(shader);
        const v = shader.vertexShader, f = shader.fragmentShader, tone = THREE.ShaderChunk.tonemapping_fragment;
        if (!v.includes(VERTEX_MAIN) || !f.includes(TONE_MAPPING) || !f.includes('void main()') || !tone.endsWith(STOCK_TONEMAPPING)) {
          throw new Error('slopeLook: no tone mapping to put the haze before');
        }
        shader.vertexShader = `attribute float aHaze;\nvarying float vSlopeHaze;\n${v.replace(VERTEX_MAIN, `${VERTEX_MAIN}\n\tvSlopeHaze = aHaze;`)}`;
        // The tone mapping chunk, opened: whatever comes before three's own tone mapping (the fog, with fog first), then the haze.
        const opened = `${tone.slice(0, tone.length - STOCK_TONEMAPPING.length)}${line}\n${STOCK_TONEMAPPING}`;
        shader.fragmentShader = f.replace('void main()', `varying float vSlopeHaze;\n${DISPLAY_HELD_GLSL}\nvoid main()`).replace(TONE_MAPPING, opened);
      },
      key: () => key,
    };
    hazes.set(haze, h);
  }
  return h;
}

/**
 * The slope's material: meadow, projected, lit, on its front face (the slope's triangles face up), ending in a haze
 * of colour `haze` by its geometry's `aHaze` (none where a geometry has no such attribute). The caller owns it.
 */
export function slopeMaterial(haze: number, s: Surfaces = sessionSurfaces()): THREE.MeshStandardMaterial {
  const set = s.set(SLOPE_SET), h = hazeOf(haze);
  const mat = new THREE.MeshStandardMaterial({
    map: set.map, normalMap: set.normalMap, roughness: set.rough, metalness: 0, vertexColors: true, side: THREE.FrontSide,
  });
  mat.onBeforeCompile = h.compile;
  mat.customProgramCacheKey = h.key;
  mat.color.copy(flatGain(SLOPE_SET));
  return mat;
}

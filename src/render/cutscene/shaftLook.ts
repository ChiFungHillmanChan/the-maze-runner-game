import * as THREE from 'three';
import { PROJECT_UV_KEY, projectUvPatch } from '../gfx/projectUv';
import { sessionSurfaces, type Surfaces } from '../gfx/surfaces';
import { holdWith } from '../gfx/unlit';

// The lift shaft in look C (task C4): its walls wear the shaft's riveted steel plate (gfx/paint/storySets' shaftplate),
// laid by the box projection (gfx/projectUv: the merged walls carry no texture coordinates), over the vertex colours
// they were authored in. The shaft stays unlit and held (gfx/unlit, PC3): the walls are a MeshBasicMaterial, held at
// their build with holdWith rather than by their group's name at the compile, and their colour stays the uniform
// shaft.setLamp writes as a scene flickers the lamps. The cages and bulbs are not touched here.
//
// The lamps' pool: nothing lights the shaft, so the plate on today's evenly lit walls would read flat and dead. The
// walls' colour falls off with height away from the lamps, mix(floor, 1, exp(-|y - lampY| / reach)), y the fragment's
// height in the shaft's frame (projectUv's object-space vProjP: the walls stand at the shaft group's origin). lampY is
// one module-level uniform, LAMP_Y, bound by the patch, so the pool keys no program of its own: its key replaces the
// walls' (SHAFT_KEY), and every wall material shares one program. The walls' onBeforeRender writes it each draw from
// the shaftLamps group beside them (as setLift carries it up) and the lamps' own middle, the centre of their cages'
// geometry box in the lamps' frame: both found once, by name, and kept.

/** The set the walls wear. */
export const SHAFT_SET = 'shaftplate';

/**
 * The lamps' pool: how far up and down the shaft it reaches (m, the falloff's e-folding length) and how bright the walls
 * are far from the lamps, as a share of the walls' colour.
 */
export const LAMP_POOL = { reach: 12, floor: 0.55 } as const;

/** The walls' key in holdWith: the box projection with the lamps' pool, one program for every wall material. */
export const SHAFT_KEY = `${PROJECT_UV_KEY}+pool`;

/** The height of the lamps' middle in the walls' frame: one uniform every wall program reads (the walls' onBeforeRender writes it). */
export const LAMP_Y: THREE.IUniform<number> = { value: 0 };

/** The names shaft.ts gives the lamps' group and their cages' mesh (its test pins them). */
const LAMPS = 'shaftLamps';
const CAGES = 'shaftLampCages';

const COLOR_FRAGMENT = '#include <color_fragment>';
const MAIN = 'void main()';

/** A number as a GLSL float literal. */
const glslFloat = (n: number): string => (Number.isInteger(n) ? n.toFixed(1) : String(n));

/** The pool's line: after the vertex colours, so it scales the walls' colour as setLamp's does, before the hold and the fog. */
const POOL_LINE = `\tdiffuseColor.rgb *= mix( ${glslFloat(LAMP_POOL.floor)}, 1.0, exp( - abs( vProjP.y - uLampY ) / ${glslFloat(LAMP_POOL.reach)} ) );`;

/** The walls' patch, run before the hold: the box projection, then the lamps' pool on its object-space position. */
function shaftPatch(shader: THREE.WebGLProgramParametersWithUniforms): void {
  projectUvPatch(shader);
  const f = shader.fragmentShader;
  if (!f.includes(COLOR_FRAGMENT) || !f.includes(MAIN)) throw new Error(`shaftLook: the fragment shader has no ${COLOR_FRAGMENT}`);
  shader.uniforms.uLampY = LAMP_Y;
  shader.fragmentShader = f.replace(MAIN, `uniform float uLampY;\n${MAIN}`).replace(COLOR_FRAGMENT, `${COLOR_FRAGMENT}\n${POOL_LINE}`);
}

/**
 * The shaft walls' material: the plate's map over the vertex colours, held at build (one program for every wall
 * material), its colour left for setLamp. Its onBeforeRender keeps LAMP_Y on the lamps beside the walls it draws.
 */
export function shaftWallMaterial(s: Surfaces = sessionSurfaces()): THREE.MeshBasicMaterial {
  const m = holdWith(new THREE.MeshBasicMaterial({ vertexColors: true, map: s.set(SHAFT_SET).map }), SHAFT_KEY, shaftPatch);
  let walls: THREE.Object3D | null = null, lamps: THREE.Object3D | null = null, middle = 0;
  m.onBeforeRender = (_renderer, _scene, _camera, _geometry, object) => {
    if (object !== walls) {
      walls = object;
      lamps = object.parent?.children.find((o) => o.name === LAMPS) ?? null;
      const cages = lamps?.children.find((o) => o.name === CAGES) as THREE.Mesh | undefined;
      if (cages) {
        const g = cages.geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        middle = (g.boundingBox!.min.y + g.boundingBox!.max.y) / 2;
      }
    }
    if (lamps) LAMP_Y.value = lamps.position.y + middle;
  };
  return m;
}

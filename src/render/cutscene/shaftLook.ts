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

// Local light in the unlit set. The cross-shaft strips throw horizontal pools across the ladder and the pipework.
// The front lamp travels with the cage. Its near-field falloff and the normal term pick out the lips of the ribs.
// Lamp and monitor vertices are above 1 in linear space (shaftDetails); they keep their own colour under the plate.
const FIXTURES = /* glsl */ `
  {
    vec3 p = vProjP;
    vec3 n = normalize( vProjN );
    float front = smoothstep( -1.0, 1.1, p.z );
    float depth = -p.y;
    // The steel-plate projection must not stamp full-size seams and rivets across the dial or monitor.
    bool instrument = p.z > 2.2 && p.z < 3.65 && abs( p.x ) < 1.1;
    bool wheel = p.x > 1.2 && p.x < 1.65 && abs( p.z - 0.74 ) < 0.32 && abs( depth - 14.0 ) < 0.69;
    if ( instrument || wheel ) diffuseColor.rgb = vColor.rgb * diffuse * 0.86;
    diffuseColor.rgb *= mix( ${glslFloat(LAMP_POOL.floor)}, 1.0, exp( - abs( vProjP.y - uLampY ) / ${glslFloat(LAMP_POOL.reach)} ) );
    float amber = exp( -1.7 * min( abs( depth - 6.45 ), abs( depth - 35.535 ) ) );
    float warning = exp( -1.9 * min( abs( depth - 25.595 ), abs( depth - 31.945 ) ) );
    float lab = 1.0 - smoothstep( 1.12, 2.19, abs( depth - 22.7 ) );
    float cool = exp( -1.6 * min( abs( depth - 10.34 ), abs( depth - 18.85 ) ) );
    float plant = 1.0 - smoothstep( 1.9, 4.0, abs( depth - 14.0 ) );
    vec3 offset = vec3( -1.42, uLampY - 0.85, 1.74 ) - p;
    float lamp = 1.0 / ( 0.29 + dot( offset, offset ) * 2.4 );
    vec3 bounce = vec3( 1.0, 0.51, 0.20 ) * lamp;
    bounce += front * ( vec3( 1.6, 0.72, 0.18 ) * amber + vec3( 1.74, 0.064, 0.024 ) * warning
              + vec3( 0.21, 0.79, 1.17 ) * ( cool + lab * 0.35 + plant * 0.26 ) );
    float key = max( dot( n, vec3( -0.58, 0.68, -0.45 ) ), 0.0 );
    float glint = pow( max( 0.0, dot( n, vec3( -0.77, 0.27, -0.574 ) ) ), 18.0 );
    vec3 ambient = vec3( 0.44, 0.51, 0.61 ) + key * 0.69;
    diffuseColor.rgb *= ambient + bounce * ( 0.71 + key * 0.85 );
    diffuseColor.rgb += diffuse * ( bounce * 0.025 + vec3( 0.087, 0.102, 0.11 ) * glint );
    // Roll off painted highlights before displayHeld inverts ACES. Inputs near 1 otherwise flood High's bloom.
    float peak = max( max( diffuseColor.r, diffuseColor.g ), diffuseColor.b );
    diffuseColor.rgb /= 1.0 + max( 0.0, peak - 0.42 ) * 1.29;
    if ( max( max( vColor.r, vColor.g ), vColor.b ) > 1.0 ) {
      diffuseColor.rgb = vColor.rgb * ( 0.12 + 0.166 * diffuse.r );
    }
  }`;

/** The walls' patch, run before the hold: the box projection, then the lamps' pool on its object-space position. */
function shaftPatch(shader: THREE.WebGLProgramParametersWithUniforms): void {
  projectUvPatch(shader);
  const f = shader.fragmentShader;
  if (!f.includes(COLOR_FRAGMENT) || !f.includes(MAIN)) throw new Error(`shaftLook: the fragment shader has no ${COLOR_FRAGMENT}`);
  shader.uniforms.uLampY = LAMP_Y;
  shader.fragmentShader = f.replace(MAIN, `uniform float uLampY;\n${MAIN}`).replace(COLOR_FRAGMENT, `${COLOR_FRAGMENT}\n${FIXTURES}`);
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

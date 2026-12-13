import * as THREE from 'three';
import { WIND } from '../gfx/wind';
import { CANYON } from './stone';

// The mist sheets' material (stage 3 Task 9): the approved mockup's buildWisps shader, on instanced quads. Drifting sheets of
// mist in the corridors near the player on `high` (fog, smoke & fireflies), at dusk most: the canyon says how strong
// (CANYON.uSheets, 0 by day) and in what colour (CANYON.uSheetColor), and a scene's dark dims them (CANYON.uDim).
//
// The sheets it draws (Task 8's NearDetail places them; this is their material, used unchanged):
// - The mesh: an InstancedMesh of a centred PlaneGeometry(1, 1) (position x and y in −½..½), or a plain Mesh of one.
// - A sheet's instance matrix (times the mesh's own) carries, and the shader reads:
//     its middle, the translation: where it hangs (it drifts about it by up to 0.2 m across and 0.08 m up);
//     its width, the length of column 0, and its height, the length of column 1 (Task 8's: 3 m and 1.3 to 1.9 m);
//     its seed, a hash of the translation (no attribute, no instance colour).
//   Its own rotation is ignored: the sheet turns to the eye about the vertical, its quad's winding toward the eye, so it is
//   drawn FrontSide, one draw a mesh.
// - It fades within 1.5 to 5.5 m of the eye and toward its edges (buildWisps' fades), so a sheet's edge in a wall or under
//   the floor never shows as a line.
// - It writes no depth and takes no fog. It ends with three's tone mapping and colour space, so it shows alike drawn
//   straight to the canvas (Low's route) and into the scene target the passes finish (the others).
// - Nothing in it is per frame but the wind's clock, which the page or the game sets (WIND.uTime); the mesh's instance
//   matrices never move, so the mesh is set frustumCulled = false (the shader moves the quads).

const VERTEX = /* glsl */ `
uniform float uTime;
uniform float uDaylight;
uniform float uPolish;
uniform vec3 uSkyDir;
varying float vLight;
varying vec2 vUv;
varying float vFade;
varying float vSeed;
// A hash of a point, 0..1, sine-free: a sheet's seed from where it hangs.
float mistHash( vec3 p ) {
  p = fract( p * 0.1031 );
  p += dot( p, p.zyx + 31.32 );
  return fract( ( p.x + p.y ) * p.z );
}
void main() {
  mat4 mistM = modelMatrix;
  #ifdef USE_INSTANCING
  mistM = modelMatrix * instanceMatrix;
  #endif
  vec3 c = mistM[ 3 ].xyz;
  vec2 size = vec2( length( mistM[ 0 ].xyz ), length( mistM[ 1 ].xyz ) );
  float seed = mistHash( c );
  // It drifts, slowly, by its seed (buildWisps' sway).
  c.x += sin( uTime * 0.07 + seed * 6.0 ) * 0.2;
  c.y += sin( uTime * 0.05 + seed * 3.0 ) * 0.08;
  // It turns to the eye about the vertical. Its right is the eye's right, so right × up points at the eye: the quad's
  // winding stays toward the eye, and FrontSide draws it.
  vec3 toCam = cameraPosition - c;
  toCam.y = 0.0;
  vec3 right = normalize( vec3( toCam.z, 0.0, - toCam.x ) + vec3( 1e-5, 0.0, 0.0 ) );
  vec3 p = c + right * ( position.x * size.x ) + vec3( 0.0, position.y * size.y, 0.0 );
  vUv = position.xy + 0.5;
  vSeed = seed;
  // Forward scattering by thin droplets at low sun. The view and the sun must line up.
  float facing = max(0.0, dot(normalize(c - cameraPosition), uSkyDir));
  vLight = min(1.0, uPolish) * uDaylight * pow(facing, 6.0) * (1.0 - smoothstep(0.32, 0.72, uSkyDir.y));
  vFade = smoothstep( 1.5, 5.5, length( cameraPosition - c ) );
  gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D tDetail;
varying float vLight;
uniform vec3 uSheetColor;
uniform float uSheets;
uniform float uDim;
uniform float uTime;
varying vec2 vUv;
varying float vFade;
varying float vSeed;
void main() {
  vec2 q = vUv * vec2( 0.8, 0.3 ) + vec2( uTime * 0.006 + vSeed * 3.1, vSeed * 1.7 );
  float n = texture2D( tDetail, q ).g * 0.65 + texture2D( tDetail, q * 2.7 + 0.3 ).b * 0.35;
  float edge = smoothstep( 0.0, 0.32, vUv.x ) * smoothstep( 1.0, 0.68, vUv.x ) * smoothstep( 0.0, 0.4, vUv.y ) * smoothstep( 1.0, 0.45, vUv.y );
  float a = smoothstep( 0.3, 0.78, n ) * edge * vFade * uSheets;
  float sun = 0.055 * edge * vFade * vLight * smoothstep(0.26, 0.72, n);
  if ( a + sun < 0.002 ) discard;
  vec3 haze = mix(uSheetColor, vec3(1.3, 0.97, 0.59), sun / (a + sun));
  gl_FragColor = vec4( haze * uDim, a + sun );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * The mist sheets' material (see the file's head) over the weathering noise `noise` (the session's `mazenoise`): every
 * uniform held by reference (the canyon's, the wind's clock), one program for every call.
 */
export function mistMaterial(noise: THREE.Texture): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    name: 'mazeMist',
    uniforms: { uDaylight: CANYON.uDaylight, uPolish: CANYON.uPolish, uSkyDir: CANYON.uSkyDir, uTime: WIND.uTime, tDetail: { value: noise }, uSheetColor: CANYON.uSheetColor, uSheets: CANYON.uSheets, uDim: CANYON.uDim },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    fog: false,
    side: THREE.FrontSide,
  });
  m.customProgramCacheKey = () => 'mz:mist';
  return m;
}

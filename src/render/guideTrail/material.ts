import * as THREE from 'three';
import { FOG_TAIL, STOCK_TONEMAPPING } from '../gfx/fogFirst';
import { DISPLAY_HELD_GLSL } from '../gfx/unlit';

// The guide trail's prints' material (docs/superpowers/specs/2026-11-29-guide-design.md §5): pale gold chalk boot prints,
// drawn by maths in the shader (no texture), on an InstancedMesh of one flat quad a print.
//
// - The quad: PRINT_W x PRINT_L m, flat on the ground, its long axis local z (the toe at +z). The instance matrix turns
//   and places it; `aPrint` (an instanced vec3) is how far short of the path's end it is (guideTrail/place's `end`), its
//   foot (-1 left, 1 right: the sole is mirrored for the left) and its tail share (below 1 for the last few prints of a
//   trail cut by the cap).
// - The sole: a forefoot (a ball and a toe, smoothly joined, the ball toward the big toe's side) and a heel pad, by a
//   distance field, its edge smoothed over a pixel (fwidth); lugs across it and a chalk grain, both faded out where they
//   would be finer than a few pixels, so nothing shimmers far off; and a thin dark rim round it, which edges the chalk on
//   a bright floor by day and is lost in the dark at night.
// - The colour is a display colour (gfx/unlit's displayHeld, as the story's held materials): the same pale gold on screen
//   at every exposure, by day and at night, on both routes, where a print is drawn whole (alpha 1). A scene's dark dims
//   it (uDim, through the Aware the trail sets: 1 at each sky, k on each dimmed frame).
// - Where a print is faded (alpha below 1: behind the player, in the fog, the cap's tail) the routes part. Low draws
//   straight to the canvas and blends in display space, after this shader's ACES and sRGB; Medium and up blend in the
//   scene target's linear HDR and only then tone map, grade and vignette (and by day lay the ground's GTAO over it). So a
//   faded print reads brighter there than on Low: about 1.6 times at alpha 0.5. Not calibrated here: if the routes are
//   to match, a gain on the alpha is set in the browser, as PAGE_GLOW_NIGHT_GAIN was.
// - Prints behind the player fade out within FADE_BEHIND m of them (uPlayer: how far short of the path's end the player
//   is); a brightening runs along the trail toward its end (uTime, wrapped to GLOW_PERIOD): each print brightens once a
//   period, the crests GLOW_LENGTH m apart, so it moves at GLOW_LENGTH / GLOW_PERIOD m/s. Both are measured back from the
//   path's end, as the prints are placed, so a path cut afresh from where the player now stands changes neither.
// - The fog touches it lightly: fog on for three's fogDensity only, half of its fade at most (FOG_SHARE), and all of
//   fogFirst's tail (FOG_TAIL), so nothing pops out at the camera's far plane. It ends with three's stock tone mapping
//   (STOCK_TONEMAPPING: fogFirst's tonemapping_fragment would mix three's own fog in) and colour space, so a whole print
//   shows alike drawn straight to the canvas (Low's route) and into the scene target the passes finish (the others).
// - No defines, no texture, every uniform held by reference, and nothing of its own that changes at runtime but the
//   uniforms' values. Its custom key (TRAIL_PROGRAM_KEY) is appended to three's own program key, not put in its place, so
//   the program still follows the route (the canvas keys ACES and sRGB, the scene target no tone mapping and linear) and
//   the lights' state (their counts, and whether the shadow map is on), as every unlit material's does: one program per
//   route and lights state, each built by the run's compile and gfx/mainWarm's warm (per target kind and lights state).
// - Transparent, writing no depth, lifted by its instances (PRINT_LIFT) and a polygon offset over the ground and every
//   decal on it (the burrows' -3, the paths' and grooves' -2).

/** The quad's width and length, in metres: the sole and its rim, with room to spare. */
export const PRINT_W = 0.15;
export const PRINT_L = 0.3;
/** Each print's height over the ground (the instances' y). */
export const PRINT_LIFT = 0.02;
/** Prints this far behind the player (along the path) are gone; nearer ones fade. */
export const FADE_BEHIND = 2;
/** Seconds for each print's brightening to come round again. */
export const GLOW_PERIOD = 1.5;
/** Metres between the brightening's crests along the trail. */
export const GLOW_LENGTH = 7;
/** The share of the fog's fade the prints take: they read through fog as a fainter trail. */
export const FOG_SHARE = 0.5;
/**
 * The trail's custom program cache key. three appends it to its own key (which still keys the route and the lights'
 * state), so it only tells the trail's program from other shader materials'; the shader's source already does as much.
 */
export const TRAIL_PROGRAM_KEY = 'guide:trail';

/** The colours, as display colours (sRGB): the chalk, its crest at the brightening, and the rim round the sole. */
export const TRAIL_LOOK = {
  chalk: 0xe2c784,
  crest: 0xf6e0a2,
  rim: 0x1c140a,
  /** The rim's opacity, and its width in metres. */
  rimA: 0.4,
  rimW: 0.012,
} as const;

/** The sole's pads, in metres on the quad (x toward the big toe's side, z toward the toe): centres and radii. */
const BALL = { c: [0.008, 0.035], r: [0.048, 0.058] } as const;
const TOE = { c: [0.0, 0.085], r: [0.038, 0.042] } as const;
const HEEL = { c: [-0.002, -0.088], r: [0.038, 0.046] } as const;
/** Lugs a metre across the sole, and the chalk's grain cells a metre. */
const LUG_FREQ = 50;
const GRAIN = 220;

const glf = (n: number): string => n.toFixed(5);
const vec2Of = (v: readonly number[]): string => `vec2( ${glf(v[0])}, ${glf(v[1])} )`;

const VERTEX = /* glsl */ `
uniform float uTime;
uniform float uPlayer;
uniform float fogDensity;
attribute vec3 aPrint;
varying vec2 vSole;
varying float vAlpha;
varying float vGlow;
void main() {
  vec4 at = vec4( position, 1.0 );
  #ifdef USE_INSTANCING
  at = instanceMatrix * at;
  #endif
  vec4 view = modelViewMatrix * at;
  gl_Position = projectionMatrix * view;
  vSole = vec2( position.x * aPrint.y, position.z ); // the left foot's sole is the right's, mirrored
  float toEnd = aPrint.x; // metres short of the path's end
  // The fog, lightly: a share of three's FogExp2 fade, and all of fogFirst's tail before the far plane.
  float depth = - view.z;
  float fogged = 1.0 - exp( - fogDensity * fogDensity * depth * depth );
  float tail = smoothstep( ${FOG_TAIL.from.toFixed(2)}, ${FOG_TAIL.to.toFixed(2)}, fogDensity * depth );
  float behind = 1.0 - smoothstep( uPlayer, uPlayer + ${glf(FADE_BEHIND)}, toEnd ); // further from the end than the player: behind
  vAlpha = behind * aPrint.z * ( 1.0 - ${glf(FOG_SHARE)} * fogged ) * ( 1.0 - tail );
  // Its crests run endward. The phase is wrapped before the cos: on a far target toEnd / GLOW_LENGTH reaches the hundreds of
  // radians, where some mobile GPUs' cos loses precision (banding, a frozen pulse) (guide review 2, N1).
  float wave = 0.5 + 0.5 * cos( 6.2831853 * fract( toEnd / ${glf(GLOW_LENGTH)} + uTime / ${glf(GLOW_PERIOD)} ) );
  vGlow = wave * wave * wave;
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uChalk;
uniform vec3 uCrest;
uniform vec3 uRim;
uniform float uDim;
varying vec2 vSole;
varying float vAlpha;
varying float vGlow;
${DISPLAY_HELD_GLSL}
// An ellipse's distance, near enough: negative inside, in metres.
float trailPad( vec2 p, vec2 c, vec2 r ) {
  return ( length( ( p - c ) / r ) - 1.0 ) * min( r.x, r.y );
}
float trailSmin( float a, float b, float k ) {
  float h = clamp( 0.5 + 0.5 * ( b - a ) / k, 0.0, 1.0 );
  return mix( b, a, h ) - k * h * ( 1.0 - h );
}
// A hash of a cell, 0..1, sine-free.
float trailHash( vec2 p ) {
  vec3 q = fract( p.xyx * 0.1031 );
  q += dot( q, q.yzx + 33.33 );
  return fract( ( q.x + q.y ) * q.z );
}
void main() {
  vec2 p = vSole;
  float fore = trailSmin( trailPad( p, ${vec2Of(BALL.c)}, ${vec2Of(BALL.r)} ), trailPad( p, ${vec2Of(TOE.c)}, ${vec2Of(TOE.r)} ), 0.015 );
  float d = min( fore, trailPad( p, ${vec2Of(HEEL.c)}, ${vec2Of(HEEL.r)} ) );
  float aa = max( fwidth( d ), 1e-4 );
  float sole = 1.0 - smoothstep( - aa, aa, d );
  float rim = ( 1.0 - smoothstep( 0.0, ${glf(TRAIL_LOOK.rimW)} + aa, d ) ) * ${glf(TRAIL_LOOK.rimA)};
  // The lugs and the grain, gone where a lug would be under three pixels across.
  float fine = clamp( 1.0 - fwidth( p.y ) * ${glf(LUG_FREQ * 3)}, 0.0, 1.0 );
  float lug = 0.5 + 0.5 * cos( p.y * ${glf(LUG_FREQ * 2 * Math.PI)} );
  float chalk = 1.0 - fine * ( 0.3 * lug + 0.25 * trailHash( floor( p * ${glf(GRAIN)} ) ) );
  float aSole = sole * ( 0.7 + 0.3 * chalk );
  float aRim = rim * ( 1.0 - aSole );
  float a = ( aSole + aRim ) * vAlpha;
  if ( a < 0.004 ) discard; // the quad's corners, and the prints faded out: nothing to blend
  vec3 lit = mix( uChalk, uCrest, vGlow ) * ( 0.85 + 0.15 * chalk );
  vec3 c = ( lit * aSole + uRim * aRim ) / max( aSole + aRim, 1e-4 );
  gl_FragColor = vec4( displayHeld( c ) * uDim, a );
${STOCK_TONEMAPPING}
  #include <colorspace_fragment>
}
`;

/** The uniforms the trail writes: the glow's clock, how far short of the path's end the player is, and a scene's dark, held by reference. */
export interface TrailUniforms {
  readonly uTime: { value: number };
  readonly uPlayer: { value: number };
  readonly uDim: { value: number };
}

/** The flat quad every print is drawn on: position only, the toe toward +z, facing up. */
export function printGeometry(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(PRINT_W, PRINT_L).rotateX(-Math.PI / 2);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  return g;
}

/** The prints' material (see the file's head) over `u`, made once per trail. */
export function trailMaterial(u: TrailUniforms): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    name: 'guideTrail',
    uniforms: {
      // fog on for fogDensity alone; three's refreshFogUniforms writes all four, so they are this material's own.
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uTime: u.uTime,
      uPlayer: u.uPlayer,
      uDim: u.uDim,
      uChalk: { value: new THREE.Color(TRAIL_LOOK.chalk) },
      uCrest: { value: new THREE.Color(TRAIL_LOOK.crest) },
      uRim: { value: new THREE.Color(TRAIL_LOOK.rim) },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    fog: true,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  m.customProgramCacheKey = trailKey;
  return m;
}

const trailKey = (): string => TRAIL_PROGRAM_KEY;

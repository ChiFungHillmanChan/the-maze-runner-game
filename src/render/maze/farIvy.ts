import * as THREE from 'three';
import { DIRS } from '../../core/grid';
import type { Surfaces } from '../gfx/surfaces';
import { ivyReach as layoutReach } from './pure/layout';
import { cardGeo } from './shapes';
import { stonePatch, type LayoutTexture } from './stone';

// The far ivy (stage 3 Task 9): a curtain on every ivied face, read from any distance, the approved mockup's M.ivyCurtain.
// It hangs from under the coping as far as the face's ivy drops (or, turned over, climbs from the foot as far as it
// climbs), one card a face: an instance of ivyGeo scaled (width, reach, 1), today's widths and slides (M10).
//
// - The mockup clothes a face with a curtain card every 0.3 m, each 0.5–0.7 m wide, the curtain texture once across it. One
//   card a face stretched over the face's 1.8–3.4 m would stretch the leaves to match and leave the mass a narrow band down
//   the middle (the texture is densest there). So the card is laid in strips in the shader, as the mockup lays its cards: a
//   face w wide has n = round(w / 0.3) − 1 strips a pitch w / (n + 1) apart (about 0.3 m), each two pitches wide (about
//   CURTAIN_STRIP), the first and last a pitch in from the card's edges, so the card's edges are its outer strips' sparse
//   edges, never a cut through the mass. Every point between is under two strips, as under two of the mockup's cards. A
//   strip wears the texture once across, flipped or not and toned by a hash, and is cut at its own length, shorter toward
//   the face's edges; whichever of the two is in front shows, the other where it is clear. So the curtain hides as much of
//   the wall as the mockup's cards do, near and far (the mips thin and thicken a strip as they would a card), and hangs as
//   far as the mockup's strands (CURTAIN_SHARE), whose mass the near leaves carry only a share of.
// - Down the card the texture repeats every CURTAIN_REPEAT m in its own row order, row 0 at the hanging edge, and the card
//   is ragged over its last metre or so (the stone's `curtain` option). A climbing card is the same turned over.
// - The curtain is the stone's patch with `keep` and `curtain` (stone.ts: the canyon's light, the mist, fog first), and its
//   strips on top: one program, keyed 'mz:{"keep":true,"curtain":1.6}:strips', the same for every curtain. Every uniform it
//   reads is the stone's. It is cut out (alphaTest 0.5, alpha to coverage), two-sided and lit on both sides as the front,
//   and casts no shadow (the mockup's curtains cast none): a cast shadow would not know the strips.

/** How far hanging ivy drops from under the coping, and climbing ivy climbs from the foot, in metres (M10). */
export const IVY_DROP = [14, 29] as const, IVY_CLIMB = [3, 9] as const, CURTAIN_REPEAT = 1.6;
/** About how wide a strip's copy of the curtain card is, metres (a face's own pitch sets it): the mockup's cards are 0.5 to 0.7 m. */
export const CURTAIN_STRIP = 0.6;
/** A strip is 1 − CURTAIN_TAPER · e² of the curtain's length, e its middle's distance from the face's middle over half its width. */
export const CURTAIN_TAPER = 0.45;
/** ... times its share, between these by its hash: the near leaves' strands hang 0.8 to 1 of the reach. */
export const CURTAIN_SHARE = [0.85, 1] as const;
/** A strip's tone, between these by its hash (the mockup's curtain cards' instance colours). */
const CURTAIN_TONE = [0.8, 1.05] as const;

const CURTAIN_CARD = 'mazeivycurtain';

/**
 * How far the ivy on `face` (cell · 4 + its side, N, E, S, W) drops from under the coping (`hanging`, IVY_DROP) or climbs
 * from the foot (IVY_CLIMB), in metres, on the run of `seed`: a hash of the face and the seed, no stream (M10). It is the
 * layout's ivyReach, the reach the near leaves on that face hang to, so curtain and leaves agree.
 */
export function ivyReach(face: number, hanging: boolean, seed: number): number {
  return layoutReach(seed, Math.floor(face / 4), DIRS[((face % 4) + 4) % 4], hanging);
}

/** The curtain's card: cardGeo(true), 1 m wide, hanging 1 m from its top edge (v 0 there, the texture's row 0). */
export function ivyGeo(): THREE.BufferGeometry {
  return cardGeo(true);
}

/** `src` with its first `needle` replaced by `by`; throws, naming it, when the needle is not there. */
function swap(src: string, needle: string, by: string): string {
  const at = src.indexOf(needle);
  if (at < 0) throw new Error(`farIvy: no ${needle} in the shader (three r${THREE.REVISION}); the curtain's strips cannot be applied`);
  return src.slice(0, at) + by + src.slice(at + needle.length);
}

const glf = (v: number): string => (Number.isInteger(v) ? `${v}.0` : String(v));

/** A hash of a point, 0..1 (sine-free: no large sine arguments to lose precision on): a curtain's seed from where it stands. */
const HASH3 = `float curtainHash3( vec3 p ) {
  p = fract( p * 0.1031 );
  p += dot( p, p.zyx + 31.32 );
  return fract( ( p.x + p.y ) * p.z );
}`;

const VERTEX_PARS = `varying float vCurtainW;
varying float vCurtainSeed;
${HASH3}`;

/** After fog_vertex, beside the stone's: the card's width (the instance's x column) and its seed. */
const VERTEX_END = `#include <fog_vertex>
{ // the curtain's width, as the stone takes its length, and a seed from where it stands
  #ifdef USE_INSTANCING
  vCurtainW = length( instanceMatrix[ 0 ].xyz );
  vCurtainSeed = curtainHash3( ( modelMatrix * instanceMatrix )[ 3 ].xyz );
  #else
  vCurtainW = length( modelMatrix[ 0 ].xyz );
  vCurtainSeed = curtainHash3( modelMatrix[ 3 ].xyz );
  #endif
}`;

const FRAGMENT_PARS = 'varying float vCurtainW;\nvarying float vCurtainSeed;';

/**
 * Before main: the strips. `curtainMap(uv)` is the card's texel where the stone reads the map: uv is the stone's (u across
 * the card 0..1, v down it in copies of CURTAIN_REPEAT m). In strips two pitches wide, c = x / (2 · pitch) from the card's
 * left edge: the first layer's strip j covers c in [j, j + 1), the second's c − ½ in [j, j + 1). Both read the texture at
 * the gradients of the continuous c, so a strip's edge picks no other mip; the ragged feet are read before either strip
 * may end early, so their noise keeps its own mips too.
 */
const STRIPS = `#ifdef USE_MAP
const float CURTAIN_STRIP = ${glf(CURTAIN_STRIP)};
const float CURTAIN_COPY = ${glf(CURTAIN_REPEAT)};
const float CURTAIN_TAPER = ${glf(CURTAIN_TAPER)};
float curtainHash( vec2 p ) {
  vec3 q = fract( vec3( p.xyx ) * 0.1031 );
  q += dot( q, q.yzx + 33.33 );
  return fract( ( q.x + q.y ) * q.z );
}
// Strip j of a layer (0 the first, 1 the second, a pitch over) at s: strip k = 2j + layer of the face's n, its middle
// pitch · (k + 1) from the card's left edge. Its texel, flipped across and toned by its hash, cut at its own length with a
// ragged foot (rag, 0..1); clear past the face's first and last strips.
vec4 curtainStrip( float s, float layer, float n, float pitch, vec2 gx, vec2 gy, float down, float rag ) {
  float j = floor( s ), k = 2.0 * j + layer, seed = vCurtainSeed * 97.0;
  if ( j < 0.0 || k > n - 0.5 ) return vec4( 0.0 );
  float u = s - j;
  if ( curtainHash( vec2( k, seed ) ) < 0.5 ) u = 1.0 - u;
  vec4 t = textureGrad( map, vec2( u, down / CURTAIN_COPY ), gx, gy );
  float halfW = 0.5 * vCurtainW, e = min( abs( pitch * ( k + 1.0 ) - halfW ) / halfW, 1.0 );
  float len = vCurtainLen * ( 1.0 - CURTAIN_TAPER * e * e ) * mix( ${glf(CURTAIN_SHARE[0])}, ${glf(CURTAIN_SHARE[1])}, curtainHash( vec2( k + 0.5, seed + 3.0 ) ) );
  t.a *= 1.0 - smoothstep( len - 0.2 - rag * 1.6, len - rag * 1.6, down );
  t.rgb *= mix( ${glf(CURTAIN_TONE[0])}, ${glf(CURTAIN_TONE[1])}, curtainHash( vec2( k + 0.25, seed + 7.0 ) ) );
  return t;
}
vec4 curtainMap( vec2 uv ) {
  // The face's strips: n of them, a pitch apart, the first and the last a pitch in from the card's edges, so the card's
  // edges are the sparse edges of its outer strips. Each is two pitches wide, about CURTAIN_STRIP.
  float w = max( vCurtainW, 0.01 ), n = max( 1.0, floor( 2.0 * w / CURTAIN_STRIP + 0.5 ) - 1.0 ), pitch = w / ( n + 1.0 );
  float down = uv.y * CURTAIN_COPY;
  vec2 c = vec2( uv.x * w / ( 2.0 * pitch ), uv.y ), gx = dFdx( c ), gy = dFdy( c );
  float ragA = texture2D( tDetail, vec2( uv.x * w * 0.8 + vCurtainSeed, 0.41 ) ).b;
  float ragB = texture2D( tDetail, vec2( uv.x * w * 0.8 + vCurtainSeed + 0.37, 0.41 ) ).b;
  vec4 a = curtainStrip( c.x, 0.0, n, pitch, gx, gy, down, ragA );
  vec4 b = curtainStrip( c.x - 0.5, 1.0, n, pitch, gx, gy, down, ragB );
  // Which of the two is in front: a hash of the pair. The one behind shows where the front one is clear.
  bool aFront = curtainHash( vec2( floor( c.x ) * 7.0 + floor( c.x - 0.5 ), vCurtainSeed * 97.0 + 5.0 ) ) < 0.5;
  vec4 f = aFront ? a : b, r = aFront ? b : a;
  return vec4( ( f.a >= 0.5 || f.a >= r.a ? f : r ).rgb, max( a.a, b.a ) );
}
#endif
void main() {`;

/**
 * The curtain's material (`mazeivycurtain`, the mockup's M.ivyCurtain) on `s`'s sets and the run's `layout`: see the file's
 * head. Two calls give two materials of one program.
 */
export function ivyMaterial(s: Surfaces, layout: LayoutTexture): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    map: s.set(CURTAIN_CARD).map, alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.6, metalness: 0,
  });
  stonePatch(m, layout, { keep: true, curtain: CURTAIN_REPEAT }, s.set('mazenoise').map);
  const stone = m.onBeforeCompile.bind(m), key = `${m.customProgramCacheKey()}:strips`;
  m.customProgramCacheKey = () => key;
  m.onBeforeCompile = (shader, renderer) => {
    stone(shader, renderer);
    shader.vertexShader = swap(swap(shader.vertexShader, '#include <common>', `#include <common>\n${VERTEX_PARS}`), '#include <fog_vertex>', VERTEX_END);
    let fs = swap(shader.fragmentShader, '#include <common>', `#include <common>\n${FRAGMENT_PARS}`);
    fs = swap(fs, 'void main() {', STRIPS);
    shader.fragmentShader = swap(fs, 'texture2D( map, pUv )', 'curtainMap( pUv )');
  };
  return m;
}

import * as THREE from 'three';
import { CONFIG } from '../../config';
import { DIRS, SIDE_UNIT, cellCenter } from '../../core/grid';
import type { Surfaces } from '../gfx/surfaces';
import { ivyReach as layoutReach, type IvyFace } from './pure/layout';
import { CAP_H, PLINTH_OUT, cardGeo } from './shapes';
import { CURTAIN_TRIM, stonePatch, type LayoutTexture } from './stone';

// The far ivy (stage 3 Task 9): a curtain on every ivied face, read from any distance, the approved mockup's M.ivyCurtain.
// It hangs from under the coping as far as the face's ivy drops (or, turned over, climbs from the foot as far as it
// climbs), one card a face: an instance of ivyGeo scaled (width, reach, 1), today's widths and slides (M10).
//
// - The mockup clothes a face with a curtain card every 0.3 m, each 0.5–0.7 m wide, the curtain texture once across it. One
//   card a face stretched over the face's 1.8–3.4 m would stretch the leaves to match and leave the mass a narrow band down
//   the middle (the texture is densest there). So the card is laid in strips in the shader, as the mockup lays its cards: a
//   face w wide has n = round(w / 0.3) − 1 strips a pitch w / (n + 1) apart (about 0.3 m), each two pitches wide (about
//   CURTAIN_STRIP), their middles a pitch apart from a pitch in: the first and last strips' outer edges are the card's own,
//   a straight line wherever the texture runs dense to its sides. Every point between is under two strips, as under two of
//   the mockup's cards. A strip wears the texture once across, flipped or not and toned by a hash, at its own phase down the
//   texture (so no two strips repeat in step: the same phase everywhere drew a lattice a pitch across), and is cut at its
//   own length, shorter toward the face's edges; whichever of the two is in front shows, the other where it is clear. So
//   the curtain hides as much of the wall as the mockup's ivy does, near and far (the mips thin and thicken a strip as they
//   would a card): under the coping its curtain cards, and down the face, where it runs to the reach, its curtain cards and
//   strands together (CURTAIN_SHARE), whose mass the near leaves carry only a share of below LEAF_TOP.
// - Down the card the texture repeats every CURTAIN_REPEAT m in its own row order (row 0 toward the hanging edge, each
//   strip at its phase; the curtain is painted seamless top to bottom), and the card is ragged over its last metre or so
//   (the stone's `curtain` option, CURTAIN_RAG deep). A climbing card is the same turned over, its ragged top shallower
//   (CURTAIN_RAG_UP), so it ends in a fringe, not in needles.
// - The seed a curtain's hashes take is a whole number from where it stands, rounded in the pixel: a float hashed after
//   interpolation is not the same in every pixel of a card, so a strip's flip or length would shimmer.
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
/**
 * ... times its share: least + (1 − least) · h^power of the reach, h its hash (0..1). Fitted so the curtain hides, 4 m band
 * by 4 m band down a face, what the mockup's whole ivy (its curtain cards and its strands) hides (curtainCoverage.ts).
 */
export const CURTAIN_SHARE = { least: 0.4, power: 0.4 } as const;
/** A strip's share of the reach for its hash `h` (0..1): see CURTAIN_SHARE. */
export function curtainShare(h: number): number {
  return CURTAIN_SHARE.least + (1 - CURTAIN_SHARE.least) * Math.pow(h, CURTAIN_SHARE.power);
}
/** How deep a curtain's foot is ragged, metres: hanging, and turned over to climb (a fringe at its top, not needles). */
export const CURTAIN_RAG = 1.6, CURTAIN_RAG_UP = 0.5;
/** A curtain's seed is a whole number below this. */
const CURTAIN_SEEDS = 1024;
/** A strip's tone, between these by its hash (the mockup's curtain cards' instance colours). */
const CURTAIN_TONE = [0.8, 1.05] as const;

const CURTAIN_CARD = 'mazeivycurtain';

/**
 * How far the ivy on `face` (cell · 4 + its side, N, E, S, W) drops from under the coping (`hanging`, IVY_DROP) or climbs
 * from the foot (IVY_CLIMB), in metres, on the run of `seed`: a hash of the face and the seed, no stream (M10). It is the
 * layout's ivyReach, which the near leaves hang to wherever they are drawn, so curtain and leaves agree. On a Yard face
 * (`yard`) it reaches further (YARD_IVY_DROP, YARD_IVY_CLIMB); the near kit fills no Yard cell, so no leaf has to agree there.
 * Not to be confused with pure/layout.ts's `ivyReach(seed, cell, side, hanging)`, which this wraps: here the face comes first.
 */
export function ivyReach(face: number, hanging: boolean, seed: number, yard = false): number {
  return layoutReach(seed, Math.floor(face / 4), DIRS[((face % 4) + 4) % 4], hanging, yard);
}

/** The curtain's card: cardGeo(true), 1 m wide, hanging 1 m from its top edge (v 0 there, the texture's row 0). */
export function ivyGeo(): THREE.BufferGeometry {
  return cardGeo(true);
}

/** Today's ivy patch width at scale 1 (render/maze.ts's, before look C): a curtain is that times its face's scale wide (M10). */
export const IVY_W = 2.6;
/** How far a hanging curtain stands off its face (under the coping), and a climbing one (clear of the plinth). */
export const HANG_OFF = 0.04, CLIMB_OFF = PLINTH_OUT + 0.03;
/** From a cell's middle to its wall's face. */
const FACE = (CONFIG.CELL - CONFIG.WALL_T) / 2;

/**
 * Stands `o` as the curtain on face `f` of the run of `seed`: an instance of ivyGeo, facing into the cell, `f.slide` along the
 * face from its middle, hung under the coping as far as the face drops, or turned over and climbing from the foot as far as
 * it climbs (ivyReach), IVY_W · `f.scale` wide (M10). Sets `o`'s position, rotation and scale; render/maze.ts and compose.ts
 * both place their curtains so.
 */
export function placeCurtain(f: IvyFace, seed: number, o: THREE.Object3D): void {
  const c = cellCenter(f.cell), [ux, uz] = SIDE_UNIT[f.side], alongX = f.side === 'N' || f.side === 'S';
  const out = FACE - (f.hanging ? HANG_OFF : CLIMB_OFF);
  o.position.set(c.x + ux * out + (alongX ? f.slide : 0), f.hanging ? CONFIG.WALL_H - CAP_H : 0, c.z + uz * out + (alongX ? 0 : f.slide));
  o.rotation.set(0, Math.atan2(-ux, -uz), f.hanging ? 0 : Math.PI); // facing into the cell; a climbing one turned over
  o.scale.set(IVY_W * f.scale, ivyReach(f.cell * 4 + DIRS.indexOf(f.side), f.hanging, seed, f.yard === true), 1);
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
varying float vCurtainRag;
const float CURTAIN_RAG = ${glf(CURTAIN_RAG)};
const float CURTAIN_RAG_UP = ${glf(CURTAIN_RAG_UP)};
${HASH3}`;

/**
 * After fog_vertex, beside the stone's: the card's width (the instance's x column), its seed (a whole number below
 * CURTAIN_SEEDS, from where it stands) and how deep its foot is ragged (shallower turned over: its y column points down).
 */
const VERTEX_END = `#include <fog_vertex>
{ // the curtain's width, as the stone takes its length; a whole-number seed from where it stands; its ragged foot's depth
  mat4 curtainM = modelMatrix;
  #ifdef USE_INSTANCING
  curtainM = modelMatrix * instanceMatrix;
  vCurtainW = length( instanceMatrix[ 0 ].xyz );
  #else
  vCurtainW = length( modelMatrix[ 0 ].xyz );
  #endif
  vCurtainSeed = floor( curtainHash3( curtainM[ 3 ].xyz ) * ${glf(CURTAIN_SEEDS)} );
  vCurtainRag = curtainM[ 1 ].y < 0.0 ? CURTAIN_RAG_UP : CURTAIN_RAG;
}`;

const FRAGMENT_PARS = 'varying float vCurtainW;\nvarying float vCurtainSeed;\nvarying float vCurtainRag;\nfloat curtainFringe = 0.0;';

/** The stone's own ragged foot (stone.ts's `curtain`), at the card's length: as deep as this card's. */
const CARD_RAG = `float rag = curtainFringe;
  diffuseColor.a *= 1.0 - smoothstep( len - 0.2 - rag * vCurtainRag, len - rag * vCurtainRag, down );`;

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
const float CURTAIN_LEAST = ${glf(CURTAIN_SHARE.least)};
const float CURTAIN_POWER = ${glf(CURTAIN_SHARE.power)};
float curtainHash( vec2 p ) {
  vec3 q = fract( vec3( p.xyx ) * 0.1031 );
  q += dot( q, q.yzx + 33.33 );
  return fract( ( q.x + q.y ) * q.z );
}
// Strip j of a layer (0 the first, 1 the second, a pitch over) at s: strip k = 2j + layer of the face's n, its middle
// pitch · (k + 1) from the card's left edge. Its texel, flipped across, at its own phase down the texture and toned, by its
// hash on the curtain's seed, cut at its own length with a ragged foot (rag, 0..1); clear past the face's first and
// last strips.
vec4 curtainStrip( float s, float layer, float n, float pitch, vec2 gx, vec2 gy, float down, float rag, float seed ) {
  float j = floor( s ), k = 2.0 * j + layer;
  if ( j < 0.0 || k > n - 0.5 ) return vec4( 0.0 );
  float u = s - j;
  if ( curtainHash( vec2( k, seed ) ) < 0.5 ) u = 1.0 - u;
  vec4 t = textureGrad( map, vec2( u, down / CURTAIN_COPY + curtainHash( vec2( k + 0.75, seed ) ) ), gx, gy );
  float halfW = 0.5 * vCurtainW, e = min( abs( pitch * ( k + 1.0 ) - halfW ) / halfW, 1.0 );
  float share = CURTAIN_LEAST + ( 1.0 - CURTAIN_LEAST ) * pow( curtainHash( vec2( k + 0.5, seed + 3.0 ) ), CURTAIN_POWER );
  float len = vCurtainLen * ( 1.0 - CURTAIN_TAPER * e * e ) * share;
  t.a *= 1.0 - smoothstep( len - 0.2 - rag * vCurtainRag, len - rag * vCurtainRag, down );
  t.rgb *= mix( ${glf(CURTAIN_TONE[0])}, ${glf(CURTAIN_TONE[1])}, curtainHash( vec2( k + 0.25, seed + 7.0 ) ) );
  return t;
}
vec4 curtainMap( vec2 uv ) {
  // The face's strips: n of them, two pitches wide (about CURTAIN_STRIP), their middles a pitch apart from a pitch in, so
  // the first and the last strips' outer edges are the card's.
  float w = max( vCurtainW, 0.01 ), n = max( 1.0, floor( 2.0 * w / CURTAIN_STRIP + 0.5 ) - 1.0 ), pitch = w / ( n + 1.0 );
  // the seed, a whole number in every pixel (rounded: the varying is interpolated), scaled for the hashes
  float seed = floor( vCurtainSeed + 0.5 ) * ( 97.0 / ${glf(CURTAIN_SEEDS)} );
  float down = uv.y * CURTAIN_COPY;
  vec2 c = vec2( uv.x * w / ( 2.0 * pitch ), uv.y ), gx = dFdx( c ), gy = dFdy( c );
  // The broad green channel breaks the fringe into clusters of a few
  // leaves. Retain some fine blue-channel noise for their individual tips.
  vec2 fall = vec2( uv.x * w * 0.72 + seed, down * 0.14 + 0.41 );
  vec4 coverA = texture2D( tDetail, fall );
  vec4 coverB = texture2D( tDetail, fall + vec2( 0.37, 0.28 ) );
  curtainFringe = 0.5 * ( coverA.g + coverB.g );
  float ragA = mix( coverA.g, coverA.b, 0.18 );
  float ragB = mix( coverB.g, coverB.b, 0.18 );
  vec4 a = curtainStrip( c.x, 0.0, n, pitch, gx, gy, down, ragA, seed );
  vec4 b = curtainStrip( c.x - 0.5, 1.0, n, pitch, gx, gy, down, ragB, seed );
  // Which of the two is in front: a hash of the pair. The one behind shows where the front one is clear.
  bool aFront = curtainHash( vec2( floor( c.x ) * 7.0 + floor( c.x - 0.5 ), seed + 5.0 ) ) < 0.5;
  vec4 f = aFront ? a : b, r = aFront ? b : a;
  vec3 leaf = ( f.a >= 0.5 || f.a >= r.a ? f : r ).rgb;
  // Warm new growth in the openings and cooler shade in dense clumps.
  // Use the footprint already filtered for the cut, without another read.
  float sunward = smoothstep( 0.16, 0.86, 0.65 * coverA.a + 0.35 * coverB.g );
  leaf *= mix( vec3( 0.63, 0.76, 0.91 ), vec3( 1.76, 1.49, 1.13 ), sunward );
  return vec4( leaf, max( a.a, b.a ) );
}
#endif
void main() {`;

/**
 * The roots' pulse (render/husk/glowLayer rootGlow) is the material's emissive, and a flat one: a curtain lit by it alone
 * was one green shape with no leaf in it, which players took for a missing texture (blind play, 2026-12-27). Here it goes
 * by the leaf's own light and shade.
 */
const LEAF_GLOW = `#include <emissivemap_fragment>
totalEmissiveRadiance *= min( 1.0, 5.0 * dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) );`;

/**
 * The curtain's material (`mazeivycurtain`, the mockup's M.ivyCurtain) on `s`'s sets and the run's `layout`: see the file's
 * head. Two calls give two materials of one program.
 */
export function ivyMaterial(s: Surfaces, layout: LayoutTexture): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    map: s.set(CURTAIN_CARD).map, alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.6, metalness: 0,
  });
  stonePatch(m, layout, { keep: true, curtain: CURTAIN_REPEAT }, s.set('mazenoise').map);
  const stone = m.onBeforeCompile.bind(m), key = `${m.customProgramCacheKey()}:strips:leafglow`;
  m.customProgramCacheKey = () => key;
  m.onBeforeCompile = (shader, renderer) => {
    stone(shader, renderer);
    shader.vertexShader = swap(swap(shader.vertexShader, '#include <common>', `#include <common>\n${VERTEX_PARS}`), '#include <fog_vertex>', VERTEX_END);
    let fs = swap(shader.fragmentShader, '#include <common>', `#include <common>\n${FRAGMENT_PARS}`);
    fs = swap(fs, CURTAIN_TRIM, CARD_RAG);
    fs = swap(fs, 'void main() {', STRIPS);
    fs = swap(fs, '#include <emissivemap_fragment>', LEAF_GLOW);
    shader.fragmentShader = swap(fs, 'texture2D( map, pUv )', 'curtainMap( pUv )');
  };
  return m;
}

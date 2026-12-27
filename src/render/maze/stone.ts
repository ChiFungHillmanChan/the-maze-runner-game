import * as THREE from 'three';
import '../gfx/lightSkip'; // before any shader is built: the point lights skip their lighting out of reach
import { CONFIG } from '../../config';
import { SECTORS } from '../../core/sectors';
import { makeAware, type Aware } from '../gfx/aware';
import { MAZE_SETS, WALL_COURSE, WALL_GRID } from '../gfx/paint/mazeSets';
import type { TexelSet } from '../gfx/paint/pbr';
import { setSpec } from '../gfx/paint/sets';
import type { GraphicsValues } from '../gfx/settings';
import { sessionSurfaces, type SurfaceSet, type Surfaces } from '../gfx/surfaces';
import { WIND, WIND_GLSL } from '../gfx/wind';
import { MISSING_RING } from '../ringLooks';
import type { Sky } from '../sky';
import { MazeLightField } from './lightField';
import { LAYOUT_GLSL, type MazeLayout } from './pure/layout';
import { SHADE_DAY, shadeOf, stoneTint, type Rgb, type Shade } from './pure/shade';
import { CAP_H, CAP_W, PLINTH_H, PLINTH_OUT } from './shapes';

// The maze's stone (stage 3 Task 7): one onBeforeCompile patch on three's MeshStandardMaterial, the approved mockup's
// `patch` (mockup-maze.html) brought into the game. It gives the walls, the floor and the rubble their relief (parallax on
// the sets' painted height), their weathering by height (rain streaks from the caps, rising damp and a salt line, moss low
// and in the joints, dirt banked on the flags against the walls), and the canyon's own light: the sky's share falls with
// depth below the wall tops, a bounce stands in for the walls' light, and a ground mist hangs in the corridors.
//
// - One program a kind of stone: its key is 'mz:' + its options, the same every time, and nothing per instance changes it.
//   Every uniform a program reads is held by reference: the session's CANYON, the run's layout map, the wind's time.
// - The relief, the canyon's light and the mist follow uniforms alone (Detail distance, the Sky, a scene's dark), so a
//   setting changed in play never compiles anything. On Low (Detail distance `near`) the relief's loop is skipped by a
//   uniform branch: the cheap path.
// - On polished settings a nearby pool follows a reflected ray through up to five cells of the light field. The
//   blocking mask changes with the maze. Wall paint is shared with the standing walls. No scene capture is needed.
// - Low (Detail distance `near`) draws no block tone and no cracks, for its frame-time budget, and keeps the far relief and
//   the weathering: one uniform, uFarDetail (0 on Low, 1 on Medium and High), gates both inside the one program, so it
//   changes by uniform alone and compiles nothing. Its derivatives (the cracks' fwidth, the relief's dFdx) run before it.
// - Part 7's far tone (the walls' blocks and patches over 5-20 m; Medium and High only) is keyed on the map's UV (the albedo's, after the
//   parallax) and the stone's own place (STONE_P), never on vWPos or the layout map, so a wall that moves carries it (M3).
//   Its texture read sits in the uFarDetail uniform branch (uniform control flow). Its blocks are the wall set's own courses (WALL_GRID, ported into GLSL as wallBlock), each keyed in its course's own
//   slid frame, so a block is one tone and a darker run ends at a joint; its hash has no sine.
// - Part 7's far relief needs no Detail-distance compile: it reuses the normal map's one read, bends the normal by its
//   height's screen slope beyond the parallax, and is Low's only relief.
// - Part 7's weathering grows bolder from afar (stoneFar) and on the Yard (stoneOpen), on the wall kinds only: near the
//   camera and off the Yard every term is today's number (look C), and the near-detail stones keep today's text.
// - Part 7's cracks are drawn from the layout map's cell byte (the seed's), so they come on walls that never move only (the
//   fixed walls, the exit's doorway, the plaques): a wall that moves leaves its cells behind (M3). A face the layout keeps
//   bare, and a top, has none; nor has Low (uFarDetail 0). They read no texture, and their one derivative is taken before
//   any branch.
// - It composes with fog first (gfx/fogFirst.ts): the fog chunks are never touched; the mist is mixed in linear light just
//   before `#include <tonemapping_fragment>`, where fog first then mixes the fog.
// - Static walls and the floor map their stone in world metres (the mockup's WORLD_UV), so courses run on from wall to wall;
//   a piece that moves takes its geometry's own UVs (metres, render/maze/shapes.ts) and its own height, so its stone rides
//   (M3). Every map is sampled at that one UV over its set's metres, here and nowhere else (F-6): three's texture transform
//   is not used. A cap's and a plinth's faces wear one whole course of the wall set (WALL_COURSE, M2).
// - It throws, naming it, when a piece of three's shader it replaces is not there: a three upgrade fails loudly, once.

// ---- the session's canyon ------------------------------------------------------------------------------------------

/** The Yard's moss: today's colour, held here alone (render/maze.ts kept a copy it never read until the stage 3 tidy). */
export const YARD_MOSS = 0x4f6340;

export interface Canyon {
  readonly uWallH: { value: number };
  readonly uVisMin: { value: number };
  readonly uBounce: { value: THREE.Color };
  readonly uDaylight: { value: number };
  readonly uSkyDir: { value: THREE.Vector3 };
  readonly uPolish: { value: number };
  readonly uWet: { value: number };
  /** x the mist's density a metre at the floor, y its scale height (metres); floor-relative, so z and w are unused. */
  readonly uMist: { value: THREE.Vector4 };
  readonly uMistColor: { value: THREE.Color };
  readonly uSheets: { value: number };
  readonly uSheetColor: { value: THREE.Color };
  /** A scene's dark (dimLights): the mist, the bounce and the sheets dim by it. */
  readonly uDim: { value: number };
  /** 1 where Detail distance draws the relief, 0 where it does not (`near`). */
  readonly uRelief: { value: number };
  /** The metres over which the relief fades out: from x to y. */
  readonly uReliefFade: { value: THREE.Vector2 };
  /**
   * The relief's cost at this Detail distance: x the most steps (looking along the face), y the fewest (looking straight
   * at it), z the halvings that refine the hit. The loops' bounds stay 40 and 6, so a change is a uniform, never a compile.
   */
  readonly uReliefSteps: { value: THREE.Vector3 };
  /**
   * The far relief (part 7), on the wall kinds: x the gain, y and z the metres its fade-in runs from and to, w the reference
   * distance (metres) where the gain is x.
   */
  readonly uFarRelief: { value: THREE.Vector4 };
  /** 1 where Detail distance draws the far look's block tone and cracks (`medium`, `far`), 0 where it does not (`near`, Low). */
  readonly uFarDetail: { value: number };
  /** The moss of the Yard (0), then of each zone (zone + 1), as the layout map's zone byte counts them. */
  readonly uMossZone: { value: THREE.Color[] };
}

const rgb = (c: THREE.Color, v: Readonly<Rgb>): THREE.Color => c.setRGB(v[0], v[1], v[2]); // linear in, linear held

/**
 * The far relief (part 7): the normal bent by the screen slope of the painted height, at `gain` where the camera is `ref`
 * metres off. A joint's height step a pixel shrinks as 1/distance, so the gain grows with it, by `distance / ref` held to
 * `lo`..`hi`.
 */
export const FAR_RELIEF = { gain: 1.6, ref: 30, lo: 0.3, hi: 3 } as const;

/**
 * The far look (part 7), on the wall kinds. Low (Detail `near`) draws no block tone and no cracks, for its frame-time budget
 * (uFarDetail 0); it keeps the weathering's bolder terms, and the far relief (FAR_RELIEF) at every level.
 * - The tone: how much a block's tone varies (`block`, of its hash), how far a darker course run takes the stone (`course`,
 *   over `courseShare` of its runs, each `courseRun` metres of the course's own blocks, joint to joint: a whole number of
 *   the wall set's copies), how many blocks are another stone (`swapShare`, by
 *   `swapTone`), the metres of the patch noise (`patch`) and how much its pale and dark patches move the tone.
 * - The weathering, bolder from afar (stoneFar: 0 nearer than `near` metres, 1 past `full`) and on the Yard (stoneOpen):
 *   the streaks run longer on the Yard (`streakLong`), and from afar or on the Yard there are `streakMore` of them; from
 *   afar they are darker (`streakDark`), and so are the grime under the caps (`grime`) and the damp (`damp`), with moss low
 *   down (`moss`).
 * - The cracks, on walls that never move: up to `cracks` a face, crack i there when its draw is under `crackShare[ i ]`;
 *   its top (metres up) within `crackTop`, its length within `crackLen`, its middle within ±`crackX` of the face's, its
 *   slant within ±`crackSlant` (metres a metre), and it wanders ±`crackWander` over `crackStep` metres. Its core is
 *   `crackW` half-wide at its middle and darkens the stone by `crackDark`; its halo, `crackHalo` wide, stains it by
 *   `crackStain` and takes moss by `crackMoss`.
 */
export const FAR = Object.freeze({
  block: 0.14, course: 0.1, courseShare: 0.15, courseRun: 12, swapShare: 0.05, swapTone: Object.freeze([1.14, 1.08, 0.97] as const),
  patch: 37, pale: 0.12, dark: 0.1,
  near: 12, full: 45, streakLong: 0.6, streakMore: 0.08, streakDark: 0.15, grime: 0.1, damp: 0.1, moss: 0.45,
  cracks: 3, crackShare: Object.freeze([0.75, 0.45, 0.2] as const), crackTop: Object.freeze([10, 29] as const),
  crackLen: Object.freeze([5, 15] as const), crackX: 1.2, crackSlant: 0.12, crackWander: 0.18, crackStep: 1.4, crackW: 0.012,
  crackHalo: 0.12, crackDark: 0.75, crackStain: 0.25, crackMoss: 0.6,
});

/** One object for the session: every stone material holds these uniforms by reference. They start at the afternoon's. */
export const CANYON: Canyon = Object.freeze({
  uWallH: { value: CONFIG.WALL_H },
  uVisMin: { value: SHADE_DAY.visMin },
  uBounce: { value: rgb(new THREE.Color(), SHADE_DAY.bounce) },
  uDaylight: { value: 1 },
  uSkyDir: { value: new THREE.Vector3(0, 1, 0) },
  uPolish: { value: 0 },
  uWet: { value: SHADE_DAY.wet },
  uMist: { value: new THREE.Vector4(SHADE_DAY.mist, SHADE_DAY.mistHeight, 0, 0) },
  uMistColor: { value: rgb(new THREE.Color(), SHADE_DAY.mistColor) },
  uSheets: { value: SHADE_DAY.sheets },
  uSheetColor: { value: rgb(new THREE.Color(), SHADE_DAY.sheetColor) },
  uDim: { value: 1 },
  uRelief: { value: 1 },
  uReliefFade: { value: new THREE.Vector2(7, 14) },
  uReliefSteps: { value: new THREE.Vector3(40, 8, 6) },
  uFarRelief: { value: new THREE.Vector4(FAR_RELIEF.gain, 7, 14, FAR_RELIEF.ref) },
  uFarDetail: { value: 1 },
  uMossZone: { value: [YARD_MOSS, ...SECTORS.map((s) => s.mossColor)].map((hex) => new THREE.Color(hex)) },
});

/** A scene's dark: the share of the canyon's mist, bounce and sheets left (1 none dimmed). */
export function setCanyonDim(k: number): void {
  CANYON.uDim.value = k;
}

/**
 * The relief at each Detail distance: on or off, where it fades (§6.1: `medium` to 10 m from 5, `far` to 14 from 7), and
 * its steps and halvings (I2: Medium's bounded below High's; `near`, Low's, draws none). `far` is the mockup's 40/8/6.
 * `far` (the field) is where the far relief fades in, from and to (metres): over the parallax's fade-out, and on Low, which
 * has no parallax, from 3 m. `on` is also uFarDetail (part 7): Low (`near`) draws no block tone and no cracks, for its
 * frame-time budget, and keeps the far relief and the weathering; Medium and High draw all of them.
 */
const RELIEF: Readonly<Record<GraphicsValues['detail'], {
  on: number; from: number; to: number; steps: readonly [number, number, number]; far: readonly [number, number];
}>> = {
  near: { on: 0, from: 5, to: 10, steps: [0, 0, 0], far: [3, 8] },
  medium: { on: 1, from: 5, to: 10, steps: [16, 4, 3], far: [5, 10] },
  far: { on: 1, from: 7, to: 14, steps: [40, 8, 6], far: [7, 14] },
};

/** Written by the sky, read into CANYON: made once, with plain arrays (shadeOf writes into them). */
const SHADE: Shade = { visMin: 0, bounce: [0, 0, 0], wet: 0, mist: 0, mistHeight: 0, mistColor: [0, 0, 0], sheets: 0, sheetColor: [0, 0, 0] };

/** What the canyon hears: the sky through shadeOf, and Detail distance. Neither makes an object. */
const HEARS: Aware = {
  sky(s: Sky): void {
    shadeOf(s, SHADE);
    CANYON.uVisMin.value = SHADE.visMin;
    CANYON.uDaylight.value = s.isMoon ? 0 : (1 - s.night) * Math.min(1, Math.max(0, s.sunDir.y * 3));
    CANYON.uSkyDir.value.copy(s.sunDir);
    CANYON.uWet.value = SHADE.wet;
    CANYON.uSheets.value = SHADE.sheets;
    rgb(CANYON.uBounce.value, SHADE.bounce);
    CANYON.uMist.value.set(SHADE.mist, SHADE.mistHeight, 0, 0);
    rgb(CANYON.uMistColor.value, SHADE.mistColor);
    rgb(CANYON.uSheetColor.value, SHADE.sheetColor);
  },
  graphics(v: Readonly<GraphicsValues>): void {
    const r = RELIEF[v.detail];
    CANYON.uRelief.value = r.on;
    CANYON.uReliefFade.value.set(r.from, r.to);
    CANYON.uReliefSteps.value.set(r.steps[0], r.steps[1], r.steps[2]);
    CANYON.uFarRelief.value.set(FAR_RELIEF.gain, r.far[0], r.far[1], FAR_RELIEF.ref);
    CANYON.uFarDetail.value = r.on;
    CANYON.uPolish.value = v.detail === 'far' && v.fx === 'high' ? (v.shadows === 'ultra' ? 2 : 1) : 0;
  },
};

/** The name of the child that carries the canyon's Aware. */
const CANYON_NODE = 'canyon';

/**
 * Makes the canyon follow what `o`'s scene hears: the sky (shadeOf, into CANYON) and the graphics values (the relief).
 * One Aware an object is stage 2's contract, so it is a child of `o`, named 'canyon', that hears (F-4): what `o` hears
 * itself is kept. Twice on one object adds it once. Returns `o`.
 */
export function canyonAware<T extends THREE.Object3D>(o: T): T {
  for (const c of o.children) if (c.name === CANYON_NODE && c.userData.aware === HEARS) return o;
  const node = new THREE.Object3D();
  node.name = CANYON_NODE;
  o.add(makeAware(node, HEARS));
  return o;
}

// ---- the layout map ------------------------------------------------------------------------------------------------

export interface LayoutTexture {
  readonly light: MazeLightField;
  readonly tLayout: { value: THREE.DataTexture };
  readonly uLayoutN: { value: number };
  /** Frees the map (once). */
  dispose(): void;
}

/**
 * The run's layout map as a texture, as LAYOUT_GLSL reads it: n wide and 2n high, RGBA bytes, nearest, no mipmaps, the
 * cells' rows (row z, column x) over the ivy's. Written at build from the layout's bytes (ruling M7); the bytes are kept,
 * so a restored context uploads it again.
 */
export function layoutTexture(l: MazeLayout): LayoutTexture {
  const light = new MazeLightField();
  const n = l.n, data = new Uint8Array(n * n * 8);
  data.set(l.cells, 0);
  data.set(l.ivy, n * n * 4);
  // The look page never steps the maze. Supply its fixed sides until a run reports the live ones.
  for (let c = 0; c < n * n; c++) light.grid.mask[c] = l.cells[c * 4] & 15;
  const tex = new THREE.DataTexture(data, n, 2 * n, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.flipY = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  let freed = false;
  return {
    light, tLayout: { value: tex },
    uLayoutN: { value: n },
    dispose() {
      if (freed) return;
      freed = true;
      light.dispose();
      tex.dispose();
    },
  };
}

// ---- the patch -----------------------------------------------------------------------------------------------------

/**
 * tile: the metres one copy of the material's set covers; with it the stone is mapped in metres (the world's, or with
 * `ride` the geometry's), else the geometry's UVs are taken as they are (rubble, cards). ride: the piece's own UVs and
 * height (it moves). weather: how the stone weathers ('none' for leaves and blades: the canyon's light only). relief: the
 * parallax depth in UV units (the set's depth over its metres). wind: how far grass bends (needs `aT`). keep: both sides
 * lit as the front (cards), and no terminator. curtain: an ivy curtain repeating every that many metres down, ragged at
 * its foot. rough: the roughness of wet stone and of moss.
 */
export interface StoneOpts {
  tile?: number; scaled?: number; ride?: true; weather?: 'wall' | 'floor' | 'rubble' | 'none'; relief?: number;
  wind?: number; keep?: true; curtain?: number; rough?: readonly [number, number];
}

/**
 * rockGeo's UVs a unit of the unit rock (shapes.ts: each face box-projected, `u · 0.45`). A rock's material takes them to
 * metres by its scale (`scaled`), so its stone is at the set's metres whatever the rock's size.
 */
export const ROCK_UV = 0.45;

/** A GLSL float literal. */
const glf = (v: number): string => (Number.isInteger(v) ? `${v}.0` : String(v));

/** `src` with its first `needle` replaced by `by`; throws, naming it, when the needle is not there. */
function swap(src: string, needle: string, by: string): string {
  const at = src.indexOf(needle);
  if (at < 0) throw new Error(`stone: no ${needle} in the shader (three r${THREE.REVISION}); the stone's patch cannot be applied`);
  return src.slice(0, at) + by + src.slice(at + needle.length);
}

/** three's chunk `name`, with every `needle` replaced by `by`; throws when it holds none. */
function chunkWith(name: string, needle: string, by: string): string {
  const chunk = (THREE.ShaderChunk as unknown as Record<string, string>)[name];
  if (!chunk?.includes(needle)) throw new Error(`stone: three's ${name} has no '${needle}' (three r${THREE.REVISION}); the stone's patch cannot be applied`);
  return chunk.replaceAll(needle, by);
}

/** The middle of the wall set's whole course a cap or a plinth wears, and how much of it a face may span (1 cm in from its joints). */
const COURSE_MARGIN = 0.01;
const COURSE_MID = (WALL_COURSE.lo + WALL_COURSE.hi) / 2;
const COURSE_SPAN = WALL_COURSE.hi - WALL_COURSE.lo - 2 * COURSE_MARGIN;
/** How far a plinth stands back behind a bare face: its whole step and 5 mm more (F-8). */
const PLINTH_BACK = PLINTH_OUT + 0.005;

/** What a kind of stone needs, from its options. */
interface Kind {
  world: boolean; ride: boolean; parts: boolean; bare: boolean; relief: number; weather: NonNullable<StoneOpts['weather']>;
}

const kindOf = (o: StoneOpts): Kind => {
  const weather = o.weather ?? 'none', mapped = o.tile !== undefined, relief = o.relief ?? 0;
  // A wall's parts (aPart: its cap and plinth) are the wall set's: mapped, weathered as a wall, in relief. Chunky stones are not.
  // A scaled piece (a rock) keeps its own UVs, taken to metres by its scale; a riding one its own UVs at its own scale.
  const world = mapped && !o.ride && !o.scaled, parts = mapped && weather === 'wall' && relief > 0;
  return { world, ride: !!o.ride, parts, bare: parts && world, relief, weather };
};

// The vertex shader.

function vertexPars(o: StoneOpts, k: Kind): string {
  return [
    'varying vec3 vWPos;',
    'varying vec3 vWNrm;',
    k.ride ? 'varying vec3 vSP;\nvarying vec3 vSN;' : '',
    k.relief > 0 ? 'varying vec3 vSTan;\nvarying vec3 vSBit;' : '',
    o.curtain ? 'varying float vCurtainLen;' : '',
    'uniform float uWallH;',
    `const float STONE_TILE = ${glf(o.tile ?? 1)};`,
    o.scaled ? `const float STONE_SCALED = ${glf(o.scaled)};` : '',
    k.parts ? [
      'attribute float aPart;',
      `const float STONE_COURSE_MID = ${COURSE_MID.toFixed(6)};`,
      `const float STONE_COURSE_SPAN = ${COURSE_SPAN.toFixed(6)};`,
      `const float STONE_CAP_H = ${glf(CAP_H)};`,
      `const float STONE_CAP_W = ${glf(CAP_W)};`,
      `const float STONE_PLINTH_H = ${glf(PLINTH_H)};`,
      `const float STONE_PLINTH_W = ${glf(CONFIG.WALL_T + 2 * PLINTH_OUT)};`,
    ].join('\n') : '',
    k.bare ? BARE_PARS : '',
    o.wind ? `attribute float aT;\nuniform float uTime;\n${WIND_GLSL}\nconst float STONE_WIND = ${o.wind.toFixed(3)};` : '',
  ].filter(Boolean).join('\n');
}

/** A fixed wall's pars for the plinth's pull (after its parts' `aPart`): how far it stands back, and the layout. */
const BARE_PARS = `const float STONE_PLINTH_BACK = ${glf(PLINTH_BACK)};\n${LAYOUT_GLSL}`;

/** After begin_vertex, on a fixed wall: its plinth stands back behind a face the layout keeps bare (F-8). */
const PULL = `if ( aPart > 1.5 ) { // a plinth: behind a face the layout keeps bare (a page, a hide spot, the exit, a lock), it stands back
  mat4 bareM = modelMatrix;
  #ifdef USE_INSTANCING
  bareM = modelMatrix * instanceMatrix;
  #endif
  float side = transformed.z >= 0.0 ? 1.0 : - 1.0;
  vec3 face = normalize( mat3( bareM ) * vec3( 0.0, 0.0, side ) );
  // The cell this long face looks into, a metre out from the wall's middle, and the side of it the wall stands on.
  float red = layoutRed( layoutGrid( bareM[ 3 ].xz + face.xz * ( LAYOUT_CELL * 0.25 ) ) );
  float bit = abs( face.x ) > abs( face.z ) ? ( face.x > 0.0 ? LAYOUT_WALL_W : LAYOUT_WALL_E ) : ( face.z > 0.0 ? LAYOUT_WALL_N : LAYOUT_WALL_S );
  if ( layoutHas( red, bit * 16.0 ) > 0.5 ) transformed.z -= side * STONE_PLINTH_BACK;
}`;

/** After begin_vertex: the grass bends in the wind; a fixed wall's plinth stands back behind a face kept bare (F-8). */
function vertexBegin(o: StoneOpts, k: Kind): string {
  const out = ['#include <begin_vertex>'];
  if (o.wind) out.push(`{ // the mockup's wind: the blade bends more toward its tip (aT), the instance's place sets the gust
  mat4 windM = modelMatrix;
  #ifdef USE_INSTANCING
  windM = modelMatrix * instanceMatrix;
  #endif
  vec3 ip = vec3( windM[ 3 ][ 0 ], 0.0, windM[ 3 ][ 2 ] );
  vec3 wl = transpose( mat3( windM ) ) * vec3( 1.0, 0.0, 0.35 );
  transformed.xz += wl.xz * ( windAt( ip ) * aT * aT * STONE_WIND );
}`);
  if (k.bare) out.push(PULL);
  return out.join('\n');
}

/** After fog_vertex: the world (and the piece's own) position and normal, the stone's UVs, the relief's frame, the curtain. */
function vertexEnd(o: StoneOpts, k: Kind): string {
  const uv = k.world
    ? `vec3 an = abs( vWNrm );
  vec2 sUv = an.y > max( an.x, an.z ) ? vec2( vWPos.x, - vWPos.z )
    : ( an.x > an.z ? vec2( - sign( vWNrm.x ) * vWPos.z, vWPos.y ) : vec2( sign( vWNrm.z ) * vWPos.x, vWPos.y ) );`
    : o.scaled
      // the piece's mean scale (its determinant's cube root) takes its UVs to metres; a mirrored one is as large
      ? 'vec2 sUv = uv * pow( abs( determinant( mat3( stoneM ) ) ), 1.0 / 3.0 ) / STONE_SCALED;'
      : 'vec2 sUv = uv;';
  const parts = k.parts ? `
  if ( aPart > 0.5 ) { // a cap (1) or a plinth (2): one whole course of the wall set, its middle at the part's middle (M2)
    if ( abs( objectNormal.y ) > 0.5 ) { // a top or an underside: along the wall, and across it into the course
      float w = aPart < 1.5 ? STONE_CAP_W : STONE_PLINTH_W;
      sUv = vec2( ${k.world ? 'dot( vWPos, normalize( mat3( stoneM )[ 0 ] ) )' : 'transformed.x'}, STONE_COURSE_MID + transformed.z * min( 1.0, STONE_COURSE_SPAN / w ) );
    } else {
      sUv.y = STONE_COURSE_MID + transformed.y - ( aPart < 1.5 ? uWallH - STONE_CAP_H * 0.5 : STONE_PLINTH_H * 0.5 );
    }
  }` : '';
  const frame = k.relief > 0 ? `
  { // the directions of +u and +v on the face, in the world: the relief steps along them
    vec3 tT, tB;
    ${k.world ? `if ( an.y > max( an.x, an.z ) ) { tT = vec3( 1.0, 0.0, 0.0 ); tB = vec3( 0.0, 0.0, - 1.0 ); }
    else if ( an.x > an.z ) { tT = vec3( 0.0, 0.0, - sign( vWNrm.x ) ); tB = vec3( 0.0, 1.0, 0.0 ); }
    else { tT = vec3( sign( vWNrm.z ), 0.0, 0.0 ); tB = vec3( 0.0, 1.0, 0.0 ); }`
    : `vec3 on = abs( objectNormal );
    tT = normalize( mat3( stoneM ) * ( on.x > 0.5 ? vec3( 0.0, 0.0, 1.0 ) : vec3( 1.0, 0.0, 0.0 ) ) );
    tB = normalize( mat3( stoneM ) * ( on.y > 0.5 ? vec3( 0.0, 0.0, 1.0 ) : vec3( 0.0, 1.0, 0.0 ) ) );`}
    ${k.parts ? 'if ( aPart > 0.5 && abs( objectNormal.y ) > 0.5 ) { tT = normalize( mat3( stoneM )[ 0 ] ); tB = normalize( mat3( stoneM )[ 2 ] ); }' : ''}
    vSTan = tT; vSBit = tB;
  }` : '';
  const curtain = o.curtain ? `
  #ifdef USE_INSTANCING
  vCurtainLen = length( instanceMatrix[ 1 ].xyz );
  #else
  vCurtainLen = length( modelMatrix[ 1 ].xyz );
  #endif
  #ifdef USE_MAP
  vMapUv.y = vMapUv.y * vCurtainLen / ${glf(o.curtain)};
  #endif` : '';
  return `#include <fog_vertex>
{ // the stone
  mat4 stoneM = modelMatrix;
  #ifdef USE_INSTANCING
  stoneM = modelMatrix * instanceMatrix;
  #endif
  vWPos = ( stoneM * vec4( transformed, 1.0 ) ).xyz;
  vWNrm = normalize( transpose( mat3( viewMatrix ) ) * transformedNormal );
  ${k.ride ? 'vSP = transformed;\n  vSN = objectNormal;' : ''}
  ${uv}${parts}
  sUv /= STONE_TILE;
  #ifdef USE_MAP
  vMapUv = sUv;
  #endif
  #ifdef USE_NORMALMAP
  vNormalMapUv = sUv;
  #endif
  #ifdef USE_ROUGHNESSMAP
  vRoughnessMapUv = sUv;
  #endif
  #ifdef USE_AOMAP
  vAoMapUv = sUv;
  #endif${frame}${curtain}
}`;
}

function patchVertex(src: string, o: StoneOpts, k: Kind): string {
  let vs = swap(src, '#include <common>', `#include <common>\n${vertexPars(o, k)}`);
  if (o.wind || k.bare) vs = swap(vs, '#include <begin_vertex>', vertexBegin(o, k));
  return swap(vs, '#include <fog_vertex>', vertexEnd(o, k));
}

// The fragment shader.

/**
 * The wall kinds' tone, after the weathering's first `col`: a block's, a course run's, a swapped block's and a patch's
 * (not on Low: see FAR_TONE_GLSL).
 */
const WALL_COL = 'vec3 col = diffuseColor.rgb * ( 0.8 + 0.4 * dC.a );';
/** The wall weathering's last moss line: the bolder moss and the cracks' go in before it. */
const MOSS_CLAMP = 'm = clamp( m, 0.0, 1.0 );';
// Low (Detail `near`) skips the whole block by the uniform uFarDetail, for its frame-time budget. Its texture2D( tDetail, ... )
// read (dF) is inside that branch, which is uniform control flow (every pixel takes the same side), so it is safe.
const FAR_TONE_GLSL = `if ( uFarDetail > 0.5 ) { // far tone (part 7): the wall set's own blocks, at the albedo's UV and the stone's own place (a riding wall carries it)
  vec4 blk = wallBlock( pUv ); // pUv: the map's UV after the parallax, so a joint's sunken side keeps its own block's tone
  float plane = floor( dot( STONE_P, Nw ) + 0.5 ); // parts a fixed wall's two sides; a riding piece's (0.3 m either side of its own middle) both round to 0
  float hB = stoneHash( vec4( blk.zw, blk.x * 8.0 + blk.y, plane ) );
  // a course's darker runs: FAR_COURSE_RUN metres of its own slid copies (blk.z), so a run starts and ends at a joint
  float hC = stoneHash( vec4( blk.w, blk.x, floor( blk.z / ( FAR_COURSE_RUN / WALL_M ) ), plane + 0.5 ) );
  col *= 1.0 + FAR_BLOCK * ( hB - 0.5 );
  col *= 1.0 - FAR_COURSE * step( 1.0 - FAR_COURSE_SHARE, hC );
  col = mix( col, col * FAR_SWAP_TONE, step( 1.0 - FAR_SWAP_SHARE, fract( hB * 61.7 ) ) );
  vec4 dF = texture2D( tDetail, q / FAR_PATCH + vec2( 0.17, 0.53 ) );
  col *= 1.0 + FAR_PALE * smoothstep( 0.55, 0.75, dF.a ) - FAR_DARK * smoothstep( 0.55, 0.75, dF.g );
} // far tone end`;

/** The mockup's weathering, by kind; `STONE_P` and `STONE_N` are the stone's own position and normal (the piece's, riding). */
const WEATHER: Readonly<Record<Kind['weather'], string>> = {
  // Walls and dressed stone: streaks from the caps, grime under them, rising damp with a salt line, moss low and in joints.
  wall: `{
  float y = STONE_P.y; vec3 Nw = normalize( STONE_N ); float up = Nw.y;
  float along = abs( Nw.x ) > abs( Nw.z ) ? STONE_P.z : STONE_P.x;
  float mask = 1.0;
  float grain = 0.5;
  #ifdef USE_MAP
  mask = sampledDiffuseColor.a;
  grain = clamp( 0.5 + 4.0 * ( sampledDiffuseColor.g - 0.285 ), 0.0, 1.0 );
  #endif
  vec2 q = up > 0.5 ? STONE_P.xz : vec2( along, y );
  // Offset opposite faces so the two sides of a passage don't share a waterline.
  vec4 dB = texture2D( tDetail, q / 5.3 + vec2( 0.37, 0.11 ) + Nw.xz * 0.31 );
  vec4 dC = texture2D( tDetail, q / 21.0 + vec2( 0.61, 0.23 ) );
  float t = clamp( y / uWallH, 0.0, 1.0 );
  vec3 col = diffuseColor.rgb * ( 0.8 + 0.4 * dC.a );
  float sCol = texture2D( tDetail, vec2( along / 11.0, 0.5 ) ).b;
  float sLen = mix( 5.0, 40.0, sCol * sCol );
  float sN = texture2D( tDetail, vec2( along / 9.0, y / 38.0 ) ).r;
  float side = 1.0 - max( up, 0.0 );
  float streak = smoothstep( 0.5, 0.72, sN ) * exp( - max( uWallH - y, 0.0 ) / sLen ) * side;
  col *= 1.0 - 0.5 * streak;
  col = mix( col, col * vec3( 0.93, 0.97, 0.88 ), streak );
  float lime = smoothstep( 0.8, 0.92, sN ) * smoothstep( 0.55, 0.8, sCol ) * exp( - max( uWallH - y, 0.0 ) / 5.0 ) * side;
  col = mix( col, vec3( 0.6, 0.58, 0.53 ) * stoneTintC, lime * 0.4 );
  col *= 1.0 - 0.32 * smoothstep( uWallH - 2.8, uWallH - 0.25, y ) * side;
  float tide = 0.8 + 1.9 * dB.g + 0.5 * dC.r;
  float damp = 1.0 - smoothstep( tide - 0.55, tide + 0.12, y );
  col *= mix( 1.0, 0.52, damp );
  col = mix( col, col * vec3( 0.82, 0.95, 0.7 ), damp * 0.55 );
  float salt = ( y - tide - 0.06 ) / 0.1;
  col = mix( col, vec3( 0.55, 0.53, 0.48 ) * stoneTintC, exp( - salt * salt ) * 0.28 * dB.b * side );
  float m = ( 1.0 - smoothstep( 0.0, 0.35 + 1.3 * dB.g, y ) ) * smoothstep( 0.42, 0.66, dB.g + 0.12 * dB.b );
  m += ( 1.0 - mask ) * ( 1.0 - smoothstep( 0.2, 1.5 + 5.0 * dB.g, y ) );
  m += max( up, 0.0 ) * smoothstep( 0.45, 0.72, dB.g ) * 0.85;
  m = clamp( m, 0.0, 1.0 );
  // Break up the tide line into damp cushions, with dry tips and patches of exposed stone.
  // Both scales are already sampled in the wall's own coordinates, including on sliding pieces.
  float growth = smoothstep( 0.36, 0.66, dB.b * 0.5 + dB.r * 0.16 + grain * 0.34 );
  float fringe = damp * side * smoothstep( 0.38, 0.62, dB.g ) * growth;
  m = max( m * ( 0.52 + 0.48 * growth ), fringe * 0.53 );
  #ifdef USE_COLOR_ALPHA
    // Hardware and stone share one opaque gate mesh. The fourth paint channel
    // controls how much moss can hold on a smooth iron edge.
    m *= vColor.a;
  #endif
  vec3 mc = stoneMoss * mix( 0.48, 1.36, growth ) * mix( vec3( 1.0 ), vec3( 1.22, 1.08, 0.64 ), dC.g );
  col = mix( col, mc, m );
  diffuseColor.rgb = col;
  mossAmt = m;
  wetAmt = clamp( damp * 0.85 + uWet * ( 0.25 + 0.6 * streak ), 0.0, 1.0 ) * ( 1.0 - 0.5 * m );
  skyVis = mix( uVisMin, 1.0, pow( t, 0.7 ) );
  skyVis = mix( skyVis, 1.0, max( up, 0.0 ) * smoothstep( uWallH - 1.0, uWallH, y ) );
}`,
  // Flagstones: dirt banked against the walls, a damp drip line under the caps' overhang, a worn track down the middle.
  floor: `{
  vec2 q = vWPos.xz;
  float mask = 1.0;
  #ifdef USE_MAP
  mask = sampledDiffuseColor.a;
  #endif
  vec4 dB = texture2D( tDetail, q / 5.3 + vec2( 0.37, 0.11 ) );
  vec4 dC = texture2D( tDetail, q / 17.0 + vec2( 0.61, 0.23 ) );
  float dW = wallDist( q, stoneCell );
  // A thin dark seam where stone meets the flags. The broader penumbra
  // fades out over the first few courses of paving.
  floorShelter = 0.32 * ( 1.0 - smoothstep( 0.04, 0.66, dW ) )
    + 0.27 * ( 1.0 - smoothstep( 0.04, 0.16, dW ) );
  floorShelter *= uWallFoot;
  vec2 local = q - cameraPosition.xz;
  float nearEye = 1.0 - smoothstep( 9.0, 15.2, dot( local, local ) );
  if ( nearEye > 0.0 && uPavingPatch.z > 0.0 ) {
    vec2 uv = (q - uPavingPatch.xy) * uPavingPatch.z + 0.5;
    groundContact = nearEye * textureLod( tPavingContacts, uv, 0.0 ).r;
  }
  vec3 col = diffuseColor.rgb * ( 0.82 + 0.36 * dC.a );
  float edge = 1.0 - smoothstep( 0.0, 0.4 + 0.55 * dB.g, dW );
  float dripX = ( dW - 0.12 ) / 0.07;
  float drip = exp( - dripX * dripX );
  float centre = smoothstep( 0.9, 1.5, dW );
  col = mix( col, vec3( 0.15, 0.12, 0.09 ) * stoneTintC * ( 0.75 + 0.5 * dB.b ), edge * 0.6 );
  col *= 1.0 + 0.07 * centre;
  float m = ( 1.0 - mask ) * clamp( edge * 1.3 + 0.4 * smoothstep( 0.52, 0.7, dB.g ), 0.0, 1.0 );
  m += edge * smoothstep( 0.42, 0.62, dB.g ) * 0.85;
  m = clamp( m, 0.0, 1.0 );
  col = mix( col, stoneMoss * mix( 0.45, 1.2, dB.b ), m * 0.92 );
  float damp = clamp( edge * 0.85 + drip * 0.6, 0.0, 1.0 );
  // Water gathers at the drip line and drains off the centre. Keep a darker band
  // of absorbed water around each film. Porous joints and moss break up the shine.
  float pool = 0.33 * dC.g + 0.33 * dB.g + 0.18 * dB.b + 0.16 * dB.a + 0.045 * drip - 0.025 * centre;
  float clear = mask * (1.0 - m);
  clear *= 1.0 - groundContact;
  filmCoverage = smoothstep(0.475, 0.505, pool) * clear;
  float puddle = smoothstep(0.425, 0.49, pool) * clear;
  col *= mix( 1.0, 0.62, max( damp, puddle ) );
  diffuseColor.rgb = col;
  mossAmt = m;
  wetAmt = clamp( damp * 0.75 + uWet * 0.3 + puddle * 1.2, 0.0, 1.0 ) * ( 1.0 - 0.6 * m );
  skyVis = uVisMin * mix( 0.65, 1.0, smoothstep( 0.0, 1.0, dW ) );
}`,
  // Fallen stone on the floor: damp and dirty, moss only in a few top patches.
  rubble: `{
  float y = vWPos.y; vec3 Nw = normalize( vWNrm ); float up = Nw.y;
  vec4 dB = texture2D( tDetail, vWPos.xz / 1.7 + vec2( 0.37, 0.11 ) + Nw.xy * 0.3 );
  vec3 col = diffuseColor.rgb * ( 0.62 + 0.26 * dB.a );
  col *= mix( 0.55, 1.0, smoothstep( 0.0, 0.16, y ) );
  col = mix( col, vec3( 0.16, 0.13, 0.1 ) * stoneTintC, ( 1.0 - smoothstep( 0.0, 0.07, y ) ) * 0.55 );
  col = mix( col, col * vec3( 0.85, 0.9, 0.75 ), smoothstep( 0.45, 0.7, dB.g ) * 0.6 );
  float m = max( up, 0.0 ) * smoothstep( 0.55, 0.75, dB.g ) * 0.8;
  col = mix( col, stoneMoss * mix( 0.6, 1.2, dB.b ), m );
  diffuseColor.rgb = col; mossAmt = m; wetAmt = uWet * 0.5;
  skyVis = uVisMin;
}`,
  // Leaves, blades and stems: only the canyon's sky term.
  none: 'skyVis = mix( uVisMin, 1.0, pow( clamp( vWPos.y / uWallH, 0.0, 1.0 ), 0.7 ) );',
};

/**
 * The wall kinds' bolder weathering (part 7): each of today's lines, and what it becomes. Every added term is a FAR number
 * times stoneFar, stoneOpen or the larger, so near the camera and off the Yard each is today's number (look C).
 */
const FAR_WEATHER: readonly (readonly [string, string])[] = [
  ['float sLen = mix( 5.0, 40.0, sCol * sCol );', 'float sLen = mix( 5.0, 40.0, sCol * sCol ) * ( 1.0 + FAR_STREAK_LONG * stoneOpen );'],
  ['float streak = smoothstep( 0.5, 0.72, sN ) * exp( - max( uWallH - y, 0.0 ) / sLen ) * side;',
    'float more = FAR_STREAK_MORE * max( stoneOpen, stoneFar );\n  float streak = smoothstep( 0.5 - more, 0.72 - more, sN ) * exp( - max( uWallH - y, 0.0 ) / sLen ) * side;'],
  ['col *= 1.0 - 0.5 * streak;', 'col *= 1.0 - ( 0.5 + FAR_STREAK_DARK * stoneFar ) * streak;'],
  ['col *= 1.0 - 0.32 * smoothstep( uWallH - 2.8, uWallH - 0.25, y ) * side;',
    'col *= 1.0 - ( 0.32 + FAR_GRIME * stoneFar ) * smoothstep( uWallH - 2.8, uWallH - 0.25, y ) * side;'],
  ['col *= mix( 1.0, 0.52, damp );', 'col *= mix( 1.0, 0.52 - FAR_DAMP * stoneFar, damp );'],
  [MOSS_CLAMP, `m += FAR_MOSS * stoneFar * ( 1.0 - smoothstep( 0.2, 1.2 + 1.5 * dB.g, y ) ) * smoothstep( 0.35, 0.6, dB.g );\n  ${MOSS_CLAMP}`],
];

/** The cracks in the weathering (part 7), on walls that never move: the pixel's width along the face, first of all. */
const WALL_TOP = 'float y = STONE_P.y; vec3 Nw = normalize( STONE_N ); float up = Nw.y;';
const CRACK_FW = 'float crackFw = max( fwidth( abs( Nw.z ) > abs( Nw.x ) ? vWPos.x : vWPos.z ), 1e-4 ); // in uniform flow, before any branch';
/**
 * Right after the far tone: the crack darkens the stone, its halo stains it. Low (uFarDetail 0) draws none: the halo stays 0,
 * so the crack moss line adds nothing, and crackFw (CRACK_FW), taken before any branch, is unused there.
 */
const CRACK_COL = `float crackHalo = 0.0; float crack = uFarDetail > 0.5 ? stoneCrack( vWPos, Nw, crackFw, crackHalo ) : 0.0;
  col *= 1.0 - FAR_CRACK_DARK * crack;
  col *= 1.0 - FAR_CRACK_STAIN * crackHalo;`;
/** And moss takes the halo where the stone is mossy already. */
const CRACK_MOSS = 'm += FAR_CRACK_MOSS * crackHalo * smoothstep( 0.3, 0.6, dB.g + 0.25 );';

// The cap uses this very row of the wall set. Each copy can drain at one of its
// interior mortar joints. The chosen joint does not change with course or eye.
const CAP_ROW = WALL_GRID.ys.findIndex(y => y > COURSE_MID) - 1;
const CAP_JOINTS = WALL_GRID.rows[CAP_ROW];
const FIXED_FACE = `float faceBit = abs( Nw.z ) > abs( Nw.x ) ? ( Nw.z > 0.0 ? LAYOUT_WALL_N : LAYOUT_WALL_S )
    : ( Nw.x > 0.0 ? LAYOUT_WALL_W : LAYOUT_WALL_E );
  float dressed = ( 1.0 - abs( up ) ) * ( 1.0 - layoutHas( floor( stoneCell.r * 255.0 + 0.5 ), faceBit * 16.0 ) );
  float broad = dressed * max( stoneFar, stoneOpen );
  float runoff = 0.0;
  float bleached = smoothstep( 0.64, 0.86, t + 0.065 * ( dC.b - 0.5 ) ) * broad;
  col *= 1.0 + bleached * vec3( 0.58, 0.51, 0.39 );`;

// Reuse the existing block lookup, footprint and detail noise. Repair runs cover
// two bond courses, ending at real joints instead of cutting through a block.
const FIXED_TONE = `float coursePair = floor( blk.x * 0.5 );
  float repairHash = stoneHash( vec4( floor( blk.z * 0.5 ), blk.w, coursePair, plane ) );
  float repair = broad * ( 0.76 + 0.24 * hB );
  col *= 1.0 + repair * ( step( 0.74, repairHash ) * vec3( 0.54, 0.44, 0.31 )
    - ( 1.0 - step( 0.18, repairHash ) ) * vec3( 0.38, 0.32, 0.24 ) );
  float capX = pUv.x * WALL_M + ${glf(CAP_JOINTS.off)};
  float drain = stoneHash( vec4( floor( capX / WALL_M ), plane, 31.0, 7.0 ) );
  int joint = ${CAP_ROW} * WALL_K + 1 + int( fract( drain * 7.0 ) * ${glf(CAP_JOINTS.xs.length - 2)} );
  float fall = max( 0.0, uWallH - y - ${glf(CAP_H)} );
  float lane = mod( capX, WALL_M ) - WALL_XS[ joint ] + min( fall, 1.0 ) * 0.18 * ( dB.r - 0.5 );
  float radius = ( 0.13 + 0.22 * dC.g ) * ( 1.0 - 0.024 * fall );
  runoff = dressed * step( 0.37, drain ) * ( 1.0 - smoothstep( 0.0, max( crackFw, radius ), abs( lane ) ) )
    * min( 1.0, radius / crackFw ) * ( 1.0 - smoothstep( 5.0, 12.0 + 18.0 * drain, fall ) );
  col *= 1.0 - runoff * vec3( 0.61, 0.51, 0.46 );`;

const FIXED_FOOT = `float footing = broad * ( 1.0 - smoothstep( tide + 0.4, tide + 2.6, y ) );
  col *= 1.0 - footing * vec3( 0.39, 0.28, 0.23 );
  float mossPocket = dressed * damp * smoothstep( 0.41, 0.7, dB.g ) * ( 1.0 - mask );
  m += mossPocket * ( 0.48 + 0.52 * dC.b );`;

/**
 * The weathering of `k`'s wall. The near-detail stones keep today's text (W2). The wall kinds (the set's own courses) take
 * the far tone after its first colour and the bolder weathering; those that never move (`bare`) take the cracks too.
 */
const wallWeather = (k: Kind): string => {
  if (!k.parts) return WEATHER.wall;
  let w = FAR_WEATHER.reduce((s, [today, far]) => swap(s, today, far), WEATHER.wall);
  const tone = k.bare ? swap(FAR_TONE_GLSL, '} // far tone end', `  ${FIXED_TONE}\n} // far tone end`) : FAR_TONE_GLSL;
  w = swap(w, WALL_COL, `${WALL_COL}\n  ${k.bare ? FIXED_FACE + '\n  ' : ''}${tone.replaceAll('\n', '\n  ')}${k.bare ? `\n  ${CRACK_COL}` : ''}`);
  if (!k.bare) return w;
  w = swap(w, WALL_TOP, `${WALL_TOP}\n  ${CRACK_FW}`);
  w = swap(w, MOSS_CLAMP, `${FIXED_FOOT}\n  ${CRACK_MOSS}\n  ${MOSS_CLAMP}`);
  return swap(w, 'skyVis = mix( uVisMin,', 'wetAmt = max( wetAmt, 0.72 * runoff + 0.24 * footing );\n  skyVis = mix( uVisMin,');
};

/**
 * The wall kinds' far relief (part 7): the normal map's texel as its one read took it (`stoneKeepNm` keeps it), and the
 * bend by its height's slope across the pixel, three's perturbNormalArb with a gain (walls are front-sided: no
 * faceDirection).
 */
const FAR_PARS = `uniform vec4 uFarRelief;
uniform float uFarDetail;
const float FAR_GAIN_LO = ${glf(FAR_RELIEF.lo)};
const float FAR_GAIN_HI = ${glf(FAR_RELIEF.hi)};
vec4 stoneNm = vec4( 0.0, 0.0, 1.0, 1.0 );
vec4 stoneKeepNm( vec4 t ) {
  stoneNm = t;
  return t;
}
vec3 stoneFarNormal( vec3 n, vec3 sx, vec3 sy, float hx, float hy, float k ) {
  vec3 r1 = cross( sy, n ), r2 = cross( n, sx );
  float det = dot( sx, r1 );
  // an exactly edge-on pixel (det 0) or no far relief there (k 0) keeps the normal: it never normalizes 0 into NaN
  return k * abs( det ) > 0.0 ? normalize( abs( det ) * n - k * sign( det ) * ( hx * r1 + hy * r2 ) ) : n;
}`;

/** Before today's moss and water flatten, on the wall kinds: the normal bent by the far relief, outside every branch. */
const FAR_RELIEF_GLSL = `{ // far relief (part 7): the slope across the pixel of the height the normal map's one read took
  float fhx = dFdx( stoneNm.a ), fhy = dFdy( stoneNm.a );
  vec3 fsx = normalize( dFdx( - vViewPosition ) ), fsy = normalize( dFdy( - vViewPosition ) );
  float fd = length( vWPos - cameraPosition );
  float fk = uFarRelief.x * smoothstep( uFarRelief.y, uFarRelief.z, fd ) * clamp( fd / uFarRelief.w, FAR_GAIN_LO, FAR_GAIN_HI );
  normal = stoneFarNormal( normal, fsx, fsy, fhx, fhy, fk );
}`;

/**
 * The wall set's courses as GLSL (part 7): `wallBlock( t )` finds the block the painter laid at the map's UV `t` (in copies):
 * x the course, y the block in it, z the block's copy along its course's own slid frame, w the copy up. It is WALL_GRID's
 * own find (mazeSets.ts `courses`) over its numbers: the courses' bounds up the copy (`WALL_YS`), each course's slide
 * (`WALL_OFF`) and its blocks' bounds along it (`WALL_XS`, `WALL_K` a course).
 * - The painter lays a texel `X` metres along the copy from the block at `( X + off ) mod M`, so a course's blocks run on
 *   across the map's copy edge (u = k), and one block can sit either side of it. The copy along is counted in that slid
 *   frame (`s`), where it steps at the course's joint `xx` 0, never mid-block. Up the copy no slide: its edge is the bed
 *   joint under the first course.
 * - A slot past a course's last block holds 10000, and so does its end bound (4), so an `xx` a hair under the end never
 *   steps past the last block.
 */
const WALL_BLOCK_GLSL = (() => {
  const { ys, rows } = WALL_GRID, k = Math.max(...rows.map((r) => r.xs.length));
  const xs = rows.flatMap((r) => Array.from({ length: k }, (_, i) => (i < r.xs.length - 1 ? r.xs[i] : 10000)));
  const arr = (name: string, v: readonly number[]): string => `const float ${name}[ ${v.length} ] = float[ ${v.length} ]( ${v.map(glf).join(', ')} );`;
  return [
    `const float WALL_M = ${glf(Math.round(ys[ys.length - 1]))};`, // the copy's metres (the last bound, summed, is a hair under),
    `const int WALL_K = ${k};`,
    arr('WALL_YS', ys),
    arr('WALL_OFF', rows.map((r) => r.off)),
    arr('WALL_XS', xs),
    `vec4 wallBlock( vec2 t ) {
  float cy = floor( t.y ), my = ( t.y - cy ) * WALL_M;
  int r = 0;
  for ( int i = 1; i < ${rows.length}; i ++ ) if ( my >= WALL_YS[ i ] ) r = i;
  float s = t.x * WALL_M + WALL_OFF[ r ], cx = floor( s / WALL_M ), xx = s - cx * WALL_M;
  int j = 0;
  for ( int i = 1; i < WALL_K - 1; i ++ ) if ( xx >= WALL_XS[ r * WALL_K + i ] ) j = i;
  return vec4( float( r ), float( j ), cx, cy );
}`,
  ].join('\n');
})();

/**
 * `FAR`'s numbers as GLSL consts, on every kind weathered as a wall (the stones' stoneFar line reads two): each is `FAR_`
 * and its key in capitals. `cracks` is a loop's bound (an int), `crackShare` a share a crack (an array of `cracks`), a pair
 * is a vec2 and `swapTone` a vec3; the rest are floats.
 */
const FAR_CONSTS = Object.entries(FAR).map(([key, v]) => {
  const name = `FAR_${key.replace(/[A-Z]/g, (c) => `_${c}`).toUpperCase()}`;
  if (typeof v === 'number') return key === 'cracks' ? `const int ${name} = ${v};` : `const float ${name} = ${glf(v)};`;
  const xs: readonly number[] = v, list = xs.map(glf).join(', ');
  return key === 'crackShare' ? `const float ${name}[ ${xs.length} ] = float[ ${xs.length} ]( ${list} );` : `const vec${xs.length} ${name} = vec${xs.length}( ${list} );`;
}).join('\n');
if (FAR.crackShare.length !== FAR.cracks || !Number.isInteger(FAR.cracks)) throw new Error('stone: FAR.crackShare must hold one share for each of FAR.cracks');

/** The far tone's helpers, on the wall kinds: a sine-free hash (as farIvy's) and wallBlock. */
const FAR_TONE_PARS = `float stoneHash( vec4 p ) {
  p = fract( p * vec4( 0.1031, 0.1030, 0.0973, 0.1099 ) );
  p += dot( p, p.wzxy + 33.33 );
  return fract( ( p.x + p.y ) * ( p.z + p.w ) );
}
${WALL_BLOCK_GLSL}`;

/**
 * The cracks (part 7), on walls that never move: `stoneCrack( P, N, fw, halo )` gives the core's cover (0..1) at the world
 * point `P` on a face looking `N`, `fw` the pixel's width along the face, and writes the halo's into `halo`. A face runs along
 * x when it looks along z; its front cell is sCell's (`stoneCell`), whose own byte (the seed's hash) draws the cracks with
 * the side the wall stands on, the crack's index and the cell's place. A face the layout keeps bare and a top have none. It
 * reads no texture and takes no derivative (it may return early); its noise is two hashes and a smoothstep.
 */
const CRACK_GLSL = `float stoneCrackNoise( float t ) {
  float i = floor( t );
  return mix( stoneHash( vec4( i, 5.0, 3.0, 1.0 ) ), stoneHash( vec4( i + 1.0, 5.0, 3.0, 1.0 ) ), smoothstep( 0.0, 1.0, t - i ) );
}
float stoneCrack( vec3 P, vec3 N, float fw, out float halo ) {
  halo = 0.0;
  // the face: the metres along it from its front cell's middle, and the side of that cell its wall stands on (as the
  // plinth's pull: looking +x is the cell's W wall)
  bool alongX = abs( N.z ) > abs( N.x );
  vec2 g = layoutGrid( P.xz + N.xz * 0.1 );
  vec2 mid = ( g - LAYOUT_MID ) * LAYOUT_CELL;
  float a = alongX ? P.x - mid.x : P.z - mid.y;
  float bit = alongX ? ( N.z > 0.0 ? LAYOUT_WALL_N : LAYOUT_WALL_S ) : ( N.x > 0.0 ? LAYOUT_WALL_W : LAYOUT_WALL_E );
  float bare = layoutHas( floor( stoneCell.r * 255.0 + 0.5 ), bit * 16.0 );
  if ( bare > 0.5 || abs( N.y ) > 0.5 ) return 0.0;
  float core = 0.0;
  for ( int i = 0; i < FAR_CRACKS; i ++ ) {
    float h = stoneHash( vec4( floor( stoneCell.b * 255.0 + 0.5 ), bit, float( i ), g.x + 157.0 * g.y ) );
    if ( h >= FAR_CRACK_SHARE[ i ] ) continue;
    float top = mix( FAR_CRACK_TOP.x, FAR_CRACK_TOP.y, fract( h * 53.0 ) );
    float len = mix( FAR_CRACK_LEN.x, FAR_CRACK_LEN.y, fract( h * 71.0 ) );
    float s = ( top - P.y ) / len; // 0 at its top, 1 at its foot
    if ( s < 0.0 || s > 1.0 ) continue;
    float slant = FAR_CRACK_SLANT * ( 2.0 * fract( h * 97.0 ) - 1.0 );
    // Its middle is held so the whole run (it drifts by slant * ( top - P.y ), 0 to run), its wander and its halo stay on
    // its own cell's face: a crack that left it would be cut at the cell's edge.
    float run = slant * len, room = 0.5 * LAYOUT_CELL - FAR_CRACK_WANDER - FAR_CRACK_HALO;
    float x0 = clamp( FAR_CRACK_X * ( 2.0 * fract( h * 89.0 ) - 1.0 ), - room - min( run, 0.0 ), room - max( run, 0.0 ) );
    float path = x0 + slant * ( top - P.y ) + FAR_CRACK_WANDER * ( 2.0 * stoneCrackNoise( P.y / FAR_CRACK_STEP + 37.0 * h ) - 1.0 );
    float taper = sin( PI * s ), w = FAR_CRACK_W * taper, hw = FAR_CRACK_HALO * ( 0.4 + 0.6 * taper ), d = abs( a - path );
    // At least a pixel wide, at its true share of darkness: far off it thins to a faint line, and neither goes nor crawls.
    // The halo the same way, faded out at both ends.
    core = max( core, ( 1.0 - smoothstep( 0.0, max( w, fw ), d ) ) * min( 1.0, w / fw ) );
    float ends = smoothstep( 0.0, 0.08, s ) * ( 1.0 - smoothstep( 0.92, 1.0, s ) );
    halo = max( halo, ( 1.0 - smoothstep( 0.0, max( hw, fw ), d ) ) * min( 1.0, hw / fw ) * ends );
  }
  return core;
}`;

// The cells met by a ray reflected off the water. Stop at the first blocked edge. Paving is
// rough enough that distant masonry merges into the ambient reflection within a few cells.
// The branch varies by fragment, so every texture read uses an explicit mip level.
const PAVING_REFLECTION = `
uniform sampler2D tPavingContacts;
uniform vec3 uPavingPatch;
uniform float uWallFoot;
float floorShelter = 0.0;
float groundContact = 0.0;
uniform sampler2D tBlocking;
uniform sampler2D tFacingStone;
float filmCoverage = 0.0;
vec3 reflectedCanyon(vec2 pos, vec3 ray, vec3 distant) {
  vec2 cell = layoutGrid(pos);
  vec2 p = pos - (cell - LAYOUT_MID) * LAYOUT_CELL;
  vec2 side = mix(vec2(-1.0), vec2(1.0), step(vec2(0.0), ray.xz));
  vec2 inv = 1.0 / max(abs(ray.xz), vec2(0.0001));
  vec2 nextEdge = (0.5 * LAYOUT_CELL - p * side) * inv;
  vec2 bits = vec2(side.x < 0.0 ? LAYOUT_WALL_W : LAYOUT_WALL_E, side.y < 0.0 ? LAYOUT_WALL_N : LAYOUT_WALL_S);
  for (int i = 0; i < 5; i++) {
    if (!layoutOnGrid(cell) || min(nextEdge.x, nextEdge.y) > 12.0) break;
    float walls = floor(texelFetch(tBlocking, ivec2(cell), 0).r * 255.0 + 0.5);
    bool across = nextEdge.x < nextEdge.y;
    if (layoutHas(walls, across ? bits.x : bits.y) > 0.5) {
      // Move back from the edge centre to the face. Match the wall's world UV, including its handedness.
      float t = max(0.0, min(nextEdge.x, nextEdge.y) - (0.5 * LAYOUT_CELL - LAYOUT_FACE) * (across ? inv.x : inv.y));
      vec2 hit = pos + ray.xz * t;
      float along = across ? side.x * hit.y : -side.y * hit.x;
      float h = t * ray.y;
      vec2 uv = vec2(along, h) / ${glf((MAZE_SETS.mazewall as TexelSet).metres)};
      // The outer, unfinished rings have no ashlar. Keep their silhouette without adding masonry.
      vec2 ring = abs(cell - LAYOUT_MID);
      vec3 stone = max(ring.x, ring.y) >= ${glf(MISSING_RING)}
        ? vec3(0.21) : textureLod(tFacingStone, uv, 1.9 + 0.19 * t).rgb;
      float sun = max(0.0, -(across ? side.x * uSkyDir.x : side.y * uSkyDir.z));
      vec3 light = vec3(0.55, 0.76, 1.15) + vec3(1.1, 1.0, 0.83) * sun;
      vec3 wall = stone * light * (0.28 + 0.92 * smoothstep(0.03, 1.3, h));
      return mix(wall, distant, smoothstep(6.0, 11.5, t));
    }
    vec2 axis = across ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    cell += axis * side;
    nextEdge += axis * LAYOUT_CELL * inv;
  }
  return distant;
}`;

/** Directional sky fill on the upward-facing broken edges of stone. A wall
 * crossing the face at right angles occludes ambient light as it approaches.
 * Only static walls know their permanent neighbours. The player's lantern
 * and direct sun remain free to light the corner. */
const RETURN_SHADE = `
    vec2 within = vWPos.xz - (layoutGrid(vWPos.xz) - LAYOUT_MID) * LAYOUT_CELL;
    bool runsX = abs(vWNrm.z) > abs(vWNrm.x);
    float along = runsX ? within.x : within.y;
    float rimBit = runsX ? (along > 0.0 ? LAYOUT_WALL_E : LAYOUT_WALL_W)
                         : (along > 0.0 ? LAYOUT_WALL_S : LAYOUT_WALL_N);
    float endWall = layoutHas(floor(stoneCell.r * 255.0 + 0.5), rimBit);
    float dist = max(0.0, LAYOUT_FACE - abs(along));
    float recess = endWall * (0.26 * (1.0 - smoothstep(0.0, 0.94, dist))
      + 0.25 * (1.0 - smoothstep(0.0, 0.18, dist)));
    float toe = 1.0 - smoothstep(0.0, 0.48, max(0.0, vWPos.y));
    float shelter = (1.0 - abs(vWNrm.y)) * (recess + 0.32 * toe * (1.0 - recess));
    reflectedLight.indirectDiffuse *= 1.0 - shelter;
    reflectedLight.indirectSpecular *= 1.0 - shelter;`;

function ambientDetail(k: Kind): string {
  if (k.weather === 'floor') return `{
    float cover = (1.0 - floorShelter) * (1.0 - 0.82 * groundContact);
    reflectedLight.indirectDiffuse *= cover;
    reflectedLight.indirectSpecular *= cover;
    reflectedLight.directDiffuse *= 1.0 - 0.37 * groundContact;
    reflectedLight.directSpecular *= 1.0 - 0.82 * groundContact;
  }`;
  if (!k.parts) return '';
  return `{
    float lip = dot(normal - nonPerturbedNormal, viewMatrix[1].xyz);
    float skyFill = clamp(2.2 * lip, -0.34, 0.8) * uDaylight;
    reflectedLight.indirectDiffuse *= 1.0 + skyFill;
    ${k.bare ? RETURN_SHADE : ''}
  }`;
}

function fragmentPars(o: StoneOpts, k: Kind): string {
  return [
    'varying vec3 vWPos;',
    'varying vec3 vWNrm;',
    k.ride ? 'varying vec3 vSP;\nvarying vec3 vSN;\n#define STONE_P vSP\n#define STONE_N vSN' : '#define STONE_P vWPos\n#define STONE_N vWNrm',
    k.relief > 0 ? `varying vec3 vSTan;\nvarying vec3 vSBit;\nconst float STONE_RELIEF = ${glf(k.relief)};` : '',
    o.curtain ? 'varying float vCurtainLen;' : '',
    'uniform float uWallH;\nuniform float uVisMin;\nuniform float uWet;\nuniform float uDim;\nuniform float uRelief;\nuniform vec2 uReliefFade;\nuniform vec3 uReliefSteps;',
    'uniform vec3 uBounce;\nuniform vec4 uMist;\nuniform vec3 uMistColor;\nuniform vec3 uMossZone[ 7 ];\nuniform sampler2D tDetail;',
    'uniform sampler2D tIrradiance; uniform float uDaylight; uniform float uPolish; uniform vec3 uSkyDir; float probeSky = 0.5;',
    LAYOUT_GLSL,
    k.weather === 'floor' ? PAVING_REFLECTION : '',
    // What the weathering leaves for the light: the sky's share, how wet, how mossy; whether the canyon is open (the Yard).
    // How far off the stone is (part 7: 0 near, 1 far), and the cell in front of the face, as sCell reads it.
    'float skyVis = 1.0;\nfloat wetAmt = 0.0;\nfloat mossAmt = 0.0;\nfloat stoneOpen = 0.0;\nvec3 stoneMoss = vec3( 0.0 );\nfloat stoneFar = 0.0;\nvec4 stoneCell = vec4( 0.0 );',
    k.weather === 'wall' ? FAR_CONSTS : '',
    // In order (W3): the globals above, then the hash, wallBlock, and the cracks, which read them and the layout's GLSL.
    k.parts ? `${FAR_PARS}\n${FAR_TONE_PARS}` : '',
    k.bare ? CRACK_GLSL : '',
  ].filter(Boolean).join('\n');
}

/**
 * The mockup's parallax: up to 40 steps into the height and 6 halvings, gradients doubled (one mip coarser) for the search.
 * How many of each it takes is uReliefSteps' (Detail distance's), and the steps thin with the fade: the bounds are constant
 * and each loop breaks at its count, so no level compiles a program of its own (I2).
 */
const POM_FN = `
vec2 pomUv( vec2 uv, vec3 v, vec2 gx, vec2 gy, float fade ) {
  float n = max( 1.0, floor( mix( uReliefSteps.x, uReliefSteps.y, clamp( v.z, 0.0, 1.0 ) ) * fade + 0.5 ) ), layer = 1.0 / n;
  int steps = int( n ), halvings = int( uReliefSteps.z );
  gx *= 2.0; gy *= 2.0;
  vec2 dUV = v.xy / max( v.z, 0.22 ) * STONE_RELIEF * fade * layer;
  vec2 cuv = uv; float cur = 0.0;
  float depth = 1.0 - textureGrad( normalMap, cuv, gx, gy ).a;
  for ( int i = 0; i < 40; i ++ ) { if ( i >= steps || cur >= depth ) break; cuv -= dUV; cur += layer; depth = 1.0 - textureGrad( normalMap, cuv, gx, gy ).a; }
  vec2 a = cuv + dUV, b = cuv; float da = cur - layer, db = cur;
  for ( int k = 0; k < 6; k ++ ) {
    if ( k >= halvings ) break;
    vec2 m = ( a + b ) * 0.5; float dm = ( da + db ) * 0.5;
    if ( dm >= 1.0 - textureGrad( normalMap, m, gx, gy ).a ) { b = m; db = dm; } else { a = m; da = dm; }
  }
  return ( a + b ) * 0.5;
}
void main() {`;

/** The one UV every map is read at: the relief's, else the stone's own. */
function mapStart(k: Kind): string {
  const pom = k.relief > 0 ? `
vec2 gUx = dFdx( pUv ), gUy = dFdy( pUv );
if ( uRelief > 0.0 ) { // the relief, where Detail distance draws it: a uniform branch, so Low works out none of it (C32)
  vec3 Vw = normalize( cameraPosition - vWPos );
  float fade = 1.0 - smoothstep( uReliefFade.x, uReliefFade.y, length( cameraPosition - vWPos ) ); // out with distance
  if ( fade > 0.01 ) pUv = pomUv( pUv, vec3( dot( Vw, normalize( vSTan ) ), dot( Vw, normalize( vSBit ) ), dot( Vw, normalize( vWNrm ) ) ), gUx, gUy, fade * uRelief );
}` : '';
  return `#ifdef USE_MAP
vec2 pUv = vMapUv;
#else
vec2 pUv = vec2( 0.0 );
#endif${pom}`;
}

/** Generic curtain trim. The layered ivy reuses the noise from its two overlapping strips. */
export const CURTAIN_TRIM = `float rag = texture2D( tDetail, vec2( ( vWPos.x + vWPos.z ) * 0.8, 0.41 ) ).b;
  diffuseColor.a *= 1.0 - smoothstep( len - 0.2 - rag * 1.6, len - rag * 1.6, down );`;

function patchFragment(src: string, o: StoneOpts, k: Kind, mat: THREE.MeshStandardMaterial): string {
  const tex = (t: string): string => (k.relief > 0 ? `textureGrad( ${t}, pUv, gUx, gUy )` : `texture2D( ${t}, pUv )`);
  // The third map of a relief set is both the roughness (G) and the cavity (R): read once.
  const orm = !!mat.roughnessMap && mat.aoMap === mat.roughnessMap;
  let fs = swap(src, '#include <common>', `#include <common>\n${fragmentPars(o, k)}`);
  if (k.relief > 0) fs = swap(fs, 'void main() {', POM_FN);
  fs = swap(fs, '#include <map_fragment>', `${mapStart(k)}\n${chunkWith('map_fragment', 'texture2D( map, vMapUv )', tex('map'))}`);
  fs = swap(fs, '#include <roughnessmap_fragment>', chunkWith('roughnessmap_fragment', 'vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );',
    `vec4 stoneOrm = ${tex('roughnessMap')};\n\tvec4 texelRoughness = stoneOrm;`));
  // The wall kinds keep the normal map's texel for the far relief, which then reads no texture of its own.
  const nm = k.parts ? `stoneKeepNm( ${tex('normalMap')} )` : tex('normalMap');
  fs = swap(fs, '#include <normal_fragment_maps>', chunkWith('normal_fragment_maps', 'texture2D( normalMap, vNormalMapUv )', nm));
  fs = swap(fs, '#include <aomap_fragment>', chunkWith('aomap_fragment', 'texture2D( aoMap, vAoMapUv )', orm ? 'stoneOrm' : tex('aoMap')));
  fs = o.keep
    ? swap(fs, '#include <normal_fragment_begin>', chunkWith('normal_fragment_begin', 'gl_FrontFacing ? 1.0 : - 1.0', '1.0'))
    // A bumped surface that faces away from a light gets none of it, whatever its normal map says.
    : swap(fs, '#include <lights_fragment_begin>', chunkWith('lights_fragment_begin', 'RE_Direct( directLight,',
      'directLight.color *= smoothstep( -0.03, 0.1, dot( nonPerturbedNormal, directLight.direction ) );\n\t\tRE_Direct( directLight,'));
  const stone = k.weather !== 'none';
  fs = swap(fs, '#include <color_fragment>', `#include <color_fragment>
{ // the cell in front of the face: its zone's moss, and the Yard (zone 0) is open sky with no mist
  vec4 sCell = mazeCell( vWPos.xz + normalize( vWNrm ).xz * 0.1 );
  stoneCell = sCell;
  vec2 lp = (vWPos.xz + normalize(vWNrm).xz * 0.1) / LAYOUT_CELL + 0.5 + LAYOUT_MID;
  vec4 corners = texture2D(tIrradiance, (floor(lp) + 0.5) / uLayoutN);
  vec2 uvLight = fract(lp);
  probeSky = mix(mix(corners.r, corners.g, uvLight.x), mix(corners.b, corners.a, uvLight.x), uvLight.y);
  float zone = floor( sCell.g * 255.0 + 0.5 );
  stoneOpen = zone < 0.5 ? 1.0 : 0.0;
  stoneMoss = uMossZone[ int( clamp( zone, 0.0, 6.0 ) ) ];
}${k.weather === 'wall' ? `
// How far off the stone is (part 7): the wall kinds' weathering reads bolder from afar.
stoneFar = smoothstep( FAR_NEAR, FAR_FULL, length( vWPos - cameraPosition ) );` : ''}
// The stone's own tint (a zone's, M11): the weathering's fixed colours are the mockup's on untinted stone, so they take it.
vec3 stoneTintC = diffuse;
#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
stoneTintC *= vColor.rgb; // three 0.187's vColor is a vec4 either way
#endif
${k.weather === 'wall' ? wallWeather(k) : WEATHER[k.weather]}
skyVis = mix( skyVis, 1.0, stoneOpen );${stone ? '\ndiffuseColor.a = 1.0; // the joint mask is read: stone is opaque (F-19)' : ''}`);
  if (o.curtain) fs = swap(fs, '#include <alphatest_fragment>', `{ // vMapUv.y runs down from the top in copies; the bottom metre or so is ragged
  float len = vCurtainLen, down = vMapUv.y * ${glf(o.curtain)};
  ${CURTAIN_TRIM}
}
#include <alphatest_fragment>`);
  const [rw, rm] = o.rough ?? [0.3, 0.92];
  fs = swap(fs, '#include <metalnessmap_fragment>', `roughnessFactor = mix( roughnessFactor, ${rw.toFixed(2)}, wetAmt * 0.8 );
roughnessFactor = mix( roughnessFactor, ${rm.toFixed(2)}, mossAmt );
${k.weather === 'floor' ? 'roughnessFactor = mix(roughnessFactor, 0.15, filmCoverage);' : ''}
#include <metalnessmap_fragment>`);
  // Moss and water both fill the stone's grain: wet stone is damp, not hammered (I1). On the wall kinds the far relief
  // bends the normal first, so they flatten it too.
  // Use the same surface for a lantern, the sun and the reflected corridor.
  // A continuous film hides most of the grain, leaving it in the damp fringe.
  const fill = k.weather === 'floor'
    ? 'normal = normalize( mix( normal, nonPerturbedNormal, mix( mossAmt * 0.45 + wetAmt * 0.4, 0.96, filmCoverage ) ) );'
    : 'normal = normalize( mix( normal, nonPerturbedNormal, mossAmt * 0.45 + wetAmt * 0.4 ) );';
  fs = swap(fs, '#include <clearcoat_normal_fragment_begin>', `${k.parts ? `${FAR_RELIEF_GLSL}\n` : ''}${fill}\n#include <clearcoat_normal_fragment_begin>`);
  fs = swap(fs, '#include <lights_fragment_end>', `#if defined( RE_IndirectDiffuse )
iblIrradiance *= skyVis;
irradiance *= mix( 0.5, 1.0, skyVis );
// The walls' bounce where the sky does not reach, as a radiance: the light the corridor throws back at itself.
// Warm reflected stone near an opening, cool skylight in a bend. Fade to the original night floor.
float localLight = uDaylight * (probeSky - 0.43);
// A local light in a tighter corridor returns a little more energy from the walls.
// This vanishes with the light itself, including a lantern being extinguished.
float enclosed = (1.0 - probeSky) * (1.0 - stoneOpen) * (1.0 - uDaylight);
irradiance += 0.24 * enclosed * uDim * min(reflectedLight.directDiffuse, vec3(0.65));
irradiance += PI * uBounce * ( 1.0 - skyVis ) * uDim * (vec3(0.98,1.0,1.06) + vec3(1.4,1.12,0.87)*localLight);
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
radiance *= mix( skyVis, 1.0, 0.15 );
${k.weather === 'floor' ? `// Keep the prefiltered sky on damp stone. A film fills the rough grain and
// catches the facing wall instead. Three applies the view-dependent Fresnel term afterwards.
if (uPolish > 0.5 && wetAmt > 0.12) {
  vec3 reflected = transformDirectionByInverseViewMatrix(reflect(-geometryViewDir, normal), viewMatrix);
  float aperture = smoothstep(0.93 - 0.68 * probeSky, 1.0, reflected.y);
  float glint = pow(max(0.0, dot(reflected, uSkyDir)), 88.0);
  vec3 sky = vec3(0.40, 0.57, 0.78) + vec3(2.3, 1.95, 1.64) * glint * uPolish;
  radiance += wetAmt * wetAmt * uDaylight * uDim * aperture * sky;
  float film = filmCoverage * (1.0 - smoothstep(9.0, 16.0, length(vViewPosition))) * uDaylight;
  if (film > 0.01 && reflected.y > 0.0) {
    vec3 distant = sky * (0.33 + 0.73 * probeSky + 0.36 * aperture);
    radiance = mix(radiance, uDim * reflectedCanyon(vWPos.xz, reflected, distant), film);
  }
} else if (uPolish < 0.5) {
  // A soft daylight sheen on Low and Medium. The light field has already been sampled.
  radiance += vec3(0.24, 0.35, 0.49) * (filmCoverage * uDaylight * uDim * probeSky);
}` : ''}
#endif
#include <lights_fragment_end>
${ambientDetail(k)}`);
  return swap(fs, '#include <tonemapping_fragment>', `{ // the mist (pure/shade.ts's mistShare; the floor is y 0), toward its colour in a scene's dark, in linear light
  float hf = max( uMist.y, 0.05 );
  float ec = exp( - cameraPosition.y / hf ), ep = exp( - vWPos.y / hf ), dy = vWPos.y - cameraPosition.y;
  float mean = abs( dy ) < 0.02 ? ec : ( ec - ep ) * hf / dy;
  float share = 1.0 - exp( - max( uMist.x, 0.0 ) * ( 1.0 - stoneOpen ) * length( vWPos - cameraPosition ) * mean );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, uMistColor * uDim, clamp( share, 0.0, 1.0 ) );
}
#include <tonemapping_fragment>`);
}

/**
 * Patches `mat` into a kind of the maze's stone (see the file's head), reading the run's `layout` and the weathering noise
 * (`noise`, the session's `mazenoise` by default). Its program key is 'mz:' + JSON.stringify(o). Returns `mat`.
 */
export function stonePatch<M extends THREE.MeshStandardMaterial>(
  mat: M, layout: LayoutTexture, o: StoneOpts = {}, noise: THREE.Texture = sessionSurfaces().set('mazenoise').map,
  wallPaint?: THREE.Texture,
): M {
  if (mat.roughnessMap && mat.aoMap && mat.roughnessMap !== mat.aoMap) {
    throw new Error('stone: a material with both a roughness map and an ao map must have them be one texture (a relief set\'s third map)');
  }
  const k = kindOf(o);
  if (k.relief > 0 && !(mat.map && mat.normalMap)) throw new Error('stone: relief needs a map and a normal map (its height is the normal map\'s alpha)');
  const key = `mz:${JSON.stringify(o)}`;
  const tDetail = { value: noise };
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, CANYON, { tLayout: layout.tLayout, uLayoutN: layout.uLayoutN, tIrradiance: { value: layout.light.texture }, tDetail });
    if (k.weather === 'floor') {
      shader.uniforms.tPavingContacts = { value: layout.light.contacts.texture };
      shader.uniforms.uPavingPatch = layout.light.contacts;
      shader.uniforms.uWallFoot = layout.light.wallFoot;
      shader.uniforms.tBlocking = { value: layout.light.wallMask };
      shader.uniforms.tFacingStone = { value: wallPaint ?? sessionSurfaces().set('mazewall').map };
    }
    if (o.wind) shader.uniforms.uTime = WIND.uTime;
    shader.vertexShader = patchVertex(shader.vertexShader, o, k);
    shader.fragmentShader = patchFragment(shader.fragmentShader, o, k, mat);
  };
  return mat;
}

/**
 * The sun's and the moon's shadow of a fixed wall, its plinth standing back where the wall's does (F-8): a depth material
 * with the wall's own pull, word for word, for Task 14 to set as each fixed wall's `customDepthMaterial` (the default one
 * draws the plinth where it was cut, so its shadow would fall from a step that is not there). Riding walls keep the
 * default: their plinths never stand back. The scene's own depth (GTAO's) is drawn with the walls' material, which pulls
 * already. One program, keyed 'mz:depth'; it throws, naming it, when three's depth shader lacks an include it patches.
 */
export function stoneDepthMaterial(layout: LayoutTexture): THREE.MeshDepthMaterial {
  const mat = new THREE.MeshDepthMaterial();
  mat.customProgramCacheKey = () => 'mz:depth';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { tLayout: layout.tLayout, uLayoutN: layout.uLayoutN });
    const vs = swap(shader.vertexShader, '#include <common>', `#include <common>\nattribute float aPart;\n${BARE_PARS}`);
    shader.vertexShader = swap(vs, '#include <begin_vertex>', `#include <begin_vertex>\n${PULL}`);
  };
  return mat;
}

// ---- the maze's materials ------------------------------------------------------------------------------------------

export interface MazeMaterials {
  /** Static walls: world-mapped, tinted per instance. */
  readonly wall: THREE.MeshStandardMaterial;
  /** Shift walls: the stone rides, tinted per instance. */
  readonly riding: THREE.MeshStandardMaterial;
  /**
   * Gates, doors, plaques, locks: the stone rides, in today's `color` at today's mean (F-7: PIECE_GAIN), not a wall's tint, so
   * a gate reads darker than the walls round it, as today. `ride` false world-maps it, for a piece that never moves (a plaque).
   */
  piece(color: number, metalness?: number, roughness?: number, ride?: boolean): THREE.MeshStandardMaterial;
  /**
   * A static wall's own material, for one mesh that stands in for a wall but is not one of the chunked instances (the exit's
   * doorway): `wall`'s stone, world-mapped, in `zoneColor`'s tint (M11), as `wall` tints each instance. No piece's gain.
   */
  staticWall(zoneColor: number): THREE.MeshStandardMaterial;
  readonly floor: THREE.MeshStandardMaterial;
  readonly rock: THREE.MeshStandardMaterial;
  readonly stones: THREE.MeshStandardMaterial;
  readonly tuft: THREE.MeshStandardMaterial;
  readonly plant: THREE.MeshStandardMaterial;
  readonly leaf: THREE.MeshStandardMaterial;
  /** stoneTint, as a colour for setColorAt (linear, may pass 1). */
  tint(zoneColor: number, out: THREE.Color): THREE.Color;
}

/** Written by stoneTint, read into a colour: made once. */
const TINT: Rgb = [0, 0, 0];

/**
 * The mean colour (sRGB, 0..255) of the stone today's pieces wear: the legacy 'stone' paint's (render/gfx/painters'
 * PAINT_FLAT.stone), which render/maze.ts drew gates, doors, plaques and locks on before look C.
 */
const TODAY_STONE = [206, 200, 189] as const;
const srgb = (rgb: readonly number[]): THREE.Color => new THREE.Color().setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace);
/**
 * A piece's restore gain (F-7), channel by channel in linear light: today's stone's mean over the wall set's, so a piece's
 * colour on the new stone is as bright, and the same hue, as it was on today's. Pieces are not normalised to a wall's tint
 * (M11 is the walls'): a gate keeps today's darker read against the walls round it.
 */
const PIECE_GAIN = (() => {
  const today = srgb(TODAY_STONE), wall = srgb((MAZE_SETS.mazewall as TexelSet).flat);
  return new THREE.Color(today.r / wall.r, today.g / wall.g, today.b / wall.b);
})();

/** A zone's tint (M11 as amended: a partial cast on grey stone, every zone's mean wall at 0.18 linear luma or more). */
function tintOf(zoneColor: number, out: THREE.Color): THREE.Color {
  stoneTint(zoneColor, TINT);
  return out.setRGB(TINT[0], TINT[1], TINT[2]);
}

/** The parallax depth of a relief set, in UV units: its painted depth over the metres a copy covers. */
/** The walls' roughness wet, and mossed. */
const WALL_ROUGH = [0.5, 0.92] as const;

const reliefOf = (name: string): number => {
  const spec = MAZE_SETS[name] as TexelSet;
  return spec.relief!.depth / spec.metres;
};

/**
 * The maze's cards (stage 3 Task 6), and the base's leaf card each stands in with until they are painted on this branch.
 * A card's geometry carries the card texture's own row order: a set is painted row 0 first and uploaded unflipped (a
 * DataTexture, flipY false), so the painted card's top row, a fern's tip, is at v 0 and its foot at v 1 (plantGeo's).
 * The patch takes a card's `uv` as it is.
 */
const LEAF_CARD = 'mazeivyleaf', PLANT_CARD = 'mazefern', STAND_IN_CARD = 'leaf';
const cardOf = (s: Surfaces, name: string): SurfaceSet => s.set(setSpec(name) ? name : STAND_IN_CARD);

/**
 * The walls' stone options on `s`'s wall set: a static wall's, world-mapped, or with `ride` a riding piece's, on its own UVs
 * and height (M3). mazeMaterials' wall and riding kinds are these, and so are their program keys ('mz:' + the options).
 */
export function wallStoneOpts(s: Surfaces, ride: boolean): StoneOpts {
  const tile = s.set('mazewall').metres, relief = reliefOf('mazewall');
  return ride ? { tile, ride: true, weather: 'wall', relief, rough: WALL_ROUGH } : { tile, weather: 'wall', relief, rough: WALL_ROUGH };
}

/** A relief set's material: its albedo, its normal (height in alpha) and its third map as both roughness and cavity. */
export function reliefMaterial(set: SurfaceSet, normalScale = 1): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: set.map, normalMap: set.normalMap, normalScale: new THREE.Vector2(normalScale, normalScale),
    roughnessMap: set.roughnessMap, aoMap: set.roughnessMap, roughness: 1, metalness: 0,
  });
}

function cardMaterial(set: SurfaceSet, roughness: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ map: set.map, alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide, roughness, metalness: 0 });
}

/**
 * The maze's materials for one run, on `s`'s sets (the session's textures, stand-ins until painted) and the run's `layout`.
 * Two calls give different materials on the same textures.
 */
export function mazeMaterials(s: Surfaces, layout: LayoutTexture): MazeMaterials {
  const wallSet = s.set('mazewall'), flags = s.set('mazeflags'), rockSet = s.set('mazerock'), noise = s.set('mazenoise').map;
  // Wet walls at roughness 0.5: at 0.3, dark stone under the lantern read as hammered metal (I1). The floor's puddles keep 0.12.
  const WALL = wallStoneOpts(s, false), RIDING = wallStoneOpts(s, true);
  const FLOOR: StoneOpts = { tile: flags.metres, weather: 'floor', relief: reliefOf('mazeflags'), rough: [0.12, 0.95] };
  const patch = <M extends THREE.MeshStandardMaterial>(m: M, o: StoneOpts): M => stonePatch(m, layout, o, noise);
  return {
    wall: patch(reliefMaterial(wallSet), WALL),
    riding: patch(reliefMaterial(wallSet), RIDING),
    piece(color, metalness = 0, roughness = 1, ride = true) {
      const m = reliefMaterial(wallSet);
      m.color.setHex(color).multiply(PIECE_GAIN); // today's colour at today's mean (F-7)
      m.metalness = metalness;
      m.roughness = roughness;
      return patch(m, ride ? RIDING : WALL);
    },
    staticWall: (zoneColor) => {
      const m = patch(reliefMaterial(wallSet), WALL);
      tintOf(zoneColor, m.color);
      return m;
    },
    floor: stonePatch(reliefMaterial(flags, 1.2), layout, FLOOR, noise, wallSet.map),
    rock: patch(reliefMaterial(rockSet), { tile: rockSet.metres, scaled: ROCK_UV, weather: 'rubble' }),
    stones: patch(reliefMaterial(rockSet), { tile: rockSet.metres, weather: 'wall' }),
    tuft: patch(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8, metalness: 0 }), { wind: 0.09, keep: true }),
    plant: patch(cardMaterial(cardOf(s, PLANT_CARD), 0.7), { keep: true }),
    leaf: patch(cardMaterial(cardOf(s, LEAF_CARD), 0.5), { keep: true }),
    tint: tintOf,
  };
}

import * as THREE from 'three';
import { N } from '../../core/grid';
import { SECTORS } from '../../core/sectors';
import { MazeLightField } from '../maze/lightField';
import { STONE_GAIN } from '../maze/pure/shade';
import { reliefMaterial, stonePatch, wallStoneOpts, type LayoutTexture } from '../maze/stone';
import { MAZE_SETS } from './paint/mazeSets';
import type { TexelSet } from './paint/pbr';
import { sessionSurfaces, type Surfaces } from './surfaces';

// The hide spot's recess (render/props' buildHideSpots: a round-topped crevice on the wall face behind the vines). Today
// it is an unlit MeshBasicMaterial of 0x070605: a void, the same in every light, which beside look C's lit vines reads as
// a black block. Its dark is the hide spot's cue, so a lit recess keeps it: lit as the wall round it is (the corridor's
// light, the canyon's sky share, bounce and mist through the maze's stone patch, the placed fog, the lantern), and kept
// to RECESS_SHADE of that light, as the back of a hollow would be.
//
// - 'void': today's, as it is (one line at props.ts can go back to it).
// - 'stone': the walls' own riding stone (render/maze/stone.ts) on the recess's own UVs (its ShapeGeometry's: metres on the
//   face), in relief where Detail distance draws it, weathered as a wall is at its height, in no zone's cast, its colour
//   RECESS_SHADE of the walls'. It is the lock slabs' program, word for word (an instanced riding stone with no instance
//   colour; mazeMaterials' piece): its key, its shader and its maps are theirs, and all that differs is uniforms (its
//   colour, the canyon cell, the moss), so nothing compiles for it. The colour darkens the diffuse light alone: a
//   dielectric's specular does not darken with its albedo, so a wet recess keeps its wall's sheen (the pictures measure it).
//   The program reads `aPart` (a wall's cap and plinth), so the recess's geometry carries one: hideRecessGeometry.
// - 'plain': a flat colour, the walls' mean stone at a wall's foot, on the canyon's sky term alone, and RECESS_SHADE of all
//   its light, diffuse and specular, as a multiplier before the mist and the fog. A program of its own ('mz:' + its
//   options + RECESS_KEY), the same on Low and High; built with the maze, so the build's compile and warm draw have it.
// - 'shade': 'stone''s stone at the walls' own colour, and RECESS_SHADE of all of it, diffuse and specular, after the
//   canyon's mist (so the mist in front of the hollow darkens with it, as the void's black ignores the mist) and before
//   the tone mapping and the scene's fog. It keeps a hollow where 'stone' loses it: in the dusk's mist (in the game, on
//   Low and High: 0.21-0.29 of its wall, where 'stone' showed 0.58-0.72) and under the lantern, where 'stone' keeps its
//   sheen (0.36-0.38 of the wall under it, where 'stone' showed 0.48-0.58). A program of its own (the riding stone's
//   key + SHADE_KEY), the same on Low and High, built with the maze as 'plain''s is; it takes the place of today's
//   recess-only MeshBasicMaterial program, so a run has as many programs as today.
//
// A lit recess has no run's layout map (props.ts is handed none), so it reads the canyon from a one-texel map of its own:
// a maze cell (not the Yard: zone 0 is open sky) with no walls, for every cell of the grid. All the stone reads of a cell
// is its zone: stoneOpen (0 here, as for every hide spot, none being in the Yard) and its moss, which 'stone' takes as every
// zone's mean. Both are uniforms: no program's key or text changes for them.

export type RecessLook = 'plain' | 'shade' | 'stone' | 'void';
export const RECESS_LOOKS: readonly RecessLook[] = ['plain', 'shade', 'stone', 'void'];

/** Today's recess colour (render/props'): the void's. */
export const RECESS_VOID = 0x070605;

/**
 * The share of the wall's light the recess gets: 'plain''s and 'shade''s, all of it; 'stone''s, its diffuse (its colour).
 * In a model (a grey wall and its recess in the same light through three's ACES and the sRGB encode, with no mist, no
 * specular, and the wall read at the recess's own distance and angle), at the corridor's floor-level walls (display 0.15
 * at dusk to 0.45 in a noon's shade) the recess shows 0.25-0.40 of its wall (desktop-3a's bound 1: 0.45 at most) and, at
 * dusk's wall (0.16), about 10/255 over the void (bound 2: 3/255 at least). ACES crushes its toe: a tenth of the light
 * would show as the void by dusk. The game differs: under the lantern at 3 m, 'shade' showed 0.50 of the wall crop
 * beside it (3.25 m off, at 23 deg) and 0.36-0.37 of the wall under it (the recess hidden: the same distance and angle),
 * on Low and High. Bound 1 is scored there on the wall under it, like for like (desktop-3a's ruling).
 */
export const RECESS_SHADE = 0.3;

/**
 * 'plain''s darkening of the walls' mean stone: the stone's own weathering at a recess's height (render/maze/stone.ts's
 * rising damp darkens it to 0.52 below its tide line, which stands 0.8-3.2 m up, so over most of the lowest 2 m), so the
 * flat colour is as dark as the stone beside it.
 */
export const PLAIN_WEATHER = 0.6;

/** What 'plain''s program key adds to its stone's ('mz:' + its options): no maze stone is shaded. */
export const RECESS_KEY = '|recess';

/** What 'shade''s program key adds to the riding stone's: its shade, after the mist. */
export const SHADE_KEY = '|recess-after-mist';

/** The zone byte of the canyon cell: zone 0 + 1, a maze zone's (the Yard's is 0). Only its being no Yard is read. */
const CELL_ZONE = 1;

let cell: LayoutTexture | null = null;

/** The canyon cell (see the file's head): one RGBA texel, with the layout's n, so every maze cell is on its grid. The session's. */
function canyonCell(): LayoutTexture {
  if (cell) return cell;
  const tex = new THREE.DataTexture(new Uint8Array([0, CELL_ZONE, 0, 0]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.flipY = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  cell = { light: new MazeLightField(), tLayout: { value: tex }, uLayoutN: { value: N }, dispose: () => {} }; // session-owned neutral canyon
  return cell;
}

/** 'stone''s moss in every slot of uMossZone: the mean of the zones' (linear), the same object for the session. */
const RECESS_MOSS = (() => {
  const mean = new THREE.Color(0, 0, 0);
  for (const z of SECTORS) mean.add(new THREE.Color(z.mossColor));
  mean.multiplyScalar(1 / SECTORS.length);
  return { value: Array.from({ length: SECTORS.length + 1 }, () => mean.clone()) };
})();

/** `src` with its first `needle` replaced by `by`; throws, naming it, when the needle is not there. */
function swap(src: string, needle: string, by: string): string {
  const at = src.indexOf(needle);
  if (at < 0) throw new Error(`hideRecess: no ${needle} in the shader (three r${THREE.REVISION}); the recess's shade cannot be applied`);
  return src.slice(0, at) + by + src.slice(at + needle.length);
}

/**
 * Shades a patched stone material `m` as a recess: its outgoing light times `shade` (a uniform, its own) before the opaque
 * write, so before the mist and the fog. Its key is its stone's plus RECESS_KEY.
 */
function shaded<M extends THREE.MeshStandardMaterial>(m: M, shade: number): M {
  const stone = m.onBeforeCompile, key = `${m.customProgramCacheKey()}${RECESS_KEY}`, uRecessShade = { value: shade };
  m.onBeforeCompile = (s, renderer) => {
    stone.call(m, s, renderer);
    s.uniforms.uRecessShade = uRecessShade;
    s.fragmentShader = swap(s.fragmentShader, '#include <common>', '#include <common>\nuniform float uRecessShade;');
    s.fragmentShader = swap(s.fragmentShader, '#include <opaque_fragment>',
      'outgoingLight *= uRecessShade; // the back of a hollow: its share of the light at its mouth\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => key;
  return m;
}

/**
 * 'shade''s shading of a patched stone material `m`: the frame's colour times `shade` (a uniform, its own) after the
 * canyon's mist (the stone patch's, just before the tone mapping) and so before the scene's fog. Its key is its stone's
 * plus SHADE_KEY.
 */
function shadedAfterMist<M extends THREE.MeshStandardMaterial>(m: M, shade: number): M {
  const stone = m.onBeforeCompile, key = `${m.customProgramCacheKey()}${SHADE_KEY}`, uRecessShade = { value: shade };
  m.onBeforeCompile = (s, renderer) => {
    stone.call(m, s, renderer);
    s.uniforms.uRecessShade = uRecessShade;
    s.fragmentShader = swap(s.fragmentShader, '#include <common>', '#include <common>\nuniform float uRecessShade;');
    s.fragmentShader = swap(s.fragmentShader, '#include <tonemapping_fragment>',
      'gl_FragColor.rgb *= uRecessShade; // the back of a hollow, through the mist in front of it\n#include <tonemapping_fragment>');
  };
  m.customProgramCacheKey = () => key;
  return m;
}

/** The walls' riding stone on the canyon cell, in no zone's cast (grey at `gain`), with the zones' mean moss: 'stone''s and 'shade''s. */
function recessStone(s: Surfaces, noise: THREE.Texture, gain: number): THREE.MeshStandardMaterial {
  const m = stonePatch(reliefMaterial(s.set('mazewall')), canyonCell(), wallStoneOpts(s, true), noise);
  m.color.setScalar(gain); // a zone's tint has STONE_GAIN's luma; no zone's cast
  const stone = m.onBeforeCompile;
  m.onBeforeCompile = (sh, renderer) => {
    stone.call(m, sh, renderer);
    sh.uniforms.uMossZone = RECESS_MOSS; // a uniform of its own: the program is the riding stone's as it is
  };
  return m;
}

const linear = (srgb: readonly number[]): THREE.Color => new THREE.Color().setRGB(srgb[0] / 255, srgb[1] / 255, srgb[2] / 255, THREE.SRGBColorSpace);

/**
 * The hide spot's recess in `look` (see the file's head), a new material each call; `shade` (0 to 1, RECESS_SHADE by default)
 * is a lit look's share of its wall's light, and is not read by 'void'. A lit look is meant for a mesh that receives the
 * shadows, as the wall round it does (else the sun lights the recess where it leaves the wall in shade), on a geometry made
 * ready by hideRecessGeometry. On `s`'s texture sets, the session's by default: the walls' own textures, so a lit look
 * uploads none.
 */
export function hideRecessMaterial(look: RecessLook, shade = RECESS_SHADE, s: Surfaces = sessionSurfaces()): THREE.Material {
  if (look === 'void') return new THREE.MeshBasicMaterial({ color: RECESS_VOID });
  if (look !== 'plain' && look !== 'shade' && look !== 'stone') throw new Error(`hideRecess: no look '${String(look)}' (${RECESS_LOOKS.join(', ')})`);
  if (!(shade > 0 && shade <= 1)) throw new Error(`hideRecess: a shade is a share of the wall's light, over 0 and at most 1, not ${shade}`);
  const noise = s.set('mazenoise').map;
  if (look === 'plain') {
    const color = linear((MAZE_SETS.mazewall as TexelSet).flat).multiplyScalar(STONE_GAIN * PLAIN_WEATHER);
    return shaded(stonePatch(new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0 }), canyonCell(), { weather: 'none' }, noise), shade);
  }
  if (look === 'shade') return shadedAfterMist(recessStone(s, noise, STONE_GAIN), shade);
  return recessStone(s, noise, STONE_GAIN * shade); // the hollow's share in its colour: the riding stone's program as it is
}

/**
 * Makes the recess's geometry `g` ready for any look, in place: an `aPart` of 0 on every vertex (no cap and no plinth, as a
 * piece's: render/maze/shapes' pieceGeo), which 'stone''s program reads, so its draws bind one from the first (the build's
 * warm draw sees the vertex layout every later draw has). Its UVs are kept (metres on the face). Twice adds it once. Returns `g`.
 */
export function hideRecessGeometry<G extends THREE.BufferGeometry>(g: G): G {
  if (!g.getAttribute('aPart')) g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count), 1));
  return g;
}

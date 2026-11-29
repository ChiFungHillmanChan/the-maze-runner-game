import * as THREE from 'three';
import { N } from '../../core/grid';
import { SECTORS } from '../../core/sectors';
import { STONE_GAIN } from '../maze/pure/shade';
import { reliefMaterial, stonePatch, wallStoneOpts, type LayoutTexture } from '../maze/stone';
import { MAZE_SETS } from './paint/mazeSets';
import type { TexelSet } from './paint/pbr';
import { sessionSurfaces, type Surfaces } from './surfaces';

// The hide spot's recess (render/props' buildHideSpots: a round-topped crevice on the wall face behind the vines). Today
// it is an unlit MeshBasicMaterial of 0x070605: a void, the same in every light, which beside look C's lit vines reads as
// a black block. Its dark is the hide spot's cue, so a lit recess keeps it: it is lit as the wall round it is (the
// corridor's light, the canyon's sky share, bounce and mist through the maze's stone patch, the placed fog, the lantern),
// and then gets RECESS_SHADE of that light, diffuse and specular alike, as the back of a hollow would. A dark colour alone
// would not do it: a dielectric's specular does not darken with its albedo, so a dark wet recess would shine like its wall.
//
// - 'void': today's, as it is (one line at props.ts can go back to it).
// - 'plain': a flat colour, the walls' mean stone at a wall's foot, on the canyon's sky term alone.
// - 'stone': the walls' own riding stone (render/maze/stone.ts), on the recess's own UVs (its ShapeGeometry's: metres on
//   the face), in relief where Detail distance draws it, weathered as a wall is at its height, in no zone's cast.
//
// A lit recess has no run's layout map (props.ts is handed none), so it reads the canyon from a one-texel map of its own:
// a maze cell (not the Yard: zone 0 is open sky) with no walls, for every cell of the grid. All the stone reads of a cell
// is its zone: stoneOpen (0 here, as for every hide spot, none being in the Yard) and its moss, which 'stone' takes as every
// zone's mean. Each lit look is one program of its own ('mz:' + its stone's options + RECESS_KEY), the same on Low and High:
// the shade is a uniform, so no shade compiles another.

export type RecessLook = 'plain' | 'stone' | 'void';
export const RECESS_LOOKS: readonly RecessLook[] = ['plain', 'stone', 'void'];

/** Today's recess colour (render/props'): the void's. */
export const RECESS_VOID = 0x070605;

/**
 * The share of the wall's light the recess gets. Through three's ACES at the corridor's floor-level walls (display 0.15 at
 * dusk to 0.45 in a noon's shade), it shows 0.25-0.40 of its wall (desktop-3a's bound 1: 0.45 at most) and, at dusk's
 * wall (0.16), about 10/255 over the void (bound 2: 3/255 at least). ACES crushes its toe: a tenth of the light would show
 * as the void by dusk. The pictures (sdd/2026-11-28-graphics-stage3-maze/task-recess-report.md) measure it in the game.
 */
export const RECESS_SHADE = 0.3;

/**
 * 'plain''s darkening of the walls' mean stone: the stone's own weathering at a recess's height (render/maze/stone.ts's
 * rising damp darkens it to 0.52 below its tide line, which stands 0.8-3.2 m up, so over most of the lowest 2 m), so the
 * flat colour is as dark as the stone beside it.
 */
export const PLAIN_WEATHER = 0.6;

/** What a lit recess's program key adds to its stone's ('mz:' + its options): no maze stone is shaded. */
export const RECESS_KEY = '|recess';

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
  cell = { tLayout: { value: tex }, uLayoutN: { value: N }, dispose: () => {} }; // a session's: four bytes, kept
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
 * write, so before the mist and the fog; `more` changes the shader after. Its key is its stone's plus RECESS_KEY.
 */
function shaded<M extends THREE.MeshStandardMaterial>(m: M, shade: number, more: (s: THREE.WebGLProgramParametersWithUniforms) => void = () => {}): M {
  const stone = m.onBeforeCompile, key = `${m.customProgramCacheKey()}${RECESS_KEY}`, uRecessShade = { value: shade };
  m.onBeforeCompile = (s, renderer) => {
    stone.call(m, s, renderer);
    s.uniforms.uRecessShade = uRecessShade;
    s.fragmentShader = swap(s.fragmentShader, '#include <common>', '#include <common>\nuniform float uRecessShade;');
    s.fragmentShader = swap(s.fragmentShader, '#include <opaque_fragment>',
      'outgoingLight *= uRecessShade; // the back of a hollow: its share of the light at its mouth\n#include <opaque_fragment>');
    more(s);
  };
  m.customProgramCacheKey = () => key;
  return m;
}

const linear = (srgb: readonly number[]): THREE.Color => new THREE.Color().setRGB(srgb[0] / 255, srgb[1] / 255, srgb[2] / 255, THREE.SRGBColorSpace);

/**
 * The hide spot's recess in `look` (see the file's head), a new material each call; `shade` (0 to 1, RECESS_SHADE by default)
 * is a lit look's share of its wall's light, and is not read by 'void'. A lit look is meant for a mesh that receives the
 * shadows, as the wall round it does: else the sun lights the recess where it leaves the wall in shade. On `s`'s texture
 * sets, the session's by default: the walls' own textures, so a lit look uploads none.
 */
export function hideRecessMaterial(look: RecessLook, shade = RECESS_SHADE, s: Surfaces = sessionSurfaces()): THREE.Material {
  if (look === 'void') return new THREE.MeshBasicMaterial({ color: RECESS_VOID });
  if (look !== 'plain' && look !== 'stone') throw new Error(`hideRecess: no look '${String(look)}' (${RECESS_LOOKS.join(', ')})`);
  if (!(shade > 0 && shade <= 1)) throw new Error(`hideRecess: a shade is a share of the wall's light, over 0 and at most 1, not ${shade}`);
  const noise = s.set('mazenoise').map;
  if (look === 'plain') {
    const color = linear((MAZE_SETS.mazewall as TexelSet).flat).multiplyScalar(STONE_GAIN * PLAIN_WEATHER);
    return shaded(stonePatch(new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0 }), canyonCell(), { weather: 'none' }, noise), shade);
  }
  const m = stonePatch(reliefMaterial(s.set('mazewall')), canyonCell(), wallStoneOpts(s, true), noise);
  m.color.setRGB(STONE_GAIN, STONE_GAIN, STONE_GAIN); // a zone's tint has this luma; no zone's cast
  return shaded(m, shade, (sh) => {
    sh.uniforms.uMossZone = RECESS_MOSS;
    // The recess is no wall: it has no cap or plinth, so no aPart; a constant, not an attribute left unbound.
    sh.vertexShader = swap(sh.vertexShader, 'attribute float aPart;', 'const float aPart = 0.0;');
  });
}

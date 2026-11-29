import { MASK_SPAN, MASK_TEXELS, grassShare } from './baseMask';
import { fbm, mix, smooth, vnoise } from './noise';
import type { SetSpec, TexelPainter, TexelSet } from './pbr';

// The ground's texture sets, by name: dirt, soil, bark, the paths' edge and the yard's grass mask, ported from look C's
// mockup (mockup-world.html: dirtP, barkP, pathAlpha); and the ending's meadow, which the mockup does not have.
// SETS (sets.ts) takes every family's sets. A name is a plain word, in one family only. Pure: no three.js, no DOM, no
// clock, no Math.random.

type Rgb = readonly [number, number, number];

/** The mockup's dirtP: brown earth with stones large and small and a few dark cracks. */
function dirtP({ base = [0.45, 0.36, 0.26] as Rgb, stone = [0.56, 0.53, 0.48] as Rgb, seed = 51 } = {}): TexelPainter {
  return (u, v, o) => {
    const g = fbm(u, v, 4, 4, 5, seed), f = vnoise(u, v, 128, 128, seed + 2), c = fbm(u, v, 16, 16, 3, seed + 4);
    let val = 0.78 + 0.42 * g + (f - 0.5) * 0.14, h = g * 0.4 + f * 0.08;
    let r = base[0], gg = base[1], b = base[2];
    const s1 = vnoise(u, v, 40, 40, seed + 6), s2 = vnoise(u, v, 90, 90, seed + 8);
    if (s1 > 0.76) {
      const t = smooth(0.76, 0.8, s1);
      h += t * 0.7;
      r = mix(r, stone[0], t);
      gg = mix(gg, stone[1], t);
      b = mix(b, stone[2], t);
    }
    if (s2 > 0.8) {
      const t = smooth(0.8, 0.83, s2);
      h += t * 0.3;
      r = mix(r, stone[0] * 0.9, t);
      gg = mix(gg, stone[1] * 0.9, t);
      b = mix(b, stone[2] * 0.9, t);
    }
    if (Math.abs(c - 0.5) < 0.012) {
      val *= 0.75;
      h -= 0.1;
    }
    o.r = r * val;
    o.g = gg * val;
    o.b = b * val;
    o.h = h;
    o.ro = 0.9;
  };
}

/** The mockup's barkP: ridges between furrows, its grain along v. */
function barkP({ base = [0.3, 0.25, 0.2] as Rgb, seed = 91 } = {}): TexelPainter {
  return (u, v, o) => {
    const w = fbm(u, v, 4, 2, 3, seed), ridge = 1 - Math.abs(Math.sin((u * 10 + w * 1.5) * Math.PI)), f = fbm(u, v, 32, 4, 4, seed + 2);
    const h = ridge * 0.55 + f * 0.45, val = 0.5 + 0.65 * h;
    o.r = base[0] * val;
    o.g = base[1] * val;
    o.b = base[2] * val;
    o.h = h;
    o.ro = 0.95;
  };
}

const dirtPaint = dirtP();
/** The fields' and the herb bed's soil: the dirt at this share of its colour, ridged in furrows. */
const SOIL_SHADE = 0.72;
/** Furrows a copy, running along v, and how high they rise. */
const FURROWS = 8;
const FURROW_RISE = 0.35;
const soilPaint: TexelPainter = (u, v, o) => {
  dirtPaint(u, v, o);
  o.r *= SOIL_SHADE;
  o.g *= SOIL_SHADE;
  o.b *= SOIL_SHADE;
  o.h += FURROW_RISE * Math.sin(2 * Math.PI * FURROWS * u);
};

const barkMockup = barkP({ base: [0.42, 0.35, 0.28] });
/** The mockup's bark turned a quarter, so its grain runs along u: the solid kit's cyl puts u up a trunk. */
const barkPaint: TexelPainter = (u, v, o) => barkMockup(v, u, o);

/** The meadow's colour where its drift and its blades are even: a near white leaning green (display, 0..1). */
const MEADOW_TINT = [0.89, 0.935, 0.86] as const;
/**
 * How far the meadow's tone drifts over metres (some ten per cent either way at the drift's extremes), and how much its
 * blades lighten or darken it.
 */
const MEADOW_DRIFT = 0.32;
const MEADOW_BLADES = 0.1;
const MEADOW_SEED = 61;

/**
 * The ending's slope: short grass seen from standing height, with no blades in geometry (the slope has none, PC8). A
 * detail albedo, its mean near white with a lean to green, so flatGain stays near neutral and the slope's own colours
 * (its green scatter near, its haze far) carry the palette. Over it, a soft tone drift of some ten per cent, two
 * octaves that do not share a lattice (2 and 3 cells a copy, so neither lines up with the copy's repeat), with a
 * faint lean to yellow and to blue-green in its own patches; and short blade streaks, fine and faint, running along v
 * (the slope's run out from the door, so a view down it sees them stand up). No dirt, no stones, no flowers: the drift
 * and the blades only. The height is the blades', for a low normal.
 */
const meadowPaint: TexelPainter = (u, v, o) => {
  const s = MEADOW_SEED;
  const drift = 0.55 * fbm(u, v, 2, 2, 3, s) + 0.45 * fbm(u, v, 3, 3, 3, s + 3), dry = fbm(u, v, 3, 3, 2, s + 5) - 0.5;
  const blade = 0.5 * (vnoise(u, v, 384, 128, s + 7) + vnoise(u, v, 192, 64, s + 9)) - 0.5, grain = vnoise(u, v, 256, 256, s + 11) - 0.5;
  const val = (1 + MEADOW_DRIFT * (drift - 0.5)) * (1 + MEADOW_BLADES * blade) * (1 + 0.03 * grain);
  o.r = MEADOW_TINT[0] * val * (1 + 0.06 * dry);
  o.g = MEADOW_TINT[1] * val;
  o.b = MEADOW_TINT[2] * val * (1 - 0.06 * dry);
  o.h = 0.5 + 0.6 * blade;
  o.ro = 0.95;
};

/**
 * The mockup's pathAlpha, turned so it runs along u and across v: 1 in the middle of v, falling raggedly to 0 at both
 * edges over 0.4 of the way in (`edge` is 0 at an edge and 1 in the middle). Its noise has PATH_CELLS cells along a copy
 * (a metre) and across, and wraps along u. The mockup's paths curved and varied in width; these are straight, so the
 * fall wanders twice as far (PATH_WANDER of the noise, not half), from a little further in. It never starts nearer the
 * edge than PATH_CLEAR, so the outer rows are clear at High and at Low, nor ends past 0.95, so the middle is whole; the
 * mockup's faint speckle over the middle is left out for the same reason.
 */
const PATH_CELLS = 4;
const PATH_WANDER = 1;
const PATH_START = 0.1;
const PATH_CLEAR = 0.04;
const PATH_FALL = 0.4;
const PATH_SEED = 7;
const pathEdge: TexelPainter = (u, v, o) => {
  const edge = Math.min(v, 1 - v) * 2, n = fbm(v, u, PATH_CELLS, PATH_CELLS, 4, PATH_SEED) - 0.5;
  const lo = Math.min(0.95 - PATH_FALL, Math.max(PATH_CLEAR, PATH_START + PATH_WANDER * n));
  o.r = o.g = o.b = smooth(lo, lo + PATH_FALL, edge);
};

/** grassShare over the MASK_SPAN square, u east (+x) and v south (+z), centred on the yard. */
const maskPaint: TexelPainter = (u, v, o) => {
  o.r = o.g = o.b = grassShare((u - 0.5) * MASK_SPAN, (v - 0.5) * MASK_SPAN);
};

/** Paths' dirt: 2 m a copy, as the mockup lays it along its paths (its pbr's 3 is the normal's strength, not metres). */
const dirt: TexelSet = { kind: 'texels', maps: 2, size: 512, metres: 2, strength: 3, rough: 0.95, flat: [117, 97, 75], paint: dirtPaint };
/** The fields' and the herb bed's furrowed soil: 4 m a copy. */
const soil: TexelSet = { kind: 'texels', maps: 2, size: 512, metres: 4, strength: 3, rough: 1, flat: [84, 70, 54], paint: soilPaint };
/** The ending's slope: short grass, 8 m a copy, so no repeat shows down the slope; its normal low. */
const meadow: TexelSet = { kind: 'texels', maps: 2, size: 512, metres: 8, strength: 1, rough: 0.95, flat: [227, 240, 223], paint: meadowPaint };
/** Trunks' and logs' bark, its grain along u: 1.5 m a copy. */
const bark: TexelSet = { kind: 'texels', maps: 2, size: 512, metres: 1.5, strength: 4, rough: 0.9, flat: [83, 69, 55], paint: barkPaint };
/**
 * A path's alpha (three's alphaMap reads green; the value is in every colour channel): on a second UV set, u in metres
 * along the path (a copy a metre), v 0..1 across it. Its material clamps wrapT, so v never wraps round to the far edge.
 */
const pathedge: TexelSet = {
  kind: 'texels', maps: 1, size: 256, height: 64, data: true, metres: 1, strength: 0, rough: 1, flat: [169, 169, 169], paint: pathEdge,
};
/**
 * The grass's share (grassShare) over MASK_SPAN, the same at every quality. It stands in as no grass, not its mean, so
 * nothing grows on a path, a floor or out in the maze before it is painted.
 */
const basemask: TexelSet = {
  kind: 'texels', maps: 1, size: MASK_TEXELS, fixed: true, data: true, metres: MASK_SPAN, strength: 0, rough: 1, flat: [0, 0, 0], paint: maskPaint,
};

export const GROUND_SETS: Readonly<Record<string, SetSpec>> = { dirt, soil, meadow, bark, pathedge, basemask };

import { MASK_SPAN, MASK_TEXELS, grassShare } from './baseMask';
import { fbm, hash2, mix, smooth, vnoise, wrap } from './noise';
import type { SetSpec, TexelPainter, TexelSet } from './pbr';

// The ground's texture sets: paths, soil, bark, the yard's grass mask and the ending's meadow.
// SETS (sets.ts) takes every family's sets. A name is a plain word, in one family only. Pure: no three.js, no DOM, no
// clock, no Math.random.

type Rgb = readonly [number, number, number];

/**
 * Compacted clay. A drifting lattice carries individual chips, each with its own size, tilt and mineral tint.
 * The largest chip and its contact ring fit inside their cell, so we need just one candidate per texel. The
 * colour follows the broken outline while the rounder height rolls off over the dirt pressed up against it.
 */
const dirtPaint: TexelPainter = (u, v, o) => {
  const dry = fbm(u, v, 5, 4, 3, 51) - 0.5, silt = fbm(u, v, 19, 15, 3, 55) - 0.5;
  const x = u + 0.043 * dry, y = v + 0.018 * silt;
  const grain = vnoise(u, v, 211, 213, 53) - 0.5, grit = vnoise(x, y, 96, 87, 59);
  const sx = x * 19, sy = y * 18, ix = Math.floor(sx), iy = Math.floor(sy);
  const a = wrap(ix, 19), b = wrap(iy, 18), size = hash2(a, b, 57);
  let chip = 0, raised = 0, lip = 0, mineral = 0;
  if (size > 0.4) {
    const radius = 0.072 + 0.188 * size * size;
    const dx = (sx - ix - 0.5 + 0.26 * (hash2(a, b, 71) - 0.5)) / radius;
    const dy = (sy - iy - 0.5 + 0.26 * (hash2(a, b, 72) - 0.5)) / radius;
    const tilt = hash2(a, b, 73) - 0.5, skew = dx + tilt * dy;
    // Break one corner off the oval. Bend the height around that facet too, so the light turns with it.
    const facet = skew + (tilt > 0 ? dy : -dy);
    const d2 = Math.max(skew * skew + (1.05 + Math.abs(tilt)) * dy * dy, 1.25 * facet - 0.24);
    if (d2 < 1.7) { // outside 1.35 plus at most 0.34 of edge breakup, even the contact ring is clear
      const edge = d2 + 0.48 * (grit - 0.5) + 0.2 * grain;
      chip = 1 - smooth(0.42, 1, edge);
      lip = (1 - chip) * (1 - smooth(0.8, 1.35, edge));
      raised = (1 - smooth(0.04, 1.35, d2)) * (0.1 + 0.11 * size);
      mineral = 0.34 + 0.18 * hash2(a, b, 74) + 0.14 * grain + 0.07 * facet;
    }
  }
  // Coarse grains catch beside the finer particles. Dry clay splits along the boundaries of the silt.
  const fleck = smooth(0.72, 0.93, grit - 0.28 * silt + 0.18 * grain);
  const crack = (1 - smooth(0, 0.034, Math.abs(silt))) * smooth(-0.06, 0.21, dry);
  const tone = 1 + 0.41 * dry + 0.34 * silt + 0.18 * (grit - 0.5) + 0.2 * grain - 0.23 * lip - 0.27 * crack;
  const dust = 0.445 + 0.15 * silt + 0.14 * dry + 0.09 * grain;
  o.r = mix(mix(0.46 * tone, dust + 0.042, 0.72 * fleck), mineral + 0.036, chip);
  o.g = mix(mix(0.38 * tone, dust, 0.72 * fleck), mineral, chip);
  o.b = mix(mix(0.29 * tone - 0.035 * dry, dust - 0.047, 0.72 * fleck), mineral - 0.039, chip);
  o.h = 0.45 + 0.18 * dry + 0.18 * silt + 0.085 * grain + 0.076 * grit + raised + 0.06 * fleck - 0.047 * crack;
};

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

/** The fields' and the herb bed's soil: the dirt at this share of its colour, ridged in furrows. */
const SOIL_SHADE = 0.72;
/** Furrows a copy, running along v, and how high they rise. */
const FURROWS = 8;
const FURROW_RISE = 0.35;
const soilPaint: TexelPainter = (u, v, o) => {
  dirtPaint(u, v, o);
  // The rows meander slightly. The ridges dry before the troughs, so they still read under cloudy light.
  const row = FURROWS * u + 0.15 * (vnoise(u, v, 4, 7, 83) - 0.5);
  const ridge = Math.sin(2 * Math.PI * row), shade = SOIL_SHADE * (1 + 0.115 * ridge);
  o.r *= shade;
  o.g *= shade;
  o.b *= shade;
  o.h += FURROW_RISE * ridge;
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
 * edge than PATH_CLEAR, so the outer rows are clear at High and at Low, nor ends past 0.95, so the middle is whole.
 * Small clumps and exposed grit break up only the transition, keeping the middle intact.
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
  const cover = smooth(lo, lo + PATH_FALL, edge);
  const clumps = vnoise(u, v, 17, 27, 87), grit = vnoise(u, v, 101, 57, 89);
  o.r = o.g = o.b = cover + cover * (1 - cover) * (0.96 * (clumps - 0.5) + 0.85 * (grit - 0.5));
};

/** grassShare over the MASK_SPAN square, u east (+x) and v south (+z), centred on the yard. */
const maskPaint: TexelPainter = (u, v, o) => {
  o.r = o.g = o.b = grassShare((u - 0.5) * MASK_SPAN, (v - 0.5) * MASK_SPAN);
};

/** Paths' dirt: 2 m a copy, as the mockup lays it along its paths (its pbr's 3 is the normal's strength, not metres). */
const dirt: TexelSet = { kind: 'texels', maps: 2, size: 512, metres: 2, strength: 3, rough: 0.95, flat: [116, 97, 76], paint: dirtPaint };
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

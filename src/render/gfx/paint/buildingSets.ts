import { fbm, hash2, mix, smooth, vnoise, wrap } from './noise';
import type { SetSpec, TexelPainter, TexelSet } from './pbr';

// The buildings' texture sets, by name: masonry, plaster, timber, roof tile and thatch. Look C's ("tiled houses"), ported
// line for line from the approved mockup's painters (mockup-world.html: stoneP, plasterP, woodP, tileP, thatchP) with
// the parameters its materialsBC('c') gives them, so they paint what the user approved; the tests run the mockup's own
// source against these base painters, texel for texel. Each is 512 px at High, square (P19). A wall's set covers 2 m (S3: look C's
// stone is 1024 px over 4 m; this keeps the same density); a roof's, the mockup's roof scale (roof tile 1.2 m, thatch
// 1 m). Finishes pick out lime mortar, trowelled plaster, growth rings at knots and chipped roof courses. The timber's
// grain runs along u, as the solid kit lays u along a beam, a post and a log.
// SETS (sets.ts) takes every family's sets. A name is a plain word, in one family only. Pure: no three.js, no DOM, no
// clock, no Math.random.

type Rgb = readonly [number, number, number];

export interface StoneParams {
  /** The metres one copy covers: the joints, bevels and chips are sized in metres. */
  metres?: number;
  /** Courses over one copy. */
  rows?: number;
  /** Blocks along a course. */
  k?: number;
  joint?: number; bevel?: number; chip?: number; base?: Rgb; vary?: number; hue?: number; lichen?: number; streak?: number;
  seed?: number;
  /** How far each head joint strays from even, in blocks. */
  jit?: number;
}

/** Ashlar: courses of blocks with jittered joints, chipped edges, pits, streaks and lichen (the mockup's stoneP). */
export function masonryP(p: StoneParams = {}): TexelPainter {
  const {
    metres = 4, rows = 4, k = 3, joint = 0.018, bevel = 0.06, chip = 0.03, base = [0.56, 0.53, 0.48], vary = 0.16,
    hue = 0.05, lichen = 0.25, streak = 0.12, seed = 1, jit = 0.35,
  } = p;
  const J = (i: number, r: number): number => (hash2(wrap(i, k), r, seed + 1) - 0.5) * jit;
  return (u, v, o) => {
    const ry = v * rows, r = Math.floor(ry), fy = ry - r, rw = wrap(r, rows);
    const x = u * k + hash2(rw, 3, seed) * k;
    let i = Math.floor(x), jl = J(i, rw), jr = J(i + 1, rw);
    if (x < i + jl) {
      i -= 1;
      jr = jl;
      jl = J(i, rw);
    } else if (x > i + 1 + jr) {
      i += 1;
      jl = jr;
      jr = J(i + 1, rw);
    }
    const left = i + jl, right = i + 1 + jr, bw = ((right - left) * metres) / k, fx = (x - left) / (right - left), bh = metres / rows;
    const id = hash2(wrap(i, k), rw, seed + 2);
    const e = Math.min(fx * bw, (1 - fx) * bw, fy * bh, (1 - fy) * bh) + (fbm(u, v, 24, 24, 3, seed + 3) - 0.5) * chip;
    const surf = fbm(u, v, 8, 8, 5, seed + 4), fine = vnoise(u, v, 128, 128, seed + 5);
    const st = fbm(u, v, 32, 4, 3, seed + 6), li = fbm(u, v, 12, 12, 4, seed + 7);
    if (e < joint) {
      o.h = 0.08 + surf * 0.1 + fine * 0.04;
      const m = 0.34 + surf * 0.12;
      o.r = base[0] * m * 1.08;
      o.g = base[1] * m * 1.05;
      o.b = base[2] * m;
      o.ro = 1;
    } else {
      const b = smooth(joint, joint + bevel, e);
      o.h = 0.35 + 0.4 * b + (surf - 0.5) * 0.35 + (fine - 0.5) * 0.08 + (id - 0.5) * 0.1;
      const pit = vnoise(u, v, 64, 64, seed + 8);
      if (pit > 0.8) o.h -= (pit - 0.8) * 1.2;
      let val = 1 + (id - 0.5) * vary * 2;
      val *= 0.82 + 0.36 * surf;
      val *= 0.8 + 0.2 * b;
      val *= 1 - streak * (st - 0.4) * 2;
      const tone = (hash2(wrap(i, k), rw, seed + 9) - 0.5) * hue * 2;
      o.r = base[0] * val * (1 + tone);
      o.g = base[1] * val;
      o.b = base[2] * val * (1 - tone);
      if (li > 0.6) {
        const t = smooth(0.6, 0.72, li) * lichen;
        o.r = mix(o.r, 0.58, t);
        o.g = mix(o.g, 0.6, t);
        o.b = mix(o.b, 0.4, t);
      }
      o.ro = 0.76 + 0.2 * surf;
    }
  };
}

/** Lime plaster: a broad and a fine unevenness, and faint streaks down it (the mockup's plasterP). */
export function plasterP({ base = [0.83, 0.78, 0.69] as Rgb, seed = 61 } = {}): TexelPainter {
  return (u, v, o) => {
    const g = fbm(u, v, 4, 4, 5, seed), f = fbm(u, v, 24, 24, 3, seed + 2), st = fbm(u, v, 8, 2, 4, seed + 4);
    o.h = g * 0.5 + f * 0.35;
    const val = 0.95 + (g - 0.5) * 0.14 + (f - 0.5) * 0.06 - Math.max(0, st - 0.55) * 0.35;
    o.r = base[0] * val;
    o.g = base[1] * val;
    o.b = base[2] * val;
    o.ro = 0.86 + 0.1 * f;
  };
}

/** Narrow, hand-pointed beds. Slightly bend each course as a whole so the
 * stones above and below still fit. The base painter reserves ro=1 for joints. */
function pointedAshlar(): TexelPainter {
  const stone = masonryP({
    metres: METRES, rows: 5, k: 3, joint: 0.006, bevel: 0.026, chip: 0.023, base: [0.57, 0.54, 0.49],
    vary: 0.12, hue: 0.04, lichen: 0.1, streak: 0.035, seed: 2,
  });
  return (u, v, o) => {
    const split = fbm(u, v, 9, 12, 3, 431) - 0.5;
    const grit = vnoise(u, v, 223, 223, 432) - 0.5;
    stone(u + 0.007 * split, v + 0.017 * split + 0.003 * grit, o);
    const sand = vnoise(u, v, 78, 93, 433) - 0.5;
    if (o.ro === 1) {
      const lime = 0.39 + 0.15 * sand + 0.13 * grit;
      o.r = lime;
      o.g = lime * 0.94;
      o.b = lime * 0.83;
      o.h += 0.19 + 0.1 * grit;
      return;
    }
    // Worn high spots pick up light, friable patches keep a dull, pitted crust.
    const pit = smooth(0.25, 0.49, sand + 0.53 * grit);
    const seam = smooth(0.04, 0, Math.abs(split + 0.07 * sand)) * smooth(0.76, 0.92, o.h);
    const fleck = 0.09 * grit - 0.106 * pit + 0.094 * split + 0.058 * seam;
    o.r += fleck;
    o.g += fleck;
    o.b += fleck - 0.04 * split;
    o.ro = Math.min(1, o.ro + 0.11 * pit + 0.12 * sand - 0.08);
    o.h += 0.043 * grit - 0.076 * pit + 0.08 * split;
  };
}

/** A thin lime wash over a coarser sandy render. The trowel leaves shallow
 * overlapping ridges. Where the wash flakes, expose the warmer aggregate. */
function limewash(): TexelPainter {
  const plaster = plasterP();
  return (u, v, o) => {
    plaster(u, v, o);
    const grit = vnoise(u, v, 237, 237, 453) - 0.5;
    const sand = vnoise(u, v, 93, 93, 454) - 0.5;
    const pass = fbm(u, v + 0.09 * o.h, 7, 18, 3, 455) - 0.5;
    const ridge = smooth(0.06, 0, Math.abs(pass + 0.07 * sand));
    const worn = smooth(0.22, 0.36, 0.44 - o.h + 0.28 * sand - 0.35 * pass + 0.19 * grit);
    const tint = 0.064 * grit + 0.043 * sand + 0.078 * pass + 0.027 * ridge;
    o.r += tint - 0.11 * worn;
    o.g += tint - 0.136 * worn;
    o.b += tint - 0.16 * worn;
    o.h += 0.12 * grit + 0.11 * sand + 0.065 * ridge - 0.15 * worn;
  };
}

/** The mockup's woodP as it wrote it: planks side by side along u, their grain along v. */
function woodAlongV({ planks = 4, gaps = true, base = [0.42, 0.29, 0.18] as Rgb, grey = 0, seed = 71, knots = true }): TexelPainter {
  return (u, v, o) => {
    const x = u * planks, i = Math.floor(x), fx = x - i, id = hash2(wrap(i, planks), 0, seed);
    const warp = fbm(u, v, 4, 2, 3, seed + 1);
    const grain = 0.5 + 0.5 * Math.sin((fx * 5 + warp * 3 + id * 7) * Math.PI * 2);
    const fine = vnoise(u, v, 256, 6, seed + 2);
    const gap = gaps ? Math.min(fx, 1 - fx) : 1;
    let val = 0.85 + (id - 0.5) * 0.3 + (grain - 0.5) * 0.22 + (fine - 0.5) * 0.3;
    if (knots && vnoise(u, v, 6, 3, seed + 3) > 0.86) val *= 0.75;
    let h = 0.55 + grain * 0.15 + fine * 0.2;
    if (gap < 0.02) {
      val *= 0.3;
      h = 0.05;
    } else {
      h *= 0.6 + 0.4 * smooth(0.02, 0.07, gap);
    }
    let r = base[0] * val, g = base[1] * val, b = base[2] * val;
    const gr = grey * (0.6 + 0.8 * fbm(u, v, 3, 6, 3, seed + 4));
    r = mix(r, 0.46 * val, gr);
    g = mix(g, 0.44 * val, gr);
    b = mix(b, 0.4 * val, gr);
    o.r = r;
    o.g = g;
    o.b = b;
    o.h = h;
    o.ro = 0.72 + 0.22 * fine;
  };
}

/**
 * Timber: `planks` planks stacked across v, gaps between them, the grain along u (the mockup's woodP with u and v
 * swapped). Plank i fills v from i / planks to (i + 1) / planks; a beam cut from one plank takes a band inside it.
 */
export function timberP(p: { planks?: number; gaps?: boolean; base?: Rgb; grey?: number; seed?: number; knots?: boolean } = {}): TexelPainter {
  const wood = woodAlongV(p);
  return (u, v, o) => wood(v, u, o);
}

/** Five oak planks. The first is also the narrow strip cut for the house beams, so keep its knot inside their band. */
function weatheredTimber(): TexelPainter {
  // Knot centres and radii in UV over the two metre repeat. Tilt is the rise along the grain.
  const knots = [
    { u: 0.32, v: 0.092, rx: 0.028, ry: 0.014, tilt: -0.12 },
    { u: 0.76, v: 0.335, rx: 0.018, ry: 0.011, tilt: 0.16 },
    { u: 0.99, v: 0.481, rx: 0.034, ry: 0.019, tilt: 0.07 },
    { u: 0.49, v: 0.665, rx: 0.015, ry: 0.009, tilt: -0.19 },
    { u: 0.14, v: 0.924, rx: 0.024, ry: 0.016, tilt: 0.05 },
  ];
  const oak = timberP({ planks: knots.length, base: [0.4, 0.29, 0.19], grey: 0.35, seed: 75, knots: false });
  return (u, v, o) => {
    const row = v * knots.length, i = Math.floor(row), k = knots[wrap(i, knots.length)];
    const face = smooth(0.07, 0.12, Math.min(row - i, i + 1 - row));
    if (!face) return oak(u, v, o);
    const du = u - k.u - Math.round(u - k.u), dv = v - Math.floor(v) - k.v;
    const drift = vnoise(u, v, 39, 61, 87) - 0.5;
    const x = du / k.rx, y = (dv - du * k.tilt) / k.ry + 0.45 * drift;
    const radius = Math.sqrt(x * x + y * y);
    // Pull the sampling coordinate in toward the centre to curl the long fibres around the heart.
    // The pull ends inside the plank, leaving both the gap and its bevel at the original coordinates.
    const grainV = v + 0.0015 * drift * face - k.ry * y * 0.79 * smooth(3.1, 0.75, radius);
    oak(u, grainV, o);
    const heart = smooth(0.93, 0.42, radius);
    const rim = smooth(0.28, 0.04, Math.abs(radius - 0.95));
    const fibres = vnoise(u, grainV, 12, 151, 88);
    const split = face * smooth(0.8, 0.94, fibres + 0.15 * drift);
    const wear = face * smooth(0.34, 0.04, fibres) * (0.6 + drift);
    const shade = 1 + 0.14 * wear + 0.14 * drift * face - 0.36 * heart - 0.32 * rim - 0.32 * split;
    o.r *= shade;
    o.g *= shade;
    o.b *= shade;
    o.h = Math.max(0, o.h - 0.08 * heart - 0.15 * rim - 0.16 * split);
    o.ro = Math.min(1, o.ro - 0.06 * wear - 0.21 * heart + 0.13 * (rim + split));
  };
}

/**
 * Clay tiles in overlapping rows, `rows` rows and four tiles a copy, offset every other row; v runs up the slope (the
 * mockup's tileP, whose 5 rows are the default). With an even count the offsets repeat across the seam; with an odd
 * one two rows meet there unstaggered.
 */
export function tileP({ base = [0.6, 0.31, 0.2] as Rgb, rows = 5, seed = 81 } = {}): TexelPainter {
  return (u, v, o) => {
    const ry = v * rows, r = Math.floor(ry), t = ry - r, x = u * 4 + wrap(r, 2) * 0.5, c = Math.floor(x), fx = x - c;
    const id = hash2(wrap(c, 4), wrap(r, rows), seed), prof = Math.sin(fx * Math.PI), gap = Math.min(fx, 1 - fx);
    let h = (1 - t) * 0.55 + prof * 0.3 + (id - 0.5) * 0.05;
    let val = 0.86 + (id - 0.5) * 0.34 + (fbm(u, v, 8, 8, 4, seed + 2) - 0.5) * 0.3;
    val *= 0.55 + 0.45 * smooth(1, 0.78, t);
    if (gap < 0.03) {
      val *= 0.4;
      h -= 0.25;
    }
    let rr = base[0] * val, gg = base[1] * val, bb = base[2] * val;
    const moss = fbm(u, v, 6, 6, 4, seed + 4);
    if (moss > 0.58) {
      const m = smooth(0.58, 0.72, moss) * 0.8;
      rr = mix(rr, 0.3 * val, m);
      gg = mix(gg, 0.33 * val, m);
      bb = mix(bb, 0.17 * val, m);
    }
    o.r = rr;
    o.g = gg;
    o.b = bb;
    o.h = h;
    o.ro = 0.62 + 0.25 * moss;
  };
}

/** Thatch: four layered courses a copy of fine straws along v; v runs up the slope (the mockup's thatchP). */
export function thatchP({ base = [0.86, 0.68, 0.38] as Rgb, seed = 101 } = {}): TexelPainter {
  return (u, v, o) => {
    const ry = v * 4, t = ry - Math.floor(ry), s = vnoise(u, v, 180, 6, seed), s2 = vnoise(u, v, 60, 3, seed + 2);
    const h = (1 - t) * 0.5 + s * 0.35 + s2 * 0.15;
    let val = 0.75 + 0.35 * s + 0.15 * s2;
    val *= 0.62 + 0.38 * smooth(1, 0.6, t);
    o.r = base[0] * val;
    o.g = base[1] * val;
    o.b = base[2] * val;
    o.h = h;
    o.ro = 0.95;
  };
}

/** Bent reeds overlap the row below by varying amounts. Noise repeats at
 * integer frequencies, so a cut end at one edge continues into the next tile. */
function weatheredThatch(): TexelPainter {
  const straw = thatchP();
  return (u, v, o) => {
    const drift = vnoise(u, v, 7, 3, 501) - 0.5;
    const x = u + 0.022 * drift;
    const bundle = vnoise(x, v, 15, 4, 502) - 0.5;
    const reed = vnoise(x, v, 108, 5, 503) - 0.5;
    const overlap = v + 0.076 * bundle + 0.044 * reed;
    straw(x, overlap, o);
    const weather = smooth(0.16, 0.8, 0.48 + drift + 0.35 * bundle);
    const shade = 0.79 + 0.33 * bundle + 0.16 * reed + 0.09 * drift;
    o.r *= shade;
    o.g *= shade * (0.98 + 0.055 * weather);
    o.b *= shade * (0.97 + 0.54 * weather);
    o.h = Math.max(0, Math.min(1, o.h + 0.14 * bundle + 0.12 * reed));
  };
}

/** Firing pits and worn lips in the clay. Keep the original joints and moss. */
function weatheredTile(): TexelPainter {
  const clay = tileP({ rows: 6 });
  return (u, v, o) => {
    clay(u, v, o);
    const grain = vnoise(u, v, 155, 141, 514) - 0.5;
    const firing = vnoise(u, v, 22, 26, 515);
    const overlap = wrap(v * 6, 1);
    const nick = (1 - smooth(0.028, 0.1, overlap)) * smooth(0.64, 0.9, firing + 0.43 * grain);
    const tint = 0.94 + 0.12 * firing + 0.09 * grain;
    o.r *= tint * (1 - 0.16 * nick);
    o.g *= tint * (1 + 0.1 * nick);
    o.b *= tint * (1 + 0.28 * nick);
    o.h -= 0.155 * nick + 0.034 * grain;
    o.ro = Math.min(1, o.ro + 0.14 * grain + 0.12 * nick);
  };
}

/** The metres one copy of a wall's set covers: 512 px over 2 m at High, look C's density (S3, P13). */
const METRES = 2;
/**
 * The roofs' copies, at the mockup's own scale (its roofSlabs project at 1 m a copy): roof tile 1.2 m, so P21's six
 * courses are 0.2 m and its tiles 0.3 m wide, near the mockup's; thatch the mockup's 1 m. Only the repeat: a set's
 * metres reach no painter here, so the painted bytes are the same.
 */
const TILE_METRES = 1.2;
const THATCH_METRES = 1;

/**
 * A building set at 512 px. rough: the material's roughness for a set of 2 maps; for a set of 3, its painted roughness's
 * mean, which its stand-in wears. flat: its albedo's painted mean at 512, the stand-in colour.
 */
const set = (maps: 2 | 3, strength: number, rough: number, flat: TexelSet['flat'], paint: TexelPainter, metres = METRES): TexelSet =>
  ({ kind: 'texels', size: 512, maps, metres, strength, rough, flat, paint });

export const BUILDING_SETS: Readonly<Record<string, SetSpec>> = {
  // Look C's stone, with 5 courses over 2 m so a 0.55 m plinth shows more than one.
  masonry: set(3, 6, 0.8, [143, 135, 121], pointedAshlar()),
  plaster: set(2, 1.6, 0.9, [200, 188, 166], limewash()),
  timber: set(3, 3, 0.83, [88, 72, 56], weatheredTimber()),
  // Six courses a copy, so the stagger repeats across the seam (P21; the mockup's five break it there): 0.2 m each.
  rooftile: set(3, 4, 0.75, [114, 63, 40], weatheredTile(), TILE_METRES),
  thatch: set(2, 2.5, 0.95, [160, 128, 87], weatheredThatch(), THATCH_METRES),
};

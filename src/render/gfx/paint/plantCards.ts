import { clamp01, mix } from './noise';
import type { CardSet, SetSpec } from './pbr';

// The trees' cards, by name: leaves and pine needles, ported from look C's mockup (mockup-world.html, foliageTex) and
// drawn without a canvas: each stamp fills the texels whose centres its shape covers, so every texel is cut out or
// clear, with no fringe.
// SETS (sets.ts) takes every family's sets. A name is a plain word, in one family only. Pure: no three.js, no DOM, no
// clock, no Math.random.

type Rgb = readonly [number, number, number];
type Put = (x: number, y: number, r: number, g: number, b: number) => void;

/** The mockup's rgb(c, s): each channel scaled, at most 255, floored. */
const shade = (c: Rgb, s: number): Rgb => [Math.min(255, c[0] * s) | 0, Math.min(255, c[1] * s) | 0, Math.min(255, c[2] * s) | 0];
const hex = (n: number): Rgb => [(n >> 16) & 255, (n >> 8) & 255, n & 255];

/** A line `w` wide from (x0, y0) to (x1, y1), round at both ends. */
function line(put: Put, x0: number, y0: number, x1: number, y1: number, w: number, c: Rgb): void {
  const r = w / 2, dx = x1 - x0, dy = y1 - y0, len2 = dx * dx + dy * dy;
  for (let y = Math.floor(Math.min(y0, y1) - r); y <= Math.max(y0, y1) + r; y++) {
    for (let x = Math.floor(Math.min(x0, x1) - r); x <= Math.max(x0, x1) + r; x++) {
      const px = x + 0.5 - x0, py = y + 0.5 - y0, t = len2 > 0 ? clamp01((px * dx + py * dy) / len2) : 0;
      const ex = px - t * dx, ey = py - t * dy;
      if (ex * ex + ey * ey <= r * r) put(x, y, c[0], c[1], c[2]);
    }
  }
}

/**
 * A filled ellipse centred at (cx, cy): `a` along the angle `rot`, `b` across it. `colour` gives each texel's colour
 * from where it lies in the ellipse's own frame (lx along, ly across), or null to trim the outline.
 */
function ellipse(put: Put, cx: number, cy: number, a: number, b: number, rot: number, colour: (lx: number, ly: number) => Rgb | null): void {
  const c = Math.cos(rot), s = Math.sin(rot), ex = Math.hypot(a * c, b * s), ey = Math.hypot(a * s, b * c);
  for (let y = Math.floor(cy - ey); y <= cy + ey; y++) {
    for (let x = Math.floor(cx - ex); x <= cx + ex; x++) {
      const px = x + 0.5 - cx, py = y + 0.5 - cy, lx = px * c + py * s, ly = -px * s + py * c;
      if ((lx * lx) / (a * a) + (ly * ly) / (b * b) > 1) continue;
      const k = colour(lx, ly);
      if (k) put(x, y, k[0], k[1], k[2]);
    }
  }
}

// --- Leaves: a twiggy spray of 170 leaves on a 512 card (the mockup's foliageTex, kind 'leaf') -------------------------

const LEAF_SIZE = 512;
const LEAF_COUNT = 170;
const LEAF_LEN: readonly [number, number] = [46, 84];
const LEAF_PALETTE: readonly Rgb[] = [[70, 98, 42], [88, 112, 46], [60, 84, 38], [104, 116, 52]];
const TWIG = hex(0x4a3a28);
const TWIGS = 7;
/** The envelope's half-width as a fraction of its length, before tapering at both ends. */
const LEAF_HALF_WIDTH = 0.30;
/** How dark the leaf is at its base and how light at its tip. */
const LEAF_BASE = 0.7;
const LEAF_TIP = 1.12;
/** Segments a twig's curve is drawn in. */
const TWIG_STEPS = 16;

/** The mockup's seven twigs out from the middle, each a curve that bends as it goes; drawn under the leaves. */
function twigs(rand: () => number, put: Put): void {
  const cx = LEAF_SIZE / 2, cy = LEAF_SIZE / 2;
  for (let i = 0; i < TWIGS; i++) {
    const a = rand() * Math.PI * 2;
    const qx = cx + Math.cos(a + 0.4) * LEAF_SIZE * 0.2, qy = cy + Math.sin(a + 0.4) * LEAF_SIZE * 0.2;
    const ex = cx + Math.cos(a) * LEAF_SIZE * 0.43, ey = cy + Math.sin(a) * LEAF_SIZE * 0.43;
    let px = cx, py = cy;
    for (let k = 1; k <= TWIG_STEPS; k++) {
      const t = k / TWIG_STEPS, u = 1 - t;
      const x = u * u * cx + 2 * u * t * qx + t * t * ex, y = u * u * cy + 2 * u * t * qy + t * t * ey;
      line(put, px, py, x, y, 3, TWIG);
      px = x;
      py = y;
    }
  }
}

/**
 * Leaf i: the mockup's, in its order of draws from the sequence (where, how long, which way, which green, how bright),
 * turning outward from the middle. Leaf 0 lays the twigs first, as the mockup does before its leaves.
 */
function leafStamp(i: number, rand: () => number, put: Put): void {
  if (i === 0) twigs(rand, put);
  const cx = LEAF_SIZE / 2, cy = LEAF_SIZE / 2;
  const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * LEAF_SIZE * 0.42, x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
  const L = LEAF_LEN[0] + rand() * (LEAF_LEN[1] - LEAF_LEN[0]), rot = a + (rand() - 0.5) * 1.3;
  const c = LEAF_PALETTE[(rand() * LEAF_PALETTE.length) | 0], s = 0.72 + rand() * 0.42;
  const dark = shade(c, s * LEAF_BASE), light = shade(c, s * LEAF_TIP);
  const tint: [number, number, number] = [0, 0, 0];
  ellipse(put, x, y, L / 2, L * LEAF_HALF_WIDTH, rot, (lx, ly) => {
    // A broad shoulder and a pointed tip. The angled veins end in tiny
    // teeth, so the outline and interior agree even on the half-size card.
    const t = lx / L + 0.5, across = Math.abs(ly) / L;
    const vein = 6 * (t - across * 0.87), offset = Math.abs(vein - Math.round(vein));
    const half = LEAF_HALF_WIDTH * 4 * t * (1 - t) * (1.23 - 0.43 * t);
    if (across > half * (1 - 0.10 * offset)) return null;
    // Light catches one half of the fold and its ridge. The smaller ribs
    // turn into mottled colour in the distance without more texture reads.
    const fold = ly > 0 ? 1.08 : 0.87;
    const rib = Math.abs(ly) < 0.65 ? 1.3 : fold + Math.max(0, 0.14 - offset);
    for (let k = 0; k < 3; k++) tint[k] = mix(dark[k], light[k], t) * rib;
    return tint;
  });
}

const leaf: CardSet = {
  kind: 'card', size: LEAF_SIZE, count: LEAF_COUNT, seed: 5, flat: [68, 86, 37], stamp: leafStamp,
};

// --- Needles: a pine bough on a 256 × 512 card, its stem from the top (at the trunk) to the tip ------------------------

const NEEDLE_W = 256;
const NEEDLE_H = 512;
const NEEDLE_PALETTE: readonly Rgb[] = [[46, 70, 40], [58, 84, 46], [38, 60, 36], [70, 92, 52]];
const STEM = hex(0x4b3b26);
const NEEDLE_TWIGS = 15;
/** The dark mass under the needles, along each twig and down the stem. */
const UNDER = shade(NEEDLE_PALETTE[2], 0.75);

/** Twigs alternate along a narrowing bough. Stagger the spacing, angle and
 * length to break up straight rows of parallel needles. */
const BOUGH: readonly (readonly [number, number, number, number])[] = Array.from({ length: NEEDLE_TWIGS }, (_, i) => {
  const cx = NEEDLE_W / 2, side = i % 2 ? 1 : -1;
  const y = NEEDLE_H * (0.05 + i * 0.061 + 0.017 * Math.sin(i * 2.3));
  const L = NEEDLE_W * (0.42 - i * 0.019) * (0.94 + 0.11 * Math.cos(i * 1.4));
  return [cx, y, cx + side * L, y + L * (0.58 + 0.25 * Math.sin(i * 2.7))] as const;
});

/** The mockup's `fat`: n pairs of needles along a twig, 2.6 texels wide, shorter toward its end. */
function needles(rand: () => number, put: Put, x0: number, y0: number, x1: number, y1: number, n: number, L: number): void {
  const ang = Math.atan2(y1 - y0, x1 - x0);
  for (let i = 0; i < n; i++) {
    const t = i / n, x = mix(x0, x1, t), y = mix(y0, y1, t);
    for (const side of [-1, 1]) {
      const a = ang + side * (0.53 + rand() * 0.71 - 0.31 * t), l = L * (0.58 + rand() * 0.72) * (1 - t * 0.28);
      const c = NEEDLE_PALETTE[(rand() * NEEDLE_PALETTE.length) | 0];
      // Pale new growth at the ends of older, darker branches.
      line(put, x, y, x + Math.cos(a) * l, y + Math.sin(a) * l, 2.6, shade(c, 0.62 + rand() * 0.5 + 0.25 * t));
    }
  }
}

/**
 * The bough in the mockup's order, a stamp a piece so no step is the whole of it: stamps 0 to 14 the dark mass along
 * each twig; stamp 15 the mass down the stem, then the stem; stamps 16 to 30 each twig with its 22 pairs of needles;
 * stamp 31 the stem's 70 pairs.
 */
function needleStamp(i: number, rand: () => number, put: Put): void {
  const cx = NEEDLE_W / 2, blob = (x: number, y: number, r: number) => ellipse(put, x, y, r, r * 0.8, 0, () => UNDER);
  if (i < NEEDLE_TWIGS) {
    const [x0, y0, x1, y1] = BOUGH[i];
    for (let k = 0; k < 7; k++) blob(mix(x0, x1, k / 7), mix(y0, y1, k / 7), 15 * (1 - (k / 7) * 0.5));
  } else if (i === NEEDLE_TWIGS) {
    for (let k = 0; k < 16; k++) blob(cx, (k / 16) * NEEDLE_H * 0.95, 16 * (1 - k / 22));
    line(put, cx, 0, cx, NEEDLE_H * 0.97, 4, STEM);
  } else if (i <= 2 * NEEDLE_TWIGS) {
    const [x0, y0, x1, y1] = BOUGH[i - NEEDLE_TWIGS - 1];
    line(put, x0, y0, x1, y1, 2.4, STEM);
    needles(rand, put, x0, y0, x1, y1, 22, 26);
  } else {
    needles(rand, put, cx, 0, cx, NEEDLE_H * 0.97, 70, 28);
  }
}

const needle: CardSet = {
  kind: 'card', size: NEEDLE_W, height: NEEDLE_H, count: 2 * NEEDLE_TWIGS + 2, seed: 6, flat: [48, 70, 40], stamp: needleStamp,
};

export const PLANT_CARDS: Readonly<Record<string, SetSpec>> = { leaf, needle };

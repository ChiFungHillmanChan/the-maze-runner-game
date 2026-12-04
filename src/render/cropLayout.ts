import { BASE_PROPS, type BaseProp } from '../core/baseLayout';
import { mulberry32 } from '../core/rng';
import type { Tier } from './quality';
import { jitter, propYaw } from './base';
import { TUFT_HEIGHT } from './cropPlants';
import { WHEAT_LOOKS, earRise, type Stalk } from './wheat';

// Where the fields' plants stand (base detail part 5), worked out once, in the world: rows along the ridges, each plant
// with its own scale, turn, lean and tone, a few gaps. Pure: the same layout every build, which tests read for heights,
// footprints and counts. The order of each list is shuffled (seeded), so the first n of it, the share a lighter preset
// draws (DENSITY), are spread over the whole field, thinner, never a field half full.

/** The fields, field1..field4: beds[i] is FIELDS[i]'s. Each grows its own crop: wheat, cabbages, beans on poles, squash. */
export const FIELDS: readonly BaseProp[] = BASE_PROPS.filter((p) => p.kind === 'field');
/** The crops, by field. */
export const CROPS = ['wheat', 'cabbage', 'beans', 'squash'] as const;
export type Crop = (typeof CROPS)[number];
/** The field of beans: its poles stand always (people/cover). */
export const POLES = 'field3';

/** Metres between the plants along a row, by crop (Phase 1's). */
export const STEP: Readonly<Record<Crop, number>> = { wheat: 0.3, cabbage: 0.55, beans: 0.6, squash: 1.0 };
/** The ridges' crest, where a planted row stands; their width across, at their foot. */
export const RIDGE_TOP = 0.16;
export const RIDGE_WIDTH = 0.7;
/** How far in from a field's ends the ridges stop. */
export const RIDGE_END = 0.3;
/** A bean pole: its height and its foot (it stands from the ground, its top under 1 m). */
export const POLE_TOP = 0.96;
/** A pole's tufts of vine, one above another: where each starts up the pole. */
export const TUFT_AT: readonly number[] = [RIDGE_TOP + 0.01, RIDGE_TOP + 0.23, RIDGE_TOP + 0.45];

/** The share of each list a preset draws: Low half, Medium three quarters, High (and Ultra) all. */
export const DENSITY: Readonly<Record<Tier, number>> = { low: 0.5, medium: 0.75, high: 1 };
/** How many of `n` a preset of tier `tier` draws: never none of some. */
export const densityCount = (n: number, tier: Tier): number => (n === 0 ? 0 : Math.max(1, Math.ceil(n * DENSITY[tier])));

/** The rows across field `p`, in its frame: their z, a metre apart, filling its depth. */
export const rowsOf = (p: BaseProp): number[] => {
  const rows = Math.floor(p.d - 0.5);
  return Array.from({ length: rows }, (_, r) => -((rows - 1) / 2) + r);
};

/** The plants along row `r` (at `z`) of field `p`, `step` apart: Phase 1's spacing, jittered. In its frame. */
export function rowPlants(p: BaseProp, r: number, z: number, step: number): { x: number; z: number; i: number }[] {
  const n = Math.floor((p.w - 1.6) / step);
  return Array.from({ length: n + 1 }, (_, i) => ({
    x: -(n * step) / 2 + i * step + (jitter(r, i) - 0.5) * step * 0.3,
    z: z + (jitter(i, r + 7) - 0.5) * 0.12,
    i,
  }));
}

/** Field `p`'s frame point (x, z) in the world. */
export function inWorld(p: BaseProp, x: number, z: number): { x: number; z: number } {
  const a = propYaw(p), c = Math.cos(a), s = Math.sin(a);
  return { x: p.x + c * x + s * z, z: p.z - s * x + c * z };
}

/** Where field `p`'s bean poles stand, in the world: one a plant along each row (Phase 1's beans). */
export function polesOf(p: BaseProp): { x: number; z: number }[] {
  return rowsOf(p).flatMap((z, r) => rowPlants(p, r, z, STEP.beans).map((s) => inWorld(p, s.x, s.z)));
}

/** One instanced plant: its foot in the world, its turn, scale and lean (rad, about x before the turn), its tone. */
export interface Plant {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  lean: number;
  /** Its colour's multiplier, about 1. */
  tone: number;
  /** A tint toward yellow (0..1), for a plant a little paler or older than the rest. */
  pale: number;
}

/** `list` shuffled by `seed` (Fisher–Yates on mulberry32): the same order every build. */
export function shuffled<T>(list: readonly T[], seed: number): T[] {
  const out = [...list], rng = mulberry32(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** What each stage of each crop draws with instanced plants (the wheat is stalks: wheatStalks). */
export type PlantStage = 'weeds' | 'sown' | 'ripe' | 'cut';

const seedOf = (field: number, stage: string): number => 977 * (field + 1) + [...stage].reduce((a, c) => a * 31 + c.charCodeAt(0), 7);

/**
 * The plants of `stage` in field `field` (0..3), in the world, shuffled. Rows follow the ridges (along the field's x, a
 * metre apart); a crop's plants stand on the ridge's crest, `STEP` apart, and a few are missing. Bean tufts climb the
 * poles, three to a pole; a bean seedling and its stubble stand at a pole's foot. Weeds are scattered over the bare soil.
 */
export function plantsOf(field: number, stage: PlantStage): Plant[] {
  const p = FIELDS[field], crop = CROPS[field], rng = mulberry32(seedOf(field, stage)), yaw0 = propYaw(p);
  const out: Plant[] = [];
  const add = (x: number, y: number, z: number, scale: number, lean: number): void => {
    const w = inWorld(p, x, z);
    out.push({ x: w.x, y, z: w.z, yaw: yaw0 + rng() * Math.PI * 2, scale, lean, tone: 0.88 + rng() * 0.24, pale: rng() < 0.15 ? 0.3 + rng() * 0.4 : rng() * 0.12 });
  };
  if (stage === 'weeds') {
    // Scattered, in loose patches: a weed every couple of square metres, more where a patch is.
    const n = Math.round((p.w * p.d) / 2.2);
    for (let i = 0; i < n; i++) {
      const cx = (rng() - 0.5) * (p.w - 1), cz = (rng() - 0.5) * (p.d - 1);
      add(cx, 0.03, cz, 0.7 + rng() * 0.7, (rng() - 0.5) * 0.3);
      if (rng() < 0.4) add(cx + (rng() - 0.5) * 0.4, 0.03, cz + (rng() - 0.5) * 0.4, 0.5 + rng() * 0.5, (rng() - 0.5) * 0.3);
    }
    return shuffled(out, seedOf(field, 'order-weeds'));
  }
  if (crop === 'wheat') throw new RangeError('the wheat is drawn by stalks: wheatStalks');
  rowsOf(p).forEach((z, r) => {
    for (const s of rowPlants(p, r, z, STEP[crop])) {
      const gap = rng();
      if (crop === 'beans') {
        if (stage === 'ripe') {
          // Every pole carries its vine; a tuft now and then is missing.
          for (const y of TUFT_AT) if (rng() > 0.06) add(s.x, y, s.z, 0.9 + rng() * 0.2, (rng() - 0.5) * 0.08);
        } else if (gap > 0.08) add(s.x + (stage === 'sown' ? 0.07 : 0), RIDGE_TOP - 0.01, s.z, 0.85 + rng() * 0.3, (rng() - 0.5) * 0.2);
        continue;
      }
      if (gap < (stage === 'cut' ? 0.15 : 0.05)) continue; // a few gaps: one that failed, one taken early
      const x = s.x + (rng() - 0.5) * 0.06, zz = s.z + (rng() - 0.5) * 0.06;
      const scale = stage === 'sown' ? 0.75 + rng() * 0.5 : 0.85 + rng() * 0.3;
      add(x, RIDGE_TOP - 0.02, zz, scale, (rng() - 0.5) * (crop === 'squash' ? 0.08 : 0.14));
    }
  });
  return shuffled(out, seedOf(field, `order-${stage}`));
}

/** Each wheat stage's clumps: metres between them along the ridge, stalks in each, and its stalks' height range above the ridge. */
export const WHEAT_CLUMPS: Readonly<Record<'sown' | 'ripe' | 'cut', { step: number; stalks: number; spread: number; low: number; high: number; lines: readonly number[] }>> = {
  sown: { step: 0.09, stalks: 3, spread: 0.03, low: 0.08, high: 0.17, lines: [-0.08, 0.08] },
  ripe: { step: 0.24, stalks: 5, spread: 0.05, low: 0.52, high: 0.66, lines: [-0.15, 0, 0.15] },
  cut: { step: 0.2, stalks: 5, spread: 0.05, low: 0.05, high: 0.11, lines: [-0.12, 0.12] },
};

/** The top of the tallest stalk of a wheat stage, ear and all, over the ground: what "nothing passes 1 m" is held to. */
export function wheatTop(stage: 'sown' | 'ripe' | 'cut'): number {
  return RIDGE_TOP + WHEAT_CLUMPS[stage].high + earRise(WHEAT_LOOKS[stage]);
}

/**
 * The wheat field's stalks at `stage`, in the world, shuffled: clumps along each ridge's crest (lines of them a
 * little apart, as a drill sows), each a few stalks round a point, leaning a little out from it; a few clumps missing.
 */
export function wheatStalks(stage: 'sown' | 'ripe' | 'cut'): Stalk[] {
  const field = CROPS.indexOf('wheat'), p = FIELDS[field], k = WHEAT_CLUMPS[stage], rng = mulberry32(seedOf(field, `wheat-${stage}`));
  const half = (p.w - 2 * RIDGE_END) / 2 - 0.2, out: Stalk[] = [];
  for (const z of rowsOf(p)) {
    for (const line of k.lines) {
      for (let x = -half; x <= half; x += k.step) {
        if (rng() < 0.05) continue;
        const cx = x + (rng() - 0.5) * k.step * 0.6, cz = z + line + (rng() - 0.5) * 0.06;
        for (let i = 0; i < k.stalks; i++) {
          const a = rng() * Math.PI * 2, d = Math.sqrt(rng()) * k.spread, w = inWorld(p, cx + Math.cos(a) * d, cz + Math.sin(a) * d);
          const height = k.low + rng() * (k.high - k.low), out1 = 0.08 * height + rng() * 0.05 * height;
          out.push({
            x: w.x, z: w.z, yaw: rng() * Math.PI * 2, height,
            leanX: Math.cos(a) * out1 + (rng() - 0.5) * 0.03, leanZ: Math.sin(a) * out1 + (rng() - 0.5) * 0.03,
            tone: rng(), leafTurn: rng(),
          });
        }
      }
    }
  }
  return shuffled(out, seedOf(field, `order-wheat-${stage}`));
}

/** A bean tuft's top over its start, with the tallest scale (1.1): it stays under the pole's top. */
export const TUFT_TOP = TUFT_AT[TUFT_AT.length - 1] + TUFT_HEIGHT * 1.1;

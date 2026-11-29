import { fbm, hash2, mix, smooth, vnoise, wrap } from './noise';
import { relief } from './mazeSets';
import type { TexelPainter, TexelSet } from './pbr';

// The Husk's texture sets: its cracked stone and its roots' bark, each a relief set (pbr.ts: a mask, a normal with its
// height for parallax, cavity and roughness). Look C's ("Cracked monolith"), ported line for line from the approved
// mockup (mockup-husks.html: vor, huskStonePainter, rootPainter, HUSK_STONE.stoneC, and the worker's paint calls for
// them); the tests run the mockup's own source against these, byte for byte. One change, in no texel painted: a
// painter's `o.m` is `o.a`, as the maze's sets made it. Nothing in the game draws these sets yet.
// SETS (sets.ts) takes HUSK_SETS. Pure: no three.js, no DOM, no clock, no Math.random.

/** One stone's make: the crack network, strata and lichen, and its palette. */
export interface HuskStone {
  /** Metres one copy covers. */
  M: number;
  /** Cells a side of the big cracks' Voronoi, and a crack's width there (m). */
  big: number;
  bigW: number;
  /** The same for the fine crazing. */
  fine: number;
  fineW: number;
  /** Bedding lines over a copy, 0 for none (slate). */
  strata: number;
  /** How strong the pale crusts are, 0 for none. */
  lichen: number;
  /** The stone's colour before its weathering. */
  pal: readonly [number, number, number];
}

/** The mockup's stoneC: a dense network of wide cracks for the core's light to come through. */
export const STONE_C: Readonly<HuskStone> = Object.freeze({
  M: 0.8, big: 4, bigW: 0.011, fine: 11, fineW: 0.003, strata: 0, lichen: 0.25, pal: Object.freeze([0.36, 0.34, 0.31] as const),
});

interface Vor { f1: number; e: number; id: number }

/** Tiling Voronoi over n×n cells: f1 (to the nearest point), e (to the nearest cell border), id; in cell units. */
function vor(u: number, v: number, n: number, s: number, out: Vor): void {
  const x = u * n, y = v * n, xi = Math.floor(x), yi = Math.floor(y);
  let md = 8, mx = 0, my = 0, mcx = 0, mcy = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const cx = xi + i, cy = yi + j, wx = wrap(cx, n), wy = wrap(cy, n);
      const dx = cx + 0.12 + 0.76 * hash2(wx, wy, s) - x, dy = cy + 0.12 + 0.76 * hash2(wx, wy, s + 1) - y, d = dx * dx + dy * dy;
      if (d < md) {
        md = d;
        mx = dx;
        my = dy;
        mcx = wx;
        mcy = wy;
      }
    }
  }
  let me = 8;
  for (let j = -2; j <= 2; j++) {
    for (let i = -2; i <= 2; i++) {
      const cx = xi + i, cy = yi + j, wx = wrap(cx, n), wy = wrap(cy, n);
      const dx = cx + 0.12 + 0.76 * hash2(wx, wy, s) - x, dy = cy + 0.12 + 0.76 * hash2(wx, wy, s + 1) - y;
      const ex = dx - mx, ey = dy - my, el = ex * ex + ey * ey;
      if (el > 1e-7) {
        const e = ((mx + dx) * 0.5 * ex + (my + dy) * 0.5 * ey) / Math.sqrt(el);
        if (e < me) me = e;
      }
    }
  }
  out.f1 = Math.sqrt(md);
  out.e = me;
  out.id = hash2(mcx, mcy, s + 2);
}

/**
 * Husk stone over M metres: plates of rock split by a network of cracks (big ones `bigW` m wide, fine crazing), each
 * plate domed and tilted, weathered pale at its broken edges, soil and root-dirt packed in the cracks. The mask (alpha)
 * is 0 in a crack (the core's light shows there). `strata` adds bedding lines (slate), `lichen` pale crusts.
 */
export function huskStonePainter(seed: number, P: Readonly<HuskStone>): TexelPainter {
  const c1: Vor = { f1: 0, e: 0, id: 0 }, c2: Vor = { f1: 0, e: 0, id: 0 }, M = P.M;
  return (u, v, o) => {
    const wu = u + (fbm(u, v, 4, 4, 3, seed + 1) - 0.5) * 0.06, wv = v + (fbm(u, v, 4, 4, 3, seed + 2) - 0.5) * 0.06;
    vor(wu, wv, P.big, seed + 3, c1);
    vor(wu, wv, P.fine, seed + 4, c2);
    const e1 = (c1.e * M) / P.big, e2 = (c2.e * M) / P.fine;
    const w1 = P.bigW * (0.45 + 1.1 * vnoise(u, v, 20, 20, seed + 5)), w2 = P.fineW * (0.4 + 1.2 * vnoise(u, v, 36, 36, seed + 6));
    const crack1 = 1 - smooth(w1 * 0.35, w1, e1);
    const crack2 = (1 - smooth(w2 * 0.3, w2, e2)) * smooth(0.35, 0.6, vnoise(u, v, 12, 12, seed + 12));
    const surf = fbm(u, v, 6, 6, 5, seed + 7), med = fbm(u, v, 24, 24, 3, seed + 8), fine = fbm(u, v, 96, 96, 2, seed + 9), grain = vnoise(u, v, 420, 420, seed + 10);
    const cell = M / P.big, dome = smooth(0, cell * 0.4, e1), lip = smooth(w1, w1 + cell * 0.08, e1);
    const bed = P.strata ? Math.abs(Math.sin((v * P.strata + (fbm(u, v, 3, 3, 3, seed + 11) - 0.5) * 1.5) * Math.PI)) : 1;
    let h = 0.5 + 0.22 * dome + 0.06 * lip + (surf - 0.5) * 0.3 + (med - 0.5) * 0.14 + (fine - 0.5) * 0.07 + (grain - 0.5) * 0.03 + (c1.id - 0.5) * 0.1;
    if (P.strata) h -= (1 - smooth(0.0, 0.18, bed)) * 0.12;
    const pit = vnoise(u, v, 160, 160, seed + 13) * (0.6 + 0.6 * surf), pitD = pit > 0.86 ? smooth(0.86, 0.97, pit) : 0;
    h -= pitD * 0.08 + crack1 * 0.62 + crack2 * 0.16;
    let val = (0.8 + 0.4 * surf) * (0.9 + 0.2 * med) * (0.93 + 0.14 * fine) * (0.94 + 0.12 * grain) * (0.82 + 0.36 * c1.id) * (1 - pitD * 0.3);
    if (P.strata) val *= 0.9 + 0.1 * smooth(0, 0.3, bed);
    let r = P.pal[0] * val, g = P.pal[1] * val, b = P.pal[2] * val;
    const edge = (1 - lip) * (1 - crack1);
    r = mix(r, r * 1.35 + 0.03, edge * 0.55);
    g = mix(g, g * 1.32 + 0.03, edge * 0.55);
    b = mix(b, b * 1.28 + 0.03, edge * 0.55);
    const ln = vnoise(u, v, 30, 30, seed + 14), lz = fbm(u, v, 5, 5, 3, seed + 15);
    if (P.lichen && ln > 0.74 && lz > 0.5) {
      const t = smooth(0.74, 0.86, ln) * P.lichen * dome;
      r = mix(r, 0.5, t);
      g = mix(g, 0.52, t);
      b = mix(b, 0.42, t);
    }
    const dirt = fbm(u, v, 8, 8, 3, seed + 16);
    if (dirt > 0.56) {
      const t = smooth(0.56, 0.72, dirt) * 0.45 * (1 - dome * 0.6);
      r = mix(r, 0.13, t);
      g = mix(g, 0.1, t);
      b = mix(b, 0.07, t);
    }
    const sc = Math.max(crack1, crack2 * 0.7);
    r = mix(r, 0.07, sc * 0.92);
    g = mix(g, 0.055, sc * 0.92);
    b = mix(b, 0.04, sc * 0.92);
    o.r = r;
    o.g = g;
    o.b = b;
    o.h = h;
    o.ro = mix(0.84 + 0.1 * med + 0.05 * grain - 0.12 * edge, 0.97, sc);
    o.a = 1 - Math.max(crack1, crack2 * 0.55);
  };
}

/** Root bark: u round the root (wraps), v along it. Ridged fibres along the grain, splits, knots, soil. The mask is 0 in the splits. */
export function rootPainter(seed: number): TexelPainter {
  return (u, v, o) => {
    const fib = vnoise(u, v, 110, 5, seed), fib2 = vnoise(u, v, 240, 9, seed + 1);
    const ridge = 1 - Math.abs(2 * fbm(u, v, 9, 2, 4, seed + 2) - 1);
    const split = Math.abs(fbm(u, v, 6, 1, 4, seed + 3) - 0.5), sw = 0.018 + 0.02 * vnoise(u, v, 8, 4, seed + 4);
    const groove = 1 - smooth(sw * 0.3, sw, split);
    const kn = vnoise(u, v, 3, 3, seed + 5), knot = kn > 0.8 ? smooth(0.8, 0.95, kn) : 0;
    const surf = fbm(u, v, 4, 3, 4, seed + 6), grey = fbm(u, v, 5, 3, 3, seed + 7);
    const h = 0.5 + ridge * 0.32 + fib * 0.12 + fib2 * 0.06 + (surf - 0.5) * 0.25 + knot * 0.25 - groove * 0.55;
    const val = (0.78 + 0.35 * ridge) * (0.9 + 0.2 * fib) * (0.85 + 0.3 * surf);
    let r = 0.27 * val, g = 0.2 * val, b = 0.145 * val;
    if (grey > 0.55) {
      const t = smooth(0.55, 0.75, grey) * 0.5;
      r = mix(r, 0.3 * val, t);
      g = mix(g, 0.28 * val, t);
      b = mix(b, 0.25 * val, t);
    }
    const soil = fbm(u, v, 6, 4, 3, seed + 8);
    if (soil > 0.6) {
      const t = smooth(0.6, 0.75, soil) * 0.5;
      r = mix(r, 0.12, t);
      g = mix(g, 0.09, t);
      b = mix(b, 0.06, t);
    }
    r = mix(r, 0.05, groove * 0.9);
    g = mix(g, 0.035, groove * 0.9);
    b = mix(b, 0.025, groove * 0.9);
    o.r = r;
    o.g = g;
    o.b = b;
    o.h = h;
    o.ro = mix(0.7 + 0.15 * (1 - ridge), 0.9, groove);
    o.a = 1 - groove;
  };
}

/** The seeds the mockup's worker paints them with. */
const STONE_SEED = 37, ROOT_SEED = 43;

// flat and rough are each set's painted mean at High (F-19: what the stand-ins wear), measured from the painted bytes.
export const HUSK_SETS: Readonly<Record<'huskstone' | 'huskroot', TexelSet>> = {
  // 0.8 m a copy, the cracks' dark, the plates pale at their broken edges.
  huskstone: relief(512, 0.8, 0.03, [1.6, 1.0], 0.9, [86, 80, 72], huskStonePainter(STONE_SEED, STONE_C)),
  // 0.3 m a copy: u round a root, v along it.
  huskroot: relief(512, 0.3, 0.012, [1.4, 0.8], 0.75, [63, 47, 34], rootPainter(ROOT_SEED)),
};

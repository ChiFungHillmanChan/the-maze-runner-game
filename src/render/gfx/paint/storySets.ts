import { clamp01, fbm, hash2, mix, smooth, vnoise, wrap } from './noise';
import type { SetSpec, TexelPainter, TexelSet } from './pbr';

// The story's texture sets, by name: the lift shaft's riveted steel. The shaft is unlit and held (its walls a
// MeshBasicMaterial whose colour setLamp writes), and its palette is its vertex colours, so the plate is a detail
// albedo: near white, its linear mean a little under 1 in every channel, multiplied over the walls' grey. No light
// reads it, so its relief (the seams, the rivets' domes) is painted into the colour.
// SETS (sets.ts) takes STORY_SETS. A name is a plain word, in one family only. Pure: no three.js, no DOM, no clock, no
// Math.random.

/**
 * A copy's side in metres (the set's `metres`), and its plates across and up: a metre square each. ROWS is even, so the
 * stagger wraps.
 */
const COPY = 2;
const COLS = 2;
const ROWS = 2;
const PW = COPY / COLS;
const PH = COPY / ROWS;
/**
 * Where the plates start, in plates, so no seam lies on a copy's own edge; each odd row shifted half a plate (staggered).
 * At 0.26 a seam falls where Low's paint (256), High's (512) and the tests' 64 all read the plate's mean within a level:
 * a seam is narrower than a texel at 64, so where it falls against the texels sets how much of it that paint shows.
 */
const X0 = 0.26;
const Y0 = 0.26;
const STAGGER = 0.5;
/** The seam's half width, and the band either side of it where the plate's edge turns, in metres. */
const SEAM = 0.005;
const LIP = 0.03;
/** A plate's rivets: a row in from each edge, RIVETS gaps along it, and a head's radius, in metres. */
const INSET = 0.045;
const RIVETS = 10;
const RIVET_R = 0.012;
const STEP = (PW - 2 * INSET) / RIVETS;
/**
 * The share of rivets that weep rust, along a plate's top and down its sides (fewer there: a column's streaks would run
 * into one line), and how far a streak may run down (metres).
 */
const WEEP_TOP = 0.42;
const WEEP_SIDE = 0.14;
const STREAK_MIN = 0.1;
const STREAK_MAX = 0.45;
/** The rust's colour as a multiplier, at full strength: an orange-brown over the grey. */
const RUST = [0.8, 0.56, 0.4] as const;
/** The grime: up to this share darker at a plate's foot, fading out a third of the way up. */
const GRIME = 0.24;
/** The light a rivet's dome is shaded by: from above and in front, as the shaft's lamps and its mouth light it. */
const LIGHT_Y = 0.6;
const LIGHT_Z = 0.8;

/** The nearest rivet index along an edge to t (metres from the plate's corner). */
const nearest = (t: number): number => Math.min(RIVETS, Math.max(0, Math.round((t - INSET) / STEP)));

/**
 * The shaft's steel, seeded: plates a metre square (two by two a copy, the rows staggered), each with a dark seam round
 * it and its edges turned (lit along the top, shadowed along the foot); a row of rivets in from every edge, each a dome
 * lit from above with a small shadow under it; rust weeping down from some of the rivets on the plate's top and sides,
 * narrow at the head and widening as it fades; and grime gathered in the plates' lower third. v runs up the wall (the
 * box projection takes a side's v from y), so down is lower v.
 */
export function shaftPlate(seed: number): TexelPainter {
  return (u, v, o) => {
    // The plate, and where in it: lx across from its left edge, ly up from its foot, in metres.
    const y = v * ROWS + Y0, r = Math.floor(y), x = u * COLS + X0 + STAGGER * wrap(r, 2), c = Math.floor(x);
    const pc = wrap(c, COLS), pr = wrap(r, ROWS), lx = (x - c) * PW, ly = (y - r) * PH;
    const id = hash2(pc, pr, seed);
    let val = (1 + (id - 0.5) * 0.05) * (1 + (fbm(u, v, 4, 4, 4, seed + 1) - 0.5) * 0.08);
    val *= 1 + (vnoise(u, v, 192, 192, seed + 2) - 0.5) * 0.035;

    // The seam and the plate's turned edge.
    const top = PH - ly, e = Math.min(lx, PW - lx, ly, top);
    val *= mix(0.32, 1, smooth(SEAM * 0.4, SEAM * 1.6, e));
    if (e < LIP) {
      const t = smooth(LIP, SEAM, e);
      if (e === top) val *= 1 + 0.06 * t;
      else if (e === ly) val *= 1 - 0.1 * t;
      else val *= 1 - 0.04 * t;
    }

    // The nearest rivet: on the foot's row, the top's, or the left's or right's column.
    const ix = nearest(lx), iy = nearest(ly), rx = INSET + ix * STEP, ry = INSET + iy * STEP;
    let dx = lx - rx, dy = ly - INSET, d2 = dx * dx + dy * dy;
    const near = (ax: number, ay: number): void => {
      const q = ax * ax + ay * ay;
      if (q < d2) {
        d2 = q;
        dx = ax;
        dy = ay;
      }
    };
    near(lx - rx, ly - (PH - INSET));
    near(lx - INSET, ly - ry);
    near(lx - (PW - INSET), ly - ry);
    const d = Math.sqrt(d2) / RIVET_R;
    if (d < 1) {
      // The dome: a half sphere, shaded by LIGHT, its foot's edge dark.
      const ny = dy / RIVET_R, nz = Math.sqrt(1 - d * d);
      val *= (0.62 + 0.42 * (ny * LIGHT_Y + nz * LIGHT_Z)) * mix(0.7, 1, smooth(1, 0.8, d));
    } else {
      // Its shadow on the plate, cast a little down.
      const sd = Math.hypot(dx, dy + 0.45 * RIVET_R) / RIVET_R;
      if (sd < 1.5) val *= 1 - 0.32 * smooth(1.5, 1, sd);
    }

    // Rust weeping down from a rivet above: the top row's nearest, or a side column's, within a streak's reach.
    let rust = 0;
    const wobble = (fbm(u, v, 8, 16, 3, seed + 5) - 0.5) * 0.012, grain = 0.55 + 0.9 * vnoise(u, v, 24, 96, seed + 6);
    const weep = (key: number, share: number, ax: number, below: number): void => {
      if (below <= 0 || below > STREAK_MAX) return;
      const k = hash2(key, pc * 8 + pr, seed + 7);
      if (k >= share) return;
      const f = k / share, len = mix(STREAK_MIN, STREAK_MAX, hash2(key, pc * 8 + pr, seed + 8)), t = below / len;
      if (t >= 1) return;
      const wd = RIVET_R * (0.6 + 0.9 * t), across = Math.abs(ax + wobble * t);
      rust = Math.max(rust, (1 - smooth(wd * 0.3, wd, across)) * Math.pow(1 - t, 1.3) * (0.5 + 0.45 * f) * grain);
    };
    weep(ix, WEEP_TOP, lx - rx, PH - INSET - RIVET_R * 0.5 - ly);
    for (const [side, cx] of [[1, INSET], [2, PW - INSET]] as const) {
      if (Math.abs(lx - cx) > RIVET_R * 1.8) continue;
      for (let j = Math.max(0, Math.ceil((ly - INSET) / STEP)); j < RIVETS; j++) {
        weep(side * 16 + j, WEEP_SIDE, lx - cx, INSET + j * STEP - RIVET_R * 0.5 - ly);
      }
    }

    // Grime in the plate's lower third, mottled.
    const grime = clamp01(smooth(PH / 3, 0, ly) * (0.35 + 1.1 * fbm(u, v, 6, 6, 4, seed + 9)));
    val *= 1 - GRIME * grime;

    rust = clamp01(rust);
    o.r = val * mix(1, RUST[0], rust);
    o.g = val * mix(1, RUST[1], rust) * (1 - 0.03 * grime);
    o.b = val * mix(1, RUST[2], rust) * (1 - 0.08 * grime);
  };
}

/**
 * The shaft's walls: 2 m a copy, one map (an albedo; the shaft is unlit, so it has no normal and no roughness to read),
 * on the box projection's coordinate in metres. It stands in as its painted mean.
 */
const shaftplate: TexelSet = {
  kind: 'texels', maps: 1, size: 512, metres: COPY, strength: 0, rough: 1, flat: [238, 236, 235], paint: shaftPlate(17),
};

export const STORY_SETS: Readonly<Record<string, SetSpec>> = { shaftplate };

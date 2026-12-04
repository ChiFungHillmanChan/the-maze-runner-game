import { CAST } from '../../../people/cast';
import { ownPace, walkSeconds } from '../../../people/gait';
import { stopsFor } from '../../../people/routine';
import { routeBetween } from '../../../people/walkGraph';
import { jobFor, layOut } from '../../../people/work';
import { MASK_SPAN, YARD_HALF, grassGrows } from '../../gfx/paint/baseMask';
import { TROD_TEXELS } from './trodden';

// The yard's own wear: where the people's feet fall, day after day. Everyone's day is a list of stops (people/routine)
// with a way between each two (people/walkGraph), and a stop of work is a round of steps about its place, walked as
// often as its time allows (people/work's layOut): all of it a pure function of the day and the world. So the ways are
// read from a few days of two worlds, which hold every way anyone takes but a handful (yardWays), and each is walked
// into a grid of the trodden mask's own texels (pure/trodden) as passes a day (footfall); where someone stands, at a
// meal or at a step of their work, the spot is worn as their feet shift. A round a farmer paces all morning is a worn
// line and so is a way a dozen take; a way one or two take shows nothing: grass grows back. The mask's bytes are that,
// held under the guide trail's cut (WORN_MOST), so the trail's pressed path always reads over it. It is read from the
// people's own days at the base's build, not painted into a texture set: a change to anyone's day moves the wear, with
// no cache to turn over. Over it lies the ground that grows no grass at all, and its verge (bareGround): the paths and
// plots, the fire's ring, the foot of every building, trunk and wall, read from the grass's own share, so the yard's
// plane shows earth there and the last half metre of grass thins toward it. The two together are the base the session's
// mask keeps (groundWear). Pure: no three.js, no DOM, no clock, no Math.random. It allocates, so it runs once, at a build.

interface Pt {
  readonly x: number;
  readonly z: number;
}

/** A line on the ground and how often it is walked, end to end, in passes a day. */
export interface Way {
  readonly points: readonly Pt[];
  readonly passes: number;
}

/**
 * The days the ways are read from, in each of SEEDS' worlds: the first six (odd and even days, a day someone is hurt,
 * a day the cage brings supplies, the whisperers' meeting places as each world draws them) and two after both arrivals
 * have come up.
 */
const DAYS: readonly number[] = [1, 2, 3, 4, 5, 6, 35, 36];
const SEEDS: readonly number[] = [1, 2];
/** The stops with a job to them (people/routine's own rule): work, and the lookout's watch and bell. */
const JOBS: ReadonlySet<string> = new Set(['work', 'watch', 'ring']);
/** A way is walked into the grid a footfall every this many metres: under half a texel, so no texel along it is missed. */
const FOOTFALL = 0.3;
/**
 * The most passes a day one way counts for: past it the grass along it is as worn as it gets, and the way no wider. A
 * round's leg is paced twenty times a day; uncapped, its skirts would wear too, and a footpath would be a cart track.
 */
export const WAY_MOST = 8;
/** Standing wears a spot as a pass over it every this many seconds does: the feet shift. */
const STAND_SECONDS = 10;
/** ...and over this far each way from where they stand. */
const STAND_REACH = 0.35;
/**
 * The passes a day over a texel that wear it through (wornBy). A way's passes are shared across its width (two texels
 * and their smoothing), so this is the middle of a way walked WAY_MOST times, however the texels fall under it.
 */
const WORN_AT = 3;
/**
 * The most the people's wear writes into the mask, as a share: under the trail's cut (grassField's TROD_CUT[0]), so
 * worn ground alone never lies down as the trail's path does, and the trail's stamp, whole at its prints, is the most
 * of the two wherever it runs; and over the worn cut's top (WORN_CUT[1]), so a way worn through reads as one.
 */
export const WORN_MOST = 0.36;

/**
 * Bare ground's share in the mask, where the yard grows no grass at all (the paths, the plots, the fire's ring, a
 * building's foot, a trunk's, the walls'): earth, whole (over WORN_CUT[1] out to its texels' edges). No blade stands on
 * it to be pressed, so it may pass the trail's cut; with VERGE_WEAR it is at that cut where a blade first can stand.
 */
export const BARE_WEAR = 0.6;
/**
 * The verge: the wear of grass whose texel touches bare ground, side or corner. The mask's own filtering runs it from
 * the bare ground's share down to none over a texel and a half, so the last half metre of grass shortens and thins
 * toward the earth and the earth shows through it, and no edge of the yard's grass is a ruled line on a lawn.
 */
export const VERGE_WEAR = 0.2;

/** A texel's side, in metres. */
const TEXEL = MASK_SPAN / TROD_TEXELS;

/**
 * Where the yard's people walk and stand, as ways: each way between two stops and each leg of a round of work with how
 * often it is walked a day (a mean over DAYS × SEEDS), and each spot stood on as two short strokes across it, a pass
 * for every STAND_SECONDS stood there a day. A way or a leg is the same object each time it is walked (their makers
 * keep them), so it is counted, not walked again; a spot is found by its place.
 */
export function yardWays(): Way[] {
  const walked = new Map<readonly Pt[], number>(), stood = new Map<string, { x: number; z: number; seconds: number }>();
  const walk = (points: readonly Pt[]): void => void walked.set(points, (walked.get(points) ?? 0) + 1);
  const stand = (at: Pt, seconds: number): void => {
    const key = `${Math.round(at.x * 10)},${Math.round(at.z * 10)}`, spot = stood.get(key);
    if (spot) spot.seconds += seconds;
    else stood.set(key, { x: at.x, z: at.z, seconds });
  };
  for (const seed of SEEDS) {
    for (const day of DAYS) {
      for (const def of CAST) {
        if (def.arrivesOn !== undefined && day <= def.arrivesOn) continue; // not come up yet
        const stops = stopsFor(def, day, seed), pace = ownPace(def);
        let prev: { place: typeof def.hut; slot: number } = { place: def.hut, slot: def.hutSlot };
        for (let k = 0; k < stops.length; k++) {
          const stop = stops[k], way = routeBetween(prev, stop);
          prev = stop;
          if (way.points.length > 1) walk(way.points);
          // The stop lasts until the next begins; the day's last is bed, which wears nothing.
          const seconds = k + 1 < stops.length ? stops[k + 1].from - stop.from - walkSeconds(way.length, pace) : 0;
          if (!(seconds > 0)) continue;
          const job = JOBS.has(stop.activity) ? jobFor(def, stop) : null;
          if (job === null) {
            stand(way.points[way.points.length - 1], seconds);
            continue;
          }
          let t = 0;
          for (const s of layOut(job, seconds, pace).stretches) {
            if (s.leg !== null) walk(s.leg.points);
            else if (s.at !== null && Number.isFinite(s.end)) stand(s.at, s.end - t);
            if (Number.isFinite(s.end)) t = s.end;
          }
        }
      }
    }
  }
  const days = SEEDS.length * DAYS.length, ways: Way[] = [];
  for (const [points, times] of walked) ways.push({ points, passes: times / days });
  for (const { x, z, seconds } of stood.values()) {
    const passes = seconds / days / STAND_SECONDS;
    ways.push({ points: [{ x: x - STAND_REACH, z }, { x: x + STAND_REACH, z }], passes });
    ways.push({ points: [{ x, z: z - STAND_REACH }, { x, z: z + STAND_REACH }], passes });
  }
  return ways;
}

/**
 * The passes a day over each texel of the trodden mask's grid (TROD_TEXELS², row j at z) from `ways` (the yard's own by
 * default): each walked a footfall every FOOTFALL m, as often as it is (no more than WAY_MOST), every footfall shared
 * among the four texels round it; then the grid smoothed once (a quarter, a half, a quarter each way), so a way's line
 * holds its strength however the texels fall under it. None past the yard: no grass grows out through a gate.
 */
export function footfall(ways: readonly Way[] = yardWays()): Float32Array {
  const n = TROD_TEXELS, half = MASK_SPAN / 2, grid = new Float32Array(n * n);
  for (const { points, passes } of ways) {
    const counted = Math.min(passes, WAY_MOST);
    for (let p = 1; p < points.length; p++) {
      const a = points[p - 1], b = points[p], length = Math.hypot(b.x - a.x, b.z - a.z);
      if (length === 0) continue;
      const steps = Math.ceil(length / FOOTFALL), mass = (counted * length) / steps; // pass-metres a footfall
      for (let s = 0; s < steps; s++) {
        const t = (s + 0.5) / steps, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
        if (!(Math.abs(x) <= YARD_HALF && Math.abs(z) <= YARD_HALF)) continue;
        // Inside the grid with texels to spare: the yard is narrower than the mask.
        const u = (x + half) / TEXEL - 0.5, v = (z + half) / TEXEL - 0.5, i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
        const k = j * n + i;
        grid[k] += mass * (1 - fu) * (1 - fv);
        grid[k + 1] += mass * fu * (1 - fv);
        grid[k + n] += mass * (1 - fu) * fv;
        grid[k + n + 1] += mass * fu * fv;
      }
    }
  }
  // Pass-metres in a texel to passes over it, and smoothed: across, then along.
  const row = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      row[k] = (0.25 * grid[i > 0 ? k - 1 : k] + 0.5 * grid[k] + 0.25 * grid[i + 1 < n ? k + 1 : k]) / TEXEL;
    }
  }
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      grid[k] = 0.25 * row[j > 0 ? k - n : k] + 0.5 * row[k] + 0.25 * row[j + 1 < n ? k + n : k];
    }
  }
  return grid;
}

/** How worn `passes` a day leave the ground, 0..1: by their number, worn through from WORN_AT. */
export function wornBy(passes: number): number {
  return passes >= WORN_AT ? 1 : passes > 0 ? passes / WORN_AT : 0;
}

/**
 * The wear of `ways` (the yard's own by default) as the trodden mask's bytes (TROD_TEXELS², row j at z): wornBy the
 * passes over each texel, the most of it WORN_MOST of a byte. The yard's is the base every stamp of the trail's starts
 * from (pure/trodden's stampTrodden).
 */
export function yardWear(out: Uint8Array, ways: readonly Way[] = yardWays()): void {
  const passes = footfall(ways);
  for (let k = 0; k < out.length; k++) out[k] = Math.round(255 * WORN_MOST * wornBy(passes[k]));
}

/**
 * Lays the yard's bare ground and its verge over what `out` holds (the most of the two, texel by texel): BARE_WEAR in
 * every texel of the yard square where no grass grows at its middle (grassGrows), which is where `basemask` is painted
 * none (the two masks share a grid, so a texel is bare here exactly where no blade may stand: grassField's grownShare),
 * and VERGE_WEAR in every other texel of the yard that touches one. Nothing outside the yard.
 */
export function bareGround(out: Uint8Array): void {
  const n = TROD_TEXELS, half = MASK_SPAN / 2, lo = Math.ceil((half - YARD_HALF) / TEXEL - 1e-9), hi = n - lo;
  const bare = new Uint8Array(n * n);
  for (let j = lo; j < hi; j++) {
    for (let i = lo; i < hi; i++) if (!grassGrows((i + 0.5) * TEXEL - half, (j + 0.5) * TEXEL - half)) bare[j * n + i] = 1;
  }
  const whole = Math.round(255 * BARE_WEAR), verge = Math.round(255 * VERGE_WEAR);
  for (let j = lo; j < hi; j++) {
    for (let i = lo; i < hi; i++) {
      const k = j * n + i;
      let most = whole;
      if (bare[k] === 0) {
        most = 0;
        for (let b = Math.max(lo, j - 1); b <= Math.min(hi - 1, j + 1) && most === 0; b++) {
          for (let a = Math.max(lo, i - 1); a <= Math.min(hi - 1, i + 1); a++) if (bare[b * n + a] === 1) { most = verge; break; }
        }
      }
      if (most > out[k]) out[k] = most;
    }
  }
}

/**
 * The yard's ground as the trodden mask's bytes: the people's own wear (yardWear) and, over it, the bare ground and its
 * verge (bareGround). The base every stamp of the trail's starts from (pure/trodden's stampTrodden).
 */
export function groundWear(out: Uint8Array): void {
  yardWear(out);
  bareGround(out);
}

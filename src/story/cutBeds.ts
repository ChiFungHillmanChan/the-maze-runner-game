import type { TimePoint } from '../core/clock';
import type { NpcId } from '../people/cast';
import { DROPPED_PREFIX, HUSK_COUNT, HUSK_OWNERS, deletedFlag, huskOf, plateOf, rescuedFlag, type HuskOwner } from '../people/husks';
import type { Spot } from '../people/places';
import type { Flags } from './missions';
import { BRANCH_FROM, BURROW_MOVES, STIR, burrowStart, heartSpot, pathCentre, pathSpot, stirRadius, type Stirrer } from './burrow';
import { BED_PLATE } from './script/s18lift';
import { REMY_POOL, WHISPER, huskScript } from './script/s10';
import type { Pt } from './beat';

// `_cut/`'s beds (beta spec §8.4, §8.5): ten along the tunnel, one a Husk, and one more for each person cut this run.
// By day each Husk sleeps in its bed and talks in its sleep; by night the beds are empty while they are out in the maze,
// but on night 7 they stay in bed (§7.4). A rescued or deleted Husk's bed is empty for good. The plates, the sleep talk,
// the stir that wakes a sleeper, and the heart room's two machines. Pure.

/** The path cells of NPC_01 … NPC_10's beds (§8.5): NPC_05 by the branch's mouth (24), NPC_10 by the heart room's door (31). */
export const BED_CELLS: readonly number[] = Object.freeze([3, 6, 9, 12, 15, 17, 21, 24, 27, 31]);
/** The cells for the people cut this run: these first (§8.4), then any free path cell. */
export const EXTRA_BED_CELLS: readonly number[] = Object.freeze([18, 29, 30]);
/** A bed lies this far from its cell's centre, against its wall. */
export const BED_OFF = 1.2;
/** Within this of a bed's cell centre you read its plate and hear it talk in its sleep. */
export const PLATE_REACH = 2.6;
/** Crouched this near a bed you are at its side: the bedside call, Juno's ten seconds, Wren's name. */
export const BEDSIDE = 1.8;
/** Seconds crouched still at Juno's bedside before she says the rest (§8.5). Wren's needs only the quiet: WREN_HUSH. */
export const JUNO_CROUCH = 10;
export const WREN_HUSH = 3;
/** The night `_cut/`'s Husks stay in bed (§7.4: night 7). */
export const BED_NIGHT = 7;

const FREE_CELLS: readonly number[] = Array.from({ length: BURROW_MOVES.length }, (_, i) => i)
  .filter((i) => i > 0 && !BED_CELLS.includes(i) && !EXTRA_BED_CELLS.includes(i) && i !== BRANCH_FROM);

/** A bed: whose, its Husk's id and plate, its path cell and where it lies. */
export interface Bed {
  owner: HuskOwner;
  husk: number;
  plate: string;
  cell: number;
  spot: Spot;
}

const TEN: readonly Bed[] = HUSK_OWNERS.map((owner, i) => ({ owner, husk: i, plate: plateOf(i), cell: BED_CELLS[i], spot: pathSpot(BED_CELLS[i], BED_OFF) }));

/** The beds: the ten, then one for each person cut this run (`extra`, story.husks.extra), in the order they were cut. */
export function bedsOf(extra: readonly NpcId[]): readonly Bed[] {
  if (extra.length === 0) return TEN;
  const cells = [...EXTRA_BED_CELLS, ...FREE_CELLS];
  return [
    ...TEN,
    ...extra.slice(0, cells.length).map((owner, k): Bed => {
      const husk = huskOf(owner, extra);
      return { owner, husk, plate: plateOf(husk), cell: cells[k], spot: pathSpot(cells[k], BED_OFF) };
    }),
  ];
}

/** A bed's plate (S18 bed.plate): `NPC_04` · `Removed: before v0.3`, or for a person cut this run the day they were. */
export function bedPlate(bed: Pick<Bed, 'owner' | 'husk'>, flags: Flags): { name: string; removed: string } {
  const day = bed.husk >= HUSK_COUNT ? flags[`${DROPPED_PREFIX}${bed.owner}`] : undefined;
  return { name: plateOf(bed.husk), removed: day === undefined ? BED_PLATE.before : BED_PLATE.removed.replace('{d}', String(day)) };
}

/** Whether the Husks are home in their beds at `tp`: by day (dusk and dawn too), and all of night 7. */
export function bedTime(tp: TimePoint): boolean {
  return tp.phase !== 'night' || tp.day === BED_NIGHT;
}

/** Whether `bed`'s Husk sleeps in it now: bed time, not rescued, not deleted, and a person cut this run only once cut. */
export function inBed(bed: Pick<Bed, 'owner' | 'husk'>, flags: Flags, tp: TimePoint): boolean {
  if (!bedTime(tp)) return false;
  if (Object.hasOwn(flags, rescuedFlag(bed.owner)) || Object.hasOwn(flags, deletedFlag(bed.owner))) return false;
  if (bed.husk < HUSK_COUNT) return true;
  const cut = flags[`${DROPPED_PREFIX}${bed.owner}`];
  return cut !== undefined && cut <= tp.day;
}

/** The old line a sleeper says in its sleep (§8.4, S10): its own, NPC_10's from the pool by `day`, a person cut this run's whisper. */
export function sleepLine(owner: HuskOwner, day: number): string {
  const s = huskScript(owner);
  if (!s) return WHISPER;
  return owner === 'you' ? REMY_POOL[((day % REMY_POOL.length) + REMY_POOL.length) % REMY_POOL.length] : s.old[0];
}

/** The rest of a sleeper's talk that a crouch at its side hears (S10's `sleep`), for Juno and Wren; null for the rest. */
export function crouchLine(owner: HuskOwner): string | null {
  const s = huskScript(owner);
  return s?.crouch ? s.sleep[0] : null;
}

/** The bed whose cell centre is nearest (x, z) within `reach`, or null. */
export function bedNear(beds: readonly Bed[], x: number, z: number, reach = PLATE_REACH): Bed | null {
  let best: Bed | null = null, bestD = reach;
  for (const b of beds) {
    const c = pathCentre(b.cell), d = Math.hypot(c.x - x, c.z - z);
    if (d <= bestD) {
      best = b;
      bestD = d;
    }
  }
  return best;
}

/** No footsteps at rest. Standing in the light still gives you away, but the bedside crouch stays safe (§8.5). */
export function bedStirRadius(p: Stirrer & { still: boolean }): number {
  return p.still && (p.crouched || !p.lantern) ? 0 : stirRadius(p);
}

/**
 * Walking in the dark gets quieter from the crouch radius to the edge of hearing. A single pass down the
 * middle of the passage warns without waking. Close steps, a sprint or a lantern still count at full strength.
 */
export function stirBeds(levels: readonly number[], beds: readonly Bed[], slept: readonly boolean[], p: Stirrer & { still: boolean }, dt: number): number[] {
  const r = bedStirRadius(p);
  return beds.map((b, i) => {
    const v = levels[i] ?? 0;
    const d = slept[i] && r > 0 ? Math.hypot(b.spot.x - p.x, b.spot.z - p.z) : Infinity;
    if (d >= r) return Math.max(0, v - STIR.fall * dt);
    const strength = p.sprinting || p.lantern || d <= STIR.crouch ? 1 : (STIR.walk - d) / (STIR.walk - STIR.crouch);
    return v + strength * STIR.rise * dt;
  });
}

// ---- the heart room ----

/** The heart room's two machines (§8.4): the script terminal on the west of its middle, the console on the east. */
const HEART = heartSpot();
export const TERMINAL_SPOT: Readonly<Spot> = Object.freeze({ x: HEART.x - 1.4, z: HEART.z - 1.2, yaw: 0 });
export const CONSOLE_SPOT: Readonly<Spot> = Object.freeze({ x: HEART.x + 1.4, z: HEART.z - 1.2, yaw: 0 });
export const MACHINE_REACH = 1.8;

/** The sign the lift stops at (§8.4), on the landing's east wall facing in, lit by the car's lamp. */
const START = burrowStart();
export const SIGN_SPOT: Readonly<Spot> = Object.freeze({ x: START.x + 1.85, z: START.z - 0.4, yaw: -Math.PI / 2 });

/** Where the car stands at the bottom: the landing's middle. */
export const BOTTOM: Readonly<Pt> = Object.freeze({ x: START.x, z: START.z });

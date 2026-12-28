import type { World } from '../core/world';
import { SECTORS } from '../core/sectors';
import { landmarkAt, type NameSource } from './huskNames';
import { LOOP_UI } from './script/s18loop';

// TODO 4, the landmark mementos (beta 15d, spec §2 "each zone … a landmark memento", §5.1 day 4: "Put 5 landmark
// mementos back at their landmarks."): one memento by a landmark of each zone, knocked off its place. You carry one at
// a time (its zone on the HUD's items line) and put it back on its own landmark. Three are the Husks' names' (§8.5):
// Cass's by the Ashen Reach statue, Oren's by the Mossdeep fountain, Fen's by Chalkfield's stones; taking one of those
// teaches its name, as looking closer at it did. Each morning they are knocked off again (the dev's test resets), so
// day 4's five are that day's. Pure.

export interface MementoDef {
  /** Its zone (core/sectors), and the landmark there it belongs on. */
  readonly zone: number;
  readonly landmark: string;
  /** The Husk's name it gives, for the three that are names' places. */
  readonly source: NameSource | null;
}

export const MEMENTOS: readonly MementoDef[] = Object.freeze([
  { zone: 0, landmark: 'statue', source: 'cass.statue' },
  { zone: 1, landmark: 'fountain', source: 'oren.fountain' },
  { zone: 2, landmark: 'arch', source: null },
  { zone: 3, landmark: 'stones', source: 'fen.chalk' },
  { zone: 4, landmark: 'tree', source: null },
  { zone: 5, landmark: 'eye', source: null },
]);

/** The name places this beat stands in for: huskNames offers its look elsewhere only. */
export const MEMENTO_SOURCES: ReadonlySet<NameSource> = new Set(MEMENTOS.flatMap((m) => (m.source ? [m.source] : [])));

/** The mementos put back on day 4 that its line asks for. */
export const MEMENTOS_BACK = 5;
/** How near (m) a memento, or its place, you take it or put it back. */
export const MEMENTO_REACH = 1.8;
/** Game seconds standing still between the first taken and the fifth put back that count as a stop (no todo_fast). */
export const MEMENTO_STOP = 3;
/**
 * Game seconds one is carried before putting it back is offered, but on day 4, whose test that is: the press after "A name,
 * remembered" undid the find (blind play, round 7).
 */
export const MEMENTO_KEEP = 8;
/** Under this speed (m/s) you are standing still. */
export const MEMENTO_STILL = 0.3;
/** Where a memento lies knocked off: this far from its landmark's centre, in its cell. */
const DROP = Object.freeze({ x: 1.1, z: 0.8 });

export interface MementoSpot {
  /** On its landmark, where it is put back (the name's place: huskNames nameSpots). */
  readonly place: { readonly x: number; readonly z: number };
  /** Where it lies knocked off. */
  readonly lies: { readonly x: number; readonly z: number };
}

const spotsByWorld = new WeakMap<World, readonly MementoSpot[]>();

/** Each memento's two spots in `world`, in MEMENTOS' order. */
export function mementoSpots(world: World): readonly MementoSpot[] {
  let spots = spotsByWorld.get(world);
  if (spots) return spots;
  spots = Object.freeze(MEMENTOS.map((m) => {
    const place = landmarkAt(world, m.zone, m.landmark);
    return { place, lies: { x: place.x + DROP.x, z: place.z + DROP.z } };
  }));
  spotsByWorld.set(world, spots);
  return spots;
}

/** The HUD's items line while memento `i` is carried (S18 memento.item). */
export const mementoItem = (i: number): string => LOOP_UI.item.replace('{zone}', SECTORS[MEMENTOS[i].zone].name);

/** A day's mementos: which is carried, which are back, and the day 4 run's stops. */
export interface MementoRun {
  day: number;
  carried: number | null;
  back: boolean[];
  /** Game seconds the one carried has been carried. */
  held: number;
  /** Taken at least one today: the stops count from the first. */
  started: boolean;
  /** Game seconds standing still now, and whether a stop came between the first taken and now. */
  still: number;
  stopped: boolean;
  /** Where you stood at the last step. */
  lastX: number;
  lastZ: number;
}

export const newMementoRun = (): MementoRun => ({
  day: -1, carried: null, back: MEMENTOS.map(() => false), held: 0, started: false, still: 0, stopped: false, lastX: NaN, lastZ: NaN,
});

/** A new day knocks them all off again; what you carried is dropped where it lay. */
export function mementoDay(r: MementoRun, day: number): void {
  if (r.day === day) return;
  r.day = day;
  r.carried = null;
  r.back.fill(false);
  r.started = false;
  r.still = 0;
  r.stopped = false;
}

/** One step of you at (x, z), `dt` game seconds on: a stop is MEMENTO_STOP s still once the first is taken. */
export function mementoWalk(r: MementoRun, x: number, z: number, dt: number): void {
  r.held = r.carried === null ? 0 : r.held + dt;
  const moved = Number.isNaN(r.lastX) ? 0 : Math.hypot(x - r.lastX, z - r.lastZ);
  r.lastX = x;
  r.lastZ = z;
  const still = dt > 0 ? moved / dt < MEMENTO_STILL : moved === 0;
  r.still = still ? r.still + dt : 0;
  if (r.started && r.still >= MEMENTO_STOP) r.stopped = true;
}

/** The nearest memento lying in reach of (x, z) and not back, or null; none while one is carried. */
export function mementoToTake(r: MementoRun, spots: readonly MementoSpot[], x: number, z: number): number | null {
  if (r.carried !== null) return null;
  let best: number | null = null, bestD = MEMENTO_REACH;
  for (let i = 0; i < spots.length; i++) {
    const d = Math.hypot(spots[i].lies.x - x, spots[i].lies.z - z);
    if (!r.back[i] && d <= bestD) {
      best = i;
      bestD = d;
    }
  }
  return best;
}

/** Whether the one carried is in reach of its place. */
export function canPutBack(r: MementoRun, spots: readonly MementoSpot[], x: number, z: number): boolean {
  if (r.carried === null) return false;
  const p = spots[r.carried].place;
  return Math.hypot(p.x - x, p.z - z) <= MEMENTO_REACH;
}

/** How many are back today. */
export const mementosBack = (r: MementoRun): number => r.back.filter(Boolean).length;

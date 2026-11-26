import { BASE_PROPS, doorStep, toWorld, type BaseProp } from '../core/baseLayout';
import { rngFor } from '../core/rng';
import type { NpcId } from './cast';

// The duties (spec §6.5): the six jobs the duty board offers the newcomer, who works each one beside, and the stations
// where their tasks are done. Which duty the board gives is a pure function of seed and day. Pure.

export type DutyId = 'farmer' | 'woodcutter' | 'cook' | 'healer' | 'builder' | 'herder';

/** Who each duty is worked with: Bram has two, since he farms on odd days and fells on even ones (routine.ts). */
export const DUTY_WITH: Readonly<Record<DutyId, NpcId>> = Object.freeze({
  farmer: 'bram', woodcutter: 'bram', cook: 'tamsin', healer: 'juno', builder: 'ewan', herder: 'fen',
});

/** The duties the board gives so far; the rest of the six follow with their tasks. */
export const BOARD_DUTIES: readonly DutyId[] = ['farmer'];

/**
 * The duty on the board on `day` out of `pool`: the farmer on day 1, then one picked by `rngFor(seed, 'board', day)` from
 * those that fit: never the day before's, the farmer only on odd days and the woodcutter only on even (Bram's places
 * fit the days, ruling C13). Null when nothing fits: the board then says `No duty today.` It walks the days from 1, so
 * it is a few hundred cheap steps late in a run: ask once a day, not every frame.
 */
export function boardDutyFrom(pool: readonly DutyId[], seed: number, day: number): DutyId | null {
  return new Board(pool, seed).on(day);
}

/** The board's days for one pool and seed, each worked out from the one before it and kept. */
class Board {
  /** `picks[i]` is day i + 1's. */
  private readonly picks: (DutyId | null)[] = ['farmer'];
  constructor(private readonly pool: readonly DutyId[], private readonly seed: number) {}

  on(day: number): DutyId | null {
    if (!Number.isInteger(day) || day < 1) throw new RangeError(`day ${day} is not a whole day from 1`);
    for (let d = this.picks.length + 1; d <= day; d++) {
      const yesterday = this.picks[d - 2];
      const fits = this.pool.filter((x) => x !== yesterday && (x !== 'farmer' || d % 2 === 1) && (x !== 'woodcutter' || d % 2 === 0));
      this.picks.push(fits.length > 0 ? rngFor(this.seed, 'board', d).pick(fits) : null);
    }
    return this.picks[day - 1];
  }
}

let kept: Board | null = null;
let keptSeed = NaN;

/** The duty on the board on `day` of world `seed` (BOARD_DUTIES), or null for `No duty today.` The last seed's days are kept. */
export function boardDuty(seed: number, day: number): DutyId | null {
  if (kept === null || keptSeed !== seed) {
    kept = new Board(BOARD_DUTIES, seed);
    keptSeed = seed;
  }
  return kept.on(day);
}

export type StationId =
  | 'bed1' | 'bed2' | 'bed3' | 'bed4' | 'board' | 'trough' | 'store' | 'hearth' | 'serve' | 'woodpile' | 'fellTree' | 'resin'
  | 'herbBed' | 'healerDoor' | 'workbench' | 'repair' | 'penFeed' | 'penFence';

/** The stations that stand in one place for ever, as stationSpot lays them out: every one but the three that move. */
export type FixedStation = Exclude<StationId, 'fellTree' | 'resin' | 'repair'>;

export const FIXED_STATIONS: readonly FixedStation[] = [
  'bed1', 'bed2', 'bed3', 'bed4', 'board', 'trough', 'store', 'hearth', 'serve', 'woodpile',
  'herbBed', 'healerDoor', 'workbench', 'penFeed', 'penFence',
];

type Pt = { x: number; z: number };

const prop = (id: string): BaseProp => {
  const p = BASE_PROPS.find((q) => q.id === id);
  if (!p) throw new Error(`the base has no ${id}`);
  return p;
};

/** A bed, or the herb bed, is worked this far inside its edge nearest the cross path, as the people at the fields stand. */
const EDGE_IN = 0.6;
/** The store is this far off the cookhouse's side wall. */
const STORE_OFF = 1;
/** Metres out from a building's front where someone stands at its door (baseLayout's DOOR_STEP). */
const FRONT_OUT = 1.2;
/** The pen's feed spot stands this far in from its front corner along the front; its fence spot is this far off its side. */
const FEED_IN = 1.5;
const FENCE_OFF = 1;

function layOut(): Readonly<Record<FixedStation, Pt>> {
  const cook = prop('cookhouse'), pen = prop('pen'), healer = prop('healer'), workshop = prop('workshop');
  const board = prop('dutyBoard'), pile = prop('woodpile'), herbs = prop('herbBed');
  const bed = (n: number): Pt => {
    const f = prop(`field${n}`);
    return toWorld(f, 0, f.d / 2 - EDGE_IN);
  };
  return {
    bed1: bed(1), bed2: bed(2), bed3: bed(3), bed4: bed(4),
    board: toWorld(board, 0, board.d / 2 + FRONT_OUT),
    trough: doorStep(pen),
    // The cookhouse's three: the hearth at the door step, the store off the east side wall (the side nearer the hatch,
    // where the stores come in) and the serving spot at the other, west, front corner.
    hearth: doorStep(cook),
    store: toWorld(cook, -(cook.w / 2 + STORE_OFF), 0),
    serve: toWorld(cook, cook.w / 2, cook.d / 2 + FRONT_OUT),
    woodpile: toWorld(pile, 0, pile.d / 2 + FRONT_OUT),
    herbBed: toWorld(herbs, 0, herbs.d / 2 - EDGE_IN),
    healerDoor: doorStep(healer),
    workbench: doorStep(workshop),
    penFeed: toWorld(pen, pen.w / 2 - FEED_IN, pen.d / 2 + FRONT_OUT),
    penFence: toWorld(pen, pen.w / 2 + FENCE_OFF, 0),
  };
}

const FIXED = layOut();

/**
 * Where station `id` is, in world metres from the base centre. The beds are each field's edge nearest the hatch; the
 * trough is the pen gate; the cookhouse has three (hearth, store, serve); the rest come from door steps and the new
 * props. Every one stands 2.5 m or more from the next and from every slot people stand in (Review Focus 5), so no
 * person stands on a station. `day`, `seed` and `felled` are for the stations that move with them, which are not laid
 * out yet: `fellTree`, `resin` and `repair` throw a RangeError.
 */
export function stationSpot(id: StationId, day: number, seed: number, felled: number): Pt {
  void day; void seed; void felled;
  if (!Object.hasOwn(FIXED, id)) throw new RangeError(`station ${id} is not laid out yet`);
  const s = FIXED[id as FixedStation];
  return { x: s.x, z: s.z };
}

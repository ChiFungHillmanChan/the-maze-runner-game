import { BASE_PROPS, TREES, doorStep, toWorld, type BaseProp } from '../core/baseLayout';
import { BOARDS, POT } from '../core/houseRooms';
import { rngFor } from '../core/rng';
import type { NpcId } from './cast';
import { placeSpot } from './places';

// The duties (spec §6.5): the six kinds of work the base has, who in the base each is worked beside (beta spec §7.8),
// the four the duty board gives the newcomer, and the stations where their tasks are done. Which duty the board gives
// is a pure function of seed and day. Pure.

export type DutyId = 'farmer' | 'woodcutter' | 'cook' | 'healer' | 'builder' | 'herder';

/**
 * Who each duty is worked with, of the ten in the base (beta spec §7.8): Sol on the fields, Tamsin in the kitchen, Mara
 * at the clinic and Hollis at the workshop. Woodcutting and herding have nobody: Bram and Fen were cut before the test,
 * so nobody does them and the board never gives them (BOARD_DUTIES); their stations still take work (the woodpile's
 * logs are the builder's), done alone.
 */
export const DUTY_WITH: Readonly<Record<DutyId, NpcId | null>> = Object.freeze({
  farmer: 'sol', woodcutter: null, cook: 'tamsin', healer: 'mara', builder: 'hollis', herder: null,
});

/** The duties the board gives: the four someone in the base does. */
export const BOARD_DUTIES: readonly DutyId[] = Object.freeze(['farmer', 'cook', 'healer', 'builder']);

/**
 * The duty on the board on `day` out of `pool`: the farmer on day 1, then one picked by `rngFor(seed, 'board', day)` from
 * those that fit, which is all but the day before's. Null when nothing fits: the board then says `No duty today.` It
 * walks the days from 1, so it is a few hundred cheap steps late in a run: ask once a day, not every frame.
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
      const fits = this.pool.filter((x) => x !== yesterday);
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
  | 'herbBed' | 'healerDoor' | 'workbench' | 'repair' | 'penFeed' | 'penFence' | 'pantry' | 'chopTable';

/** The stations that stand in one place for ever, as stationSpot lays them out: every one but the three that move. */
export type FixedStation = Exclude<StationId, 'fellTree' | 'resin' | 'repair'>;

export const FIXED_STATIONS: readonly FixedStation[] = [
  'bed1', 'bed2', 'bed3', 'bed4', 'board', 'trough', 'store', 'hearth', 'serve', 'woodpile',
  'herbBed', 'healerDoor', 'workbench', 'penFeed', 'penFence', 'pantry', 'chopTable',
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

/**
 * The indoor stations (part 6b), in their house's frame (x along its front, z out of it; core/houseRooms): where you
 * stand, and what you work at. The cookhouse's hearth by the pot, a step back from the slab; the pantry in its back-left
 * corner by the barrels and baskets, where the crops from the store go; the chopping table's near board (BOARDS[0]); the
 * healer's worktable from its front, the mortar on it; and the workshop's workbench on the back wall.
 */
const INDOOR = {
  hearth: { house: 'cookhouse', at: { x: 3.2, z: 0.5 }, work: POT },
  pantry: { house: 'cookhouse', at: { x: -4.0, z: -1.9 }, work: { x: -5.0, z: -2.9 } },
  chopTable: { house: 'cookhouse', at: { x: BOARDS[0].x, z: -1.4 }, work: BOARDS[0] },
  healerDoor: { house: 'healer', at: { x: -1.9, z: 0.45 }, work: { x: -2.1, z: -0.55 } },
  workbench: { house: 'workshop', at: { x: -0.5, z: -2.62 }, work: { x: -0.5, z: -3.62 } },
} as const satisfies Partial<Record<FixedStation, { house: string; at: Pt; work: Pt }>>;

/** The indoor stations, each with the walk-in house it is in (core/baseLayout WALKIN_HOUSES): used only from inside it. */
export const INDOOR_STATIONS: Readonly<Partial<Record<StationId, string>>> = Object.freeze(
  Object.fromEntries(Object.entries(INDOOR).map(([k, v]) => [k, v.house])),
);
const inside = (id: keyof typeof INDOOR, which: 'at' | 'work'): Pt => {
  const s = INDOOR[id];
  return toWorld(prop(s.house), s[which].x, s[which].z);
};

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
    // The cookhouse's: the hearth, the pantry and the chopping table inside (part 6b: INDOOR), the store off the east
    // side wall (the side nearer the hatch, where the stores come in) and the serving spot at the other, west, front corner.
    hearth: inside('hearth', 'at'),
    pantry: inside('pantry', 'at'),
    chopTable: inside('chopTable', 'at'),
    store: toWorld(cook, -(cook.w / 2 + STORE_OFF), 0),
    serve: toWorld(cook, cook.w / 2, cook.d / 2 + FRONT_OUT),
    woodpile: toWorld(pile, 0, pile.d / 2 + FRONT_OUT),
    herbBed: toWorld(herbs, 0, herbs.d / 2 - EDGE_IN),
    healerDoor: inside('healerDoor', 'at'),
    workbench: inside('workbench', 'at'),
    penFeed: toWorld(pen, pen.w / 2 - FEED_IN, pen.d / 2 + FRONT_OUT),
    penFence: toWorld(pen, pen.w / 2 + FENCE_OFF, 0),
  };
}

const FIXED = layOut();

/**
 * What each fixed station is worked at: the thing itself, where layOut has the place to stand by it. A bed and the herb
 * bed are their own middle (the soil, from anywhere at their edge), the woodpile its middle, and a building's or the
 * pen's stations the point of its wall they stand off: the door, the side wall, the rail.
 */
function workOut(): Readonly<Record<FixedStation, Pt>> {
  const cook = prop('cookhouse'), pen = prop('pen'), healer = prop('healer'), workshop = prop('workshop');
  const mid = (id: string): Pt => toWorld(prop(id), 0, 0);
  const front = (p: BaseProp, along = 0): Pt => toWorld(p, along, p.d / 2);
  return {
    bed1: mid('field1'), bed2: mid('field2'), bed3: mid('field3'), bed4: mid('field4'),
    board: front(prop('dutyBoard')),
    trough: front(pen),
    hearth: inside('hearth', 'work'),
    pantry: inside('pantry', 'work'),
    chopTable: inside('chopTable', 'work'),
    store: toWorld(cook, -cook.w / 2, 0),
    serve: front(cook, cook.w / 2),
    woodpile: mid('woodpile'),
    herbBed: mid('herbBed'),
    healerDoor: inside('healerDoor', 'work'),
    workbench: inside('workbench', 'work'),
    penFeed: front(pen, pen.w / 2 - FEED_IN),
    penFence: toWorld(pen, pen.w / 2, 0),
  };
}

const WORKED = workOut();

// The stations that move: the tree to fell next, the day's resin tree and the day's repair.

const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.z - b.z);
/** The forest's edge and its meeting place, where the lists below are measured from: read on first use, not when the module loads. */
const edge = () => placeSpot('forestEdge', 0);
const meet = () => placeSpot('meetForest', 0);
/** The trees within this many metres of the forest meeting place are never felled: they are the whisperers' cover. */
const MEET_KEEP = 8;
/** A tree is worked this far off its bark. */
const OFF_BARK = 1;
const ALL_TREES = TREES.map((_, i) => i);

/**
 * A frozen list of numbers that is worked out when it is first read, not when the module loads: the lists below stand on
 * the forest's spots, which the title's first task would have to build for them. It is an ordinary array to its readers
 * (the proxy fills its own target on the first thing done to it, then leaves everything to the array).
 */
function lazyList(build: () => number[]): readonly number[] {
  const target: number[] = [];
  let filled = false;
  const fill = (): number[] => {
    if (!filled) {
      // Filled only once the build has succeeded: a build that throws throws again on the next read, never an empty list.
      const list = build();
      filled = true;
      target.push(...list);
      Object.freeze(target);
    }
    return target;
  };
  return new Proxy(target, {
    get: (t, k, r) => Reflect.get(fill(), k, r),
    has: (t, k) => Reflect.has(fill(), k),
    ownKeys: () => Reflect.ownKeys(fill()),
    isExtensible: (t) => (fill(), Reflect.isExtensible(t)),
    getOwnPropertyDescriptor: (t, k) => Reflect.getOwnPropertyDescriptor(fill(), k),
  });
}

/** The three trees nearest the forest's edge, where Bram works: they are tapped, never felled. */
export const RESIN_TREES: readonly number[] = lazyList(() => {
  const at = edge();
  return [...ALL_TREES].sort((a, b) => dist(TREES[a], at) - dist(TREES[b], at)).slice(0, 3);
});

/** The trees in the order they are felled: every other tree, nearest the base centre first, but those by the meeting place. */
export const FELL_ORDER: readonly number[] = lazyList(() => {
  const at = meet();
  return ALL_TREES
    .filter((i) => !RESIN_TREES.includes(i) && dist(TREES[i], at) > MEET_KEEP)
    .sort((a, b) => Math.hypot(TREES[a].x, TREES[a].z) - Math.hypot(TREES[b].x, TREES[b].z));
});

/** Where the next tree is felled, `felled` being down already: OFF_BARK m off its trunk, on the side toward the base centre. */
function fellSpot(felled: number): Pt {
  if (!Number.isInteger(felled) || felled < 0 || felled >= FELL_ORDER.length) throw new RangeError(`no tree is left to fell after ${felled}`);
  const t = TREES[FELL_ORDER[felled]], k = 1 - (t.r + OFF_BARK) / Math.hypot(t.x, t.z);
  return { x: t.x * k, z: t.z * k };
}

/** Where the resin is tapped on `day`: the resin trees take turns a day each, worked OFF_BARK m off the far side from the edge. */
function resinSpot(day: number): Pt {
  const t = TREES[RESIN_TREES[((day % RESIN_TREES.length) + RESIN_TREES.length) % RESIN_TREES.length]];
  // The way the people at the forest's edge face: into the trees.
  const k = t.r + OFF_BARK;
  const { yaw } = edge();
  return { x: t.x + Math.sin(yaw) * k, z: t.z - Math.cos(yaw) * k };
}

/** A repair: where it is done and what is mended, as `Mend the pen gate.` names it. */
export interface Repair {
  readonly x: number;
  readonly z: number;
  readonly label: string;
}

/**
 * A repair is done this far out from the middle of the front: past the door step, where people stand at a hut's door
 * and the trough stands at the pen's gate, by more than 2.5 m (Review Focus 5).
 */
const REPAIR_OUT = 3.75;

/** Every repair there can be: each hut's door, the Chart House door and the pen gate. */
export const REPAIRS: readonly Repair[] = Object.freeze([
  ...[1, 2, 3, 4, 5, 6].map((n) => [`hut${n}`, `the door of hut ${n}`] as const),
  ['chartHouse', 'the Chart House door'] as const,
  ['pen', 'the pen gate'] as const,
].map(([id, label]) => {
  const p = prop(id);
  return Object.freeze({ ...toWorld(p, 0, p.d / 2 + REPAIR_OUT), label });
}));

/** What each of REPAIRS mends, in its order: the middle of that door or gate. */
const REPAIR_DOORS: readonly Pt[] = Object.freeze(
  ['hut1', 'hut2', 'hut3', 'hut4', 'hut5', 'hut6', 'chartHouse', 'pen'].map((id) => {
    const p = prop(id);
    return Object.freeze(toWorld(p, 0, p.d / 2));
  }));

/** The builder's repair on `day` of world `seed`: one of REPAIRS, picked by `rngFor(seed, 'repair', day)`. */
export function repairToday(seed: number, day: number): Repair {
  const r = rngFor(seed, 'repair', day).pick(REPAIRS);
  return { x: r.x, z: r.z, label: r.label };
}

/**
 * Where station `id` is, in world metres from the base centre. The beds are each field's edge nearest the hatch; the
 * trough is the pen gate; the cookhouse has three (hearth, store, serve); the rest come from door steps and the new
 * props. Three move: `fellTree` is by the next tree to fell once `felled` are down (a RangeError when none is left),
 * `resin` by the resin tree of `day`, and `repair` at the repair of `day` in world `seed`. Every one stands 2.5 m or
 * more from the next fixed one and from every slot people stand in (Review Focus 5), so no person stands on a station.
 */
export function stationSpot(id: StationId, day: number, seed: number, felled: number): Pt {
  switch (id) {
    case 'fellTree': return fellSpot(felled);
    case 'resin': return resinSpot(day);
    case 'repair': {
      const r = repairToday(seed, day);
      return { x: r.x, z: r.z };
    }
    default: {
      const s = FIXED[id];
      return { x: s.x, z: s.z };
    }
  }
}

/**
 * What station `id` is worked at, in world metres from the base centre: the thing its place (stationSpot) stands by,
 * which someone working there faces. The fixed ones are workOut's; `fellTree` and `resin` are their tree's trunk, and
 * `repair` the door or gate the day's repair mends.
 */
export function stationWork(id: StationId, day: number, seed: number, felled: number): Pt {
  switch (id) {
    case 'fellTree': {
      if (!Number.isInteger(felled) || felled < 0 || felled >= FELL_ORDER.length) throw new RangeError(`no tree is left to fell after ${felled}`);
      const t = TREES[FELL_ORDER[felled]];
      return { x: t.x, z: t.z };
    }
    case 'resin': {
      const t = TREES[RESIN_TREES[((day % RESIN_TREES.length) + RESIN_TREES.length) % RESIN_TREES.length]];
      return { x: t.x, z: t.z };
    }
    case 'repair': {
      const r = repairToday(seed, day), door = REPAIR_DOORS[REPAIRS.findIndex((q) => q.x === r.x && q.z === r.z)];
      return { x: door.x, z: door.z };
    }
    default: {
      const s = WORKED[id];
      return { x: s.x, z: s.z };
    }
  }
}

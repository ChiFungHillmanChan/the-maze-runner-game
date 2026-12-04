import type { Dir } from '../core/grid';
import { rngFor } from '../core/rng';
import type { BodyId, Palette } from './bodies';
import type { PlaceId } from './places';

// The cast (spec §6.2): the people in the base when the newcomer is found, the two newcomers found later (§6.6), and
// Hollis, the mender (§6.3), who makes twenty with you. Who they are, what they do, where they work and sleep, and their
// colours. Their days are routine.ts. The ten the beta starts with (people/roster ROSTER_START) do the jobs the beta
// gives them (beta spec §3.1, §7.8); the nine cut before the test keep their old rows, which their bodies play when
// they stand in for the unnamed character.

export type NpcId =
  | 'rook' | 'mara' | 'ivo' | 'cass' | 'oren' | 'pell' | 'juno' | 'bram' | 'tamsin'
  | 'ewan' | 'fen' | 'kit' | 'sol' | 'dace' | 'lio' | 'wren' | 'tove' | 'arlo' | 'hollis';

export type Duty =
  | 'leader' | 'runner' | 'chartmaker' | 'healer' | 'farmer' | 'woodcutter' | 'cook' | 'builder' | 'herder' | 'lookout' | 'driver'
  | 'listener' | 'hand' | 'none';

/**
 * One person. `work` and `workSlot` are where their duty keeps them (Rook goes round three places: routine.ts); a
 * runner's is their own gate, where they stand when everyone is kept home. `gate` is the runner's gate, `arrivesOn` a
 * newcomer's own day, when a wayfinder finds them at a gate at dawn unless the story brought them sooner
 * (story/newcomers dueDay), and `trustStart` their trust in the newcomer at the start, 0..100.
 */
export interface NpcDef {
  id: NpcId;
  name: string;
  body: BodyId;
  duty: Duty;
  dutyLabel: string;
  work: PlaceId;
  workSlot: number;
  hut: PlaceId;
  hutSlot: number;
  gate?: Dir;
  arrivesOn?: number;
  whisperer?: true;
  trustStart: number;
}

type Row = Omit<NpcDef, 'id' | 'workSlot' | 'hutSlot'> & { workSlot?: number };

/**
 * The cast in order: a person's place in this list is their slot at the cookhouse and the campfire. The ten work as
 * the beta gives them (spec §3.1, §7.8): Mara at the clinic, Sol on the fields, Lio at the workshop where the truck
 * parks, Dace at the forest's edge as before (listening, since no gate is near enough to his meetings), Hollis at the
 * workshop he sleeps in, and Tove, whose job the dev has not decided, at the cookhouse as before. Where one of the ten
 * took over a cut person's work, the cut one gives it up so no two work one round: Juno, the old healer, keeps to the
 * campfire, and Bram, whose fields are Sol's, works only the forest.
 */
const ROWS: readonly Row[] = [
  { name: 'Rook', body: 'OldClassy_Male', duty: 'leader', dutyLabel: 'Leader', work: 'chartHouse', workSlot: 1, hut: 'hut1', trustStart: 30 },
  { name: 'Mara', body: 'Casual2_Female', duty: 'healer', dutyLabel: 'Healer', work: 'healer', hut: 'hut2', trustStart: 15 },
  { name: 'Ivo', body: 'Casual_Male', duty: 'runner', dutyLabel: 'Wayfinder', work: 'gateE', hut: 'hut3', gate: 'E', trustStart: 30 },
  { name: 'Cass', body: 'Casual3_Female', duty: 'runner', dutyLabel: 'Wayfinder', work: 'gateS', hut: 'hut2', gate: 'S', trustStart: 20 },
  { name: 'Oren', body: 'Casual2_Male', duty: 'runner', dutyLabel: 'Wayfinder', work: 'gateW', hut: 'hut3', gate: 'W', trustStart: 5 },
  { name: 'Pell', body: 'Suit_Female', duty: 'chartmaker', dutyLabel: 'Chartmaker', work: 'chartHouse', hut: 'hut1', trustStart: 20 },
  { name: 'Juno', body: 'Doctor_Female', duty: 'healer', dutyLabel: 'Healer', work: 'campfire', hut: 'hut2', trustStart: 15 },
  { name: 'Bram', body: 'Worker_Male', duty: 'woodcutter', dutyLabel: 'Woodcutter', work: 'forestEdge', hut: 'hut4', trustStart: 30 },
  { name: 'Tamsin', body: 'Chef_Female', duty: 'cook', dutyLabel: 'Cook', work: 'cookhouse', hut: 'hut4', trustStart: 12 },
  { name: 'Ewan', body: 'Casual3_Male', duty: 'builder', dutyLabel: 'Builder', work: 'workshop', hut: 'hut3', trustStart: 20 },
  { name: 'Fen', body: 'Worker_Female', duty: 'herder', dutyLabel: 'Herder', work: 'pen', hut: 'hut4', trustStart: 0 },
  { name: 'Kit', body: 'Casual_Female', duty: 'lookout', dutyLabel: 'Lookout', work: 'bellTower', hut: 'hut1', trustStart: 20 },
  { name: 'Sol', body: 'Suit_Male', duty: 'farmer', dutyLabel: 'Farmer', work: 'fields', hut: 'hut5', trustStart: 0 },
  { name: 'Dace', body: 'Doctor_Male', duty: 'listener', dutyLabel: 'Listener', work: 'forestEdge', workSlot: 1, hut: 'hut6', whisperer: true, trustStart: 10 },
  { name: 'Lio', body: 'Casual2_Male', duty: 'driver', dutyLabel: 'Driver', work: 'workshop', workSlot: 1, hut: 'hut6', whisperer: true, trustStart: 10 },
  { name: 'Wren', body: 'OldClassy_Female', duty: 'hand', dutyLabel: "Farmer's hand", work: 'fields', workSlot: 1, hut: 'hut6', whisperer: true, trustStart: 10 },
  { name: 'Tove', body: 'Casual3_Female', duty: 'hand', dutyLabel: 'Undecided', work: 'cookhouse', hut: 'hut5', arrivesOn: 2, trustStart: 20 },
  { name: 'Arlo', body: 'Chef_Male', duty: 'hand', dutyLabel: "Herder's hand", work: 'pen', workSlot: 1, hut: 'hut5', arrivesOn: 34, trustStart: 20 },
  // The six huts are full, so the builder sleeps in the workshop, on the cot in its back corner (part 6b).
  { name: 'Hollis', body: 'OldClassy_Male', duty: 'builder', dutyLabel: 'Builder and mender', work: 'workshop', workSlot: 2, hut: 'workshopCot', trustStart: 10 },
];

/** At the cookhouse and the campfire everyone has a slot of their own, their place in the cast, for meals, the fire and work. */
const SHARED_PLACES: ReadonlySet<PlaceId> = new Set(['cookhouse', 'campfire']);

/** Everyone, in order. Each hut sleeps three, in that order (Hollis, on the workshop's cot, alone); elsewhere a work slot is 0 unless the row gives one. */
export const CAST: readonly NpcDef[] = Object.freeze(ROWS.map((r, i) => Object.freeze({
  ...r,
  id: r.name.toLowerCase() as NpcId,
  workSlot: SHARED_PLACES.has(r.work) ? i : (r.workSlot ?? 0),
  hutSlot: ROWS.slice(0, i).filter((q) => q.hut === r.hut).length,
})));

const BY_ID = new Map(CAST.map((d) => [d.id, d]));

/** The person with this id; throws for one there is not. */
export function npcDef(id: NpcId): NpcDef {
  const d = BY_ID.get(id);
  if (!d) throw new RangeError(`no one in the base is called ${String(id)}`);
  return d;
}

/** The cast's place in CAST: their slot at the cookhouse and the campfire. */
export const castIndex = (id: NpcId): number => CAST.indexOf(npcDef(id));

// The colours people are tinted with: natural skin and hair, and muted, worn clothes.
const SKIN = [0xf1d3bc, 0x8a5a3a, 0xe0b896, 0x5a3622, 0xc89a72, 0xa87650, 0x6b4128, 0xd8a982];
const HAIR = [0x1c1410, 0x6a4426, 0xc8a060, 0x3b2616, 0x8e4a22, 0x9a9a94, 0x2a1a10, 0xb07a40];
const SHIRT = [0x6b7a4a, 0x4e6070, 0x9a5a3a, 0xc8b898, 0x7a3a34, 0x5a6a5a, 0x46506a, 0x8a7a5a];
const TROUSERS = [0x3e3a34, 0x4a4e58, 0x5a4a38, 0x36404a, 0x6a5e4a, 0x2e2e30, 0x4a5240, 0x5e4e44];
const ACCENT = [0x5a3a22, 0x3a2a1e, 0x7a6a50, 0x2a2a2a, 0x8a6a3a, 0x4a3a2e, 0x6a4a2a, 0x30302a];

/** A person's colours: the same in every world (seed 1), drawn from the lists above. */
export function paletteFor(id: NpcId): Palette {
  npcDef(id);
  const rng = rngFor(1, 'palette', id);
  return { skin: rng.pick(SKIN), hair: rng.pick(HAIR), shirt: rng.pick(SHIRT), trousers: rng.pick(TROUSERS), accent: rng.pick(ACCENT) };
}

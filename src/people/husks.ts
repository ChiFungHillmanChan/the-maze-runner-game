import { CONFIG } from '../config';
import { RUN_DAYS } from '../core/hours';
import { rngFor } from '../core/rng';
import { SECTORS } from '../core/sectors';
import type { World } from '../core/world';
import { CAST, type NpcId } from './cast';
import { hasFlag, type PeopleSave } from './state';

// The Husks (beta spec §7.6, §8.5): the characters the dev cut. Ten at the start, NPC_01 to NPC_10: the nine cut before
// the test (Ivo, Cass, Oren, Juno, Bram, Ewan, Fen, Wren, Arlo) and NPC_10, the v0.2 protagonist, your previous version
// (Remy; its owner key in code is `you`). A Husk's id is its plate's number less one. People cut this run become NPC_11,
// NPC_12, … (ids 10, 11, …): the run keeps that list (story/huskRun `extra`, the id→owner map), handed in here as
// `extra`. Debug Husks take ids from MAX_HUSKS on, so they never wear an owner's.

export type HuskOwner = 'you' | NpcId;

/** NPC_01 … NPC_10 in plate order (§8.5): a Husk's id is its owner's index here. */
export const HUSK_OWNERS: readonly HuskOwner[] = Object.freeze(['ivo', 'cass', 'oren', 'juno', 'bram', 'ewan', 'fen', 'wren', 'arlo', 'you'] as HuskOwner[]);
/** The Husks at the start of every run (§7.6). */
export const HUSK_COUNT = 10;
/** The most a run can have: the ten, and up to ten people cut this run (one a night at most, plus the day-6 cut). */
export const MAX_HUSKS = 20;
/** NPC_10: your previous version (Remy). Its touch while you are not sprinting is Stand-In (§7.3). */
export const OWN_HUSK = 9;
/** 0 .. HUSK_COUNT - 1: the ten. */
export const ALL_HUSKS: readonly number[] = Object.freeze(Array.from({ length: HUSK_COUNT }, (_, i) => i));
/** Every owner a Husk can have: you (NPC_10), then the cast in order (the nine cut and anyone cut this run). */
export const ALL_OWNERS: readonly HuskOwner[] = Object.freeze(['you' as HuskOwner, ...CAST.map((d) => d.id)]);

const OWNER_SET: ReadonlySet<string> = new Set(ALL_OWNERS);
export const isHuskOwner = (x: unknown): x is HuskOwner => typeof x === 'string' && OWNER_SET.has(x);

/** Husk `id`'s plate (S18 `bed.plate`): `NPC_` and its number, two digits at least (id 0 is NPC_01). */
export function plateOf(id: number): string {
  return `NPC_${String(id + 1).padStart(2, '0')}`;
}

/** The id of `owner`'s Husk: one of the ten, or a person cut this run (in `extra`); throws for an owner there is not. */
export function huskOf(owner: HuskOwner, extra: readonly NpcId[] = []): number {
  const fixed = HUSK_OWNERS.indexOf(owner);
  if (fixed >= 0) return fixed;
  const cut = owner === 'you' ? -1 : extra.indexOf(owner);
  if (cut >= 0 && HUSK_COUNT + cut < MAX_HUSKS) return HUSK_COUNT + cut;
  throw new RangeError(`no Husk belongs to ${String(owner)}`);
}

/** Whose Husk `id` is: null for an id no one owns (a debug Husk's, or no whole number in range). */
export function ownerOf(id: number, extra: readonly NpcId[] = []): HuskOwner | null {
  if (!Number.isInteger(id) || id < 0 || id >= MAX_HUSKS) return null;
  return id < HUSK_COUNT ? HUSK_OWNERS[id] : extra[id - HUSK_COUNT] ?? null;
}

/** The id an owner goes by in the names book and in flags: Remy for NPC_10 (`you`), else the owner's own id. */
export function nameIdOf(owner: HuskOwner): string {
  return owner === 'you' ? 'remy' : owner;
}

/** Stage 04's cut (§7.5): the flag set on the day a person was cut, read here as data. */
export const DROPPED_PREFIX = 'dropped.';
/** A Husk rescued (stage 07, §8.6): set on the day it rose a person again; it walks no more. */
export const RESCUED_PREFIX = 'rescued.';
/** A name deleted (stage 10, §10.6): gone for good; it walks no more and is never in the ring. */
export const DELETED_PREFIX = 'deleted.';
export const rescuedFlag = (owner: HuskOwner): string => `${RESCUED_PREFIX}${nameIdOf(owner)}`;
export const deletedFlag = (owner: HuskOwner): string => `${DELETED_PREFIX}${nameIdOf(owner)}`;

/** What makes a Husk its person's: the rag's colour round its neck, and its height as a share of the herd's. */
export interface HuskLook { rag: number; size: number }

/** Each rag's colour, from its person's life outside: no two within 40 of each other in RGB. */
const RAGS: Readonly<Record<HuskOwner, number>> = {
  you: 0xd8d2c4, // plain linen
  rook: 0x2f3b63, // a head teacher's navy
  mara: 0xe05a1a, // rescue orange
  ivo: 0x2c5fa8, // postal blue
  cass: 0xb3221c, // fire red
  oren: 0x1b1b1e, // night-guard black
  pell: 0xc23b6e, // survey tape pink
  juno: 0x7fb7d9, // scrubs blue
  bram: 0x4d6b2e, // woodsman's green
  tamsin: 0xf2efe6, // a cook's white
  ewan: 0xf08c00, // site orange
  fen: 0x8a6a4a, // shepherd's wool
  kit: 0x9b3fb5, // climbing-rope purple
  sol: 0xbfe6a8, // pale sap
  dace: 0x1f8a80, // recorder teal
  lio: 0x5a2d82, // night-bus purple
  wren: 0x6f8f3a, // garden moss
  tove: 0xe8c547, // delivery yellow
  arlo: 0x4f9a7a, // vet green
  hollis: 0x7a4a2a, // old leather
};

/** Yours is 0.98; a man's body 1.02 and a woman's 0.95, which keeps a posed figure inside the herd's FIGURE_H. */
const sizeOf = (owner: HuskOwner): number => {
  if (owner === 'you') return 0.98;
  const body = CAST.find((d) => d.id === owner)!.body;
  return body.endsWith('_Male') ? 1.02 : 0.95;
};

export const HUSK_LOOKS: Readonly<Record<HuskOwner, HuskLook>> = Object.freeze(
  Object.fromEntries(ALL_OWNERS.map((o) => [o, Object.freeze({ rag: RAGS[o], size: sizeOf(o) })])) as Record<HuskOwner, HuskLook>,
);

/**
 * What each Husk holds (spec 6.2, 6.3 and, for Mara, 6.4): its person's most important memory, as they say it the
 * moment they get it back, when their Husk is shot at the exit. One sentence each, in their own words. Yours tells
 * nothing of who you were outside: that is ending 11's to tell. Mara's tells the rescue and never her real name, which
 * is learnt only through the wrong password (spec 8: none of its clues appears on a first play).
 */
export const HUSK_HOLDS: Readonly<Record<HuskOwner, string>> = Object.freeze({
  you: 'Somebody left a light on for me, and they are still waiting.',
  rook: 'I watched them tear my school down, and I am afraid nothing I knew is left out there.',
  mara: 'On my last mountain rescue I left a teammate behind to save myself, and I never want to be that person again.',
  ivo: 'There is one letter I never delivered, and I still know the door it was for.',
  cass: 'There was one fire I could not reach in time, and fire has frightened me ever since, and I still go in.',
  oren: 'For years I guarded an empty tower block alone at night, and nobody ever came.',
  pell: 'The last land I ever surveyed was one small field, and I still know every edge of it.',
  juno: 'I sat with my last patient until morning, and I promised to remember her name.',
  bram: 'The day my father taught me the axe, he stood behind me with his hands over mine.',
  tamsin: "On my café's last day I cooked for everyone who came, and I let nobody pay.",
  ewan: 'The first house I ever built is still standing, and a family I never met lives in it.',
  fen: 'I lost my dog on the hill in the fog, and I called for her until it was dark.',
  kit: 'The first time I stood on a summit I could see so far that I laughed out loud.',
  sol: 'I remember now what I chose to forget, and this time I think I can carry it.',
  dace: 'I once recorded someone I love saying my name, and I never dared to play it back.',
  lio: 'My last night bus ran empty to the end of the line, and I said goodnight anyway.',
  wren: 'I once tended a garden maze, and it was the one where a child was lost.',
  tove: 'My last delivery was a hot dinner for an old man, and he had laid the table for two.',
  arlo: 'I walked out of my last exam half done, and I never learned if I would have passed.',
  hollis: 'I brought the gun in here to put an end to this place, and I never did.',
});

/** The owners in `raw` (anything stored or imported), each once, in ALL_OWNERS order: what is not an owner is dropped. */
export function readOwners(raw: unknown): HuskOwner[] {
  if (!Array.isArray(raw)) return [];
  return ALL_OWNERS.filter((o) => raw.includes(o));
}

/** The look of a Husk with no owner: a grey rag, at the herd's own height. */
export const NO_LOOK: HuskLook = Object.freeze({ rag: 0x5e5a52, size: 1 });

/** Husk `id`'s look: NO_LOOK for an id with no owner. */
export function huskLook(id: number, extra: readonly NpcId[] = []): HuskLook {
  const owner = ownerOf(id, extra);
  return owner === null ? NO_LOOK : HUSK_LOOKS[owner];
}

/**
 * Husk i's home, for every id a run can have (0 .. MAX_HUSKS - 1): one of zone (i % 6)'s burrows, a seeded shuffle per
 * zone, distinct. world.burrows holds each zone's CONFIG.HUSKS.perZone in zone order (placeBurrows); the rest of them
 * stand empty.
 */
export function huskHomes(world: Pick<World, 'burrows' | 'seed'>): number[] {
  const { perZone } = CONFIG.HUSKS;
  const zones = SECTORS.length;
  const order = SECTORS.map((_, z) => rngFor(world.seed, 'husk-home', z).shuffle(world.burrows.slice(z * perZone, (z + 1) * perZone)));
  return Array.from({ length: MAX_HUSKS }, (_, i) => order[i % zones][Math.floor(i / zones) % perZone]);
}

/**
 * The Husks that walk on `day`'s night, in id order: the ten, and each person in `extra` cut by then (their
 * `dropped.` flag set on that day or before); none rescued (stage 07) or deleted (stage 10). None on night 7 (RUN_DAYS)
 * or later: they stay in their beds in `_cut/` while the dev empties it (§7.4, §12.2; story/cutBeds bedTime; beta 15a).
 */
export function huskIdsOut(people: PeopleSave, day: number, extra: readonly NpcId[] = []): number[] {
  if (day >= RUN_DAYS) return [];
  const flags = people.story.flags;
  const out: number[] = [];
  const walks = (o: HuskOwner): boolean => !hasFlag(people, rescuedFlag(o)) && !hasFlag(people, deletedFlag(o));
  HUSK_OWNERS.forEach((o, i) => {
    if (walks(o)) out.push(i);
  });
  extra.forEach((id, k) => {
    const cut = flags[`${DROPPED_PREFIX}${id}`];
    if (HUSK_COUNT + k < MAX_HUSKS && cut !== undefined && cut <= day && walks(id)) out.push(HUSK_COUNT + k);
  });
  return out;
}

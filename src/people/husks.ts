import { CONFIG } from '../config';
import { rngFor } from '../core/rng';
import { SECTORS } from '../core/sectors';
import type { World } from '../core/world';
import { CAST, type NpcId } from './cast';
import { arrived } from './lives';
import type { PeopleSave } from './state';

// The twenty Husks (spec 6.3, 7, 8.1): one for each person, yours first. A Husk's id is its owner's place in
// HUSK_OWNERS; it walks only once its person has come, from a home burrow of its own, in a rag of its person's colour
// and at its person's height. Debug Husks take ids from HUSK_COUNT on, so they never wear an owner's.

export type HuskOwner = 'you' | NpcId;

/** 'you', then CAST in order: a Husk's id is its owner's index here. */
export const HUSK_OWNERS: readonly HuskOwner[] = Object.freeze(['you' as HuskOwner, ...CAST.map((d) => d.id)]);
export const HUSK_COUNT = 20;
export const OWN_HUSK = 0;
/** 0 .. HUSK_COUNT - 1. */
export const ALL_HUSKS: readonly number[] = Object.freeze(Array.from({ length: HUSK_COUNT }, (_, i) => i));

const ID_OF = new Map(HUSK_OWNERS.map((o, i) => [o, i]));

/** The id of `owner`'s Husk; throws for an owner there is not. */
export function huskOf(owner: HuskOwner): number {
  const id = ID_OF.get(owner);
  if (id === undefined) throw new RangeError(`no Husk belongs to ${String(owner)}`);
  return id;
}

/** Whose Husk `id` is: null for an id no one owns (a debug Husk's, or no whole number in range). */
export function ownerOf(id: number): HuskOwner | null {
  return Number.isInteger(id) && id >= 0 && id < HUSK_COUNT ? HUSK_OWNERS[id] : null;
}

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
  Object.fromEntries(HUSK_OWNERS.map((o) => [o, Object.freeze({ rag: RAGS[o], size: sizeOf(o) })])) as Record<HuskOwner, HuskLook>,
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

/** The owners in `raw` (anything stored or imported), each once, in Husk order: what is not an owner is dropped. */
export function readOwners(raw: unknown): HuskOwner[] {
  if (!Array.isArray(raw)) return [];
  return HUSK_OWNERS.filter((o) => raw.includes(o));
}

/** The look of a Husk with no owner: a grey rag, at the herd's own height. */
export const NO_LOOK: HuskLook = Object.freeze({ rag: 0x5e5a52, size: 1 });

/** Husk `id`'s look: NO_LOOK for an id with no owner. */
export function huskLook(id: number): HuskLook {
  const owner = ownerOf(id);
  return owner === null ? NO_LOOK : HUSK_LOOKS[owner];
}

/**
 * Husk i's home: one of zone (i % 6)'s burrows, a seeded shuffle per zone, distinct. world.burrows holds each zone's
 * CONFIG.HUSKS.perZone in zone order (placeBurrows); the rest of them stand empty.
 */
export function huskHomes(world: Pick<World, 'burrows' | 'seed'>): number[] {
  const { perZone } = CONFIG.HUSKS;
  const zones = SECTORS.length;
  const order = SECTORS.map((_, z) => rngFor(world.seed, 'husk-home', z).shuffle(world.burrows.slice(z * perZone, (z + 1) * perZone)));
  return ALL_HUSKS.map((i) => order[i % zones][Math.floor(i / zones)]);
}

/** The Husks that walk on `day`'s night, in id order: yours, and each person who has `arrived`. */
export function huskIdsOut(people: PeopleSave, day: number): number[] {
  return ALL_HUSKS.filter((i) => {
    const owner = HUSK_OWNERS[i];
    return owner === 'you' || arrived(people, owner, day);
  });
}

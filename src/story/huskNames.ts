import { cellCenter } from '../core/grid';
import type { World } from '../core/world';
import { breakable } from '../people/breakables';
import { npcDef, type NpcId } from '../people/cast';
import { HUSK_OWNERS, deletedFlag, huskOf, isHuskOwner, nameIdOf, plateOf, type HuskOwner } from '../people/husks';
import { hasFlag, type PeopleSave } from '../people/state';
import { fragmentCell } from './memories';

// The Husks' names (beta spec §7.6, §8.5): each of the ten can be learned in two places; a learned name goes into the
// names book (core/keep, it survives Reinstall) and sets `learned.<name>` on the run. The ring of names you call from
// (§17.8) is the book's names, and the people cut this run whom you met: you knew them. Pure.

/** Where a name is learned (§8.5), as the hooks name it. */
export type NameSource =
  | 'ivo.tube' | 'ivo.note' | 'cass.statue' | 'cass.note' | 'oren.fountain' | 'oren.note' | 'juno.vault' | 'juno.crouch'
  | 'bram.sheet' | 'bram.axe' | 'ewan.fence' | 'ewan.bedpost' | 'fen.chalk' | 'fen.tamsin' | 'wren.tape' | 'wren.crouch'
  | 'arlo.sealed' | 'arlo.dc' | 'remy.page2' | 'remy.standin';

/** One of §8.5's twenty: whose name, and the stage that builds the place (06 is this one's). */
export interface NameSourceDef {
  readonly source: NameSource;
  readonly owner: HuskOwner;
  readonly stage: '04' | '05' | '06' | '07' | '08' | '10';
}

const def = (source: NameSource, owner: HuskOwner, stage: NameSourceDef['stage']): NameSourceDef => ({ source, owner, stage });

/** §8.5's two places for each of the ten, in plate order. */
export const NAME_SOURCES: readonly NameSourceDef[] = Object.freeze([
  def('ivo.tube', 'ivo', '06'), def('ivo.note', 'ivo', '05'),
  def('cass.statue', 'cass', '06'), def('cass.note', 'cass', '05'),
  def('oren.fountain', 'oren', '06'), def('oren.note', 'oren', '05'),
  def('juno.vault', 'juno', '08'), def('juno.crouch', 'juno', '07'),
  def('bram.sheet', 'bram', '06'), def('bram.axe', 'bram', '07'),
  def('ewan.fence', 'ewan', '06'), def('ewan.bedpost', 'ewan', '07'),
  def('fen.chalk', 'fen', '06'), def('fen.tamsin', 'fen', '04'),
  def('wren.tape', 'wren', '04'), def('wren.crouch', 'wren', '07'),
  def('arlo.sealed', 'arlo', '08'), def('arlo.dc', 'arlo', '10'),
  def('remy.page2', 'you', '07'), def('remy.standin', 'you', '06'),
]);

const BY_SOURCE: ReadonlyMap<string, NameSourceDef> = new Map(NAME_SOURCES.map((d) => [d.source, d]));
export const isNameSource = (x: unknown): x is NameSource => typeof x === 'string' && BY_SOURCE.has(x);
/** Whose name `source` gives. */
export const sourceOwner = (source: NameSource): HuskOwner => BY_SOURCE.get(source)!.owner;

/** The run's flag for a name learned: `learned.remy`, `learned.ivo`. */
export const learnedFlag = (owner: HuskOwner): string => `learned.${nameIdOf(owner)}`;

/** A Husk's name as the plate and the ring write it: Remy for NPC_10, else its person's. */
export function huskName(owner: HuskOwner): string {
  return owner === 'you' ? 'Remy' : npcDef(owner).name;
}

/**
 * What the dev's lines call `subject` when it is a Husk's owner this run (`{husk}` in S4 and S6.3; DevVoice.nameOf): one
 * of the ten by its plate (NPC_04) until its name is in the names book (`learned`, as the call ring reads it), then by
 * name; a person cut this run (NPC_11+) by name, since the player knew them. Null for a subject no Husk has, so the
 * caller names it its own way (a person in the base).
 */
export function spokenHusk(subject: string, learned: readonly string[], extra: readonly NpcId[]): string | null {
  if (extra.includes(subject as NpcId)) return huskName(subject as NpcId);
  if (!HUSK_OWNERS.includes(subject as HuskOwner)) return null;
  const owner = subject as HuskOwner;
  return learned.includes(nameIdOf(owner)) ? huskName(owner) : plateOf(huskOf(owner, extra));
}

/** The owner a names-book id stands for (`remy` is NPC_10), or null for an id no Husk has. */
export function ownerOfName(id: string): HuskOwner | null {
  if (id === 'remy') return 'you';
  return id !== 'you' && isHuskOwner(id) ? id : null;
}

/** The most names the ring holds (§17.8). */
export const RING_MAX = 12;

/**
 * The names the ring offers (§17.8), oldest at the top: the names book's (`learned`, in the order learned) that are a
 * Husk's, then each person cut this run (`extra`) whom you met (`met.<id>`), in the order they were cut; a deleted name
 * (stage 10) absent; RING_MAX at most.
 */
export function ringNames(learned: readonly string[], people: PeopleSave, extra: readonly NpcId[]): HuskOwner[] {
  const out: HuskOwner[] = [];
  const add = (o: HuskOwner | null): void => {
    if (o !== null && !out.includes(o) && !hasFlag(people, deletedFlag(o))) out.push(o);
  };
  for (const id of learned) add(ownerOfName(id));
  for (const id of extra) if (hasFlag(people, `met.${id}`)) add(id);
  return out.slice(0, RING_MAX);
}

/** How near (m) a name's place the player reads it. */
export const NAME_REACH = 1.6;

/** A name's place this stage puts in the world: where, and the prop drawn there (none for a carving). */
export interface NameSpot {
  readonly source: NameSource;
  readonly x: number;
  readonly z: number;
  /** The prop drawn (render/storyProps): Ivo's tube, a keepsake's shape; null for a carving. */
  readonly prop: { id: 'tube' | 'keepsake'; state: string } | null;
}

/** The first landmark of `kind` in zone `zone`'s, its cell's centre (the mementos' places too: story/mementos). */
export function landmarkAt(world: World, zone: number, kind: string): { x: number; z: number } {
  const mark = world.landmarks.find((l) => l.zone === zone && l.kind === kind) ?? world.landmarks.find((l) => l.zone === zone)!;
  return cellCenter(mark.cell);
}

const spotsByWorld = new WeakMap<World, readonly NameSpot[]>();

/**
 * The six places this stage puts in `world` (§8.5): Ivo's map tube by Sunscar's sun, the memento by the Ashen Reach
 * statue (Cass), by the Mossdeep fountain (Oren) and Chalkfield's (Fen, by its stones), the v0.1 sheet at Hollis's old
 * camp (Bram, beside the bundle's place), and the carving on the base fence (Ewan: the pen's east fence). Fixed for the
 * world.
 */
export function nameSpots(world: World): readonly NameSpot[] {
  let spots = spotsByWorld.get(world);
  if (spots) return spots;
  const camp = cellCenter(fragmentCell(world, 'oldcamp'));
  const fence = breakable('pen.east');
  const at = (source: NameSource, p: { x: number; z: number }, prop: NameSpot['prop']): NameSpot => ({ source, x: p.x, z: p.z, prop });
  spots = Object.freeze([
    at('ivo.tube', landmarkAt(world, 2, 'sun'), { id: 'tube', state: 'lying' }),
    at('cass.statue', landmarkAt(world, 0, 'statue'), { id: 'keepsake', state: 'small' }),
    at('oren.fountain', landmarkAt(world, 1, 'fountain'), { id: 'keepsake', state: 'small' }),
    at('fen.chalk', landmarkAt(world, 3, 'stones'), { id: 'keepsake', state: 'small' }),
    at('bram.sheet', { x: camp.x + 0.8, z: camp.z }, { id: 'keepsake', state: 'flat' }),
    at('ewan.fence', fence.spot, null),
  ]);
  spotsByWorld.set(world, spots);
  return spots;
}

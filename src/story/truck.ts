import { mission } from './ids';
import { KEEPSAKE_PRIORITY } from './memories';
import type { MissionDef } from './missions';

// The old truck's story (stage 9): the two parts she needs and where they lie, the flags that keep what was found,
// fitted, ridden and learned, whether she runs and who may drive her, and the two mission rows. Pure data: the beat
// (beats/truck) and the run (game/truck) act on it. Imports only the MissionDef type from missions, which spreads the rows.

export type PartId = 'wheel' | 'battery';
export const PARTS: readonly PartId[] = Object.freeze(['wheel', 'battery']);
/** Where each part lies: SECTORS index and landmark slot (zone E's dead tree, zone C's collapsed arch). */
export const PART_PLACE: Readonly<Record<PartId, { zone: number; slot: number }>> = Object.freeze({
  wheel: Object.freeze({ zone: 4, slot: 0 }),
  battery: Object.freeze({ zone: 2, slot: 1 }),
});
/** Set the day a part was picked up; cleared when it is fitted. */
export const heldPart = (p: PartId): string => `held.${p}`;
/** Set the day a part was fitted to her. */
export const fittedPart = (p: PartId): string => `part.${p}`;
/** Set the day of your first ride beside Lio: the lesson's card opens on it. */
export const RODE = 'rode.lio';
export const PART_REACH = 1.6;
export const FIT_REACH = 3.0;
/** A keepsake's. */
export const PART_PRIORITY = KEEPSAKE_PRIORITY;

export type Flags = Readonly<Record<string, number>>;

const TRUCK_FLAG = mission('truck');
const LESSON_FLAG = mission('drivelesson');

/** Fixed from the morning after `truck` was done. */
export function truckFixed(flags: Flags, day: number): boolean {
  return Object.hasOwn(flags, TRUCK_FLAG) && day > flags[TRUCK_FLAG]!;
}

/** Whether you may drive her yourself: the lesson passed. */
export function canDrive(flags: Flags): boolean {
  return Object.hasOwn(flags, LESSON_FLAG);
}

/** The fix: from the morning after Lio remembers, the wheel and the battery. */
const TRUCK_DEF: MissionDef = {
  id: 'truck', kind: 'request', chapter: 2, beat: 11, title: 'Lio: the old truck',
  objective: 'Find a wheel near the dead tree in zone E and a battery near the collapsed arch in zone C, and bring them to the truck by the workshop.',
  stars: 3, where: { kind: 'zone', label: 'Zone E · the dead tree; zone C · the collapsed arch' }, when: 'By day', outcomes: [],
  needs: ['memlio'], opens: 'morning', who: 'lio', reward: 'Lio drives the truck',
};

/** The lesson: open once she runs and you have ridden beside Lio. */
const LESSON_DEF: MissionDef = {
  id: 'drivelesson', kind: 'request', chapter: 2, beat: 11, title: 'Lio: a driving lesson',
  objective: 'Ask Lio for a driving lesson: round the three posts, then back to her place by the workshop.', stars: 2,
  where: { kind: 'base', label: 'The truck, by the workshop', at: 'workshop' }, when: 'By day', outcomes: [],
  needs: ['truck', `flag:${RODE}`], opens: 'now', who: 'lio', reward: 'You can drive the truck',
};

/** The two rows, as chapter 2 requests from Lio: missions.ts spreads them right after Hollis's old camp. */
export const TRUCK_DEFS: readonly MissionDef[] = Object.freeze([TRUCK_DEF, LESSON_DEF]);

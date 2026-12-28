import type { Dir } from '../../core/grid';

// S23, the first name (design 2026-12-27, approved by the owner that day): from day 3 on, the card says that the Husk of
// the chase had a name, Kit's chalk leads to what they left, and the name called at night brings them home. Screen texts
// only: nobody says any of it, so there is nothing to record. A sentence for each gate, and one each for him and her,
// for the languages that bend them.

export const LOST = {
  /** Day 3 on, while the name is not known. `{plate}` is the Husk's, NPC_01. */
  seek: '{plate} had a name. Something of theirs is still in the maze.',
  callHim: '{plate} is {name}. Tonight, call him by his name.',
  callHer: '{plate} is {name}. Tonight, call her by her name.',
  /** While they follow you. */
  home: 'Take {name} to the lift.',
  /** The same after 01:00, when the gates are shut to everybody else (lostNameBeat gates). */
  opens: 'The gates open for {name}.',
  /** As the lift takes them down: nothing more to see of them that night. */
  taken: '{name} is in the lift. Wait for the morning.',
  /** The morning after. */
  back: '{name} is back. The others are still out there.',
} as const;

/** Where the chalk begins, by the gate. */
export const LOST_FOLLOW: Readonly<Record<Dir, string>> = {
  N: 'Follow the chalk from the north gate.',
  E: 'Follow the chalk from the east gate.',
  S: 'Follow the chalk from the south gate.',
  W: 'Follow the chalk from the west gate.',
};

// The beta script's S12 (keepsakes), from docs/superpowers/specs/2026-12-01-beta-build-script.md. The script is the
// source: every string here is copied from it exactly (beta roadmap rule: quote, never reword). A line missing from it
// is added to the script first, marked `(added by spine)`. Pure data.

import type { EndingId } from '../ids';

/** A keepsake: its shelf name and the hint typed on its close-up. */
export interface Keepsake {
  name: string;
  hint: string;
}

/** S12: each ending's keepsake, keyed by ending id (a keepsake's id is its ending's). */
export const KEEPSAKES: Readonly<Record<EndingId, Keepsake>> = {
  nowall: { name: 'A chunk of wall', hint: 'With no walls you could walk straight to every landmark. Names you learn stay learned. And the pink stretch passes at 03:00, every night.' },
  sunset: { name: 'A sunset photo', hint: "Each sunset counts. Seven is fourteen. One more human thing and they'll know." },
  crash: { name: 'A frozen log (shakes)', hint: "You'll never stack your way up. Thirty metres. Climb." },
  write: { name: 'Your door plate · Script page 7', hint: 'The console next to the terminal says: developer only, except 03:00 to 05:00.' },
  swap: { name: 'Coffee mug, "project #7"', hint: 'They said it was cold in there. They get scared too.' },
  double: { name: 'Grey plate "NPC_10"', hint: 'NPC_10 was you. Their name is in your pocket. Everyone means all ten.' },
  bin: { name: 'Recycle-bin icon, one item', hint: 'Anyone still down there on night seven goes in the bin. Bring them up by night six.' },
  out: { name: 'A tile of grey floor', hint: 'Out there, far off, things are glowing.' },
  stay: { name: 'A glowing cube', hint: "There's a page now: abandoned games. Five names. One empty line." },
  first: { name: 'Floppy disk "mzkid99"', hint: 'They made an exit once. Ask them, on night six, if you can help.' },
  white: { name: 'A blank script page', hint: "You can't leave without a name." },
  ship: { name: 'A game box, one person missing', hint: "Night seven they empty _cut/. What's _cut/?" },
  all: { name: 'The special credits', hint: 'Everyone.' },
  coop: { name: "The dev's chair", hint: 'Your exit fits ten. _cut/ still had people in it.' },
  strike: { name: 'A piece of charcoal', hint: "Together, the build can't move you. And they remembered." },
  clear: { name: 'An empty name plate', hint: 'Deleted is deleted. Everyone needs zero shots.' },
  idle: { name: 'An alarm clock', hint: 'Two still minutes and they restart. What would three still days do?' },
  axed: { name: 'Folder `forgotten_names_final_v3`', hint: 'Nobody watching, nobody making. Watch something with them.' },
  scare: { name: 'A message slip, struck through', hint: "Don't tell them. Show them." },
  dc: { name: 'A small floating piece of wall', hint: 'Two broken minutes is enough to reach the sealed zone.' },
};

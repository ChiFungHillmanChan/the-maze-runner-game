import type { ReachedEnding } from '../story/book';
import { AFTER_LABELS, GROUP_LABELS, bookCount, endingDef, isEndingId, type EndingGroup } from '../story/endings';
import type { EndingId } from '../story/ids';
import { BOOK_LINES, CARD_BUTTONS } from '../story/script/s18';

// What an ending card says (beta spec §17.10), as plain text: the group's colour bar and label, the ending's name, its
// card line, what comes after it, the first time its keepsake, the count of endings found, and one button. Its own
// file, apart from endingCard.ts, so other UI can use it without an import cycle (endingCard.ts builds on menus.ts's
// Layer). The words are the script's (S5, S12, S18).

export interface EndingCardView {
  /** The group, for the colour bar. */
  group: EndingGroup;
  /** The group's label (S18 groups). */
  groupLabel: string;
  /** The ending's name (S18 names). */
  heading: string;
  /** The card line (S5). */
  line: string;
  /** "After: Rollback" (S18 after). */
  after: string;
  /** The keepsake, the first time: it goes on the shelf in your room. Null after. */
  keepsake: string | null;
  /** The shelf under the card's words (beta stage 13): the keepsake's silhouette, appearing the first time (`first`); null for the egg. */
  shelf: { id: EndingId; first: boolean } | null;
  /** "Endings found n / 20" (S18 book.count). */
  count: string;
  /** The one button: how play goes on (S18 card.*). */
  button: string;
}

/** "Keepsake: {name}" (S18 book.keepsake). */
export const keepsakeLine = (name: string): string => BOOK_LINES.keepsake.replace('{name}', name);

/** The card for ending `r.id`, with `found` of the twenty in the book. Its keepsake shows the first time only. */
export function endingCardView(r: ReachedEnding, found: number): EndingCardView {
  const def = endingDef(r.id);
  return {
    group: def.group,
    groupLabel: GROUP_LABELS[def.group],
    heading: def.name,
    line: def.card,
    after: AFTER_LABELS[def.after],
    keepsake: r.first && def.keepsake ? keepsakeLine(def.keepsake.name) : null,
    shelf: def.keepsake && isEndingId(r.id) ? { id: r.id, first: r.first } : null,
    count: bookCount(found),
    button: CARD_BUTTONS[def.after],
  };
}

/**
 * The card that stands over a run started after `ending` (Game puts it up over the black): every ending has one. None
 * after a plain catch or with no reload. While it is up the run asks for no pointer lock (main's startRun): its one
 * button needs the cursor, and its close asks for the lock itself.
 */
export function reloadCard(ending: ReachedEnding | null | undefined, found: number): EndingCardView | null {
  return ending ? endingCardView(ending, found) : null;
}

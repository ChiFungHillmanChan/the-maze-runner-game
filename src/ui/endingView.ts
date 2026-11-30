import type { ReachedEnding } from '../story/book';
import { endingDef, endingTitle, KIND_LABELS, type EndingAfter } from '../story/endings';

// What an ending card says (spec 10.1, step 5), as plain text: the full card the first time an ending is reached, the
// short one after. Its own file, apart from endingCard.ts, so the end screen in menus.ts can use it without an import
// cycle (endingCard.ts builds on menus.ts's Layer).

/** The ending card's text. `reveal` and `note` are null on the short card. */
export interface EndingCardView {
  heading: string;
  kind: string;
  reveal: string | null;
  note: string | null;
  button: string;
}

/** The primary button after each kind of ending: on from the dawn before, the exit again, or a new run. */
export const AFTER_BUTTON: Record<EndingAfter, string> = {
  ordinary: 'Go on from dawn',
  exit: 'Try the exit again',
  final: 'New Game',
};

export const BOOK_NOTE = 'Written in your endings book.';

/**
 * The card that stands over a reload after `ending` (Game puts it up over the black): the full card the first time an
 * ordinary ending is reached, and none after a later time, a plain death or with no reload. While it is up the run
 * asks for no pointer lock (main's startRun): its one button needs the cursor, and its close asks for the lock itself.
 */
export function reloadCard(ending: ReachedEnding | null | undefined): EndingCardView | null {
  return ending?.first ? endingCardView(ending) : null;
}

/** The card for ending `r.n`: its title and kind, and the first time, what it reveals and that the book has it now. */
export function endingCardView(r: ReachedEnding): EndingCardView {
  const def = endingDef(r.n);
  return {
    heading: endingTitle(r.n),
    kind: KIND_LABELS[def.kind],
    reveal: r.first ? `Revealed: ${def.reveals}.` : null,
    note: r.first ? BOOK_NOTE : null,
    button: AFTER_BUTTON[def.after],
  };
}

import { ENDINGS_KEY, loadBook, saveBook, type KV } from '../core/save';
import type { HuskOwner } from '../people/husks';
import { mergeBooks, movieSeen, recordEnding, withFreed, type EndingsBook } from '../story/book';
import type { BookId } from '../story/ids';

// The page's endings book (spec 10.2): one for the session, kept in memory and written through to storage. Storage
// that is blocked or refuses every write (a private window) still has the book in memory, so a second death in the
// same session gets the short card, not the full one again (Review Focus 1).

export interface SessionBook {
  /**
   * Ending `id` reached on `day` (in test `test`, when known): in the book, written through, and whether it was the
   * first time this browser reached it. The first time its scene is owed, until `movieSeen`.
   */
  record(id: BookId, day: number, test?: number): boolean;
  /** Ending `id`'s scene ended, watched or skipped (NG-2): owed no longer, written through. Nothing when none was owed. */
  movieSeen(id: BookId): void;
  /** `who`'s Husk was shot at the exit: kept in the book and written through, so the journal can show what it held. */
  freed(who: HuskOwner): void;
  /**
   * The book as it stands in memory, its endings and its freed alike. It reads no storage (GM-4): a run asks for it
   * every step, for the beats and for the mission board. What another tab wrote since comes in with `refresh`, and
   * with every `record`, `freed` and `merge`.
   */
  get(): EndingsBook;
  /**
   * The book with whatever another tab has written since merged in, read from storage: at a run's start, at a menu's
   * click that shows, weighs or exports it, and on the window's `storage` event (followStorage).
   */
  refresh(): EndingsBook;
  /** An imported file's book, merged in and written through. Nothing is ever lost (mergeBooks). */
  merge(b: EndingsBook): void;
}

/** The session's book on `kv` (null when storage is blocked): loaded once, and each change saved (saveBook merges). */
export function sessionBook(kv: KV | null): SessionBook {
  let book = loadBook(kv);
  /** What another tab recorded since, merged in, so `first` is the browser's and not only this page's. */
  const fresh = (): EndingsBook => (book = mergeBooks(book, loadBook(kv)));
  return {
    record(id, day, test) {
      const got = recordEnding(fresh(), id, day, test);
      book = got.book;
      saveBook(kv, book);
      return got.first;
    },
    movieSeen(id) {
      const now = fresh(), seen = movieSeen(now, id);
      if (seen === now) return;
      book = seen;
      saveBook(kv, book); // the stored entry still owes it, and seen in one book is seen in both (mergeBooks)
    },
    freed(who) {
      book = withFreed(fresh(), [who]);
      saveBook(kv, book);
    },
    get: () => book,
    refresh: fresh,
    merge(b) {
      book = mergeBooks(fresh(), b);
      saveBook(kv, book);
    },
  };
}

/**
 * Keeps `book` up with the browser's other tabs (GM-4): `target` (the window) hears a `storage` event when another tab
 * writes the endings book, or clears storage (key null), and the book is refreshed then. A write of this tab's own
 * raises none, and needs none.
 */
export function followStorage(
  book: Pick<SessionBook, 'refresh'>, target: { addEventListener(type: 'storage', fn: (e: { key: string | null }) => void): void },
): void {
  target.addEventListener('storage', (e) => {
    if (e.key === null || e.key === ENDINGS_KEY) book.refresh();
  });
}

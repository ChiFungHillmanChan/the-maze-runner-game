import { loadBook, saveBook, type KV } from '../core/save';
import type { HuskOwner } from '../people/husks';
import { mergeBooks, recordEnding, withFreed, type EndingsBook } from '../story/book';
import type { EndingNo } from '../story/endings';

// The page's endings book (spec 10.2): one for the session, kept in memory and written through to storage. Storage
// that is blocked or refuses every write (a private window) still has the book in memory, so a second death in the
// same session gets the short card, not the full one again (Review Focus 1).

export interface SessionBook {
  /** Ending `n` reached on `day`: in the book, written through, and whether it was the first time this browser reached it. */
  record(n: EndingNo, day: number): boolean;
  /** `who`'s Husk was shot at the exit: kept in the book and written through, so the journal can show what it held. */
  freed(who: HuskOwner): void;
  /** The book as it stands, with whatever another tab has written since. */
  get(): EndingsBook;
  /** An imported file's book, merged in and written through. Nothing is ever lost (mergeBooks). */
  merge(b: EndingsBook): void;
}

/** The session's book on `kv` (null when storage is blocked): loaded once, and each change saved (saveBook merges). */
export function sessionBook(kv: KV | null): SessionBook {
  let book = loadBook(kv);
  /** What another tab recorded since, merged in, so `first` is the browser's and not only this page's. */
  const fresh = (): EndingsBook => (book = mergeBooks(book, loadBook(kv)));
  return {
    record(n, day) {
      const got = recordEnding(fresh(), n, day);
      book = got.book;
      saveBook(kv, book);
      return got.first;
    },
    freed(who) {
      book = withFreed(fresh(), [who]);
      saveBook(kv, book);
    },
    get: fresh,
    merge(b) {
      book = mergeBooks(fresh(), b);
      saveBook(kv, book);
    },
  };
}

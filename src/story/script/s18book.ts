// The book's, the room's, the close-up's and the title's strings from S18 of the beta script
// (docs/superpowers/specs/2026-12-01-beta-build-script.md), by id, exactly as the script has them; all were added by
// book (beta stage 13), as is S15's `cr.next`. `{n}`, `{total}` and `{name}` are filled by code. Pure data.

export const BOOK_UI = Object.freeze({
  /** S18 book.map: the book's first page, the link web. */
  map: 'The map',
  /** S18 book.names: the names book's page. */
  names: 'Names',
  /** S18 book.games: the page after Keep Them Company. */
  games: 'Abandoned games',
  /** S18 book.secret: A Week Late's page. */
  secret: 'Secret page',
  /** S18 book.page: the page bar's count. */
  page: '{n} / {total}',
  /** S18 book.turn: the page bar's two buttons, read aloud. */
  prev: 'Previous page',
  next: 'Next page',
  /** S18 book.keys: how to turn the page, on a keyboard and by touch. */
  keys: { hint: '← → turn the page', touch: 'Swipe or tap ‹ › to turn the page' },
  /** S18 room.look / room.place / room.take: the room's prompts and the touch button's verb for each. */
  look: { prompt: '{name}', verb: 'Look' },
  place: { prompt: 'Put it in your room', verb: 'Put' },
  take: { prompt: 'Pick it up', verb: 'Take' },
  /** S18 closeup.back: the keepsake close-up's button and its keys. */
  back: { button: 'Put it back', keys: 'E · Esc' },
  /** S15 cr.next: the special credits' button. */
  creditsNext: 'Continue',
  /** S18 title.v1 / title.reinstalled / title.test: the title's marks. */
  v1: 'v1.0',
  reinstalled: 'reinstalled',
  test: 'Test #{n}',
} as const);

import type { BookId } from './ids';

// The title after an ending (beta spec §17.14; beta stage 13): the title page and its reel stay, and the last ending
// reached marks them a little until the next ending: Release a "v1.0" sticker on the logo, Too Soon "reinstalled" under
// it in small mono, Everyone grass beyond in the backdrop, Nobody Left no people in it, Shelved a folder on the logo.
// The rest leave the title as it is. Pure.

export type TitleLook = 'v1' | 'reinstalled' | 'grass' | 'empty' | 'folder';

/** The endings that mark the title, and how. */
export const TITLE_LOOKS: Readonly<Partial<Record<BookId, TitleLook>>> = Object.freeze({
  ship: 'v1', scare: 'reinstalled', all: 'grass', clear: 'empty', axed: 'folder',
});

/** The title's look after `last` (the test record's last ending), or null for the title as it is. */
export function titleLookOf(last: BookId | null): TitleLook | null {
  return last === null ? null : TITLE_LOOKS[last] ?? null;
}

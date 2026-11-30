import { hasEnding, type EndingsBook } from './book';
import { ENDINGS } from './endings';
import type { ChapterNo } from './ids';

// The story's four chapters (spec 10.1, New Game's chapter pick): each one's name, its line on the pick and the day it
// starts at (spec 9's guide days). The pick opens once the endings book holds a final ending. Pure data and checks.

export interface ChapterDef {
  n: ChapterNo;
  name: string;
  /** One line under the chapter's button on the pick: where the run stands. */
  line: string;
  /** The day whose dawn a start in this chapter resumes at. */
  startDay: number;
}

/** The four, in order. */
export const CHAPTERS: readonly ChapterDef[] = Object.freeze<ChapterDef[]>([
  { n: 1, name: 'Waking', line: 'From the first day in the maze.', startDay: 1 },
  { n: 2, name: 'Remembering', line: 'You have passed the trial and carry a map.', startDay: 8 },
  { n: 3, name: 'The exit', line: "Ivo is home, and the walls' moves are known.", startDay: 20 },
  { n: 4, name: 'The bullets', line: 'The way out is found. Now leave.', startDay: 40 },
]);

/** Chapter `n`. */
export function chapterDef(n: ChapterNo): ChapterDef {
  return CHAPTERS[n - 1];
}

/** What the pick's button says: "Chapter 3 · The exit". */
export function chapterLabel(n: ChapterNo): string {
  return `Chapter ${n} · ${chapterDef(n).name}`;
}

/**
 * Whether New Game offers the chapter pick: the book holds a final ending, one whose `after` is `exit` or `final`
 * (1 to 8 and 20; Decision 15). Today's win is bridged to ending 1 or 2, so it already opens the pick.
 */
export function chapterPickOpen(book: EndingsBook): boolean {
  return ENDINGS.some((e) => e.after !== 'ordinary' && hasEnding(book, e.n));
}

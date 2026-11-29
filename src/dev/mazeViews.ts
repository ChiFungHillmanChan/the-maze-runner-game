import type { LookTime } from './look';

// The maze look page's pure helpers (mazelook.html, src/dev/mazelook.ts): its views, each exhibit at four lights. No three,
// no DOM: tested in Node.

/** The lights every maze exhibit is shot in, in order: nightlit is the night with the lantern lit. */
export const MAZE_TIMES = ['afternoon', 'dusk', 'night', 'nightlit'] as const;
export type MazeTime = (typeof MAZE_TIMES)[number];

/**
 * The views of `exhibits`, each at every light: '<exhibit>-<time>'. `only` is ?only= (comma-separated view names), which
 * picks some, in the full order; a name that is not a view is an error naming it.
 */
export function mazeViews(exhibits: readonly string[], only: string | null): string[] {
  const all = exhibits.flatMap((e) => MAZE_TIMES.map((t) => `${e}-${t}`));
  if (only === null) return all;
  const wanted = only.split(',').map((s) => s.trim());
  const unknown = wanted.filter((w) => !all.includes(w));
  if (unknown.length > 0) throw new Error(`no such view: ${unknown.join(', ')} (views are ${all.join(', ')})`);
  return all.filter((v) => wanted.includes(v));
}

/** The time of day of a view's name (its last word) and whether the lantern is lit. */
export function mazeViewTime(view: string): { time: LookTime; lantern: boolean } {
  const word = view.slice(view.lastIndexOf('-') + 1);
  if (!(MAZE_TIMES as readonly string[]).includes(word)) throw new Error(`no such view: ${view}`);
  return word === 'nightlit' ? { time: 'night', lantern: true } : { time: word as LookTime, lantern: false };
}

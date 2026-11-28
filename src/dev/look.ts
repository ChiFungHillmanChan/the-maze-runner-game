import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';

// The look page's pure helpers (baselook.html, src/dev/baselook.ts): the times of day a builder is shown at, the names of
// its views, and the dev server's rewrite that sends a shots URL to the page. No three, no DOM: tested in Node.

/** The three times of day every exhibit is shot at: the ones src/dev/shots.ts uses for its base views. */
export const LOOK_TIMES: Record<'afternoon' | 'dusk' | 'night', TimePoint> = {
  afternoon: { day: 1, phase: 'day', t: CONFIG.DAY * 0.7 },
  dusk: { day: 1, phase: 'dusk', t: CONFIG.DUSK / 3 },
  night: { day: 1, phase: 'night', t: CONFIG.NIGHTS.riseAt + 1 },
};

/** The names of the times, in the order they are shot. */
export const LOOK_TIME_NAMES = ['afternoon', 'dusk', 'night'] as const;
export type LookTime = (typeof LOOK_TIME_NAMES)[number];

/**
 * The device the look page's presets are read for: a desktop, as scene.ts's own private DESKTOP is (a test pins them
 * together), so Low draws its 1024 px shadows as it does on a desktop.
 */
export const LOOK_DEVICE = { touch: false, shortSide: 1080 } as const;

/**
 * The views of `exhibits`, each at every time of day: '<exhibit>-<time>'. `only` is ?only= (comma-separated view names),
 * which picks some, in the full order; a name that is not a view is an error naming it.
 */
export function lookViews(exhibits: readonly string[], only: string | null): string[] {
  const all = exhibits.flatMap((e) => LOOK_TIME_NAMES.map((t) => `${e}-${t}`));
  if (only === null) return all;
  const wanted = only.split(',').map((s) => s.trim());
  const unknown = wanted.filter((w) => !all.includes(w));
  if (unknown.length > 0) throw new Error(`no such view: ${unknown.join(', ')} (views are ${all.join(', ')})`);
  return all.filter((v) => wanted.includes(v));
}

/** The longest a look page waits for its textures and an exhibit's loads before it shoots with what has arrived, by default. */
export const LOOK_WAIT_MS = 30_000;

/**
 * ?wait= (seconds, as given; null when absent): how long the page waits for its textures before it shoots with what has
 * arrived. LOOK_WAIT_MS when absent; under load that is too short and stand-ins are shot, so a run that must not shoot
 * them asks for longer. Anything but a positive number of seconds is an error naming it.
 */
export function lookWaitMs(wait: string | null): number {
  if (wait === null) return LOOK_WAIT_MS;
  const s = Number(wait);
  if (wait.trim() === '' || !Number.isFinite(s) || s <= 0) throw new Error(`?wait= is seconds to wait for the textures, not '${wait}'`);
  return s * 1000;
}

/** The look pages, by ?look= value: 1 is the base look page, maze the maze look page (src/dev/mazelook.ts). */
const LOOK_PAGES: Readonly<Record<string, string>> = { '1': '/baselook.html', maze: '/mazelook.html' };

/**
 * Where the dev server sends `url` (a request's path and query): ?look=1 or ?look=maze on the front page goes to that look
 * page with the same query, so scripts/shots.mjs, which opens the front page, shoots it unchanged. Null for any other
 * request, the look pages' own included, so it is sent once.
 */
export function lookRoute(url: string): string | null {
  const q = url.indexOf('?');
  const path = q < 0 ? url : url.slice(0, q), search = q < 0 ? '' : url.slice(q);
  if (path !== '/' && path !== '/index.html') return null;
  const look = new URLSearchParams(search).get('look');
  const page = look === null || !Object.hasOwn(LOOK_PAGES, look) ? null : LOOK_PAGES[look];
  return page === null ? null : `${page}${search}`;
}

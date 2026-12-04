import type { Spot } from '../people/places';
import type { Pt, SceneSite } from './beat';
import type { EndingsBook } from './book';
import { endingAnchors, type EndSiteCtx } from './endingAnchors';
import type { BookId, SceneId } from './ids';

// The endings' scenes (beta stage 01): every ending, the egg too, has a short scene, played the first time it is reached
// and never again (the card covers the rest). For now each is a placeholder card scene (scenes/endingCards): a short shot
// from where you stand, its card line, a fade to black. The stages that build an ending give it its own scene under the
// same id. Which scene is whose, whether it plays, and where it is filmed. The scene decides nothing: the ending is
// already chosen when it starts. Pure.

/** Each ending's scene, in BOOK_IDS' order: `end.<id>` is ending id's. */
export const MOVIE_IDS = [
  'end.nowall', 'end.sunset', 'end.crash', 'end.write', 'end.swap', 'end.double', 'end.bin', 'end.out', 'end.stay', 'end.first',
  'end.white', 'end.ship', 'end.all', 'end.coop', 'end.strike', 'end.clear', 'end.idle', 'end.axed', 'end.scare', 'end.dc',
  'end.late',
] as const satisfies readonly SceneId[];
export type MovieId = (typeof MOVIE_IDS)[number];

/** Each ending scene's longest length in seconds (the longest placeholder, No Walls, runs 10.6 s). */
export const MOVIE_CAP = 12;

/** Ending `id`'s scene. */
export function movieOf(id: BookId): MovieId {
  return `end.${id}`;
}

/**
 * Whether ending `id`'s scene plays: only the first time, which is while the ending is not in the book, and while the
 * book still owes it (NG-2): the ending is written in as it is reached, before its scene, and a scene cut off by a tab
 * closed or killed has not played.
 */
export function playsMovie(id: BookId, book: EndingsBook): boolean {
  const entry = book[id];
  return entry === undefined || entry.movieOwed === true;
}

/**
 * The scene ending `id` plays when reached at `site`: its own (movieOf), or a take of it the site names (beta stage 11:
 * White after "Let me go", `end.white.go`).
 */
export function movieTake(id: BookId, site?: SceneSite): SceneId {
  return id === 'white' && site?.take === 'go' ? 'end.white.go' : movieOf(id);
}

/**
 * Where ending `id`'s scene is filmed: the cue's site, over the anchors the run gives (beta stage 11, story/endingSites:
 * you, the fire, the board, the beds, the `// TODO` door, the crowd) when it gives them.
 */
export function movieSite(_id: BookId, cue?: SceneSite, run?: EndSiteCtx): SceneSite {
  return run ? { ...endingAnchors(run), ...cue } : { ...cue };
}

/** A catch's site (Stand-In's, by your own Husk): the catching Husk, facing the player; with none, the player's own spot. */
export function catchSite(player: Spot, husk: Pt | null): SceneSite {
  if (!husk) return { site: { x: player.x, z: player.z, yaw: player.yaw } };
  return { site: { x: husk.x, z: husk.z, yaw: Math.atan2(player.x - husk.x, -(player.z - husk.z)) } };
}

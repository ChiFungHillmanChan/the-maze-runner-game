import { buildLayout, type Layout } from './layout';
import { placePages, type PagePlacement } from './pages';
import { makeCode, placeBurrows, placeExit, placeHideSpots, placeNotes, type ExitPlacement, type HideSpot, type NoteSpot } from './placements';

export interface World extends Layout {
  hideSpots: HideSpot[];
  exit: ExitPlacement;
  burrows: number[];
  code: number[];
  pages: PagePlacement[];
  /** The walls the maze's notes hang on (story/mazeNotes says which note). */
  notes: NoteSpot[];
}

/** The single entry point: the maze layout plus everything the player interacts with. */
export function createWorld(seed: number): World {
  const layout = buildLayout(seed);
  const exit = placeExit(layout);
  const hideSpots = placeHideSpots(layout, exit.cell);
  const burrows = placeBurrows(layout, exit.cell);
  const code = makeCode(seed);
  const pages = placePages(layout, exit, hideSpots);
  const notes = placeNotes(layout, [...hideSpots, ...pages, exit], burrows);
  return { ...layout, hideSpots, exit, burrows, code, pages, notes };
}

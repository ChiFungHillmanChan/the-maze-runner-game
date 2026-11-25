import { buildLayout, type Layout } from './layout';
import { placePages, type PagePlacement } from './pages';
import { makeCode, placeBurrows, placeExit, placeHideSpots, type ExitPlacement, type HideSpot } from './placements';

export interface World extends Layout {
  hideSpots: HideSpot[];
  exit: ExitPlacement;
  burrows: number[];
  code: number[];
  pages: PagePlacement[];
}

/** The single entry point: the maze layout plus everything the player interacts with. */
export function createWorld(seed: number): World {
  const layout = buildLayout(seed);
  const exit = placeExit(layout);
  const hideSpots = placeHideSpots(layout, exit.cell);
  const burrows = placeBurrows(layout, exit.cell);
  const code = makeCode(seed);
  const pages = placePages(layout, exit, hideSpots);
  return { ...layout, hideSpots, exit, burrows, code, pages };
}

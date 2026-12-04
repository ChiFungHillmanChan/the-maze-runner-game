// The beta script's S5.2 rows for the grey zone's six small worlds (beta stage 09), from
// docs/superpowers/specs/2026-12-01-beta-build-script.md, added there `(added by grey)`: each game's name and when it was
// last modified, as its label reads out in the grey (and the endings book's abandoned games page, stage 13, lists them).
// The script is the source: every string here is copied from it exactly. Pure data.

import type { GreyWorldId } from '../grey';

/** One world's label: the game's name, and its last-modified line. */
export interface GreyWorldText {
  name: string;
  modified: string;
}

/** S5.2 `grey.<id>`: the six games, by world id. */
export const GREY_TEXT: Readonly<Record<GreyWorldId, GreyWorldText>> = {
  jump: { name: 'Jump Bun', modified: 'last modified 2014' },
  rally: { name: 'Night Rally', modified: 'last modified 2016' },
  pal: { name: 'Pocket Pal', modified: 'last modified 2018' },
  signal: { name: 'Last Signal', modified: 'last modified 2020' },
  untitled: { name: 'untitled_project_5', modified: 'last modified 2022' },
  maze: { name: 'MAZE!!', modified: 'last modified 2009' },
};

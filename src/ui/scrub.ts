import { scrubNames } from '../story/deleteTool';

// Deleted names on screen (beta stage 10, §10.6, S18 deleted.name): a name the delete tool took is gone from every text
// shown, its letters blank squares (story/deleteTool scrubNames keeps each text's length). The game (game/deleteTool)
// sets the run's names here as they are deleted, and each place that shows text names or lines runs it through
// `scrub`: a talk's plate, lines and replies, a scene's subtitles, the dev's caption and slip, the toast, the journal,
// the duty board, a page, the name tags. One run is played at a time, so one list serves; a run's end empties it.

let names: readonly string[] = [];

/** The names blanked from now on (the run's deletions, as story/deleteTool deletedNames gives them). */
export function setDeleted(list: readonly string[]): void {
  names = [...list];
}

/** The names blanked now. */
export function deletedNow(): readonly string[] {
  return names;
}

/** `text` as it is shown: each deleted name blanked. */
export function scrub(text: string): string {
  return names.length === 0 ? text : scrubNames(text, names);
}

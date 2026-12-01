// S5.2's scene texts of the Stay and Dev endings (beta stage 12), from docs/superpowers/specs/2026-12-01-beta-build-script.md,
// as plain templates: script/s5.ts keeps the rows as the script writes them (with their backticks and notes); these are
// the words the screens show. `{n}` is a count, `{pct}` a percentage, both filled by code. Copied exactly; change a line
// in the script first. Pure data.

/** ship.notes: the last patch notes' first line (`{n}` = items actually emptied). */
export const SHIP_NOTES = 'EMPTIED  _cut/ ({n} items)';
/** all.notes: Everyone's last patch notes, one line. */
export const ALL_NOTES = 'REMOVED  Roster cap.';
/** clear.notes: Nobody Left's patch notes. */
export const CLEAR_NOTES = 'REMOVED  All characters (reason: deleted by test bot).';
/** strike.error: red, on the board. */
export const STRIKE_ERROR = 'ERROR  All characters unresponsive.';
/** bin.bar: the `_cut/` progress bar (Recycle Bin's tunnel ceiling; Release's sky, §11.2). */
export const CUT_BAR = 'Emptying _cut/ ({n} items)';
/** scare.window: the uninstall window's title, body and bar label; the bar moves 1% every 1.5 s. */
export const UNINSTALL = Object.freeze({ title: 'Uninstalling', body: 'Removing The Maze of Forgotten Names…', bar: '{pct}%' });
/** scare.window: real seconds the uninstall bar takes per 1%. */
export const UNINSTALL_STEP = 1.5;
/** axed.folder: the folder's name and its line. */
export const AXED_FOLDER = Object.freeze({ name: 'forgotten_names_final_v3', modified: 'Last modified: 3 days ago' });

// The beta script's S13 (the script terminal and the console in `_cut/`'s heart room), from
// docs/superpowers/specs/2026-12-01-beta-build-script.md. The script is the source: every string here is copied from it
// exactly (beta roadmap rule: quote, never reword). A row of several parts (`a` · `b`) is kept as its parts, in order.
// `{n}` is filled by code. Pure data.

export const S13 = {
  'term.locked': ['SCRIPT TERMINAL', 'Pages found: {n}/6', 'Insert all pages to continue.'],
  'term.ready': ['SCRIPT TERMINAL', 'NAME:', 'BACKGROUND (one line):'],
  'term.taken': ['Name already in use.'],
  'term.cut': ['That name belongs to _cut/.'],
  /** The dev's mono, not the terminal's (S13). */
  'term.rude': ['…Fine. I won\'t change it.'],
  'term.empty': ['A character needs a name.'],
  'term.ok': ['Writing character…', 'Done. Printing page 7.'],
  'console.locked': ['CONSOLE', 'INPUT: developer (except 03:00–05:00)'],
  /** The status, the log's `……`, and the button. */
  'console.open': ['CONSOLE', 'INPUT: (empty)', '……', '[ TAKE OVER ]'],
  'console.knows': ['INPUT: developer', '// I know you\'re down there.'],
  'console.toolate': ['INPUT: developer'],
} as const satisfies Record<string, readonly string[]>;

export type S13Id = keyof typeof S13;

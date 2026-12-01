// The beta script's S18 rows of stage 12 (endings-b): Co-Developer's editor night (§17.12), from
// docs/superpowers/specs/2026-12-01-beta-build-script.md. Kept apart from s18.ts so lanes that add S18 rows never edit
// the same lines. Every row here is marked `(added by endings-b)` in the script; copied exactly. Pure data.

export const S18B = Object.freeze({
  /** The room's desk on night 7 after "I want to help you finish it.": sit down, and the editor opens. */
  'editor.sit': 'Sit at the editor',
  'editor.sit.verb': 'Sit',
  /** The editor's head. */
  'editor.title': 'Editor · sealed zone',
  /** The two tools, undo and Done. */
  'editor.wall': 'Wall',
  'editor.door': 'Door',
  'editor.undo': 'Undo',
  'editor.done': 'Done',
  /** Standing up from the desk (the editor closes; Done needs you seated). */
  'editor.stand': 'Stand up',
  /** The hint under the grid. */
  'editor.hint': 'Build an exit in the // TODO cell. Any shape.',
  /** Done pressed with no door on the `// TODO` side. */
  'editor.noexit': "There's no exit yet.",
} as const);

export type S18BId = keyof typeof S18B;

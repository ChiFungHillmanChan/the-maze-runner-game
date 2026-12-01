// The beta script's S18 rows of stage 08 (the world): the `// TODO` cell's sign, the wall notes, the door tool and the
// Write door, from docs/superpowers/specs/2026-12-01-beta-build-script.md. Kept apart from s18.ts so lanes that add S18
// rows never edit the same lines. The script is the source: every string here is copied from it exactly; the rows
// marked `(added by world)` there were added by this lane. Pure data.

export const S18W = Object.freeze({
  'exit.todo': '// TODO',
  'world.juno': '// Juno waited too long. cut.',
  'world.arlo': '// Arlo came in too late. cut.',
  'world.read': 'Read the note',
  'world.read.verb': 'Read',
  'world.tool.take': 'Take the door tool',
  'world.tool.take.verb': 'Take',
  'world.tool.taken': 'A door tool. It cuts a door in any wall.',
  'world.tool.use': 'Cut a door',
  'world.tool.use.verb': 'Door',
  'world.write.out': 'Walk out',
  'world.write.out.verb': 'Go',
} as const);

export type S18WId = keyof typeof S18W;

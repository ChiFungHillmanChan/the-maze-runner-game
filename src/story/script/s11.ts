// S11 of the beta script (docs/superpowers/specs/2026-12-01-beta-build-script.md): the floating dev notes, seen only
// from a wall top, by id, exactly as the script has them. Where each hangs is story/floatNotes'. Pure data.

export const S11 = Object.freeze({
  'note.cass': '// Cass statue: waiting on art',
  'note.oren': '// Fountain: Oren\'s side quest cut',
  'note.ivo': '// Ivo\'s map: use Pell instead',
  'note.exit': '// Exit: TODO',
  'note.pink': '// Known issue: this stretch passes at 03:00',
  'note.sky': '// sky: placeholder',
  'note.trees': '// trees: leaves later',
  'note.base': '// spawn: base centre (v0.1 was the lift)',
  'note.lift': '// do not ship with _cut/ full',
  'note.walls': '// TODO: make the walls mean something',
  'note.eat': '// remember to eat',
  'note.bench': '// left this for you',
  'note.white': '// outer ring: untextured, fix before release',
  'note.gray': '// nothing past here. don\'t look.',
  'note.first': '// made one when I was 15. can make this one.',
} as const);

export type NoteId = keyof typeof S11;

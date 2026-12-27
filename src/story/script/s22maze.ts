// S22: the notes on the maze's walls (design docs/superpowers/specs/2026-12-27-maze-by-day-design.md), in the order they
// are given out. Not from the beta script. Two hands: the dev's comments, as they hang over the wall tops (S11), and
// Kit's chalk. Text only, never spoken. Each is met once in a game, at whatever wall the player comes to next, so none
// may say a direction, a time, a rule of the maze or anything of the place it hangs in that could be false there; and
// none tells what night 7 tells (whose the first game was, that the exit was never built). Pure data.

export const S22 = Object.freeze({
  'maze.todo': '// TODO: put something here',
  'maze.kit.checked': 'Not this way. I checked. — Kit',
  'maze.lost': '// I got lost here too. (me, April)',
  'maze.grooves': '// grooves in the floor: walls slide on them. not train tracks.',
  'maze.loaded': '// if you can read this, the wall loaded',
  'maze.kit.bed': 'Rook thinks I\'m in bed. — Kit',
  'maze.minotaur': '// do not add a minotaur. everyone adds a minotaur.',
  'maze.corner': '// this took 40 minutes. it\'s a wall.',
  'maze.zones': '// six zones. named them all at 4 a.m. it shows.',
  'maze.kit.still': 'Still not this way. — Kit',
  'maze.hello': '// nobody ever comes out here. (hello)',
  'maze.wind': '// sound of wind: me, blowing on a microphone',
  'maze.shop': '// was going to be a shop. who would shop here?',
  'maze.kit.moved': 'This wall was over there yesterday. — Kit',
  'maze.works': '// works on my machine',
  'maze.goats': '// spent all Sunday on the goats. nobody asked for goats.',
  'maze.kit.lunch': 'Good wall for lunch. It never talks back. — Kit',
  'maze.file': '// don\'t delete this file. nothing runs without it. no idea why.',
  'maze.lake': '// version 3 had a lake here. I miss the lake.',
  'maze.decorating': '// it\'s 3 a.m. why am I decorating a wall',
  'maze.kit.turns': 'Count your turns. Pell will ask. — Kit',
  'maze.moss': '// moss: free asset. thank you, moss person.',
  'maze.up': '// if lost: up is still up',
  'maze.todos': '// someone keeps doing my TODOs. it isn\'t me.',
  'maze.kit.forget': 'What did I come out here for? — Kit',
  'maze.nice': '// nice wall. somebody should say it.',
  'maze.removed': '// removed a person from here. it still feels busy.',
  'maze.kit.breath': 'If you hear breathing, run first. Read later. — Kit',
  'maze.rent': '// rent is due. ship something.',
  'maze.light': '// was going to put a light here. for whom?',
  'maze.scale': '// scale looks wrong. everything looks small when you\'re tired.',
  'maze.kit.name': 'I wrote my name here once. It went. KIT. There.',
  'maze.review': '// written by: me. reviewed by: me. approved at 2 a.m.',
  'maze.lonely': '// bug: feels lonely. can\'t reproduce it in the daytime.',
  'maze.kit.back': 'Found the way back. Then it moved. — Kit',
  'maze.fun': '// page 1 of the design document says "fun". underlined twice.',
  'maze.further': '// this is further than I ever tested',
  'maze.kit.first': 'You\'re doing better than I did my first time. — Kit',
  'maze.tall': '// made the walls this tall so I\'d stop looking over them',
  'maze.last': '// last comment. I ran out of walls.',
  /** Behind the wall the button opens (story/setPieces): never given out anywhere else. */
  'maze.behind': '// knock knock. (this is all there is back here. sorry.)',
} as const);

export type MazeNoteId = keyof typeof S22;

/** The one that has a place of its own. */
export const BEHIND: MazeNoteId = 'maze.behind';
/** The notes in the order they are given out. */
export const NOTE_ORDER: readonly MazeNoteId[] = (Object.keys(S22) as MazeNoteId[]).filter((id) => id !== BEHIND);
/** Kit wrote it: chalk on the stone. The rest are the dev's. */
export const isKits = (id: MazeNoteId): boolean => id.startsWith('maze.kit.');
export const isMazeNote = (id: string): id is MazeNoteId => Object.hasOwn(S22, id);

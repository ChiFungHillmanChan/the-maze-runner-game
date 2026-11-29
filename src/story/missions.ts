import { CONFIG } from '../config';
import { setFlag, type PeopleSave } from '../people/state';
import { F, mission, type MissionId, type RescueOutcome } from './ids';

// The mission tracker: the story's spine as data, and what is open, done or locked on a given day. Pure: it reads the
// story's flags (each the day it was last set) and the day, and writes only through `completeMission`.

export interface MissionDef {
  id: MissionId;
  /** The story beat it belongs to (the spec's numbered list). */
  beat: number;
  /** What the Missions tab calls it. */
  title: string;
  /** The first day it can open, or the day after `m.test` was set (a runner's first run waits for the pass). */
  from: number | 'dayAfterTest';
  /** Missions that must be done first. */
  needs: readonly MissionId[];
  /** Kept out of the Missions tab: the trailer and the first night are scenes, not tasks. */
  hidden?: boolean;
}

const W = CONFIG.STORY.windows;

/** The missions, in story order: every need comes earlier in the list. A window never closes once it opens. */
export const MISSIONS: readonly MissionDef[] = [
  // Act 1
  { id: 'trailer', beat: 1, title: 'The cage', from: 1, needs: [], hidden: true },
  { id: 'arrival', beat: 2, title: 'Settle in', from: 1, needs: ['trailer'] },
  { id: 'night1', beat: 3, title: 'The first night', from: 1, needs: ['trailer'], hidden: true },
  { id: 'place', beat: 4, title: 'Earn your place', from: 1, needs: ['arrival'] },
  { id: 'test', beat: 5, title: 'The runner test', from: CONFIG.RUNNER_TEST.day, needs: ['place'] },
  // Act 2
  { id: 'firstrun', beat: 6, title: 'The first run', from: 'dayAfterTest', needs: ['test'] },
  { id: 'rescue', beat: 8, title: 'Late from the maze', from: W.rescue, needs: ['firstrun'] },
  { id: 'forecast', beat: 8, title: 'What moves tonight', from: W.rescue, needs: ['rescue'] },
  // Act 3
  { id: 'whisper', beat: 9, title: 'The whisperers', from: W.whisper, needs: ['rescue'] },
  { id: 'ready', beat: 10, title: 'Get ready', from: W.whisper, needs: ['whisper'] },
  { id: 'kill', beat: 11, title: 'Burn a Husk', from: W.whisper, needs: ['ready'] },
  { id: 'code', beat: 12, title: 'The six glyphs', from: W.whisper, needs: ['whisper'] },
  { id: 'exit', beat: 12, title: 'The exit door', from: W.whisper, needs: ['kill'] },
  // Act 4
  { id: 'council', beat: 13, title: 'The council', from: W.council, needs: ['code', 'exit'] },
  { id: 'final', beat: 14, title: 'The final run', from: W.council, needs: ['council'] },
  { id: 'end', beat: 15, title: 'The door', from: W.council, needs: ['final'] },
];

/** One plain line each for the Missions tab and the HUD. */
export const OBJECTIVES: Record<MissionId, string> = {
  trailer: 'Watch the cage come up.',
  arrival: 'Talk to Rook and hear the three rules.',
  night1: 'Get through the first night.',
  place: 'Work a duty with three different people.',
  test: 'Finish Mara\'s sprint along the wall.',
  firstrun: 'Go out with Mara into the first zone.',
  // It starts only out in the player's own zone, late on a day they run (rescue.ts tryStart): never at the gates.
  rescue: "Runners don't all come back. On a day you run, stay out late in your zone, and look.",
  forecast: 'Learn which walls will move in the next few nights.',
  whisper: 'Kit has seen something out of the way, by day. Find out what.',
  ready: 'Ask Ewan to build what the fire needs.',
  kill: 'Lure a Husk into the trap at night and carry its core to the socket.',
  code: 'Find all six glyph pages.',
  exit: 'Reach the exit door in the sealed zone.',
  council: 'Tell Rook you have the code and the way out.',
  final: 'Run for the door at dusk, with everyone behind you.',
  end: 'Open the door.',
};

const byId = new Map<MissionId, MissionDef>(MISSIONS.map((m) => [m.id, m]));

/** The flag that says a mission is done. */
export function missionFlag(id: MissionId): string {
  return mission(id);
}

const isDone = (flags: Record<string, number>, id: MissionId): boolean => Object.hasOwn(flags, mission(id));

/** The first day a mission's window is open: `undefined` while it waits on the test's day. */
function openFrom(m: MissionDef, flags: Record<string, number>): number | undefined {
  if (m.from !== 'dayAfterTest') return m.from;
  const test = flags[mission('test')];
  return test === undefined ? undefined : test + 1;
}

/** Done once its flag is set; open once its day has come and its needs are done; else locked. */
export function missionStatus(id: MissionId, flags: Record<string, number>, day: number): 'locked' | 'open' | 'done' {
  if (isDone(flags, id)) return 'done';
  const m = byId.get(id)!;
  const from = openFrom(m, flags);
  if (from === undefined || day < from) return 'locked';
  return m.needs.every((need) => isDone(flags, need)) ? 'open' : 'locked';
}

/** The open missions, in story order. */
export function openMissions(flags: Record<string, number>, day: number): MissionId[] {
  return MISSIONS.filter((m) => missionStatus(m.id, flags, day) === 'open').map((m) => m.id);
}

/** Marks a mission done on `day`. False, and nothing changes, when it is not open (locked, or already done). */
export function completeMission(st: PeopleSave, id: MissionId, day: number): boolean {
  if (missionStatus(id, st.story.flags, day) !== 'open') return false;
  setFlag(st, mission(id), day);
  return true;
}

/** The story's act: 1 to start, 2 as a runner, 3 once the whisper mission opens, 4 once the council opens. */
export function actFor(flags: Record<string, number>, day: number, runner: boolean): 1 | 2 | 3 | 4 {
  if (missionStatus('council', flags, day) !== 'locked') return 4;
  if (missionStatus('whisper', flags, day) !== 'locked') return 3;
  return runner ? 2 : 1;
}

/** How the rescue ended: home outranks lost, and lost outranks left. */
export function rescueOutcome(flags: Record<string, number>): RescueOutcome {
  if (Object.hasOwn(flags, F.home)) return 'home';
  if (Object.hasOwn(flags, F.lost)) return 'lost';
  if (Object.hasOwn(flags, F.left)) return 'left';
  return 'none';
}

export interface MissionRow {
  id: MissionId;
  title: string;
  objective: string;
  done: boolean;
}

/** What the Missions tab lists: the open missions, then the done ones, each in story order; hidden and locked left out. */
export function missionRows(flags: Record<string, number>, day: number): MissionRow[] {
  const rows: MissionRow[] = [];
  for (const wantDone of [false, true]) {
    for (const m of MISSIONS) {
      if (m.hidden) continue;
      const status = missionStatus(m.id, flags, day);
      if (status === 'locked' || (status === 'done') !== wantDone) continue;
      rows.push({ id: m.id, title: m.title, objective: OBJECTIVES[m.id], done: wantDone });
    }
  }
  return rows;
}

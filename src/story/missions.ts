import { CONFIG } from '../config';
import type { NpcId } from '../people/cast';
import { setFlag, type PeopleSave } from '../people/state';
import { hasEnding, type EndingsBook } from './book';
import { isEndingNo, type EndingNo } from './endings';
import { FALSE_NAME_DEF } from './falseName';
import { GIVE_BACK_DEF } from './giveBack';
import { EVERY_NAME_DEF, MEMORY_DEFS } from './memories';
import { TRUCK_DEFS } from './truck';
import {
  F, mission, outcomeFlag, type ChapterNo, type MissionId, type MissionKind, type Need, type RescueOutcome,
} from './ids';

// The mission graph (spec 9.3–9.7): every mission's kind, chapter, stars, place and outcomes, what it needs, and how it
// opens, paced by what the player does instead of by the calendar. Pure: it reads the story's flags (each the day it was
// last set), the day and the endings book, and writes only through `complete`. One source of truth (spec 9.4): the
// board, the HUD pin, the Missions tab and the Today card all read it.

/** The story's flags: each name and the day it was last set. */
export type Flags = Readonly<Record<string, number>>;

export type MissionStatus = 'locked' | 'open' | 'done';

/** Where a mission happens. `at` is a BASE_PROPS id a direction marker can point at. */
export interface MissionWhere {
  kind: 'zone' | 'base' | 'anywhere';
  label: string;
  at?: string;
}

export interface MissionDef {
  id: MissionId;
  kind: MissionKind;
  chapter: ChapterNo;
  /** The story beat it belongs to (the spec's numbered list). */
  beat: number;
  /** What the board and the Missions tab call it. */
  title: string;
  /** One plain line for the board, the Missions tab and the HUD. */
  objective: string;
  /** How big it is, one to five. */
  stars: 1 | 2 | 3 | 4 | 5;
  where: MissionWhere;
  /** When in the day it happens, or null when any time will do. */
  when: string | null;
  /** The ways it can end. A mission with outcomes completes only with one of them. */
  outcomes: readonly string[];
  /** What must come first: missions done, their outcomes, endings in the book, or flags set. */
  needs: readonly Need[];
  /** `now`: open once its needs are met. `morning`: from the dawn after the latest of its mission needs was done. */
  opens: 'now' | 'morning';
  /** The first day it can open. */
  notBefore?: number;
  /** A scene, not a task: the trailer and the first night. */
  scene?: true;
  /** A hidden mission's hint, shown before it is done. */
  hint?: string;
  /** Who gives it. */
  who?: NpcId;
  /** What it gives. */
  reward?: string;
  /** A line the card adds once that ending is in the book (Wren's hint after ending 15). */
  bookHint?: { ending: EndingNo; text: string };
}

export interface MissionGraph {
  readonly defs: readonly MissionDef[];
  def(id: MissionId): MissionDef;
  status(id: MissionId, flags: Flags, day: number, book?: EndingsBook): MissionStatus;
  open(flags: Flags, day: number, book?: EndingsBook): MissionId[];
  complete(st: PeopleSave, id: MissionId, day: number, outcome?: string, book?: EndingsBook): boolean;
}

const has = (flags: Flags, name: string): boolean => Object.hasOwn(flags, name);

/**
 * The flag a mission, outcome or flag need reads (`flag:came.tove` reads `came.tove`), or null for an ending need (it
 * carries no day).
 */
export function needFlag(need: Need): string | null {
  const colon = need.indexOf(':');
  if (colon < 0) return mission(need as MissionId);
  const head = need.slice(0, colon);
  if (head === 'ending') return null;
  if (head === 'flag') return need.slice(colon + 1);
  return outcomeFlag(head as MissionId, need.slice(colon + 1));
}

/** Whether a need is met: its mission done, its outcome set, its ending in the book, or its flag set. */
export function needMet(need: Need, flags: Flags, book: EndingsBook): boolean {
  if (need.startsWith('ending:')) {
    const n = Number(need.slice('ending:'.length));
    return isEndingNo(n) && hasEnding(book, n);
  }
  return has(flags, needFlag(need)!);
}

/** The latest day among a mission's mission, outcome and flag needs (0 with none): a `morning` mission opens after it. */
function needDay(m: MissionDef, flags: Flags): number {
  let day = 0;
  for (const need of m.needs) {
    const flag = needFlag(need);
    if (flag !== null && has(flags, flag)) day = Math.max(day, flags[flag]!);
  }
  return day;
}

/** A graph over `defs`, in their order: a need on a mission names an earlier one. */
export function missionGraph(defs: readonly MissionDef[]): MissionGraph {
  const byId = new Map<MissionId, MissionDef>(defs.map((m) => [m.id, m]));
  const def = (id: MissionId): MissionDef => {
    const m = byId.get(id);
    if (!m) throw new RangeError(`not a mission in this graph: ${JSON.stringify(id)}`);
    return m;
  };
  const needsMet = (m: MissionDef, flags: Flags, book: EndingsBook): boolean => m.needs.every((n) => needMet(n, flags, book));

  /** Done once its flag is set; a hidden one is locked until then; else open when its needs and its day have come. */
  const status = (id: MissionId, flags: Flags, day: number, book: EndingsBook = {}): MissionStatus => {
    const m = def(id);
    if (has(flags, mission(id))) return 'done';
    if (m.kind === 'hidden') return 'locked';
    if (!needsMet(m, flags, book)) return 'locked';
    if (m.notBefore !== undefined && day < m.notBefore) return 'locked';
    if (m.opens === 'morning' && day <= needDay(m, flags)) return 'locked';
    return 'open';
  };

  return {
    defs,
    def,
    status,
    open: (flags, day, book = {}) => defs.filter((m) => status(m.id, flags, day, book) === 'open').map((m) => m.id),
    /**
     * Marks a mission done on `day`, with its outcome. False, and nothing changes, when it is done already, locked (a
     * hidden one only needs its needs met), or the outcome is missing, unknown, or given to a mission without outcomes.
     */
    complete(st, id, day, outcome, book = {}) {
      const m = def(id);
      const flags = st.story.flags;
      if (has(flags, mission(id))) return false;
      const ready = m.kind === 'hidden' ? needsMet(m, flags, book) : status(id, flags, day, book) === 'open';
      if (!ready) return false;
      if (m.outcomes.length > 0 ? outcome === undefined || !m.outcomes.includes(outcome) : outcome !== undefined) return false;
      setFlag(st, mission(id), day);
      if (outcome !== undefined) setFlag(st, outcomeFlag(id, outcome), day);
      return true;
    },
  };
}

const base = (label: string, at?: string): MissionWhere => (at === undefined ? { kind: 'base', label } : { kind: 'base', label, at });
const zone = (label: string): MissionWhere => ({ kind: 'zone', label });
const anywhere = (label: string): MissionWhere => ({ kind: 'anywhere', label });

/** The story's missions, in graph order: every mission need comes earlier in the list. A flag need names no mission. */
export const GRAPH: MissionGraph = missionGraph([
  // Chapter 1
  {
    id: 'trailer', kind: 'main', chapter: 1, beat: 1, title: 'Found', objective: 'Wake in the maze, and let the base find you.',
    stars: 1, where: base('The base'), when: null, outcomes: [], needs: [], opens: 'now', scene: true,
  },
  {
    id: 'arrival', kind: 'main', chapter: 1, beat: 2, title: 'Settle in', objective: 'Talk to Rook and hear about the dusk count.',
    stars: 1, where: base('Rook, in the base'), when: null, outcomes: [], needs: ['trailer'], opens: 'now',
  },
  {
    id: 'night1', kind: 'main', chapter: 1, beat: 3, title: 'The first night', objective: 'Get through the first night.',
    stars: 1, where: base('The shelter', 'shelter'), when: 'Tonight', outcomes: [], needs: ['trailer'], opens: 'now', scene: true,
  },
  {
    id: 'place', kind: 'main', chapter: 1, beat: 4, title: 'Earn your place', objective: 'Work a duty with three different people.',
    stars: 1, where: base('The duty board', 'dutyBoard'), when: null, outcomes: [], needs: ['arrival'], opens: 'now',
  },
  {
    // The course post's own day (Phase 3's), not a story window: Mara's offer reads it.
    id: 'test', kind: 'main', chapter: 1, beat: 5, title: 'The wayfinder trial', objective: 'Finish Mara\'s sprint along the wall.',
    stars: 2, where: base('Mara\'s course, by the south wall'), when: 'By day', outcomes: [], needs: ['place'], opens: 'now',
    notBefore: CONFIG.RUNNER_TEST.day,
  },
  // Chapter 2
  {
    id: 'firstrun', kind: 'main', chapter: 2, beat: 6, title: 'The first run', objective: 'Go out with Mara into the first zone.',
    stars: 2, where: zone('The first zone, with Mara'), when: 'By dusk', outcomes: [], needs: ['test'], opens: 'morning',
  },
  {
    // It starts only out in the player's own zone, late on a day they run (rescue.ts tryStart): never at the gates.
    id: 'rescue', kind: 'main', chapter: 2, beat: 8, title: 'Late from the maze',
    objective: "Wayfinders don't all come back. On a day you run, stay out late in your zone, and look.", stars: 3,
    where: zone('Your zone'), when: 'Late on a day you run', outcomes: ['home', 'hurt'], needs: ['firstrun'], opens: 'morning',
  },
  {
    // Only when Ivo came home hurt: his map tube lies where he fell, and Pell reads it overnight (beats/maptube).
    id: 'maptube', kind: 'main', chapter: 2, beat: 8, title: 'Ivo\'s map tube',
    objective: 'Go back by day to where Ivo fell, bring his map tube home, and give it to Pell.', stars: 3,
    where: zone('Where Ivo fell'), when: 'By day', outcomes: [], needs: ['rescue:hurt'], opens: 'morning',
  },
  // Chapter 3
  {
    // Done when you hold both pages: `confront` if either was confronted out of them, else `trust` (spec 15).
    id: 'whisper', kind: 'main', chapter: 3, beat: 9, title: 'The whisperers',
    objective: 'Kit has seen something out of the way, by day. Find out what, and get your pages back.', stars: 3,
    where: anywhere('Where Kit saw them'), when: 'By day', outcomes: ['trust', 'confront'], needs: ['rescue'], opens: 'morning',
  },
  {
    id: 'ready', kind: 'main', chapter: 3, beat: 10, title: 'Get ready',
    objective: 'Ask Ewan for a firebrand. Pell and Bram are working out which root wall seals the zone.',
    stars: 3, where: base('Ewan, at the workshop', 'workshop'), when: null, outcomes: [], needs: ['whisper'], opens: 'morning',
  },
  {
    id: 'kill', kind: 'main', chapter: 3, beat: 11, title: 'The root wall',
    objective: 'One of the root walls by the sealed zone grows over its door. Crouch at it with a firebrand and burn it.', stars: 4,
    where: zone('By the sealed zone'), when: null, outcomes: [], needs: ['ready'], opens: 'now',
    bookHint: { ending: 15, text: 'Wren knows every root: she says the right one grows over the sealed door itself.' },
  },
  {
    id: 'code', kind: 'main', chapter: 3, beat: 12, title: 'The six glyphs', objective: 'Find all six of your pages.', stars: 3,
    where: zone('Pinned to walls in the maze'), when: null, outcomes: [], needs: ['whisper'], opens: 'now',
  },
  {
    id: 'exit', kind: 'main', chapter: 3, beat: 12, title: 'The exit door', objective: 'Reach the exit door in the sealed zone.',
    stars: 4, where: zone('The sealed zone'), when: null, outcomes: [], needs: ['kill'], opens: 'now',
  },
  {
    // The morning after the door is found: the wayfinders open the box, and Mara tells you the rule of twenty.
    id: 'box', kind: 'main', chapter: 3, beat: 12, title: 'The box',
    objective: 'The door is found. Open the box with the other wayfinders.', stars: 3,
    where: base('By the Chart House door', 'chartHouse'), when: 'By day', outcomes: [], needs: ['exit'], opens: 'morning',
  },
  // Chapter 4
  {
    id: 'council', kind: 'main', chapter: 4, beat: 13, title: 'The council', objective: 'Tell Rook the way out is found, at the evening fire.',
    stars: 4, where: base('Rook, at the fire', 'campfire'), when: 'At the evening fire', outcomes: [], needs: ['code', 'box'],
    opens: 'morning',
  },
  {
    id: 'final', kind: 'main', chapter: 4, beat: 14, title: 'The exit',
    objective: 'At dusk on the night chosen, lead everyone to the exit door and open it.', stars: 5, where: zone('The exit door'),
    when: 'At dusk', outcomes: [], needs: ['council'], opens: 'now',
  },
  {
    id: 'end', kind: 'main', chapter: 4, beat: 15, title: 'Twenty bullets', objective: 'Twenty Husks, twenty bullets. Spend them.',
    stars: 5, where: zone('The exit door'), when: null, outcomes: [], needs: ['final'], opens: 'now',
  },
  // The newcomer requests: each opens once its newcomer has come (`came.<id>`, beats/newcomers), found at a gate at dawn.
  {
    id: 'meettove', kind: 'request', chapter: 2, beat: 10, title: 'The newcomer',
    objective: 'Cass found someone at the south gate. Go and meet them.', stars: 1, where: base('The south gate'), when: null,
    outcomes: [], needs: ['flag:came.tove'], opens: 'now', who: 'cass', reward: 'Trust',
  },
  {
    id: 'meetarlo', kind: 'request', chapter: 3, beat: 10, title: 'Another newcomer',
    objective: 'Oren found someone at the west gate. Go and meet them.', stars: 1, where: base('The west gate'), when: null,
    outcomes: [], needs: ['flag:came.arlo'], opens: 'now', who: 'oren', reward: 'Trust',
  },
  FALSE_NAME_DEF,
  GIVE_BACK_DEF,
  // The memory missions and Hollis's old camp (stage 5, story/memories).
  ...MEMORY_DEFS,
  // The old truck's two requests from Lio (stage 9, story/truck).
  ...TRUCK_DEFS,
  // The hidden missions (spec 9.6): never open, done the step their deed happens (beats/feats).
  {
    id: 'allnight', kind: 'hidden', chapter: 2, beat: 6, title: 'Out all night',
    objective: 'Spend a whole night in the maze and see the dawn.', stars: 3, where: zone('Out in the maze'), when: 'Until dawn',
    outcomes: [], needs: [], opens: 'now', hint: 'Some nights are longer than others.',
  },
  {
    id: 'unseen', kind: 'hidden', chapter: 3, beat: 9, title: 'Never seen',
    objective: 'Get both whisperers\' pages without being caught listening.', stars: 3, where: anywhere('Anywhere'), when: null,
    outcomes: [], needs: [], opens: 'now', hint: 'Some secrets are best taken quietly.',
  },
  {
    id: 'quickfeet', kind: 'hidden', chapter: 1, beat: 5, title: 'Quick feet', objective: 'Pass Mara\'s trial well under the time.',
    stars: 2, where: base('Mara\'s course'), when: null, outcomes: [], needs: [], opens: 'now',
    hint: 'Mara\'s course rewards fast feet.',
  },
  {
    id: 'earlyout', kind: 'hidden', chapter: 3, beat: 12, title: 'Early out', objective: `Reach the exit door by day ${CONFIG.STORY.earlyOut}.`, stars: 4,
    where: zone('The sealed zone'), when: `By day ${CONFIG.STORY.earlyOut}`, outcomes: [], needs: [], opens: 'now',
    hint: 'The sooner you find the way, the better.',
  },
  EVERY_NAME_DEF,
]);

/** The missions, in graph order. */
export const MISSIONS: readonly MissionDef[] = GRAPH.defs;

/** One plain line each for the Missions tab and the HUD: each mission's `objective`. */
export const OBJECTIVES = Object.fromEntries(MISSIONS.map((m) => [m.id, m.objective])) as Record<MissionId, string>;

/** The flag that says a mission is done. */
export function missionFlag(id: MissionId): string {
  return mission(id);
}

/** The outcome a done mission ended with, or null (not done, or a mission without outcomes). */
export function missionOutcome(flags: Flags, id: MissionId, graph: MissionGraph = GRAPH): string | null {
  return graph.def(id).outcomes.find((o) => has(flags, outcomeFlag(id, o))) ?? null;
}

/** A mission's status in the story's graph. */
export function missionStatus(id: MissionId, flags: Flags, day: number, book: EndingsBook = {}): MissionStatus {
  return GRAPH.status(id, flags, day, book);
}

/** The open missions, in graph order. */
export function openMissions(flags: Flags, day: number, book: EndingsBook = {}): MissionId[] {
  return GRAPH.open(flags, day, book);
}

/** Marks a mission done on `day`, with its outcome when it has outcomes (GRAPH.complete). */
export function completeMission(st: PeopleSave, id: MissionId, day: number, outcome?: string, book: EndingsBook = {}): boolean {
  return GRAPH.complete(st, id, day, outcome, book);
}

/** The story's act: 1 to start, 2 as a wayfinder, 3 once the whisper mission opens, 4 once the council opens. */
export function actFor(flags: Flags, day: number, runner: boolean): 1 | 2 | 3 | 4 {
  if (missionStatus('council', flags, day) !== 'locked') return 4;
  if (missionStatus('whisper', flags, day) !== 'locked') return 3;
  return runner ? 2 : 1;
}

/** How the rescue ended: home outranks lost, and lost outranks left. */
export function rescueOutcome(flags: Flags): RescueOutcome {
  if (has(flags, F.home)) return 'home';
  if (has(flags, F.lost)) return 'lost';
  if (has(flags, F.left)) return 'left';
  return 'none';
}

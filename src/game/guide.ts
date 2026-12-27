import { CONFIG } from '../config';
import { BASE_PROPS, ROOM_WAKE, SHELTER, footprint, roomAt, type BaseBox } from '../core/baseLayout';
import { tr } from '../core/i18n';
import type { Phase, TimePoint } from '../core/clock';
import { worldToCell } from '../core/grid';
import { isYard } from '../core/sectors';
import type { NpcId } from '../people/cast';
import type { DutyId, StationId } from '../people/duties';
import type { StepAt, TaskDef, TaskId, TaskStep } from '../people/tasks';
import type { StoryHud, StoryTarget } from '../story/beat';
import { bedsOf, inBed } from '../story/cutBeds';
import type { DevSave } from '../story/devlog';
import { isMissionId, type MissionId, type PinId } from '../story/ids';
import type { LiftRun } from '../story/lift';
import { MISSIONS, OBJECTIVES, missionStatus } from '../story/missions';
import { BOARD_LINES } from '../story/script/s18';
import { homeTarget } from '../story/targets';
import { CHASE_NIGHT, DOOR_DAY, type TodoCard } from '../story/todos';
import { PLACE } from '../ui/taskHud';
import { VIEW_HALF_ANGLE } from './interact';

// The guide (docs/superpowers/specs/2026-11-29-guide-design.md §4): what the HUD's Today card says to do now, how and
// where, from the first source that applies: the story's objective, the way home at dusk, the duty task running,
// today's duty, the first open mission, and free time. It names only places the player knows (§2): the Yard's
// stations, the gates, and the places the story has shown or named (StoryHud.target). Pure: GameUi asks it a few times a
// second, and draws the card and lays the trail from what it says; out in the maze, the trail only where trailLeads says.

/** `Today` for the day's work, missions and free time; `Now` for the story's urgent objectives and the way home. */
export type GuideLabel = 'Today' | 'Now';

/**
 * Which source the card speaks for (§4's order): GameUi hides what the card already shows (the task panel, the duty line).
 * `none` is no card at all (NO_CARD): GameUi puts the card away.
 */
export type GuideSource = 'story' | 'home' | 'task' | 'duty' | 'run' | 'mission' | 'todo' | 'free' | 'none';

export interface GuideStep {
  text: string;
  state: 'done' | 'now' | 'todo';
  /** A live count or countdown for this step. */
  count?: string;
  /** A rhythm step: the card shows the beat's dot. */
  beat?: boolean;
}

/** Where the now step is done, in world metres, and what the where line calls it (`woodpile`). */
export interface GuideTarget {
  x: number;
  z: number;
  label: string;
  /** The room it is in, where only being inside is `here` (your own room, which is no walk-in house: baseLayout roomAt). */
  room?: Pick<BaseBox, 'minX' | 'maxX' | 'minZ' | 'maxZ'>;
  /** How near (m) its use answers, for a place the where line must not call `here` any sooner. Unset: HERE. */
  reach?: number;
}

export interface Guide {
  title: string;
  label: GuideLabel;
  /** A lead from the notebook. Deliberately separate from required steps. */
  lead?: string;
  mystery?: string;
  tip?: string;
  /** An explicit map destination also permits a trail back into the Yard. */
  mapPin?: boolean;
  /** `target` is the gate on the way to a place in the Yard (wayIn), not the now step's own place. */
  viaGate?: boolean;
  steps: GuideStep[];
  /** The now step's key (`E`, `Hold E`; on touch the Use button's verb), or null. */
  how: string | null;
  target: GuideTarget | null;
  source: GuideSource;
  /** The mission the card speaks for: the story's and a mission's; null for the others. */
  mission: MissionId | null;
}

type Pt = { x: number; z: number };

/** The duty task running, as the guide reads it (game/duties DutySystem.guideView). */
export interface GuideTask {
  def: TaskDef;
  /** The task's duty as the HUD names it: `Farming with Sol`, or `Woodcutting` for work nobody does (game/duties dutyLabel). */
  title: string;
  stepIndex: number;
  /** Counts done in the step now, of `target`. */
  progress: number;
  target: number;
  /** A carry step's load is in hand. */
  carrying: boolean;
  /** Where a step's place stands for this run: its bed, and the day's tree and repair. */
  spot(at: StepAt): Pt;
  /** The day's repair as the duties name it (`the pen gate`). */
  repair: string;
}

/** Today's duty as the guide reads it (DutySystem.guideView). */
export interface DutyGuideView {
  /** Today's board duty: null by night and dawn, on a run day, and on a day with none. */
  duty: DutyId | null;
  /** That duty as the HUD names it (`Farming with Sol`), null with none. */
  label: string | null;
  /** The player has read the board today, or begun the duty's work. */
  known: boolean;
  /** A task of the duty is done today. */
  done: boolean;
  /** The player runs today (by day and dusk): the run is the day's work. */
  runDay: boolean;
  task: GuideTask | null;
  /** The station with work for today's duty nearest the player, and what E there begins (`Fell the tree`); null for none. */
  start: { x: number; z: number; station: StationId; prompt: string } | null;
  /** Where the duty board is read: its face, where E reads it. */
  board: Pt;
  /** What free time can offer now, for the card when nothing else does (freeTime); none, the card's plain line. */
  free?: FreeView;
}

/** What free time can offer the player now (DutySystem.guideView). */
export interface FreeView {
  /** The next meal still to eat today: on now (`in` 0) or `in` seconds away, at the serving table; null for none. */
  meal: { in: number; x: number; z: number } | null;
  /** Someone lying hurt at the healer's, to bandage: their name and the healer's worktable; null for nobody. */
  hurt: { name: string; x: number; z: number } | null;
  /** People already met, about in the Yard, not yet talked to today. */
  untalked: number;
}

export interface GuideInput {
  tp: TimePoint;
  player: Pt;
  /** The story's HUD lines (its objective, and the place it points at), or null. */
  story: StoryHud | null;
  /**
   * The story holds the gates or the night (the exit night from its dusk, the stolen gun's line, below the roots): no
   * call to get home, and the day's routine is over (guideFor).
   */
  held: boolean;
  duties: DutyGuideView | null;
  /** The HUD's run line (`Run: zone C · landmarks 1/3`, `Run done`), read on a run day; null for none. */
  runLine: string | null;
  /** The story's flags (people's), which say the missions open. */
  flags: Readonly<Record<string, number>>;
  touch: boolean;
  /**
   * What is pinned on the board (MissionBoardView.pinned), or null: the card's mission follows a pinned mission while it
   * is open. A pinned person's card (SP-6) is no mission, so the card keeps to the missions and the HUD pin shows it.
   */
  pin: PinId | null;
  /**
   * A beta run's day (beta stage 15b), or absent (or null) for the old story's: `todo` is today's first TODO line not
   * done (story/todos nextTodo), or null with every line done. The old missions graph is gone in the beta (spec §1), so
   * no mission is the card or its title; the card's free time is the TODO (fromTodo). With the TODO done, the night has
   * no card here, and game/guideCoach names both choices: bed, or staying up (§6 rewards it).
   */
  beta?: { todo: string | null; checklist?: TodoCard | null } | null;
}

/** The home call starts this many seconds before the day ends, and runs on through dusk. */
export const HOME_WARN = 60;

const HOME_TITLE = 'Get back inside';
const HOME_STEP = 'Reach a gate before it closes';
const NIGHT_STEP = 'Hide in the vines until dawn';
const DUTY_TITLE = 'Your duty';
const BOARD_STEP = 'Read the duty board';
const RUN_TITLE = 'Your run';
/** game/runner's run line for a run day's run done: the day's work is then over. */
const RUN_DONE = 'Run done';
const FREE_TITLE = 'Free time';
const FREE_STEP = 'Talk to people, eat, or rest';
const SLEEP_STEP = 'Sleep on your bedroll in the shelter once the Husks have screamed';
/** Dawn's own line, as the clock chip says it (ui/clockText): too late to sleep, too early for the day's work. */
const DAWN_STEP = 'The gates are opening: the day starts soon';
const FIRE_STEP = 'Join the others at the campfire';
const FIRE = BASE_PROPS.find((p) => p.id === 'campfire')!;
/** The fire itself: the people stand and sit round it, within `here`. */
const FIRE_AT = { x: FIRE.x, z: FIRE.z, label: 'Campfire' };
/** Within this of it (m) you have joined them: the ring they sit in, and a step behind. */
const BY_FIRE = 5;
const MEAL_NOW = 'Eat at the cookhouse: E at the serving table';
const REST_STEP = 'Explore the base, or rest';
/** A test that waits for the evening, and nothing else to do: the bedroll by day runs the clock fast (game/daySleep). */
export const PASS_TIME = 'Lie down in your room to pass the time.';
/** Where that is: six houses alike, and yours unmarked (blind play, 2026-12-27). */
const YOUR_ROOM: GuideTarget = { x: ROOM_WAKE.x, z: ROOM_WAKE.z, label: 'Your room' };
/** The walls it is between, as the bell counts it (game/todoWatch inRoom). */
const ROOM = footprint(SHELTER);
/** Within this of the bedroll (m), and between its room's walls, you are in it. */
const IN_ROOM = 6;
/** The same under work to do: a choice beside it, not a second order (`contradicts it`: blind play, 2026-12-27). */
export const OR_PASS_TIME = 'Or lie down in your room to pass the time.';
/** The tests that can only be done from the evening on: by day the card has something else to do first. */
const EVENING_TESTS: readonly string[] = ['todo.2.b', 'todo.3.a'];

/**
 * Each task step as the card says it, beside its own prompt (people/tasks): `{at}` is where the step is done and
 * `{from}` where a carry is picked up (each a PLACE, or the bed's field or the day's repair), and `{E}` the key a hold is
 * held on (` E`, or nothing on touch).
 */
const STEP_TEXT: Readonly<Record<TaskId, readonly string[]>> = {
  'farm.till': ['Dig the rows in {at} to the beat'],
  'farm.plant': ['Fetch the seed from {from} to {at}', 'Sow the seed in {at}', 'Fetch water from {from} to {at}'],
  'farm.water': ['Carry water from {from} to {at}', 'Water the rows in {at}'],
  'farm.harvest': ['Hold{E} to pick the crop in {at}', 'Carry the crop from {from} to {at}'],
  'wood.fell': ['Hold{E} to chop the trunk of {at}', 'Carry the logs from {from} to {at}', 'Split the logs to the beat at {at}'],
  'wood.resin': ['Hold{E} to tap {at} for resin', 'Carry the resin from {from} to {at}'],
  'cook.meal': ['Fetch the crops from {from} to {at}', 'Chop the vegetables at {at}', 'Fetch water from {from} to {at}', 'Hold{E} to stir the pot at {at}'],
  'heal.herbs': ['Hold{E} to pick the herbs in {at}', 'Carry the herbs from {from} to {at}'],
  'heal.bandage': ['Grind the herbs to the beat at {at}', 'Bind the bandage at {at}'],
  'build.repair': ['Fetch wood from {from} to {at}', 'Hold{E} to saw the planks at {at}', 'Carry the planks from {from} to {at}', 'Hammer to the beat at {at}'],
  'herd.feed': ['Fetch feed from {from} to {at}', 'Feed the goats at {at}'],
  'herd.mend': ['Fetch wood from {from} to {at}', 'Hold{E} to brace the rail at {at}', 'Hammer to the beat at {at}'],
};

/** A step's place in words (`the woodpile`): the bed is the field, the repair the day's. */
export const placeOf = (at: StepAt, repair: string): string => (at === 'bed' ? 'the field' : at === 'repair' ? repair : PLACE[at]);

/** A place as the where line names it: without its `the`. */
/** A place without its article, in the language on (a translation has none to drop). */
const bare = (place: string): string => tr(place).replace(/^the /, '');

/** Step `index` of task `def` as the card says it, with its places; `repair` names the day's repair. */
export function stepText(def: TaskDef, index: number, repair: string, touch = false): string {
  const s = def.steps[index];
  return STEP_TEXT[def.id][index]
    .replace('{E}', touch ? '' : ' E')
    .replace('{at}', placeOf(s.at, repair))
    .replace('{from}', s.from === undefined ? '' : placeOf(s.from, repair));
}

/** How the step is worked: a press (`E`), a hold (taps too: people/tasks TAPS_HELD), a press on the beat; on touch the Use button's verb, `Put down` for a load in hand. */
export function howText(s: TaskStep, carrying: boolean, touch: boolean): string {
  if (touch) return s.gesture === 'carry' && carrying ? 'Put down' : s.verb;
  return s.gesture === 'carry' ? 'E' : 'Hold E';
}

/** The eight arrows of the where line, clockwise from straight ahead. */
export const ARROWS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'] as const;
/** Nearer than this (m) the where line says `here`. */
export const HERE = 4;
/** Nearer than this (m) you stand on it, and no way is the way to it. */
const ON_IT = 0.5;
/** Distances are told to the nearest this many metres. */
const ROUND = 5;

/**
 * Which of ARROWS points from `player` to `target` for a player facing `yaw` (player.yaw: 0 faces north, -z, and it
 * grows clockwise, as the compass reads it).
 */
export function arrowIndex(target: Pt, player: Pt, yaw: number): number {
  const bearing = Math.atan2(target.x - player.x, -(target.z - player.z));
  const k = Math.round((bearing - yaw) / (Math.PI / 4));
  return ((k % 8) + 8) % 8;
}

/** Whether `target` is in the view a use needs (game/interact VIEW_HALF_ANGLE). */
const facing = (target: Pt, player: Pt, yaw: number): boolean => {
  const dx = target.x - player.x, dz = target.z - player.z;
  return dx * Math.sin(yaw) - dz * Math.cos(yaw) >= Math.hypot(dx, dz) * Math.cos(VIEW_HALF_ANGLE);
};

/**
 * The metres to `target` as the where line tells them, `m` along the way and `crow` as the crow flies: to the nearest
 * ROUND, or null for `here`, under HERE. A target with a reach of its own is `here` only within it, measured as its use
 * is (game/interact), and in whole metres from there out to HERE; never through a house's wall (`walled`).
 */
export function whereMetres(target: Pick<GuideTarget, 'label' | 'reach'>, m: number, crow: number, walled = false): number | null {
  if (target.reach === undefined ? m < HERE : crow <= target.reach && !walled) return null;
  return m < HERE ? Math.ceil(Math.max(m, crow)) : Math.round(m / ROUND) * ROUND;
}

/**
 * The metres the where line tells, of `along` the trail's way (null for none) and as the `crow` flies. Across the open
 * base, both ends in it, the crow's: the way is laid afresh round the houses as you leave it, and its length jumped as
 * you ran (`70, 40, 30, 55, 45`: blind play, 2026-12-27). Close to, the way's again, so a wall between is no `here`.
 */
export const whereAlong = (along: number | null, crow: number, inBase: boolean): number => (inBase && crow >= HERE ? crow : along ?? crow);

/** Whether `a` and `b` are in two rooms, or one in a house or its own room and the other outside: near each other, but not at hand. */
export const apart = (a: Pt & Pick<GuideTarget, 'room'>, b: Pt): boolean =>
  roomAt(a.x, a.z) !== roomAt(b.x, b.z) || (a.room !== undefined && !(b.x > a.room.minX && b.x < a.room.maxX && b.z > a.room.minZ && b.z < a.room.maxZ));

/**
 * The where line: `↙ woodpile · 50 m`, the arrow from where the player faces and the distance along `pathLength` when
 * given (the trail's way), else as the crow flies; the arrow points `toward` where that way leads next, when it is told; `woodpile · here` under HERE, or in the target's own reach. A use
 * answers only to someone facing it, so with the place behind or to a side the arrow stays: `↓ woodpile · here`.
 */
export function whereText(target: GuideTarget, player: Pt, yaw: number, pathLength?: number, toward: Pt = target): string {
  const crow = Math.hypot(target.x - player.x, target.z - player.z), m = whereMetres(target, pathLength ?? crow, crow, apart(target, player));
  const label = tr(target.label);
  if (m !== null) return `${ARROWS[arrowIndex(toward, player, yaw)]} ${label} · ${m} m`;
  const k = arrowIndex(target, player, yaw);
  const here = `${label} · here`;
  return crow > ON_IT && !facing(target, player, yaw) ? ARROWS[k] + ' ' + here : here;
}

const plain = (t: StoryTarget | null | undefined): GuideTarget | null => (t ? { x: t.x, z: t.z, label: t.label } : null);
const one = (text: string): GuideStep[] => [{ text, state: 'now' }];

/** The first open mission the Missions tab lists (scenes left out), or null. */
function firstOpen(flags: Readonly<Record<string, number>>, day: number): MissionId | null {
  return MISSIONS.find((m) => !m.scene && missionStatus(m.id, flags, day) === 'open')?.id ?? null;
}

const titleOf = (id: MissionId | null): string => MISSIONS.find((m) => m.id === id)?.title ?? '';

/** 1. The story's objective, with the place its beat names when the player knows it. */
function fromStory(i: GuideInput): Guide | null {
  const s = i.story;
  if (!s?.objective) return null;
  const mission = s.target?.mission ?? (i.beta ? null : firstOpen(i.flags, i.tp.day));
  return { title: titleOf(mission), label: 'Now', steps: one(s.objective), how: null, target: plain(s.target), source: 'story', mission };
}

/**
 * 2. Out in the maze from the day's last HOME_WARN s through dusk: the nearest gate. At night, the vines. Not while the
 * story holds the gates or the night: the final run is out there on purpose.
 */
function fromHome(i: GuideInput): Guide | null {
  const cell = worldToCell(i.player.x, i.player.z);
  if (i.held || cell < 0 || isYard(cell)) return null;
  const { phase, t } = i.tp;
  // The chase and the last night's walk are out there on purpose.
  if (i.beta?.checklist?.lines.some((l) => !l.done && (l.id === 'todo.3.a' || l.id === 'todo.7.a'))) return null;
  if (phase === 'night') return { title: HOME_TITLE, label: 'Now', steps: one(NIGHT_STEP), how: null, target: null, source: 'home', mission: null };
  if (phase !== 'dusk' && !(phase === 'day' && t >= CONFIG.DAY - HOME_WARN)) return null;
  return { title: HOME_TITLE, label: 'Now', steps: one(HOME_STEP), how: null, target: plain(homeTarget(cell)), source: 'home', mission: null };
}

/** 3. The task running: its steps with their places, the now step's count and beat, and where it is done now. */
function fromTask(i: GuideInput): Guide | null {
  const task = i.duties?.task;
  if (!task) return null;
  const { def, stepIndex: now } = task, s = def.steps[now];
  const steps = def.steps.map((st, k): GuideStep => {
    const text = stepText(def, k, task.repair, i.touch);
    if (k !== now) return { text, state: k < now ? 'done' : 'todo' };
    return { text, state: 'now', count: `${task.progress} / ${task.target}`, ...(st.gesture === 'rhythm' ? { beat: true } : {}) };
  });
  // A carry is picked up at `from` and goes to `at`: the place it goes once it is in hand.
  const at = s.gesture === 'carry' && !task.carrying ? s.from! : s.at;
  const target = { ...task.spot(at), label: bare(placeOf(at, task.repair)), reach: CONFIG.DUTIES.reach };
  // What the day still asks stays on the card under the chore, so no work the player took up hides it: the next test, and
  // while it can only be done tonight, that lying down passes the time.
  const next = i.beta?.checklist?.lines.find((l) => !l.done && !l.expired);
  if (next) steps.push({ text: next.hint ?? next.text, state: 'todo', ...(next.progress ? { count: next.progress } : {}) });
  const lead = next && i.tp.phase === 'day' && EVENING_TESTS.includes(next.id) ? { lead: OR_PASS_TIME } : {};
  return { title: task.title, label: 'Today', steps, how: howText(s, task.carrying, i.touch), target, source: 'task', mission: null, ...lead };
}

/** Day 1's last minute before the bell, with the player's room still to be in: it comes before any work in hand. */
function bellSoon(i: GuideInput): boolean {
  return i.tp.day === 1 && i.tp.phase === 'day' && i.tp.t >= CONFIG.DAY - HOME_WARN
    && (i.beta?.checklist?.lines.some((l) => l.id === 'todo.1.b' && !l.done && !l.expired) ?? false);
}

/**
 * 4. Today's duty not done: the board until it is read, then the nearest station with its work; on a run day, the run,
 * until dusk. At dusk the gates are closing and the run is over for the day whatever its count: out in the maze the card
 * is the way home (fromHome), and in the Yard the evening is the missions' (the council is called at the dusk fire) and
 * the fire's.
 */
function fromDuty(i: GuideInput): Guide | null {
  const d = i.duties;
  if (!d) return null;
  if (d.runDay) {
    const line = i.runLine;
    if (i.tp.phase === 'dusk' || line === null || line === RUN_DONE) return null;
    return { title: RUN_TITLE, label: 'Today', steps: one(line), how: null, target: null, source: 'run', mission: null };
  }
  if (d.duty === null || d.done || (i.beta && i.tp.phase === 'dusk')) return null; // no work is begun in the day's last minute: the fire's
  if (!d.known) {
    return {
      title: DUTY_TITLE, label: 'Today', steps: one(BOARD_STEP), how: i.touch ? 'Read' : 'E',
      target: { x: d.board.x, z: d.board.z, label: 'duty board', reach: CONFIG.DUTIES.reach }, source: 'duty', mission: null,
    };
  }
  const start = d.start;
  if (!start) return null; // nothing of it can be worked now: the rest of the day is the missions'
  return {
    title: d.label ?? DUTY_TITLE, label: 'Today', steps: one(`Start work: ${start.prompt}`), how: i.touch ? 'Work' : 'E',
    target: { x: start.x, z: start.z, label: bare(PLACE[start.station]), reach: CONFIG.DUTIES.reach }, source: 'duty', mission: null,
  };
}

/**
 * 5. A mission: the one whose place the story points at now (Mara at her gate, the exit on the final run) when it is
 * open, else the pinned one when it is open (Decision 12: the card follows the pin), else the first open one, with the
 * story's place only when it is that mission's.
 */
function fromMission(i: GuideInput): Guide | null {
  if (i.beta) return null; // the beta's day has no missions graph
  const day = i.tp.day, t = i.story?.target;
  const isOpen = (id: PinId | null | undefined): id is MissionId => isMissionId(id) && missionStatus(id, i.flags, day) === 'open';
  const pointed = isOpen(t?.mission) ? t.mission : null;
  const id = pointed ?? (isOpen(i.pin) ? i.pin : firstOpen(i.flags, day));
  if (id === null) return null;
  const step = pointed === id && t?.step ? t.step : OBJECTIVES[id];
  return {
    title: titleOf(id), label: 'Today', steps: one(step), how: null, target: pointed === id ? plain(t) : null, source: 'mission', mission: id,
  };
}

/**
 * 5b. Show the same checklist as the board. Point home for the last minute before the bell, and to the
 * centre during the second dusk. A missed window stays in the journal and no longer asks for an impossible action.
 */
function fromTodo(i: GuideInput): Guide | null {
  const todo = i.beta?.todo ?? null;
  if (todo === null || i.tp.phase === 'dawn') return null;
  const title = BOARD_LINES.todo.replace('{day}', String(i.tp.day));
  const card = i.beta?.checklist;
  const base = { title, label: 'Today', how: null, target: null, source: 'todo', mission: null } as const;
  if (!card) return { ...base, steps: one(todo) };
  const lines = card.lines.filter((l) => !l.expired);
  const first = lines.find((l) => !l.done);
  if (!first) return null;
  const room = bellSoon(i);
  const now = (room && lines.find((l) => l.id === 'todo.1.b' && !l.done)) || first;
  let target: GuideTarget | null = null;
  if (now.id === 'todo.1.b') target = { ...YOUR_ROOM, reach: IN_ROOM, room: ROOM }; // `here` only inside, where the bell counts it (game/todoWatch inRoom)
  if (now.id === 'todo.2.b') target = { x: 0, z: 0, label: 'Base centre' };
  const steps = lines.map((l): GuideStep => ({
    text: l.hint ?? l.text, state: l.done ? 'done' : l === now ? 'now' : 'todo',
    ...(l.progress ? { count: l.progress } : {}),
  }));
  return { ...base, label: room ? 'Now' : 'Today', target, steps };
}

/** A meal this close (s) is worth waiting for: the card names it as coming. */
export const MEAL_SOON = 150;

/**
 * 6. Nothing the day asks: what there is to do now, from what free time can offer (FreeView), the first with its place.
 * By night, sleep; at dawn, the gates opening (the bedroll takes nobody then: interact canSleep, and a chapter starts
 * at dawn, so the card's first line there was last night's); at dusk, the fire. With no view, the plain line.
 */
function freeTime(i: GuideInput): Guide {
  const f = i.duties?.free;
  const base = { title: FREE_TITLE, label: 'Today' as const, how: null, source: 'free' as const, mission: null };
  const { phase } = i.tp;
  if (phase === 'night') return { ...base, steps: one(SLEEP_STEP), target: { ...YOUR_ROOM } };
  if (phase === 'dawn') return { ...base, steps: one(DAWN_STEP), target: null };
  if (!f) return { ...base, steps: one(phase === 'dusk' ? FIRE_STEP : FREE_STEP), target: phase === 'dusk' ? { ...FIRE_AT } : null };
  const steps: GuideStep[] = [];
  let target: GuideTarget | null = null;
  const add = (text: string, at?: Pt & { label: string }): void => {
    steps.push({ text, state: steps.some((s) => s.state === 'now') ? 'todo' : 'now' });
    if (at && target === null) target = { x: at.x, z: at.z, label: at.label };
  };
  if (f.meal && f.meal.in <= 0) add(MEAL_NOW, { ...f.meal, label: 'serving table' });
  if (f.hurt) add(`Bandage ${f.hurt.name} at the healer's`, { ...f.hurt, label: "healer's worktable" });
  if (phase === 'dusk') {
    if (Math.hypot(i.player.x - FIRE.x, i.player.z - FIRE.z) <= BY_FIRE) steps.push({ text: FIRE_STEP, state: 'done' });
    else add(FIRE_STEP, FIRE_AT);
  }
  if (f.untalked > 0) add(`Talk to someone you haven't today (${f.untalked} left)`);
  if (f.meal && f.meal.in > 0 && f.meal.in <= MEAL_SOON) add(`Supper at the cookhouse in ${Math.max(1, Math.round(f.meal.in / 60))} min`);
  if (!steps.some((s) => s.state === 'now')) add(REST_STEP);
  return { ...base, steps, target };
}

/**
 * Whether the trail leads to `g`'s target (§2), for a player `inMaze` (out of the Yard) or not. In the Yard, always. Out
 * in the maze, only to known destinations (the player's pins, the day's checklist, the story's own targets, and a
 * mission's, which is only ever the story's) and to the way home: a Yard target (a duty task's station, the duty board, a
 * duty's start) gets the card's arrow and distance alone there, as the crow flies, for the true route to it would lead
 * through cells the player may never have seen. So does a story or mission target that stands in the Yard (Rook, Mara,
 * Ewan): out in the maze the trail leads only to places out there, and home to the gates (guide review 2, M5).
 */
export const trailLeads = (g: Guide, inMaze: boolean): boolean =>
  !inMaze || g.source === 'home' || g.mapPin === true || g.viaGate === true || ((g.source === 'story' || g.source === 'mission' || g.source === 'todo') && g.target !== null && !inYard(g.target));

/**
 * `g` for a player at `cell` out in the maze by day, whose now step is done in the Yard: its target is the nearest gate,
 * as at dusk (fromHome), so the footprints lead out. The arrow to the place itself pointed through the stone, and whoever
 * was lost followed it from corner to corner and gave up (blind play, round 5). Else `g` itself: in the Yard, by night
 * with the gates shut, for a place out there, and for the player's own pin.
 */
export function wayIn(g: Guide, cell: number, phase: Phase): Guide {
  if (phase !== 'day' || cell < 0 || isYard(cell) || g.target === null || g.source === 'home' || g.mapPin === true || !inYard(g.target)) return g;
  return { ...g, how: null, target: homeTarget(cell), viaGate: true };
}

/** Whether a point stands in the Yard's cells (off the grid is not). */
function inYard(p: { readonly x: number; readonly z: number }): boolean {
  const c = worldToCell(p.x, p.z);
  return c >= 0 && isYard(c);
}

/**
 * No card: nothing to say (guideFor, a held night with no objective and no mission open; GameUi, out in the grey zone).
 * The one object, so no frame makes one.
 */
export const NO_CARD: Guide = Object.freeze({ title: '', label: 'Now', steps: [], how: null, target: null, source: 'none', mission: null });

/** The live underground state. A rescued, deleted or following sleeper no longer needs a warning. */
export interface UndergroundView {
  dev: DevSave;
  lift: Pick<LiftRun, 'motion' | 'riding' | 'followers'>;
  extra: readonly NpcId[];
}

/** Below the lift the surface trail ends. While a sleeper stirs, only show how to let it settle. */
export function undergroundGuide(view: UndergroundView, tp: TimePoint, flags: GuideInput['flags'], controls: {
  touch: boolean; crouched: boolean; lit: boolean; stirring: boolean; canRide: boolean;
}): Guide {
  const { touch, crouched, lit, stirring, canRide } = controls;
  if (view.lift.riding !== null) return NO_CARD;
  const card: Guide = { title: 'Read the bed plates', label: 'Now', steps: [], how: null, target: null, source: 'story', mission: null };
  const step = (text: string) => card.steps.push({ text, state: card.steps.length === 0 ? 'now' : 'todo' });
  if (stirring) {
    card.title = 'Someone is waking up!';
    if (lit) step(touch ? 'Stop. Tap Lantern to turn it off.' : 'Stop. Press F to turn off your lantern.');
    step('Stay still until the meter empties.');
    return card;
  }
  if (bedsOf(view.extra).some(b => !view.lift.followers.includes(b.owner) && inBed(b, flags, tp))) {
    card.title = 'People are asleep';
    if (!crouched) step(touch ? 'Tap Crouch.' : 'Press C to crouch.');
    if (lit) step(touch ? 'Tap Lantern to turn it off.' : 'Press F to turn off your lantern.');
    else if (!crouched) step('Keep your lantern off.');
    step('Read the bed plates');
  }
  // The lid closes the shaft climb only. The side passage stays open even if the lift button is gone.
  step(canRide ? (touch ? 'Tap ↑ in the lift to go up.' : 'Press E in the lift to go up.') : 'Follow the side passage to climb out.');
  return card;
}

/**
 * A test that counts has begun and is not done, day 1's three hellos or day 2's gate: its list comes before the day's
 * duty, whether or not the board was read (design 2026-12-26), so its count is seen.
 */
function begun(i: GuideInput): boolean {
  const line = i.beta?.checklist?.lines.find((l) => l.id === 'todo.1.a' || l.id === 'todo.2.a');
  return line !== undefined && !line.done && !line.expired && line.progress !== undefined && !line.progress.startsWith('0');
}

/**
 * By day, with only an evening's test left on the list: the day's duty with its place, else the bedroll, and the test
 * under it. Without this the card named a thing nobody could do for up to nine minutes. Null at any other time.
 */
function untilEvening(i: GuideInput, todo: Guide): Guide | null {
  const now = todo.steps.findIndex((s) => s.state === 'now');
  const line = i.beta?.checklist?.lines.filter((l) => !l.expired)[now];
  if (i.tp.phase !== 'day' || i.duties?.task || !line || !EVENING_TESTS.includes(line.id)) return null;
  const later = todo.steps.slice(now).map((s): GuideStep => ({ ...s, state: 'todo' }));
  const duty = i.duties?.known ? fromDuty(i) : null;
  if (duty) return { ...duty, steps: [...duty.steps, ...later], lead: OR_PASS_TIME };
  return {
    title: FREE_TITLE, label: 'Today', steps: [...one(PASS_TIME), ...later], how: null,
    target: { ...YOUR_ROOM }, source: 'free', mission: null,
  };
}

/**
 * What the Today card says now: the first of §4's sources that applies. While the story holds the gates or the night
 * (GuideInput.held: the exit night from its dusk through the walk and the stand, the stolen gun's line, below the
 * roots) the day's routine is over, whatever the clock still says: no task, duty or run and no free time (no meal, no
 * fire, no bedroll, which takes nobody then). The card is the story's objective, else the mission in hand (The exit on
 * the walk, Twenty bullets at the stand), else none, and the HUD's pin speaks alone.
 */
export function guideFor(i: GuideInput): Guide {
  const urgent = fromStory(i) ?? fromHome(i);
  if (urgent) return urgent;
  const todo = fromTodo(i);
  if (i.held) return fromMission(i) ?? (i.tp.day === CHASE_NIGHT || i.tp.day === DOOR_DAY ? todo : null) ?? NO_CARD;
  if (bellSoon(i)) return todo ?? NO_CARD;
  const work = fromTask(i) ?? (i.duties?.known || begun(i) ? todo && (untilEvening(i, todo) ?? todo) : null) ?? fromDuty(i) ?? fromMission(i) ?? todo;
  if (work) return work;
  // A beta night with the TODO done: no card, never the old bedroll line.
  return i.beta && i.tp.phase === 'night' ? NO_CARD : freeTime(i);
}

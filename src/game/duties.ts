import type * as THREE from 'three';
import type { AudioEngine, Tool } from '../audio/audio';
import { CONFIG } from '../config';
import type { ClockEvent, TimePoint } from '../core/clock';
import { worldToCell } from '../core/grid';
import { isYard } from '../core/sectors';
import { npcDef, type NpcId } from '../people/cast';
import { DUTY_WITH, boardDuty, repairToday, stationSpot, stationWork, type DutyId, type Repair, type StationId } from '../people/duties';
import { DUTY_BOARD_FACE, dutyBoardWords, dutyLabel, noticeLine, type DutyBoardWords, type InBase } from '../people/dutyBoard';
import { perkScale } from '../people/perks';
import { presence, rosterOf, type RosterSave, type SlotWho } from '../people/roster';
import { cycleSeconds, type NpcPose } from '../people/routine';
import { carriedByPlayer } from '../people/held';
import { MEAL_TIMES, hasFlag, specialNews, type PeopleState } from '../people/state';
import { DutyRunner, START_STATIONS, TASKS, taskAt, type Gesture, type StepAt, type StepResult, type TaskId, type TaskRun } from '../people/tasks';
import { wayBetween } from '../people/walkGraph';
import { TASK_SECONDS, strokeSeconds, strokeTime } from '../people/work';
import { BedsView } from '../render/crops';
import type { DutyWork as PlayerWork } from '../render/playerFigure';
import type { ToolId } from '../render/propsFile';
import { markedCut } from '../story/cast';
import { PHASE_START, absOf, buildTime, ctOf, type DevSave } from '../story/devlog';
import { paintedRoster, paintedToday } from '../story/dutyBoard';
import { taskPanel, type TaskPanelState } from '../ui/taskHud';
import type { DutyGuideView, FreeView, GuideTask } from './guide';
import type { Interaction, UseAnchor } from './interact';
import type { RunSystem, StepFrame } from './system';

// The duties as a run system (spec §6.5; ruling C13): the duty board says each day's duty, a station with work (a
// field whose bed needs it, the tree to fell, the hearth, the healer's door while someone lies hurt...) starts its
// task, and the task's mini-steps count the player's E or Use (a press, a hold, a beat) at their stations through the
// pure DutyRunner (people/tasks), each count sounding the step's tool. The beds are drawn as they stand
// (render/crops); the stumps and the goats are base life's (game/baseLife). What the player does at a step is also what
// their own body shows in third person (STEP_WORK, `working`): Game hands it to the player's figure.

/** The board's words live in people/dutyBoard (the board, its toast and its panel all read them); these stay named here. */
export { boardText, dutyLabel } from '../people/dutyBoard';

const D = CONFIG.DUTIES;

/** Real seconds after a task ends before a field offers the next: the presses still coming in rhythm start nothing. */
const REST = 1;
/** Real seconds a count, or a missed beat, lights the panel. */
const FLASH = 0.18;

/** Who a task is for and the day's repair: what the words for a bandage and a repair name. */
interface Named {
  patient: NpcId | null;
  repair: Repair;
}

const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const nameOf = (id: NpcId | null): string => (id ? npcDef(id).name : 'them');

/**
 * A start refused for want of logs says where logs come from (the beta's play-test, 2026-12-02: stacking took the base's
 * logs, and the builder's day was a bare "Not enough logs." at the workbench). The tree station offers a tree any day
 * while one stands, four logs each (TASKS 'wood.fell'); the other stores come from the day's own duties.
 */
export const REFUSAL_HINT: Readonly<Record<string, string>> = { 'Not enough logs.': 'Not enough logs. Fell a tree at the woods first.' };

/**
 * Where the Today card leads for the duty board: its face, the point E reads it at (DUTY_BOARD_FACE, within DUTIES.reach),
 * not the spot out in front where people stand to read it, 1.2 m off (the play-test, 2026-12-02: come from the far side,
 * "duty board · here" showed 2.4 m from the face, past its reach, and E did nothing).
 */
const BOARD_TARGET: Readonly<{ x: number; z: number }> = Object.freeze({ x: DUTY_BOARD_FACE.x, z: DUTY_BOARD_FACE.z });

/** Where a tree is felled for logs: the Today card's way there when the day's work is short of them (guideView). */
const FELL_AT: StationId = TASKS['wood.fell'].start as StationId;

/** What E at a task's start begins. */
const BEGIN: Readonly<Record<TaskId, (n: Named) => string>> = {
  'farm.till': () => 'Work the field', 'farm.plant': () => 'Work the field', 'farm.water': () => 'Work the field',
  'farm.harvest': () => 'Work the field', 'wood.fell': () => 'Fell the tree', 'wood.resin': () => 'Tap the tree for resin',
  'cook.meal': () => 'Cook a meal', 'heal.herbs': () => 'Gather herbs', 'heal.bandage': (n) => `Bandage ${nameOf(n.patient)}`,
  'build.repair': (n) => `Mend ${n.repair.label}`, 'herd.feed': () => 'Feed the goats', 'herd.mend': () => 'Mend the pen fence',
};

/** The toast when a task is done. */
const DONE: Readonly<Record<TaskId, (n: Named) => string>> = {
  'farm.till': () => 'The field is dug.', 'farm.plant': () => 'The field is sown.', 'farm.water': () => 'The field is watered.',
  'farm.harvest': () => 'The crop is in the store.', 'wood.fell': () => 'The tree is down.',
  'wood.resin': () => 'The resin is at the workbench.', 'cook.meal': () => 'The meal is cooked.', 'heal.herbs': () => "The herbs are at the healer's.",
  'heal.bandage': (n) => `${nameOf(n.patient)} is bandaged.`, 'build.repair': (n) => `${upper(n.repair.label)} is mended.`,
  'herd.feed': () => 'The goats are fed.', 'herd.mend': () => 'The pen fence is mended.',
};

/**
 * What the one a duty is with makes of the work, the first time in a game each is done (`Nobody thanks me`: two of two
 * blind players, 2026-12-27). Sol does not speak before the rescue, so what they do is told.
 */
export const THANKS: Partial<Readonly<Record<TaskId, string>>> = {
  'farm.till': 'Sol looks along the rows, and nods.', 'farm.plant': 'Sol looks along the rows, and nods.', 'farm.water': 'Sol looks along the rows, and nods.',
  'farm.harvest': 'Sol weighs the basket in both hands, and nods.', 'cook.meal': 'Tamsin: That will feed them. Sit down and have some.',
  'heal.herbs': 'Mara: That is plenty. Thank you.', 'heal.bandage': 'Mara: Gentle hands. Thank you.',
  'build.repair': "Hollis: Every nail straight. You've done this before.",
};
/** Seconds after the work's own toast before they say it, and how near (m) they are to be heard. */
const THANKS_AFTER = 4, THANKS_NEAR = 9;

/** The beds' stations, field1..field4. */
const BEDS = ['bed1', 'bed2', 'bed3', 'bed4'] as const satisfies readonly StationId[];

/**
 * The tool each task's steps are worked with, in step order (AudioEngine.tool): a count of a rhythm, a tap or a hold
 * sounds it where it is done. A carry has none (its pick-up thuds) and nor does a step done with bare hands.
 */
export const STEP_TOOLS: Readonly<Record<TaskId, readonly (Tool | null)[]>> = {
  'farm.till': ['till'], 'farm.plant': [null, 'till', null], 'farm.water': [null, 'pour'], 'farm.harvest': ['till', null],
  'wood.fell': ['chop', null, 'chop'], 'wood.resin': ['hammer', null], 'cook.meal': [null, 'chop', null, 'stir'],
  'heal.herbs': ['till', null], 'heal.bandage': ['stir', null], 'build.repair': [null, 'saw', null, 'hammer'],
  'herd.feed': [null, 'pour'], 'herd.mend': [null, 'hammer', 'hammer'],
};

/**
 * What your own body does at each task's steps, in step order (render/playerFigure PlayerWork): the motion the people
 * do the same work with (people/work workMotion). Hands hold the tool of the job while working, and are empty otherwise
 * (people/held heldByPlayer gives each step's tool, render/held puts it in your fist). A headed tool struck down in both
 * hands for digging with the hoe, chopping, splitting and hammering (R14); bent to the soil for sowing, watering and
 * picking; hands at a sill for the rest; and a carry's taking up and setting down is gather, one go of it.
 */
export const STEP_WORK: Readonly<Record<TaskId, readonly PlayerWork[]>> = {
  'farm.till': ['pound'], 'farm.plant': ['gather', 'tend', 'gather'], 'farm.water': ['gather', 'tend'], 'farm.harvest': ['tend', 'gather'],
  'wood.fell': ['pound', 'gather', 'pound'], 'wood.resin': ['bench', 'gather'], 'cook.meal': ['gather', 'bench', 'gather', 'bench'],
  'heal.herbs': ['tend', 'gather'], 'heal.bandage': ['bench', 'bench'], 'build.repair': ['gather', 'bench', 'gather', 'pound'],
  'herd.feed': ['gather', 'bench'], 'herd.mend': ['gather', 'bench', 'pound'],
};

/** Your body goes on working this long after the last tap or hold, real seconds: taps and holds come in a row. */
export const WORK_TAIL = 1.2;
/** And this many beats after the last press of a rhythm: one beat missed does not stop it. */
export const WORK_BEATS = 2;
/** A hold let go before its count: the stroke comes back down this many times as fast as it went up. */
const WORK_LOWER = 2;

/** Someone lying at the healer's now, hurt (routine hurtToday): the one a bandage is for, or null. */
const lyingHurt = (poses: readonly NpcPose[]): NpcId | null =>
  poses.find((p) => p.onStage && p.activity === 'hurt' && p.gait === 'still')?.id ?? null;

/** Work goes on by day and through dusk; nightfall drops it (DutyRunner.onClock) and nothing offers more until morning. */
const working = (tp: TimePoint): boolean => tp.phase === 'day' || tp.phase === 'dusk';

/** The bed (1..4) a station is, or null. */
const bedOf = (id: StationId): number | null => {
  const n = BEDS.indexOf(id as (typeof BEDS)[number]);
  return n < 0 ? null : n + 1;
};

type Pt = { x: number; z: number };

/**
 * Whether `p` is on some way between the ends of `way`, no more than `spare` m longer than it: the footprints lead from
 * where the player stands, so they pass a house or the pen on either side of it.
 */
function onWay(p: Pt, way: readonly Pt[] | null, spare: number): boolean {
  if (!way || way.length === 0) return false;
  let len = 0;
  for (let i = 1; i < way.length; i++) len += Math.hypot(way[i].x - way[i - 1].x, way[i].z - way[i - 1].z);
  const a = way[0], b = way[way.length - 1];
  return Math.hypot(p.x - a.x, p.z - a.z) + Math.hypot(p.x - b.x, p.z - b.z) <= len + spare;
}

/** Metres from `p` to the segment a..b. */
function toSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dz = b.z - a.z, len = dx * dx + dz * dz;
  const k = len === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len));
  return Math.hypot(p.x - (a.x + k * dx), p.z - (a.z + k * dz));
}

/** What the panel needs of the task HUD (ui/taskHud TaskHud). */
export interface DutyPanel {
  show(s: TaskPanelState | null): void;
}

/** What the duties need of a run (Game). */
export interface DutyHost {
  readonly seed: number;
  /** The run's scene, which the beds join. */
  readonly scene: THREE.Object3D;
  /** The stores, the beds, trust and the flags (Game.people): a finished task changes them. */
  readonly people: PeopleState;
  /**
   * The people (PeopleSystem): who is on stage, and who today's duty is with, which they are told. A bandage done
   * cuts its patient's sickbed short (PeopleSim.cut), so they get up and go back to work.
   */
  readonly crowd: {
    readonly sim: { readonly poses: readonly NpcPose[]; cut(id: NpcId, day: number, at: number): void };
    dutyNpc: NpcId | null;
  };
  /** The task panel (GameUi.taskHud). */
  readonly panel: DutyPanel;
  /** The HUD's duty line under the day (GameUi.duty), or null for none. */
  dutyLine(text: string | null): void;
  /** The Today card calls the player off the work in hand (guide bellSoon). Missing in rigs: it never does. */
  calledOff?(): boolean;
  /** A toast on the next HUD update. */
  notify(text: string): void;
  /** What was heard in this game (story/heard): a thanks is said once. Missing in rigs: nothing was. */
  heard?: { has(line: string): boolean; add(line: string): void };
  /** The duty board read: the mission board opens (spec 9.8), with `today`, what the duty board says today, as its Today line. */
  openBoard(today: string): void;
  readonly audio: Pick<AudioEngine, 'footstep' | 'pickup' | 'tool'>;
  /** The journal is open: no work is offered or counted until it closes (a task waits). */
  journalOpen(): boolean;
  /**
   * The board's words changed (a new day, today's TODO, the roster): the base paints them (BaseProps.showDutyBoard). They
   * are the beta's board (story/dutyBoard paintedToday, paintedRoster), read from `dev`, `idles` and the people's roster.
   */
  boardWords(w: DutyBoardWords): void;
  /** The run's dev log (BetaLog.dev): today's TODO and the dev's note are read from it. */
  dev(): DevSave;
  /** No Response's restarts (StorySave.idles): the third puts "Get up." on today's TODO. */
  idles(): number;
}

/**
 * What the yard's board is painted from, as it stood when last seen (DutySystem.tellBoard): the day, the dev log (its
 * arrays, their lengths and the last entry's count, which a merged entry grows in place), the idles, and each roster
 * slot's holder and the day of its cut. `changed` compares them field by field and makes nothing, so it can run every
 * drawn frame (G2); any path that changes the roster or the log (a build's cut, A Week Late, an arrival, a deletion, a
 * rollback) is seen without being told.
 */
class BoardInputs {
  private day = 0;
  private dusk = false;
  private dev: DevSave | null = null;
  private log: DevSave['log'] | null = null;
  private logLength = -1;
  private lastN = -1;
  private notes: DevSave['notes'] | null = null;
  private noteCount = -1;
  private pass = -1;
  private base = -1;
  private idles = -1;
  private roster: RosterSave | null = null;
  private readonly who: SlotWho[] = [];
  private readonly cutDay: number[] = [];

  /** Whether anything differs from the last call (the first call: yes), and keeps what it saw. */
  changed(day: number, dusk: boolean, dev: DevSave, idles: number, roster: RosterSave): boolean {
    const last = dev.log.length > 0 ? dev.log[dev.log.length - 1].n : 0;
    if (
      day === this.day && dusk === this.dusk && dev === this.dev && dev.log === this.log && dev.log.length === this.logLength && last === this.lastN
      && dev.notes === this.notes && dev.notes.length === this.noteCount && dev.pass === this.pass && dev.base === this.base
      && idles === this.idles && roster === this.roster && this.sameSlots(roster)
    ) return false;
    this.day = day;
    this.dusk = dusk;
    this.dev = dev;
    this.log = dev.log;
    this.logLength = dev.log.length;
    this.lastN = last;
    this.notes = dev.notes;
    this.noteCount = dev.notes.length;
    this.pass = dev.pass;
    this.base = dev.base;
    this.idles = idles;
    this.roster = roster;
    this.who.length = this.cutDay.length = roster.slots.length;
    roster.slots.forEach((s, i) => {
      this.who[i] = s.who;
      this.cutDay[i] = s.cut?.day ?? 0;
    });
    return true;
  }

  private sameSlots(r: RosterSave): boolean {
    if (r.slots.length !== this.who.length) return false;
    for (let i = 0; i < r.slots.length; i++) {
      const s = r.slots[i];
      if (s.who !== this.who[i] || (s.cut?.day ?? 0) !== this.cutDay[i]) return false;
    }
    return true;
  }
}

/** Whether two lists of lines say the same. */
const sameLines = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((t, i) => t === b[i]);

/**
 * The duty board, the duties' work and the task running now. The board and every station with work (people/tasks
 * taskAt) are use targets (priority 0); while a task runs, one `task` target stands at its step's station (priority 2,
 * DUTIES.reach), so the task owns the press there over anyone nearer (Review Focus 5). E or Use counts toward the task
 * only on a frame whose target is that one, and a hold only while it is: the press that began the task, held on, goes
 * on into its work, and one long press works a hold step through (TaskRun). Everything the task asks is counted on real
 * seconds of play (`now`), which stand still while the run is paused. A task is dropped, consuming nothing (Review
 * Focus 4), DUTIES.leave m from its stations and its carries' ways between them, at nightfall and dawn, on any jump of
 * the clock (StepFrame.jumped), and, for a bandage, once its patient is no longer lying there to bandage. The board is
 * told its words on the draw after a change (tellBoard), and read close on E.
 */
export class DutySystem implements RunSystem {
  /**
   * Whether the player runs on `day` (Game: a runner day of people/runner runnerStatusOn). Such a day has no board duty:
   * the board sends the player to the Chart House board, the HUD names no duty and nobody's duty is worked with them,
   * while every station still offers its work (spec §6.1: from Act 2 the other duties are optional).
   */
  runsToday: (day: number) => boolean = () => false;
  readonly runner = new DutyRunner();
  readonly beds = new BedsView();
  /** Real seconds of play: the task's clock, and its beat grid's. */
  private now = 0;
  /** When the running task began, on `now`, and the bed (1..4) it began at. */
  private startedAt = 0;
  private bed = 1;
  /** Seconds the player has been too far from the running task's work; DUTIES.wait of them drop it. */
  private awayFor = 0;
  /** The nearest the player has come to it since: coming nearer still, the wait holds. */
  private awayAt = Infinity;
  /** The running task's carries' ways through the base (away), found once for the run, the day and the trees down. */
  private readonly carryWays: { run: TaskRun | null; day: number; felled: number; ways: (readonly Pt[] | null)[] } = { run: null, day: 0, felled: 0, ways: [] };
  /** The time at the last step: the duty line's. */
  private last: TimePoint | null = null;
  /** The running task was left behind at the last step: too far off, called off it or not (away). */
  private left = false;
  /** A word on work done that waits to be said (THANKS): who by, on which day, and from when. */
  private thanks: { npc: NpcId; text: string; day: number; from: number } | null = null;
  /** The day whose duty `duty` is (0 before the first step). */
  private day = 0;
  private duty: DutyId | null = null;
  /** That day's repair (people/duties repairToday). */
  private repair: Repair;
  /** What the board was last painted from, and the words it was last told (null: none yet). */
  private readonly boardFrom = new BoardInputs();
  private told: DutyBoardWords | null = null;
  /** The day the player learnt that day's duty, reading the board or beginning its work; the HUD names it from then. */
  private knownOn = 0;
  /** The day a task of that day's duty was done. */
  private doneOn = 0;
  private restUntil = 0;
  private flash: { kind: 'hit' | 'miss'; until: number } | null = null;
  /**
   * What your own body shows of the task (working, workTime, workSpot): the work until `workUntil` on `now`, the
   * gesture it is done by, and where the thing worked at is. `workFrom` is when the spell of work began (a rhythm's: when
   * its beat grid did), `workLands` the counts landed in a spell of holds, and `workHeld` how far the hold now held is
   * toward its count, 0 to 1.
   */
  private work: PlayerWork | null = null;
  /** The task and step that work was last done at (workTask, workStep): what your hand holds for it (render/held). */
  private taskWorked: TaskId | null = null;
  private stepWorked = 0;
  private workHow: Gesture = 'tap';
  private workUntil = 0;
  private workFrom = 0;
  private workLands = 0;
  private workHeld = 0;
  private readonly workAt: Pt = { x: 0, z: 0 };

  constructor(private readonly host: DutyHost) {
    this.repair = repairToday(host.seed, 1);
    host.scene.add(this.beds);
  }

  anchors(tp: TimePoint): readonly UseAnchor[] {
    if (this.host.journalOpen() || !working(tp)) return [];
    const out: UseAnchor[] = [{ ...DUTY_BOARD_FACE, reach: D.reach, priority: 0, target: { kind: 'board' }, around: true }];
    const run = this.runner.run;
    // A station is used only from its own room, or both outside (walled, part 6b: the hearth, the pantry, the chopping
    // table, the healer's worktable and the workbench are inside).
    if (run) {
      out.push({ ...this.spot(this.stationNow(run), tp), reach: D.reach, priority: 2, target: this.taskTarget(run), walled: true, around: true });
      return out; // and no other station: a stray press never swaps the task
    }
    if (this.now < this.restUntil) return out;
    const st = this.host.people, patient = lyingHurt(this.host.crowd.sim.poses);
    for (const id of START_STATIONS) {
      const task = taskAt(id, st, tp.day, patient !== null);
      if (task === null) continue;
      const prompt = BEGIN[task]({ patient, repair: this.repairOn(tp.day) });
      out.push({ ...this.spot(id, tp), reach: D.reach, priority: 0, target: { kind: 'duty', station: id, prompt }, walled: true, around: true });
    }
    return out;
  }

  /**
   * The board opens the mission board on today's duty (host.openBoard); a station with work starts its task (refused, consuming nothing, without the stores
   * it needs), a bandage for whoever lies hurt. The task's own target takes the press here so nobody else acts on it;
   * step() counts it.
   */
  use(t: Interaction, f: StepFrame): boolean {
    const day = f.tp.day;
    if (t.kind === 'board') {
      const duty = this.dutyOn(day);
      if (duty) this.knownOn = day;
      this.host.openBoard(noticeLine(duty, this.runsToday(day), this.here));
      return true;
    }
    if (t.kind === 'task') return true;
    if (t.kind !== 'duty') return false;
    const st = this.host.people, patient = lyingHurt(this.host.crowd.sim.poses);
    const id = taskAt(t.station, st, day, patient !== null);
    if (!id) {
      this.host.notify('Nothing more to do here today.');
      return true;
    }
    const def = TASKS[id], bed = bedOf(t.station);
    // On the time this frame steps to, so the beat grid and the opening grace start with the press.
    const now = this.now + f.dt;
    const scale = (hasFlag(st, 'special.ewan') ? D.sharpTools : 1) * perkScale(id, st.story.flags);
    const refusal = this.runner.start(def, st, now, scale, bed, id === 'heal.bandage' ? patient : null);
    if (refusal) {
      this.host.notify(REFUSAL_HINT[refusal] ?? refusal);
      return true;
    }
    this.startedAt = now;
    this.awayFor = 0;
    this.bed = bed ?? 1;
    this.flash = null;
    if (def.duty === this.dutyOn(day)) this.knownOn = day;
    return true;
  }

  /**
   * One step of play: today's duty is known (and told to the people), then the running task hears this frame: E and a
   * held Use if its target is this frame's, the station the player is at, and who works near them.
   */
  step(f: StepFrame): void {
    this.now += f.dt;
    this.last = { ...f.tp };
    this.dutyOn(f.tp.day);
    this.thank(f);
    const run = this.runner.run;
    if (!run) return;
    if (f.jumped) {
      this.drop();
      return;
    }
    // Too far from it, the task waits a while and says so once: a run back for a load not in hand is not giving up.
    // Not while the card itself calls you off it (day 1's bell): then it neither warns nor drops.
    this.left = this.away(run, f);
    if (this.left && !(this.host.calledOff?.() ?? false)) {
      if (this.awayFor === 0) {
        this.host.notify('The work is waiting. Go back to it.');
        this.awayAt = Infinity;
      }
      // On the way back to it, however far, the wait holds.
      const s = this.spot(this.stationNow(run), f.tp), d = Math.hypot(s.x - f.player.x, s.z - f.player.z), nearer = d < this.awayAt;
      this.awayAt = Math.min(this.awayAt, d);
      this.awayFor += nearer && this.awayFor > 0 ? 0 : f.dt;
      if (this.awayFor >= D.wait) {
        this.drop();
        this.host.notify('You walked away from the work.');
        return;
      }
    } else this.awayFor = 0;
    const patient = this.runner.forNpc;
    if (patient !== null && lyingHurt(this.host.crowd.sim.poses) !== patient) {
      this.drop();
      this.host.notify(`${nameOf(patient)} got up and went.`);
      return;
    }
    const { player } = f;
    const station = this.stationNow(run), at = this.spot(station, f.tp);
    // A hold is heard on every frame the task is the target, with no letting go asked: a frame it is not (turned away,
    // someone stepped in) starts that count over, and E still down takes it up again.
    // The step this frame is heard at and the trees down, before the frame counts: a count may move both on.
    const index = run.stepIndex, felled = this.host.people.felled;
    const onTask = f.target?.kind === 'task';
    const near = this.host.crowd.sim.poses
      .filter((p) => p.onStage && Math.hypot(p.x - player.x, p.z - player.z) <= D.near).map((p) => p.id);
    const r = this.runner.step({
      now: this.now, dt: f.dt, held: onTask && f.input.useHeld, pressed: onTask && f.input.interact,
      at: Math.hypot(at.x - player.x, at.z - player.z) <= D.reach ? station : null,
    }, this.host.people, f.tp.day, near);
    this.show(run, index, r, f.dt, station, f.tp.day, felled);
    this.heard(r, run, f.tp, patient, at);
  }

  /**
   * The work your own body shows now, in third person (Game hands it to your figure), or null for none: the motion of
   * the step you last worked at (STEP_WORK), from the frame a press, a missed beat or a hold was heard at its station
   * until a little after the last (WORK_TAIL, WORK_BEATS beats for a rhythm, one go for a carry's taking up or setting
   * down), or until the task is dropped.
   */
  get working(): PlayerWork | null {
    return this.now < this.workUntil ? this.work : null;
  }

  /**
   * Seconds into that work's motion to show now (PlayerFigure.update's workTime). A rhythm's strokes land on the
   * task's own beats, every one, whether pressed or not; a hold's stroke rises as it is held and lands as its count
   * does, each count a landing, and rests landed between holds; taps keep the strokes going at the motion's own pace,
   * the first landing with the first tap; a carry's is one go of gather from the press. It makes nothing: it is read
   * every frame.
   */
  get workTime(): number {
    const w = this.work;
    if (w === null) return 0;
    if (w === 'gather') return Math.min(this.now - this.workFrom, TASK_SECONDS.gather);
    if (this.workHow === 'rhythm') return strokeTime(w, (this.now - this.workFrom) / D.beat);
    if (this.workHow === 'hold') return strokeTime(w, this.workLands + this.workHeld);
    return strokeTime(w, (this.now - this.workFrom) / strokeSeconds(w));
  }

  /** Where the thing worked at is (people/duties stationWork): your body turns to it. The same object every frame. */
  get workSpot(): Readonly<Pt> {
    return this.workAt;
  }

  /**
   * The task whose step the work your body shows was done at (working), and that step's index in it: your hand holds
   * that step's tool (people/held heldByPlayer, render/held), through the work's tail too, after the step has counted
   * out and the task moved on. Null before any work, and with no work shown they are not read (heldByPlayer's work is null).
   */
  get workTask(): TaskId | null {
    return this.taskWorked;
  }

  get workStep(): number {
    return this.stepWorked;
  }

  /**
   * What your hand carries now (people/held carriedByPlayer, R8): the bowl while your hands hold a meal, or what the
   * running task's carry has you take up at its source, from the press there to the press where it goes; null for
   * nothing. It is in your right fist while you are not at work (render/held; at work the step's tool, R37), hanging
   * there through your own walk, jog and sprint (R40). It makes nothing: it is read every frame.
   */
  get carried(): ToolId | null {
    const run = this.runner.run;
    return carriedByPlayer(run?.def.id ?? null, run?.stepIndex ?? 0, run?.carrying ?? false, this.host.people.hands);
  }

  /**
   * What your body shows of this frame's step result `r`, heard at step `index` of `run` at `station` (see working
   * and workTime). A spell of work goes on while the same motion is done by the same gesture and has not stopped;
   * anything else begins one. `felled` is the trees down before the frame counted.
   */
  private show(run: TaskRun, index: number, r: StepResult, dt: number, station: StationId, day: number, felled: number): void {
    const how = run.def.steps[index].gesture, motion = STEP_WORK[run.def.id][index];
    const counted = r === 'beat' || r === 'step' || r === 'done';
    const going = this.now < this.workUntil && this.work === motion && this.workHow === how && how !== 'carry';
    // A hold is seen before it counts; a rhythm's miss is a swing all the same.
    const acted = how === 'hold' ? counted || run.holding > 0 : how === 'tap' ? counted : r !== 'none';
    if (how === 'hold' && going) {
      if (counted) {
        this.workLands += 1;
        this.workHeld = 0;
      } else {
        const held = run.holding / D.hold;
        this.workHeld = held >= this.workHeld ? held : Math.max(held, this.workHeld - (WORK_LOWER * dt) / D.hold);
      }
    }
    if (!acted) return;
    this.taskWorked = run.def.id;
    this.stepWorked = index;
    if (!going) {
      this.work = motion;
      this.workHow = how;
      this.workFrom = how === 'rhythm' ? this.startedAt : this.now;
      this.workLands = 0;
      this.workHeld = how === 'hold' && !counted ? run.holding / D.hold : 0;
      const at = stationWork(station, day, this.host.seed, felled);
      this.workAt.x = at.x;
      this.workAt.z = at.z;
    }
    this.workUntil = this.now + (how === 'carry' ? TASK_SECONDS.gather : how === 'rhythm' ? WORK_BEATS * D.beat : WORK_TAIL);
  }

  /**
   * Nightfall and dawn drop the task (DutyRunner.onClock); nightfall says so. So does the bell at dusk, of work left
   * behind for the evening: day 1 calls you to your room for it, and the card then sent you 70 m back out in the dark
   * (blind play, 2026-12-27, two of two). At the work, you may finish it through dusk.
   */
  onClock(e: ClockEvent): void {
    if (!this.runner.run) return;
    if (e.type === 'phase' && e.phase === 'dusk' && (this.left || (this.host.calledOff?.() ?? false))) {
      this.drop();
      this.host.notify('The bell. The work can wait until tomorrow.');
      return;
    }
    this.runner.onClock(e);
    if (this.runner.run) return;
    this.drop();
    if (e.type === 'phase' && e.phase === 'night') this.host.notify('The work stops for the night. You can do it again tomorrow.');
  }

  /**
   * The beds as they stand, the task panel and the duty line, every drawn frame. A draw only reads: the day's duty and
   * repair are the last step's (a task runs only on a step, which works them out first).
   */
  draw(): void {
    this.beds.update(this.host.people.beds);
    const run = this.runner.run, flash = this.flash && this.now < this.flash.until ? this.flash.kind : null;
    this.host.panel.show(run ? taskPanel(run, this.now - this.startedAt, flash, { repair: this.repair.label }) : null);
    this.host.dutyLine(this.line());
    this.tellBoard();
  }

  /**
   * Tells the board its words (the beta's board: the day, today's TODO as the Today tab words it, the roster as the
   * Roster tab names it, tonight's cut stamped from 18:00) when they changed since it was last told, so its page repaints only then (G2). A frame with
   * nothing new to read makes nothing (BoardInputs), and a read that words the board the same (a log entry that changes
   * no line) tells nothing; someone waiting or in reserve is off the ten, so nothing new to read. Nothing is told before
   * the first step has worked the day out. Today's duty and a runner day are the HUD's and the mission board's, and
   * change nothing painted.
   */
  private tellBoard(): void {
    if (this.day === 0) return;
    const dev = this.host.dev(), idles = this.host.idles(), people = this.host.people;
    const now = absOf(this.day, this.last ? ctOf(this.last) : 0), dusk = now >= absOf(this.day, PHASE_START.dusk) && now < buildTime(this.day, 1);
    if (!this.boardFrom.changed(this.day, dusk, dev, idles, rosterOf(people))) return;
    const words = dutyBoardWords(this.day, paintedToday(dev, this.day, idles), paintedRoster(people, this.day, markedCut(dev, people, this.day, now)));
    if (this.told && sameLines(this.told.notice, words.notice) && sameLines(this.told.roster, words.roster)) return;
    this.told = words;
    this.host.boardWords(words);
  }

  /**
   * What the guide reads of the duties at `tp` (game/guide, for the HUD's Today card), for the player at `from`: today's
   * duty and whether it is known and done, a run day, the running task with where its places stand, and the station
   * with work for today's duty nearest `from`, with what E there begins. It only reads, as draw() does: the day's duty
   * and repair are the last step's.
   */
  guideView(tp: TimePoint, from: Pt): DutyGuideView {
    const day = tp.day, on = working(tp) && this.day === day;
    const duty = on ? this.duty : null, known = this.knownOn === day, done = this.doneOn === day;
    const run = this.runner.run;
    let start: DutyGuideView['start'] = null;
    if (duty && !run && known && !done) {
      const st = this.host.people, patient = lyingHurt(this.host.crowd.sim.poses);
      let best = Infinity;
      for (const id of START_STATIONS) {
        const task = taskAt(id, st, day, patient !== null);
        if (task === null || TASKS[task].duty !== duty) continue;
        const at = this.spot(id, tp), d = Math.hypot(at.x - from.x, at.z - from.z);
        if (d >= best) continue;
        best = d;
        start = { x: at.x, z: at.z, station: id, prompt: BEGIN[task]({ patient, repair: this.repair }) };
      }
      // Short of the logs the work needs, the card goes to the tree first (REFUSAL_HINT's way), while one stands.
      const need = start && TASKS[taskAt(start.station, st, day, patient !== null)!].needs.logs;
      if (need && st.stores.logs < need && taskAt(FELL_AT, st, day, false) === 'wood.fell') {
        const at = this.spot(FELL_AT, tp);
        start = { x: at.x, z: at.z, station: FELL_AT, prompt: `${BEGIN['wood.fell']({ patient, repair: this.repair })} (the repair needs ${need} logs)` };
      }
    }
    const task: GuideTask | null = run && {
      def: run.def, title: dutyLabel(run.def.duty, this.here), stepIndex: run.stepIndex, progress: run.progress, target: run.target,
      carrying: run.carrying, spot: (at) => this.spot(this.resolve(at), tp), repair: this.repair.label,
    };
    return {
      duty, label: duty && dutyLabel(duty, this.here), known, done, runDay: on && this.runsToday(day), task, start, board: BOARD_TARGET,
      free: this.freeView(tp),
    };
  }

  /**
   * What free time offers at `tp` (game/guide FreeView): the next meal still to eat today, someone hurt to bandage (when a
   * bandage can be made), and how many people met and about in the Yard have not been talked to today.
   */
  private freeView(tp: TimePoint): FreeView {
    const st = this.host.people, day = tp.day, ct = cycleSeconds(tp), poses = this.host.crowd.sim.poses;
    let meal: FreeView['meal'] = null;
    if (st.stores.meals >= 1 && st.fedFor !== day + 1) {
      for (const [from, to] of MEAL_TIMES) {
        if (ct > to) continue;
        const at = this.spot('serve', tp);
        meal = { in: Math.max(0, from - ct), x: at.x, z: at.z };
        break;
      }
    }
    const patient = lyingHurt(poses);
    let hurt: FreeView['hurt'] = null;
    if (patient !== null && taskAt('healerDoor', st, day, true) === 'heal.bandage') {
      const at = this.spot('healerDoor', tp);
      hurt = { name: nameOf(patient), x: at.x, z: at.z };
    }
    const got = st.today.day === day ? st.today.got : [];
    let untalked = 0;
    for (const p of poses) {
      if (!p.onStage || p.id === patient || !hasFlag(st, `met.${p.id}`) || got.includes(`talk.${p.id}`)) continue;
      const cell = worldToCell(p.x, p.z);
      if (cell >= 0 && isYard(cell)) untalked++;
    }
    return { meal, hurt, untalked };
  }

  dispose(): void {
    this.runner.abandon();
    this.host.panel.show(null);
    this.host.dutyLine(null);
    // Out of the scene first, so the scene's own disposal never meets the beds' freed buffers.
    this.beds.removeFromParent();
    this.beds.dispose();
  }

  /**
   * The duty on `day`, none on a day the player runs (runsToday), worked out once a day and told to the people
   * (TalkCtx.dutyToday), and the day's repair.
   */
  private dutyOn(day: number): DutyId | null {
    if (day !== this.day) {
      this.day = day;
      this.duty = this.runsToday(day) ? null : boardDuty(this.host.seed, day);
      this.repair = repairToday(this.host.seed, day);
      this.host.crowd.dutyNpc = this.duty ? DUTY_WITH[this.duty] : null;
    }
    return this.duty;
  }

  /** The repair on `day`. */
  private repairOn(day: number): Repair {
    this.dutyOn(day);
    return this.repair;
  }

  /** The HUD's duty line: once known that day, by day and dusk, `Duty: …` and then `Duty done`. */
  private line(): string | null {
    const tp = this.last;
    if (!tp || !working(tp) || !this.duty || this.day !== tp.day) return null;
    if (this.doneOn === tp.day) return 'Duty done';
    return this.knownOn === tp.day ? `Duty: ${dutyLabel(this.duty, this.here)}` : null;
  }

  /**
   * Whether `id` is in the base on the day worked out last (people/roster presence): a duty names its person only
   * then, so a person cut from the roster (a Husk now) is never named by the board, the HUD or the guide.
   */
  private readonly here: InBase = (id) => presence(rosterOf(this.host.people), id, Math.max(1, this.day)) !== 'out';

  /** Whether the player is more than DUTIES.leave m from every station of the task and every carry's way between two. */
  private away(run: TaskRun, f: StepFrame): boolean {
    const p = f.player, spot = (at: StepAt) => this.spot(this.resolve(at), f.tp);
    let nearest = toSegment(p, spot(run.def.start), spot(run.def.start));
    for (const s of run.def.steps) nearest = Math.min(nearest, toSegment(p, spot(s.from ?? s.at), spot(s.at)));
    if (nearest <= D.leave) return false;
    // A carry's way goes round the houses and the beds, not straight through them: on the way the footprints lead is on
    // the work too, there and from the task's start.
    const k = this.carryWays, felled = this.host.people.felled;
    if (k.run !== run || k.day !== f.tp.day || k.felled !== felled) {
      const start = spot(run.def.start);
      const ways = run.def.steps.flatMap((s) => (s.from === undefined ? [] : [wayBetween(spot(s.from), spot(s.at)), wayBetween(start, spot(s.from))]));
      Object.assign(k, { run, day: f.tp.day, felled, ways });
    }
    return !k.ways.some((way) => onWay(p, way, 2 * D.leave));
  }

  /**
   * A count lights the panel and sounds the step's tool at `at`, its station (STEP_TOOLS), or thuds for a carry; a
   * step or the task done chimes too; a missed beat lights it red. A bandage done gets its patient up now (their
   * sickbed cut at this step's time). The task's toast tells of a live special its trust unlocked (specialNews).
   * `stepIndex` is the step that counted until the step result moves it on.
   */
  private heard(r: StepResult, run: TaskRun, tp: TimePoint, patient: NpcId | null, at: Pt): void {
    if (r === 'none') return;
    this.flash = { kind: r === 'miss' ? 'miss' : 'hit', until: this.now + FLASH };
    if (r !== 'miss') {
      const counted = r === 'beat' ? run.stepIndex : r === 'done' ? run.def.steps.length - 1 : run.stepIndex - 1;
      const tool = STEP_TOOLS[run.def.id][counted];
      if (tool) this.host.audio.tool(tool, at);
      else if (r === 'beat') this.host.audio.footstep(false, 0.8);
    }
    if (r === 'step' || r === 'done') this.host.audio.pickup();
    if (r !== 'done') return;
    const day = tp.day;
    if (patient !== null) this.host.crowd.sim.cut(patient, day, cycleSeconds(tp));
    // One toast: the work done, then any live special it unlocked (Tamsin's gossip, Ewan's sharp tools).
    this.host.notify([DONE[run.def.id]({ patient, repair: this.repairOn(day) }), ...specialNews(this.runner.trust)].join(' '));
    if (run.def.duty === this.duty && day === this.day) this.doneOn = this.knownOn = day;
    const npc = DUTY_WITH[run.def.duty], text = THANKS[run.def.id];
    if (npc !== null && text !== undefined && !this.host.heard?.has(text)) this.thanks = { npc, text, day, from: this.now + THANKS_AFTER };
    this.restUntil = this.now + REST;
  }

  /** Their word on the work done, once they are near: beside you a moment after it, else when you next pass them that day. */
  private thank(f: StepFrame): void {
    const t = this.thanks;
    if (t === null) return;
    if (t.day !== f.tp.day || f.tp.phase === 'night') {
      this.thanks = null;
      return;
    }
    if (this.now < t.from || this.host.journalOpen()) return;
    if (!this.host.crowd.sim.poses.some((p) => p.id === t.npc && p.onStage && Math.hypot(p.x - f.player.x, p.z - f.player.z) <= THANKS_NEAR)) return;
    this.thanks = null;
    this.host.heard?.add(t.text);
    this.host.notify(t.text);
  }

  /** Drops the running task, consuming nothing. */
  private drop(): void {
    this.runner.abandon();
    this.restUntil = this.now + REST;
    this.workUntil = 0; // and your body stops working with it
  }

  /** Where the task's next press is: a carry's pick-up until it is carried, else the step's own station. */
  private stationNow(run: TaskRun): StationId {
    const s = run.def.steps[run.stepIndex];
    return this.resolve(s.gesture === 'carry' && !run.carrying ? s.from! : s.at);
  }

  /** What E does at the task's station now: the step's own words, or setting down what is carried. */
  private taskTarget(run: TaskRun): Interaction {
    const s = run.def.steps[run.stepIndex];
    if (s.gesture === 'carry' && run.carrying) return { kind: 'task', prompt: 'Put it down', verb: 'Put down' };
    return { kind: 'task', prompt: s.prompt, verb: s.verb };
  }

  /** A step's place as a station: `bed` is the bed the running task began at. */
  private resolve(at: StepAt): StationId {
    return at === 'bed' ? BEDS[this.bed - 1] : at;
  }

  private spot(id: StationId, tp: TimePoint): Pt {
    return stationSpot(id, tp.day, this.host.seed, this.host.people.felled);
  }
}

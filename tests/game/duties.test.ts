import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { clockJumped, type TimePoint } from '../../src/core/clock';
import { DutySystem, STEP_TOOLS, STEP_WORK, THANKS, WORK_BEATS, WORK_TAIL, type DutyHost } from '../../src/game/duties';
import type { InputFrame } from '../../src/game/input';
import type { Interaction } from '../../src/game/interact';
import { newPlayer } from '../../src/game/player';
import type { StepFrame } from '../../src/game/system';
import { npcDef, type NpcId } from '../../src/people/cast';
import { FELL_ORDER, boardDuty, repairToday, stationSpot, stationWork, type StationId } from '../../src/people/duties';
import { DUTY_BOARD_FACE, RUNNER_BOARD, dutyBoardWords, type DutyBoardWords } from '../../src/people/dutyBoard';
import { ROSTER_START, UNNAMED_ACTORS, arrive, dropFromRoster, fillUnnamed, rosterOf } from '../../src/people/roster';
import { placeSpot } from '../../src/people/places';
import { cycleSeconds, type NpcPose } from '../../src/people/routine';
import { SPECIALS, hasFlag, livePeople, newPeople, setFlag } from '../../src/people/state';
import { TASKS, type TaskId } from '../../src/people/tasks';
import { wayBetween } from '../../src/people/walkGraph';
import { TASK_SECONDS, TASK_STROKES, strokeSeconds, strokeTime } from '../../src/people/work';
import { appendEntry, entryAt, newDev } from '../../src/story/devlog';
import { TODO_EXTRA, TODO_LINES } from '../../src/story/script/s18';
import type { TaskPanelState } from '../../src/ui/taskHud';

const D = CONFIG.DUTIES;
const DT = 0.1;
const keys = (o: Partial<InputFrame> = {}): InputFrame => ({
  forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, interact: false, useHeld: false, lantern: false, journal: false,
  pause: false, pen: false, ...o,
});
const spot = (id: StationId, day = 1, felled = 0) => stationSpot(id, day, 1, felled);

/** A DutySystem on a run of seed 1 at day `day`, played the way Game plays it: anchors, the target, use, then step. */
function rig(day = 1, poses: NpcPose[] = []) {
  const people = livePeople(newPeople()); // field1 ripe, field2 sown, field3 tilled, field4 bare
  const toasts: string[] = [];
  /** The Today line of each mission board the duty board opened (DutyHost.openBoard). */
  const boards: string[] = [];
  const panels: (TaskPanelState | null)[] = [];
  let line: string | null = null;
  const cuts: [NpcId, number, number][] = [];
  const tools: [string, { x: number; z: number }][] = [];
  /** Each step made in code the duties asked for: at a run, and its volume. */
  const footsteps: [boolean, number | undefined][] = [];
  const crowd = { sim: { poses, cut: (id: NpcId, d: number, at: number) => void cuts.push([id, d, at]) }, dutyNpc: null as NpcId | null };
  const scene = new THREE.Group();
  let journal = false;
  /** The words the board was told to paint (DutyHost.boardWords). */
  const painted: DutyBoardWords[] = [];
  /** The run's dev log and No Response's restarts, which the painted board reads. */
  const dev = newDev();
  let idles = 0;
  const host: DutyHost = {
    seed: 1, scene, people, crowd, panel: { show: (s) => void panels.push(s) },
    dutyLine: (text) => void (line = text), notify: (text) => void toasts.push(text), openBoard: (today) => void boards.push(today), audio: {
      footstep: (sprint, volume) => void footsteps.push([sprint, volume]), pickup: () => {}, tool: (kind, p) => void tools.push([kind, { x: p.x, z: p.z }]),
    },
    journalOpen: () => journal,
    boardWords: (w) => void painted.push(w),
    dev: () => dev, idles: () => idles,
  };
  const sys = new DutySystem(host);
  const player = newPlayer(0);
  let tp: TimePoint = { day, phase: 'day', t: 100 };
  const stand = (id: StationId, dx = 0, dz = 0) => {
    const s = spot(id);
    player.x = s.x + dx;
    player.z = s.z + dz;
  };
  /**
   * One frame of DT s, the clock moving with it (plus `skip` s more: a jump). `aim` picks the target as findInteraction
   * would from this frame's anchors: a kind (the duty anchor at `at`), another system's target, or nothing.
   */
  const frame = (input: Partial<InputFrame> = {}, aim: Interaction['kind'] | Interaction | null = 'task', at?: StationId, skip = 0): StepFrame => {
    const from = tp;
    tp = { ...tp, t: tp.t + DT + skip };
    const anchors = sys.anchors(tp);
    const target = aim === null || typeof aim === 'object' ? aim
      : anchors.find((a) => a.target.kind === aim && (at === undefined || (a.target.kind === 'duty' && a.target.station === at)))?.target ?? null;
    const f: StepFrame = { dt: DT, tp, jumped: clockJumped(from, tp, DT), input: keys(input), player, target };
    if (target && f.input.interact) sys.use(target, f);
    sys.step(f);
    sys.draw();
    return f;
  };
  /** Presses E on the next beat of the running task, and the frames up to it; 'none' is a frame between beats. */
  const beat = () => {
    for (let i = 1; i < Math.round(D.beat / DT); i++) frame();
    frame({ interact: true });
  };
  /**
   * Works the running task the way a patient player would, at each step's station its gesture, until `until` says
   * stop or the task is over; the frame that ends it is the last.
   */
  const work = (until: () => boolean = () => false) => {
    const go = (input: Partial<InputFrame> = {}) => void (sys.runner.run && frame(input));
    for (let n = 0; n < 3000 && sys.runner.run && !until(); n++) {
      const run = sys.runner.run, s = run.def.steps[run.stepIndex];
      const at = s.gesture === 'carry' && !run.carrying ? s.from! : s.at;
      if (at !== 'bed') {
        const p = stationSpot(at, tp.day, 1, people.felled);
        player.x = p.x;
        player.z = p.z;
      }
      if (s.gesture === 'hold') {
        for (let i = 0; i < Math.ceil(D.hold / DT) + 1; i++) go({ useHeld: true });
        go();
      } else if (s.gesture === 'rhythm') {
        for (let i = 1; i < Math.round(D.beat / DT); i++) go();
        go({ interact: true });
      } else {
        go({ interact: true });
        go();
      }
    }
  };
  /** Opens (true) or closes the journal, as the player's J would. */
  const setJournal = (open: boolean) => void (journal = open);
  /** Moves the clock to day `d` (by day, at t 100), as a night's turning over would. */
  const setDay = (d: number) => void (tp = { day: d, phase: 'day', t: 100 });
  /** No Response restarted the day `n` times in all. */
  const setIdles = (n: number) => void (idles = n);
  return { host, painted, dev, setIdles, setDay, sys, people, toasts, boards, panels, crowd, cuts, tools, footsteps, scene, player, stand, frame, beat, work, setJournal, line: () => line, tp: () => tp };
}

describe('DutySystem (game/duties)', () => {
  test('nothing is told before the first step', () => {
    const r = rig(1);
    r.sys.draw();
    expect(r.painted).toEqual([]);
  });

  test("the board is told the beta's board, once a day, and again only when its words change", () => {
    const r = rig(1);
    for (let i = 0; i < 5; i++) r.frame({}, null);
    expect(r.painted).toHaveLength(1);
    expect(r.painted[0]).toEqual(dutyBoardWords(1, TODO_LINES[1], ['Rook', 'Mara', 'Pell', 'Kit', 'Hollis', 'Lio', 'Tamsin', 'Sol', 'Dace', 'Tove']));
    r.setDay(2);
    r.frame({}, null);
    expect(r.painted).toHaveLength(2);
    expect(r.painted[1].notice).toEqual(['Day 2.', TODO_LINES[2][0], TODO_LINES[3][0]]);
  });

  test("day 1's painted words name no cut character: not Bram, Juno, Ewan, Fen or any of the nine in _cut/", () => {
    const r = rig(1);
    r.frame({}, null);
    const w = r.painted[0], text = [...w.notice, ...w.roster, ...w.standing.flat()].join('\n');
    const cut = UNNAMED_ACTORS.filter((id) => !ROSTER_START.includes(id));
    expect(cut).toEqual(expect.arrayContaining(['bram', 'juno', 'ewan', 'fen']));
    for (const id of cut) expect(text, id).not.toMatch(new RegExp(`\\b${id}\\b`, 'i'));
    expect(text).not.toMatch(/Farming|Herding|Duties/);
  });

  test("a cut at the build repaints the roster, and the next day's board shows the unnamed in the slot, stamped", () => {
    const r = rig(3);
    r.frame({}, null);
    expect(r.painted).toHaveLength(1);
    expect(r.painted[0].roster[3]).toBe('Kit');
    dropFromRoster(r.people, 'kit', 3, 'rule'); // P5 at the 21:00 build
    r.frame({}, null);
    expect(r.painted).toHaveLength(2);
    expect(r.painted[1].roster[3]).toBe('CUT · day 3');
    expect(r.painted[1].roster.join(' ')).not.toContain('Kit');
    r.setDay(4);
    fillUnnamed(rosterOf(r.people), 4); // dawn: the unnamed character comes up the lift
    r.frame({}, null);
    expect(r.painted).toHaveLength(3);
    expect(r.painted[2].notice).toEqual(['Day 4.', ...TODO_LINES[4]]);
    expect(r.painted[2].roster[3]).toBe('Unnamed, CUT · day 3');
    for (let i = 0; i < 5; i++) r.frame({}, null);
    expect(r.painted).toHaveLength(3); // nothing new: nothing painted
  });

  test("today's TODO repaints when a line is added, and a log entry or a wait that words nothing new paints nothing", () => {
    const r = rig(3);
    r.frame({}, null);
    appendEntry(r.dev, entryAt(r.dev, r.tp(), 'journal')); // read, worded the same
    r.frame({}, null);
    arrive(rosterOf(r.people), 'bram', 3); // the roster is full: Bram waits, off the ten
    r.frame({}, null);
    expect(r.painted).toHaveLength(1);
    r.setIdles(3); // the third No Response puts "Get up." up
    r.frame({}, null);
    expect(r.painted).toHaveLength(2);
    expect(r.painted[1].notice).toEqual(['Day 3.', TODO_LINES[2][1], TODO_EXTRA.getup]);
  });

  // Main's E opened the board's papers with a toast; in the beta E opens the mission board (beta stage 04), which wins.
  test("E at the board opens the mission board on today's duty line, with no toast, and paints nothing new", () => {
    const r = rig(1);
    r.frame({}, null);
    const told = r.painted.length;
    r.frame({ interact: true }, { kind: 'board' });
    expect(r.boards).toEqual(['Today: Farming with Sol.']);
    expect(r.toasts).toEqual([]);
    r.frame({}, null);
    expect(r.painted).toHaveLength(told); // knowing the duty changes nothing painted
  });

  test('a duty names only someone in the base: its person cut from the roster, the board, the HUD and the guide name the work alone', () => {
    const r = rig(1);
    dropFromRoster(r.people, 'sol', 1, 'rule'); // Sol, cut at a build: a Husk now
    r.stand('board');
    r.frame({ interact: true }, 'board');
    expect(r.boards).toEqual(['Today: Farming.']);
    expect(r.line()).toBe('Duty: Farming');
    expect(r.sys.guideView(r.tp(), r.player).label).toBe('Farming');
    // The person who has the duty is still the one told (they are not in the base to hear it).
    expect(r.crowd.dutyNpc).toBe('sol');
  });

  test('over the days the board, the HUD and the guide name only the ten, and never give woodcutting or herding', () => {
    const ten = new Set(ROSTER_START.map((id) => npcDef(id).name));
    const named = (text: string) => / with (\w+)\.?$/.exec(text)?.[1];
    for (let day = 1; day <= 30; day++) {
      const r = rig(day);
      r.stand('board');
      r.frame({ interact: true }, 'board');
      const [board] = r.boards, line = r.line()!, label = r.sys.guideView(r.tp(), r.player).label!;
      expect(board, `day ${day}`).toMatch(/^Today: (Farming with Sol|Cooking with Tamsin|Healing with Mara|Building with Hollis)\.$/);
      for (const text of [board, line, label]) expect(ten.has(named(text) ?? ''), `day ${day}: ${text}`).toBe(true);
      expect(ROSTER_START).toContain(r.crowd.dutyNpc);
    }
  });

  test("a runner day's mission board says to run; the painted board is the beta's all the same", () => {
    const r = rig(1);
    r.sys.runsToday = (d) => d === 1;
    r.frame({}, null);
    r.frame({ interact: true }, { kind: 'board' });
    expect(r.painted).toHaveLength(1);
    expect(r.painted[0].notice).toEqual(['Day 1.', ...TODO_LINES[1]]);
    expect(r.boards).toEqual([RUNNER_BOARD]);
  });

  test('the journal opened mid-task: the task waits, kept, with nothing offered or counted, and goes on once it closes', () => {
    const r = rig(1);
    r.stand('bed4');
    r.frame({ interact: true }, 'duty', 'bed4'); // field 4 is bare: till it
    const run = r.sys.runner.run!;
    expect(run.def.id).toBe('farm.till');
    r.beat();
    expect(run.progress).toBe(1);
    const toasts = r.toasts.length;
    r.setJournal(true);
    // Open, it offers nothing to aim at, the task's own target and the board too, so no press reaches the task.
    expect(r.sys.anchors(r.tp())).toEqual([]);
    for (let i = 0; i < 4; i++) r.beat();
    expect(r.sys.runner.run).toBe(run); // kept: not dropped, not told
    expect(run.progress).toBe(1); // and nothing counted
    expect(r.toasts).toHaveLength(toasts);
    expect(r.panels.at(-1)).not.toBeNull(); // its panel stays up
    // Closed, the next beats count again, and the task is done.
    r.setJournal(false);
    expect(r.sys.anchors(r.tp()).some((a) => a.target.kind === 'task')).toBe(true);
    r.beat();
    expect(run.progress).toBe(2);
    r.work();
    expect(r.sys.runner.run).toBeNull();
    expect(r.people.beds[3].stage).toBe('tilled');
  });

  test("the board says today's duty; the HUD reads Duty: …, then Duty done; Sol near earns his trust", () => {
    const sol = (x: number, z: number): NpcPose => ({ id: 'sol', x, z, yaw: 0, gait: 'still', speed: 0, activity: 'work', place: 'fields', onStage: true });
    const bed4 = spot('bed4');
    const r = rig(1, [sol(bed4.x + 6, bed4.z)]);
    r.stand('board');
    r.frame({}, null);
    expect(r.crowd.dutyNpc).toBe('sol'); // the people hear who today's duty is with (TalkCtx.dutyToday)
    expect(r.line()).toBeNull(); // nothing on the HUD until the board is read
    r.frame({ interact: true }, 'board');
    expect(r.boards).toEqual(['Today: Farming with Sol.']);
    expect(r.line()).toBe('Duty: Farming with Sol');
    // Field 4 is bare: till it, a press on every beat.
    r.stand('bed4');
    r.frame({ interact: true }, 'duty', 'bed4');
    const run = r.sys.runner.run!;
    expect(run.def.id).toBe('farm.till');
    const trust = r.people.trust.sol;
    for (let i = 0; i < run.target; i++) r.beat();
    expect(r.sys.runner.run).toBeNull();
    expect(r.people.beds[3].stage).toBe('tilled');
    expect(r.toasts.at(-1)).toBe('The field is dug.');
    expect(r.line()).toBe('Duty done');
    expect(r.people.trust.sol).toBe(trust + CONFIG.TRUST.duty);
    expect(hasFlag(r.people, 'duty.sol')).toBe(true);
    // Day 2: another of the four (never the day before's farming), never nothing.
    const two = rig(2);
    two.stand('board');
    two.frame({ interact: true }, 'board');
    expect(two.boards).toHaveLength(1);
    expect(two.boards[0]).toMatch(/^Today: (Cooking with Tamsin|Healing with Mara|Building with Hollis)\.$/);
    expect(two.crowd.dutyNpc).not.toBeNull();
  });

  test('on a runner day the duty board sends the player to the Chart House board, and the stations still offer work', () => {
    const r = rig(1);
    const asked: number[] = [];
    r.sys.runsToday = (d) => {
      asked.push(d);
      return d === 1;
    };
    r.stand('board');
    r.frame({ interact: true }, 'board');
    expect(asked).toContain(1);
    expect(r.boards).toEqual(['Wayfinders run. Your zone is on the Chart House board.']);
    expect(r.line()).toBeNull();
    expect(r.crowd.dutyNpc).toBeNull(); // nobody's duty is worked with the player today
    // The stations still offer work, and a task done still says so, but the HUD names no duty.
    r.stand('bed4');
    expect(r.sys.anchors(r.tp()).some((a) => a.target.kind === 'duty' && a.target.station === 'bed4')).toBe(true);
    r.frame({ interact: true }, 'duty', 'bed4');
    const run = r.sys.runner.run!;
    expect(run.def.id).toBe('farm.till');
    for (let i = 0; i < run.target; i++) r.beat();
    expect(r.sys.runner.run).toBeNull();
    expect(r.people.beds[3].stage).toBe('tilled');
    expect(r.toasts.at(-1)).toBe('The field is dug.');
    expect(r.line()).toBeNull();
    // By default nobody runs: the board says the day's duty.
    const plain = rig(1);
    plain.stand('board');
    plain.frame({ interact: true }, 'board');
    expect(plain.boards).toEqual(['Today: Farming with Sol.']);
    expect(plain.crowd.dutyNpc).toBe('sol');
  });

  test("the Today card's way to the board ends at its face, so wherever it says \"here\" close by, E reads it", () => {
    // The beta's play-test (2026-12-02): the card led to where people stand to read, 1.2 m out from the face; come at it
    // from the far side, \"duty board · here\" showed 2.4 m from the face, past the board's reach, and E did nothing.
    const r = rig(1);
    r.frame({}, null);
    const { board } = r.sys.guideView(r.tp(), r.player);
    expect(board).toEqual({ x: DUTY_BOARD_FACE.x, z: DUTY_BOARD_FACE.z });
    // Stood anywhere within a step of the card's target, facing it, the board is in reach.
    for (let a = 0; a < 8; a++) {
      const x = board.x + 1.3 * Math.sin((a * Math.PI) / 4), z = board.z - Math.abs(1.3 * Math.cos((a * Math.PI) / 4)) - 0.2;
      expect(Math.hypot(x - DUTY_BOARD_FACE.x, z - DUTY_BOARD_FACE.z)).toBeLessThanOrEqual(CONFIG.DUTIES.reach);
    }
  });

  test("Use on the duty board opens the mission board on today's line (stage 2, Task 9): the duty is known, and nothing is toasted", () => {
    const r = rig(1);
    r.stand('board');
    r.frame({ interact: true }, 'board');
    expect(r.boards).toEqual(['Today: Farming with Sol.']);
    expect(r.sys.guideView(r.tp(), r.player).known).toBe(true);
    expect(r.line()).toBe('Duty: Farming with Sol');
    expect(r.toasts).toEqual([]);
    // On a day the player runs: the runner board line, and still no toast.
    const run = rig(1);
    run.sys.runsToday = () => true;
    run.stand('board');
    run.frame({ interact: true }, 'board');
    expect(run.boards).toEqual(['Wayfinders run. Your zone is on the Chart House board.']);
    expect(run.toasts).toEqual([]);
  });

  test('E and a held Use count only on frames whose target is the task anchor', () => {
    const r = rig();
    r.stand('bed4');
    r.frame({ interact: true }, 'duty', 'bed4');
    const run = r.sys.runner.run!;
    // On the beat, but the target is someone else (another system's anchor won): nothing counts.
    for (let i = 1; i < Math.round(D.beat / DT); i++) r.frame();
    r.frame({ interact: true }, { kind: 'talk', npc: 'bram' });
    expect(run.progress).toBe(0);
    r.beat();
    expect(run.progress).toBe(1);
    // Field 1 is ripe: a hold counts only while the harvest is the target, held a full DUTIES.hold.
    const h = rig();
    h.stand('bed1');
    h.frame({ interact: true }, 'duty', 'bed1');
    const pick = h.sys.runner.run!;
    expect(pick.def.id).toBe('farm.harvest');
    h.frame({}, null); // let go of the press that started it
    for (let i = 0; i < 30; i++) h.frame({ useHeld: true }, null); // held a good while, aimed elsewhere
    expect(pick.progress).toBe(0);
    // E still down as the task comes back under the aim: the hold begins there, from nothing, with no letting go.
    for (let i = 0; i < Math.ceil(D.hold / DT) - 1; i++) h.frame({ useHeld: true });
    expect(pick.progress).toBe(0);
    h.frame({ useHeld: true });
    expect(pick.progress).toBe(1);
  });

  test('one long press does the picking: the press that starts the task, held on, picks the whole crop with no letting go', () => {
    const r = rig();
    r.stand('bed1');
    r.frame({ interact: true, useHeld: true }, 'duty', 'bed1'); // E (or the Use finger) goes down and stays down
    const pick = r.sys.runner.run!;
    expect(pick.def.id).toBe('farm.harvest');
    const picks = pick.target;
    expect(picks).toBe(TASKS['farm.harvest'].steps[0].count);
    // The first pick: the opening grace, then one full hold.
    for (let i = 0; i < Math.ceil((CONFIG.TALK.openGrace + D.hold) / DT) - 2; i++) r.frame({ useHeld: true });
    expect(pick.progress).toBe(0);
    for (let i = 0; i < 4; i++) r.frame({ useHeld: true });
    expect(pick.progress).toBe(1);
    expect(r.tools).toHaveLength(1); // each pick sounds its tool as it lands
    // And on, E never let go, to the last pick: the step is done in the time the picks and the rests between them take.
    let frames = Math.ceil((CONFIG.TALK.openGrace + D.hold) / DT) + 2;
    for (; frames < 2000 && pick.stepIndex === 0; frames++) r.frame({ useHeld: true });
    expect(pick.stepIndex).toBe(1);
    expect(r.tools).toHaveLength(picks);
    const seconds = CONFIG.TALK.openGrace + picks * D.hold + (picks - 1) * D.holdRest;
    expect(Math.abs(frames * DT - seconds)).toBeLessThanOrEqual(3 * DT);
    // The carry after it takes its own press: E still down takes nothing up.
    for (let i = 0; i < 40; i++) r.frame({ useHeld: true });
    expect([pick.stepIndex, pick.progress, pick.carrying]).toEqual([1, 0, false]);
    expect(r.sys.runner.run).toBe(pick);
  });

  test('a hold whose target flickers off the task for a frame starts that pick over, and E still down takes it up again', () => {
    const r = rig();
    r.stand('bed1');
    r.frame({ interact: true }, 'duty', 'bed1');
    const pick = r.sys.runner.run!;
    for (let i = 0; i < Math.ceil(CONFIG.TALK.openGrace / DT); i++) r.frame({}); // past the opening grace, E up
    for (let i = 0; i < Math.ceil(D.hold / DT); i++) r.frame({ useHeld: true });
    expect(pick.progress).toBe(1);
    // Held on: the rest, then half of the next pick...
    for (let i = 0; i < Math.round((D.holdRest + D.hold / 2) / DT); i++) r.frame({ useHeld: true });
    expect(pick.progress).toBe(1);
    r.frame({ useHeld: true }, null); // ...the target lost for one frame (turned away, someone stepped in), E still down
    for (let i = 0; i < Math.ceil(D.hold / DT) - 1; i++) r.frame({ useHeld: true });
    expect(pick.progress).toBe(1); // the part held before the flicker is lost
    r.frame({ useHeld: true });
    expect(pick.progress).toBe(2); // and no letting go was asked
  });

  test("the task anchor stands at the step's station, priority 2, and names what E does there", () => {
    const r = rig();
    r.stand('bed3');
    r.frame({ interact: true }, 'duty', 'bed3'); // field 3 is tilled: plant it, which first fetches the seed
    expect(r.sys.runner.run!.def.id).toBe('farm.plant');
    const anchor = () => r.sys.anchors(r.tp()).filter((a) => a.target.kind === 'task');
    const store = spot('store');
    expect(anchor()).toEqual([{ x: store.x, z: store.z, reach: D.reach, priority: 2, target: { kind: 'task', prompt: 'Fetch the seed from the store', verb: 'Fetch seed' }, walled: true, around: true }]);
    // While a task runs no other bed offers work: a stray press never swaps tasks.
    expect(r.sys.anchors(r.tp()).some((a) => a.target.kind === 'duty')).toBe(false);
    r.stand('store');
    for (let i = 0; i < 4; i++) r.frame();
    r.frame({ interact: true });
    expect(r.sys.runner.run!.carrying).toBe(true);
    const bed = spot('bed3');
    expect(anchor()).toEqual([{ x: bed.x, z: bed.z, reach: D.reach, priority: 2, target: { kind: 'task', prompt: 'Put it down', verb: 'Put down' }, walled: true, around: true }]);
    // The panel follows: the task, the step, and what it asks now.
    expect(r.panels.at(-1)).toMatchObject({ title: 'Planting a field', step: 'Step 1 of 3', prompt: 'Carry it to the field', count: '0 / 1' });
  });

  test("on the way the footprints lead from the task to its load, and while the card itself calls you off, no word of walking away", () => {
    const r = rig(), warned = (): number => r.toasts.filter((t) => t === 'The work is waiting. Go back to it.').length;
    r.stand('bed3');
    r.frame({ interact: true }, 'duty', 'bed3');
    const way = wayBetween(spot('bed3'), spot('store'))!;
    for (let i = 1; i < way.length; i++) {
      for (const k of [0.25, 0.5, 0.75, 1]) {
        Object.assign(r.player, { x: way[i - 1].x + (way[i].x - way[i - 1].x) * k, z: way[i - 1].z + (way[i].z - way[i - 1].z) * k });
        r.frame({}, null);
      }
    }
    expect(warned()).toBe(0);
    r.host.calledOff = () => true;
    r.stand('bed3', 100, 0);
    for (let t = 0; t < D.wait + 2; t += DT) r.frame({}, null);
    expect(warned()).toBe(0);
    expect(r.sys.runner.run).not.toBeNull();
    r.host.calledOff = () => false;
    r.frame({}, null);
    expect(warned()).toBe(1);
  });

  test("the long way round between a load and its place is still the work, and so is the way back to it, however far", () => {
    const r = rig(), warned = (): number => r.toasts.filter((t) => t === 'The work is waiting. Go back to it.').length;
    r.stand('bed3');
    r.frame({ interact: true }, 'duty', 'bed3');
    // Beside the straight way, more than DUTIES.leave off it: round the other side of a house or the pen.
    const a = spot('bed3'), b = spot('store'), len = Math.hypot(b.x - a.x, b.z - a.z), side = D.leave + 3;
    Object.assign(r.player, { x: (a.x + b.x) / 2 - ((b.z - a.z) / len) * side, z: (a.z + b.z) / 2 + ((b.x - a.x) / len) * side });
    r.frame({}, null);
    expect(warned()).toBe(0);
    // Far off (day 1's bell called them to their room), and then back toward it at a walk: said once, and not given up.
    r.stand('store', 160, 0);
    for (let t = 0; t < D.wait + 8; t += DT) {
      r.player.x -= CONFIG.PLAYER.walk * DT;
      r.frame({}, null);
    }
    expect(warned()).toBe(1);
    expect(r.sys.runner.run).not.toBeNull();
    r.stand('store', 160, 0);
    for (let t = 0; t < D.wait + 2 && r.sys.runner.run; t += DT) r.frame({}, null); // standing there is not coming back
    expect(r.sys.runner.run).toBeNull();
  });

  test('the bell at dusk ends work left behind, in kind words; work you stand at goes on into the dusk', () => {
    const begin = (): ReturnType<typeof rig> => {
      const r = rig();
      r.stand('bed4');
      r.frame({ interact: true }, 'duty', 'bed4');
      return r;
    };
    const dusk = { type: 'phase', phase: 'dusk', day: 1 } as const, word = 'The bell. The work can wait until tomorrow.';
    const at = begin();
    at.frame();
    at.sys.onClock(dusk);
    expect(at.sys.runner.run).not.toBeNull();
    expect(at.toasts).not.toContain(word);
    const off = begin();
    off.stand('bed4', D.leave + 1, 0);
    off.frame({}, null);
    off.sys.onClock(dusk);
    expect(off.sys.runner.run).toBeNull();
    expect(off.toasts.at(-1)).toBe(word);
    const called = begin(); // day 1: the card called you to your room, which can stand on a carry's way
    called.frame();
    called.host.calledOff = () => true;
    called.sys.onClock(dusk);
    expect([called.sys.runner.run, called.toasts.at(-1)]).toEqual([null, word]);
  });

  test('walking away, a clock jump or nightfall drops the task, consuming nothing; a carry may cross the base', () => {
    const r = rig();
    const seeds = r.people.stores.seeds;
    r.stand('bed4');
    r.frame({ interact: true }, 'duty', 'bed4');
    r.stand('bed4', D.leave - 1, 0);
    r.frame();
    expect(r.sys.runner.run).not.toBeNull(); // within DUTIES.leave of its station: still at it
    // Further off the work waits, and says so once; back in time, it goes on, with the whole wait again.
    const leave = (secs: number): void => {
      r.stand('bed4', D.leave + 1, 0);
      for (let s = 0; s < secs; s += DT) r.frame({}, null);
    };
    leave(D.wait - 1);
    expect(r.sys.runner.run).not.toBeNull();
    expect(r.toasts.filter((t) => t === 'The work is waiting. Go back to it.')).toHaveLength(1);
    r.stand('bed4', D.leave - 1, 0);
    r.frame();
    leave(D.wait - 1);
    expect(r.sys.runner.run).not.toBeNull();
    leave(2);
    expect(r.sys.runner.run).toBeNull();
    expect(r.toasts.at(-1)).toBe('You walked away from the work.');
    // A jump of the clock (sleep, a debug key: no clock event) drops it too, silently.
    r.stand('bed4');
    for (let i = 0; i < 12; i++) r.frame();
    r.frame({ interact: true }, 'duty', 'bed4');
    expect(r.sys.runner.run).not.toBeNull();
    r.frame({}, 'task', undefined, 0.5); // half a second off: time running, not a jump
    expect(r.sys.runner.run).not.toBeNull();
    r.frame({}, 'task', undefined, 5);
    expect(r.sys.runner.run).toBeNull();
    // Nightfall, through onClock.
    for (let i = 0; i < 12; i++) r.frame();
    r.frame({ interact: true }, 'duty', 'bed4');
    r.sys.onClock({ type: 'phase', phase: 'night', day: 1 });
    expect(r.sys.runner.run).toBeNull();
    expect(r.toasts.at(-1)).toBe('The work stops for the night. You can do it again tomorrow.');
    expect(r.sys.anchors({ day: 1, phase: 'night', t: 5 })).toEqual([]); // and nothing offers work until morning
    expect(r.people.beds[3].stage).toBe('bare');
    // Planting field 3 fetches seed from the store, across the base: half way there is not walking away.
    r.stand('bed3');
    for (let i = 0; i < 12; i++) r.frame();
    r.frame({ interact: true }, 'duty', 'bed3');
    const a = spot('store'), b = spot('bed3');
    r.player.x = (a.x + b.x) / 2;
    r.player.z = (a.z + b.z) / 2;
    expect(Math.hypot(a.x - r.player.x, a.z - r.player.z)).toBeGreaterThan(D.leave);
    r.frame();
    expect(r.sys.runner.run?.def.id).toBe('farm.plant');
    expect(r.people.stores.seeds).toBe(seeds);
  });

  test("Ewan's sharp tools cut every count to 0.75 while special.ewan is set", () => {
    const r = rig();
    setFlag(r.people, 'special.ewan', 1);
    r.stand('bed4');
    r.frame({ interact: true }, 'duty', 'bed4');
    expect(D.sharpTools).toBe(0.75);
    expect(r.sys.runner.run!.target).toBe(Math.round(TASKS['farm.till'].steps[0].count * 0.75));
  });
});

describe('the other five duties in the base (Task 11)', () => {
  const lying = (id: NpcId): NpcPose => ({ ...placeSpot('healer', 1), id, gait: 'still', speed: 0, activity: 'hurt', place: 'healer', onStage: true });
  const startAt = (r: ReturnType<typeof rig>, id: StationId) => r.sys.anchors(r.tp()).find((a) => a.target.kind === 'duty' && a.target.station === id);

  test("each duty's task starts at its own station, saying what it is; the healer's door only while someone lies hurt", () => {
    const r = rig(2, [lying('bram')]);
    r.frame({}, null);
    const label = repairToday(1, 2).label;
    const want: [StationId, string][] = [
      ['fellTree', 'Fell the tree'], ['resin', 'Tap the tree for resin'], ['hearth', 'Cook a meal'], ['herbBed', 'Gather herbs'],
      ['healerDoor', 'Bandage Bram'], ['workbench', `Mend ${label}`], ['penFeed', 'Feed the goats'], ['penFence', 'Mend the pen fence'],
    ];
    for (const [id, prompt] of want) {
      const a = startAt(r, id);
      expect(a, id).toBeDefined();
      expect(a!.target).toEqual({ kind: 'duty', station: id, prompt });
      expect({ x: a!.x, z: a!.z, priority: a!.priority }).toEqual({ ...spot(id, 2), priority: 0 });
    }
    // Nobody hurt (or the hurt one still on their way there): no bandaging.
    const well = rig(2, [{ ...lying('bram'), gait: 'walk' }]);
    well.frame({}, null);
    expect(startAt(well, 'healerDoor')).toBeUndefined();
    expect(startAt(well, 'hearth')).toBeDefined();
  });

  test("Juno remembered: the healer's tasks start at 0.75 of their counts, with Ewan's sharp tools 0.5625", () => {
    const first = (flags: string[]) => {
      const r = rig(2, [lying('bram')]);
      for (const f of flags) setFlag(r.people, f, 1);
      r.stand('healerDoor');
      r.frame({ interact: true }, 'duty', 'healerDoor');
      expect(r.sys.runner.run!.def.id).toBe('heal.bandage');
      return r.sys.runner.run!.target;
    };
    expect(TASKS['heal.bandage'].steps[0].count).toBe(32);
    expect(first([])).toBe(32);
    expect(first(['m.memjuno'])).toBe(24);
    expect(first(['m.memjuno', 'special.ewan'])).toBe(18);
  });

  test('the one the work is with has a word for it: once a game, a moment after, beside you or when you next pass them', () => {
    const word = THANKS['build.repair']!, at = stationSpot('workbench', 2, 1, 0);
    const hollis = (x: number, z: number): NpcPose => ({ ...lying('hollis'), x, z, activity: 'work' });
    const mend = (r: ReturnType<typeof rig>) => {
      r.stand('workbench');
      r.frame({ interact: true }, 'duty', 'workbench');
      r.work();
      expect(r.sys.runner.run).toBeNull();
    };
    const wait = (r: ReturnType<typeof rig>, s: number) => { for (let i = 0; i < s / DT; i++) r.frame({}, null); };
    const heard = new Set<string>(), r = rig(2, [hollis(at.x + 60, at.z)]);
    r.host.heard = heard;
    mend(r);
    wait(r, 6);
    expect(r.toasts).not.toContain(word); // out of earshot: it waits
    Object.assign(r.crowd.sim.poses[0], { x: r.player.x + 3, z: r.player.z });
    wait(r, 1);
    expect(r.toasts.filter((t) => t === word)).toHaveLength(1);
    expect(heard.has(word)).toBe(true);
    // The next day's repair, in the same game: not a word of it again.
    r.setDay(3);
    r.frame({}, null);
    mend(r);
    wait(r, 6);
    expect(r.toasts.filter((t) => t === word)).toHaveLength(1);
    // Never over the work's own toast.
    const now = rig(2, [hollis(at.x, at.z)]);
    mend(now);
    Object.assign(now.crowd.sim.poses[0], { x: now.player.x + 1, z: now.player.z });
    wait(now, 2);
    expect(now.toasts).not.toContain(word);
    wait(now, 3);
    expect(now.toasts).toContain(word);
  });

  test('felling a tree: logs in, one more felled (base life draws its stump), and the next tree offered', () => {
    const r = rig(2);
    r.frame({}, null);
    const logs = r.people.stores.logs;
    r.stand('fellTree');
    r.frame({ interact: true }, 'duty', 'fellTree');
    expect(r.sys.runner.run!.def.id).toBe('wood.fell');
    r.work();
    expect(r.sys.runner.run).toBeNull();
    expect(r.toasts.at(-1)).toBe('The tree is down.');
    expect(r.people.felled).toBe(1);
    expect(r.people.stores.logs).toBe(logs + 4);
    for (let i = 0; i < 12; i++) r.frame({}, null); // past the rest after a task
    const next = startAt(r, 'fellTree')!;
    expect({ x: next.x, z: next.z }).toEqual(spot('fellTree', 2, 1));
    expect(FELL_ORDER.length).toBeGreaterThan(1);
  });

  test('bandaging gets the hurt one up (a cut, now) with duty trust for Mara and for them; a patient who leaves ends it', () => {
    const r = rig(2, [lying('bram')]);
    const mara = r.people.trust.mara, bram = r.people.trust.bram, juno = r.people.trust.juno;
    r.stand('healerDoor');
    r.frame({ interact: true }, 'duty', 'healerDoor');
    expect(r.sys.runner.run!.def.id).toBe('heal.bandage');
    r.work();
    expect(r.sys.runner.run).toBeNull();
    expect(r.toasts.at(-1)).toBe('Bram is bandaged.');
    expect(r.cuts).toEqual([['bram', 2, cycleSeconds(r.tp())]]);
    expect(r.people.trust.mara).toBe(mara + CONFIG.TRUST.duty); // the clinic is Mara's (beta spec §7.8)
    expect(r.people.trust.bram).toBe(bram + CONFIG.TRUST.duty);
    expect(r.people.trust.juno).toBe(juno); // the old healer, cut before the test
    // Started, and then they get up and go (supper): the bandage stops, consuming nothing.
    const poses = [lying('fen')];
    const s = rig(2, poses);
    const herbs = s.people.stores.herbs;
    s.stand('healerDoor');
    s.frame({ interact: true }, 'duty', 'healerDoor');
    expect(s.sys.runner.run).not.toBeNull();
    poses[0] = { ...poses[0], activity: 'eat', gait: 'walk' };
    s.frame();
    expect(s.sys.runner.run).toBeNull();
    expect(s.toasts.at(-1)).toBe('Fen got up and went.');
    expect(s.people.stores.herbs).toBe(herbs);
    expect(s.cuts).toEqual([]);
  });

  test('the rhythm beat still calls footstep(false, 0.8)', () => {
    // A counted beat of a step with no tool of its own (STEP_TOOLS null: the bandage's Bind) is the step made in code, at
    // 0.8, and stays so with the recorded steps in (spec line 228): never a recorded step, never on a ground.
    expect(STEP_TOOLS['heal.bandage'][1]).toBeNull();
    const r = rig(2, [lying('bram')]);
    r.stand('healerDoor');
    r.frame({ interact: true }, 'duty', 'healerDoor');
    expect(r.sys.runner.run!.def.id).toBe('heal.bandage');
    r.work();
    expect(r.toasts.at(-1)).toBe('Bram is bandaged.');
    expect(r.footsteps.length).toBeGreaterThan(0);
    expect(r.footsteps.every(([sprint, volume]) => sprint === false && volume === 0.8)).toBe(true);
  });

  test("a live special a task unlocks is told with the task's toast; a hook's unlocks without a word", () => {
    // Tamsin's gossip: a cook duty beside her, at her level already, unlocks it (it needs a duty: ruling P2-R43).
    const hearth = spot('hearth');
    const tamsin: NpcPose = { id: 'tamsin', x: hearth.x + 1, z: hearth.z, yaw: 0, gait: 'still', speed: 0, activity: 'work', place: 'cookhouse', onStage: true };
    const r = rig(2, [tamsin]);
    r.people.trust.tamsin = CONFIG.TRUST.levels[0];
    r.stand('hearth');
    r.frame({ interact: true }, 'duty', 'hearth');
    expect(r.sys.runner.run!.def.id).toBe('cook.meal');
    r.work();
    expect(r.sys.runner.run).toBeNull();
    expect(hasFlag(r.people, 'special.tamsin')).toBe(true);
    expect(r.toasts.at(-1)).toBe(`The meal is cooked. ${SPECIALS.tamsin!.label}`);
    // A second meal that day: the meal, and no word of a special unlocked already.
    for (let i = 0; i < 12; i++) r.frame({}, null);
    r.stand('hearth');
    r.frame({ interact: true }, 'duty', 'hearth');
    r.work();
    expect(r.toasts.at(-1)).toBe('The meal is cooked.');
    // Bandaging Kit unlocks her late list, a hook: not a word of it.
    const k = rig(2, [lying('kit')]);
    k.people.trust.kit = CONFIG.TRUST.levels[SPECIALS.kit!.level - 1];
    k.stand('healerDoor');
    k.frame({ interact: true }, 'duty', 'healerDoor');
    k.work();
    expect(k.sys.runner.run).toBeNull();
    expect(hasFlag(k.people, 'special.kit')).toBe(true);
    expect(k.toasts.at(-1)).toBe('Kit is bandaged.');
    // Bandaging Ewan unlocks his sharp tools, which are live: told.
    const b = rig(2, [lying('ewan')]);
    b.people.trust.ewan = CONFIG.TRUST.levels[SPECIALS.ewan!.level - 1];
    b.stand('healerDoor');
    b.frame({ interact: true }, 'duty', 'healerDoor');
    b.work();
    expect(b.sys.runner.run).toBeNull();
    expect(hasFlag(b.people, 'special.ewan')).toBe(true);
    expect(b.toasts.at(-1)).toBe(`Ewan is bandaged. ${SPECIALS.ewan!.label}`);
  });

  test("a repair refused for want of logs says where logs come from, and starts nothing", () => {
    // The beta's play-test (2026-12-02): stacking had taken the base's logs, and the builder's day was a bare refusal.
    const r = rig(2);
    r.people.stores.logs = 1;
    r.stand('workbench');
    r.frame({ interact: true }, 'duty', 'workbench');
    expect(r.sys.runner.run).toBeNull();
    expect(r.toasts.at(-1)).toBe('Not enough logs. Fell a tree at the woods first.');
    expect(startAt(r, 'fellTree')).toBeDefined();
  });

  test("on a builder's day short of logs the Today card sends you to fell a tree, and back to the workbench once there are logs", () => {
    // The beta's play-test (2026-12-02): the card kept pointing at a workbench that refused to start.
    const day = Array.from({ length: 40 }, (_, i) => i + 1).find((d) => boardDuty(1, d) === 'builder')!;
    expect(day, 'a builder day for seed 1').toBeDefined();
    const r = rig(day);
    r.stand('board');
    r.frame({ interact: true }, 'board');
    r.people.stores.logs = 1;
    r.stand('workbench');
    r.frame({}, null);
    const short = r.sys.guideView(r.tp(), r.player).start;
    expect(short).toMatchObject({ station: 'fellTree', prompt: 'Fell the tree (the repair needs 2 logs)' });
    r.people.stores.logs = 2;
    r.frame({}, null);
    expect(r.sys.guideView(r.tp(), r.player).start).toMatchObject({ station: 'workbench', prompt: `Mend ${repairToday(1, day).label}` });
  });

  test("the repair is the day's: the panel names where it goes, and once mended it is not offered again that day", () => {
    const r = rig(2);
    const { label } = repairToday(1, 2);
    r.stand('workbench');
    r.frame({ interact: true }, 'duty', 'workbench');
    expect(r.sys.runner.run!.def.id).toBe('build.repair');
    // Through the wood and the sawing to the carry: the panel says where the planks go.
    r.work(() => r.sys.runner.run!.stepIndex === 2 && r.sys.runner.run!.carrying);
    expect(r.panels.at(-1)).toMatchObject({ title: 'Making a repair', prompt: `Carry it to ${label}` });
    r.work();
    expect(r.toasts.at(-1)).toBe(`${label[0].toUpperCase()}${label.slice(1)} is mended.`);
    for (let i = 0; i < 12; i++) r.frame({}, null);
    expect(startAt(r, 'workbench')).toBeUndefined();
    expect(startAt(r, 'hearth')).toBeDefined();
  });

  test("the player's beats and holds sound the step's tool where it is worked; a carry or a miss sounds none", () => {
    const r = rig(2);
    r.frame({}, null);
    r.stand('bed4');
    r.frame({ interact: true }, 'duty', 'bed4');
    expect(r.sys.runner.run!.def.id).toBe('farm.till');
    expect(r.tools).toEqual([]); // the starting press is no beat
    for (let i = 0; i < 3; i++) r.beat();
    const bed = spot('bed4', 2);
    expect(r.tools).toEqual([['till', bed], ['till', bed], ['till', bed]]);
    for (let i = 0; i < 3; i++) r.frame();
    r.frame({ interact: true }); // half a beat off: a miss
    expect(r.panels.at(-1)!.flash).toBe('miss');
    expect(r.tools).toHaveLength(3);
    r.sys.runner.abandon();

    const w = rig(2);
    w.frame({}, null);
    w.stand('fellTree');
    w.frame({ interact: true }, 'duty', 'fellTree');
    expect(w.sys.runner.run!.def.id).toBe('wood.fell');
    w.frame(); // let go of the starting press
    for (let i = 0; i < Math.ceil(D.hold / DT) + 1; i++) w.frame({ useHeld: true });
    expect(w.tools).toEqual([['chop', spot('fellTree', 2)]]);
  });

  test('a draw writes no shared state: the people hear the day\'s duty from a step', () => {
    const r = rig(1);
    r.sys.draw();
    expect(r.crowd.dutyNpc).toBeNull();
    r.frame({}, null);
    expect(r.crowd.dutyNpc).toBe('sol');
    r.crowd.dutyNpc = null;
    r.sys.draw();
    expect(r.crowd.dutyNpc).toBeNull();
  });
});

describe('STEP_TOOLS follows TASKS', () => {
  const ids = Object.keys(TASKS) as TaskId[];
  test('every task has one tool entry per step, and a carry step has none', () => {
    expect(Object.keys(STEP_TOOLS).sort()).toEqual([...ids].sort());
    for (const id of ids) {
      const steps = TASKS[id].steps;
      expect(STEP_TOOLS[id].length, id).toBe(steps.length);
      steps.forEach((s, i) => { if (s.gesture === 'carry') expect(STEP_TOOLS[id][i], `${id} step ${i}`).toBeNull(); });
    }
  });
});

describe('your own work, as your body shows it in third person (STEP_WORK, working, workTime, workSpot)', () => {
  const ids = Object.keys(TASKS) as TaskId[];
  const frames = (seconds: number): number => Math.round(seconds / DT);

  test('STEP_WORK follows TASKS: a motion to every step, gather for a carry and for nothing else', () => {
    expect(Object.keys(STEP_WORK).sort()).toEqual([...ids].sort());
    for (const id of ids) {
      const steps = TASKS[id].steps;
      expect(STEP_WORK[id].length, id).toBe(steps.length);
      steps.forEach((s, i) => expect(STEP_WORK[id][i] === 'gather', `${id} step ${i}`).toBe(s.gesture === 'carry'));
    }
    // The same work is the same motion wherever it is done: every hammering, chopping and digging with the hoe the
    // headed tool struck down in both hands (R14), every sowing, watering and picking the hands at the soil.
    expect(STEP_WORK['build.repair'][3]).toBe('pound');
    expect(STEP_WORK['herd.mend'][2]).toBe('pound');
    expect(STEP_WORK['wood.fell'][0]).toBe('pound');
    expect(STEP_WORK['farm.till'][0]).toBe('pound');
    expect(STEP_WORK['heal.herbs'][0]).toBe('tend');
  });

  test('a rhythm: from the first press your body works to the task\'s own beats, a stroke landing on every one, turned to the thing worked at; it stops two beats after the last press', () => {
    const r = rig();
    r.stand('bed4');
    expect(r.sys.working).toBeNull();
    r.frame({ interact: true }, 'duty', 'bed4'); // the press that begins the task is not work
    expect(r.sys.runner.run!.def.id).toBe('farm.till');
    expect(r.sys.working).toBeNull();
    for (let i = 1; i < frames(D.beat); i++) r.frame();
    expect(r.sys.working).toBeNull(); // nor is standing there
    r.frame({ interact: true }); // on the first beat
    expect(r.sys.working).toBe('pound'); // the hoe, swung standing (R14)
    expect(r.sys.workSpot).toEqual(stationWork('bed4', 1, 1, 0));
    expect(r.sys.workSpot).toBe(r.sys.workSpot);
    // On each beat a landing (the hoe's blade in the ground), and between two beats the round evenly on, pressed or not.
    expect(r.sys.workTime).toBeCloseTo(strokeTime('pound', 1), 6);
    for (let beat = 2; beat <= 5; beat++) {
      for (let i = 1; i < frames(D.beat); i++) {
        r.frame();
        expect(r.sys.workTime).toBeCloseTo(strokeTime('pound', beat - 1 + i / frames(D.beat)), 6);
      }
      r.frame({ interact: beat !== 3 }); // the third is let pass: one beat missed does not stop the work
      expect(r.sys.working, `beat ${beat}`).toBe('pound');
      expect(r.sys.workTime, `beat ${beat}`).toBeCloseTo(strokeTime('pound', beat), 6);
      // A landing: pound lands once a round, its `first` s in.
      expect(r.sys.workTime, `beat ${beat} lands`).toBeCloseTo(TASK_STROKES.pound.first, 6);
    }
    // No more presses: it goes on WORK_BEATS beats from the last (to a frame), and stops.
    for (let i = 1; i < frames(WORK_BEATS * D.beat); i++) {
      r.frame();
      expect(r.sys.working, `frame ${i} after`).toBe('pound');
    }
    r.frame();
    r.frame();
    expect(r.sys.working).toBeNull();
    // A press off the beat (half way between two) is a miss, and a swing all the same.
    r.frame();
    r.frame();
    r.frame({ interact: true });
    expect(r.panels.at(-1)!.flash).toBe('miss');
    expect(r.sys.working).toBe('pound');
  });

  test('a hold: the stroke rises as it is held and lands as its count does; between holds it rests landed, and let go early it comes back down', () => {
    const r = rig();
    const tree = spot('fellTree');
    r.player.x = tree.x;
    r.player.z = tree.z;
    r.frame({ interact: true }, 'duty', 'fellTree');
    expect(r.sys.runner.run!.def.id).toBe('wood.fell');
    for (let i = 0; i < 4; i++) r.frame(); // past the opening grace, nothing held
    expect(r.sys.working).toBeNull();
    const P = TASK_STROKES.pound, round = P.to - P.from;
    // Held: seen from the first frame of the hold, the round going on from a landing as the hold fills.
    const n = frames(D.hold);
    for (let i = 1; i < n; i++) {
      r.frame({ useHeld: true });
      expect(r.sys.working).toBe('pound');
      expect(r.sys.workTime, `held frame ${i}`).toBeCloseTo(strokeTime('pound', i / n), 6);
    }
    expect(r.sys.workSpot).toEqual(stationWork('fellTree', 1, 1, 0));
    r.frame({ useHeld: true }); // the count
    expect(r.sys.runner.run!.progress).toBe(1);
    expect(r.sys.workTime).toBeCloseTo(P.first, 6); // landed, with the chop's sound
    expect(r.tools.at(-1)![0]).toBe('chop');
    // Still held after the count (the next needs a fresh hold), and let go: it rests landed.
    r.frame({ useHeld: true });
    r.frame();
    expect(r.sys.workTime).toBeCloseTo(P.first, 6);
    // A hold let go half way: the stroke comes back down at twice the pace it rose, with no jump, to the landing it left.
    for (let i = 1; i <= n / 2; i++) r.frame({ useHeld: true });
    const top = r.sys.workTime;
    expect(top).toBeCloseTo(strokeTime('pound', 1.5), 6);
    const back: number[] = [];
    for (let i = 0; i < 3; i++) {
      r.frame();
      back.push(r.sys.workTime);
    }
    const went = (a: number, b: number): number => ((a - b + round) % round);
    expect(went(top, back[0])).toBeCloseTo((2 * DT / D.hold) * round, 6);
    expect(went(back[0], back[1])).toBeCloseTo((2 * DT / D.hold) * round, 6);
    expect(back[2]).toBeCloseTo(P.first, 6);
    // It goes on WORK_TAIL after the last hold, then stops.
    for (let i = 3; i < frames(WORK_TAIL) - 1; i++) r.frame();
    expect(r.sys.working).toBe('pound');
    r.frame();
    r.frame();
    expect(r.sys.working).toBeNull();
  });

  test('a carry is one go of gather from each press, and taps keep the strokes going at the motion\'s own pace', () => {
    const r = rig();
    r.stand('bed3'); // tilled: plant it, seed from the store first
    r.frame({ interact: true }, 'duty', 'bed3');
    expect(r.sys.runner.run!.def.id).toBe('farm.plant');
    r.stand('store');
    for (let i = 0; i < 4; i++) r.frame();
    expect(r.sys.working).toBeNull();
    r.frame({ interact: true }); // taken up
    expect(r.sys.runner.run!.carrying).toBe(true);
    expect(r.sys.working).toBe('gather');
    expect(r.sys.workTime).toBeCloseTo(0, 9);
    expect(r.sys.workSpot).toEqual(stationWork('store', 1, 1, 0));
    r.frame();
    r.frame();
    expect(r.sys.workTime).toBeCloseTo(2 * DT, 9);
    // Set down at the bed: one go again, from its start, turned to the bed now.
    r.stand('bed3');
    r.frame({ interact: true });
    expect(r.sys.runner.run!.stepIndex).toBe(1);
    expect(r.sys.working).toBe('gather');
    expect(r.sys.workTime).toBeCloseTo(0, 9);
    expect(r.sys.workSpot).toEqual(stationWork('bed3', 1, 1, 0));
    // Left to itself it is one whole go, then nothing.
    for (let i = 1; i < frames(TASK_SECONDS.gather) - 1; i++) r.frame();
    expect(r.sys.working).toBe('gather');
    expect(r.sys.workTime).toBeCloseTo(TASK_SECONDS.gather - 2 * DT, 6);
    r.frame();
    r.frame();
    expect(r.sys.working).toBeNull();
    // Sowing, tap by tap: the first tap lands a stroke, and they go on at tend's own pace while the taps come.
    r.frame({ interact: true });
    expect(r.sys.working).toBe('tend');
    expect(r.sys.workTime).toBeCloseTo(0, 9);
    for (let i = 1; i <= 6; i++) {
      r.frame({ interact: i % 2 === 0 });
      expect(r.sys.workTime, `tap frame ${i}`).toBeCloseTo(strokeTime('tend', (i * DT) / strokeSeconds('tend')), 6);
    }
    for (let i = 1; i < frames(WORK_TAIL) - 1; i++) r.frame();
    expect(r.sys.working).toBe('tend');
    for (let i = 0; i < 3; i++) r.frame();
    expect(r.sys.working).toBeNull();
  });

  test('nothing is shown of a press that is not the task\'s, and a task dropped stops your body at once', () => {
    const r = rig();
    r.stand('bed4');
    r.frame({ interact: true }, 'duty', 'bed4');
    for (let i = 1; i < frames(D.beat); i++) r.frame();
    r.frame({ interact: true }, null); // E with another target in view: not the task's press
    expect(r.sys.working).toBeNull();
    for (let i = 1; i < frames(D.beat); i++) r.frame();
    r.frame({ interact: true });
    expect(r.sys.working).toBe('pound');
    // Walked away for good: dropped, and the work with it.
    r.player.x += D.leave + 5;
    for (let s = 0; s < D.wait + 1; s += DT) r.frame({}, null);
    expect(r.sys.runner.run).toBeNull();
    expect(r.sys.working).toBeNull();
  });

  test('every task, worked through: your body shows each step\'s own motion at its own station\'s thing', () => {
    // (Not a bed's task that carries to the bed: the rig's patient player is not walked to a bed.)
    for (const station of ['bed1', 'bed4', 'fellTree', 'resin', 'herbBed', 'penFence', 'penFeed', 'hearth', 'workbench'] as const) {
      const r = rig();
      const at = spot(station);
      r.player.x = at.x;
      r.player.z = at.z;
      r.frame({ interact: true }, 'duty', station);
      const run = r.sys.runner.run!;
      expect(run, station).not.toBeNull();
      const seen = new Set<string>();
      r.work(() => {
        const w = r.sys.working;
        if (w !== null) {
          // What is shown is always some step's motion of this task, and its thing one of the task's stations'.
          expect(STEP_WORK[run.def.id], `${run.def.id}: ${w}`).toContain(w);
          expect(Number.isFinite(r.sys.workTime) && r.sys.workTime >= 0).toBe(true);
          seen.add(w);
        }
        return false;
      });
      expect([...seen].sort(), run.def.id).toEqual([...new Set(STEP_WORK[run.def.id])].sort());
    }
  });
});

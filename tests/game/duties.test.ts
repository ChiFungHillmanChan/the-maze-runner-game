import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { clockJumped, type TimePoint } from '../../src/core/clock';
import { DutySystem, STEP_TOOLS, type DutyHost } from '../../src/game/duties';
import type { InputFrame } from '../../src/game/input';
import type { Interaction } from '../../src/game/interact';
import { newPlayer } from '../../src/game/player';
import type { StepFrame } from '../../src/game/system';
import type { NpcId } from '../../src/people/cast';
import { FELL_ORDER, repairToday, stationSpot, type StationId } from '../../src/people/duties';
import { placeSpot } from '../../src/people/places';
import { cycleSeconds, type NpcPose } from '../../src/people/routine';
import { SPECIALS, hasFlag, livePeople, newPeople, setFlag } from '../../src/people/state';
import { TASKS, type TaskId } from '../../src/people/tasks';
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
  const crowd = { sim: { poses, cut: (id: NpcId, d: number, at: number) => void cuts.push([id, d, at]) }, dutyNpc: null as NpcId | null };
  const scene = new THREE.Group();
  let journal = false;
  const host: DutyHost = {
    seed: 1, scene, people, crowd, panel: { show: (s) => void panels.push(s) },
    dutyLine: (text) => void (line = text), notify: (text) => void toasts.push(text), openBoard: (today) => void boards.push(today), audio: {
      footstep: () => {}, pickup: () => {}, tool: (kind, p) => void tools.push([kind, { x: p.x, z: p.z }]),
    },
    journalOpen: () => journal,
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
  return { sys, people, toasts, boards, panels, crowd, cuts, tools, scene, player, stand, frame, beat, work, setJournal, line: () => line, tp: () => tp };
}

describe('DutySystem (game/duties)', () => {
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

  test("the board says today's duty; the HUD reads Duty: …, then Duty done; Bram near earns his trust", () => {
    const bram = (x: number, z: number): NpcPose => ({ id: 'bram', x, z, yaw: 0, gait: 'still', activity: 'work', place: 'fields', onStage: true });
    const bed4 = spot('bed4');
    const r = rig(1, [bram(bed4.x + 6, bed4.z)]);
    r.stand('board');
    r.frame({}, null);
    expect(r.crowd.dutyNpc).toBe('bram'); // the people hear who today's duty is with (TalkCtx.dutyToday)
    expect(r.line()).toBeNull(); // nothing on the HUD until the board is read
    r.frame({ interact: true }, 'board');
    expect(r.boards).toEqual(['Today: Farming with Bram.']);
    expect(r.line()).toBe('Duty: Farming with Bram');
    // Field 4 is bare: till it, a press on every beat.
    r.stand('bed4');
    r.frame({ interact: true }, 'duty', 'bed4');
    const run = r.sys.runner.run!;
    expect(run.def.id).toBe('farm.till');
    const trust = r.people.trust.bram;
    for (let i = 0; i < run.target; i++) r.beat();
    expect(r.sys.runner.run).toBeNull();
    expect(r.people.beds[3].stage).toBe('tilled');
    expect(r.toasts.at(-1)).toBe('The field is dug.');
    expect(r.line()).toBe('Duty done');
    expect(r.people.trust.bram).toBe(trust + CONFIG.TRUST.duty);
    expect(hasFlag(r.people, 'duty.bram')).toBe(true);
    // Day 2 has no farmer (Bram fells on even days): another of the six, never nothing.
    const two = rig(2);
    two.stand('board');
    two.frame({ interact: true }, 'board');
    expect(two.boards).toHaveLength(1);
    expect(two.boards[0]).toMatch(/^Today: (Woodcutting with Bram|Cooking with Tamsin|Healing with Juno|Building with Ewan|Herding with Fen)\.$/);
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
    expect(plain.boards).toEqual(['Today: Farming with Bram.']);
    expect(plain.crowd.dutyNpc).toBe('bram');
  });

  test("Use on the duty board opens the mission board on today's line (stage 2, Task 9): the duty is known, and nothing is toasted", () => {
    const r = rig(1);
    r.stand('board');
    r.frame({ interact: true }, 'board');
    expect(r.boards).toEqual(['Today: Farming with Bram.']);
    expect(r.sys.guideView(r.tp(), r.player).known).toBe(true);
    expect(r.line()).toBe('Duty: Farming with Bram');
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
    for (let i = 0; i < 12; i++) h.frame({ useHeld: true }, null);
    expect(pick.progress).toBe(0);
    h.frame({}); // held while aimed elsewhere, it counts only once let go and held afresh on the task
    for (let i = 0; i < Math.ceil(D.hold / DT); i++) h.frame({ useHeld: true });
    expect(pick.progress).toBe(1);
  });

  test('the press that starts a task, held on, never counts: a pick needs a release and a fresh hold', () => {
    const holdFor = Math.ceil((CONFIG.TALK.openGrace + D.hold) / DT) + 5;
    const r = rig();
    r.stand('bed1');
    r.frame({ interact: true, useHeld: true }, 'duty', 'bed1'); // E (or the Use finger) goes down and stays down
    const pick = r.sys.runner.run!;
    expect(pick.def.id).toBe('farm.harvest');
    for (let i = 0; i < holdFor; i++) r.frame({ useHeld: true });
    expect(pick.progress).toBe(0);
    r.frame({}); // let go
    for (let i = 0; i < Math.ceil(D.hold / DT); i++) r.frame({ useHeld: true });
    expect(pick.progress).toBe(1);
  });

  test('a hold whose target flickers off the task for a frame stops there: held on, nothing counts until a release', () => {
    const r = rig();
    r.stand('bed1');
    r.frame({ interact: true }, 'duty', 'bed1');
    const pick = r.sys.runner.run!;
    for (let i = 0; i < Math.ceil(CONFIG.TALK.openGrace / DT); i++) r.frame({}); // past the opening grace, E up
    for (let i = 0; i < Math.ceil(D.hold / DT); i++) r.frame({ useHeld: true });
    expect(pick.progress).toBe(1);
    r.frame({}); // a fresh hold, part way...
    for (let i = 0; i < 4; i++) r.frame({ useHeld: true });
    r.frame({ useHeld: true }, null); // ...the target lost for one frame (turned away, someone stepped in), E still down
    for (let i = 0; i < 3 * Math.ceil(D.hold / DT); i++) r.frame({ useHeld: true });
    expect(pick.progress).toBe(1);
    r.frame({});
    for (let i = 0; i < Math.ceil(D.hold / DT); i++) r.frame({ useHeld: true });
    expect(pick.progress).toBe(2);
  });

  test("the task anchor stands at the step's station, priority 2, and names what E does there", () => {
    const r = rig();
    r.stand('bed3');
    r.frame({ interact: true }, 'duty', 'bed3'); // field 3 is tilled: plant it, which first fetches the seed
    expect(r.sys.runner.run!.def.id).toBe('farm.plant');
    const anchor = () => r.sys.anchors(r.tp()).filter((a) => a.target.kind === 'task');
    const store = spot('store');
    expect(anchor()).toEqual([{ x: store.x, z: store.z, reach: D.reach, priority: 2, target: { kind: 'task', prompt: 'Fetch the seed from the store', verb: 'Fetch seed' } }]);
    // While a task runs no other bed offers work: a stray press never swaps tasks.
    expect(r.sys.anchors(r.tp()).some((a) => a.target.kind === 'duty')).toBe(false);
    r.stand('store');
    for (let i = 0; i < 4; i++) r.frame();
    r.frame({ interact: true });
    expect(r.sys.runner.run!.carrying).toBe(true);
    const bed = spot('bed3');
    expect(anchor()).toEqual([{ x: bed.x, z: bed.z, reach: D.reach, priority: 2, target: { kind: 'task', prompt: 'Put it down', verb: 'Put down' } }]);
    // The panel follows: the task, the step, and what it asks now.
    expect(r.panels.at(-1)).toMatchObject({ title: 'Planting a field', step: 'Step 1 of 3', prompt: 'Carry it to the field', count: '0 / 1' });
  });

  test('walking away, a clock jump or nightfall drops the task, consuming nothing; a carry may cross the base', () => {
    const r = rig();
    const seeds = r.people.stores.seeds;
    r.stand('bed4');
    r.frame({ interact: true }, 'duty', 'bed4');
    r.stand('bed4', D.leave - 1, 0);
    r.frame();
    expect(r.sys.runner.run).not.toBeNull(); // within DUTIES.leave of its station: still at it
    r.stand('bed4', D.leave + 1, 0);
    r.frame();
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
  const lying = (id: NpcId): NpcPose => ({ ...placeSpot('healer', 1), id, gait: 'still', activity: 'hurt', place: 'healer', onStage: true });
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
    expect(TASKS['heal.bandage'].steps[0].count).toBe(100);
    expect(first([])).toBe(100);
    expect(first(['m.memjuno'])).toBe(75);
    expect(first(['m.memjuno', 'special.ewan'])).toBe(56);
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

  test('bandaging gets the hurt one up (a cut, now) with duty trust for Juno and for them; a patient who leaves ends it', () => {
    const r = rig(2, [lying('bram')]);
    const juno = r.people.trust.juno, bram = r.people.trust.bram;
    r.stand('healerDoor');
    r.frame({ interact: true }, 'duty', 'healerDoor');
    expect(r.sys.runner.run!.def.id).toBe('heal.bandage');
    r.work();
    expect(r.sys.runner.run).toBeNull();
    expect(r.toasts.at(-1)).toBe('Bram is bandaged.');
    expect(r.cuts).toEqual([['bram', 2, cycleSeconds(r.tp())]]);
    expect(r.people.trust.juno).toBe(juno + CONFIG.TRUST.duty);
    expect(r.people.trust.bram).toBe(bram + CONFIG.TRUST.duty);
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

  test("a live special a task unlocks is told with the task's toast; a hook's unlocks without a word", () => {
    // Tamsin's gossip: a cook duty beside her, at her level already, unlocks it (it needs a duty: ruling P2-R43).
    const hearth = spot('hearth');
    const tamsin: NpcPose = { id: 'tamsin', x: hearth.x + 1, z: hearth.z, yaw: 0, gait: 'still', activity: 'work', place: 'cookhouse', onStage: true };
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
    // Bandaging Ewan unlocks Juno's remedy, a hook, and Ewan's sharp tools, which are live: only his is told.
    const b = rig(2, [lying('ewan')]);
    b.people.trust.juno = CONFIG.TRUST.levels[SPECIALS.juno!.level - 1];
    b.people.trust.ewan = CONFIG.TRUST.levels[SPECIALS.ewan!.level - 1];
    b.stand('healerDoor');
    b.frame({ interact: true }, 'duty', 'healerDoor');
    b.work();
    expect(b.sys.runner.run).toBeNull();
    expect(hasFlag(b.people, 'special.juno') && hasFlag(b.people, 'special.ewan')).toBe(true);
    expect(b.toasts.at(-1)).toBe(`Ewan is bandaged. ${SPECIALS.ewan!.label}`);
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
    expect(r.crowd.dutyNpc).toBe('bram');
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

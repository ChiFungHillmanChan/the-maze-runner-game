import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { DutySystem, type DutyHost } from '../../src/game/duties';
import type { InputFrame } from '../../src/game/input';
import type { Interaction } from '../../src/game/interact';
import { newPlayer } from '../../src/game/player';
import type { StepFrame } from '../../src/game/system';
import type { NpcId } from '../../src/people/cast';
import { stationSpot, type StationId } from '../../src/people/duties';
import type { NpcPose } from '../../src/people/routine';
import { hasFlag, livePeople, newPeople, setFlag } from '../../src/people/state';
import { TASKS } from '../../src/people/tasks';
import type { TaskPanelState } from '../../src/ui/taskHud';

const D = CONFIG.DUTIES;
const DT = 0.1;
const keys = (o: Partial<InputFrame> = {}): InputFrame => ({
  forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, interact: false, useHeld: false, lantern: false, journal: false,
  pause: false, pen: false, ...o,
});
const spot = (id: StationId) => stationSpot(id, 1, 1, 0);

/** A DutySystem on a run of seed 1 at day `day`, played the way Game plays it: anchors, the target, use, then step. */
function rig(day = 1, poses: NpcPose[] = []) {
  const people = livePeople(newPeople()); // field1 ripe, field2 sown, field3 tilled, field4 bare
  const toasts: string[] = [];
  const panels: (TaskPanelState | null)[] = [];
  let line: string | null = null;
  const crowd = { sim: { poses }, dutyNpc: null as NpcId | null };
  const host: DutyHost = {
    seed: 1, scene: new THREE.Group(), people, crowd, timeScale: () => 1, panel: { show: (s) => void panels.push(s) },
    dutyLine: (text) => void (line = text), notify: (text) => void toasts.push(text), audio: { footstep: () => {}, pickup: () => {} },
    journalOpen: () => false,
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
    tp = { ...tp, t: tp.t + DT + skip };
    const anchors = sys.anchors(tp);
    const target = aim === null || typeof aim === 'object' ? aim
      : anchors.find((a) => a.target.kind === aim && (at === undefined || (a.target.kind === 'duty' && a.target.station === at)))?.target ?? null;
    const f: StepFrame = { dt: DT, tp, input: keys(input), player, target };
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
  return { sys, people, toasts, panels, crowd, player, stand, frame, beat, line: () => line, tp: () => tp };
}

describe('DutySystem (game/duties)', () => {
  test("the board says today's duty; the HUD reads Duty: …, then Duty done; Bram near earns his trust", () => {
    const bram = (x: number, z: number): NpcPose => ({ id: 'bram', x, z, yaw: 0, gait: 'still', activity: 'work', place: 'fields', onStage: true });
    const bed4 = spot('bed4');
    const r = rig(1, [bram(bed4.x + 6, bed4.z)]);
    r.stand('board');
    r.frame({}, null);
    expect(r.crowd.dutyNpc).toBe('bram'); // the people hear who today's duty is with (TalkCtx.dutyToday)
    expect(r.line()).toBeNull(); // nothing on the HUD until the board is read
    r.frame({ interact: true }, 'board');
    expect(r.toasts).toEqual(['Today: Farming with Bram.']);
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
    // Day 2 has no farmer (Bram fells on even days) and BOARD_DUTIES has no woodcutter yet: no duty, and no line.
    const two = rig(2);
    two.stand('board');
    two.frame({ interact: true }, 'board');
    expect(two.toasts).toEqual(['No duty today.']);
    expect(two.crowd.dutyNpc).toBeNull();
    expect(two.line()).toBeNull();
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
    expect(r.toasts.at(-1)).toBe('The work stops for the night.');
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

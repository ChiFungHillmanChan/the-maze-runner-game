import { describe, expect, test } from 'vitest';
import { BASE_PROPS, ROOM_WAKE } from '../../src/core/baseLayout';
import type { TimePoint } from '../../src/core/clock';
import { cellCenter } from '../../src/core/grid';
import type { HuskMode } from '../../src/core/husk';
import { tpAt } from '../../src/core/hours';
import { DOOR_R } from '../../src/core/sealed';
import { createWorld } from '../../src/core/world';
import { CHASE_ALARM, CHASE_HOME, CHASE_NOW, CHASE_OVER, CHASE_SEEN, GATES_OPEN, GATES_UNTIL } from '../../src/story/beats/loop';
import type { NpcId } from '../../src/people/cast';
import { newRoster, type RosterSave } from '../../src/people/roster';
import type { StepFrame } from '../../src/game/system';
import { BOARD_R, CENTRE_R, CHECK_SECS, STILL_SECS, TodoWatch, inRoom } from '../../src/game/todoWatch';
import { PHASE_START, appendEntry, buildTime, entryAt, newDev, absOf, type DevSave, type LogKind } from '../../src/story/devlog';

// Beta stage 04 (cast), task 7: the TODOs' detectors (game/todoWatch).

const WORLD = createWorld(3);

function rig() {
  const dev = newDev();
  const at = { tp: { day: 1, phase: 'day', t: 100 } as TimePoint };
  const logEvent = (kind: LogKind, subject?: string): void => void appendEntry(dev, entryAt(dev, at.tp, kind, subject));
  const roster: RosterSave = newRoster();
  const husks: { mode: HuskMode }[] = [];
  const away = new Set<NpcId>(['tove']);
  const words: string[] = [];
  const w = new TodoWatch({
    log: { dev, logEvent }, world: WORLD, roster: () => roster, absent: (id) => away.has(id), husks: () => husks, idles: () => 0,
    notify: (text) => void words.push(text),
  });
  const player = { x: ROOM_WAKE.x, z: ROOM_WAKE.z };
  /** One step at `tp` with the player at (x, z), `dt` seconds after the last. */
  const step = (tp: TimePoint, x = player.x, z = player.z, dt = 0.1, jumped = false): void => {
    at.tp = tp;
    player.x = x;
    player.z = z;
    w.step({ dt, tp, jumped, input: {} as StepFrame['input'], player: player as StepFrame['player'], target: null });
  };
  const todos = (): string[] => dev.log.filter((e) => e.kind === 'todo').map((e) => e.subject!);
  return { dev, w, step, todos, roster, husks, away, player, words };
}

const day = (d: number, t: number): TimePoint => ({ day: d, phase: 'day', t });
const talk = (dev: DevSave, d: number, id: NpcId): void => void appendEntry(dev, entryAt(dev, day(d, 50), 'talk', id));

describe('day 1', () => {
  test('the checklist counts unique people present and time to the bell, separate from the gate clock', () => {
    const r = rig();
    const noon = day(1, 300);
    r.step(noon);
    for (const id of ['rook', 'mara', 'mara', 'sol'] as const) talk(r.dev, 1, id);
    expect(r.w.checklist(noon)?.lines.map((l) => l.progress)).toEqual(['1 / 3', '5:00']);
    r.step(day(1, PHASE_START.dusk - 1));
    expect(r.w.checklist(day(1, PHASE_START.dusk - 1))?.lines[1].progress).toBe('0:01');
    const bell = { day: 1, phase: 'dusk', t: 0 } as const;
    r.step(bell);
    expect(r.w.checklist(bell)?.lines[1]).toMatchObject({ done: true, ticked: false });
    expect(r.w.checklist(bell)?.lines[1].expired).toBeFalsy();
    const outside = rig();
    outside.step(bell, 0, 6);
    expect(outside.w.checklist(bell)?.lines[1].expired).toBe(true);
  });

  test('Rook, Kit and Dace talked to: the first line, once', () => {
    const r = rig();
    for (const id of ['rook', 'mara', 'pell', 'kit', 'sol'] as const) talk(r.dev, 1, id);
    r.step(day(1, 100));
    expect(r.todos()).toEqual([]);
    talk(r.dev, 1, 'dace');
    r.step(day(1, 101));
    r.step(day(1, 102));
    expect(r.todos()).toEqual(['todo.1.a']);
  });

  test('in your room as 18:00 strikes: the second line; outside it, or a sleep past it, not', () => {
    const r = rig();
    r.step(day(1, PHASE_START.dusk - 1));
    r.step({ day: 1, phase: 'dusk', t: 0 });
    expect(r.todos()).toEqual(['todo.1.b']);
    expect(inRoom(ROOM_WAKE.x, ROOM_WAKE.z)).toBe(true);
    const out = rig();
    out.step(day(1, PHASE_START.dusk - 1), 0, 6);
    out.step({ day: 1, phase: 'dusk', t: 0 }, 0, 6);
    expect(out.todos()).toEqual([]);
  });
});

describe('day 2: the gate', () => {
  test('the gate line is marked by whoever opens the gate by hand: done(id) logs it once', () => {
    const r = rig();
    r.step(day(2, 10));
    r.w.done('todo.2.a');
    r.w.done('todo.2.a');
    expect(r.todos()).toEqual(['todo.2.a']);
  });
});

describe("day 3: the base's centre through the build", () => {
  test('centre progress counts only a valid hold and marks a broken one as expired', () => {
    const r = rig();
    const start = { day: 3, phase: 'night', t: 0 } as const;
    r.step(start, 1, 1);
    const middle = { ...start, t: 4 };
    r.step(middle, 1, 1);
    expect(r.w.checklist(middle)?.lines[0].progress).toBe('4 / 8');
    r.step({ ...middle, t: 5 }, 8, 8);
    expect(r.w.checklist({ ...middle, t: 5 })?.lines[0].expired).toBe(true);
  });

  test('standing still in the centre from before the 21:00 build until STILL_SECS after it', () => {
    const r = rig();
    const b = buildTime(3, 1) - absOf(3, 0);
    const night = (cs: number): TimePoint => ({ day: 3, phase: 'night', t: cs - PHASE_START.night });
    for (let cs = b - 2; cs <= b + STILL_SECS; cs += 0.5) r.step(night(cs), 1, 1, 0.5);
    expect(r.todos()).toEqual(['todo.2.b']);
    expect(Math.hypot(1, 1)).toBeLessThan(CENTRE_R);
    const late = rig();
    for (let cs = b + 1; cs <= b + STILL_SECS + 2; cs += 0.5) late.step(night(cs), 1, 1, 0.5); // came after the build
    expect(late.todos()).toEqual([]);
  });
});

describe('day 2: out at night, seen by a Husk, back', () => {
  test('out, a chase, back in the yard: done; back without a chase: not', () => {
    const r = rig();
    const out = cellCenter(WORLD.vaults[0].cell);
    const n = (t: number): TimePoint => ({ day: 2, phase: 'night', t });
    r.step(n(1), out.x, out.z);
    r.step(n(2), out.x, out.z);
    r.husks.push({ mode: 'chase' });
    r.step(n(3), out.x, out.z);
    const line = (t: number) => r.w.checklist(n(t))?.lines.find((l) => l.id === 'todo.3.a');
    expect(line(3)).toMatchObject({ progress: '2 / 3', hint: CHASE_SEEN });
    r.step(n(3.5), out.x, out.z);
    expect(r.words).toEqual([CHASE_ALARM]); // on screen the moment it sees you, once
    expect(line(GATES_UNTIL + 1)).toMatchObject({ progress: '2 / 3', hint: expect.stringContaining('before dawn') });
    r.husks.length = 0;
    r.step(n(4), 0, 4);
    r.step(n(5), 0, 4);
    expect(r.todos()).toEqual(['todo.3.a']);
    expect(r.words).toEqual([CHASE_ALARM, CHASE_HOME]);
    r.step(n(6), out.x, out.z); // out again with one after you, the test done: the night's own business
    r.husks.push({ mode: 'chase' });
    r.step(n(7), out.x, out.z);
    r.step(n(8), 0, 4);
    expect(r.words).toHaveLength(2);
    const calm = rig();
    calm.step(n(1), out.x, out.z);
    expect(calm.w.checklist(n(1))?.lines.find((l) => l.id === 'todo.3.a')).toMatchObject({ progress: '1 / 3', hint: CHASE_NOW }); // what to do, not only until when
    calm.step(n(2), 0, 4);
    expect(calm.todos()).toEqual([]);
    expect(calm.w.checklist({ day: 2, phase: 'dusk', t: 5 })?.lines.find((l) => l.id === 'todo.3.a')?.hint).toBe(GATES_OPEN);
    // 01:00, nobody seen, the player inside: over, said once, and off the card's work.
    calm.step(n(GATES_UNTIL + 1), 0, 4);
    calm.step(n(GATES_UNTIL + 2), 0, 4);
    expect(calm.words).toEqual([CHASE_OVER]);
    expect(calm.w.checklist(n(GATES_UNTIL + 2))?.lines.find((l) => l.id === 'todo.3.a')?.expired).toBe(true);
  });
});

describe('beta 15d: todo_fast on every route line', () => {
  const fast = (dev: DevSave): string[] => dev.log.filter((e) => e.kind === 'todo_fast').map((e) => e.subject!);

  test('day 2: out, seen and back with no stop on the way is todo_fast; a stop out there (hiding counts) is not', () => {
    const out = cellCenter(WORLD.vaults[0].cell);
    const n = (t: number): TimePoint => ({ day: 2, phase: 'night', t });
    const r = rig();
    r.step(n(1), out.x, out.z, 1);
    r.husks.push({ mode: 'chase' });
    r.step(n(2), out.x + 2, out.z, 1);
    r.step(n(3), 0, 4, 1);
    expect([r.todos(), fast(r.dev)]).toEqual([['todo.3.a'], ['todo.3.a']]);
    const hid = rig();
    hid.step(n(1), out.x, out.z, 1);
    for (let i = 0; i < 40; i++) hid.step(n(1.1 + i * 0.1), out.x, out.z, 0.1);
    hid.husks.push({ mode: 'chase' });
    hid.step(n(6), out.x + 2, out.z, 1);
    hid.step(n(7), 0, 4, 1);
    expect([hid.todos(), fast(hid.dev)]).toEqual([['todo.3.a'], []]);
  });

  test('day 7: from the base to the sealed door with no stop is todo_fast; standing in the base before is no stop', () => {
    const door = cellCenter(WORLD.base.sealed.outside);
    const r = rig();
    for (let i = 0; i < 60; i++) r.step(day(7, 100 + i * 0.1), 0, 4, 0.1);
    r.step(day(7, 200), door.x / 2, door.z / 2, 1);
    r.step(tpAt(7, '20:01'), door.x, door.z, 1);
    expect([r.todos(), fast(r.dev)]).toEqual([['todo.7.a'], ['todo.7.a']]);
    const slow = rig();
    slow.step(day(7, 100), 0, 4, 1);
    slow.step(day(7, 200), door.x / 2, door.z / 2, 1);
    for (let i = 0; i < 40; i++) slow.step(day(7, 201 + i * 0.1), door.x / 2, door.z / 2, 0.1);
    slow.step(tpAt(7, '20:01'), door.x, door.z, 1);
    expect([slow.todos(), fast(slow.dev)]).toEqual([['todo.7.a'], []]);
  });
});

describe('day 5: the outer vault and back', () => {
  const outer = () => WORLD.vaults.map((v) => cellCenter(v.cell)).sort((a, b) => Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z))[0];

  test('there and back without a stop: done and todo_fast; with a stop: done alone', () => {
    const r = rig();
    const v = outer();
    r.step(day(5, 10), 0, 4);
    r.step(day(5, 11), v.x / 2, v.z / 2, 1);
    r.step(day(5, 12), v.x, v.z, 1);
    r.step(day(5, 13), 0, 4, 1);
    expect(r.todos()).toEqual(['todo.5.a']);
    expect(r.dev.log.filter((e) => e.kind === 'todo_fast').map((e) => e.subject)).toEqual(['todo.5.a']);
    const slow = rig();
    slow.step(day(5, 10), 0, 4);
    for (let i = 0; i < 40; i++) slow.step(day(5, 11 + i * 0.1), v.x / 2, v.z / 2, 0.1);
    slow.step(day(5, 20), v.x, v.z, 1);
    slow.step(day(5, 21), 0, 4, 1);
    expect(slow.todos()).toEqual(['todo.5.a']);
    expect(slow.dev.log.some((e) => e.kind === 'todo_fast')).toBe(false);
  });
});

describe('days 6 and 7', () => {
  test("day 6: a cut on the board; a rule's cut is not", () => {
    const r = rig();
    r.roster.cuts.push({ id: 'kit', day: 5, how: 'rule' });
    r.step(day(6, 10));
    expect(r.todos()).toEqual([]);
    r.roster.cuts.push({ id: 'pell', day: 6, how: 'board' });
    r.step(day(6, 11));
    expect(r.todos()).toEqual(['todo.6.a']);
  });

  test('day 7: at the sealed door from 20:00, on its outer side or inside; not before, not metres off', () => {
    const { inside, outside } = WORLD.base.sealed;
    const door = cellCenter(outside);
    const at = (tp: TimePoint, x: number, z: number): string[] => {
      const r = rig();
      r.step(tp, x, z);
      return r.todos();
    };
    expect(at(tpAt(7, '19:59'), door.x, door.z)).toEqual([]);
    expect(at(tpAt(7, '20:00'), door.x, door.z)).toEqual(['todo.7.a']);
    expect(at(tpAt(7, '20:00'), door.x + DOOR_R + 1, door.z + DOOR_R + 1)).toEqual([]);
    expect(at(tpAt(7, '23:00'), cellCenter(inside).x, cellCenter(inside).z)).toEqual(['todo.7.a']);
    expect(at(tpAt(6, '23:00'), door.x, door.z)).toEqual([]);
  });
});

describe('the extras', () => {
  test('the fault check: CHECK_SECS still at the board', () => {
    const r = rig();
    for (const [i, h] of ['a', 'b', 'c'].entries()) appendEntry(r.dev, entryAt(r.dev, day(2, 5 + i), 'callright', h)); // 6: Odd bot
    const board = BASE_PROPS.find((p) => p.kind === 'board')!;
    const x = board.x, z = board.z + BOARD_R / 2;
    for (let t = 0; t <= CHECK_SECS + 0.5; t += 0.5) r.step(day(2, 100 + t), x, z, 0.5);
    expect(r.todos()).toEqual(['todo.check']);
  });
});

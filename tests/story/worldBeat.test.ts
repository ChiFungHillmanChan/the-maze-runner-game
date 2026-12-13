import { upSpot } from '../../src/story/burrow';
import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { SIDE_UNIT, WALL_FACE, cellCenter, edgeCells, edgeOfSide, worldToCell } from '../../src/core/grid';
import { permanentSides } from '../../src/core/placements';
import { newRun, type RunState } from '../../src/core/rules';
import { wallsAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import { burntFlag } from '../../src/people/breakables';
import { newRunner } from '../../src/people/runner';
import { livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';
import type { Beat, StoryCtx, StoryCue, StoryInput, StoryUseKind } from '../../src/story/beat';
import { DOOR_OUT_PRIORITY, OPEN_DAY, PUSH_SECONDS, worldBeat, type WorldBeatOpts } from '../../src/story/beats/world';
import { makeBeats } from '../../src/story/beats/index';
import { newDev } from '../../src/story/devlog';
import { n6Flag } from '../../src/story/nightSix';
import { learnedFlag } from '../../src/story/huskNames';
import { RIGHT_ROOT, rootWalls } from '../../src/story/rootWalls';
import { S18W } from '../../src/story/script/s18w';
import { S9 } from '../../src/story/script/s9';
import { EDGE_COUNT } from '../../src/core/grid';
import { isShortcut } from '../../src/story/shortcuts';
import { newStory, type StorySave } from '../../src/story/state';
import { worldSpots } from '../../src/story/worldSpots';

const world = createWorld(7);
const NOON: TimePoint = { day: 2, phase: 'day', t: 300 };

interface Rig {
  beat: Beat;
  c: StoryCtx;
  story: StorySave;
  people: PeopleState;
  run: RunState;
  step(inputs?: readonly StoryInput[], dt?: number): StoryCue[];
  /** Stands at (x, z) facing `yaw`. */
  at(x: number, z: number, yaw?: number): void;
  time(tp: TimePoint): void;
}

function rig(opts: WorldBeatOpts = {}): Rig {
  const people = livePeople(newPeople());
  const story = newStory();
  const run = newRun();
  const c: StoryCtx = {
    seed: 7, world, tp: NOON, dt: 0.1, people, runner: newRunner(), zone: null, story, run, walls: wallsAt(world, NOON, run),
    player: { x: 0, z: 0, yaw: 0, cell: worldToCell(0, 0), crouched: false, sprinting: false, hidden: false, inBase: true },
    poses: [], husks: [], seenBy: () => false, talking: null, book: {},
  };
  const beat = worldBeat(opts);
  return {
    beat, c, story, people, run,
    step(inputs = [], dt = 0.1) {
      c.dt = dt;
      const out: StoryCue[] = [];
      beat.step(c, inputs, out);
      return out;
    },
    at(x, z, yaw = 0) {
      Object.assign(c.player, { x, z, yaw, cell: worldToCell(x, z) });
    },
    time(tp) {
      c.tp = tp;
      c.walls = wallsAt(world, tp, run);
    },
  };
}

const use = (u: StoryUseKind): StoryInput[] => [{ kind: 'use', use: u }];
const usesOf = (r: Rig, kind: string) => (r.beat.uses?.(r.c) ?? []).filter((u) => u.use === kind);
/** Facing the wall on `side` of `cell`, standing a little off it. */
function facing(r: Rig, cell: number, side: 'N' | 'E' | 'S' | 'W'): void {
  const [ux, uz] = SIDE_UNIT[side], c = cellCenter(cell);
  r.at(c.x + ux * (WALL_FACE - 0.6), c.z + uz * (WALL_FACE - 0.6), Math.atan2(ux, -uz));
}

describe('shortcuts', () => {
  test('a crossing of a shortcut is logged once, with its zone; a step back within the gap is not', () => {
    let e = -1;
    for (let k = 0; k < EDGE_COUNT && e < 0; k += 7) if (isShortcut(world, [], k)) e = k;
    const [a, b] = edgeCells(e);
    const r = rig();
    const ca = cellCenter(a), cb = cellCenter(b);
    r.at(ca.x, ca.z);
    expect(r.step()).toEqual([]);
    r.at(cb.x, cb.z);
    const cues = r.step();
    expect(cues).toEqual([expect.objectContaining({ kind: 'log', log: 'shortcut', subject: `e${e}` })]);
    r.at(ca.x, ca.z);
    expect(r.step()).toEqual([]);
    r.step([], 6);
    r.at(cb.x, cb.z);
    expect(r.step().filter((x) => x.kind === 'log')).toHaveLength(1);
    // Sealed, it is no shortcut any more.
    r.story.world.sealed = [e];
    r.step([], 6);
    r.at(ca.x, ca.z);
    expect(r.step()).toEqual([]);
  });
});

describe('the wall notes', () => {
  test("Juno's note reads its words and learns her name; read again, only the words", () => {
    const r = rig();
    const n = worldSpots(world).juno;
    expect(n.cell).toBe(world.vaults[0].cell);
    expect(permanentSides(world, n.cell)).toContain(n.side);
    r.at(n.at.x, n.at.z);
    expect(usesOf(r, 'nameRead')).toEqual([expect.objectContaining({ prompt: S18W['world.read'], verb: S18W['world.read.verb'] })]);
    expect(r.step(use('nameRead'))).toEqual([{ kind: 'toast', text: S18W['world.juno'] }, { kind: 'learn', source: 'juno.vault' }]);
    setFlag(r.people, learnedFlag('juno'), 2);
    expect(r.step(use('nameRead'))).toEqual([{ kind: 'toast', text: S18W['world.juno'] }]);
  });

  test("Arlo's note hangs in the sealed zone", () => {
    const r = rig();
    const n = worldSpots(world).arlo;
    expect(world.base.sealed && n.text).toBe('// Arlo came in too late. cut.');
    r.at(n.at.x, n.at.z);
    expect(r.step(use('nameRead'))).toContainEqual({ kind: 'learn', source: 'arlo.sealed' });
  });
});

describe('the door tool', () => {
  test('taken in vault 2', () => {
    const r = rig();
    const t = worldSpots(world).tool;
    expect(t.cell).toBe(world.vaults[1].cell);
    r.at(t.x, t.z);
    expect(usesOf(r, 'toolTake')).toHaveLength(1);
    expect(r.step(use('toolTake'))).toEqual([{ kind: 'toast', text: S18W['world.tool.taken'] }]);
    expect(r.story.world.tool).toBe(true);
    expect(usesOf(r, 'toolTake')).toHaveLength(0);
  });

  test('used on a fixed wall: a door until the build, logged for P8', () => {
    const r = rig();
    r.story.world.tool = true;
    const cell = world.vaults[0].cell, side = permanentSides(world, cell)[0];
    facing(r, cell, side);
    expect(usesOf(r, 'doorMake')).toEqual([expect.objectContaining({ prompt: S18W['world.tool.use'], verb: S18W['world.tool.use.verb'] })]);
    const cues = r.step(use('doorMake'));
    expect(cues).toHaveLength(1);
    expect(cues[0]).toMatchObject({ kind: 'log', log: 'door' });
    expect(r.story.world.doors).toEqual([(cues[0] as { subject: string }).subject]);
    r.story.world.tool = false;
    expect(usesOf(r, 'doorMake')).toHaveLength(0);
  });

  test('on the outer wall (white model all along: a climb of it is offered too) the door outranks the climb; on an inner wall it does not', () => {
    const r = rig();
    r.story.world.tool = true;
    const todo = worldSpots(world).todo;
    facing(r, todo.cell, todo.side);
    expect(usesOf(r, 'doorMake')).toEqual([expect.objectContaining({ priority: DOOR_OUT_PRIORITY })]);
    expect(DOOR_OUT_PRIORITY).toBeGreaterThan(2); // beats/climb's PRIORITY
    const cell = world.vaults[0].cell, side = permanentSides(world, cell).find((d) => edgeOfSide(cell, d) >= 0)!;
    facing(r, cell, side);
    expect(usesOf(r, 'doorMake')).toEqual([expect.objectContaining({ priority: 0 })]);
  });

  test('on the // TODO cell with no name: White; with a name, an outer door', () => {
    const r = rig();
    r.story.world.tool = true;
    const todo = worldSpots(world).todo;
    facing(r, todo.cell, todo.side);
    const cues = r.step(use('doorMake'));
    expect(cues).toContainEqual({ kind: 'ending', id: 'white' });
    expect(r.story.world.doors).toEqual([]);
    r.story.name = 'Ada';
    r.step(use('doorMake'));
    expect(r.story.world.doors).toEqual([`b${todo.cell}${todo.side}`]);
  });
});

describe('the sealed zone', () => {
  test(`walking into the right root wall for ${PUSH_SECONDS} s takes you through; burnt, it does not`, () => {
    const r = rig();
    const root = rootWalls(world)[0];
    const [ux, uz] = SIDE_UNIT[root.side];
    const stand = () => r.at(root.wall.x - ux * 0.7, root.wall.z - uz * 0.7, Math.atan2(ux, -uz));
    stand();
    for (let i = 0; i < PUSH_SECONDS / 0.5 - 1; i++) expect(r.step([], 0.5)).toEqual([]);
    const cues = r.step([], 0.5);
    const inside = cellCenter(world.base.sealed.inside);
    expect(cues).toEqual([{ kind: 'place', spot: { x: inside.x, z: inside.z, yaw: Math.atan2(ux, -uz) } }]);
    // Turned away, it starts again.
    stand();
    r.step([], 2);
    r.at(r.c.player.x, r.c.player.z, Math.atan2(-ux, uz));
    r.step([], 0.1);
    stand();
    expect(r.step([], 2)).toEqual([]);
    setFlag(r.people, burntFlag(RIGHT_ROOT), 2);
    for (let t = 0; t < 8; t++) expect(r.step([], 0.5)).toEqual([]);
  });

  test('day 7: the first build opens the sealed door, once, in a beta run (an old rig has no dev memory)', () => {
    const old = rig();
    old.time({ day: OPEN_DAY, phase: 'night', t: 1 });
    expect(old.step()).toEqual([]);
    const r = rig();
    r.c.dev = newDev();
    r.time({ day: OPEN_DAY, phase: 'dusk', t: 30 });
    expect(r.step()).toEqual([]);
    r.time({ day: OPEN_DAY, phase: 'night', t: 1 });
    expect(r.step()).toEqual([{ kind: 'coreDoor' }]);
    expect(r.step()).toEqual([]);
  });

  test('"Let me go." pinned on night 6 opens the sealed door that night, as the dev says (S7.3 "OK. I\'ll open the door."; beta 15a)', () => {
    for (const choice of ['white', 'ship'] as const) {
      const r = rig();
      r.c.dev = newDev();
      r.time({ day: 6, phase: 'night', t: 1 });
      expect(r.step(), choice).toEqual([]);
      setFlag(r.people, n6Flag(choice), 6);
      expect(r.step(), choice).toEqual(choice === 'white' ? [{ kind: 'coreDoor' }] : []);
      expect(r.step(), choice).toEqual([]);
    }
    // Not before the night: the choice is pinned at 21:00.
    const day = rig();
    day.c.dev = newDev();
    setFlag(day.people, n6Flag('white'), 6);
    day.time({ day: 6, phase: 'dusk', t: 30 });
    expect(day.step()).toEqual([]);
  });

  test('the Write door: only once written, and only at the // TODO cell', () => {
    let written = false;
    const r = rig({ written: () => written });
    const todo = worldSpots(world).todo;
    r.at(todo.at.x, todo.at.z);
    expect(usesOf(r, 'writeOut')).toHaveLength(0);
    expect(r.step(use('writeOut'))).toEqual([]);
    written = true;
    expect(usesOf(r, 'writeOut')).toEqual([expect.objectContaining({ prompt: S18W['world.write.out'] })]);
    expect(r.step(use('writeOut'))).toEqual([{ kind: 'ending', id: 'write' }]);
  });
});

test("the run's world beat (makeBeats) reads Write Yourself's door off the save's lift block (stage 07's flag)", () => {
  const r = rig(), beat = makeBeats().find((b) => b.id === 'world')!;
  const todo = worldSpots(world).todo;
  r.at(todo.at.x, todo.at.z);
  const write = (): StoryCue[] => {
    const out: StoryCue[] = [];
    beat.step(r.c, use('writeOut'), out);
    return out;
  };
  expect(write()).toEqual([]);
  r.story.lift.door = true;
  expect(write()).toEqual([{ kind: 'ending', id: 'write' }]);
});

describe('the raid', () => {
  test('the morning after, Rook says something got in, once', () => {
    const r = rig();
    r.story.world.raid = { day: 2, said: false };
    r.time({ day: 2, phase: 'night', t: 120 });
    expect(r.step()).toEqual([]);
    r.time({ day: 3, phase: 'day', t: 5 });
    expect(r.step()).toEqual([{ kind: 'say', who: 'rook', text: S9['rook.gotin'] }]);
    expect(r.story.world.raid).toEqual({ day: 2, said: true });
    expect(r.step()).toEqual([]);
  });
});

test('the real roots work from inside, and both pages reveal a ladder back to the branch without losing inventory', () => {
  const r = rig();
  r.c.dev = newDev();
  const root = rootWalls(world)[0]!, [ux, uz] = SIDE_UNIT[root.side];
  const at = cellCenter(world.base.sealed.inside);
  r.at(at.x - ux, at.z - uz, Math.atan2(-ux, uz));
  expect(usesOf(r, 'goDown')).toHaveLength(0);
  expect(r.step([], PUSH_SECONDS)).toContainEqual(expect.objectContaining({
    kind: 'place', spot: expect.objectContaining(cellCenter(root.cell)),
  }));
  r.run.pages.fill(true);
  r.story.world.tool = true;
  expect(usesOf(r, 'goDown')).toHaveLength(1);
  expect(r.step(use('goDown'))).toEqual([{ kind: 'place', spot: { ...upSpot(), yaw: -Math.PI / 2 }, level: true }]);
  expect(r.run.pages.every(Boolean)).toBe(true);
  expect(r.story.world.tool).toBe(true);
  r.time({ day: 7, phase: 'night', t: 1 });
  expect(usesOf(r, 'goDown')).toHaveLength(0);
});

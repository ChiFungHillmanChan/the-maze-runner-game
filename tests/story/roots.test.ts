import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { newRun, type RunState } from '../../src/core/rules';
import { wallsAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import { burntFlag } from '../../src/people/breakables';
import { newRunner } from '../../src/people/runner';
import { hasFlag, livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';
import type { Beat, StoryCtx, StoryCue, StoryInput } from '../../src/story/beat';
import type { EndingsBook } from '../../src/story/book';
import { socketSite } from '../../src/story/beats/fire';
import { makeRootBeats } from '../../src/story/beats/roots';
import { mission, type MissionId } from '../../src/story/ids';
import { rootWalls, type RootWall } from '../../src/story/rootWalls';
import { newStory, type StorySave } from '../../src/story/state';

// The root walls' beat (stage 6, Review Focus 5): the burn, the right wall and the door, a wrong wall and ending 15, and
// Wren's hint once ending 15 is in the book.

const DAY = 24;
const NOON: TimePoint = { day: DAY, phase: 'day', t: 300 };
const world = createWorld(7);
const WALLS = rootWalls(world);
const THROUGH_READY: readonly MissionId[] = ['trailer', 'arrival', 'place', 'test', 'firstrun', 'rescue', 'whisper', 'ready'];
const ENDING_15: EndingsBook = { 15: { firstDay: 20, times: 1 } };

interface Rig {
  beat: Beat;
  c: StoryCtx;
  story: StorySave;
  people: PeopleState;
  run: RunState;
  step(inputs?: readonly StoryInput[]): StoryCue[];
  /** Crouched (by default) at wall `w`'s spot. */
  at(w: RootWall, crouched?: boolean): void;
}

function rig(o: { swings?: number; book?: EndingsBook; done?: readonly MissionId[] } = {}): Rig {
  const people = livePeople(newPeople());
  for (const id of o.done ?? THROUGH_READY) setFlag(people, mission(id), 1);
  const story = newStory();
  story.items.swings = o.swings ?? 6;
  const run = newRun();
  const c: StoryCtx = {
    seed: 7, world, tp: NOON, dt: 0.1, people, runner: newRunner(), zone: null, story, run, walls: wallsAt(world, NOON, run),
    player: { x: 0, z: 0, yaw: 0, cell: 0, crouched: false, sprinting: false, hidden: false, inBase: false },
    poses: [], husks: [], seenBy: () => false, talking: null, book: o.book ?? {},
  };
  const beat = makeRootBeats()[0];
  return {
    beat, c, story, people, run,
    step(inputs = []) {
      const out: StoryCue[] = [];
      beat.step(c, inputs, out);
      return out;
    },
    at(w, crouched = true) {
      Object.assign(c.player, { x: w.spot.x, z: w.spot.z, yaw: w.spot.yaw, cell: w.cell, crouched });
    },
  };
}

const burnUses = (r: Rig) => (r.beat.uses?.(r.c) ?? []).filter((u) => u.use === 'burnRoot');
const burn = (r: Rig): StoryCue[] => r.step([{ kind: 'use', use: 'burnRoot' }]);
const burnt = (r: Rig, id: string): void => setFlag(r.people, burntFlag(id), DAY);
const endings = (cues: readonly StoryCue[]) => cues.filter((c) => c.kind === 'ending');

describe('the use', () => {
  test('crouched at the right wall with a brand, while the root wall is open: one burnRoot', () => {
    const r = rig();
    r.at(WALLS[0]);
    expect(burnUses(r)).toEqual([
      { use: 'burnRoot', x: WALLS[0].at.x, z: WALLS[0].at.z, reach: 2.2, priority: 2, prompt: 'Set the root wall alight', verb: 'Burn' },
    ]);
  });

  test('none standing, none with no swings, none once the root wall is done, and none before it opens', () => {
    const standing = rig();
    standing.at(WALLS[0], false);
    expect(burnUses(standing)).toEqual([]);
    const empty = rig({ swings: 0 });
    empty.at(WALLS[0]);
    expect(burnUses(empty)).toEqual([]);
    const done = rig({ done: [...THROUGH_READY, 'kill'] });
    done.at(WALLS[0]);
    expect(burnUses(done)).toEqual([]);
    const early = rig({ done: THROUGH_READY.slice(0, -1) });
    early.at(WALLS[0]);
    expect(burnUses(early)).toEqual([]);
  });

  test('burning spends a swing and cues ignite and the fire; a wall burning offers no second burn', () => {
    const r = rig();
    r.at(WALLS[0]);
    const cues = burn(r);
    expect(r.story.items.swings).toBe(5);
    expect(cues).toEqual([
      { kind: 'ignite', id: 'root.0' },
      { kind: 'sound', id: 'fire', at: { x: WALLS[0].at.x, z: WALLS[0].at.z } },
    ]);
    expect(burnUses(r)).toEqual([]);
    expect(burn(r)).toEqual([]);
    expect(r.story.items.swings).toBe(5);
  });
});

describe('the right wall (Review Focus 5)', () => {
  test('once burnt it plays the coreDoor scene once; its end opens the door and completes the root wall', () => {
    const r = rig();
    r.at(WALLS[0]);
    burn(r);
    burnt(r, 'root.0');
    const cues = r.step();
    expect(cues).toEqual([{ kind: 'scene', id: 'coreDoor', site: { socket: socketSite(world).spot } }]);
    expect(r.step()).toEqual([]);
    expect(hasFlag(r.people, mission('kill'))).toBe(false);
    const end = r.step([{ kind: 'sceneDone', id: 'coreDoor', skipped: true }]);
    expect(end).toEqual([{ kind: 'coreDoor' }]);
    expect(hasFlag(r.people, mission('kill'))).toBe(true);
    expect(endings(end)).toEqual([]);
  });

  test('an old save whose core door is open counts as burnt: the root wall completes with no scene and no cue', () => {
    const r = rig();
    r.run.coreDoorOpen = true;
    expect(r.step()).toEqual([]);
    expect(hasFlag(r.people, mission('kill'))).toBe(true);
    expect(r.beat.props!(r.c).find((p) => p.key === 'root.0')?.state).toBe('burnt');
  });

  test('props: one roots prop per wall, on its face, grown until its flag', () => {
    const r = rig();
    expect(r.beat.props!(r.c)).toEqual(
      WALLS.map((w) => ({ id: 'roots', key: w.id, state: 'grown', x: w.wall.x, z: w.wall.z, yaw: w.wall.yaw })),
    );
    burnt(r, 'root.0');
    expect(r.beat.props!(r.c).map((p) => p.state)).toEqual(['burnt', 'grown', 'grown', 'grown']);
  });

  test('a burn a reload took back asks for the scene again once it burns again', () => {
    const r = rig();
    burnt(r, 'root.0');
    expect(r.step()).toHaveLength(1);
    delete r.people.story.flags[burntFlag('root.0')];
    expect(r.step()).toEqual([]);
    burnt(r, 'root.0');
    expect(r.step().map((c) => c.kind)).toEqual(['scene']);
  });
});

describe('a wrong wall', () => {
  test('lit here, its burn finishing is ending 15, once', () => {
    const r = rig();
    r.at(WALLS[2]);
    burn(r);
    expect(endings(r.step())).toEqual([]); // still burning
    burnt(r, 'root.2');
    expect(r.step()).toEqual([{ kind: 'ending', n: 15 }]);
    expect(r.step()).toEqual([]);
    expect(hasFlag(r.people, mission('kill'))).toBe(false);
  });

  test("a decoy's flag read from a save does nothing", () => {
    const r = rig();
    burnt(r, 'root.2');
    expect(r.step()).toEqual([]);
    expect(r.step()).toEqual([]);
  });

  test('burnt, a decoy offers no burn', () => {
    const r = rig();
    burnt(r, 'root.1');
    r.at(WALLS[1]);
    expect(burnUses(r)).toEqual([]);
  });
});

describe("Wren's hint (spec 9.5)", () => {
  test('no target before ending 15; after it, the HUD points at the right wall', () => {
    expect(rig().beat.hud!(rig().c)).toEqual({});
    const r = rig({ book: ENDING_15 });
    expect(r.beat.hud!(r.c).target).toEqual({ x: WALLS[0].at.x, z: WALLS[0].at.z, label: 'The root wall over the sealed door', mission: 'kill' });
    const done = rig({ book: ENDING_15, done: [...THROUGH_READY, 'kill'] });
    expect(done.beat.hud!(done.c)).toEqual({});
  });
});

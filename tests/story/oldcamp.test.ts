import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { YARD_CENTRE, cellCenter, worldToCell } from '../../src/core/grid';
import type { RunState } from '../../src/core/rules';
import { isYard } from '../../src/core/sectors';
import { createWorld } from '../../src/core/world';
import type { NpcPose } from '../../src/people/routine';
import { livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';
import type { StoryCtx, StoryCue, StoryInput, StoryUse, PropView, StoryHud } from '../../src/story/beat';
import type { EndingsBook } from '../../src/story/book';
import { CAMP_TOAST, HOLLIS_KNOT, oldCampBeat } from '../../src/story/beats/oldcamp';
import { heldFlag, mission } from '../../src/story/ids';
import { fragmentCell } from '../../src/story/memories';
import { missionBoard } from '../../src/story/missionBoard';
import { GRAPH } from '../../src/story/missions';
import { newStory, type StorySave } from '../../src/story/state';

// Hollis's old camp (stage 5, spec 10.3): the bundle he left against the outer wall of zone F, given back to him, is
// ending 12; and once 12 is in the book, the mission completes by itself with no prop, use or cue.

const world = createWorld(1);
const SECRET = /\b(guns?|rifle|bullets?|child|daughter|son|baby|wife|husband|partner|maker)\b/i;
const camp = cellCenter(fragmentCell(world, 'oldcamp'));
const yard = cellCenter(YARD_CENTRE);
const hollisAt = { x: yard.x + 2, z: yard.z };
const byHollis = { x: hollisAt.x + 1, z: hollisAt.z };
const day = (d: number, t = 100): TimePoint => ({ day: d, phase: 'day', t });
const take: StoryInput = { kind: 'use', use: 'campTake' };
const give: StoryInput = { kind: 'use', use: 'campGive' };

const hollisPose = (at: { x: number; z: number }): NpcPose =>
  ({ id: 'hollis', x: at.x, z: at.z, yaw: 0, gait: 'still', activity: 'idle', place: 'yard', onStage: true }) as unknown as NpcPose;

interface Out {
  cues: StoryCue[];
  uses: readonly StoryUse[];
  props: readonly PropView[];
  hud: Partial<StoryHud>;
}

interface Rig {
  people: PeopleState;
  story: StorySave;
  book: EndingsBook;
  /** Hollis on stage at this place, or off stage when null. */
  hollis: { x: number; z: number } | null;
  step(d: number, at: { x: number; z: number }, inputs?: StoryInput[]): Out;
}

function rig(flags: Record<string, number> = { [mission('memhollis')]: 12 }, book: EndingsBook = {}): Rig {
  const people = livePeople(newPeople());
  for (const [k, v] of Object.entries(flags)) setFlag(people, k, v);
  const story = newStory();
  const beat = oldCampBeat();
  const r: Rig = {
    people, story, book, hollis: hollisAt,
    step(d, at, inputs = []) {
      const cell = worldToCell(at.x, at.z);
      const c = {
        seed: 1, world, tp: day(d), dt: 1, people, story, run: {} as RunState, book: r.book,
        player: { x: at.x, z: at.z, yaw: 0, cell, crouched: false, sprinting: false, hidden: false, inBase: isYard(cell) },
        poses: r.hollis ? [hollisPose(r.hollis)] : [], husks: [], seenBy: () => false, talking: null,
      } as unknown as StoryCtx;
      const cues: StoryCue[] = [];
      beat.step(c, inputs, cues);
      return { cues, uses: beat.uses!(c), props: beat.props!(c), hud: beat.hud!(c) };
    },
  };
  return r;
}

const flagsOf = (r: Rig) => r.people.story.flags;
const takeUse: StoryUse = { use: 'campTake', x: camp.x, z: camp.z, reach: 1.6, priority: 2, prompt: 'Pick up the oilskin bundle', verb: 'Pick up' };

describe('when it opens', () => {
  test('with no m.memhollis the beat shows nothing on any day', () => {
    const r = rig({});
    for (const d of [3, 12, 13, 30]) {
      const out = r.step(d, camp, [take]);
      expect([out.cues, out.uses, out.props]).toEqual([[], [], []]);
    }
    expect(flagsOf(r)[heldFlag('oldcamp')]).toBeUndefined();
  });

  test('Hollis remembers on day 12: nothing that day; on day 13 the bulky keepsake and its take use at the camp', () => {
    const r = rig();
    const d12 = r.step(12, camp);
    expect([d12.uses, d12.props]).toEqual([[], []]);
    const d13 = r.step(13, camp);
    expect(d13.props).toEqual([{ id: 'keepsake', key: 'oldcamp', state: 'bulky', x: camp.x, z: camp.z, yaw: 0 }]);
    expect(d13.uses).toEqual([takeUse]);
  });

  test("the board on day 13 has Hollis's request card", () => {
    const board = missionBoard({ flags: { [mission('memhollis')]: 12 }, day: 13, book: {}, warnings: [], pin: null, today: null, tonight: null });
    const card = board.requests.find((q) => q.id === 'oldcamp');
    expect(card).toMatchObject({ id: 'oldcamp', kind: 'request', who: 'Hollis', reward: 'What Hollis forgot' });
  });
});

describe('taking and giving', () => {
  test('campTake at the cell sets held.oldcamp and toasts; the prop goes', () => {
    const r = rig();
    const out = r.step(13, camp, [take]);
    expect(flagsOf(r)[heldFlag('oldcamp')]).toBe(13);
    expect(out.cues).toEqual([{ kind: 'toast', text: CAMP_TOAST }]);
    expect(out.props).toEqual([]);
    expect(out.uses.filter((u) => u.use === 'campTake')).toEqual([]);
    // A second take gives nothing more.
    expect(r.step(13, camp, [take]).cues).toEqual([]);
  });

  test('campTake out of reach does nothing', () => {
    const r = rig();
    const out = r.step(13, { x: camp.x + 3, z: camp.z }, [take]);
    expect(flagsOf(r)[heldFlag('oldcamp')]).toBeUndefined();
    expect(out.cues).toEqual([]);
  });

  test('given to Hollis: the mission is done, he knows the knot, and ending 12 is cued once', () => {
    const r = rig();
    r.step(13, camp, [take]);
    const near = r.step(13, byHollis);
    expect(near.uses).toEqual([
      { use: 'campGive', x: hollisAt.x, z: hollisAt.z, reach: 2.2, priority: 2, prompt: 'Give Hollis the oilskin bundle', verb: 'Give' },
    ]);
    const out = r.step(13, byHollis, [give]);
    expect(flagsOf(r)[mission('oldcamp')]).toBe(13);
    expect(out.cues).toEqual([{ kind: 'say', who: 'hollis', text: HOLLIS_KNOT }, { kind: 'ending', n: 12 }]);
    expect([out.uses, out.props]).toEqual([[], []]);
    // Done: nothing more, ever.
    for (let i = 0; i < 3; i++) expect(r.step(13, byHollis, [take, give]).cues).toEqual([]);
  });

  test('with Hollis off stage there is no give use; 3 m off, the give does nothing', () => {
    const r = rig();
    r.step(13, camp, [take]);
    r.hollis = null;
    expect(r.step(13, byHollis).uses).toEqual([]);
    expect(r.step(13, byHollis, [give]).cues).toEqual([]);
    r.hollis = hollisAt;
    const out = r.step(13, { x: hollisAt.x + 3, z: hollisAt.z }, [give]);
    expect(out.cues).toEqual([]);
    expect(flagsOf(r)[mission('oldcamp')]).toBeUndefined();
  });
});

describe('the book carries it', () => {
  test('with 12 in the book, the first step on day 13 completes oldcamp with no cue, prop or use, and no ending 12 ever comes', () => {
    const r = rig(undefined, { 12: { firstDay: 5, times: 1 } });
    const first = r.step(13, camp);
    expect(flagsOf(r)[mission('oldcamp')]).toBe(13);
    expect([first.cues, first.uses, first.props]).toEqual([[], [], []]);
    const all: StoryCue[] = [];
    for (let i = 0; i < 5; i++) {
      const out = r.step(13, i % 2 ? camp : byHollis, [take, give]);
      all.push(...out.cues);
      expect([out.uses, out.props]).toEqual([[], []]);
    }
    expect(all.filter((c) => c.kind === 'ending' && c.n === 12)).toEqual([]);
    expect(all).toEqual([]);
  });

  test('a bundle already carried when 12 is in the book (an earlier game): completes, with no cue', () => {
    const r = rig({ [mission('memhollis')]: 12, [heldFlag('oldcamp')]: 13 }, { 12: { firstDay: 5, times: 1 } });
    const out = r.step(13, byHollis, [give]);
    expect(flagsOf(r)[mission('oldcamp')]).toBe(13);
    expect(out.cues).toEqual([]);
  });
});

describe('the pin', () => {
  test('pinned: the camp, labelled the old camp; while held, Hollis; with him away, the way home', () => {
    const r = rig();
    r.story.pin = 'oldcamp';
    expect(r.step(13, yard).hud.target).toEqual({ x: camp.x, z: camp.z, label: 'the old camp', mission: 'oldcamp' });
    r.step(13, camp, [take]);
    expect(r.step(13, yard).hud.target).toEqual({ x: hollisAt.x, z: hollisAt.z, label: 'Hollis', mission: 'oldcamp' });
    r.hollis = null;
    const home = r.step(13, camp).hud.target;
    expect(home).toMatchObject({ mission: 'oldcamp' });
    expect(home?.label).toMatch(/gate$/);
  });

  test('not pinned, or before it opens: no target', () => {
    const r = rig();
    expect(r.step(13, yard).hud.target).toBeUndefined();
    r.story.pin = 'oldcamp';
    expect(r.step(12, yard).hud.target).toBeUndefined();
  });
});

describe('secrets', () => {
  test("nothing said, toasted or carded about the old camp names Hollis's secret", () => {
    const def = GRAPH.def('oldcamp');
    for (const text of [CAMP_TOAST, HOLLIS_KNOT, def.title, def.objective, def.where.label, def.reward ?? '']) {
      expect(text).not.toMatch(SECRET);
    }
    expect(CAMP_TOAST).toBe('You found an oilskin bundle at the old camp. Take it back to the base.');
    expect(HOLLIS_KNOT).toBe("I tied this knot. I know I did. And I know what's in it.");
  });
});

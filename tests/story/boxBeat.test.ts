import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { worldToCell } from '../../src/core/grid';
import type { RunState } from '../../src/core/rules';
import { createWorld } from '../../src/core/world';
import { livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';
import type { PropView, StoryCtx, StoryCue, StoryHud, StoryInput, StoryUse } from '../../src/story/beat';
import { makeBoxBeats } from '../../src/story/beats/box';
import { makeBeats } from '../../src/story/beats';
import { BOX_REACH, RULE_TOAST, boxSite } from '../../src/story/box';
import { F, mission } from '../../src/story/ids';
import { newStory } from '../../src/story/state';

// The box's two beats (stage 6, spec 8): set by the five once the trial is passed, and opened the morning after the
// exit is found, which tells the rule of twenty and completes `box`.

const world = createWorld(1);
const { at, spot } = boxSite();
const far = { x: -40, z: 30 };

interface Out {
  cues: StoryCue[];
  uses: StoryUse[];
  props: PropView[];
  hud: Partial<StoryHud>;
}

function rig(flags: Record<string, number> = {}) {
  const people: PeopleState = livePeople(newPeople());
  for (const [k, v] of Object.entries(flags)) setFlag(people, k, v);
  const story = newStory();
  const beats = makeBoxBeats();
  return {
    people,
    story,
    step(tp: TimePoint, inputs: StoryInput[] = [], where: { x: number; z: number } = spot): Out {
      const c = {
        seed: 1, world, tp, dt: 0.1, people, runner: {}, zone: null, story, run: {} as RunState, walls: {}, poses: [], husks: [],
        seenBy: () => false, talking: null, book: {},
        player: { x: where.x, z: where.z, yaw: 0, cell: worldToCell(where.x, where.z), crouched: false, sprinting: false, hidden: false, inBase: true },
      } as unknown as StoryCtx;
      const out: Out = { cues: [], uses: [], props: [], hud: {} };
      for (const b of beats) {
        b.step(c, inputs, out.cues);
        out.uses.push(...(b.uses?.(c) ?? []));
        out.props.push(...(b.props?.(c) ?? []));
        Object.assign(out.hud, b.hud?.(c) ?? {});
      }
      return out;
    },
  };
}

const day = (d: number, phase: TimePoint['phase'] = 'day'): TimePoint => ({ day: d, phase, t: 30 });
const done = (id: 'welcome' | 'testPass' | 'boxSet' | 'boxOpen' | 'gunTaken' | 'wrongCode', skipped = false): StoryInput => ({ kind: 'sceneDone', id, skipped });
const scenes = (o: Out) => o.cues.filter((c): c is Extract<StoryCue, { kind: 'scene' }> => c.kind === 'scene');

test('the box beats are in the story', () => {
  const ids = makeBeats().map((b) => b.id);
  expect(ids).toContain('box.set');
  expect(ids).toContain('box.open');
});

describe('setting the box', () => {
  test('once the trial is passed and you have a name, boxSet is cued once, at the box; its end, skipped or not, sets box.set that day', () => {
    const r = rig({ [mission('test')]: 6 });
    r.story.name = 'Robin';
    const first = r.step(day(6, 'dusk'), [], far);
    expect(scenes(first)).toEqual([{ kind: 'scene', id: 'boxSet', site: { box: spot } }]);
    expect(r.people.story.flags[F.boxSet]).toBeUndefined();
    // Once: not again while the pass's own scene plays ahead of it, nor at that scene's end.
    expect(scenes(r.step(day(6, 'dusk'), [], far))).toEqual([]);
    for (const id of ['testPass', 'welcome'] as const) expect(scenes(r.step(day(6, 'dusk'), [done(id)], far))).toEqual([]);
    r.step(day(6, 'dusk'), [done('boxSet', true)]);
    expect(r.people.story.flags[F.boxSet]).toBe(6);
    // With the box set nothing more is cued, and a later boxSet end keeps the day.
    expect(scenes(r.step(day(7), [done('welcome')]))).toEqual([]);
    r.step(day(8), [done('boxSet')]);
    expect(r.people.story.flags[F.boxSet]).toBe(6);
  });

  test('watched to the end sets it too', () => {
    const r = rig({ [mission('test')]: 9 });
    r.story.name = 'Robin';
    r.step(day(9, 'dusk'));
    r.step(day(9, 'dusk'), [done('boxSet', false)]);
    expect(r.people.story.flags[F.boxSet]).toBe(9);
  });

  test('a pass with no name yet waits for the name: your letter is the first of the name you typed', () => {
    const r = rig({ [mission('test')]: 6 });
    expect(scenes(r.step(day(6, 'dusk')))).toEqual([]);
    expect(scenes(r.step(day(6, 'dusk'), [{ kind: 'sceneDone', id: 'nameFlash', skipped: false }]))).toEqual([]);
    r.story.name = 'Robin';
    expect(scenes(r.step(day(6, 'dusk')))).toEqual([{ kind: 'scene', id: 'boxSet', site: { box: spot } }]);
    expect(scenes(r.step(day(6, 'dusk')))).toEqual([]);
  });

  test('before the trial is passed nothing cues it, whatever scene ends', () => {
    const r = rig();
    r.story.name = 'Robin';
    for (const id of ['welcome', 'testPass'] as const) expect(scenes(r.step(day(5), [done(id)]))).toEqual([]);
    expect(r.people.story.flags[F.boxSet]).toBeUndefined();
  });
});

describe('opening the box', () => {
  const flags = { [mission('test')]: 6, [F.boxSet]: 6, [mission('exit')]: 30 };

  test('the morning after the exit is found, by day, the player at the spot gets one openBox use', () => {
    const r = rig(flags);
    const uses = r.step(day(31)).uses;
    expect(uses).toEqual([{ use: 'openBox', x: at.x, z: at.z, reach: BOX_REACH, priority: 3, prompt: 'Open the box with the others', verb: 'Open' }]);
    expect(Math.hypot(spot.x - at.x, spot.z - at.z)).toBeLessThanOrEqual(BOX_REACH);
    expect(r.step(day(31, 'dusk')).uses).toHaveLength(1);
  });

  test('none at night, none on the day the exit is found, none before it', () => {
    expect(rig(flags).step(day(31, 'night')).uses).toEqual([]);
    expect(rig(flags).step(day(30)).uses).toEqual([]);
    expect(rig({ [F.boxSet]: 6 }).step(day(31)).uses).toEqual([]);
  });

  test('the use cues boxOpen with the lid up; its end completes box and tells the rule of twenty', () => {
    const r = rig(flags);
    expect(r.step(day(31)).props).toEqual([{ id: 'box', state: 'shut', x: at.x, z: at.z, yaw: expect.any(Number) }]);
    const used = r.step(day(31), [{ kind: 'use', use: 'openBox' }]);
    expect(scenes(used)).toEqual([{ kind: 'scene', id: 'boxOpen', site: { box: spot } }]);
    expect(used.props.map((p) => p.state)).toEqual(['open']);
    expect(used.uses).toEqual([]); // no second opening while it plays
    const ended = r.step(day(31), [done('boxOpen', true)]);
    expect(r.people.story.flags[mission('box')]).toBe(31);
    expect(ended.cues.filter((c) => c.kind === 'toast')).toEqual([{ kind: 'toast', text: RULE_TOAST }]);
    expect(ended.props.map((p) => p.state)).toEqual(['shut']);
    expect(ended.uses).toEqual([]);
    expect(ended.hud.target).toBeUndefined();
    // A stray end later toasts nothing.
    expect(r.step(day(32), [done('boxOpen')]).cues).toEqual([]);
  });

  test('the use at night does nothing', () => {
    const r = rig(flags);
    const o = r.step(day(31, 'night'), [{ kind: 'use', use: 'openBox' }]);
    expect(o.cues).toEqual([]);
    expect(o.props.map((p) => p.state)).toEqual(['shut']);
  });

  test("the guide points at the box while the mission is open, and only then", () => {
    expect(rig(flags).step(day(31)).hud.target).toEqual({ x: at.x, z: at.z, label: 'The box', mission: 'box' });
    expect(rig(flags).step(day(30)).hud.target).toBeUndefined();
  });

  test('the box faces out of the Chart House (its +z front, the prop frame) toward the spot', () => {
    const p = rig(flags).step(day(31)).props[0];
    // Three's turn about y takes +z to (sin yaw, cos yaw).
    expect(Math.sin(p.yaw)).toBeCloseTo((spot.x - at.x) / Math.hypot(spot.x - at.x, spot.z - at.z), 9);
    expect(Math.cos(p.yaw)).toBeCloseTo((spot.z - at.z) / Math.hypot(spot.x - at.x, spot.z - at.z), 9);
  });
});

describe('the gun taken with the right password (stage 7): the box stays open, and empty', () => {
  const states = (o: Out) => o.props.filter((p) => p.id === 'box').map((p) => p.state);

  test("gunTaken's end, skipped or not, leaves the lid up from that step on: the scene's own prop cue lifts it only while it plays", () => {
    for (const skipped of [false, true]) {
      const r = rig({ [F.boxSet]: 6 });
      expect(states(r.step(day(8)))).toEqual(['shut']);
      expect(states(r.step(day(8), [done('gunTaken', skipped)]))).toEqual(['open']); // the very step that hears it: no frame shut between
      // For good: on the line's flight, into the night, and whatever else ends.
      expect(states(r.step(day(8)))).toEqual(['open']);
      expect(states(r.step(day(8, 'night'), [], far))).toEqual(['open']);
      expect(states(r.step(day(8, 'night'), [done('boxOpen'), done('welcome')]))).toEqual(['open']);
    }
  });

  test('it is still the one box, where it stands, and nothing else of the beat changes: no use, no cue, no flag', () => {
    const r = rig({ [F.boxSet]: 6 });
    const shut = r.step(day(8)).props;
    const flags = { ...r.people.story.flags };
    const o = r.step(day(8), [done('gunTaken')]);
    expect(o.props).toEqual([{ ...shut[0], state: 'open' }]);
    expect([o.cues, o.uses, o.hud]).toEqual([[], [], {}]);
    expect(r.people.story.flags).toEqual(flags); // nothing saved: the line's end reloads the dawn before, or ends the run
  });

  test('the known password opens nothing, and a reload (new beats) draws the box shut again', () => {
    const r = rig({ [F.boxSet]: 6 });
    expect(states(r.step(day(8), [done('wrongCode')]))).toEqual(['shut']);
    r.step(day(8), [done('gunTaken')]);
    expect(states(rig({ [F.boxSet]: 6 }).step(day(8)))).toEqual(['shut']);
  });
});

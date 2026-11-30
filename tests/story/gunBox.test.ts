import { describe, expect, test } from 'vitest';
import { BASE_SOLIDS } from '../../src/core/baseLayout';
import type { TimePoint } from '../../src/core/clock';
import { worldToCell } from '../../src/core/grid';
import type { RunState } from '../../src/core/rules';
import { createWorld } from '../../src/core/world';
import { placeSpot, type Spot } from '../../src/people/places';
import { livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';
import type { StoryCtx, StoryCue, StoryInput, StoryUse } from '../../src/story/beat';
import { makeBeats } from '../../src/story/beats';
import { gunBoxBeat } from '../../src/story/beats/gunBox';
import type { EndingsBook } from '../../src/story/book';
import { boxSite } from '../../src/story/box';
import { blockSpots } from '../../src/story/gunLine';
import { F, mission } from '../../src/story/ids';
import { suggestName } from '../../src/story/names';
import { checkScene, resolveAt, sceneEnd, type AnchorCtx, type Scene, type SceneProbe } from '../../src/story/scene';
import { sceneFor } from '../../src/story/scenes';
import { GUN_SCENES } from '../../src/story/scenes/gun';
import { newStory, type StorySave } from '../../src/story/state';

// The keypad at the box (stage 7, spec 8): a password keyed into the set box. The one the base knows is wrong, and is
// ending 9; the true one hands you the gun, on a first play too; anything else leaves the box shut.

const world = createWorld(1);
const { at, spot } = boxSite();
const SET = { [F.boxSet]: 6 };

interface Out {
  cues: StoryCue[];
  uses: readonly StoryUse[];
}

interface Rig {
  people: PeopleState;
  story: StorySave;
  book: EndingsBook;
  talking: string | null;
  step(tp: TimePoint, inputs?: StoryInput[]): Out;
}

function rig(flags: Record<string, number> = SET, name: string | null = 'Sam'): Rig {
  const people = livePeople(newPeople());
  for (const [k, v] of Object.entries(flags)) setFlag(people, k, v);
  const story = newStory();
  story.name = name;
  const beat = gunBoxBeat();
  const r: Rig = {
    people, story, book: {}, talking: null,
    step(tp, inputs = []) {
      const c = {
        seed: 1, world, tp, dt: 0.1, people, runner: {}, zone: null, story, run: {} as RunState, walls: {}, poses: [], husks: [],
        seenBy: () => false, talking: r.talking, book: r.book,
        player: { x: spot.x, z: spot.z, yaw: spot.yaw, cell: worldToCell(spot.x, spot.z), crouched: false, sprinting: false, hidden: false, inBase: true },
      } as unknown as StoryCtx;
      const cues: StoryCue[] = [];
      beat.step(c, inputs, cues);
      return { cues, uses: beat.uses!(c) };
    },
  };
  return r;
}

const day = (d: number, phase: TimePoint['phase'] = 'day'): TimePoint => ({ day: d, phase, t: 30 });
const use: StoryInput = { kind: 'use', use: 'keyBox' };
const keyed = (code: string | null): StoryInput => ({ kind: 'keyed', code });
const done = (id: 'wrongCode' | 'gunTaken', skipped = false): StoryInput => ({ kind: 'sceneDone', id, skipped });
const KEY_USE: StoryUse = { use: 'keyBox', x: at.x, z: at.z, reach: 1.6, priority: 2, prompt: 'Key a password into the box', verb: 'Key' };

test('the beat is in the story', () => {
  expect(makeBeats().map((b) => b.id)).toContain('gun.box');
  expect(gunBoxBeat().id).toBe('gun.box');
});

describe('the use', () => {
  test('with the box set it is offered by day, dusk and dawn, on a first play', () => {
    const r = rig();
    expect(r.book).toEqual({});
    for (const phase of ['day', 'dusk', 'dawn'] as const) expect(r.step(day(8, phase)).uses, phase).toEqual([KEY_USE]);
  });

  test('never with the box not set, at night, or in a talk', () => {
    expect(rig({}).step(day(8)).uses).toEqual([]);
    expect(rig().step(day(8, 'night')).uses).toEqual([]);
    const r = rig();
    r.talking = 'mara';
    expect(r.step(day(8)).uses).toEqual([]);
    r.talking = null;
    expect(r.step(day(8)).uses).toEqual([KEY_USE]);
  });

  test('never from the exit night on: m.final set, or the final run live; a night only chosen leaves it', () => {
    expect(rig({ ...SET, [mission('final')]: 41 }).step(day(41, 'dusk')).uses).toEqual([]);
    const r = rig();
    r.story.final = { day: 41, live: false, column: [], taken: [] };
    expect(r.step(day(40)).uses).toEqual([KEY_USE]);
    r.story.final.live = true;
    expect(r.step(day(41, 'dusk')).uses).toEqual([]);
  });

  test('never while the box mission is open (its own Open use stands there); before and after it, it is offered', () => {
    const found = { ...SET, [mission('test')]: 6, [mission('exit')]: 30 };
    expect(rig(found).step(day(30)).uses).toEqual([KEY_USE]);
    expect(rig(found).step(day(31)).uses).toEqual([]);
    expect(rig({ ...found, [mission('box')]: 31 }).step(day(32)).uses).toEqual([KEY_USE]);
  });
});

describe('the keypad', () => {
  test('the use cues the keypad, and no use is offered until it answers; stepping away costs nothing', () => {
    const r = rig();
    const asked = r.step(day(8), [use]);
    expect(asked.cues).toEqual([{ kind: 'keypad' }]);
    expect(asked.uses).toEqual([]);
    expect(r.step(day(8), [use])).toEqual({ cues: [], uses: [] });
    expect(r.step(day(8), [keyed(null)])).toEqual({ cues: [], uses: [KEY_USE] });
  });

  test('a use it does not offer, and an answer it did not ask for, do nothing', () => {
    expect(rig().step(day(8, 'night'), [use]).cues).toEqual([]);
    expect(rig({}).step(day(8), [use]).cues).toEqual([]);
    expect(rig().step(day(8), [keyed('SLICO')]).cues).toEqual([]);
  });

  test('a code that is neither leaves the box shut, and you can try again', () => {
    const r = rig();
    r.step(day(8), [use]);
    expect(r.step(day(8), [keyed('ABCDE')])).toEqual({ cues: [{ kind: 'toast', text: 'The box stays shut.' }], uses: [KEY_USE] });
    expect(r.step(day(8), [use]).cues).toEqual([{ kind: 'keypad' }]);
  });
});

// SL-10: an old save that passed the trial unnamed is owed its name, asked by day in the base (game/story askName). At
// dawn or dusk the box can be reached first, and with no name its password began with A, with nobody saying so.
describe('a save with no name is asked for it before the box is keyed (SL-10)', () => {
  const named = (name: string): StoryInput => ({ kind: 'named', name });
  const ask: StoryCue = { kind: 'nameEntry', suggestion: suggestName(1) };

  test('the use asks the name first, as the trial does; the keypad comes once it is given, and the password is your own letter', () => {
    for (const phase of ['dawn', 'dusk', 'day'] as const) {
      const r = rig(SET, null);
      expect(r.step(day(8, phase)).uses).toEqual([KEY_USE]);
      const asked = r.step(day(8, phase), [use]);
      expect(asked.cues, phase).toEqual([ask]);
      expect(asked.uses).toEqual([]);
      // Nothing is keyed, and nothing more asked, until the name is in.
      expect(r.step(day(8, phase), [use, keyed('ALICO')])).toEqual({ cues: [], uses: [] });
      expect(r.step(day(8, phase), [named('Wren')])).toEqual({ cues: [{ kind: 'keypad' }], uses: [] });
      r.story.name = 'Wren'; // the name beat's, later in that same frame
      // A is nobody's letter now: it leaves the box shut. W is yours.
      expect(r.step(day(8, phase), [keyed('ALICO')]).cues).toEqual([{ kind: 'toast', text: 'The box stays shut.' }]);
      expect(r.step(day(8, phase), [use]).cues).toEqual([{ kind: 'keypad' }]);
      expect(r.step(day(8, phase), [keyed('WLICO')]).cues).toEqual([{ kind: 'scene', id: 'gunTaken', site: { box: boxSite().spot } }]);
    }
  });

  test('a name that is no name is asked for again; a name given when the box did not ask opens nothing', () => {
    const r = rig(SET, null);
    r.step(day(8), [use]);
    expect(r.step(day(8), [named('  ')]).cues).toEqual([ask]);
    expect(r.step(day(8), [named('Jo')]).cues).toEqual([{ kind: 'keypad' }]);
    // The trial's own naming, or the name an old save was owed, is not the box's business.
    expect(rig(SET, null).step(day(8), [named('Jo')]).cues).toEqual([]);
    expect(rig().step(day(8), [named('Jo')]).cues).toEqual([]);
  });

  test('with a name nobody is asked anything: the keypad at once', () => {
    expect(rig().step(day(8), [use]).cues).toEqual([{ kind: 'keypad' }]);
  });
});

describe('ending 9: the known password', () => {
  test('it plays wrongCode at the box, and that scene\'s end, skipped or not, is ending 9', () => {
    for (const skipped of [true, false]) {
      const r = rig();
      r.step(day(8), [use]);
      const out = r.step(day(8), [keyed('smico')]);
      expect(out.cues).toEqual([{ kind: 'scene', id: 'wrongCode', site: { box: boxSite().spot } }]);
      // Caught: the box is not keyed again while the ending comes.
      expect(out.uses).toEqual([]);
      expect(r.step(day(8), [done('wrongCode', skipped)]).cues).toEqual([{ kind: 'ending', n: 9 }]);
      expect(r.people.story.flags).toEqual(SET);
    }
  });

  test('your own letter leads it: for Wren it is WMICO, and SMICO is only wrong', () => {
    const r = rig(SET, 'Wren');
    r.step(day(8), [use]);
    expect(r.step(day(8), [keyed('SMICO')]).cues).toEqual([{ kind: 'toast', text: 'The box stays shut.' }]);
    r.step(day(8), [use]);
    expect(r.step(day(8), [keyed('WMICO')]).cues).toEqual([{ kind: 'scene', id: 'wrongCode', site: { box: boxSite().spot } }]);
  });
});

describe('the theft: the right password', () => {
  test('it plays gunTaken at the box, with no ending, and the box is never keyed again by this beat', () => {
    const r = rig();
    r.step(day(8), [use]);
    const out = r.step(day(8), [keyed('SLICO')]);
    expect(out.cues).toEqual([{ kind: 'scene', id: 'gunTaken', site: { box: boxSite().spot } }]);
    expect(out.uses).toEqual([]);
    expect(r.step(day(8), [done('gunTaken')])).toEqual({ cues: [], uses: [] });
    expect(r.step(day(9), [use])).toEqual({ cues: [], uses: [] });
    expect(r.people.story.flags).toEqual(SET);
  });
});

describe('the scenes', () => {
  const IDS = ['wrongCode', 'gunTaken'] as const;
  const scene = (id: (typeof IDS)[number]): Scene => GUN_SCENES[id]!;
  const blocked = (x: number, z: number) => BASE_SOLIDS.some((b) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ);
  /** The box's site, with the player wherever within reach they keyed it from, or anywhere else. */
  const anchors = (player: Spot): AnchorCtx => ({ player, npc: () => player, place: (p, s) => placeSpot(p, s), site: { box: boxSite().spot } });
  const probes: SceneProbe[] = [spot, { x: spot.x + 0.8, z: spot.z + 0.3, yaw: 2 }, placeSpot('campfire', 3)].map((p) => ({ anchors: anchors(p), blocked }));
  const a = probes[0].anchors;

  test('both are written, registered and pass checkScene', () => {
    for (const id of IDS) {
      expect(sceneFor(id)).toBe(scene(id));
      expect(scene(id).letterbox, id).toBe(true);
      expect(checkScene(scene(id), probes), id).toEqual([]);
    }
  });

  test('wrongCode: your own words first, one bell, then Ivo and Mara', () => {
    const s = scene('wrongCode');
    expect(s.lines[0]).toMatchObject({ who: 'you', text: "Wait, why isn't the password right? It should be." });
    expect(s.lines.map((l) => l.who)).toEqual(['you', 'ivo', 'mara']);
    expect(s.cast.map((c) => c.who).sort()).toEqual(['ivo', 'mara']);
    expect(s.cues.filter((c) => c.kind === 'sound').map((c) => c.kind === 'sound' && c.id)).toEqual(['bell']);
    // The bell rings before anyone comes.
    const bell = s.cues.find((c) => c.kind === 'sound')!;
    for (const m of s.marks) expect(m.t, m.who).toBeGreaterThan(bell.t);
  });

  test('gunTaken: the box opens with its chains, and only Ivo comes', () => {
    const s = scene('gunTaken');
    expect(s.cast.map((c) => c.who)).toEqual(['ivo']);
    expect(s.cues).toContainEqual(expect.objectContaining({ kind: 'prop', id: 'box', state: 'open' }));
    expect(s.cues.filter((c) => c.kind === 'sound').map((c) => c.kind === 'sound' && c.id)).toEqual(['chains']);
    // The open box is drawn where stage 6's box stands.
    const prop = s.cues.find((c) => c.kind === 'prop')!;
    const p = resolveAt((prop as { at: Parameters<typeof resolveAt>[0] }).at, a);
    expect(Math.hypot(p.x - at.x, p.z - at.z)).toBeLessThan(1e-9);
  });

  test('every speaker is you or in the cast, and the box is never "The Box"', () => {
    for (const id of IDS) {
      const cast = scene(id).cast.map((c) => c.who as string);
      for (const l of scene(id).lines) {
        expect(l.who === 'you' || cast.includes(l.who as string), `${id}: ${l.text}`).toBe(true);
        expect(l.text, id).not.toMatch(/\b[Tt]he Box\b/);
      }
    }
  });

  test("gunTaken leaves Ivo on the block's spot, and you on yours, turned to face him", () => {
    const s = scene('gunTaken');
    const { you, blocker } = blockSpots();
    const walks = s.marks.filter((m) => m.who === 'ivo' && m.to);
    const last = resolveAt(walks[walks.length - 1].to!, a);
    expect(Math.hypot(last.x - blocker.x, last.z - blocker.z)).toBeLessThan(0.01);
    for (const probe of probes) {
      const end = sceneEnd(s, probe.anchors);
      expect(Math.hypot(end.x - you.x, end.z - you.z)).toBeLessThan(0.01);
      expect(Math.sin(end.yaw)).toBeCloseTo(Math.sin(you.yaw), 6);
      expect(Math.cos(end.yaw)).toBeCloseTo(Math.cos(you.yaw), 6);
    }
  });

  test('wrongCode ends on your own eye, turned to the two who caught you', () => {
    const s = scene('wrongCode');
    const end = sceneEnd(s, a);
    expect(Math.hypot(end.x - spot.x, end.z - spot.z)).toBeLessThan(1e-9);
    const fx = Math.sin(end.yaw), fz = -Math.cos(end.yaw);
    for (const m of s.marks.filter((k) => k.to)) {
      const to = resolveAt(m.to!, a);
      expect((to.x - end.x) * fx + (to.z - end.z) * fz, m.who).toBeGreaterThan(2);
    }
  });

  test('nobody starts or stops inside a solid, or on top of you', () => {
    for (const id of IDS) {
      const s = scene(id);
      for (const p of [...s.cast.map((c) => c.at), ...s.marks.flatMap((m) => (m.to ? [m.to] : []))].map((x) => resolveAt(x, a))) {
        expect(blocked(p.x, p.z), id).toBe(false);
        expect(Math.hypot(p.x - spot.x, p.z - spot.z), id).toBeGreaterThan(2);
      }
    }
  });
});

import { describe, expect, test } from 'vitest';
import { BASE_SOLIDS } from '../../src/core/baseLayout';
import type { TimePoint } from '../../src/core/clock';
import { worldToCell } from '../../src/core/grid';
import type { RunState } from '../../src/core/rules';
import { createWorld } from '../../src/core/world';
import { placeSpot, type Spot } from '../../src/people/places';
import { livePeople, newPeople, type PeopleState } from '../../src/people/state';
import type { StoryCtx, StoryCue, StoryInput, StoryUse } from '../../src/story/beat';
import { makeBeats } from '../../src/story/beats';
import { gunBoxBeat } from '../../src/story/beats/gunBox';
import type { EndingsBook } from '../../src/story/book';
import { boxSite } from '../../src/story/box';
import { blockSpots } from '../../src/story/gunLine';
import { checkScene, resolveAt, sceneEnd, type AnchorCtx, type Scene, type SceneProbe } from '../../src/story/scene';
import { sceneFor } from '../../src/story/scenes';
import { GUN_SCENES } from '../../src/story/scenes/gun';
import { TOOL_UI } from '../../src/story/script/s18tools';
import { newStory, type StorySave } from '../../src/story/state';

// The delete tool's box (beta stage 10, §10.6): from day 1, by day, dusk and dawn. LICO takes the tool, with twenty
// shots; any other code (the board's MICO too) is the dev's line and the box locked till tomorrow.

const world = createWorld(1);
const { at, spot } = boxSite();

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

function rig(): Rig {
  const people = livePeople(newPeople());
  const story = newStory();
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
const KEY_USE: StoryUse = { use: 'keyBox', x: at.x, z: at.z, reach: 1.6, priority: 2, prompt: TOOL_UI.key.prompt, verb: TOOL_UI.key.verb };
const WRONG: StoryCue = { kind: 'say', who: 'dev', id: 'box.wrong', text: 'Away from the box. Now.' };

test('the beat is in the story', () => {
  expect(makeBeats().map((b) => b.id)).toContain('gun.box');
  expect(gunBoxBeat().id).toBe('gun.box');
});

describe('the use', () => {
  test('offered from day 1 at every hour, on a first play; never in a talk', () => {
    const r = rig();
    for (const phase of ['day', 'dusk', 'dawn', 'night'] as const) expect(r.step(day(1, phase)).uses, phase).toEqual([KEY_USE]);
    r.talking = 'mara';
    expect(r.step(day(1)).uses).toEqual([]);
  });

  test('at night it opens to nobody, and says so: E on it was met with silence (blind play, round 6)', () => {
    const r = rig();
    expect(r.step(day(1, 'night'), [use])).toEqual({ cues: [{ kind: 'toast', text: TOOL_UI.locked }], uses: [KEY_USE] });
    expect(r.story.tool).toEqual(newStory().tool); // no guess was spent
    expect(r.step(day(2), [use]).cues).toEqual([{ kind: 'keypad' }]);
  });

  test('the use cues the keypad, and no use is offered until it answers; stepping away costs nothing', () => {
    const r = rig();
    const asked = r.step(day(2), [use]);
    expect(asked.cues).toEqual([{ kind: 'keypad' }]);
    expect(asked.uses).toEqual([]);
    expect(r.step(day(2), [use])).toEqual({ cues: [], uses: [] });
    expect(r.step(day(2), [keyed(null)])).toEqual({ cues: [], uses: [KEY_USE] });
    expect(r.story.tool).toEqual(newStory().tool);
  });

  test('an answer it did not ask for does nothing', () => {
    const r = rig();
    expect(r.step(day(2), [keyed('LICO')]).cues).toEqual([]);
    expect(r.story.tool.taken).toBe(false);
  });
});

describe('the codes', () => {
  test('LICO: the tool is taken with twenty shots, the chains sound at the box, and the box is offered no more', () => {
    const r = rig();
    r.step(day(1), [use]);
    const out = r.step(day(1), [keyed('lico')]);
    expect(out.cues).toEqual([{ kind: 'sound', id: 'chains', at: boxSite().at }]);
    expect(out.uses).toEqual([]);
    expect([r.story.tool.taken, r.story.tool.shots]).toEqual([true, 20]);
    expect(r.step(day(5), [use])).toEqual({ cues: [], uses: [] });
  });

  test('the board\'s MICO, and any other code: the dev\'s line, the word that it is locked, and the box locked till tomorrow', () => {
    for (const code of ['MICO', 'ABCD']) {
      const r = rig();
      r.step(day(3), [use]);
      expect(r.step(day(3), [keyed(code)]).cues, code).toEqual([WRONG, { kind: 'toast', text: TOOL_UI.locked }]);
      expect(r.story.tool.locked).toBe(3);
      // A Use on it today only says it is locked; the keypad stays shut.
      expect(r.step(day(3)).uses).toEqual([KEY_USE]);
      expect(r.step(day(3), [use]).cues).toEqual([{ kind: 'toast', text: TOOL_UI.locked }]);
      expect(r.step(day(3, 'dusk'), [use]).cues).toEqual([{ kind: 'toast', text: TOOL_UI.locked }]);
      // Tomorrow it opens to the pad again, and LICO works.
      expect(r.step(day(4), [use]).cues).toEqual([{ kind: 'keypad' }]);
      r.step(day(4), [keyed('LICO')]);
      expect(r.story.tool.taken).toBe(true);
    }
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

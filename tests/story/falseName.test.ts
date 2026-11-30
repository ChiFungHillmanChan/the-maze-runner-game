import { describe, expect, test } from 'vitest';
import { BASE_PROPS, BASE_SOLIDS, doorStep, footprint, type BaseBox } from '../../src/core/baseLayout';
import type { Phase, TimePoint } from '../../src/core/clock';
import { YARD_CENTRE, cellCenter, worldToCell } from '../../src/core/grid';
import type { RunState } from '../../src/core/rules';
import { isYard } from '../../src/core/sectors';
import { createWorld } from '../../src/core/world';
import type { NpcId } from '../../src/people/cast';
import { huskOf } from '../../src/people/husks';
import type { NpcPose } from '../../src/people/routine';
import { livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';
import type { HuskView, PropView, StageCall, StoryCtx, StoryCue, StoryInput, StoryUse } from '../../src/story/beat';
import type { EndingsBook } from '../../src/story/book';
import { falseNameBeat } from '../../src/story/beats/falseName';
import {
  CALL_PAUSE, FIRST_CLUE, HUSK_HEAR, HUSK_WORDS, JACKET_AT, JACKET_REACH, JACKET_TEXT, cluesFound, foundToast, keptPassword,
} from '../../src/story/falseName';
import { newStory, type StorySave } from '../../src/story/state';

// Who has the false name? (stage 7, spec 8 and 6.4): nothing before ending 9 is in the book; then Mara's Husk at night,
// the jacket on her step and her pause when she is called Lena; any two complete the card and tell the password, once.

const world = createWorld(1);
const NINE: EndingsBook = { 9: { firstDay: 8, times: 1 } };
const MARA_HUSK = huskOf('mara');
const yard = cellCenter(YARD_CENTRE);
/** Mara by day, in the yard, and the player a metre south of her. */
const maraAt = { x: yard.x + 3, z: yard.z + 3 };
const byMara = { x: maraAt.x, z: maraAt.z + 1 };
const readJacket: StoryInput = { kind: 'use', use: 'readJacket' };
const callLena: StoryInput = { kind: 'use', use: 'callLena' };
const FOUND_SAM = "Mara's real name is Lena. She keyed L, not M: the box opens to SLICO.";

const maraPose = (at: { x: number; z: number }, onStage = true): NpcPose =>
  ({ id: 'mara', x: at.x, z: at.z, yaw: 0, gait: 'still', activity: 'idle', place: 'yard', onStage }) as unknown as NpcPose;
const husk = (id: number, x: number, z: number): HuskView => ({ id, x, z, mode: 'wander' }) as unknown as HuskView;

interface Out {
  cues: StoryCue[];
  uses: readonly StoryUse[];
  props: readonly PropView[];
  stage: readonly StageCall[];
}

interface Opts {
  phase?: Phase;
  inputs?: StoryInput[];
  husks?: HuskView[];
  /** Mara's pose, or null with her off stage; `maraAt` by default. */
  mara?: NpcPose | null;
  talking?: NpcId | null;
}

interface Rig {
  people: PeopleState;
  story: StorySave;
  step(at: { x: number; z: number }, o?: Opts): Out;
}

function rig(book: EndingsBook = NINE, flags: Record<string, number> = { 'm.test': 6 }, name: string | null = 'Sam'): Rig {
  const people = livePeople(newPeople());
  for (const [k, v] of Object.entries(flags)) setFlag(people, k, v);
  const story = newStory();
  story.name = name;
  const beat = falseNameBeat();
  return {
    people, story,
    step(at, o = {}) {
      const cell = worldToCell(at.x, at.z);
      const tp: TimePoint = { day: 20, phase: o.phase ?? 'day', t: 100 };
      const mara = o.mara === undefined ? maraPose(maraAt) : o.mara;
      const c = {
        seed: 1, world, tp, dt: 1, people, story, run: {} as RunState, book,
        player: { x: at.x, z: at.z, yaw: 0, cell, crouched: false, sprinting: false, hidden: false, inBase: isYard(cell) },
        poses: mara ? [mara] : [], husks: o.husks ?? [], seenBy: () => false, talking: o.talking ?? null,
      } as unknown as StoryCtx;
      const cues: StoryCue[] = [];
      beat.step(c, o.inputs ?? [], cues);
      return { cues, uses: beat.uses!(c), props: beat.props!(c), stage: beat.stage!(c) };
    },
  };
}

const flagsOf = (r: Rig) => r.people.story.flags;
const usesOf = (out: Out, use: string) => out.uses.filter((u) => u.use === use);
const jacketUse: StoryUse = {
  use: 'readJacket', x: JACKET_AT.x, z: JACKET_AT.z, reach: 1.6, priority: 2, prompt: 'Look at the old jacket', verb: 'Look',
};
const callUse: StoryUse = { use: 'callLena', x: maraAt.x, z: maraAt.z, reach: 2, priority: 1, prompt: 'Call her "Lena"', verb: 'Call' };
const nearHusk = (m: number, id = MARA_HUSK): HuskView[] => [husk(id, byMara.x + m, byMara.z)];

describe('nothing before ending 9 (Review Focus 1)', () => {
  test('with an empty book there is no jacket, no Husk words and no call', () => {
    const r = rig({});
    const byJacket = r.step(JACKET_AT, { inputs: [readJacket] });
    expect([byJacket.cues, byJacket.uses, byJacket.props]).toEqual([[], [], []]);
    const night = r.step(byMara, { phase: 'night', husks: nearHusk(1) });
    expect(night.cues).toEqual([]);
    const byDay = r.step(byMara, { inputs: [callLena] });
    expect([byDay.cues, byDay.uses, byDay.stage]).toEqual([[], [], []]);
    expect(Object.keys(flagsOf(r)).filter((f) => f.startsWith('clue.'))).toEqual([]);
  });

  test('with ending 9 but the trial not passed, likewise', () => {
    const r = rig(NINE, {});
    const out = r.step(JACKET_AT, { inputs: [readJacket] });
    expect([out.cues, out.uses, out.props]).toEqual([[], [], []]);
  });
});

describe('the jacket', () => {
  test('it lies flat on her step, with its use', () => {
    const out = rig().step(JACKET_AT, { mara: null });
    expect(out.props).toHaveLength(1);
    expect(out.props[0]).toMatchObject({ id: 'keepsake', key: 'lena', state: 'flat', yaw: 0 });
    expect(out.props[0].x).toBeCloseTo(17.4, 9);
    expect(out.props[0].z).toBeCloseTo(37.6, 9);
    expect(Object.keys(out.props[0]).sort()).toEqual(['id', 'key', 'state', 'x', 'yaw', 'z']);
    expect(out.uses).toEqual([jacketUse]);
    expect(JACKET_REACH).toBe(1.6);
  });

  test('reading it says what is in the collar, toasts the first clue and sets clue.jacket; then it is gone', () => {
    const r = rig();
    const out = r.step(JACKET_AT, { inputs: [readJacket], mara: null });
    expect(out.cues).toEqual([{ kind: 'say', who: null, text: JACKET_TEXT }, { kind: 'toast', text: FIRST_CLUE }]);
    expect(flagsOf(r)['clue.jacket']).toBe(20);
    expect(out.props).toEqual([]);
    expect(usesOf(out, 'readJacket')).toEqual([]);
    expect(r.step(JACKET_AT, { inputs: [readJacket], mara: null }).cues).toEqual([]);
  });

  test('out of reach it is not read', () => {
    const r = rig();
    expect(r.step({ x: JACKET_AT.x - 3, z: JACKET_AT.z }, { inputs: [readJacket] }).cues).toEqual([]);
    expect(flagsOf(r)['clue.jacket']).toBeUndefined();
  });
});

describe("Mara's Husk", () => {
  test('at night within 8 m it says the name, once', () => {
    const r = rig();
    const husks = nearHusk(7.9);
    const out = r.step(byMara, { phase: 'night', husks });
    expect(out.cues).toEqual([
      { kind: 'say', who: null, text: HUSK_WORDS },
      { kind: 'sound', id: 'murmur', at: { x: husks[0].x, z: husks[0].z } },
      { kind: 'toast', text: FIRST_CLUE },
    ]);
    expect(flagsOf(r)['clue.husk']).toBe(20);
    expect(r.step(byMara, { phase: 'night', husks }).cues).toEqual([]);
    expect(HUSK_HEAR).toBe(8);
  });

  test('not past 8 m, not another Husk, and not by day', () => {
    const r = rig();
    expect(r.step(byMara, { phase: 'night', husks: nearHusk(8.1) }).cues).toEqual([]);
    expect(r.step(byMara, { phase: 'night', husks: nearHusk(1, 4) }).cues).toEqual([]);
    expect(r.step(byMara, { phase: 'day', husks: nearHusk(1) }).cues).toEqual([]);
    expect(flagsOf(r)['clue.husk']).toBeUndefined();
  });
});

describe('the call', () => {
  test('before any clue Mara cannot be called Lena', () => {
    const r = rig();
    const out = r.step(byMara, { inputs: [callLena] });
    expect(usesOf(out, 'callLena')).toEqual([]);
    expect([out.cues, out.stage]).toEqual([[], []]);
  });

  test('after the jacket it is offered by day and dusk, at Mara', () => {
    const r = rig();
    r.step(JACKET_AT, { inputs: [readJacket] });
    expect(r.step(byMara).uses).toEqual([callUse]);
    expect(r.step(byMara, { phase: 'dusk' }).uses).toEqual([callUse]);
  });

  test('not at night, in a talk, or with Mara off stage', () => {
    const r = rig();
    r.step(JACKET_AT, { inputs: [readJacket] });
    expect(usesOf(r.step(byMara, { phase: 'night' }), 'callLena')).toEqual([]);
    expect(usesOf(r.step(byMara, { phase: 'dawn' }), 'callLena')).toEqual([]);
    expect(usesOf(r.step(byMara, { talking: 'mara' }), 'callLena')).toEqual([]);
    expect(usesOf(r.step(byMara, { mara: null }), 'callLena')).toEqual([]);
    expect(usesOf(r.step(byMara, { mara: maraPose(maraAt, false) }), 'callLena')).toEqual([]);
    // And the use itself does nothing then.
    expect(r.step(byMara, { phase: 'night', inputs: [callLena] }).cues).toEqual([]);
    expect(r.step(byMara, { talking: 'mara', inputs: [callLena] }).stage).toEqual([]);
  });

  test('she stands still for 3 s facing you, then asks; the second clue completes the card', () => {
    const r = rig();
    r.step(JACKET_AT, { inputs: [readJacket] });
    const called = r.step(byMara, { inputs: [callLena] });
    expect(called.cues).toEqual([{ kind: 'say', who: null, text: 'You call out: "Lena?"' }]);
    expect(called.stage).toHaveLength(1);
    const call = called.stage[0];
    expect(call.id).toBe('mara');
    expect(call.role).toMatchObject({ kind: 'hold', motion: 'idle', spot: { x: maraAt.x, z: maraAt.z } });
    // The player is a metre south (+z) of her: she faces +z, which is yaw pi.
    const spot = (call.role as { spot: { yaw: number } }).spot;
    expect(Math.abs(spot.yaw)).toBeCloseTo(Math.PI, 9);
    expect(usesOf(called, 'callLena')).toEqual([]);
    // She holds her spot though her routine moves her pose on.
    const moved = maraPose({ x: maraAt.x + 5, z: maraAt.z });
    const t1 = r.step(byMara, { mara: moved });
    const t2 = r.step(byMara, { mara: moved });
    expect([t1.cues, t2.cues]).toEqual([[], []]);
    expect(t2.stage).toEqual(called.stage);
    expect(flagsOf(r)['clue.call']).toBeUndefined();
    const t3 = r.step(byMara, { mara: moved });
    expect(t3.cues).toEqual([
      { kind: 'say', who: 'mara', text: '…Where did you hear that name?' },
      { kind: 'toast', text: FOUND_SAM },
    ]);
    expect(flagsOf(r)['clue.call']).toBe(20);
    expect(flagsOf(r)['m.falsename']).toBe(20);
    expect([t3.stage, t3.uses, t3.props]).toEqual([[], [], []]);
    expect(CALL_PAUSE).toBe(3);
  });

  test('out of her reach the call is not made', () => {
    const r = rig();
    r.step(JACKET_AT, { inputs: [readJacket] });
    const out = r.step({ x: maraAt.x, z: maraAt.z + 5 }, { inputs: [callLena] });
    expect([out.cues, out.stage]).toEqual([[], []]);
  });
});

describe('any two clues (Review Focus 2)', () => {
  const quiet = (r: Rig) => {
    const outs = [
      r.step(JACKET_AT, { inputs: [readJacket, callLena] }),
      r.step(byMara, { inputs: [callLena] }),
      r.step(byMara, { phase: 'night', husks: nearHusk(1), inputs: [readJacket] }),
      r.step(byMara, { phase: 'dusk' }),
    ];
    for (const out of outs) expect([out.cues, out.uses, out.props, out.stage]).toEqual([[], [], [], []]);
  };

  test('Husk then jacket: one first-clue toast, one found toast, then nothing by day or night', () => {
    const r = rig();
    const cues = [
      ...r.step(byMara, { phase: 'night', husks: nearHusk(2) }).cues,
      ...r.step(JACKET_AT, { inputs: [readJacket] }).cues,
    ];
    const toasts = cues.filter((q) => q.kind === 'toast').map((q) => (q as { text: string }).text);
    expect(toasts).toEqual([FIRST_CLUE, FOUND_SAM]);
    expect(flagsOf(r)['m.falsename']).toBe(20);
    expect(flagsOf(r)['clue.call']).toBeUndefined();
    quiet(r);
  });

  test('jacket then Husk', () => {
    const r = rig();
    r.step(JACKET_AT, { inputs: [readJacket] });
    const out = r.step(byMara, { phase: 'night', husks: nearHusk(2) });
    expect(out.cues.map((q) => q.kind)).toEqual(['say', 'sound', 'toast']);
    expect(out.cues[2]).toEqual({ kind: 'toast', text: FOUND_SAM });
    expect(flagsOf(r)['m.falsename']).toBe(20);
    quiet(r);
  });

  test('Husk then the call', () => {
    const r = rig();
    r.step(byMara, { phase: 'night', husks: nearHusk(2) });
    expect(r.step(byMara, { inputs: [callLena] }).cues).toHaveLength(1);
    r.step(byMara);
    r.step(byMara);
    expect(r.step(byMara).cues[1]).toEqual({ kind: 'toast', text: FOUND_SAM });
    expect(flagsOf(r)['clue.jacket']).toBeUndefined();
    quiet(r);
  });

  test('the jacket read while she pauses completes the card, and she is let go with no third clue', () => {
    const r = rig();
    r.step(byMara, { phase: 'night', husks: nearHusk(2) });
    r.step(byMara, { inputs: [callLena] });
    const out = r.step(JACKET_AT, { inputs: [readJacket] });
    expect(out.cues).toEqual([{ kind: 'say', who: null, text: JACKET_TEXT }, { kind: 'toast', text: FOUND_SAM }]);
    expect(out.stage).toEqual([]);
    for (let i = 0; i < 4; i++) expect(r.step(byMara).cues).toEqual([]);
    expect(flagsOf(r)['clue.call']).toBeUndefined();
  });
});

// SL-9: the password was told once, in a toast, and kept nowhere. Once the card is done the journal keeps the same
// line (game/story hands it over with the fragments overheard), so it can be read again; never before that.
describe('the password can be read again (SL-9)', () => {
  test('kept once the card is done, word for word as it was told; with no clue or one clue, nothing', () => {
    const r = rig();
    const kept = () => keptPassword(flagsOf(r), r.story.name);
    expect(kept()).toEqual([]);
    r.step(byMara, { phase: 'night', husks: nearHusk(2) });
    expect(cluesFound(flagsOf(r))).toBe(1);
    expect(kept()).toEqual([]);
    const told = r.step(JACKET_AT, { inputs: [readJacket] }).cues.find((q) => q.kind === 'toast');
    expect(told).toEqual({ kind: 'toast', text: FOUND_SAM });
    expect(kept()).toEqual([FOUND_SAM]);
    // It stays: no later step takes it away.
    for (let i = 0; i < 5; i++) r.step(byMara);
    expect(kept()).toEqual([FOUND_SAM]);
  });

  test("the card's own flag decides: clue flags alone keep nothing, and the line is the player's own password", () => {
    expect(keptPassword({ 'clue.husk': 3, 'clue.jacket': 3, 'clue.call': 3 }, 'Sam')).toEqual([]);
    expect(keptPassword({}, 'Sam')).toEqual([]);
    expect(keptPassword({ 'm.falsename': 3 }, 'Sam')).toEqual([FOUND_SAM]);
    expect(keptPassword({ 'm.falsename': 3 }, 'Wren')).toEqual([foundToast('Wren')]);
  });
});

describe('the words and the place', () => {
  test('foundToast names the password, with A for no name', () => {
    expect(foundToast('Sam')).toBe(FOUND_SAM);
    expect(foundToast(null).endsWith('the box opens to ALICO.')).toBe(true);
  });

  test("the jacket is on Mara's step: clear of the hut, every solid and her door, and in the yard", () => {
    const hut2 = BASE_PROPS.find((p) => p.id === 'hut2')!;
    const inside = (b: BaseBox) => JACKET_AT.x >= b.minX && JACKET_AT.x <= b.maxX && JACKET_AT.z >= b.minZ && JACKET_AT.z <= b.maxZ;
    expect(inside(footprint(hut2))).toBe(false);
    expect(BASE_SOLIDS.some(inside)).toBe(false);
    const door = doorStep(hut2);
    expect(Math.hypot(JACKET_AT.x - door.x, JACKET_AT.z - door.z)).toBeGreaterThanOrEqual(1.2);
    expect(isYard(worldToCell(JACKET_AT.x, JACKET_AT.z))).toBe(true);
  });
});

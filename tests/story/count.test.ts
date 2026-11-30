import { describe, expect, test } from 'vitest';
import { BASE_PROPS } from '../../src/core/baseLayout';
import { CAST } from '../../src/people/cast';
import { cameFlag, keepOut } from '../../src/people/lives';
import { livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';
import type { StoryCtx, StoryCue } from '../../src/story/beat';
import type { EndingsBook } from '../../src/story/book';
import {
  COUNT_AT, COUNT_GAP, COUNT_REACH, countBeat, countLines, countWord, duskCount, TWENTY_FIRST_SAY,
} from '../../src/story/beats/count';

// The dusk count (Task 7): Rook's number at the fire each dusk from day 2, then each missing name once.

const FIRE = BASE_PROPS.find((p) => p.id === 'campfire')!;
/** Dusk begins 600 s into the cycle: 640 is 40 s into it. */
const DUSK_40 = 640;

describe('countWord', () => {
  test('says 1 to 21 in words, and throws outside them', () => {
    expect(countWord(1)).toBe('One');
    expect(countWord(12)).toBe('Twelve');
    expect(countWord(18)).toBe('Eighteen');
    expect(countWord(19)).toBe('Nineteen');
    expect(countWord(20)).toBe('Twenty');
    expect(countWord(21)).toBe('Twenty-one');
    expect(() => countWord(0)).toThrow(RangeError);
    expect(() => countWord(22)).toThrow(RangeError);
    expect(() => countWord(2.5)).toThrow(RangeError);
  });
});

describe('countLines', () => {
  test('the number, and everyone home; or the number, then each missing name', () => {
    expect(countLines(18, [])).toEqual(['Eighteen. Everyone is home.']);
    expect(countLines(17, ['ivo'])).toEqual(['Seventeen.', 'Ivo.']);
    expect(countLines(16, ['mara', 'ivo'])).toEqual(['Sixteen.', 'Mara.', 'Ivo.']);
  });
});

describe('duskCount (Review Focus 3)', () => {
  const firstDay = CAST.filter((d) => !d.arrivesOn).length + 1;

  test('you, plus everyone there from the start', () => {
    expect(duskCount(newPeople(), 5, DUSK_40)).toEqual({ n: firstDay, missing: [] });
  });

  test('a newcomer counts from the day they came, and with both come it is the whole cast and you', () => {
    const p = newPeople();
    setFlag(p, cameFlag('tove'), 10);
    expect(duskCount(p, 9, DUSK_40).n).toBe(firstDay);
    expect(duskCount(p, 12, DUSK_40)).toEqual({ n: firstDay + 1, missing: [] });
    setFlag(p, cameFlag('arlo'), 11);
    expect(duskCount(p, 12, DUSK_40)).toEqual({ n: CAST.length + 1, missing: [] });
  });

  test('one kept out is missing, by name, and not counted', () => {
    const p = newPeople();
    keepOut(p, 'ivo', 12);
    expect(duskCount(p, 12, DUSK_40)).toEqual({ n: firstDay - 1, missing: ['ivo'] });
    // The next dusk he is home again.
    expect(duskCount(p, 13, DUSK_40)).toEqual({ n: firstDay, missing: [] });
  });
});

// The beat reads the day, the phase and its time, the player and the people block.
interface Rig {
  day: number;
  phase: 'day' | 'dusk' | 'night' | 'dawn';
  t: number;
  people: PeopleState;
  player: { x: number; z: number };
  /** The endings book (stage 4's twenty-first reads it): empty unless a test fills it. */
  book: EndingsBook;
}
const rig = (over: Partial<Rig> = {}): Rig => ({
  day: 2, phase: 'dusk', t: 0, people: livePeople(newPeople()), player: { x: FIRE.x + 5, z: FIRE.z }, book: {}, ...over,
});
const ctxOf = (r: Rig, dt: number): StoryCtx =>
  ({
    tp: { day: r.day, phase: r.phase, t: r.t }, dt, people: r.people, book: r.book,
    player: { ...r.player, yaw: 0, cell: 0, crouched: false, sprinting: false, hidden: false, inBase: true },
    poses: [], talking: null,
  }) as unknown as StoryCtx;

/** Steps the beat through `r`'s phase from its t to `until` in `dt` steps; what Rook said, with the time he said it. */
function play(beat: ReturnType<typeof countBeat>, r: Rig, until: number, dt = 0.5): { t: number; text: string }[] {
  const said: { t: number; text: string }[] = [];
  for (; r.t <= until; r.t += dt) {
    const out: StoryCue[] = [];
    beat.step(ctxOf(r, dt), [], out);
    for (const c of out) {
      if (c.kind !== 'say' || c.who !== 'rook') throw new Error(`the count cued ${c.kind}`);
      said.push({ t: r.t, text: c.text });
    }
  }
  return said;
}

describe('countBeat', () => {
  const firstDay = CAST.filter((d) => !d.arrivesOn).length + 1;

  test('day 1 says nothing', () => {
    expect(play(countBeat(), rig({ day: 1 }), 60)).toEqual([]);
  });

  test('from day 2, at dusk t 30, near the fire: Rook says the lines in order, COUNT_GAP apart, once; and again the next day', () => {
    const beat = countBeat();
    const r = rig();
    keepOut(r.people, 'ivo', 2);
    keepOut(r.people, 'cass', 2);
    const said = play(beat, r, 60);
    expect(said.map((s) => s.text)).toEqual(countLines(firstDay - 2, ['ivo', 'cass']));
    expect(said.map((s) => s.text)).toEqual([`${countWord(firstDay - 2)}.`, 'Ivo.', 'Cass.']);
    expect(said[0].t).toBe(COUNT_AT);
    for (let i = 1; i < said.length; i++) expect(said[i].t - said[i - 1].t).toBeGreaterThanOrEqual(COUNT_GAP);
    // Once: the rest of that dusk, and the night after, say nothing.
    expect(play(beat, Object.assign(r, { phase: 'night', t: 0 }), 30)).toEqual([]);
    // Day 3: again, with everyone home.
    const next = play(beat, Object.assign(r, { day: 3, phase: 'dusk', t: 0 }), 60);
    expect(next).toEqual([{ t: COUNT_AT, text: `${countWord(firstDay)}. Everyone is home.` }]);
  });

  test('while the stolen gun is out there is no count (A2): Rook never calls home two who were shot; a count begun is dropped', () => {
    let gunOut = true;
    const beat = countBeat(() => gunOut);
    const r = rig();
    expect(play(beat, r, 60)).toEqual([]);
    // Not put off to a later frame of that dusk either: nothing waits behind the gun.
    const begun = countBeat(() => gunOut);
    const missing = rig();
    keepOut(missing.people, 'ivo', 2);
    gunOut = false;
    expect(play(begun, missing, COUNT_AT + 1).map((x) => x.text)).toEqual([`${countWord(firstDay - 1)}.`]);
    gunOut = true;
    expect(play(begun, Object.assign(missing, { t: COUNT_AT + 1 }), 60)).toEqual([]);
  });

  test('too far from the fire, or too early in the dusk, hears nothing; arriving later still hears it', () => {
    expect(play(countBeat(), rig({ player: { x: FIRE.x + 20, z: FIRE.z } }), 60)).toEqual([]);
    expect(play(countBeat(), rig(), COUNT_AT - 1)).toEqual([]);
    expect(COUNT_REACH).toBe(12);
    // Away until t 50, then at the fire: the count begins then.
    const beat = countBeat();
    const r = rig({ player: { x: FIRE.x + 20, z: FIRE.z } });
    expect(play(beat, r, 49.5)).toEqual([]);
    r.player = { x: FIRE.x + 5, z: FIRE.z };
    expect(play(beat, r, 60)).toEqual([{ t: 50, text: `${countWord(firstDay)}. Everyone is home.` }]);
  });

  test('outside dusk it never begins: by day, at night or at dawn', () => {
    for (const phase of ['day', 'night', 'dawn'] as const) expect(play(countBeat(), rig({ phase }), 60), phase).toEqual([]);
  });
});

// Stage 4 Task 7: with ending 11 in the book and everyone home, the count is twenty-one, and Dace notices first.
describe('the count with the twenty-first', () => {
  const book11: EndingsBook = { 11: { firstDay: 3, times: 1 } };
  const bothCame = (): PeopleState => {
    const p = livePeople(newPeople());
    setFlag(p, cameFlag('tove'), 18);
    setFlag(p, cameFlag('arlo'), 34);
    return p;
  };
  /** Like play, but any speaker: who said what, and when. */
  function hear(r: Rig, until: number, dt = 0.5): { t: number; who: string | null; text: string }[] {
    const beat = countBeat();
    const said: { t: number; who: string | null; text: string }[] = [];
    for (; r.t <= until; r.t += dt) {
      const out: StoryCue[] = [];
      beat.step(ctxOf(r, dt), [], out);
      for (const c of out) {
        if (c.kind !== 'say') throw new Error(`the count cued ${c.kind}`);
        said.push({ t: r.t, who: c.who, text: c.text });
      }
    }
    return said;
  }

  test('with ending 11 in the book: TWENTY_FIRST_SAY, in order, by who, COUNT_GAP apart, once', () => {
    const said = hear(rig({ day: 40, people: bothCame(), book: book11 }), 80);
    expect(said.map(({ who, text }) => ({ who, text }))).toEqual(TWENTY_FIRST_SAY);
    expect(said[0].t).toBe(COUNT_AT);
    for (let i = 1; i < said.length; i++) expect(said[i].t - said[i - 1].t).toBeGreaterThanOrEqual(COUNT_GAP);
  });

  test('with an empty book: Rook counts twenty, everyone home', () => {
    const said = hear(rig({ day: 40, people: bothCame() }), 80);
    expect(said.map(({ who, text }) => ({ who, text }))).toEqual(countLines(20, []).map((text) => ({ who: 'rook', text })));
  });
});

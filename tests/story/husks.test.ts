import { describe, expect, test } from 'vitest';
import { BASE_PROPS, BASE_SOLIDS } from '../../src/core/baseLayout';
import { OWN_HUSK } from '../../src/people/husks';
import { cameFlag } from '../../src/people/lives';
import { livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';
import type { StoryCtx, StoryCue, StoryInput } from '../../src/story/beat';
import type { EndingsBook } from '../../src/story/book';
import { COUNT_AT, twentyFirstComes } from '../../src/story/beats/count';
import { twentyFirstBeat } from '../../src/story/beats/husks';
import { makeBeats } from '../../src/story/beats/index';
import { catchEnding, LOOK_PROMPT, TWENTY_FIRST, TWENTY_FIRST_REACH, twentyFirstSpot } from '../../src/story/husks';

// Stage 4 Task 7: your own Husk's touch (ending 11) and the twenty-first at the dusk count (ending 19).

const FIRE = BASE_PROPS.find((p) => p.id === 'campfire')!;
/** Dusk begins 600 s into the cycle: 630 is dusk t 30. */
const DUSK_30 = 630;
const book11: EndingsBook = { 11: { firstDay: 3, times: 1 } };

const bothCame = (): PeopleState => {
  const p = livePeople(newPeople());
  setFlag(p, cameFlag('tove'), 18);
  setFlag(p, cameFlag('arlo'), 34);
  return p;
};

describe('catchEnding (Review Focus 4)', () => {
  test('your own Husk while you are not sprinting is 11; everything else is 10', () => {
    expect(catchEnding(OWN_HUSK, false)).toBe(11);
    expect(catchEnding(OWN_HUSK, true)).toBe(10);
    expect(catchEnding(13, false)).toBe(10);
    expect(catchEnding(null, false)).toBe(10);
  });
});

describe('the twenty-first and its spot', () => {
  test("it is Sol's Husk, 5.5 m from the fire, facing it, clear of the base, the same every time", () => {
    expect(TWENTY_FIRST).toBe(13);
    const s = twentyFirstSpot();
    expect(Math.abs(Math.hypot(s.x - FIRE.x, s.z - FIRE.z) - 5.5)).toBeLessThanOrEqual(0.01);
    const fx = Math.sin(s.yaw), fz = -Math.cos(s.yaw);
    const d = Math.hypot(FIRE.x - s.x, FIRE.z - s.z);
    expect(Math.abs(fx - (FIRE.x - s.x) / d)).toBeLessThan(1e-6);
    expect(Math.abs(fz - (FIRE.z - s.z) / d)).toBeLessThan(1e-6);
    for (const b of BASE_SOLIDS) {
      const clear = s.x <= b.minX - 0.5 || s.x >= b.maxX + 0.5 || s.z <= b.minZ - 0.5 || s.z >= b.maxZ + 0.5;
      expect(clear, JSON.stringify(b)).toBe(true);
    }
    expect(twentyFirstSpot()).toEqual(s);
  });
});

describe('twentyFirstComes (Review Focus 5)', () => {
  test('ending 11 in the book, 19 not, from day 2, at a count of twenty', () => {
    expect(twentyFirstComes(book11, bothCame(), 40, DUSK_30)).toBe(true);
    expect(twentyFirstComes({}, bothCame(), 40, DUSK_30)).toBe(false);
    expect(twentyFirstComes({ ...book11, 19: { firstDay: 5, times: 1 } }, bothCame(), 40, DUSK_30)).toBe(false);
    const noArlo = livePeople(newPeople());
    setFlag(noArlo, cameFlag('tove'), 18);
    expect(twentyFirstComes(book11, noArlo, 40, DUSK_30)).toBe(false);
    expect(twentyFirstComes(book11, bothCame(), 1, DUSK_30)).toBe(false);
  });
});

describe('twentyFirstBeat', () => {
  interface Rig { day: number; phase: 'day' | 'dusk' | 'night' | 'dawn'; t: number; book: EndingsBook; player: { x: number; z: number } }
  const people = bothCame();
  const spot = twentyFirstSpot();
  const rig = (over: Partial<Rig> = {}): Rig => ({
    day: 40, phase: 'dusk', t: 30, book: book11, player: { x: FIRE.x, z: FIRE.z }, ...over,
  });
  const ctxOf = (r: Rig): StoryCtx =>
    ({
      tp: { day: r.day, phase: r.phase, t: r.t }, dt: 0.5, people, book: r.book,
      player: { ...r.player, yaw: 0, cell: 0, crouched: false, sprinting: false, hidden: false, inBase: true },
      poses: [], talking: null,
    }) as unknown as StoryCtx;
  /** `d` m from the spot, on the side away from the fire. */
  const near = (d: number): { x: number; z: number } => {
    const dx = spot.x - FIRE.x, dz = spot.z - FIRE.z, l = Math.hypot(dx, dz);
    return { x: spot.x + (dx / l) * d, z: spot.z + (dz / l) * d };
  };
  const look: StoryInput[] = [{ kind: 'use', use: 'twentyfirst' }];

  test('at dusk t 30 the figure stands at the spot; before it, at night, or with the book not right, nothing', () => {
    expect(twentyFirstBeat().props!(ctxOf(rig()))).toEqual([{ id: 'husk21', state: 'standing', x: spot.x, z: spot.z, yaw: spot.yaw }]);
    expect(twentyFirstBeat().props!(ctxOf(rig({ t: COUNT_AT - 1 })))).toEqual([]);
    expect(twentyFirstBeat().props!(ctxOf(rig({ phase: 'night', t: 0 })))).toEqual([]);
    expect(twentyFirstBeat().props!(ctxOf(rig({ book: {} })))).toEqual([]);
    expect(twentyFirstBeat().props!(ctxOf(rig({ book: { ...book11, 19: { firstDay: 5, times: 1 } } })))).toEqual([]);
  });

  test('within 2.2 m it can be looked at; at 3 m not', () => {
    const uses = twentyFirstBeat().uses!(ctxOf(rig({ player: near(2) })));
    expect(uses).toHaveLength(1);
    expect(uses[0]).toMatchObject({ use: 'twentyfirst', reach: TWENTY_FIRST_REACH, prompt: LOOK_PROMPT, verb: 'Look' });
    expect(TWENTY_FIRST_REACH).toBe(2.2);
    expect(twentyFirstBeat().uses!(ctxOf(rig({ player: near(3) })))).toEqual([]);
  });

  test('a look is ending 19, once; a look before the figure stands is nothing', () => {
    const beat = twentyFirstBeat();
    const out: StoryCue[] = [];
    beat.step(ctxOf(rig({ player: near(1) })), look, out);
    beat.step(ctxOf(rig({ player: near(1), t: 31 })), look, out);
    expect(out).toEqual([{ kind: 'ending', n: 19, site: { site: twentyFirstSpot() } }]); // its movie's site (stage 10)
    const early: StoryCue[] = [];
    twentyFirstBeat().step(ctxOf(rig({ player: near(1), t: COUNT_AT - 1 })), look, early);
    expect(early).toEqual([]);
  });

  test('with the stolen gun out there is no count, so no twenty-first: no figure, no Look, and a look is nothing; put by again, it stands as ever (NF-2)', () => {
    let gunOut = true;
    const beat = twentyFirstBeat(() => gunOut);
    const c = ctxOf(rig({ player: near(1) }));
    const out: StoryCue[] = [];
    expect(beat.props!(c)).toEqual([]);
    expect(beat.uses!(c)).toEqual([]);
    beat.step(c, look, out);
    expect(out).toEqual([]);
    // The look that came to nothing spent nothing: with no gun out the same dusk has the figure, and the look is ending 19.
    gunOut = false;
    expect(beat.props!(c)).toHaveLength(1);
    expect(beat.uses!(c)).toHaveLength(1);
    beat.step(c, look, out);
    expect(out).toEqual([{ kind: 'ending', n: 19, site: { site: twentyFirstSpot() } }]);
  });
});

test("registration: the twenty-first's beat comes right after the count", () => {
  const ids = makeBeats().map((b) => b.id);
  expect(ids[ids.indexOf('count') + 1]).toBe('twentyfirst');
});

test("registration: the twenty-first reads the stolen-gun line as the count does: once the gun is taken, it stands at no dusk (NF-2)", () => {
  const dusk = { tp: { day: 40, phase: 'dusk', t: 30 }, dt: 0.5, people: bothCame(), book: book11, player: { x: FIRE.x, z: FIRE.z }, poses: [], talking: null } as unknown as StoryCtx;
  const beats = makeBeats();
  const twentyFirst = beats.find((b) => b.id === 'twentyfirst')!;
  expect(twentyFirst.props!(dusk)).toHaveLength(1);
  beats.find((b) => b.id === 'gun.line')!.step({} as StoryCtx, [{ kind: 'sceneDone', id: 'gunTaken', skipped: false }], []);
  expect(twentyFirst.props!(dusk)).toEqual([]);
  expect(twentyFirst.uses!(dusk)).toEqual([]);
});

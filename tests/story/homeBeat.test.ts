import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { cellCenter } from '../../src/core/grid';
import { createWorld } from '../../src/core/world';
import { huskHomes } from '../../src/people/husks';
import { hasFlag, livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';
import type { Beat, HuskView, Pt, StoryCtx, StoryCue } from '../../src/story/beat';
import { FEN_TIP, GOING_HOME, homeBeat } from '../../src/story/beats/home';
import { makeBeats, runBeats } from '../../src/story/beats/index';
import type { EndingsBook } from '../../src/story/book';
import { burrowStart } from '../../src/story/burrow';
import { newDeep } from '../../src/story/deep';
import { F, mission } from '../../src/story/ids';

// Stage 10 Task 6: following a Husk home is ending 13; with 13 in the book the hole stays open; and Fen's tip.

const world = createWorld(1);
const homes = huskHomes(world).map(cellCenter);
const H = homes[3];
const off = (dx: number): Pt => ({ x: H.x + dx, z: H.z });
const book13: EndingsBook = { 13: { firstDay: 4, times: 1 } };

interface Over { day?: number; t?: number; dt?: number; husks?: HuskView[]; player?: Pt; inBase?: boolean; people?: PeopleState; book?: EndingsBook }
const ctx = (o: Over = {}): StoryCtx =>
  ({
    world, tp: { day: o.day ?? 5, phase: 'night', t: o.t ?? 110 }, dt: o.dt ?? 0.1, people: o.people ?? livePeople(newPeople()), book: o.book ?? {},
    husks: o.husks ?? [],
    player: { ...(o.player ?? off(8)), yaw: 0, cell: 0, crouched: true, sprinting: false, hidden: false, inBase: o.inBase ?? false },
    poses: [], talking: null,
  }) as unknown as StoryCtx;
/** Husk 3, patrolling, `d` m east of its home. */
const husk3 = (d: number): HuskView => ({ id: 3, x: H.x + d, z: H.z, mode: 'patrol' });
const fenBack = (): PeopleState => {
  const p = livePeople(newPeople());
  setFlag(p, mission('memfen'), 3);
  return p;
};

/** The follow: Husk 3 sinks 1 m from home with the player 8 m off, then `n` steps of 0.1 s with it gone. Every cue. */
function follow(beat: Beat, o: Over = {}, n = 16): StoryCue[] {
  const out: StoryCue[] = [];
  beat.step(ctx({ ...o, husks: [husk3(1)] }), [], out);
  for (let i = 1; i <= n; i++) beat.step(ctx({ ...o, t: 110 + i * 0.1 }), [], out);
  return out;
}
const ending13: StoryCue = { kind: 'ending', n: 13, site: { site: { x: H.x, z: H.z, yaw: -Math.PI / 2 }, burrow: burrowStart() } };

describe('following a Husk home', () => {
  test('ending 13, once, filmed at the hole from the way you came and then below', () => {
    const deep = newDeep();
    const out = follow(homeBeat(deep));
    expect(out).toEqual([{ kind: 'sinkHusk', id: 3 }, ending13]);
    expect(deep.sunk).toBeNull();
  });

  test('seen, too far or in the base: it sinks with no ending', () => {
    const seen = homeBeat(newDeep());
    seen.step(ctx({ t: 60, husks: [{ ...husk3(10), mode: 'search' }] }), [], []);
    expect(follow(seen)).toEqual([{ kind: 'sinkHusk', id: 3 }]);
    expect(follow(homeBeat(newDeep()), { player: off(15) })).toEqual([{ kind: 'sinkHusk', id: 3 }]);
    expect(follow(homeBeat(newDeep()), { inBase: true })).toEqual([{ kind: 'sinkHusk', id: 3 }]);
  });

  test('a new night clears what the Husks saw', () => {
    const beat = homeBeat(newDeep());
    beat.step(ctx({ t: 60, husks: [{ ...husk3(10), mode: 'chase' }] }), [], []);
    expect(follow(beat)).toEqual([{ kind: 'sinkHusk', id: 3 }]);
    expect(follow(beat, { day: 6 })).toEqual([{ kind: 'sinkHusk', id: 3 }, ending13]);
  });
});

describe('with 13 in the book', () => {
  test('the hole stands open for 20 s, with no ending', () => {
    const deep = newDeep();
    const beat = homeBeat(deep);
    const out: StoryCue[] = [];
    beat.step(ctx({ book: book13, husks: [husk3(1)] }), [], out);
    let i = 1;
    for (; deep.sunk === null && i <= 16; i++) beat.step(ctx({ book: book13, t: 110 + i * 0.1 }), [], out);
    expect(deep.sunk).toEqual({ x: H.x, z: H.z, left: 20 });
    expect(out).toEqual([{ kind: 'sinkHusk', id: 3 }]);
    for (let k = 0; k < 190; k++, i++) beat.step(ctx({ book: book13, t: 110 + i * 0.1 }), [], out);
    expect(deep.sunk).not.toBeNull();
    for (let k = 0; k < 11; k++, i++) beat.step(ctx({ book: book13, t: 110 + i * 0.1 }), [], out);
    expect(deep.sunk).toBeNull();
    expect(out).toEqual([{ kind: 'sinkHusk', id: 3 }]);
  });
});

describe("at a held night's mark (SL-3)", () => {
  const HOLD = CONFIG.FINAL.holdAt;
  /** Husk 3 a step from home at the hold mark, with you close behind; then steps of 0.1 s with the clock standing still. */
  function atTheMark(deep: ReturnType<typeof newDeep>): StoryCue[] {
    const beat = homeBeat(deep);
    const out: StoryCue[] = [];
    beat.step(ctx({ book: book13, t: HOLD, husks: [husk3(1)] }), [], out);
    for (let i = 0; i < 16; i++) beat.step(ctx({ book: book13, t: HOLD }), [], out);
    return out;
  }

  test('a held night stops the Husks going home, as ever: nothing sinks, and no hole opens', () => {
    const deep = newDeep();
    expect(atTheMark(deep)).toEqual([]);
    expect(deep.sunk).toBeNull();
  });

  test("on the stolen-gun line's flight with only a Husk's home for a way on, they still go: it sinks, and its hole is left open", () => {
    const deep = { ...newDeep(), followHeld: true };
    expect(atTheMark(deep)).toEqual([{ kind: 'sinkHusk', id: 3 }]);
    expect(deep.sunk).toMatchObject({ x: H.x, z: H.z });
  });

  test("and Fen's tip and pointer go on with them", () => {
    const people = fenBack();
    const deep = { ...newDeep(), followHeld: true };
    const beat = homeBeat(deep);
    const c = ctx({ people, t: HOLD, husks: [husk3(10)] });
    const out: StoryCue[] = [];
    beat.step(c, [], out);
    expect(out).toContainEqual({ kind: 'toast', text: FEN_TIP });
    expect(beat.hud!(c)).toEqual({ target: { x: H.x + 10, z: H.z, label: GOING_HOME } });
  });
});

describe('Fen', () => {
  test('her tip comes once, on the first step the Husks go home, and the guide is pointed at one', () => {
    const people = fenBack();
    const beat = homeBeat(newDeep());
    const early: StoryCue[] = [];
    beat.step(ctx({ people, t: 100, husks: [husk3(10)] }), [], early);
    expect(early).toEqual([]);
    expect(beat.hud!(ctx({ people, t: 100, husks: [husk3(10)] }))).toEqual({});

    const out: StoryCue[] = [];
    const c = ctx({ people, husks: [husk3(10)] });
    beat.step(c, [], out);
    expect(out).toEqual([{ kind: 'home', id: 3, at: H }, { kind: 'toast', text: FEN_TIP }]);
    expect(hasFlag(people, F.fenTrack)).toBe(true);
    expect(beat.hud!(c)).toEqual({ target: { x: H.x + 10, z: H.z, label: GOING_HOME } });

    const later: StoryCue[] = [];
    beat.step(ctx({ people, t: 110.1, husks: [husk3(10)] }), [], later);
    beat.step(ctx({ people, day: 6, husks: [husk3(10)] }), [], later);
    expect(later.filter((q) => q.kind === 'toast')).toEqual([]);
  });

  test('the target goes with no objective, and not to a Husk that has had you', () => {
    const people = fenBack();
    const c = ctx({ people, husks: [husk3(10)] });
    const hud = runBeats([homeBeat(newDeep())], c, []).hud;
    expect(hud.objective).toBeNull();
    expect(hud.target).toEqual({ x: H.x + 10, z: H.z, label: GOING_HOME });
    const chased = ctx({ people, husks: [{ ...husk3(10), mode: 'chase' }] });
    expect(runBeats([homeBeat(newDeep())], chased, []).hud.target).toBeUndefined();
  });

  test('without her there is no tip and no target, but the follow is still ending 13', () => {
    const people = livePeople(newPeople());
    const beat = homeBeat(newDeep());
    const c = ctx({ people, husks: [husk3(10)] });
    const out: StoryCue[] = [];
    beat.step(c, [], out);
    expect(out).toEqual([{ kind: 'home', id: 3, at: H }]);
    expect(beat.hud!(c)).toEqual({});
    expect(hasFlag(people, F.fenTrack)).toBe(false);
    expect(follow(homeBeat(newDeep()), { people })).toEqual([{ kind: 'sinkHusk', id: 3 }, ending13]);
  });
});

test("registration: the beats' list holds deep.home once", () => {
  expect(makeBeats().filter((b) => b.id === 'deep.home')).toHaveLength(1);
  expect(homeBeat(newDeep()).id).toBe('deep.home');
});

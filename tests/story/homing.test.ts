import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { Phase } from '../../src/core/clock';
import { cellCenter } from '../../src/core/grid';
import type { HuskMode } from '../../src/core/husk';
import { createWorld } from '../../src/core/world';
import { huskHomes } from '../../src/people/husks';
import type { HuskView, Pt, StoryCtx, StoryCue } from '../../src/story/beat';
import {
  FOLLOW_AFTER, FOLLOW_NEAR, HOMEWARD, HOME_EVERY, HOME_REACH, SEEN_MODES, SUNK_FOR, TRACK_NEAR,
  homeStep, homeward, newHomeWatch, trackable, type HomeWatch,
} from '../../src/story/homing';

// Stage 10 Task 6: the Husks walk home before dawn, and what counts as following one unseen.

const world = createWorld(1);
const homes = huskHomes(world).map(cellCenter);
const H = homes[3];
const off = (dx: number, dz = 0): Pt => ({ x: H.x + dx, z: H.z + dz });

type Ctx = Pick<StoryCtx, 'tp' | 'dt' | 'husks' | 'player'>;
interface Over { day?: number; phase?: Phase; t?: number; dt?: number; husks?: HuskView[]; player?: Pt; inBase?: boolean }
const ctx = (o: Over = {}): Ctx => ({
  tp: { day: o.day ?? 5, phase: o.phase ?? 'night', t: o.t ?? 110 },
  dt: o.dt ?? 0.1,
  husks: o.husks ?? [],
  player: { ...(o.player ?? off(8)), yaw: 0, cell: 0, crouched: true, sprinting: false, hidden: false, inBase: o.inBase ?? false },
});
const husk = (at: Pt, mode: HuskMode = 'patrol', id = 3): HuskView => ({ id, x: at.x, z: at.z, mode });

/** `n` more steps of 0.1 s with the sunk Husk gone from the night: every spot homeStep gave. */
function after(w: HomeWatch, n: number, o: Over = {}): Pt[] {
  const got: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const p = homeStep(w, ctx({ ...o, t: 110.1 + i * 0.1 }), homes, []);
    if (p) got.push(p);
  }
  return got;
}

test('the numbers', () => {
  expect([HOMEWARD, HOME_EVERY, HOME_REACH, FOLLOW_NEAR, FOLLOW_AFTER, SUNK_FOR, TRACK_NEAR]).toEqual([45, 3, 1.2, 14, 1.5, 20, 30]);
  expect([...SEEN_MODES].sort()).toEqual(['chase', 'flush', 'search']);
});

describe('homeward', () => {
  test("the night's last 45 s, until the held-night mark, and never by day", () => {
    expect(homeward({ day: 5, phase: 'night', t: 104.9 })).toBe(false);
    expect(homeward({ day: 5, phase: 'night', t: 105 })).toBe(true);
    expect(homeward({ day: 5, phase: 'night', t: 147.9 })).toBe(true);
    expect(homeward({ day: 5, phase: 'night', t: 148 })).toBe(false);
    for (const phase of ['day', 'dusk', 'dawn'] as const) expect(homeward({ day: 5, phase, t: 110 })).toBe(false);
  });

  test("held (the stolen-gun line's flight on the Husks' road): the hold mark does not stop it, and nothing else changes (SL-3)", () => {
    expect(homeward({ day: 5, phase: 'night', t: 104.9 }, true)).toBe(false);
    expect(homeward({ day: 5, phase: 'night', t: 105 }, true)).toBe(true);
    expect(homeward({ day: 5, phase: 'night', t: 148 }, true)).toBe(true);
    for (const phase of ['day', 'dusk', 'dawn'] as const) expect(homeward({ day: 5, phase, t: 148 }, true)).toBe(false);
  });

  test('at the hold mark a Husk is sent home, sinks there and is followed only when held', () => {
    const at = { t: CONFIG.FINAL.holdAt };
    const stopped: StoryCue[] = [];
    const w0 = newHomeWatch();
    homeStep(w0, ctx({ ...at, husks: [husk(off(10))] }), homes, stopped);
    homeStep(w0, ctx({ ...at, husks: [husk(off(1))] }), homes, stopped);
    expect(stopped).toEqual([]);
    expect(w0.pending).toBeNull();

    const held: StoryCue[] = [];
    const w = newHomeWatch();
    homeStep(w, ctx({ ...at, husks: [husk(off(10))] }), homes, held, true);
    expect(held).toEqual([{ kind: 'home', id: 3, at: H }]);
    homeStep(w, ctx({ ...at, husks: [husk(off(1))] }), homes, held, true);
    expect(held.at(-1)).toEqual({ kind: 'sinkHusk', id: 3 });
    expect(w.pending).toEqual({ x: H.x, z: H.z, left: FOLLOW_AFTER });
    // The clock stands still at the mark, and the wait still runs down on the step's own seconds.
    let got: Pt | null = null;
    for (let i = 0; i < 16 && !got; i++) got = homeStep(w, ctx({ ...at }), homes, [], true);
    expect(got).toEqual({ x: H.x, z: H.z });
  });
});

describe('sent home', () => {
  test('a Husk out is sent to its own burrow, and again every 3 s', () => {
    const w = newHomeWatch();
    const husks = [husk(off(10))];
    const out: StoryCue[] = [];
    expect(homeStep(w, ctx({ husks, dt: 0.5 }), homes, out)).toBeNull();
    expect(out).toEqual([{ kind: 'home', id: 3, at: H }]);
    for (let i = 1; i <= 5; i++) homeStep(w, ctx({ husks, dt: 0.5, t: 110 + i * 0.5 }), homes, out);
    expect(out).toHaveLength(1);
    homeStep(w, ctx({ husks, dt: 0.5, t: 113 }), homes, out);
    expect(out).toEqual([{ kind: 'home', id: 3, at: H }, { kind: 'home', id: 3, at: H }]);
  });

  test('before the last stretch nobody is sent', () => {
    const out: StoryCue[] = [];
    homeStep(newHomeWatch(), ctx({ husks: [husk(off(10))], t: 100 }), homes, out);
    expect(out).toEqual([]);
  });

  test('one on your trail, or driven back, is left alone', () => {
    for (const mode of ['chase', 'flush', 'stunned', 'flee'] as const) {
      const out: StoryCue[] = [];
      homeStep(newHomeWatch(), ctx({ husks: [husk(off(10), mode), husk(off(0.5), mode, 3)] }), homes, out);
      expect(out, mode).toEqual([]);
    }
  });

  test("a Husk with no home (debug H's) is left alone", () => {
    const out: StoryCue[] = [];
    homeStep(newHomeWatch(), ctx({ husks: [husk(off(10), 'patrol', homes.length)] }), homes, out);
    expect(out).toEqual([]);
  });
});

describe('followed', () => {
  test('it sinks at home, and 1.5 s on the spot is given, once', () => {
    const w = newHomeWatch();
    const out: StoryCue[] = [];
    expect(homeStep(w, ctx({ husks: [husk(off(1))] }), homes, out)).toBeNull();
    expect(out).toEqual([{ kind: 'sinkHusk', id: 3 }]);
    expect(w.pending).toEqual({ x: H.x, z: H.z, left: FOLLOW_AFTER });
    expect(after(w, 10)).toEqual([]);
    expect(after(w, 6)).toEqual([H]);
    expect(after(w, 30)).toEqual([]);
  });

  test('a sunk Husk still in the views is not sunk again', () => {
    const w = newHomeWatch();
    const out: StoryCue[] = [];
    const husks = [husk(off(1))];
    homeStep(w, ctx({ husks }), homes, out);
    homeStep(w, ctx({ husks, t: 110.1 }), homes, out);
    expect(out).toEqual([{ kind: 'sinkHusk', id: 3 }]);
  });
});

describe('not followed', () => {
  const sinks = (w: HomeWatch, o: Over = {}): void => {
    const out: StoryCue[] = [];
    expect(homeStep(w, ctx({ husks: [husk(off(1))], ...o }), homes, out)).toBeNull();
    expect(out).toEqual([{ kind: 'sinkHusk', id: 3 }]);
    expect(w.pending).toBeNull();
    expect(after(w, 16, o)).toEqual([]);
  };

  test('it searched for you earlier the same night', () => {
    const w = newHomeWatch();
    homeStep(w, ctx({ husks: [husk(off(10), 'search')], t: 60 }), homes, []);
    sinks(w);
  });

  test('you are 15 m off', () => sinks(newHomeWatch(), { player: off(15) }));

  test('you are in the base', () => sinks(newHomeWatch(), { inBase: true }));
});

// Stage 10 Task 9. A Husk sent home walks as to a lure, and turns to 'search' the step it gets within
// CONFIG.HUSK.arrive (0.5 m) of the point. At a normal frame it is seen inside HOME_REACH (1.2 m) first, and sinks
// still walking; one long step can carry it from outside 1.2 m to its arrival, and that search is not one for you.
describe('the sink wins at any frame time', () => {
  test("one long step from outside the reach to its arrival: 'search' at its own burrow, sent there, is the walk's end. It sinks unseen and the follow counts", () => {
    expect(CONFIG.HUSK.arrive).toBeLessThan(HOME_REACH);
    const w = newHomeWatch();
    const out: StoryCue[] = [];
    expect(homeStep(w, ctx({ husks: [husk(off(1.5))], dt: 0.5 }), homes, out)).toBeNull();
    expect(out).toEqual([{ kind: 'home', id: 3, at: H }]); // 1.5 m out: sent, not sunk
    // 0.5 s on, at its walk of 2.5 m/s: 0.25 m from the point, arrived, and searching.
    out.length = 0;
    expect(homeStep(w, ctx({ husks: [husk(off(0.25), 'search')], dt: 0.5, t: 110.5 }), homes, out)).toBeNull();
    expect(out).toEqual([{ kind: 'sinkHusk', id: 3 }]);
    expect(w.seen.has(3)).toBe(false);
    expect(w.pending).toEqual({ x: H.x, z: H.z, left: FOLLOW_AFTER });
    expect(after(w, 16)).toEqual([H]);
  });

  test('a search anywhere else counts as ever, sent or not: it has had you, and its sinking is no follow', () => {
    const w = newHomeWatch();
    homeStep(w, ctx({ husks: [husk(off(6))] }), homes, []); // sent
    homeStep(w, ctx({ husks: [husk(off(3), 'search')], t: 110.1 }), homes, []); // and searching, 3 m from home
    expect(w.seen.has(3)).toBe(true);
    const out: StoryCue[] = [];
    homeStep(w, ctx({ husks: [husk(off(1))], t: 110.2 }), homes, out);
    expect(out).toEqual([{ kind: 'sinkHusk', id: 3 }]);
    expect(w.pending).toBeNull();
    expect(after(w, 16)).toEqual([]);
  });

  test('a search at its burrow by a Husk never sent there is a search for you: seen, and sunk with no follow', () => {
    const w = newHomeWatch();
    const out: StoryCue[] = [];
    homeStep(w, ctx({ husks: [husk(off(0.3), 'search')] }), homes, out); // the last stretch begins with it searching at home
    expect(w.seen.has(3)).toBe(true);
    expect(out).toEqual([{ kind: 'sinkHusk', id: 3 }]);
    expect(w.pending).toBeNull();
  });

  test('a chase or a flush at its burrow is never the arrival: seen, and not sunk while it has you', () => {
    for (const mode of ['chase', 'flush'] as const) {
      const w = newHomeWatch();
      homeStep(w, ctx({ husks: [husk(off(6))] }), homes, []); // sent
      const out: StoryCue[] = [];
      homeStep(w, ctx({ husks: [husk(off(0.3), mode)], t: 110.1 }), homes, out);
      expect(w.seen.has(3), mode).toBe(true);
      expect(out, mode).toEqual([]);
    }
  });

  test('before the last stretch, and once the night is held, a search at its burrow counts: nobody is walking home then', () => {
    for (const t of [60, CONFIG.FINAL.holdAt]) {
      const w = newHomeWatch();
      w.day = 5;
      w.sentAgo.set(3, 1); // sent earlier (a held night stops the walk home part-way)
      homeStep(w, ctx({ husks: [husk(off(0.3), 'search')], t }), homes, []);
      expect(w.seen.has(3), `t ${t}`).toBe(true);
    }
  });
});

test('a new night clears the watch, so the next follow counts', () => {
  const w = newHomeWatch();
  homeStep(w, ctx({ husks: [husk(off(10), 'chase')], t: 60 }), homes, []);
  homeStep(w, ctx({ husks: [husk(off(1))] }), homes, []);
  expect([...w.seen]).toEqual([3]);
  expect(w.pending).toBeNull();
  const out: StoryCue[] = [];
  homeStep(w, ctx({ day: 6, husks: [husk(off(1))] }), homes, out);
  expect(out).toEqual([{ kind: 'sinkHusk', id: 3 }]);
  expect(w.seen.size).toBe(0);
  expect(after(w, 16, { day: 6 })).toEqual([H]);
});

describe('trackable', () => {
  test('the nearest Husk within 30 m that is neither seen nor sunk', () => {
    const w = newHomeWatch();
    const near = husk(off(10), 'patrol', 3), nearer = husk(off(9), 'patrol', 4), far = husk(off(40), 'patrol', 5);
    const c = ctx({ husks: [far, near, nearer], t: 100 });
    expect(trackable(w, c)).toBe(nearer);
    w.seen.add(4);
    expect(trackable(w, c)).toBe(near);
    w.sunk.add(3);
    expect(trackable(w, c)).toBeNull();
  });
});

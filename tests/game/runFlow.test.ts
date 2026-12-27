import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { pagesFound } from '../../src/story/terminal';
import { GameClock, type TimePoint } from '../../src/core/clock';
import { CELL_COUNT, EDGE_COUNT, N, YARD_CENTRE, anchorOf, cellCenter, cellIdx, edgeBetween, edgeCenter, worldToCell } from '../../src/core/grid';
import { BEDROLL_ANCHOR, ROOM_WAKE, SHELTER, footprint } from '../../src/core/baseLayout';
import { newRun } from '../../src/core/rules';
import { inSealed } from '../../src/core/sealed';
import { deathSave, loadSlot, saveSlot, slotSummaries, type KV } from '../../src/core/save';
import { createWorld } from '../../src/core/world';
import { liveBoxSource, staticBoxSource, type BoxSource } from '../../src/game/collision';
import {
  CHASE_TIPS, DEATH_CAPTION, SAVE_REFUSED, SaveWarning, continueSpot, countsCatch, continueTime, dawnCrossed, dawnSave, deathReload, endingActions, holdClock, reloadCaption,
  runFlow, startSave, startStored, trappedAt, POCKET_PAGES,
  type DeathReload, type FlowState,
} from '../../src/game/runFlow';
import { newPlayer, stepPlayer, wakeUp } from '../../src/game/player';
import { becomeRunner, grantForecast, newRunner } from '../../src/people/runner';
import { applyTrust, livePeople, newPeople, peopleAtDawn, setFlag, snapshotPeople } from '../../src/people/state';
import { newStory, type StorySave } from '../../src/story/state';
import { BOOK_IDS, endingDef } from '../../src/story/endings';
import { hudDay } from '../../src/ui/hud';

/** The core door's pose while the run has it shut (coreDoorPoseAt). */
const SHUT_POSE = 1;

/** A maze cell, three diagonally out from the Yard's north-west corner. */
const OUTSIDE = cellIdx(CONFIG.YARD_MIN - 3, CONFIG.YARD_MIN - 3);
/** A maze cell standing in for a vault, and its neighbour to the south. */
const VAULT = cellIdx(CONFIG.YARD_MIN - 6, CONFIG.YARD_MIN - 6);
const BESIDE_VAULT = cellIdx(CONFIG.YARD_MIN - 6, CONFIG.YARD_MIN - 5);
const state = (o: Partial<FlowState> = {}): FlowState => ({ status: 'playing', playerCell: OUTSIDE, caughtTonight: false, ...o });
const night = (day: number, t = 140): TimePoint => ({ day, phase: 'night', t });

describe('dawn', () => {
  test('after a night outside the Yard: it counts, and the run saves at this cycle', () => {
    expect(runFlow({ kind: 'dawn', cycle: 3 }, state())).toEqual([{ kind: 'dawn', cycle: 3, nightOutside: true }, { kind: 'save', cycle: 3 }]);
  });

  test('after a night in the Yard, off the grid, or caught tonight: it does not count', () => {
    for (const s of [state({ playerCell: YARD_CENTRE }), state({ playerCell: -1 }), state({ caughtTonight: true })]) {
      expect(runFlow({ kind: 'dawn', cycle: 2 }, s)).toEqual([{ kind: 'dawn', cycle: 2, nightOutside: false }, { kind: 'save', cycle: 2 }]);
    }
  });

  test('the dawns of day 7 and every later day save too: the run has no last dawn', () => {
    for (const cycle of [7, 8, 40]) {
      expect(runFlow({ kind: 'dawn', cycle }, state())).toEqual([{ kind: 'dawn', cycle, nightOutside: true }, { kind: 'save', cycle }]);
    }
  });

  test('a dawn after the run is over never saves', () => {
    expect(runFlow({ kind: 'dawn', cycle: 2 }, state({ status: 'won' })).at(-1)).toEqual({ kind: 'clearSave' });
  });
});

describe('the dawn action carries the cycle it ends', () => {
  test("from the clock's dawn, a wake and a jump over a dawn", () => {
    // The clock's own: the dawn its night 3 runs into is cycle 3's (Game hands the phase event's day to the flow).
    const clock = new GameClock([], night(3, CONFIG.NIGHT - 0.5));
    const e = clock.advance(1).find((x) => x.type === 'phase' && x.phase === 'dawn');
    expect(e).toEqual({ type: 'phase', phase: 'dawn', day: 3 });
    expect(runFlow({ kind: 'dawn', cycle: e!.type === 'phase' ? e!.day : 0 }, state())[0]).toEqual({ kind: 'dawn', cycle: 3, nightOutside: true });
    // A wake: sleep on night 5 wakes at cycle 5's dawn, and that dawn ends cycle 5.
    const slept = runFlow({ kind: 'sleep', night: 5 }, state({ playerCell: YARD_CENTRE }));
    expect(slept.filter((a) => a.kind === 'dawn')).toEqual([{ kind: 'dawn', cycle: 5, nightOutside: false }]);
    // A jump over a dawn (debug N, night 6 to night 7): the dawn it crossed ends cycle 6, though the clock reads day 7.
    const to = night(7, 2);
    const cycle = dawnCrossed(night(6), to)!;
    expect(runFlow({ kind: 'dawn', cycle }, state())[0]).toEqual({ kind: 'dawn', cycle: 6, nightOutside: true });
    expect(to.day).toBe(7);
  });

  test('the beds grow on the dawn action, before its save: a reload right after the dawn has the grown field', () => {
    // Game carries the actions out in runFlow's order: 'dawn' grows the beds (peopleAtDawn, with its cycle), then
    // 'save' snapshots the people. Field 2 was sown and watered on cycle 4, one dawn short of ripe.
    const people = livePeople(newPeople());
    people.beds[1] = { stage: 'sown', growth: CONFIG.CROPS.growDays - 1, wateredOn: 4 };
    const saves: ReturnType<typeof dawnSave>[] = [];
    const acts = runFlow({ kind: 'dawn', cycle: 4 }, state());
    expect(acts.map((a) => a.kind)).toEqual(['dawn', 'save']);
    for (const a of acts) {
      if (a.kind === 'dawn') peopleAtDawn(people, a.cycle);
      if (a.kind === 'save') saves.push(dawnSave(77, a.cycle, newRun(), newPlayer(YARD_CENTRE), new Array<number>(CELL_COUNT).fill(-1), people, newRunner()));
    }
    expect(saves).toHaveLength(1);
    expect(saves[0].people.beds[1]).toEqual({ stage: 'ripe', growth: CONFIG.CROPS.growDays, wateredOn: 0 }); // the dawn took the water up
    // So does a sleep's dawn: the wake, then the dawn, then the save.
    const slept = livePeople(newPeople());
    slept.beds[1] = { stage: 'sown', growth: 0, wateredOn: 5 };
    let saved: ReturnType<typeof dawnSave> | null = null;
    for (const a of runFlow({ kind: 'sleep', night: 5 }, state({ playerCell: YARD_CENTRE }))) {
      if (a.kind === 'dawn') peopleAtDawn(slept, a.cycle);
      if (a.kind === 'save') saved = dawnSave(77, a.cycle, newRun(), newPlayer(YARD_CENTRE), new Array<number>(CELL_COUNT).fill(-1), slept, newRunner());
    }
    expect(saved!.people.beds[1].growth).toBe(1);
  });
});

describe('caught', () => {
  test('a catch is no ending (beta spec §7.1): one more catch, and a rollback', () => {
    expect(runFlow({ kind: 'caught', night: 9 }, state())).toEqual([{ kind: 'countCaught' }, { kind: 'reload' }]);
    expect(runFlow({ kind: 'caught', night: 4 }, state())).toEqual([{ kind: 'countCaught' }, { kind: 'reload' }]);
  });

  test('on every night, in the Yard or out, the same: one more catch and a reload; it never ends the run or saves', () => {
    for (const night of [1, 3, 6, 7, 8, 40]) {
      for (const s of [state(), state({ playerCell: YARD_CENTRE }), state({ caughtTonight: true })]) {
        expect(runFlow({ kind: 'caught', night }, s)).toEqual([{ kind: 'countCaught' }, { kind: 'reload' }]);
      }
    }
  });

  test('sealed in a vault on night 8: the shut door starts a catch, and that catch reloads as on any night', () => {
    const vaultCell = VAULT;
    expect(runFlow({ kind: 'vaultClosed', vaultCell, god: false }, state({ playerCell: vaultCell }))).toEqual([{ kind: 'catch' }]);
    const after = runFlow({ kind: 'caught', night: 8 }, state({ playerCell: vaultCell }));
    expect(after).toEqual([{ kind: 'countCaught' }, { kind: 'reload' }]);
    expect(after.some((a) => a.kind === 'ending' || a.kind === 'save' || a.kind === 'clearSave')).toBe(false);
  });

  test('the fade reads "Rollback." (S6.3 b, beta spec §7.1)', () => {
    expect(DEATH_CAPTION).toBe('Rollback.');
  });
});

describe('a death with only the start save reloads the morning of day 1 (Review Focus 2)', () => {
  test('the New Game save: cycle 0, pages 1 and 2 in your pocket and nothing else found, nothing seen, the core door shut, no spot', () => {
    const s = startSave(123);
    // Beta spec §10.5: "In your pocket at the start" your v0.1 and v0.2 backgrounds, pages 1 and 2 (beta stage 14:
    // without them the terminal never opened, so Write Yourself could not be reached).
    const pages = new Array<boolean>(CONFIG.PAGES).fill(false).map((_, i) => i < 2);
    expect(s).toEqual({
      v: 4, seed: 123, cycle: 0, pages, caught: 0, nightsOutside: 0,
      seen: new Array<number>(CELL_COUNT).fill(-1), coreDoorOpen: false, people: newPeople(), runner: newRunner(), story: newStory(),
    });
    expect('pos' in s).toBe(false);
  });

  test('pages 1 and 2 are in your pocket from the start (beta §10.5, S14; beta 15a): the terminal counts them', () => {
    expect(POCKET_PAGES).toBe(2);
    const s = startSave(5);
    expect(s.pages.slice(0, 3)).toEqual([true, true, false]);
    expect(pagesFound(s.pages)).toBe(2);
  });

  test('startSave writes v4 with a new runner', () => {
    const s = startSave(123);
    expect(s.v).toBe(4);
    expect(s.runner).toEqual(newRunner());
    // Each New Game's block is its own: one run passing the test never reaches another's start save.
    const other = startSave(123);
    becomeRunner(s.runner, 6, 25);
    expect(other.runner).toEqual(newRunner());
  });

  test('startSave(seed, body) carries the body; without one the save has no body key', () => {
    expect(startSave(1, 'woman').body).toBe('woman');
    expect(startSave(1, 'man').body).toBe('man');
    expect('body' in startSave(1)).toBe(false);
  });

  test('cycle 0 resumes in the afternoon of day 1, in your room, as a New Game starts', () => {
    expect(continueTime(0)).toEqual({ day: 1, phase: 'day', t: CONFIG.FIRST_DAY_START });
    // Afternoon: past halfway through the day, with time left for the opening, a duty and supper before dusk.
    expect(CONFIG.FIRST_DAY_START).toBeGreaterThanOrEqual(CONFIG.DAY / 2);
    expect(CONFIG.DAY - CONFIG.FIRST_DAY_START).toBeGreaterThanOrEqual(240);
    expect(hudDay(continueTime(0))).toBe(1);
    expect(continueSpot(startSave(5).pos, () => [], () => false)).toEqual({ ...ROOM_WAKE });
  });

  test('the New Game writes it to its slot, and caught on night 1 the reload finds it there on the same seed', () => {
    const m = new Map<string, string>();
    const kv: KV = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
    expect(saveSlot(kv, 2, startSave(77), [])).toBe(true);
    expect(runFlow({ kind: 'caught', night: 1 }, state()).at(-1)).toEqual({ kind: 'reload' });
    const back = loadSlot(kv, 2)!;
    expect(back).toEqual(startSave(77));
    expect(continueTime(back.cycle)).toEqual({ day: 1, phase: 'day', t: CONFIG.FIRST_DAY_START });
    expect(slotSummaries(kv)[1]).toEqual({ slot: 2, day: 1, seed: 77 });
  });
});

describe('sealed', () => {
  test('a vault shutting with the player inside starts a catch; outside it, or in god mode, nothing happens', () => {
    const vaultCell = VAULT;
    expect(runFlow({ kind: 'vaultClosed', vaultCell, god: false }, state({ playerCell: vaultCell }))).toEqual([{ kind: 'catch' }]);
    expect(runFlow({ kind: 'vaultClosed', vaultCell, god: false }, state({ playerCell: BESIDE_VAULT }))).toEqual([]);
    expect(runFlow({ kind: 'vaultClosed', vaultCell, god: true }, state({ playerCell: vaultCell }))).toEqual([]);
  });
});

describe('sleep', () => {
  test('on night 6: wake at this cycle\'s dawn where the bedroll is, and save at it', () => {
    expect(runFlow({ kind: 'sleep', night: 6 }, state({ playerCell: YARD_CENTRE }))).toEqual([
      { kind: 'wake', cycle: 6 },
      { kind: 'dawn', cycle: 6, nightOutside: false },
      { kind: 'save', cycle: 6 },
    ]);
  });

  test('on night 7: wake at dawn 7 and save it, as on any night; the run goes on', () => {
    expect(runFlow({ kind: 'sleep', night: 7 }, state({ playerCell: YARD_CENTRE }))).toEqual([
      { kind: 'wake', cycle: 7 },
      { kind: 'dawn', cycle: 7, nightOutside: false },
      { kind: 'save', cycle: 7 },
    ]);
  });

  test('a sleep wakes you standing (ruling P2-R21), as a new run, a Continue and a reload start', () => {
    const p = newPlayer(YARD_CENTRE);
    stepPlayer(p, { forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: true }, () => [], 1 / 60);
    expect(p.crouched).toBe(true); // lay down on the bedroll crouched
    const save = dawnSave(77, 5, newRun(), p, new Array<number>(CELL_COUNT).fill(-1), livePeople(newPeople()), newRunner());
    expect(JSON.stringify(save)).not.toMatch(/crouch/); // saved even while crouched, no save keeps a crouch
    const [wake] = runFlow({ kind: 'sleep', night: 5 }, state({ playerCell: YARD_CENTRE }));
    expect(wake).toEqual({ kind: 'wake', cycle: 5 });
    wakeUp(p); // Game's wake: the clock to dawn, and the player up
    expect(p.crouched).toBe(false);
    // A new run, a Continue and a death's reload make a new player and put only the saved spot over it.
    expect(newPlayer(YARD_CENTRE).crouched).toBe(false);
    expect(Object.assign(newPlayer(YARD_CENTRE), continueSpot(save.pos, () => [], () => false)).crouched).toBe(false);
  });
});

test('the dusk save and the bridge are gone (stage 6): no export writes one', async () => {
  const flow = await import('../../src/game/runFlow');
  expect('finalSave' in flow).toBe(false);
  expect('bridgeEnding' in flow).toBe(false);
});

describe('endings in the flow (beta stage 01)', () => {
  test('a catch is no ending: no win, no end screen and no retry are left in the flow', async () => {
    const flow = await import('../../src/game/runFlow');
    expect('retrySave' in flow).toBe(false);
    expect(runFlow({ kind: 'caught', night: 1 }, state()).map((a) => a.kind)).toEqual(['countCaught', 'reload']);
  });

  test("an ending records it, then goes on as its After says: a Rollback reloads, Back to day 1 and Reinstall restart", () => {
    expect(endingActions('nowall')).toEqual([{ kind: 'ending', id: 'nowall' }, { kind: 'reload' }]);
    expect(endingActions('late')).toEqual([{ kind: 'ending', id: 'late' }, { kind: 'reload' }]);
    expect(endingActions('idle')).toEqual([{ kind: 'ending', id: 'idle' }, { kind: 'day1' }]);
    expect(runFlow({ kind: 'story', id: 'ship' }, state())).toEqual([{ kind: 'ending', id: 'ship' }, { kind: 'reinstall' }]);
    for (const id of BOOK_IDS) {
      const after = endingDef(id).after;
      expect(endingActions(id)[1], id).toEqual({ kind: after === 'rollback' ? 'reload' : after });
    }
  });

  test('a New Game\'s start save carries its test number on the story block; none is 0', () => {
    expect(startSave(5).story).toMatchObject({ test: 0, idles: 0, opener: null });
    expect(startSave(5, 'woman', 12).story).toMatchObject({ test: 12, idles: 0, opener: null });
  });

  test('deathReload carries the ending it comes after', () => {
    expect(deathReload(true, [], false, { id: 'crash', first: true }).ending).toEqual({ id: 'crash', first: true });
  });

  test("reloadCaption: the ending's name after an ending, else DEATH_CAPTION", () => {
    expect(reloadCaption(deathReload(true, [], false, { id: 'crash', first: false }))).toBe('Not Responding');
    expect(reloadCaption(deathReload(true, [], false, null))).toBe(DEATH_CAPTION);
    expect(reloadCaption(null)).toBe(DEATH_CAPTION);
  });

  test('a catch on the chase night: a new tip each time, never one twice, then the plain caption', () => {
    const none = deathReload(true, [], false, null);
    const said = [1, 2, 3].map((n) => reloadCaption(none, n));
    expect(said).toEqual([...CHASE_TIPS]);
    expect(new Set(said).size).toBe(3);
    expect(reloadCaption(none, 4)).toBe(DEATH_CAPTION);
  });

  test('countsCatch: only a reload with no ending counts a catch', () => {
    expect(countsCatch(null)).toBe(true);
    expect(countsCatch({ id: 'double', first: true })).toBe(false);
    expect(countsCatch({ id: 'idle', first: true })).toBe(false);
  });
});

describe('the held night (C24)', () => {
  const { holdAt } = CONFIG.FINAL;

  test('holdClock stops at night 148 while held and runs otherwise', () => {
    expect(holdAt).toBe(148);
    const dt = 1 / 60;
    // Held: the night runs up to the hold and no further, however long the step.
    expect(holdClock(night(41, 100), dt, holdAt)).toBe(dt);
    expect(holdClock(night(41, holdAt - 0.01), dt, holdAt)).toBeCloseTo(0.01, 10);
    expect(holdClock(night(41, holdAt - 0.01), 6, holdAt)).toBeCloseTo(0.01, 10); // Alt+3's x60 step
    expect(holdClock(night(41, holdAt), dt, holdAt)).toBe(0);
    expect(holdClock(night(41, holdAt + 1), dt, holdAt)).toBe(0); // never back in time
    // Only the night holds: the dusk, the day and the dawn run on, held or not.
    for (const phase of ['day', 'dusk', 'dawn'] as const) expect(holdClock({ day: 41, phase, t: holdAt + 1 }, dt, holdAt), phase).toBe(dt);
    // Not held: every night runs to its dawn.
    expect(holdClock(night(41, holdAt), dt, null)).toBe(dt);
    expect(holdClock(night(41, holdAt + 1), dt, null)).toBe(dt);
  });

  test('a clock stepped through the held night stands at 148 and never reaches the dawn', () => {
    const clock = new GameClock([], { day: 41, phase: 'dusk', t: 0 });
    for (let i = 0; i < (CONFIG.DUSK + CONFIG.NIGHT) * 10 + 100; i++) clock.advance(holdClock(clock.timePoint(), 0.1, holdAt));
    expect(clock.timePoint()).toMatchObject({ day: 41, phase: 'night' });
    expect(clock.timePoint().t).toBeCloseTo(holdAt, 9);
  });
});

describe('debug N across a dawn (M4)', () => {
  test('a jump from one night to the next crosses the earlier night\'s dawn', () => {
    expect(dawnCrossed(night(3), night(4, 2))).toBe(3);
    expect(dawnCrossed(night(6), night(7, 2))).toBe(6);
  });

  test('jumps that cross no dawn', () => {
    expect(dawnCrossed({ day: 3, phase: 'day', t: 10 }, night(3, 2))).toBeNull();
    expect(dawnCrossed({ day: 3, phase: 'dusk', t: 10 }, night(3, 2))).toBeNull();
    expect(dawnCrossed(night(3, 10), night(3, 70))).toBeNull();
    expect(dawnCrossed({ day: 3, phase: 'dawn', t: 5 }, night(4, 2))).toBeNull(); // that dawn already came through
  });

  test('the crossed dawn saves its own cycle: night 6 to night 7 saves cycle 6', () => {
    const cycle = dawnCrossed(night(6), night(7, 2))!;
    expect(runFlow({ kind: 'dawn', cycle }, state()).at(-1)).toEqual({ kind: 'save', cycle: 6 });
  });
});

describe('Continue (M9)', () => {
  const spawn = { ...ROOM_WAKE };

  test('resumes at the dawn of the saved cycle, which the HUD and the slot call the next day', () => {
    expect(continueTime(4)).toEqual({ day: 4, phase: 'dawn', t: 0 });
    for (const cycle of [1, 4, 59]) expect(hudDay(continueTime(cycle))).toBe(cycle + 1);
  });

  test('a save without a spot (an older one) starts in your room, the bedroll behind, facing out of its open front (beta §16)', () => {
    expect(continueSpot(undefined, () => [], () => false)).toEqual(spawn);
    expect(spawn.yaw).toBe(0); // the shelter opens to the north: forward is -z
    expect(spawn.x).toBeCloseTo(BEDROLL_ANCHOR.x, 9);
    expect(spawn.z).toBeLessThan(BEDROLL_ANCHOR.z); // nearer the front than the bedroll, so the chase camera has room behind
    const room = footprint(SHELTER);
    expect(spawn.x > room.minX && spawn.x < room.maxX && spawn.z > room.minZ && spawn.z < room.maxZ).toBe(true);
    expect(spawn).not.toEqual({ ...cellCenter(YARD_CENTRE), yaw: 0 });
  });

  test('a spot in the open is kept, facing as saved', () => {
    const at = cellCenter(OUTSIDE);
    expect(continueSpot({ x: at.x + 0.3, z: at.z - 0.7, yaw: 1.2 }, () => [], () => false)).toEqual({ x: at.x + 0.3, z: at.z - 0.7, yaw: 1.2 });
  });

  test('a spot against a wall (a hide spot anchor) is pushed clear of it once', () => {
    const walls = new Uint8Array(EDGE_COUNT);
    const e = edgeBetween(OUTSIDE, OUTSIDE + 1); // its east wall
    walls[e] = 1;
    const face = edgeCenter(e).x - CONFIG.WALL_T / 2;
    const c = cellCenter(OUTSIDE);
    const out = continueSpot({ x: c.x + 1.5, z: c.z, yaw: 0.5 }, staticBoxSource(walls), () => false);
    expect(out.x).toBeCloseTo(face - CONFIG.PLAYER.radius);
    expect(out).toMatchObject({ z: c.z, yaw: 0.5 });
  });

  test('a spot still inside something after the push-out falls back to your room', () => {
    // A slab over the whole grid: the push-out leaves the grid, so nothing is clear.
    const big = N * CONFIG.CELL;
    const slab: BoxSource = () => [{ minX: -big, maxX: big, minZ: -big, maxZ: big, line: 'x', moving: false }];
    expect(continueSpot({ x: 30, z: 30, yaw: 1 }, slab, () => false)).toEqual(spawn);
  });

  test('every hide spot anchor of a real seed comes back out in the open at its cell', () => {
    const W = createWorld(7);
    const boxes = liveBoxSource(W, continueTime(3), SHUT_POSE);
    for (const h of W.hideSpots) {
      const a = anchorOf(h.cell, h.side); // where a player hidden at dawn was saved
      const out = continueSpot({ x: a.x, z: a.z, yaw: 2 }, boxes, () => false);
      expect(worldToCell(out.x, out.z)).toBe(h.cell);
      expect(out.yaw).toBe(2);
      expect(Math.hypot(out.x - a.x, out.z - a.z)).toBeLessThan(0.2);
    }
  });
});

describe('M5: a refused save says so, once a run', () => {
  test('the first refusal warns, pointing to Export save; saves that went in and later refusals stay quiet', () => {
    expect(SAVE_REFUSED).toBe("Couldn't save to this browser. Use Export save in the pause menu to keep your run.");
    const w = new SaveWarning();
    expect(w.after(true)).toBeNull();
    expect(w.given).toBe(false);
    expect(w.after(false)).toBe(SAVE_REFUSED);
    expect(w.given).toBe(true);
    expect(w.after(false)).toBeNull();
    expect(w.after(true)).toBeNull();
    expect(w.after(false)).toBeNull();
  });

  test('a death\'s reload is the same run: one that warned already stays quiet', () => {
    expect(new SaveWarning(true).after(false)).toBeNull();
    expect(new SaveWarning(false).after(false)).toBe(SAVE_REFUSED);
  });

  test('with storage blocked, a New Game\'s own start save is refused, so the run warns from its first frame', () => {
    const w = new SaveWarning();
    expect(w.after(saveSlot(null, 1, startSave(5), []))).toBe(SAVE_REFUSED);
  });

  test('R18: a refused death save warns on the reload\'s first frame, as a refused dawn save does, once a run', () => {
    const refusing: KV = { getItem: () => null, setItem: () => { throw new DOMException('full', 'QuotaExceededError'); }, removeItem: () => {} };
    const m = new Map<string, string>();
    const taking: KV = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
    const noStartSave = () => { throw new Error('a reload writes no start save'); };
    // The chain main and Game run: deathSave, deathReload (main's onDeath), startStored (Game's first frame), the toast.
    const firstFrame = (kv: KV, saveWarned: boolean): { reload: DeathReload; toast: string | null } => {
      const { save, stored } = deathSave(kv, 1, startSave(5), [[1, 2, 3, 4]]);
      expect(save.caught).toBe(1);
      const reload = deathReload(stored, [[1, 2, 3, 4]], saveWarned, null);
      return { reload, toast: new SaveWarning(reload.saveWarned).after(startStored(save, reload, noStartSave)) };
    };
    const refused = firstFrame(refusing, false);
    expect(refused.reload).toEqual({ marks: [[1, 2, 3, 4]], saveWarned: false, deathRefused: true, ending: null });
    expect(refused.toast).toBe(SAVE_REFUSED);
    expect(firstFrame(refusing, true).toast).toBeNull(); // the run warned already, at a dawn or an earlier death
    const taken = firstFrame(taking, false);
    expect(taken.reload.deathRefused).toBe(false);
    expect(taken.toast).toBeNull();
  });

  test('startStored: a New Game writes its start save; a Continue read its own from storage', () => {
    let writes = 0;
    const write = (ok: boolean) => () => (writes++, ok);
    expect(startStored(null, null, write(true))).toBe(true);
    expect(startStored(undefined, null, write(false))).toBe(false);
    expect(writes).toBe(2);
    expect(startStored(startSave(5), null, write(false))).toBe(true); // a Continue: storage gave it
    expect(startStored(startSave(5), deathReload(true, [], false, null), write(false))).toBe(true);
    expect(startStored(startSave(5), deathReload(false, [], false, null), write(true))).toBe(false);
    expect(writes).toBe(2); // neither a Continue nor a reload writes a start save
  });
});

describe('M6: Continue never puts the player where they would be trapped', () => {
  const W = createWorld(7);
  const shut = { coreDoorOpen: false }, open = { coreDoorOpen: true };
  const nobody = () => false;
  const spawn = { ...ROOM_WAKE };

  test('trapped: inside any vault (shut at every dawn), and inside the sealed block while its door is shut', () => {
    for (const v of W.vaults) for (const run of [shut, open]) expect(trappedAt(W, run, v.cell)).toBe(true);
    const s = W.base.sealed;
    for (const c of [s.inside, cellIdx(s.x0, s.y0), cellIdx(s.x1, s.y1)]) {
      expect(inSealed(s, c)).toBe(true);
      expect(trappedAt(W, shut, c)).toBe(true);
      expect(trappedAt(W, open, c)).toBe(false);
    }
    for (const c of [s.outside, OUTSIDE, YARD_CENTRE]) for (const run of [shut, open]) expect(trappedAt(W, run, c)).toBe(false);
    expect(trappedAt(W, shut, -1)).toBe(false); // off the grid: continueSpot's own check sends that to the room
  });

  test('a saved spot inside a vault, or in the shut sealed block, starts in your room; in the opened block it is kept', () => {
    const boxes = (corePose: number) => liveBoxSource(W, continueTime(3), corePose);
    const at = (c: number, yaw = 0.7) => ({ ...cellCenter(c), yaw });
    for (const v of W.vaults) {
      expect(continueSpot(at(v.cell), boxes(1), (c) => trappedAt(W, shut, c))).toEqual(spawn);
      expect(continueSpot(at(v.cell), boxes(0), (c) => trappedAt(W, open, c))).toEqual(spawn);
    }
    const inside = W.base.sealed.inside;
    expect(continueSpot(at(inside), boxes(1), (c) => trappedAt(W, shut, c))).toEqual(spawn);
    expect(continueSpot(at(inside), boxes(0), (c) => trappedAt(W, open, c))).toEqual(at(inside));
    // Anywhere else, the trap check changes nothing.
    expect(continueSpot(at(OUTSIDE), boxes(1), (c) => trappedAt(W, shut, c))).toEqual(continueSpot(at(OUTSIDE), boxes(1), nobody));
  });
});

test('dawnSave copies the run and the player\'s spot', () => {
  const run = newRun();
  Object.assign(run, { caught: 3, nightsOutside: 2, coreDoorOpen: true });
  run.pages[2] = true;
  const player = { ...newPlayer(YARD_CENTRE), x: 1.5, z: -2.25, yaw: 0.7, pitch: 0.3, stamina: 0.4 };
  const seen = new Array<number>(CELL_COUNT).fill(-1);
  seen[YARD_CENTRE] = 12;
  const people = livePeople(newPeople());
  setFlag(people, 'met.rook', 2);
  people.trust.rook = 44;
  applyTrust(people, 'bram', 'talk', 4); // the day log, which no save holds
  const data = dawnSave(77, 4, run, player, seen, people, newRunner());
  expect(data).toEqual({
    v: 4, seed: 77, cycle: 4, pages: [false, false, true, false, false, false], caught: 3, nightsOutside: 2, seen, pos: { x: 1.5, z: -2.25, yaw: 0.7 },
    coreDoorOpen: true, people: snapshotPeople(people), runner: newRunner(),
  });
  expect(data.people.trust.rook).toBe(44);
  expect('today' in data.people).toBe(false);
  // The people are a snapshot, never the live state: the day going on never changes a save already made.
  people.trust.rook = 10;
  setFlag(people, 'met.kit', 4);
  people.beds[0].stage = 'bare';
  expect(data.people.trust.rook).toBe(44);
  expect(data.people.story.flags).toEqual({ 'met.rook': 2, 'seen.bram': 4 }); // the talk's seen flag (beta stage 02), not the later met.kit
  expect(data.people.beds[0].stage).toBe('ripe');
  // The pages are copied, not aliased: the run taking another page later never changes a save already made.
  expect(data.pages).not.toBe(run.pages);
  run.pages[0] = true;
  run.caught = 9;
  player.x = 30;
  expect(data.pages[0]).toBe(false);
  expect(data.caught).toBe(3);
  expect(data.pos).toEqual({ x: 1.5, z: -2.25, yaw: 0.7 });
  // It is a save this version takes back as it was.
  const m = new Map<string, string>();
  const kv: KV = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
  expect(saveSlot(kv, 1, data, [])).toBe(true);
  expect(loadSlot(kv, 1)).toEqual(data);
});

test('dawnSave copies the runner block', () => {
  const runner = newRunner();
  becomeRunner(runner, 6, 25.1);
  const data = dawnSave(77, 8, newRun(), newPlayer(YARD_CENTRE), new Array<number>(CELL_COUNT).fill(-1), livePeople(newPeople()), runner);
  expect(data.runner).toEqual({ passedOn: 6, best: 25.1, forecast: 0 });
  expect(data.runner).not.toBe(runner);
  // The run going on (a faster rerun, a forecast) never changes a save already made.
  becomeRunner(runner, 9, 22);
  grantForecast(runner, 'rescue');
  expect(data.runner).toEqual({ passedOn: 6, best: 25.1, forecast: 0 });
});

test('dawnSave carries the body it is given, and has no body key without one (the redesign has no finalSave: its exit night retries from the dawn save)', () => {
  const args = [77, 41, newRun(), newPlayer(YARD_CENTRE), new Array<number>(CELL_COUNT).fill(-1), livePeople(newPeople()), newRunner(), newStory()] as const;
  expect(dawnSave(...args, 'woman').body).toBe('woman');
  expect('body' in dawnSave(...args)).toBe(false);
});

describe('the story in the saves (Phase 4)', () => {
  const story: StorySave = { ...newStory(), name: 'Ada', gateBlocks: 2, items: { traps: 1, swings: 0 } };
  const seen = new Array<number>(CELL_COUNT).fill(-1);

  test('continueTime(41, "dusk") is day 41 dusk t 0; no resume is the dawn', () => {
    expect(continueTime(41, 'dusk')).toEqual({ day: 41, phase: 'dusk', t: 0 });
    expect(continueTime(41)).toEqual({ day: 41, phase: 'dawn', t: 0 });
  });

  test('startSave holds a new story, its own to each run', () => {
    const a = startSave(5);
    expect(a.story).toEqual(newStory());
    a.story!.items.traps = 4;
    expect(startSave(5).story).toEqual(newStory());
  });

  test('dawnSave takes the story last, copies it, and leaves it out when none is given', () => {
    const run = newRun();
    const p = newPlayer(YARD_CENTRE);
    const withStory = dawnSave(77, 5, run, p, seen, livePeople(newPeople()), newRunner(), story);
    expect(withStory.story).toEqual(story);
    expect(withStory.story).not.toBe(story);
    expect(withStory.resume).toBeUndefined();
    expect('story' in dawnSave(77, 5, run, p, seen, livePeople(newPeople()), newRunner())).toBe(false);
  });

  test("an old final run's dusk save (nothing writes one now) still resumes at the dusk of its day", () => {
    expect(continueTime(41, 'dusk')).toEqual({ day: 41, phase: 'dusk', t: 0 });
  });
});

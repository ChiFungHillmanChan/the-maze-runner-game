import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { EDGE_COUNT } from '../../src/core/grid';
import { buildLayout, planThrough, type Layout } from '../../src/core/layout';
import { wallsForState } from '../../src/core/shiftWalls';
import {
  DOOR_BLOCKS_ABOVE, blockingKey, coreDoorPoseAt, gatePoseAt, gatePoseOf, lockChanges, lockPoseAt, locksAt, locksOfNight, openVaultsAt,
  shiftPoseAt, stateIndexAt, vaultDoorPoseAt, vaultWarningAt, wallsAt, wallsNow,
} from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';

/** The run's own walls (RunState) with the core door never opened. */
const SHUT = { coreDoorOpen: false };

const L = buildLayout(7);

test('day is stable; waves step the index, the big one at nightfall', () => {
  expect(stateIndexAt({ day: 3, phase: 'day', t: 0 })).toBe(6); expect(stateIndexAt({ day: 3, phase: 'dusk', t: 60 })).toBe(6);
  expect(stateIndexAt({ day: 3, phase: 'night', t: 0 })).toBe(7); expect(stateIndexAt({ day: 3, phase: 'night', t: 55.9 })).toBe(7);
  expect(stateIndexAt({ day: 3, phase: 'night', t: 56 })).toBe(8);
  expect(stateIndexAt({ day: 3, phase: 'night', t: 113 })).toBe(9); expect(stateIndexAt({ day: 3, phase: 'dawn', t: 0 })).toBe(9);
});

test('stateIndexAt counts three waves a night, with no last night', () => {
  expect(stateIndexAt({ day: 1, phase: 'day', t: 0 })).toBe(0);
  expect(stateIndexAt({ day: 1, phase: 'night', t: 56 })).toBe(2);
  expect(stateIndexAt({ day: 7, phase: 'night', t: 149 })).toBe(21);
  expect(stateIndexAt({ day: 7, phase: 'dawn', t: 14 })).toBe(21);
  expect(stateIndexAt({ day: 40, phase: 'dawn', t: 0 })).toBe(40 * CONFIG.WAVE_TIMES.length);
});

test('poses', () => {
  expect(gatePoseAt({ day: 1, phase: 'dusk', t: 44 })).toBe(0); expect(gatePoseAt({ day: 1, phase: 'dusk', t: 52.5 })).toBeCloseTo(0.5);
  expect(gatePoseAt({ day: 1, phase: 'night', t: 10 })).toBe(1); expect(gatePoseAt({ day: 1, phase: 'dawn', t: 7.5 })).toBeCloseTo(0.5);
  const v0 = L.vaults[0];
  expect(vaultDoorPoseAt(v0, { day: 2, phase: 'night', t: 55 })).toBe(1); expect(vaultDoorPoseAt(v0, { day: 2, phase: 'night', t: 61 })).toBe(0);
  expect(vaultDoorPoseAt(v0, { day: 2, phase: 'night', t: 120 })).toBe(1); expect(vaultDoorPoseAt(v0, { day: 3, phase: 'night', t: 100 })).toBe(1);
  expect(vaultWarningAt(v0, { day: 2, phase: 'night', t: 102 })).toBe(true); expect(vaultWarningAt(v0, { day: 2, phase: 'night', t: 97 })).toBe(false);
  // Beta 15d, P9: a window of 0.8 opens the door later, the 03:00 close kept.
  const patched = { ...v0, window: 0.8 }, openAt = CONFIG.WAVE_TIMES[2] - (CONFIG.WAVE_TIMES[2] - CONFIG.WAVE_TIMES[1]) * 0.8;
  expect(vaultDoorPoseAt(patched, { day: 2, phase: 'night', t: 61 })).toBe(1);
  expect(vaultDoorPoseAt(patched, { day: 2, phase: 'night', t: openAt + CONFIG.VAULT_DOOR_TIME + 0.1 })).toBe(0);
  expect(vaultDoorPoseAt(patched, { day: 2, phase: 'night', t: 120 })).toBe(1);
  const k = L.shiftedSectors.findIndex(s => s.length > 0); // first wave that moved (a fallback may leave k=1 empty)
  const night = Math.floor((k - 1) / 3) + 1, t0 = CONFIG.WAVE_TIMES[(k - 1) % 3];
  const moving = L.shiftWalls.findIndex(w => L.shiftedSectors[k].includes(w.sector) && L.states[k][w.id] !== L.states[k - 1][w.id]);
  const mid = shiftPoseAt(L, { day: night, phase: 'night', t: t0 + 4.5 })[moving]; expect(mid).toBeGreaterThan(0); expect(mid).toBeLessThan(1);
  expect(shiftPoseAt(L, { day: night, phase: 'night', t: t0 + CONFIG.SHIFT_DURATION + 0.5 })[moving]).toBe(L.states[k][moving]);
});

test('gate pose edges', () => {
  expect(gatePoseAt({ day: 4, phase: 'day', t: 200 })).toBe(0);
  expect(gatePoseAt({ day: 4, phase: 'dusk', t: 45 })).toBe(0);
  expect(gatePoseAt({ day: 4, phase: 'dusk', t: 60 })).toBe(1);
  expect(gatePoseAt({ day: 4, phase: 'dawn', t: 0 })).toBe(1);
  expect(gatePoseAt({ day: 4, phase: 'dawn', t: 15 })).toBe(0);
});

test('the gates close every dusk and open every dawn, with no last night', () => {
  for (const day of [7, 8, 40]) {
    expect(gatePoseAt({ day, phase: 'day', t: 300 })).toBe(0);
    expect(gatePoseAt({ day, phase: 'dusk', t: 60 })).toBe(1);
    expect(gatePoseAt({ day, phase: 'night', t: 10 })).toBe(1);
    expect(gatePoseAt({ day, phase: 'dawn', t: 0 })).toBe(1);
    expect(gatePoseAt({ day, phase: 'dawn', t: 15 })).toBe(0);
  }
});

test('wallsAt shuts every gate at night, on late nights too, so nothing walks into the Yard', () => {
  for (const day of [1, 8, 40]) {
    const walls = wallsAt(L, { day, phase: 'night', t: 10 }, SHUT);
    for (const e of Object.values(L.base.gateEdges)) expect(walls[e]).toBe(1);
  }
});

test('both vaults keep their rota on late nights: every second night (beta spec §3.2: nights 2, 4 and 6)', () => {
  const [v0, v1] = L.vaults;
  expect([v0.period, v1.period]).toEqual([2, 2]);
  expect(vaultDoorPoseAt(v0, { day: 7, phase: 'night', t: 90 })).toBe(1);
  expect(vaultDoorPoseAt(v0, { day: 8, phase: 'night', t: 90 })).toBe(0);
  expect(vaultDoorPoseAt(v1, { day: 8, phase: 'night', t: 90 })).toBe(0);
  expect(vaultDoorPoseAt(v1, { day: 9, phase: 'night', t: 90 })).toBe(1);
  expect(vaultWarningAt(v1, { day: 10, phase: 'night', t: 105 })).toBe(true);
  expect(vaultWarningAt(v0, { day: 9, phase: 'night', t: 105 })).toBe(false);
  expect(wallsAt(L, { day: 8, phase: 'night', t: 90 }, SHUT)[v0.door]).toBe(0);
  expect(wallsAt(L, { day: 7, phase: 'night', t: 90 }, SHUT)[v1.door]).toBe(1);
});

test('vault door ramps, nights and warning window', () => {
  const [v0, v1] = L.vaults;
  expect(vaultDoorPoseAt(v0, { day: 2, phase: 'night', t: 57.5 })).toBeCloseTo(0.5);
  expect(vaultDoorPoseAt(v0, { day: 2, phase: 'night', t: 112.9 })).toBe(0);
  expect(vaultDoorPoseAt(v0, { day: 2, phase: 'night', t: 114.5 })).toBeCloseTo(0.5);
  expect(vaultDoorPoseAt(v0, { day: 2, phase: 'day', t: 100 })).toBe(1);
  expect(vaultDoorPoseAt(v1, { day: 2, phase: 'night', t: 100 })).toBe(0);
  expect(vaultDoorPoseAt(v1, { day: 3, phase: 'night', t: 100 })).toBe(1);
  expect(vaultDoorPoseAt(v1, { day: 6, phase: 'night', t: 100 })).toBe(0);
  expect(vaultWarningAt(v0, { day: 2, phase: 'night', t: 101 })).toBe(true);
  expect(vaultWarningAt(v0, { day: 2, phase: 'night', t: 115.9 })).toBe(true);
  expect(vaultWarningAt(v0, { day: 2, phase: 'night', t: 116 })).toBe(false);
  expect(vaultWarningAt(v0, { day: 3, phase: 'night', t: 105 })).toBe(false);
  expect(vaultWarningAt(v0, { day: 2, phase: 'dusk', t: 105 })).toBe(false);
});

test('shift poses hold the state value outside animation windows', () => {
  const points: TimePoint[] = [
    { day: 1, phase: 'day', t: 0 }, { day: 2, phase: 'dusk', t: 30 }, { day: 2, phase: 'night', t: 74.9 },
    { day: 2, phase: 'night', t: 14 }, { day: 2, phase: 'night', t: 100 }, { day: 5, phase: 'night', t: 149 },
    { day: 5, phase: 'dawn', t: 3 },
  ];
  for (const tp of points) expect(shiftPoseAt(L, tp)).toEqual(Float32Array.from(L.states[stateIndexAt(tp)]));
});

test('during a wave only changing walls animate, easing from the old state to the new one', () => {
  const k = L.shiftedSectors.findIndex(s => s.length > 0);
  const night = Math.floor((k - 1) / 3) + 1, t0 = CONFIG.WAVE_TIMES[(k - 1) % 3];
  const at = (dt: number) => shiftPoseAt(L, { day: night, phase: 'night', t: t0 + dt });
  const start = at(0), quarter = at(CONFIG.SHIFT_DURATION / 4), mid = at(CONFIG.SHIFT_DURATION / 2);
  for (const w of L.shiftWalls) {
    const from = L.states[k - 1][w.id], to = L.states[k][w.id];
    if (from === to) { expect(mid[w.id]).toBe(to); continue; }
    expect(start[w.id]).toBe(from);
    expect(mid[w.id]).toBeCloseTo(0.5);
    // smoothstep(0.25) = 0.15625: eased, not linear
    expect(Math.abs(quarter[w.id] - from)).toBeCloseTo(0.15625);
  }
});

test('wallsAt applies gates and vault doors', () => {
  const g = L.base.gateEdges.N;
  expect(wallsAt(L, { day: 1, phase: 'day', t: 0 }, SHUT)[g]).toBe(0); expect(wallsAt(L, { day: 1, phase: 'night', t: 0 }, SHUT)[g]).toBe(1);
  expect(wallsAt(L, { day: 2, phase: 'night', t: 100 }, SHUT)[L.vaults[0].door]).toBe(0); expect(wallsAt(L, { day: 2, phase: 'day', t: 0 }, SHUT)[L.vaults[0].door]).toBe(1);
});

test('wallsAt blocks both edges of a shift wall while it is mid-slide (R6)', () => {
  const k = L.shiftedSectors.findIndex(s => s.length > 0);
  const night = Math.floor((k - 1) / 3) + 1, t0 = CONFIG.WAVE_TIMES[(k - 1) % 3];
  const w = L.shiftWalls.find(sw => L.states[k][sw.id] !== L.states[k - 1][sw.id])!;
  const mid = wallsAt(L, { day: night, phase: 'night', t: t0 + 4.5 }, SHUT);
  expect(mid[w.edges[0]]).toBe(1); expect(mid[w.edges[1]]).toBe(1);
  const after = wallsAt(L, { day: night, phase: 'night', t: t0 + CONFIG.SHIFT_DURATION + 0.5 }, SHUT);
  const s = L.states[k][w.id];
  expect(after[w.edges[s]]).toBe(1); expect(after[w.edges[1 - s]]).toBe(0);
});

test('wallsAt uses the logical state, gate pose and door pose at that moment', () => {
  const tp: TimePoint = { day: 3, phase: 'night', t: 100 };
  // Night 3's locks have risen by t 100; at dusk of day 3, night 2's still stand.
  const tonight = locksOfNight(L, 3), lastNight = locksOfNight(L, 2);
  expect(wallsAt(L, tp, SHUT)).toEqual(wallsForState(L, L.states[8], { gatesClosed: true, openVaults: [], coreDoorOpen: false, locks: tonight }));
  expect(wallsAt(L, { ...tp, day: 4 }, SHUT)).toEqual(wallsForState(L, L.states[11], { gatesClosed: true, openVaults: [0, 1], coreDoorOpen: false, locks: locksOfNight(L, 4) }));
  expect(wallsAt(L, { day: 3, phase: 'dusk', t: 52 }, SHUT)).toEqual(wallsForState(L, L.states[6], { gatesClosed: false, openVaults: [], coreDoorOpen: false, locks: lastNight }));
  expect(wallsAt(L, { day: 3, phase: 'dusk', t: 53 }, SHUT)).toEqual(wallsForState(L, L.states[6], { gatesClosed: true, openVaults: [], coreDoorOpen: false, locks: lastNight }));
  expect(wallsAt(L, { day: 2, phase: 'night', t: 57 }, SHUT)[L.vaults[0].door]).toBe(1);
  expect(wallsAt(L, { day: 2, phase: 'night', t: 58.95 }, SHUT)[L.vaults[0].door]).toBe(0); // half a metre of door up
});

test('M11, M1: a Husk paths through a vault door only where the player could pass: once its top is down to a metre', () => {
  // Metres of slab still standing when a door stops blocking, whatever the wall height (it was a share of the travel,
  // 3 m once the walls were 30 m tall).
  expect(DOOR_BLOCKS_ABOVE * CONFIG.WALL_H).toBeCloseTo(1);
  const door = (t: number) => wallsAt(L, { day: 2, phase: 'night', t }, SHUT)[L.vaults[0].door];
  const [, openAt, closeAt] = CONFIG.WAVE_TIMES;
  const slide = CONFIG.VAULT_DOOR_TIME;
  /** When the door's top stands `m` metres up: opening from wave 2, and closing from wave 3. */
  const opening = (m: number) => openAt + (1 - m / CONFIG.WALL_H) * slide;
  const closing = (m: number) => closeAt + (m / CONFIG.WALL_H) * slide;
  expect(door(opening(15))).toBe(1);
  expect(door(opening(3))).toBe(1); // the old share let the player through here, under 3 m of stone
  expect(door(opening(1.1))).toBe(1);
  expect(door(opening(0.9))).toBe(0);
  expect(door(closing(0.9))).toBe(0);
  expect(door(closing(1.1))).toBe(1);
  expect(door(closing(3))).toBe(1);
});

test('wallsAt plans the walls it needs, however late the night', () => {
  const w = createWorld(7);
  const walls = wallsAt(w, { day: 30, phase: 'night', t: 80 }, SHUT);
  expect(walls).toHaveLength(EDGE_COUNT);
  expect(w.states.length).toBeGreaterThanOrEqual(30 * 3 + 1);
});

test('held gates stay open through dusk and night, and a lock stays shut', () => {
  const held = { coreDoorOpen: false, gatesHeld: true };
  const { l, n } = lockedTwice();
  const gates = Object.values(l.base.gateEdges);
  const times: TimePoint[] = [
    { day: n, phase: 'day', t: 100 }, { day: n, phase: 'dusk', t: CONFIG.DUSK }, { day: n, phase: 'night', t: 0 },
    { day: n, phase: 'night', t: CONFIG.NIGHT / 2 }, { day: n, phase: 'night', t: CONFIG.NIGHT - 1 }, { day: n, phase: 'dawn', t: 1 },
  ];
  for (const tp of times) {
    expect(gatePoseAt(tp, true), `${tp.phase} ${tp.t}`).toBe(0);
    const walls = wallsAt(l, tp, held);
    for (const e of gates) expect(walls[e], `gate ${e} at ${tp.phase} ${tp.t}`).toBe(0);
  }
  // Unheld, the same gates shut at nightfall; a held gate changes nothing else, so the locks stand as they stood.
  const deep: TimePoint = { day: n, phase: 'night', t: CONFIG.NIGHT / 2 };
  for (const e of gates) expect(wallsAt(l, deep, SHUT)[e]).toBe(1);
  const standing = locksAt(l, deep).filter(({ pose }) => pose > DOOR_BLOCKS_ABOVE).map(({ edge }) => edge);
  expect(standing.length).toBeGreaterThan(0);
  for (const e of standing) expect(wallsAt(l, deep, held)[e]).toBe(1);
  const unheld = wallsAt(l, deep, SHUT), heldWalls = wallsAt(l, deep, held);
  for (let e = 0; e < unheld.length; e++) if (!gates.includes(e)) expect(heldWalls[e]).toBe(unheld[e]);
  expect(gatePoseAt(deep, false)).toBe(1);
  expect(gatePoseAt(deep)).toBe(1);
});

test('the core door stands closed until opened, sinks over SEALED.doorTime real seconds, then stays open', () => {
  const T = CONFIG.SEALED.doorTime;
  expect(T).toBe(3);
  expect(coreDoorPoseAt(null, 0)).toBe(1);
  expect(coreDoorPoseAt(null, 1e6)).toBe(1);
  expect(coreDoorPoseAt(10, 10)).toBe(1);
  expect(coreDoorPoseAt(10, 10 + T / 2)).toBeCloseTo(0.5);
  expect(coreDoorPoseAt(10, 10 + T)).toBe(0);
  expect(coreDoorPoseAt(10, 10 + 1e6)).toBe(0);
  expect(coreDoorPoseAt(-Infinity, 0)).toBe(0); // opened before this run's clock started: open from the first frame
});

/**
 * A layout planned through night `n + 1` whose night `n` locks two or more passages, the first of them new that night,
 * with night n + 1 set by hand to lock again only the second: the first sinks and the second holds.
 */
function lockedTwice(): { l: Layout; n: number; sinks: number; holds: number } {
  const l = buildLayout(7);
  for (let n = 2; n <= 20; n++) {
    planThrough(l, n + 1);
    const [sinks, holds] = l.locks[n];
    if (holds === undefined || l.locks[n - 1].includes(sinks)) continue;
    l.locks[n + 1] = [holds];
    return { l, n, sinks, holds };
  }
  throw new Error('no night from 2 to 20 locks two passages with the first new');
}

test('locksOfNight plans through the night it reads, and gives [] before night 1', () => {
  const l = buildLayout(7);
  expect(locksOfNight(l, 0)).toEqual([]);
  expect(locksOfNight(l, -3)).toEqual([]);
  const night = 9;
  const locks = locksOfNight(l, night);
  expect(l.states).toHaveLength(night * CONFIG.WAVE_TIMES.length + 1);
  expect(l.locks).toHaveLength(night + 1);
  expect(locks).toEqual(l.locks[night]);
});

test('lockChanges splits a night\'s locks into rising, sinking and held against the night before', () => {
  const { l, n, sinks, holds } = lockedTwice();
  expect(lockChanges(l, n).rising).toContain(sinks);
  expect(lockChanges(l, n + 1)).toEqual({ rising: [], sinking: l.locks[n].filter((e) => e !== holds), held: [holds] });
  expect(lockChanges(l, 1)).toEqual({ rising: l.locks[1], sinking: [], held: [] });
});

test('lockChanges is memoised per layout and night, as frozen arrays that a fresh layout recomputes equal', () => {
  const { l, n } = lockedTwice();
  const first = lockChanges(l, n);
  const again = lockChanges(l, n);
  expect(again).toBe(first); // the same object, so the same arrays
  expect(Object.isFrozen(first.rising) && Object.isFrozen(first.sinking) && Object.isFrozen(first.held)).toBe(true);
  expect(lockChanges(l, n + 1)).not.toBe(first); // another night is worked out afresh
  expect(lockChanges(l, n + 1)).toEqual(lockChanges(l, n + 1));
  // A fresh layout of the same seed gives an equal result, not the memo's own.
  const fresh = lockChanges(buildLayout(l.seed), n);
  expect(fresh).toEqual(first);
  expect(fresh).not.toBe(first);
  // Many nights on, an early night is worked out again, equal to what it was.
  for (let night = 1; night <= 12; night++) lockChanges(l, night);
  expect(lockChanges(l, n)).toEqual(first);
});

test('a lock rises over wave 1, holds through the next day, and sinks at the next nightfall unless locked again', () => {
  const { l, n, sinks, holds } = lockedTwice();
  const D = CONFIG.SHIFT_DURATION;
  const pose = (edge: number, day: number, phase: TimePoint['phase'], t: number) => lockPoseAt(l, edge, { day, phase, t });
  // Night n: it rises with wave 1.
  expect(pose(sinks, n, 'dusk', CONFIG.DUSK)).toBe(0);
  expect(pose(sinks, n, 'night', 0)).toBe(0);
  const rising = pose(sinks, n, 'night', D / 2);
  expect(rising).toBeGreaterThan(0); expect(rising).toBeLessThan(1);
  expect(pose(sinks, n, 'night', D)).toBe(1);
  expect(pose(sinks, n, 'dawn', 0)).toBe(1);
  // It holds through the next day and its dusk.
  expect(pose(sinks, n + 1, 'day', 300)).toBe(1);
  expect(pose(sinks, n + 1, 'dusk', CONFIG.DUSK)).toBe(1);
  // Night n + 1: not locked again, it sinks; the one locked both nights stays up.
  expect(pose(sinks, n + 1, 'night', 0)).toBe(1);
  const sinking = pose(sinks, n + 1, 'night', D / 2);
  expect(sinking).toBeGreaterThan(0); expect(sinking).toBeLessThan(1);
  expect(pose(sinks, n + 1, 'night', D)).toBe(0);
  for (const t of [0, D / 2, D, 100]) expect(pose(holds, n + 1, 'night', t)).toBe(1);
  expect(pose(holds, n + 2, 'day', 300)).toBe(1);
  expect(pose(sinks, n + 2, 'day', 300)).toBe(0);
  // locksAt lists every edge with a pose above 0, in edge order.
  const tp: TimePoint = { day: n + 1, phase: 'night', t: D / 2 };
  const all = [...new Set([...l.locks[n], ...l.locks[n + 1]])].sort((a, b) => a - b);
  const want = all.map((edge) => ({ edge, pose: lockPoseAt(l, edge, tp) })).filter((lk) => lk.pose > 0);
  expect(locksAt(l, tp)).toEqual(want);
  expect(want.map((lk) => lk.edge)).toContain(sinks);
  expect(locksAt(l, { day: n + 1, phase: 'night', t: D }).map((lk) => lk.edge)).toEqual([holds]);
});

test('wallsAt shuts a lock edge only while its pose is above DOOR_BLOCKS_ABOVE', () => {
  const { l, n, sinks } = lockedTwice();
  const D = CONFIG.SHIFT_DURATION;
  const seen = new Set<string>();
  for (const day of [n, n + 1]) { // rising, then sinking
    for (let i = 0; i <= 200; i++) {
      const tp: TimePoint = { day, phase: 'night', t: (D * i) / 200 };
      const above = lockPoseAt(l, sinks, tp) > DOOR_BLOCKS_ABOVE;
      expect(wallsAt(l, tp, SHUT)[sinks]).toBe(above ? 1 : 0);
      seen.add(`${day} ${above}`);
    }
  }
  expect(seen.size).toBe(4); // both nights pass through the threshold
});

test('blockingKey changes exactly when a vault door or a lock crosses DOOR_BLOCKS_ABOVE (P3-PF17)', () => {
  const { l, n } = lockedTwice();
  const D = CONFIG.SHIFT_DURATION;
  const doors = l.vaults.map((v) => v.door);
  /** Whether each lock of nights n − 1 to n + 1 and each vault door shuts its edge in wallsAt. */
  const blocking = (tp: TimePoint) => {
    const walls = wallsAt(l, tp, SHUT);
    return [...l.locks[n - 1], ...l.locks[n], ...l.locks[n + 1], ...doors].map((e) => walls[e]).join();
  };
  /** Frames 1/60 s apart over [t0, t1] of `day`'s night. */
  const frames = (day: number, t0: number, t1: number): TimePoint[] =>
    Array.from({ length: Math.round((t1 - t0) * 60) + 1 }, (_, i) => ({ day, phase: 'night', t: t0 + i / 60 }));
  // Nights n and n + 1, each with locks rising, sinking or holding, and a vault night's door opening and closing.
  const vault = l.vaults[0], vaultNight = vault.period;
  const sweeps = [
    frames(n, 0, D), frames(n + 1, 0, D),
    frames(vaultNight, CONFIG.WAVE_TIMES[1] - 1, CONFIG.WAVE_TIMES[1] + CONFIG.VAULT_DOOR_TIME + 1),
    frames(vaultNight, CONFIG.WAVE_TIMES[2] - 1, CONFIG.WAVE_TIMES[2] + CONFIG.VAULT_DOOR_TIME + 1),
  ];
  let changes = 0;
  for (const tps of sweeps) {
    for (let i = 1; i < tps.length; i++) {
      const crossed = blocking(tps[i]) !== blocking(tps[i - 1]);
      expect(blockingKey(l, tps[i]) !== blockingKey(l, tps[i - 1]), `day ${tps[i].day} t ${tps[i].t}`).toBe(crossed);
      if (crossed) changes++;
    }
  }
  expect(changes).toBeGreaterThanOrEqual(4); // a lock up, a lock down, the door open, the door shut
});

test("blockingKey's kept answer is always the key worked out afresh, frame by frame, across layouts, days and jumps back", () => {
  const { l, n } = lockedTwice();
  const other = buildLayout(8);
  /** The key as it reads in full: the open vaults' bits, then the blocking locks' edges. */
  const fresh = (layout: Layout, tp: TimePoint): string =>
    `${openVaultsAt(layout, tp)}:${locksAt(layout, tp).filter(({ pose }) => pose > DOOR_BLOCKS_ABOVE).map(({ edge }) => edge).join(',')}`;
  const tps: TimePoint[] = [];
  for (const day of [n, n + 1, l.vaults[0].period]) {
    for (let t = 0; t <= CONFIG.DAY; t += 7) tps.push({ day, phase: 'day', t });
    for (let t = 0; t <= CONFIG.DUSK; t += 3) tps.push({ day, phase: 'dusk', t });
    for (let t = 0; t <= CONFIG.NIGHT; t += 0.25) tps.push({ day, phase: 'night', t });
    // A jump back into the locks' rise, after the key was kept from the settled night.
    tps.push({ day, phase: 'night', t: CONFIG.SHIFT_DURATION + 5 }, { day, phase: 'night', t: CONFIG.SHIFT_DURATION / 2 });
    for (let t = 0; t <= CONFIG.DAWN; t += 2) tps.push({ day, phase: 'dawn', t });
  }
  tps.forEach((tp, i) => {
    expect(blockingKey(l, tp), `day ${tp.day} ${tp.phase} t ${tp.t}`).toBe(fresh(l, tp));
    if (i % 5 === 0) expect(blockingKey(other, tp)).toBe(fresh(other, tp)); // another layout asked between frames
  });
});

test('day 1 has no locks', () => {
  const day1: TimePoint[] = [
    { day: 1, phase: 'day', t: 0 }, { day: 1, phase: 'day', t: 300 }, { day: 1, phase: 'dusk', t: 30 }, { day: 1, phase: 'dusk', t: CONFIG.DUSK },
  ];
  for (const tp of day1) {
    expect(locksAt(L, tp)).toEqual([]);
    const gatesClosed = gatePoseAt(tp) >= 0.5;
    expect(wallsAt(L, tp, SHUT)).toEqual(wallsForState(L, L.states[0], { gatesClosed, openVaults: [], coreDoorOpen: false, locks: [] }));
  }
});

test('beta 15d: the north gate by hand (TODO 2a): its pose is the hand\'s where that is further shut, its walls and key with it', () => {
  const w = createWorld(5);
  const day: TimePoint = { day: 2, phase: 'day', t: 100 };
  const run = SHUT;
  const n = w.base.gateEdges.N, e = w.base.gateEdges.E;
  expect([gatePoseOf(w, 'N', day), wallsAt(w, day, run)[n]]).toEqual([0, 0]);
  const open = blockingKey(w, day);
  w.base.northHand = 0.7;
  expect([gatePoseOf(w, 'N', day), gatePoseOf(w, 'E', day)]).toEqual([0.7, 0]);
  expect([wallsAt(w, day, run)[n], wallsAt(w, day, run)[e]]).toEqual([1, 0]);
  expect(blockingKey(w, day)).not.toBe(open);
  w.base.northHand = 0.3;
  expect(wallsAt(w, day, run)[n]).toBe(0);
  expect(blockingKey(w, day)).toBe(open);
  expect(gatePoseOf(w, 'N', { day: 2, phase: 'night', t: 10 })).toBe(1); // the clock's shut wins
  delete w.base.northHand;
});

test('wallsNow: always the walls wallsAt would make, and the same array until something moves', () => {
  const w = createWorld(7), other = createWorld(8), phases = [['day', CONFIG.DAY], ['dusk', CONFIG.DUSK], ['night', CONFIG.NIGHT], ['dawn', CONFIG.DAWN]] as const;
  const edits = { open: [w.base.gateEdges.E], closed: [w.shiftWalls[0].edges[0]], sides: [] };
  let made = 0, asked = 0, last: Uint8Array | null = null;
  const run: { coreDoorOpen: boolean; gatesHeld?: boolean; edits?: typeof edits } = { coreDoorOpen: false };
  const look = (tp: TimePoint): void => {
    const now = wallsNow(w, tp, run);
    asked++;
    if (now !== last) made++;
    last = now;
    if (Buffer.compare(now, wallsAt(w, tp, run)) !== 0) throw new Error(`day ${tp.day} ${tp.phase} t ${tp.t}`);
  };
  for (const day of [1, 2, 5]) for (const [phase, seconds] of phases) for (let t = 0; t < seconds; t += phase === 'night' || phase === 'dusk' ? 0.1 : 2.5) look({ day, phase, t });
  expect(made).toBeLessThan(asked / 50);

  // What the run does to them shows at once, by day and with the gates shut at night; so does the north gate's hand.
  for (const tp of [{ day: 3, phase: 'day', t: 100 }, { day: 3, phase: 'night', t: 30 }] as TimePoint[]) {
    look(tp);
    for (const change of [{ coreDoorOpen: true }, { gatesHeld: true }, { edits }, { edits: { ...edits, open: [] } }, { edits: undefined }, { gatesHeld: false }, { coreDoorOpen: false }]) {
      Object.assign(run, change);
      look(tp);
      const was = last;
      look(tp);
      expect(last).toBe(was);
      wallsNow(other, tp, run); // another maze asked between
    }
    const base = w.base as { northHand?: number };
    base.northHand = 1;
    look(tp);
    base.northHand = 0;
    look(tp);
  }
});

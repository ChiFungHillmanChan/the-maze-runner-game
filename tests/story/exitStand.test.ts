import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { cellCenter, worldToCell } from '../../src/core/grid';
import { createWorld } from '../../src/core/world';
import { CAST, type NpcId } from '../../src/people/cast';
import { ALL_HUSKS, huskOf } from '../../src/people/husks';
import { newPeople } from '../../src/people/state';
import type { EndingsBook } from '../../src/story/book';
import {
  STAND, allTrust, exitEnding, exitRoll, exitSites, fireAt, newTally, standLayout, standOver, standTargets, standUse, walkOutRoute,
  type ExitTally, type StandUse,
} from '../../src/story/exitStand';
import { GUN_RANGE, type ShotTarget } from '../../src/story/gun';

const H = ALL_HUSKS;
const C: NpcId[] = CAST.map((d) => d.id);
const W = createWorld(7);
const BOOK_7_12: EndingsBook = { 7: { firstDay: 30, times: 1 }, 12: { firstDay: 20, times: 1 } };

const husk = (id: number): ShotTarget => ({ kind: 'husk', id, x: 0, z: 0, size: 1 });
const person = (id: NpcId): ShotTarget => ({ kind: 'person', id, x: 0, z: 0 });
const range = (a: number, b: number): number[] => Array.from({ length: b - a + 1 }, (_, i) => a + i);
function shoot(t: ExitTally, ...hits: (number | NpcId | null)[]): ExitTally {
  for (const h of hits) fireAt(t, h === null ? null : typeof h === 'number' ? husk(h) : person(h));
  return t;
}

describe('the arithmetic of the exit (spec 8.1, Decision 22)', () => {
  test('A: twenty hits, no miss, is ending 1, and everyone walks out', () => {
    const t = shoot(newTally(), ...range(0, 19));
    expect(t.bullets).toBe(0);
    expect(standOver(t, H)).toBe(true);
    expect(exitEnding(t, H, {})).toBe(1);
    expect(exitRoll(t, C)).toEqual({ out: C, stayed: [], lost: [] });
  });

  test('B: a miss, then the last bullet on everyone else, is ending 4: you stay', () => {
    const t = shoot(newTally(), null, ...range(1, 19));
    expect(t.bullets).toBe(0);
    expect(standOver(t, H)).toBe(true);
    expect(exitEnding(t, H, {})).toBe(4);
    const roll = exitRoll(t, C);
    expect(roll.out).toEqual(C);
    expect(roll.stayed).toEqual([]);
  });

  test('C: a miss, then you and eighteen others, is ending 2: Hollis is stranded', () => {
    const t = shoot(newTally(), null, ...range(0, 18));
    expect(exitEnding(t, H, {})).toBe(2);
    expect(exitRoll(t, C).stayed).toEqual(['hollis']);
  });

  test('D: the gun lowered and agreed is ending 3: all stay', () => {
    const t = newTally();
    t.asked = 'agreed';
    expect(standOver(t, H)).toBe(true);
    expect(exitEnding(t, H, BOOK_7_12)).toBe(3);
    expect(exitRoll(t, C)).toEqual({ out: [], stayed: C, lost: [] });
  });

  test('E: you and seventeen freed, then Walk out with two bullets: 8 with 7 and 12 in the book, else 2', () => {
    const t = shoot(newTally(), ...range(0, 17));
    t.choice = 'walk';
    expect(t.bullets).toBe(2);
    expect(standOver(t, H)).toBe(true);
    expect(exitEnding(t, H, BOOK_7_12)).toBe(8);
    expect(exitRoll(t, C).stayed).toEqual(['arlo', 'hollis']);
    expect(exitEnding(t, H, { 7: { firstDay: 30, times: 1 } })).toBe(2);
  });

  test('F: a person shot is lost, their Husk gone with them; ending 2', () => {
    const t = shoot(newTally(), 'cass', ...range(0, 3), ...range(5, 19));
    expect(t.bullets).toBe(0);
    expect(t.gone).toEqual([4]);
    expect(standOver(t, H)).toBe(true);
    expect(exitEnding(t, H, BOOK_7_12)).toBe(2);
    const roll = exitRoll(t, C);
    expect(roll.lost).toEqual(['cass']);
    expect(roll.out).toEqual(C.filter((id) => id !== 'cass'));
    expect(roll.stayed).toEqual([]);
  });

  test('G: five freed: Stay is not offered, and the stand goes on', () => {
    const t = shoot(newTally(), ...range(1, 5));
    expect(standUse(t, H)).toBeNull();
    expect(standOver(t, H)).toBe(false);
  });

  test('H: every other freed, then Stay with a bullet kept, is ending 4', () => {
    const t = shoot(newTally(), ...range(1, 19));
    t.choice = 'stay';
    expect(t.bullets).toBe(1);
    expect(exitEnding(t, H, {})).toBe(4);
  });

  test('I: a person shot is ending 2 even with every Husk down', () => {
    const t = shoot(newTally(), 0, 'mara', 1, ...range(3, 19));
    expect(t.bullets).toBe(0);
    expect(standOver(t, H)).toBe(true);
    expect(exitEnding(t, H, BOOK_7_12)).toBe(2);
    expect(exitRoll(t, C).lost).toEqual(['mara']);
  });

  test('standUse: lower the gun first; nothing after a shot; Walk out once your Husk is down; nothing once refused', () => {
    expect(standUse(newTally(), H)).toBe('lowerGun');
    const a = shoot(newTally(), 3);
    expect(standUse(a, H)).toBeNull();
    shoot(a, 0);
    expect(standUse(a, H)).toBe('walkOut');
    const r = newTally();
    r.asked = 'refused';
    expect(standUse(r, H)).toBeNull();
  });

  test('standUse: Stay behind only when it is ending 4: every other Husk freed, yours standing, nobody shot', () => {
    const t = shoot(newTally(), ...range(1, 18));
    expect(standUse(t, H)).toBeNull();
    shoot(t, 19);
    expect(standUse(t, H)).toBe('stayBehind');
    // A person shot: their Husk is gone, the rest are freed, and there is no staying behind for it.
    const k = shoot(newTally(), 'hollis', ...range(1, 18));
    expect(k.bullets).toBe(1);
    expect(standUse(k, H)).toBeNull();
  });

  test('a shot at 0 bullets changes nothing', () => {
    const t = shoot(newTally(), ...range(0, 19));
    const before = structuredClone(t);
    shoot(t, null, 'cass');
    expect(t).toEqual(before);
  });

  test('allTrust: the four wayfinders at trust level 2 or more', () => {
    const p = newPeople();
    for (const id of ['mara', 'ivo', 'cass', 'oren'] as const) p.trust[id] = 60;
    expect(allTrust(p)).toBe(true);
    p.trust.oren = 49;
    expect(allTrust(p)).toBe(false);
  });
});

// The review's table, "Exit arithmetic at the edges" (SL-4, SL-7, SL-8, SP-2): every row, played as a player can play
// it. A shot is fired only while the stand is on, and a choice is made only when Use offers it.
describe('the exit arithmetic at the edges', () => {
  type Hit = number | NpcId | null;
  const OTHERS = C.filter((id) => id !== 'hollis');
  function play(hits: readonly Hit[], choice: StandUse | null = null, book: EndingsBook = {}) {
    const t = newTally();
    for (const h of hits) {
      expect(standOver(t, H), 'a shot after the stand was over').toBe(false);
      shoot(t, h);
    }
    if (choice !== null) {
      expect(standUse(t, H)).toBe(choice);
      t.choice = choice === 'walkOut' ? 'walk' : 'stay';
    }
    expect(standOver(t, H)).toBe(true);
    return { t, n: exitEnding(t, H, book), roll: exitRoll(t, C) };
  }

  test('20 hits, no miss: ending 1', () => {
    expect(play(range(0, 19)).n).toBe(1);
  });

  test('no shot, the ask agreed: ending 3', () => {
    const t = newTally();
    expect(standUse(t, H)).toBe('lowerGun');
    t.asked = 'agreed';
    expect(standOver(t, H)).toBe(true);
    expect(exitEnding(t, H, {})).toBe(3);
  });

  test('no shot, the ask refused: Use offers nothing, and the stand goes on until the shots (the beat says so: SL-7)', () => {
    const t = newTally();
    t.asked = 'refused';
    expect(standUse(t, H)).toBeNull();
    expect(standOver(t, H)).toBe(false);
    expect(exitEnding(shoot(t, ...range(0, 19)), H, {})).toBe(1);
  });

  test('1 miss, 19 others freed, you stay: ending 4', () => {
    const { n, roll } = play([null, ...range(1, 19)]);
    expect(n).toBe(4);
    expect(roll).toEqual({ out: C, stayed: [], lost: [] });
  });

  test('no miss, 19 others freed, 1 bullet in hand: Stay behind is offered, and it is ending 4', () => {
    const { t, n, roll } = play(range(1, 19), 'stayBehind');
    expect(t.bullets).toBe(1);
    expect(n).toBe(4);
    expect(roll).toEqual({ out: C, stayed: [], lost: [] });
  });

  test('1 miss, your Husk and 18 others freed: ending 2, one stranded', () => {
    const { n, roll } = play([null, ...range(0, 18)]);
    expect(n).toBe(2);
    expect(roll).toEqual({ out: OTHERS, stayed: ['hollis'], lost: [] });
  });

  test('2 misses, 18 others freed, you stay: ending 2, someone else is stranded too', () => {
    const { n, roll } = play([null, null, ...range(1, 18)]);
    expect(n).toBe(2);
    expect(roll).toEqual({ out: OTHERS, stayed: ['hollis'], lost: [] });
  });

  test('Hollis shot, 18 others freed, 1 bullet: no Stay behind; the last bullet, missed or on your own Husk, is ending 2', () => {
    const shots: Hit[] = ['hollis', ...range(1, 18)];
    const t = shoot(newTally(), ...shots);
    expect(t.bullets).toBe(1);
    expect(standUse(t, H)).toBeNull();
    expect(standOver(t, H)).toBe(false);
    const missed = play([...shots, null]);
    expect(missed.n).toBe(2);
    expect(missed.roll).toEqual({ out: OTHERS, stayed: [], lost: ['hollis'] });
    expect(play([...shots, 0]).n).toBe(2);
  });

  test('your Husk freed, walk out with bullets, 7 and 12 in the book: ending 8; without them, ending 2', () => {
    const shots = range(0, 17);
    expect(play(shots, 'walkOut', BOOK_7_12).n).toBe(8);
    const plain = play(shots, 'walkOut');
    expect(plain.n).toBe(2);
    expect(plain.roll.stayed).toEqual(['arlo', 'hollis']);
  });

  test('your Husk freed, Rook shot, walk out with 18 bullets, 7 and 12 in the book: ending 8', () => {
    const { t, n, roll } = play([0, 'rook'], 'walkOut', BOOK_7_12);
    expect(t.bullets).toBe(18);
    expect(n).toBe(8);
    expect(roll.lost).toEqual(['rook']);
  });

  test('20 misses: nobody is freed, you included, so it is no ending 2: ending 10', () => {
    const { n, roll } = play(Array<Hit>(20).fill(null));
    expect(n).toBe(10);
    expect(roll.out).toEqual([]);
  });

  test('all 19 people shot: your own Husk with the last bullet is ending 2, alone; a miss with it is ending 10', () => {
    const alone = play([...C, 0]);
    expect(alone.n).toBe(2);
    expect(alone.roll).toEqual({ out: [], stayed: [], lost: C });
    expect(play([...C, null]).n).toBe(10);
  });

  test('the gun emptied with every Husk left standing, by people shot and by misses: ending 10', () => {
    expect(play(['rook', 'mara', 'ivo', ...Array<Hit>(17).fill(null)]).n).toBe(10);
  });

  test('SP-2: one miss, then Stay: it is not offered, and the stand is not over with 19 bullets in the gun', () => {
    const t = shoot(newTally(), null);
    expect(standUse(t, H)).toBeNull();
    expect(standOver(t, H)).toBe(false);
  });

  test('SP-2: 18 freed and one miss: no Stay; the last bullet on the other Husk is ending 4, on your own ending 2', () => {
    const shots: Hit[] = [null, ...range(1, 18)];
    const t = shoot(newTally(), ...shots);
    expect(t.bullets).toBe(1);
    expect(standUse(t, H)).toBeNull();
    expect(play([...shots, 19]).n).toBe(4);
    expect(play([...shots, 0]).n).toBe(2);
  });

  test('ending 2 always has someone walking out: you, or someone you freed', () => {
    for (const hits of [[null, ...range(0, 18)], [0, ...Array<Hit>(19).fill(null)], [5, ...Array<Hit>(19).fill(null)]] as Hit[][]) {
      const { t, n } = play(hits);
      expect(n).toBe(2);
      expect(t.freed.length).toBeGreaterThan(0);
    }
  });
});

describe('the stand at the door (Decision 16)', () => {
  const c = W.exit.cell;
  const o = cellCenter(c);
  const exit = { cell: c, side: 'S' as const };
  const L = standLayout(exit, 1, H, C);
  const deg = Math.PI / 180;
  const close = (a: number, b: number) => Math.abs(a - b) <= 1e-9;

  test('you stand 0.4 m inside the door, facing out', () => {
    expect(close(L.you.x, o.x)).toBe(true);
    expect(close(L.you.z, o.z + 1.6)).toBe(true);
    expect(close(L.you.yaw, Math.PI)).toBe(true);
  });

  test('the twenty Husks stand on the two arcs, facing you, within 38° and in range', () => {
    const want: [number, number][] = [];
    for (const k of [0.5, 1.5, 2.5, 3.5, 4.5]) for (const s of [1, -1]) want.push([10, s * k * 7.6 * deg]);
    for (const k of [1, 2, 3, 4, 5]) for (const s of [1, -1]) want.push([14, s * k * 7.6 * deg]);
    const places = want.map(([r, th]) => ({ x: o.x - r * Math.sin(th), z: o.z + 1.6 + r * Math.cos(th) }));
    expect(L.husks.map((h) => h.id)).toEqual([...H]);
    const used = new Set<number>();
    for (const h of L.husks) {
      const i = places.findIndex((p, j) => !used.has(j) && close(p.x, h.x) && close(p.z, h.z));
      expect(i, `husk ${h.id}`).toBeGreaterThanOrEqual(0);
      used.add(i);
      const [dx, dz] = [L.you.x - h.x, L.you.z - h.z];
      expect(close(h.yaw, Math.atan2(dx, -dz))).toBe(true);
      const off = Math.atan2(-(h.x - L.you.x), h.z - L.you.z); // angle off the axis (+z), towards across (−x)
      expect(Math.abs(off)).toBeLessThanOrEqual(38 * deg + 1e-9);
      expect(Math.hypot(dx, dz)).toBeLessThanOrEqual(GUN_RANGE);
    }
    expect(used.size).toBe(20);
  });

  test('nothing hides a back Husk: each is clear of every front one, seen from you', () => {
    const HUSK_R = 0.35;
    const gap = Math.asin((HUSK_R * 1.02) / 10) + Math.asin((HUSK_R * 1.02) / 14);
    const angle = (h: { x: number; z: number }) => Math.atan2(h.x - L.you.x, h.z - L.you.z);
    const dist = (h: { x: number; z: number }) => Math.hypot(h.x - L.you.x, h.z - L.you.z);
    const front = L.husks.filter((h) => dist(h) < 12), back = L.husks.filter((h) => dist(h) > 12);
    expect(front.length).toBe(10);
    expect(back.length).toBe(10);
    for (const b of back) for (const f of front) expect(Math.abs(angle(b) - angle(f))).toBeGreaterThanOrEqual(gap);
  });

  test('the people stand in the exit cell, facing out', () => {
    expect(L.people.map((p) => p.id)).toEqual(C);
    for (const p of L.people) {
      expect(worldToCell(p.x, p.z), p.id).toBe(c);
      expect(close(p.yaw, Math.PI)).toBe(true);
    }
  });

  test('the slots are seeded: the same seed gives the same layout, seeds 1 and 2 put Husk 0 apart', () => {
    expect(standLayout(exit, 1, H, C)).toEqual(L);
    const a = standLayout(exit, 1, H, C).husks[0], b = standLayout(exit, 2, H, C).husks[0];
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0.1);
  });

  test('the targets leave out a freed Husk, and a shot person with their Husk', () => {
    const t = shoot(newTally(), 4);
    expect(standTargets(t, L).some((x) => x.kind === 'husk' && x.id === 4)).toBe(false);
    expect(standTargets(t, L).some((x) => x.kind === 'person' && x.id === 'cass')).toBe(false); // walking out
    const u = shoot(newTally(), 'cass');
    const left = standTargets(u, L);
    expect(left.some((x) => x.kind === 'person' && x.id === 'cass')).toBe(false);
    expect(left.some((x) => x.kind === 'husk' && x.id === 4)).toBe(false);
    expect(left.length).toBe(19 + 18);
    const all = standTargets(newTally(), L);
    expect(all.length).toBe(20 + 19);
    const h0 = all.find((x) => x.kind === 'husk' && x.id === 0)!;
    expect(h0.kind === 'husk' && h0.size).toBe(0.98);
  });

  test('a freed person walks out beside you and wide of every Husk', () => {
    for (const ex of [exit, W.exit]) {
      const lay = standLayout(ex, 3, H, C);
      for (const p of lay.people) {
        const route = walkOutRoute(ex, p);
        expect(route[0]).toEqual({ x: p.x, z: p.z });
        for (const q of route.slice(1)) {
          expect(Math.hypot(q.x - lay.you.x, q.z - lay.you.z)).toBeGreaterThanOrEqual(0.5);
          for (const h of lay.husks) expect(Math.hypot(q.x - h.x, q.z - h.z)).toBeGreaterThanOrEqual(3);
        }
        const last = route[route.length - 1];
        const sites = exitSites(ex), line = sites.exit!;
        const out = (last.x - line.x) * Math.sin(line.yaw) - (last.z - line.z) * Math.cos(line.yaw);
        expect(Math.abs(out - STAND.away)).toBeLessThan(1e-9);
      }
    }
  });

  test('exitSites is unchanged', () => {
    const s = exitSites(exit);
    const half = CONFIG.CELL / 2;
    expect(s.exit).toEqual({ x: o.x, z: o.z + half, yaw: Math.PI });
    expect(s.beyond).toEqual({ x: o.x, z: o.z + half + 8, yaw: Math.PI });
  });
});

import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_PROPS, BASE_SOLIDS, SHELTER, SPAWN, WALKIN_HOUSES, footprint, houseWalls, shelterWalls, toWorld, type BaseBox } from '../../src/core/baseLayout';
import { coverOf, seenBy, type Cover } from '../../src/people/cover';
import { MEETING_PLACES, TREE_BLOCK, placeSpot } from '../../src/people/places';
import { newPeople, type Bed, type BedStage } from '../../src/people/state';

// Who a whisperer sees (ruling C5): anyone within notice, but buildings hide anyone, and low cover (the pen, crops,
// field3's bean poles, the forest) hides a crouched player. Positions come from the layout's props, never metres.

const W = CONFIG.WHISPER;
type Pt = { x: number; z: number };
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);
const prop = (id: string) => BASE_PROPS.find((p) => p.id === id)!;
const beds = (...stages: BedStage[]): Bed[] => stages.map((stage) => ({ stage, growth: 0, wateredOn: 0 }));
const BARE = coverOf(beds('bare', 'bare', 'bare', 'bare'));
const standing = (p: Pt) => ({ ...p, crouched: false });
const crouched = (p: Pt) => ({ ...p, crouched: true });
const key = (b: BaseBox) => JSON.stringify([b.minX, b.maxX, b.minZ, b.maxZ]);

describe('cover (ruling C5)', () => {
  test('CONFIG.WHISPER; the table: buildings tall, the pen, field3 and sown or ripe fields 1 m deep, the forest 3 m', () => {
    expect(CONFIG.WHISPER).toEqual({ notice: 10, watcherClear: 1.5 });
    // The walk-in houses' walls, less their doors and windows (base detail part 6.7), and the shelter's walls.
    const tall = WALKIN_HOUSES.flatMap((p) => houseWalls(p, true)).concat(shelterWalls(SHELTER));
    const of = (c: readonly Cover[], low: boolean) => c.filter((k) => k.low === low);
    expect(of(BARE, false).map((c) => key(c.box)).sort()).toEqual(tall.map(key).sort());
    const lowOf = (c: readonly Cover[]) => of(c, true).map((k) => [key(k.box), k.depth]).sort();
    const pen = [key(footprint(prop('pen'))), 1], forest = [key(TREE_BLOCK), 3];
    const field = (n: number) => [key(footprint(prop(`field${n}`))), 1];
    expect(lowOf(BARE)).toEqual([pen, field(3), forest].sort()); // field3's bean poles, whatever its bed
    // The newcomer's fields: field1 ripe, field2 sown, field3 tilled, field4 bare.
    expect(lowOf(coverOf(newPeople().beds))).toEqual([pen, field(1), field(2), field(3), forest].sort());
    expect(lowOf(coverOf(beds('tilled', 'bare', 'ripe', 'sown')))).toEqual([pen, field(3), field(4), forest].sort());
  });

  test('seen and unseen', () => {
    // In the open, down the cross path from the spawn: within notice only.
    const w = { x: SPAWN.x, z: SPAWN.z };
    const out = (d: number) => ({ x: w.x, z: w.z + d });
    expect(seenBy(w, standing(out(8)), BARE)).toBe(true);
    expect(seenBy(w, standing(out(11)), BARE)).toBe(false);
    expect(seenBy(w, crouched(out(8)), BARE)).toBe(true);
    expect(seenBy(w, standing(out(W.notice)), BARE)).toBe(true);

    // Among field3's bean poles, from 8 m out of its front: crouched hides, standing does not.
    const f3 = prop('field3'), poles = placeSpot('meetCrops', 0);
    const edge = toWorld(f3, 0, f3.d / 2);
    const past = { x: poles.x + ((edge.x - poles.x) * 8) / dist(edge, poles), z: poles.z + ((edge.z - poles.z) * 8) / dist(edge, poles) };
    expect(dist(past, poles)).toBeCloseTo(8);
    expect(dist(past, poles)).toBeGreaterThan(dist(edge, poles));
    expect(seenBy(poles, crouched(past), BARE)).toBe(false);
    expect(seenBy(poles, standing(past), BARE)).toBe(true);

    // Behind the workshop, from beside it: a building hides anyone.
    const ws = prop('workshop');
    const back = toWorld(ws, 0, -(ws.d / 2 + 1)), side = toWorld(ws, ws.w / 2 + 1, 0);
    expect(dist(back, side)).toBeLessThan(W.notice);
    expect(seenBy(side, standing(back), BARE)).toBe(false);
    expect(seenBy(side, crouched(back), BARE)).toBe(false);
    expect(seenBy(side, standing(toWorld(ws, ws.w / 2 + 1, -(ws.d / 2 + 1))), BARE)).toBe(true); // round the corner: in sight

    // In the forest, `k` m in from its edge by the hatch, from 8 m out: the line less its last watcherClear m runs k - 1.5
    // m through the trees. 2 m is not the forest's 3 m depth, so seen; 4 m is.
    const midX = (TREE_BLOCK.minX + TREE_BLOCK.maxX) / 2;
    const inForest = (k: number) => {
      const tree = { x: midX, z: TREE_BLOCK.maxZ - k };
      return { tree, player: crouched({ x: midX, z: tree.z + 8 }) };
    };
    expect(TREE_BLOCK.maxZ).toBeLessThan(0); // the edge by the hatch is the block's south side
    const two = inForest(W.watcherClear + 2), four = inForest(W.watcherClear + 4);
    expect(seenBy(two.tree, two.player, BARE)).toBe(true);
    expect(seenBy(four.tree, four.player, BARE)).toBe(false);
    expect(seenBy(four.tree, standing(four.player), BARE)).toBe(true); // standing, the trees hide nothing

    // Field1, from 8 m out of its front: bare it hides nothing; ripe (or sown) it hides a crouched player.
    const f1 = prop('field1'), mid = toWorld(f1, 0, 0), front = toWorld(f1, 0, 8);
    expect(seenBy(mid, crouched(front), BARE)).toBe(true);
    expect(seenBy(mid, crouched(front), coverOf(beds('ripe', 'bare', 'bare', 'bare')))).toBe(false);
    expect(seenBy(mid, crouched(front), coverOf(beds('sown', 'bare', 'bare', 'bare')))).toBe(false);
    expect(seenBy(mid, crouched(front), coverOf(beds('tilled', 'bare', 'bare', 'bare')))).toBe(true);
    expect(seenBy(mid, standing(front), coverOf(beds('ripe', 'bare', 'bare', 'bare')))).toBe(true);

    // Within watcherClear nothing low hides anyone.
    const near = { x: poles.x + 1, z: poles.z };
    expect(seenBy(poles, crouched(near), BARE)).toBe(true);
  });

  test('every meeting place can be crept up on', () => {
    const cover = coverOf(newPeople().beds);
    const r = CONFIG.PLAYER.radius;
    /** Metres from the base centre to the inner face of its walls. */
    const face = ((CONFIG.YARD_MAX - CONFIG.YARD_MIN + 1) * CONFIG.CELL) / 2 - CONFIG.WALL_T / 2;
    const gap = (p: Pt, b: BaseBox) => Math.hypot(Math.max(0, b.minX - p.x, p.x - b.maxX), Math.max(0, b.minZ - p.z, p.z - b.maxZ));
    const clear = (p: Pt) => Math.abs(p.x) < face - r && Math.abs(p.z) < face - r && BASE_SOLIDS.every((b) => gap(p, b) >= r);
    for (const place of MEETING_PLACES) {
      const slots = [0, 1, 2].map((k) => placeSpot(place, k));
      let found: Pt | null = null;
      for (let d = 6; d <= 9 && !found; d += 0.25) {
        for (let deg = 0; deg < 360 && !found; deg += 3) {
          const a = (deg * Math.PI) / 180, p = { x: slots[0].x + d * Math.sin(a), z: slots[0].z - d * Math.cos(a) };
          if (clear(p) && slots.every((w) => !seenBy(w, crouched(p), cover))) found = p;
        }
      }
      expect(found, place).not.toBeNull();
    }
  });
});

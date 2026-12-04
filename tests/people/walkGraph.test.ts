import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_PROPS, BASE_SOLIDS, SPAWN, TREES, WALKIN_HOUSES, doorStep, footprint, roomAt, toWorld, type BaseBox, type BaseProp } from '../../src/core/baseLayout';
import { roomItems } from '../../src/core/houseRooms';
import { DIRS, SIDE_UNIT, edgeOfSide, worldToCell, type Dir } from '../../src/core/grid';
import { generateBaseMaze } from '../../src/core/mazeGen';
import { isYard } from '../../src/core/sectors';
import { MEETING_PLACES, PLACE_SLOTS, placeSpot, type PlaceId, type Spot } from '../../src/people/places';
import { WALK_GRAPH, buildWalkGraph, nodeNear, routeBetween, nearestWays, segmentClear } from '../../src/people/walkGraph';

// Places and the walk graph are in world metres from the base centre, where the hatch is; north is -z. Nothing here
// names a cell or a metre of the layout: positions come from BASE_PROPS, TREES, placeSpot, SPAWN and CONFIG.

const R = CONFIG.PEOPLE.radius;
const EPS = 1e-9;
/** Metres from the base centre to the middle of its walls, where the gates are, and to their inner face. */
const GATE_LINE = ((CONFIG.YARD_MAX - CONFIG.YARD_MIN + 1) * CONFIG.CELL) / 2;
const WALL_FACE = GATE_LINE - CONFIG.WALL_T / 2;
/** Half the opening of a gate: a cell less the walls either side of it. */
const GATE_HALF = (CONFIG.CELL - CONFIG.WALL_T) / 2;

type Pt = { x: number; z: number };
interface Slot { place: PlaceId; slot: number; spot: Spot }

const PLACES = Object.keys(PLACE_SLOTS) as PlaceId[];
const SLOTS: Slot[] = PLACES.flatMap((place) =>
  Array.from({ length: PLACE_SLOTS[place] }, (_, slot) => ({ place, slot, spot: placeSpot(place, slot) })));
const slotsOf = (place: PlaceId) => SLOTS.filter((s) => s.place === place).map((s) => s.spot);

/** The pinned hash of the built graph (see its test). Part 6b: nodes inside every walk-in house, and the places by the beds. */
const PINNED = 323244934;
/** The pinned hash of the routes (see its test). Part 6b: the beds' places, and the bell tower's slot inside by the rope. */
const PINNED_ROUTES = 955804800;

const prop = (id: string): BaseProp => BASE_PROPS.find((p) => p.id === id)!;
const CAGE = BASE_PROPS.find((p) => p.kind === 'cage')!;
const trunkBox = (t: { x: number; z: number; r: number }): BaseBox => ({ minX: t.x - t.r, maxX: t.x + t.r, minZ: t.z - t.r, maxZ: t.z + t.r });

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);
/** Metres from a point to a box, 0 inside it. */
const pointBox = (p: Pt, b: BaseBox) => Math.hypot(Math.max(b.minX - p.x, 0, p.x - b.maxX), Math.max(b.minZ - p.z, 0, p.z - b.maxZ));
/**
 * The nearest a segment comes to a box. The distance to a convex box is convex along the segment, so a ternary search
 * finds its least: a different method from walkGraph's, on purpose.
 */
function segmentBox(a: Pt, b: Pt, box: BaseBox): number {
  const at = (t: number) => pointBox({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }, box);
  let lo = 0, hi = 1;
  for (let i = 0; i < 80; i++) {
    const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
    if (at(m1) <= at(m2)) hi = m2;
    else lo = m1;
  }
  return Math.min(at(lo), at(0), at(1));
}
/** The nearest a segment comes to any solid (boxes farther than `R` from its bounding box are skipped: they are clear). */
function segmentGap(a: Pt, b: Pt): number {
  const span: BaseBox = { minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z) };
  let least = Infinity;
  for (const s of BASE_SOLIDS) {
    const near = Math.hypot(Math.max(0, s.minX - span.maxX, span.minX - s.maxX), Math.max(0, s.minZ - span.maxZ, span.minZ - s.maxZ));
    if (near < R) least = Math.min(least, segmentBox(a, b, s));
  }
  return least;
}

/** The way a spot faces, the player's convention: yaw 0 faces -z, forward is (sin yaw, -cos yaw). */
const forward = (s: Spot): Pt => ({ x: Math.sin(s.yaw), z: -Math.cos(s.yaw) });
/** How squarely a spot faces a point: 1 straight at it. */
const facing = (s: Spot, p: Pt) => {
  const f = forward(s), d = dist(s, p);
  return (f.x * (p.x - s.x) + f.z * (p.z - s.z)) / d;
};
const centroid = (ps: Pt[]): Pt => ({ x: ps.reduce((a, p) => a + p.x, 0) / ps.length, z: ps.reduce((a, p) => a + p.z, 0) / ps.length });

/** The node standing exactly at a point, or -1. */
const nodeAt = (p: Pt) => WALK_GRAPH.nodes.findIndex((n) => n.x === p.x && n.z === p.z);
function flood(start: number): Set<number> {
  const seen = new Set([start]), queue = [start];
  while (queue.length > 0) for (const n of WALK_GRAPH.adj[queue.shift()!]) if (!seen.has(n)) { seen.add(n); queue.push(n); }
  return seen;
}
const edges = (): [number, number][] => WALK_GRAPH.adj.flatMap((ns, i) => ns.filter((j) => j > i).map((j): [number, number] => [i, j]));

/** A point is in the base, or in a gateway: past the walls' inner face only within a gate's opening, less a person's radius. */
function inBaseOrGateway(p: Pt): boolean {
  const ax = Math.abs(p.x), az = Math.abs(p.z);
  if (ax <= WALL_FACE && az <= WALL_FACE) return true;
  const lateral = ax > WALL_FACE ? az : ax, depth = Math.max(ax, az);
  return lateral <= GATE_HALF - R + EPS && depth <= GATE_LINE + CONFIG.CELL - CONFIG.WALL_T / 2 - R + EPS;
}

/** The tree block (the box round every trunk) and the unit steps into it from its corner nearest the hatch. */
const BLOCK: BaseBox = {
  minX: Math.min(...TREES.map((t) => t.x - t.r)), maxX: Math.max(...TREES.map((t) => t.x + t.r)),
  minZ: Math.min(...TREES.map((t) => t.z - t.r)), maxZ: Math.max(...TREES.map((t) => t.z + t.r)),
};
const nearer = (lo: number, hi: number, c: number) => (Math.abs(lo - c) < Math.abs(hi - c) ? { at: lo, inward: 1 } : { at: hi, inward: -1 });
const CORNER = { x: nearer(BLOCK.minX, BLOCK.maxX, CAGE.x), z: nearer(BLOCK.minZ, BLOCK.maxZ, CAGE.z) };

describe('places (spec §6)', () => {
  test('the places and their slots', () => {
    expect(PLACE_SLOTS).toEqual({
      cookhouse: 24, campfire: 20, hut1: 3, hut2: 3, hut3: 3, hut4: 3, hut5: 3, hut6: 3,
      gateN: 2, gateE: 2, gateS: 2, gateW: 2, outN: 2, outE: 2, outS: 2, outW: 2,
      chartHouse: 3, bellTower: 1, healer: 3, workshop: 4, pen: 3, fields: 4, forestEdge: 3, cage: 3,
      meetForest: 3, meetWorkshop: 3, meetCrops: 3,
      hut1Beds: 3, hut2Beds: 3, hut3Beds: 3, hut4Beds: 3, hut5Beds: 3, hut6Beds: 3, workshopCot: 1, healerCots: 2,
    });
    for (const place of PLACES) {
      for (const bad of [-1, PLACE_SLOTS[place], 0.5, NaN]) expect(() => placeSpot(place, bad)).toThrow();
      // A copy each call: changing one never moves the place.
      const s = placeSpot(place, 0), x = s.x;
      s.x += 100;
      expect(placeSpot(place, 0).x).toBe(x);
    }
    expect(() => placeSpot('nowhere' as PlaceId, 0)).toThrow();
  });

  test('every place spot stands clear, inside the base', () => {
    const gates = generateBaseMaze(1).gateEdges;
    for (const { place, spot } of SLOTS) {
      expect(Number.isFinite(spot.x) && Number.isFinite(spot.z) && Number.isFinite(spot.yaw)).toBe(true);
      for (const b of BASE_SOLIDS) expect(pointBox(spot, b)).toBeGreaterThanOrEqual(R);
      if (place.startsWith('out')) {
        const cell = worldToCell(spot.x, spot.z), d = place.slice(3) as Dir;
        expect(cell).toBeGreaterThanOrEqual(0);
        expect(isYard(cell)).toBe(false);
        expect(DIRS.map((side) => edgeOfSide(cell, side))).toContain(gates[d]);
      } else {
        expect(Math.max(Math.abs(spot.x), Math.abs(spot.z))).toBeLessThanOrEqual(WALL_FACE - 1);
      }
    }
    // No two slots on one spot: people standing still keep 0.6 m apart.
    for (let i = 0; i < SLOTS.length; i++) for (let j = i + 1; j < SLOTS.length; j++) {
      expect(dist(SLOTS[i].spot, SLOTS[j].spot)).toBeGreaterThanOrEqual(0.6);
    }
  });

  test('each place stands where the plan puts it', () => {
    const cook = prop('cookhouse');
    const out = (p: BaseProp): Pt => { const c = toWorld(p, 0, 0), o = toWorld(p, 0, 1); return { x: o.x - c.x, z: o.z - c.z }; };
    const along = (p: BaseProp, s: Pt) => { const o = out(p); return (s.x - p.x) * o.x + (s.z - p.z) * o.z; };
    // The cookhouse: an arc 3–7.5 m out from its door step, facing its door.
    for (const s of slotsOf('cookhouse')) {
      expect(dist(s, doorStep(cook))).toBeGreaterThanOrEqual(3 - EPS);
      expect(dist(s, doorStep(cook))).toBeLessThanOrEqual(7.5 + EPS);
      expect(along(cook, s)).toBeGreaterThan(along(cook, doorStep(cook)));
      expect(facing(s, toWorld(cook, 0, cook.d / 2))).toBeGreaterThan(0.999);
    }
    // The campfire: a ring 2.6–3.2 m out, facing in.
    const fire = prop('campfire');
    for (const s of slotsOf('campfire')) {
      expect(dist(s, fire)).toBeGreaterThanOrEqual(2.6 - EPS);
      expect(dist(s, fire)).toBeLessThanOrEqual(3.2 + EPS);
      expect(facing(s, fire)).toBeGreaterThan(0.999);
    }
    // Each hut: at its door, facing in.
    for (const hut of BASE_PROPS.filter((p) => p.kind === 'hut')) {
      for (const s of slotsOf(hut.id as PlaceId)) {
        expect(dist(s, doorStep(hut))).toBeLessThanOrEqual(1);
        expect(forward(s).x * -out(hut).x + forward(s).z * -out(hut).z).toBeGreaterThan(0.999);
      }
    }
    // The gates: 2 m inside the gate, in its opening, facing out; the bell tower at its door.
    for (const d of DIRS) {
      const [ux, uz] = SIDE_UNIT[d];
      for (const s of slotsOf(`gate${d}`)) {
        expect(s.x * ux + s.z * uz).toBeCloseTo(GATE_LINE - 2, 9);
        expect(Math.abs(s.x * uz - s.z * ux)).toBeLessThan(GATE_HALF - R);
        expect(forward(s).x * ux + forward(s).z * uz).toBeGreaterThan(0.999);
      }
    }
    // The bell tower's one: in its ground room (part 6b), half a metre from the rope's foot, facing it.
    const bell = prop('bellTower'), rope = roomItems('bellTower', 'bellTower').find((i) => i.spot === 'rope')!;
    const ropeAt = toWorld(bell, rope.x, rope.z), ringer = placeSpot('bellTower', 0);
    expect(roomAt(ringer.x, ringer.z)).toBe(WALKIN_HOUSES.indexOf(bell as (typeof WALKIN_HOUSES)[number]));
    expect(dist(ringer, ropeAt)).toBeCloseTo(0.5, 9);
    expect(facing(ringer, ropeAt)).toBeGreaterThan(0.999);
    // Beside each bed (part 6b): in its house's room, facing the bed, within a metre and a half of its middle.
    for (const [place, id, spots] of [
      ...['hut1', 'hut2', 'hut3', 'hut4', 'hut5', 'hut6'].map((h) => [`${h}Beds`, h, ['bed.0', 'bed.1', 'bed.2']] as const),
      ['workshopCot', 'workshop', ['cot.hollis']] as const, ['healerCots', 'healer', ['cot.0', 'cot.1']] as const,
    ]) {
      const p = prop(id), items = roomItems(id, (p as (typeof WALKIN_HOUSES)[number]).kind);
      slotsOf(place as PlaceId).forEach((s, k) => {
        const bed = items.find((i) => i.spot === spots[k])!, mid = toWorld(p, bed.x, bed.z);
        expect(roomAt(s.x, s.z), `${place} ${k}`).toBe(WALKIN_HOUSES.indexOf(p as (typeof WALKIN_HOUSES)[number]));
        expect(dist(s, mid), `${place} ${k}`).toBeLessThan(1.5);
        expect(facing(s, mid), `${place} ${k}`).toBeGreaterThan(0.9);
      });
    }
    // Where a door step will hold a duty station, no one stands within 2.5 m of it (Review Focus 5).
    for (const id of ['cookhouse', 'healer', 'workshop', 'pen'] as const) {
      for (const s of slotsOf(id)) expect(dist(s, doorStep(prop(id)))).toBeGreaterThanOrEqual(2.5);
    }
    // The working fronts: before the building, within 2 m of its front.
    for (const id of ['chartHouse', 'healer', 'workshop', 'pen'] as const) {
      const p = prop(id);
      for (const s of slotsOf(id)) {
        expect(along(p, s) - p.d / 2).toBeGreaterThan(0);
        expect(along(p, s) - p.d / 2).toBeLessThanOrEqual(2);
      }
    }
    // The fields: on field1's edge nearest the hatch, and the hatch rim.
    const field1 = footprint(prop('field1'));
    for (const s of slotsOf('fields')) {
      const edge = Math.min(s.x - field1.minX, field1.maxX - s.x, s.z - field1.minZ, field1.maxZ - s.z);
      expect(Math.abs(edge)).toBeLessThanOrEqual(1);
      expect(dist(s, CAGE)).toBeLessThan(dist(prop('field1'), CAGE));
    }
    for (const s of slotsOf('cage')) expect(pointBox(s, footprint(CAGE))).toBeLessThanOrEqual(1);
    // The forest's edge: just outside the tree block, facing into it.
    for (const s of slotsOf('forestEdge')) {
      expect(pointBox(s, BLOCK)).toBeGreaterThan(R);
      expect(pointBox(s, BLOCK)).toBeLessThanOrEqual(1.5);
      expect(facing(s, { x: (BLOCK.minX + BLOCK.maxX) / 2, z: (BLOCK.minZ + BLOCK.maxZ) / 2 })).toBeGreaterThan(0.5);
    }
  });

  test('meeting places have cover nearby', () => {
    expect([...MEETING_PLACES]).toEqual(['meetForest', 'meetWorkshop', 'meetCrops']);
    const covers = [
      ...BASE_PROPS.filter((p) => p.solid || p.kind === 'field').map((p) => (q: Pt) => pointBox(q, footprint(p))),
      ...TREES.map((t) => (q: Pt) => dist(q, t) - t.r),
    ];
    for (const m of MEETING_PLACES) {
      const huddle = slotsOf(m), c = centroid(huddle);
      expect(huddle).toHaveLength(3);
      expect(Math.min(...covers.map((gap) => gap(huddle[0])))).toBeLessThanOrEqual(4);
      // Huddled, facing in.
      for (const s of huddle) {
        expect(dist(s, c)).toBeLessThanOrEqual(1);
        expect(facing(s, c)).toBeGreaterThan(0.999);
      }
    }
    // The forest's: 5 m or more inside the tree block from its corner nearest the hatch, every trunk 1 m or more away.
    const forest = centroid(slotsOf('meetForest'));
    expect((forest.x - CORNER.x.at) * CORNER.x.inward).toBeGreaterThanOrEqual(5 - EPS);
    expect((forest.z - CORNER.z.at) * CORNER.z.inward).toBeGreaterThanOrEqual(5 - EPS);
    for (const t of TREES) expect(pointBox(forest, trunkBox(t))).toBeGreaterThanOrEqual(1 - EPS);
    // The workshop's: 1.5 m behind its back wall. The crops': near field3's centre.
    const shop = prop('workshop'), behind = centroid(slotsOf('meetWorkshop'));
    expect(pointBox(behind, footprint(shop))).toBeCloseTo(1.5, 9);
    expect(dist(behind, toWorld(shop, 0, -shop.d / 2))).toBeCloseTo(1.5, 9);
    const field3 = prop('field3'), crops = centroid(slotsOf('meetCrops'));
    expect(pointBox(crops, footprint(field3))).toBe(0);
    expect(dist(crops, field3)).toBeLessThanOrEqual(1);
  });
});

describe('the walk graph (spec §6)', () => {
  test('every walk-graph edge keeps clear of the solids', () => {
    const { nodes, adj } = WALK_GRAPH;
    expect(adj).toHaveLength(nodes.length);
    const keys = new Set(nodes.map((n) => `${n.x},${n.z}`));
    expect(keys.size).toBe(nodes.length); // no two nodes on one point
    for (let i = 0; i < adj.length; i++) {
      expect(new Set(adj[i]).size).toBe(adj[i].length);
      for (const j of adj[i]) {
        expect(j).not.toBe(i);
        expect(adj[j]).toContain(i); // both ways
      }
    }
    const list = edges();
    expect(list.length).toBeGreaterThan(nodes.length);
    for (const [i, j] of list) {
      expect(segmentClear(nodes[i].x, nodes[i].z, nodes[j].x, nodes[j].z)).toBe(true);
      expect(segmentGap(nodes[i], nodes[j])).toBeGreaterThanOrEqual(R - EPS);
      // An edge leaves the walls only through a gate.
      for (let k = 0; k <= 20; k++) {
        const t = k / 20;
        expect(inBaseOrGateway({ x: nodes[i].x + (nodes[j].x - nodes[i].x) * t, z: nodes[i].z + (nodes[j].z - nodes[i].z) * t })).toBe(true);
      }
    }
    // segmentClear itself: a line through the hatch is blocked, one beside it is clear, and a wider berth blocks it.
    const rim = footprint(CAGE);
    expect(segmentClear(CAGE.x, rim.minZ - 5, CAGE.x, rim.maxZ + 5)).toBe(false);
    const beside = rim.maxX + R + 0.1;
    expect(segmentClear(beside, rim.minZ - 5, beside, rim.maxZ + 5)).toBe(true);
    expect(segmentClear(beside, rim.minZ - 5, beside, rim.maxZ + 5, R + 0.2)).toBe(false);
    expect(segmentClear(SPAWN.x, SPAWN.z, SPAWN.x, SPAWN.z)).toBe(true);
  });

  test('the graph is one piece', () => {
    const start = nodeNear(SPAWN.x, SPAWN.z);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(segmentClear(SPAWN.x, SPAWN.z, WALK_GRAPH.nodes[start].x, WALK_GRAPH.nodes[start].z)).toBe(true);
    expect(flood(start).size).toBe(WALK_GRAPH.nodes.length);
  });

  test('every place spot is reachable from SPAWN', () => {
    const reached = flood(nodeNear(SPAWN.x, SPAWN.z));
    for (const { spot } of SLOTS) {
      expect(nodeAt(spot)).toBeGreaterThanOrEqual(0);
      expect(reached.has(nodeAt(spot))).toBe(true);
    }
    // And a route runs there from beside the spawn, from its spot to the other's, every leg clear.
    const from = { place: 'cage' as const, slot: 0 };
    for (const { place, slot, spot } of SLOTS) {
      const r = routeBetween(from, { place, slot });
      expect(r.points[0]).toEqual({ x: placeSpot('cage', 0).x, z: placeSpot('cage', 0).z });
      expect(r.points[r.points.length - 1]).toEqual({ x: spot.x, z: spot.z });
      let length = 0;
      for (let k = 1; k < r.points.length; k++) {
        const a = r.points[k - 1], b = r.points[k];
        expect(dist(a, b)).toBeGreaterThan(0);
        expect(segmentClear(a.x, a.z, b.x, b.z)).toBe(true);
        expect(segmentGap(a, b)).toBeGreaterThanOrEqual(R - EPS);
        for (let s = 0; s <= 20; s++) expect(inBaseOrGateway({ x: a.x + ((b.x - a.x) * s) / 20, z: a.z + ((b.z - a.z) * s) / 20 })).toBe(true);
        length += dist(a, b);
      }
      expect(r.length).toBeCloseTo(length, 9);
    }
  });

  test('a route leaves the walls only through a gate', () => {
    // Pulled taut, a route from a hut to the maze cell beyond a gate would cut through the wall; it must not.
    const outside = SLOTS.filter((s) => s.place.startsWith('out'));
    expect(outside).toHaveLength(8);
    for (const o of outside) {
      for (const { place, slot } of SLOTS) {
        const pts = routeBetween({ place: o.place, slot: o.slot }, { place, slot }).points;
        for (let k = 1; k < pts.length; k++) {
          for (let s = 0; s <= 40; s++) {
            expect(inBaseOrGateway({ x: pts[k - 1].x + ((pts[k].x - pts[k - 1].x) * s) / 40, z: pts[k - 1].z + ((pts[k].z - pts[k - 1].z) * s) / 40 })).toBe(true);
          }
        }
      }
    }
  });

  test('routes are the same on every call and every build', () => {
    expect(buildWalkGraph()).toEqual(WALK_GRAPH);
    for (let i = 0; i < PLACES.length; i++) {
      const a = { place: PLACES[i], slot: 0 }, b = { place: PLACES[(i + 7) % PLACES.length], slot: PLACE_SLOTS[PLACES[(i + 7) % PLACES.length]] - 1 };
      const first = routeBetween(a, b);
      expect(routeBetween({ ...a }, { ...b })).toEqual(first);
      // No shorter than the straight line, and the same way back.
      expect(first.length).toBeGreaterThanOrEqual(dist(placeSpot(a.place, a.slot), placeSpot(b.place, b.slot)) - EPS);
      expect([...routeBetween(b, a).points].reverse()).toEqual(first.points);
      expect(routeBetween(b, a).length).toBeCloseTo(first.length, 9);
      // A spot to itself goes nowhere.
      const still = routeBetween(a, a);
      expect(still.length).toBe(0);
      expect(still.points).toEqual([{ x: placeSpot(a.place, a.slot).x, z: placeSpot(a.place, a.slot).z }]);
    }
    expect(() => routeBetween({ place: 'cage', slot: 0 }, { place: 'cage', slot: 3 })).toThrow();
  });
  test('the built graph is pinned: every node, and every link, bit for bit', () => {
    // FNV-1a 32-bit over each node's x and z and each node's neighbour list. A cheaper build must give this same graph.
    let h = 0x811c9dc5;
    const feed = (text: string) => {
      for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
    };
    WALK_GRAPH.nodes.forEach((n, i) => feed(`${i}:${n.x},${n.z}|${WALK_GRAPH.adj[i].join(',')};`));
    expect(WALK_GRAPH.nodes.length).toBe(WALK_GRAPH.adj.length);
    expect(h).toBe(PINNED);
  });

  test('the routes are pinned: every slot of every place to the next place\'s first, point for point', () => {
    // FNV-1a 32-bit over each route's length and points. A build in steps must join each place spot to the same nodes.
    let h = 0x811c9dc5;
    const feed = (text: string) => {
      for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
    };
    for (let i = 0; i < PLACES.length; i++) {
      const to = { place: PLACES[(i + 1) % PLACES.length], slot: 0 };
      for (let slot = 0; slot < PLACE_SLOTS[PLACES[i]]; slot++) {
        const r = routeBetween({ place: PLACES[i], slot }, to);
        feed(`${PLACES[i]}:${slot}:${r.length}:${r.points.map((p) => `${p.x},${p.z}`).join(' ')};`);
      }
    }
    expect(h).toBe(PINNED_ROUTES);
  });

  test('nearestWays gives what sorting every node by distance gave: nearest first, a tie to the lower index, none at the point', () => {
    // The old build: every way node by (distance, index), the first `k` that are not at the point and have a clear line.
    const sorted = (nodes: Pt[], ways: number, p: Pt, k: number, clear: (a: Pt, b: Pt) => boolean): number[] => {
      const order = Array.from({ length: ways }, (_, i) => ({ i, d: Math.hypot(nodes[i].x - p.x, nodes[i].z - p.z) })).sort((a, b) => a.d - b.d || a.i - b.i);
      const out: number[] = [];
      for (const { i, d } of order) {
        if (out.length === k) break;
        if (d > 0 && clear(p, nodes[i])) out.push(i);
      }
      return out;
    };
    const nodes: Pt[] = [
      { x: 3, z: 0 }, { x: -3, z: 0 }, { x: 0, z: 3 }, { x: 0, z: 0 }, { x: 5, z: 5 }, { x: 0, z: -3 }, { x: 1, z: 1 }, { x: 9, z: 0 }, { x: 99, z: 99 },
    ];
    const ways = nodes.length - 1; // the last is a place spot, not a way node
    const all = () => true;
    const noEast = (_: Pt, b: Pt) => b.x <= 0;
    const evens = (_: Pt, b: Pt) => nodes.indexOf(b) % 2 === 0;
    for (const p of [{ x: 0, z: 0 }, { x: 0.5, z: -0.5 }, { x: 2, z: 2 }, { x: 100, z: 0 }]) {
      for (const clear of [all, noEast, evens, () => false]) {
        for (const k of [0, 1, 3, 12]) expect(nearestWays(nodes, ways, p, k, clear), `${JSON.stringify(p)} k=${k}`).toEqual(sorted(nodes, ways, p, k, clear));
      }
    }
    // The tie: from the origin, nodes 0, 1, 2 and 5 are all 3 m away: the lower indices come first; node 3 is at the origin.
    expect(nearestWays(nodes, ways, { x: 0, z: 0 }, 4, all)).toEqual([6, 0, 1, 2]);
  });
});

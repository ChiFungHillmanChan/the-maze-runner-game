import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { CELL_COUNT, DIRS, EDGE_COUNT, MID, SIDE_UNIT, canPass, cellCenter, cellIdx, cellXY, edgeOfSide, inBounds, neighbor, type Dir, type Walls } from '../../src/core/grid';
import { sectorOfCell } from '../../src/core/sectors';
import { wallsAt } from '../../src/core/timeline';
import { edgeBox } from '../../src/core/wallBoxes';
import { createWorld } from '../../src/core/world';
import { CAST, type NpcId } from '../../src/people/cast';
import { placeSpot, type PlaceId, type Spot } from '../../src/people/places';
import type { SceneSite } from '../../src/story/beat';
import { cacheSpot, slabPose } from '../../src/story/beats/rescue';
import type { SceneId } from '../../src/story/ids';
import { checkScene, sceneEnd, sceneFrame, type AnchorCtx, type Scene, type SceneProbe } from '../../src/story/scene';
import { ACT2_SCENES } from '../../src/story/scenes/act2';
import { rescueSite } from '../../src/story/sites';

// Act 2's scenes (Task 25): the rescue's five. Every anchor here is built from a generated world (its rescue site, its
// walls) or the base's own places, never a literal cell or metre.

const IDS: readonly SceneId[] = ['rescueFound', 'cacheSettle', 'dawnSafe', 'dawnLost', 'rescueHome'];
const SEEDS = [1, 2, 3, 4, 5];
const DAY = 16;
const TP: TimePoint = { day: DAY, phase: 'day', t: 430 };
const scene = (id: SceneId): Scene => {
  const s = ACT2_SCENES[id];
  if (!s) throw new Error(`${id} is not written`);
  return s;
};

const dist = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
const yawToward = (from: { x: number; z: number }, to: { x: number; z: number }): number => Math.atan2(to.x - from.x, -(to.z - from.z));
/** Metres from `of` along `spot`'s facing: positive is out of a spot facing out. */
const along = (spot: Spot, p: { x: number; z: number }): number => (p.x - spot.x) * Math.sin(spot.yaw) - (p.z - spot.z) * Math.cos(spot.yaw);

// --- Worlds ---------------------------------------------------------------------------------------------------------

interface Fixture {
  label: string;
  walls: Walls;
  /** Ivo's cell, and the cache's. */
  ivoCell: number;
  cacheCell: number;
  /** Ivo's cell centre, which is where he lies (the beat's `siteSpot`). */
  ivo: Spot;
  cache: Spot;
  /** Where the world's slab stands: what the beat gives the scenes at the cache as `site`. */
  slab: { x: number; z: number; yaw: number };
}

const fixtures = new Map<number, Fixture>();
function fixtureOf(seed: number): Fixture {
  const cached = fixtures.get(seed);
  if (cached) return cached;
  const world = createWorld(seed);
  const walls = wallsAt(world, TP, { coreDoorOpen: false });
  for (let cell = 0; cell < CELL_COUNT; cell += 61) {
    const zone = sectorOfCell(cell);
    const site = zone < 0 ? null : rescueSite(world, walls, cell, zone, seed, DAY);
    if (!site) continue;
    const f: Fixture = {
      label: `seed ${seed}`, walls, ivoCell: site.ivo, cacheCell: site.cache,
      ivo: { ...cellCenter(site.ivo), yaw: 0 }, cache: cacheSpot(walls, site.cache), slab: slabPose(walls, site.slab),
    };
    fixtures.set(seed, f);
    return f;
  }
  throw new Error(`no rescue site for seed ${seed}`);
}

/**
 * A dead end with its one way out on side `d`, in a grid of closed cells: the beat's own `cacheSpot` and `slabPose` for it.
 * The generated worlds give any of the four mouths; this gives each of them, with the corridor beyond shut at its far end.
 */
function mouthFixture(d: Dir): Fixture {
  const walls: Walls = new Uint8Array(EDGE_COUNT).fill(1);
  const cacheCell = cellIdx(MID, MID);
  walls[edgeOfSide(cacheCell, d)] = 0;
  const ivoCell = neighbor(cacheCell, d);
  return {
    label: `a mouth to the ${d}`, walls, ivoCell, cacheCell,
    ivo: { ...cellCenter(ivoCell), yaw: 0 }, cache: cacheSpot(walls, cacheCell), slab: slabPose(walls, cacheCell),
  };
}

const SEED_WORLDS = (): Fixture[] => SEEDS.map(fixtureOf);
/** Every dead end the cache scenes must fit: the five worlds' and each of the four mouths. */
const CACHES = (): Fixture[] => [...SEED_WORLDS(), ...DIRS.map(mouthFixture)];

/** The walls round `cells` (within three cells) as boxes: all a point in these scenes can meet. */
function blockedNear(walls: Walls, cells: readonly number[]): (x: number, z: number) => boolean {
  const edges = new Set<number>();
  for (const c of cells) {
    const [cx, cy] = cellXY(c);
    for (let y = cy - 3; y <= cy + 3; y++) {
      for (let x = cx - 3; x <= cx + 3; x++) {
        if (!inBounds(x, y)) continue;
        for (const d of DIRS) {
          const e = edgeOfSide(cellIdx(x, y), d);
          if (e >= 0 && walls[e] === 1) edges.add(e);
        }
      }
    }
  }
  const boxes = [...edges].map(edgeBox);
  return (x, z) => boxes.some((b) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ);
}

const anchorsOf = (player: Spot, site: SceneSite): AnchorCtx => ({
  player, npc: () => ({ ...player }), place: (p: PlaceId, slot: number) => placeSpot(p, slot), site,
});
const probe = (f: Fixture, player: Spot, site: SceneSite): SceneProbe => ({
  anchors: anchorsOf(player, site),
  blocked: blockedNear(f.walls, [f.ivoCell, f.cacheCell]),
});

/** The player 2.5 m from Ivo on each of his open sides (within RESCUE.reach), looking at him. */
function reachers(f: Fixture): Spot[] {
  const spots = DIRS.filter((d) => canPass(f.walls, f.ivoCell, d)).map((d) => {
    const [ux, uz] = SIDE_UNIT[d];
    const at = { x: f.ivo.x + ux * 2.5, z: f.ivo.z + uz * 2.5 };
    return { ...at, yaw: yawToward(at, f.ivo) };
  });
  return [...spots, { x: f.ivo.x, z: f.ivo.z, yaw: 0 }];
}

/** The player at the slab: just inside the cell, and out in the corridor, each looking at the cache. */
function atTheSlab(f: Fixture): Spot[] {
  const out = (m: number): Spot => ({ x: f.cache.x + Math.sin(f.cache.yaw) * m, z: f.cache.z - Math.cos(f.cache.yaw) * m, yaw: f.cache.yaw + Math.PI });
  return [out(1.2), out(3.4)];
}

/** Where a player walking in through each of the base's gates stands on their first step inside, looking in. */
const GATES: readonly PlaceId[] = ['gateN', 'gateE', 'gateS', 'gateW'];
const FIRST_STEP = 1.7; // the gate's spots stand 2 m inside it; the player has come 0.3 m in
function justInside(): Spot[] {
  return GATES.flatMap((g) => [0, 1].map((slot) => {
    const s = placeSpot(g, slot);
    return { x: s.x + Math.sin(s.yaw) * FIRST_STEP, z: s.z - Math.cos(s.yaw) * FIRST_STEP, yaw: s.yaw + Math.PI };
  }));
}

const CROWD: readonly NpcId[] = CAST.filter((d) => d.id !== 'ivo' && d.arrivesOn === undefined).map((d) => d.id).slice(0, 12);
/** Somewhere nobody is: the base's hatch, far from every cache. */
const FAR: Spot = { ...placeSpot('cage', 0) };

/** What the beat passes the scenes at the cache: the cache's spot (cacheSettle also gets where Ivo lay as `site`, which it does not use). */
const atCache = (f: Fixture): SceneSite => ({ site: f.ivo, cache: f.cache });
/**
 * What the beat passes dawnLost (A-M4): `site`, the place he spent the night read from its way out as the cache is, and
 * `cache` only when that was his cache. Lost from the cache, both are the cache's spot; lost where he lay, `site` is his own
 * cell's and there is no `cache`.
 */
const lostFromCache = (f: Fixture): SceneSite => ({ site: f.cache, cache: f.cache });
const lostWhereHeLay = (f: Fixture): SceneSite => ({ site: cacheSpot(f.walls, f.ivoCell) });
/** The anchors each cache scene is given, as the beat gives them. */
const sitesFor = (id: SceneId, f: Fixture): SceneSite => (id === 'dawnLost' ? lostFromCache(f) : atCache(f));

/** Every probe the scene must fit: the seeds 1..5's worlds, and for the cache scenes each of the four mouths too. */
function probesFor(id: SceneId): SceneProbe[] {
  switch (id) {
    case 'rescueFound': return SEED_WORLDS().flatMap((f) => reachers(f).map((p) => probe(f, p, { site: f.ivo, cache: f.cache })));
    case 'cacheSettle': return CACHES().flatMap((f) => atTheSlab(f).map((p) => probe(f, p, atCache(f))));
    case 'dawnSafe':
    case 'dawnLost': return CACHES().flatMap((f) => [probe(f, FAR, sitesFor(id, f)), probe(f, { ...f.cache }, sitesFor(id, f))]);
    case 'rescueHome': return SEED_WORLDS().flatMap((f) => justInside().map((p) => probe(f, p, { crowd: CROWD })));
    default: return [];
  }
}

// --- The required checks -------------------------------------------------------------------------------------------------

test('every scene passes checkScene for the anchors of seeds 1..5', () => {
  for (const id of IDS) {
    const probes = probesFor(id);
    expect(probes.length, `${id} has probes`).toBeGreaterThanOrEqual(SEEDS.length + 4 * (id === 'rescueFound' || id === 'rescueHome' ? 0 : 1));
    expect(checkScene(scene(id), probes), id).toEqual([]);
  }
});

test('the checks catch what they are for: a camera off the eye, a mark in a wall, a speaker nobody sees', () => {
  const f = fixtureOf(1);
  const settle = scene('cacheSettle');
  const probes = probesFor('cacheSettle');
  // Ivo's walk, moved into the dead end's wall, is caught.
  const inWall: Scene = { ...settle, marks: settle.marks.map((m) => (m.to ? { ...m, to: { ref: 'cache', fwd: -1.2 } } : m)) };
  expect(checkScene(inWall, probes).join('\n')).toMatch(/inside a wall/);
  // So is a scene that ends somewhere other than the player's eye.
  const offEye: Scene = { ...settle, endAt: undefined };
  expect(checkScene(offEye, [probe(f, FAR, atCache(f))]).join('\n')).toMatch(/last camera key/);
  // And a named speaker who is not in the cast.
  const stranger: Scene = { ...settle, lines: [...settle.lines, { t: settle.length - 1.5, who: 'rook', text: 'Hello.' }] };
  expect(checkScene(stranger, probes).join('\n')).toMatch(/rook speaks but is not in the cast/);
});

test('speakers are the cast or the crowd', () => {
  for (const id of IDS) {
    const s = scene(id);
    const cast = s.cast.map((c) => c.who);
    for (const l of s.lines) {
      if (l.who === null || l.who === 'you') continue;
      if (typeof l.who === 'object') {
        // A crowd line needs a crowd block, and every probe's crowd has enough people for it.
        expect(s.crowd, `${id}: "${l.text}" is a crowd line`).toBeDefined();
        expect(l.who.crowd, `${id}: "${l.text}"`).toBeLessThan(CROWD.length);
      } else {
        expect(cast, `${id}: ${l.who} speaks`).toContain(l.who);
      }
    }
  }
  // The rescue is Ivo's: no one else is cast anywhere in Act 2's scenes.
  for (const id of IDS) for (const c of scene(id).cast) expect(c.who, id).toBe('ivo');
});

// --- Ivo under the stone --------------------------------------------------------------------------------------------------

describe('rescueFound', () => {
  const s = scene('rescueFound');

  test('he lies hurt where the stone came down, turned to the player, and the stone is still on him when it ends', () => {
    for (const seed of SEEDS) {
      const f = fixtureOf(seed);
      for (const player of reachers(f)) {
        const A = anchorsOf(player, { site: f.ivo, cache: f.cache });
        for (const t of [0, s.length / 2, s.length]) {
          const frame = sceneFrame(s, t, A);
          expect(frame.actors).toHaveLength(1);
          expect(frame.actors[0]).toMatchObject({ who: 'ivo', x: f.ivo.x, z: f.ivo.z, motion: 'hurt' });
          // He is pinned: the stone stays, where the beat's stone is (its cell's centre, yaw 0), until the choice is made.
          expect(frame.props).toEqual([{ id: 'stone', state: 'fallen', x: f.ivo.x, z: f.ivo.z, yaw: 0 }]);
        }
        const end = sceneFrame(s, s.length, A).actors[0];
        if (dist(player, f.ivo) > 1) expect(Math.cos(end.yaw - yawToward(f.ivo, player))).toBeCloseTo(1);
      }
    }
  });

  test('it is filmed from the player: every camera key is at their spot, kneeling to look at him, and it ends at their eye', () => {
    const f = fixtureOf(1);
    const player = reachers(f)[0];
    const A = anchorsOf(player, { site: f.ivo, cache: f.cache });
    for (const k of s.camera) expect(k.eye).toMatchObject({ ref: 'player' });
    const knelt = sceneFrame(s, s.length / 2, A).cam;
    expect(knelt.y).toBeLessThan(CONFIG.PLAYER.eye - 0.2);
    expect(knelt.y).toBeGreaterThan(0.5);
    const cam = sceneFrame(s, s.length, A).cam;
    expect(cam).toMatchObject({ x: player.x, z: player.z });
    expect(cam.y).toBeCloseTo(CONFIG.PLAYER.eye);
    expect(sceneEnd(s, A)).toEqual(player);
  });

  test('he says he went off his own line, in words that name no zone: the board had him elsewhere, and it may be the player\'s zone or his own (P4-X71)', () => {
    expect(s.lines.some((l) => l.who === 'ivo' && /\bwent off my line\b/i.test(l.text))).toBe(true);
    for (const l of s.lines) expect(l.text, l.text).not.toMatch(/\bzones?\b|\bin [A-F]\b|\byour (run|patch|line)\b|\bmy zone\b/i);
  });

  test('he calls out as it opens, and the talk that follows is not pre-empted: it ends on him asking to be heard, and mentions no cache or slab', () => {
    expect(s.cues.some((c) => c.kind === 'sound' && c.id === 'cry' && c.t === 0)).toBe(true);
    expect(s.lines[s.lines.length - 1]).toMatchObject({ who: 'ivo' });
    expect(s.lines.map((l) => l.text).join(' ')).not.toMatch(/cache|slab/i);
  });
});

// --- Into the dead end ----------------------------------------------------------------------------------------------------

/** Whether two yaws are the same facing (not merely the same axis). */
const sameYaw = (a: number, b: number): void => {
  expect(Math.cos(a - b)).toBeCloseTo(1, 6);
  expect(Math.sin(a - b)).toBeCloseTo(0, 6);
};
/** The scene's slab, at `t`, in the world `f`. */
const slabIn = (s: Scene, f: Fixture, t: number) =>
  sceneFrame(s, t, anchorsOf(atTheSlab(f)[0], atCache(f))).props.find((p) => p.id === 'slab');

describe('the slab is the world\'s slab (beats/rescue slabPose), in position and in full yaw, whichever way the cache faces', () => {
  test('all four mouths and five worlds, in every scene that shows it', () => {
    const fixtures = CACHES();
    // The four mouths are four different slab yaws, and the cache anchor's yaw is the mirror of each slab's: the scene's prop
    // cue is converted into the prop frame (scene.ts propYawFromScene), so no turn is needed.
    expect(new Set(fixtures.slice(SEEDS.length).map((f) => f.slab.yaw.toFixed(3))).size).toBe(4);
    for (const f of fixtures) {
      for (const [id, states] of [['cacheSettle', ['open', 'shut']], ['dawnSafe', ['shut', 'open']], ['dawnLost', ['open', 'open']]] as const) {
        const s = scene(id);
        for (const [t, state] of [[0, states[0]], [s.length, states[1]]] as const) {
          const slab = slabIn(s, f, t);
          expect(slab?.state, `${id} at ${t} in ${f.label}`).toBe(state);
          expect(slab?.x, `${id} in ${f.label}`).toBeCloseTo(f.slab.x, 9);
          expect(slab?.z, `${id} in ${f.label}`).toBeCloseTo(f.slab.z, 9);
          sameYaw(slab!.yaw, f.slab.yaw);
        }
      }
    }
  });

  test('every camera in the three scenes at the cache stands in the open: not in a wall, in a dead end shut at its far end', () => {
    for (const f of CACHES()) {
      const blocked = blockedNear(f.walls, [f.ivoCell, f.cacheCell]);
      for (const id of ['cacheSettle', 'dawnSafe', 'dawnLost'] as const) {
        const s = scene(id);
        const A = anchorsOf(FAR, sitesFor(id, f));
        const cutAt = s.camera.find((k) => k.cut)?.t ?? s.length;
        for (let t = 0; t <= Math.min(cutAt - 0.1, s.length); t += 0.25) {
          const cam = sceneFrame(s, t, A).cam;
          expect(blocked(cam.x, cam.z), `${id} at ${t} in ${f.label}`).toBe(false);
        }
      }
    }
  });
});

describe('cacheSettle', () => {
  const s = scene('cacheSettle');

  test('it ends with the slab shut and open at the start; it is dragged shut, and stays shut', () => {
    for (const f of CACHES()) {
      expect(slabIn(s, f, 0)?.state).toBe('open');
      expect(slabIn(s, f, s.length)?.state).toBe('shut');
      const scrape = s.cues.find((c) => c.kind === 'sound' && c.id === 'slab');
      const shut = s.cues.find((c) => c.kind === 'prop' && c.id === 'slab' && c.state === 'shut');
      expect(scrape && shut && scrape.t < shut.t).toBe(true);
      expect(s.cues.filter((c) => c.kind === 'prop' && c.id === 'slab' && c.t > shut!.t)).toEqual([]);
    }
  });

  test('Ivo walks in from the corridor to where the cache holds him and sits, behind the slab', () => {
    for (const f of CACHES()) {
      const A = anchorsOf(atTheSlab(f)[0], atCache(f));
      const ivo = (t: number) => sceneFrame(s, t, A).actors.find((a) => a.who === 'ivo')!;
      // He starts outside the slab and arrives, sitting, on the cache's spot.
      expect(along(f.cache, ivo(0)), f.label).toBeGreaterThan(along(f.cache, f.slab));
      expect(ivo(0).motion).toBe('walk');
      expect(ivo(s.length)).toMatchObject({ motion: 'sit' });
      expect(dist(ivo(s.length), f.cache)).toBeLessThan(1e-6);
      // He is in before the slab is dragged, and never on the corridor's side of it afterwards.
      const dragFrom = s.cues.find((c) => c.kind === 'sound' && c.id === 'slab')!.t;
      expect(dist(ivo(dragFrom), f.cache)).toBeLessThan(1e-6);
      expect(along(f.cache, f.slab)).toBeGreaterThan(along(f.cache, ivo(s.length)));
    }
  });

  test('the player is handed back in the corridor outside the slab, facing it, never in the cell it closed', () => {
    for (const f of CACHES()) {
      for (const player of atTheSlab(f)) {
        const A = anchorsOf(player, atCache(f));
        const end = sceneEnd(s, A);
        expect(along(f.cache, end), f.label).toBeGreaterThan(along(f.cache, f.slab) + 0.5);
        expect(Math.cos(end.yaw - (f.cache.yaw + Math.PI))).toBeCloseTo(1);
        const cam = sceneFrame(s, s.length, A).cam;
        expect(Math.hypot(cam.x - end.x, cam.z - end.z)).toBeLessThan(CONFIG.SCENES.endEye);
        expect(cam.y).toBeCloseTo(CONFIG.PLAYER.eye);
      }
    }
  });
});

// --- The mornings at the cache ---------------------------------------------------------------------------------------------

describe.each([['dawnSafe'], ['dawnLost']] as const)('%s is a cut-away to the cache', (id) => {
  const s = scene(id);
  const cut = s.camera.find((k) => k.cut)!;

  test('it is filmed at the cache wherever the player is, cuts back to them under black, and ends clear on their eye', () => {
    for (const f of CACHES()) {
      // A long way off: in the base (awake, as no bed is offered while he is pinned or cached; asleep after a loss), or the far side of the maze.
      const player: Spot = { x: f.cache.x + 120, z: f.cache.z, yaw: 0 };
      const A = anchorsOf(player, sitesFor(id, f));
      for (let t = 0; t < cut.t; t += 0.5) {
        const cam = sceneFrame(s, t, A).cam;
        expect(dist(cam, f.cache), `${id} at ${t} in ${f.label}`).toBeLessThan(6);
        expect(Math.abs(cam.y - CONFIG.PLAYER.eye)).toBeLessThan(0.6);
      }
      // Black as it cuts, and the camera is on the player the moment it has.
      const atCut = sceneFrame(s, cut.t, A);
      expect(atCut.fade).toBe(1);
      expect(atCut.cam).toMatchObject({ x: player.x, z: player.z });
      expect(sceneFrame(s, cut.t - 0.05, A).fade).toBeGreaterThan(0.9);
      // And it fades up on them: the last frame is clear, on the eye, in the world's own light.
      const last = sceneFrame(s, s.length, A);
      expect(last.fade).toBe(0);
      expect(last.lights).toBe(1);
      expect(last.cam).toMatchObject({ x: player.x, z: player.z });
      expect(last.cam.y).toBeCloseTo(CONFIG.PLAYER.eye);
      expect(sceneEnd(s, A)).toEqual(player);
      // It comes up out of black on the cache, with a card naming where we are: dawnLost's also plays for a loss where he lay,
      // so it names where he was and not the cache.
      expect(sceneFrame(s, 0, A).fade).toBe(1);
      expect(sceneFrame(s, 6, A).fade).toBe(0);
      expect(sceneFrame(s, 2, A).card).toMatch(id === 'dawnSafe' ? /cache/i : /^Dawn\b(?!.*cache).*\bIvo\b/i);
    }
  });

  test('checkScene holds it to the player\'s eye: a last key anywhere else is caught, as it is for every scene that ends clear', () => {
    expect(s.camera[s.camera.length - 1]).toBe(cut);
    const off: Scene = { ...s, camera: [...s.camera.slice(0, -1), { ...cut, eye: { ref: 'player', fwd: 2 } }] };
    expect(checkScene(off, probesFor(id)).join('\n')).toMatch(/last camera key/);
  });

  test('the light is the morning, and not the full day, until it cuts back', () => {
    const A = anchorsOf(FAR, sitesFor(id, fixtureOf(1)));
    expect(sceneFrame(s, 0.2, A).lights).toBeLessThan(0.4);
    expect(sceneFrame(s, cut.t - 0.5, A).lights).toBeLessThan(0.95);
  });
});

describe('dawnSafe', () => {
  const s = scene('dawnSafe');

  test('Ivo sits shut in behind the slab, drags it aside, and walks out to wait just outside it', () => {
    for (const f of CACHES()) {
      const A = anchorsOf(FAR, atCache(f));
      const frame = (t: number) => sceneFrame(s, t, A);
      const ivo = (t: number) => frame(t).actors.find((a) => a.who === 'ivo')!;
      expect(ivo(0)).toMatchObject({ motion: 'sit' });
      expect(dist(ivo(0), f.cache)).toBeLessThan(1e-6);
      expect(along(f.cache, ivo(s.length)), f.label).toBeGreaterThan(along(f.cache, f.slab));
      expect(along(f.cache, ivo(s.length))).toBeLessThan(along(f.cache, f.slab) + 2);
      expect(ivo(s.length).motion).toBe('idle');
      // The slab scrapes before it moves, and he does not leave until it has.
      const scrape = s.cues.find((c) => c.kind === 'sound' && c.id === 'slab')!;
      const open = s.cues.find((c) => c.kind === 'prop' && c.id === 'slab' && c.state === 'open')!;
      expect(scrape.t).toBeLessThan(open.t);
      expect(along(f.cache, ivo(open.t))).toBeLessThan(along(f.cache, f.slab));
    }
  });

  test('he is the only one in it and speaks only as himself', () => {
    expect(s.cast.map((c) => c.who)).toEqual(['ivo']);
    expect(s.lines.every((l) => l.who === 'ivo')).toBe(true);
  });
});

describe('dawnLost', () => {
  const s = scene('dawnLost');

  test('there is no Ivo in its cast, its marks, its lines or any frame of it', () => {
    expect(s.cast.map((c) => c.who)).not.toContain('ivo');
    expect(s.cast).toEqual([]);
    expect(s.marks).toEqual([]);
    expect(s.crowd).toBeUndefined();
    expect(s.lines.filter((l) => l.who !== 'you')).toEqual([]);
    const f = fixtureOf(2);
    for (const site of [lostFromCache(f), lostWhereHeLay(f)]) {
      const A = anchorsOf(FAR, site);
      for (let t = 0; t <= s.length; t += 1) expect(sceneFrame(s, t, A).actors, `at ${t}`).toEqual([]);
    }
  });

  test('lost from the cache: the slab stands open all the way through, and the camera goes in to the bare floor', () => {
    for (const f of CACHES()) {
      const A = anchorsOf(FAR, lostFromCache(f));
      for (const t of [0, s.length / 2, s.length]) expect(sceneFrame(s, t, A).props.find((p) => p.id === 'slab')?.state, `at ${t}`).toBe('open');
      const cut = s.camera.find((k) => k.cut)!;
      const inside = sceneFrame(s, cut.t - 1.5 - 1, A).cam;
      // Looking down at the place he lay: at the cache's spot, low.
      expect(Math.hypot(inside.lookX - f.cache.x, inside.lookZ - f.cache.z)).toBeLessThan(0.5);
      expect(inside.lookY).toBeLessThan(0.5);
    }
  });

  test('lost where he lay, never moved (A-M4): no slab and no cache, filmed in his own cell, in the open, ending on the player', () => {
    // A pinned Ivo can be lost in the night too: the scene shows the cell he lay in, read from its way out as a cache is.
    const pinned = (f: Fixture): SceneProbe => probe(f, FAR, lostWhereHeLay(f));
    // checkScene finds nothing but the slab, which the scene stands only at a cache it is given.
    const faults = checkScene(s, CACHES().map(pinned));
    expect(faults.filter((m) => !/prop cue for slab .* has no place/.test(m))).toEqual([]);
    for (const f of CACHES()) {
      const A = anchorsOf(FAR, lostWhereHeLay(f));
      const blocked = blockedNear(f.walls, [f.ivoCell, f.cacheCell]);
      const cut = s.camera.find((k) => k.cut)!;
      for (let t = 0; t <= s.length; t += 0.25) {
        const frame = sceneFrame(s, t, A);
        expect(frame.props.filter((p) => p.id === 'slab'), `${f.label} at ${t}`).toEqual([]);
        if (t >= cut.t) continue;
        expect(blocked(frame.cam.x, frame.cam.z), `${f.label} at ${t}`).toBe(false);
        expect(dist(frame.cam, f.ivo), `${f.label} at ${t}`).toBeLessThan(6);
      }
      // Looking down near where he lay, his cell's middle, before it cuts back to the player.
      const inside = sceneFrame(s, cut.t - 1.5 - 1, A).cam;
      expect(Math.hypot(inside.lookX - f.ivo.x, inside.lookZ - f.ivo.z), f.label).toBeLessThan(1.1);
      expect(inside.lookY).toBeLessThan(0.5);
      const last = sceneFrame(s, s.length, A);
      expect(last.cam).toMatchObject({ x: FAR.x, z: FAR.z });
      expect(last.fade).toBe(0);
    }
  });

  test('says only what is true wherever he was lost: no slab, no cache, and he is not dead, only gone', () => {
    // It plays for a loss in the cache or where he lay (A-M4); Ivo never dies (spec 7.1), so the player only hopes.
    for (const l of s.lines) expect(l.text, l.text).not.toMatch(/\b(slab|cache|stone|dead|died|killed)\b/i);
    expect(s.lines.map((l) => [l.who, l.text])).toEqual([
      ['you', "He isn't here."], ['you', "His map tube. He'd never leave that."], ['you', 'Let him have made it to a gate.'],
    ]);
  });

  test('his map tube lies on the floor where he was, from the first frame', () => {
    expect(s.cues.some((c) => c.kind === 'prop' && c.id === 'tube' && c.state === 'lying')).toBe(true);
    for (const f of CACHES()) {
      for (const site of [lostFromCache(f), lostWhereHeLay(f)]) {
        const A = anchorsOf(FAR, site);
        for (const t of [0, s.length / 2, s.length]) {
          const tube = sceneFrame(s, t, A).props.find((p) => p.id === 'tube');
          expect(tube?.state, `${f.label} at ${t}`).toBe('lying');
          expect(dist(tube!, site.site!), `${f.label} at ${t}`).toBeLessThan(0.5);
        }
      }
    }
  });
});

// --- Home ------------------------------------------------------------------------------------------------------------------

describe('rescueHome', () => {
  const s = scene('rescueHome');

  test('the crowd comes to the gate and stands facing the player, Ivo walks up to meet them, and the player keeps their place', () => {
    for (const player of justInside()) {
      const A = anchorsOf(player, { crowd: CROWD });
      const start = sceneFrame(s, 0, A), end = sceneFrame(s, s.length, A);
      const crowd = (f: typeof end) => f.actors.filter((a) => CROWD.includes(a.who));
      expect(crowd(end)).toHaveLength(CROWD.length);
      // They start far off the gate along the way in and end near, all facing back at the player.
      expect(Math.min(...crowd(start).map((a) => dist(a, player)))).toBeGreaterThan(8);
      for (const a of crowd(end)) {
        expect(dist(a, player)).toBeLessThan(9);
        expect(dist(a, player)).toBeGreaterThan(3);
        expect(Math.cos(a.yaw - (player.yaw + Math.PI))).toBeCloseTo(1);
        expect(a.motion).toBe('idle');
      }
      // Ivo starts a step behind the player (the escort's spacing) and ends ahead of them, standing.
      const ivo = (f: typeof end) => f.actors.find((a) => a.who === 'ivo')!;
      expect(along(player, ivo(start))).toBeCloseTo(-CONFIG.ESCORT.spacing);
      expect(along(player, ivo(end))).toBeGreaterThan(1.5);
      expect(ivo(end).motion).toBe('idle');
      expect(sceneEnd(s, A)).toEqual(player);
      expect(end.cam).toMatchObject({ x: player.x, z: player.z });
      expect(end.cam.y).toBeCloseTo(CONFIG.PLAYER.eye);
    }
  });

  test('the crowd is a crowd: no one in it is named, and Ivo is in the cast only once', () => {
    expect(s.cast.map((c) => c.who)).toEqual(['ivo']);
    for (const l of s.lines) expect(l.who === 'ivo' || l.who === 'you' || (typeof l.who === 'object' && l.who !== null)).toBe(true);
    // Three different people in the crowd speak, and Ivo says the newcomer's name for what they did.
    const crowdSpeakers = s.lines.flatMap((l) => (typeof l.who === 'object' && l.who !== null ? [l.who.crowd] : []));
    expect(new Set(crowdSpeakers).size).toBe(crowdSpeakers.length);
    expect(s.lines.some((l) => l.who === 'ivo' && l.text.includes('{name}'))).toBe(true);
  });
});

// --- Copy ------------------------------------------------------------------------------------------------------------------

describe('what the rescue says', () => {
  const said = IDS.flatMap((id) => scene(id).lines.map((l) => ({ id, text: l.text })));

  test('it is plain English, in short lines', () => {
    expect(said.length).toBeGreaterThanOrEqual(20);
    for (const l of said) {
      expect(l.text.length, `${l.id}: ${l.text}`).toBeLessThanOrEqual(90);
      expect(l.text, l.id).not.toMatch(/[<>_]|\.\.\.|!!|’/);
    }
  });

  test('it holds back what the story has not told: no whisperers, pages, vaults, exit or council', () => {
    for (const l of said) expect(l.text, `${l.id}: ${l.text}`).not.toMatch(/whisper|page|vault|exit|council|dace|wren|kit\b|sol\b|pell|core|trap|fire/i);
  });

  test('it restages no film or book scene: no ivy, no vines, no hatch, no closing doors, no lab', () => {
    for (const l of said) expect(l.text, `${l.id}: ${l.text}`).not.toMatch(/ivy|vine|hatch|closing|slam|\blab\b|\btest\b|creators?/i);
    // The cache is a wayfinders' hole with a heavy door, told as one: Ivo says so as he is settled in.
    expect(scene('cacheSettle').lines.find((l) => l.who === 'ivo' && /hole/.test(l.text))?.text)
      .toBe("Old wayfinders' hole. One bed, no window, and a door heavier than I am.");
  });

  test('it is true on every path into a scene: no night, no dark, no one credited, for Ivo comes home at dusk or the morning after', () => {
    // rescueHome plays when he is carried straight home (no night at all) and when he follows the player out of the cache the next day.
    for (const l of scene('rescueHome').lines) expect(l.text, l.text).not.toMatch(/night|dusk|morning|dark|outside|till|all day/i);
    // dawnSafe plays at a dawn whether the player is out in the maze or asleep in the base: it names no one who was there.
    for (const l of scene('dawnSafe').lines) expect(l.text, l.text).not.toMatch(/some(one|body)|you|{name}|kept|watch|guard|stayed/i);
  });

  test('no crowd line can be said by the person it names: a crowd speaker is whoever is in the base, in cast order', () => {
    const names = CAST.map((d) => d.name);
    for (const id of IDS) {
      for (const l of scene(id).lines) {
        if (typeof l.who !== 'object' || l.who === null) continue;
        for (const name of names) expect(l.text, `${id}: ${l.text}`).not.toMatch(new RegExp(`\\b${name}\\b`));
      }
    }
  });
});

import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { CELL_COUNT, DIRS, SIDE_UNIT, canPass, cellCenter, cellIdx, cellXY, edgeOfSide, inBounds, type Walls } from '../../src/core/grid';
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
import { rescueSite, type RescueSite } from '../../src/story/sites';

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
  seed: number;
  walls: Walls;
  site: RescueSite;
  /** Ivo's cell centre, which is where he lies (the beat's `siteSpot`). */
  ivo: Spot;
  cache: Spot;
  /** Where the world's slab stands. */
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
    const f: Fixture = { seed, walls, site, ivo: { ...cellCenter(site.ivo), yaw: 0 }, cache: cacheSpot(walls, site.cache), slab: slabPose(walls, site.slab) };
    fixtures.set(seed, f);
    return f;
  }
  throw new Error(`no rescue site for seed ${seed}`);
}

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
  blocked: blockedNear(f.walls, [f.site.ivo, f.site.cache]),
});

/** The player 2.5 m from Ivo on each of his open sides (within RESCUE.reach), looking at him. */
function reachers(f: Fixture): Spot[] {
  const spots = DIRS.filter((d) => canPass(f.walls, f.site.ivo, d)).map((d) => {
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

/** Every probe the scene must fit, for the seeds 1..5. */
function probesFor(id: SceneId): SceneProbe[] {
  return SEEDS.flatMap((seed) => {
    const f = fixtureOf(seed);
    switch (id) {
      case 'rescueFound': return reachers(f).map((p) => probe(f, p, { site: f.ivo, cache: f.cache }));
      case 'cacheSettle': return atTheSlab(f).map((p) => probe(f, p, { site: f.ivo, cache: f.cache }));
      case 'dawnSafe':
      case 'dawnLost': return [probe(f, FAR, { cache: f.cache }), probe(f, { ...f.cache }, { cache: f.cache })];
      case 'rescueHome': return justInside().map((p) => probe(f, p, { crowd: CROWD }));
      default: return [];
    }
  });
}

// --- The required checks -------------------------------------------------------------------------------------------------

test('every scene passes checkScene for the anchors of seeds 1..5', () => {
  for (const id of IDS) {
    const probes = probesFor(id);
    expect(probes.length, `${id} has probes`).toBeGreaterThanOrEqual(SEEDS.length);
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
  expect(checkScene(offEye, [probe(f, FAR, { site: f.ivo, cache: f.cache })]).join('\n')).toMatch(/last camera key/);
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

  test('he calls out as it opens, and the talk that follows is not pre-empted: it ends on him asking to be heard, and mentions no cache or slab', () => {
    expect(s.cues.some((c) => c.kind === 'sound' && c.id === 'cry' && c.t === 0)).toBe(true);
    expect(s.lines[s.lines.length - 1]).toMatchObject({ who: 'ivo' });
    expect(s.lines.map((l) => l.text).join(' ')).not.toMatch(/cache|slab/i);
  });
});

// --- Into the dead end ----------------------------------------------------------------------------------------------------

describe('cacheSettle', () => {
  const s = scene('cacheSettle');

  test('it ends with the slab shut, across the mouth where the world has its slab, and open at the start', () => {
    for (const seed of SEEDS) {
      const f = fixtureOf(seed);
      const A = anchorsOf(atTheSlab(f)[0], { site: f.ivo, cache: f.cache });
      const slabAt = (t: number) => sceneFrame(s, t, A).props.find((p) => p.id === 'slab');
      expect(slabAt(0)?.state).toBe('open');
      const end = slabAt(s.length);
      expect(end?.state).toBe('shut');
      // The same place as the beat's slab, and across the corridor the same way (the ring faces the dead end or the corridor).
      expect(end?.x).toBeCloseTo(f.slab.x, 6);
      expect(end?.z).toBeCloseTo(f.slab.z, 6);
      expect(Math.sin(end!.yaw - f.slab.yaw)).toBeCloseTo(0, 6);
      // It is dragged shut and stays shut: the scrape comes before it shuts, and no later cue opens it.
      const scrape = s.cues.find((c) => c.kind === 'sound' && c.id === 'slab');
      const shut = s.cues.find((c) => c.kind === 'prop' && c.id === 'slab' && c.state === 'shut');
      expect(scrape && shut && scrape.t < shut.t).toBe(true);
      expect(s.cues.filter((c) => c.kind === 'prop' && c.id === 'slab' && c.t > shut!.t)).toEqual([]);
    }
  });

  test('Ivo walks in from the corridor to where the cache holds him and sits, behind the slab', () => {
    for (const seed of SEEDS) {
      const f = fixtureOf(seed);
      const A = anchorsOf(atTheSlab(f)[0], { site: f.ivo, cache: f.cache });
      const ivo = (t: number) => sceneFrame(s, t, A).actors.find((a) => a.who === 'ivo')!;
      // He starts outside the slab and arrives, sitting, on the cache's spot.
      expect(along(f.cache, ivo(0))).toBeGreaterThan(along(f.cache, f.slab));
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
    for (const seed of SEEDS) {
      const f = fixtureOf(seed);
      for (const player of atTheSlab(f)) {
        const A = anchorsOf(player, { site: f.ivo, cache: f.cache });
        const end = sceneEnd(s, A);
        expect(along(f.cache, end)).toBeGreaterThan(along(f.cache, f.slab) + 0.5);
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

  test('it is filmed at the cache wherever the player is, and cuts back to them under black', () => {
    for (const seed of SEEDS) {
      const f = fixtureOf(seed);
      const player = { ...FAR };
      expect(dist(player, f.cache), 'the player is a long way off').toBeGreaterThan(50);
      const A = anchorsOf(player, { cache: f.cache });
      for (let t = 0; t < s.length - 1.5; t += 0.5) {
        const cam = sceneFrame(s, t, A).cam;
        expect(dist(cam, f.cache), `${id} at ${t}`).toBeLessThan(6);
        expect(Math.abs(cam.y - CONFIG.PLAYER.eye)).toBeLessThan(0.6);
      }
      const last = sceneFrame(s, s.length, A);
      expect(last.fade).toBe(1);
      expect(last.cam).toMatchObject({ x: player.x, z: player.z });
      expect(last.cam.y).toBeCloseTo(CONFIG.PLAYER.eye);
      // It comes up out of black on the cache, with a card naming where we are.
      expect(sceneFrame(s, 0, A).fade).toBe(1);
      expect(sceneFrame(s, 6, A).fade).toBe(0);
      expect(sceneFrame(s, 2, A).card).toMatch(/cache/i);
    }
  });

  test('the light is the morning, and not the full day', () => {
    const A = anchorsOf(FAR, { cache: fixtureOf(1).cache });
    expect(sceneFrame(s, 0.2, A).lights).toBeLessThan(0.4);
    expect(sceneFrame(s, s.length - 2, A).lights).toBeLessThan(0.95);
  });
});

describe('dawnSafe', () => {
  const s = scene('dawnSafe');

  test('Ivo sits shut in behind the slab, drags it aside, and walks out to wait just outside it', () => {
    for (const seed of SEEDS) {
      const f = fixtureOf(seed);
      const A = anchorsOf(FAR, { cache: f.cache });
      const frame = (t: number) => sceneFrame(s, t, A);
      const ivo = (t: number) => frame(t).actors.find((a) => a.who === 'ivo')!;
      expect(frame(0).props.find((p) => p.id === 'slab')?.state).toBe('shut');
      expect(ivo(0)).toMatchObject({ motion: 'sit' });
      expect(dist(ivo(0), f.cache)).toBeLessThan(1e-6);
      const end = frame(s.length);
      expect(end.props.find((p) => p.id === 'slab')?.state).toBe('open');
      expect(along(f.cache, ivo(s.length))).toBeGreaterThan(along(f.cache, f.slab));
      expect(along(f.cache, ivo(s.length))).toBeLessThan(along(f.cache, f.slab) + 2);
      expect(ivo(s.length).motion).toBe('idle');
      // The slab scrapes before it moves, and he does not leave until it has.
      const scrape = s.cues.find((c) => c.kind === 'sound' && c.id === 'slab')!;
      const open = s.cues.find((c) => c.kind === 'prop' && c.id === 'slab' && c.state === 'open')!;
      expect(scrape.t).toBeLessThan(open.t);
      expect(along(f.cache, ivo(open.t))).toBeLessThan(along(f.cache, f.slab));
    }
  });

  test('it ends well, in the morning: he is the only one in it and speaks only as himself', () => {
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
    const A = anchorsOf(FAR, { cache: f.cache });
    for (let t = 0; t <= s.length; t += 1) expect(sceneFrame(s, t, A).actors, `at ${t}`).toEqual([]);
  });

  test('the slab stands open all the way through, where the world has its slab, and the camera goes in to the bare floor', () => {
    for (const seed of SEEDS) {
      const f = fixtureOf(seed);
      const A = anchorsOf(FAR, { cache: f.cache });
      for (const t of [0, s.length / 2, s.length]) {
        const slab = sceneFrame(s, t, A).props.find((p) => p.id === 'slab');
        expect(slab?.state, `at ${t}`).toBe('open');
        expect(slab?.x).toBeCloseTo(f.slab.x, 6);
        expect(slab?.z).toBeCloseTo(f.slab.z, 6);
      }
      const inside = sceneFrame(s, s.length - 1.5 - 1, A).cam;
      // Looking down at the place he lay: at the cache's spot, low.
      expect(Math.hypot(inside.lookX - f.cache.x, inside.lookZ - f.cache.z)).toBeLessThan(0.5);
      expect(inside.lookY).toBeLessThan(0.5);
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
    // Ivo's night is a runners' cache (a stone slab), told as one.
    expect(said.some((l) => /stone door/i.test(l.text))).toBe(true);
  });
});

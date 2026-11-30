import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_SOLIDS } from '../../src/core/baseLayout';
import type { TimePoint } from '../../src/core/clock';
import { CELL_COUNT, SIDE_UNIT, WALL_FACE, anchorOf, cellCenter } from '../../src/core/grid';
import { REACH } from '../../src/game/interact';
import { newRun } from '../../src/core/rules';
import { coreDoorSide } from '../../src/core/sealed';
import { wallsAt } from '../../src/core/timeline';
import { edgeBox } from '../../src/core/wallBoxes';
import { createWorld } from '../../src/core/world';
import { CAST, type NpcId } from '../../src/people/cast';
import { placeSpot, type Spot } from '../../src/people/places';
import type { NpcPose } from '../../src/people/routine';
import { newRunner } from '../../src/people/runner';
import { livePeople, newPeople, setFlag } from '../../src/people/state';
import type { StoryCtx, StoryCue } from '../../src/story/beat';
import { makeFinalBeats } from '../../src/story/beats/final';
import { trapSpot } from '../../src/story/beats/fire';
import { makeRootBeats } from '../../src/story/beats/roots';
import { burntFlag } from '../../src/people/breakables';
import { F, mission, type SceneId } from '../../src/story/ids';
import { checkScene, sceneEnd, sceneFrame, type AnchorCtx, type Scene, type SceneProbe } from '../../src/story/scene';
import { SCENES, sceneFor } from '../../src/story/scenes';
import { ACT34_SCENES } from '../../src/story/scenes/act34';
import { gateLines, insideGate, trapCellOk } from '../../src/story/sites';
import { newStory } from '../../src/story/state';

// Acts 3 and 4: the fire's two scenes, the council, the jamming of the gates and the ending. Each is checked against the
// sites the real beats hand it, for the worlds of seeds 1..5, so no position below is a metre of any one layout.

const SEEDS = [1, 2, 3, 4, 5];
/** A world is built once per seed, for the whole file. */
const worlds = new Map<number, ReturnType<typeof createWorld>>();
const worldOf = (seed: number) => (worlds.has(seed) ? worlds.get(seed)! : worlds.set(seed, createWorld(seed)).get(seed)!);
const IDS = ['huskBurns', 'coreDoor', 'council', 'finalStart', 'ending'] as const satisfies readonly SceneId[];
const scene = (id: (typeof IDS)[number]): Scene => ACT34_SCENES[id]!;
const EVERYONE: readonly NpcId[] = CAST.map((d) => d.id);
/** The days these tests play Act 3 and Act 4 on. */
const WHISPER_DAY = 20;
const COUNCIL_DAY = 40;

// --- The sites, from the beats that cue the scenes --------------------------------------------------------------------

interface Sites {
  huskBurns: AnchorCtx['site'];
  coreDoor: AnchorCtx['site'];
  council: AnchorCtx['site'];
  finalStart: AnchorCtx['site'];
  ending: AnchorCtx['site'];
}

const sceneCue = (cues: readonly StoryCue[], id: SceneId): Extract<StoryCue, { kind: 'scene' }> => {
  const cue = cues.find((c): c is Extract<StoryCue, { kind: 'scene' }> => c.kind === 'scene' && c.id === id);
  if (!cue) throw new Error(`the beats did not cue ${id}`);
  return cue;
};

/**
 * The two fire sites in this world: the retired trap's burn, placed as the fire beat placed it (trapSpot, in the first
 * dead end that took one, with the core dropping there), and the root wall over the sealed door, burnt, from the roots beat.
 */
function fireSites(seed: number): Pick<Sites, 'huskBurns' | 'coreDoor'> {
  const world = worldOf(seed);
  const tp: TimePoint = { day: WHISPER_DAY, phase: 'night', t: 60 };
  const run = newRun();
  const walls = wallsAt(world, tp, run);
  const cell = Array.from({ length: CELL_COUNT }, (_, i) => i).find((c) => trapCellOk(world, walls, c))!;
  const trap = trapSpot(walls, cell);
  const people = livePeople(newPeople());
  for (const id of ['trailer', 'arrival', 'place', 'test', 'firstrun', 'rescue', 'whisper', 'ready'] as const) setFlag(people, mission(id), 1);
  setFlag(people, burntFlag('root.0'), WHISPER_DAY);
  const socket = anchorOf(world.base.sealed.outside, coreDoorSide(world.base.sealed));
  const c = {
    seed, world, tp, dt: 0.1, people, runner: newRunner(), zone: null, story: newStory(), run, walls, poses: [], husks: [], seenBy: () => false,
    talking: null, book: {}, player: { x: socket.x, z: socket.z, yaw: 0, cell: world.base.sealed.outside, crouched: true, sprinting: false, hidden: false, inBase: false },
  } as StoryCtx;
  const doorCues: StoryCue[] = [];
  makeRootBeats()[0].step(c, [], doorCues);
  return { huskBurns: { trap, site: trap }, coreDoor: sceneCue(doorCues, 'coreDoor').site ?? {} };
}

/** The final beats' three sites: the council at the fire, the dusk at the gate, and the win at the exit. Everyone is trusted. */
function finalSites(seed: number, everyone: readonly NpcId[] = EVERYONE): Pick<Sites, 'council' | 'finalStart' | 'ending'> {
  const world = worldOf(seed);
  const people = newPeople();
  for (const id of ['code', 'exit', 'box'] as const) setFlag(people, mission(id), 1);
  for (const id of everyone) people.trust[id] = CONFIG.TRUST.levels[CONFIG.FINAL.trustLevel - 1];
  const story = newStory();
  const poses = CAST.map((d, i): NpcPose => {
    const s = placeSpot('campfire', i);
    return { id: d.id, x: s.x, z: s.z, yaw: s.yaw, gait: 'still', activity: 'idle', place: 'campfire', onStage: true };
  }).filter((p) => everyone.includes(p.id));
  const ctx = {
    seed, world, tp: { day: COUNCIL_DAY, phase: 'day', t: 100 }, dt: 0.1, people, story, run: newRun(), talking: null, husks: [], poses,
    player: { x: 0, z: 0, yaw: 0, cell: 0, crouched: false, sprinting: false, hidden: false, inBase: true },
  } as unknown as StoryCtx;
  const beats = makeFinalBeats();
  const step = (...inputs: Parameters<(typeof beats)[0]['step']>[1]): StoryCue[] => {
    const cues: StoryCue[] = [];
    for (const b of beats) b.step(ctx, inputs, cues);
    return cues;
  };
  setFlag(people, F.council, COUNCIL_DAY);
  const council = sceneCue(step(), 'council');
  step({ kind: 'sceneDone', id: 'council', skipped: false });
  setFlag(people, F.tomorrow, COUNCIL_DAY);
  step();
  ctx.tp = { day: COUNCIL_DAY + 1, phase: 'dusk', t: 0 };
  const finalStart = sceneCue(step({ kind: 'clock', e: { type: 'phase', phase: 'dusk', day: COUNCIL_DAY + 1 } }), 'finalStart');
  const ending = sceneCue(step({ kind: 'panel', result: 'win' }), 'ending');
  return { council: council.site ?? {}, finalStart: finalStart.site ?? {}, ending: ending.site ?? {} };
}

const sitesOf = (seed: number): Sites => ({ ...fireSites(seed), ...finalSites(seed) });
const bySeed = new Map(SEEDS.map((seed) => [seed, sitesOf(seed)]));

// --- Probes -----------------------------------------------------------------------------------------------------------

const inside = (b: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
/** A world's fixed walls and the base's solids: where nobody may stand. */
const blockedIn = (seed: number): SceneProbe['blocked'] => {
  const walls = Array.from(worldOf(seed).fixed).flatMap((w, e) => (w ? [edgeBox(e)] : []));
  return (x, z) => BASE_SOLIDS.some((b) => inside(b, x, z)) || walls.some((b) => inside(b, x, z));
};
const anchorsOf = (site: AnchorCtx['site'], player: Spot = placeSpot('campfire', 3)): AnchorCtx => ({ player, npc: () => player, place: (p, slot) => placeSpot(p, slot), site });
/** Where the player stands when each scene is cued: at the trap's, the socket's and the gate's own spots, and at the fire's and the exit's cells. */
function playerFor(id: SceneId, seed: number, site: AnchorCtx['site']): Spot {
  const world = worldOf(seed);
  switch (id) {
    case 'huskBurns': return { ...cellCenter(world.base.sealed.outside), yaw: 0 };
    case 'coreDoor': return site.socket!;
    case 'finalStart': return site.gate!;
    case 'ending': {
      const [ux, uz] = SIDE_UNIT[world.exit.side];
      const centre = cellCenter(world.exit.cell);
      return { x: centre.x + ux * 1.2, z: centre.z + uz * 1.2, yaw: Math.atan2(ux, -uz) };
    }
    default: return placeSpot('chartHouse', 1);
  }
}
const probesFor = (id: (typeof IDS)[number]): SceneProbe[] =>
  SEEDS.map((seed) => {
    const site = bySeed.get(seed)![id];
    return { anchors: anchorsOf(site, playerFor(id, seed, site)), blocked: blockedIn(seed) };
  });

test('every scene passes checkScene for the anchors of seeds 1..5', () => {
  for (const id of IDS) {
    expect(scene(id).id).toBe(id);
    expect(checkScene(scene(id), probesFor(id)), id).toEqual([]);
  }
});

test('the finalStart passes checkScene at each of the four gates, with the whole cast in its column', () => {
  const probes = gateLines().map((g): SceneProbe => ({
    anchors: anchorsOf({ gate: insideGate(g, CONFIG.FINAL.gateIn), crowd: EVERYONE }, insideGate(g, CONFIG.FINAL.gateIn)),
    blocked: blockedIn(1),
  }));
  expect(probes).toHaveLength(4);
  expect(checkScene(scene('finalStart'), probes)).toEqual([]);
});

test('speakers are the cast or the crowd', () => {
  for (const id of IDS) {
    const s = scene(id);
    const crowd = bySeed.get(1)![id].crowd ?? [];
    const cast = s.cast.map((c) => c.who);
    for (const l of s.lines) {
      if (l.who === null || l.who === 'you') continue;
      if (typeof l.who === 'object') expect(l.who.crowd, `${id}: a crowd voice that is not there`).toBeLessThan(crowd.length);
      else expect([...cast, ...crowd], `${id}: ${l.who} speaks`).toContain(l.who);
    }
  }
  // A crowd voice is the crowd's, so the scene must have a crowd to speak from.
  for (const id of IDS) if (scene(id).lines.some((l) => typeof l.who === 'object' && l.who !== null)) expect(scene(id).crowd, id).toBeDefined();
});

test('the five scenes are registered, so sceneFor gives them and not a placeholder', () => {
  for (const id of IDS) {
    expect(SCENES[id], id).toBe(scene(id));
    expect(sceneFor(id).cues.some((c) => c.kind === 'card' && c.text === id)).toBe(false);
  }
});

const anchorCache = new Map<string, AnchorCtx>();
const A = (id: (typeof IDS)[number], seed = 1): AnchorCtx => {
  const key = `${id}:${seed}`;
  if (!anchorCache.has(key)) anchorCache.set(key, anchorsOf(bySeed.get(seed)![id], playerFor(id, seed, bySeed.get(seed)![id])));
  return anchorCache.get(key)!;
};
const lastFrame = (id: (typeof IDS)[number], seed = 1) => sceneFrame(scene(id), scene(id).length, A(id, seed));

test('every scene ends clear and not lit white, on the player\'s eye, looking the way the player will', () => {
  for (const id of IDS) for (const seed of SEEDS) {
    const frame = lastFrame(id, seed);
    expect(frame.fade, id).toBe(0);
    expect(frame.flash, id).toBe(0);
    expect(frame.line, `${id} ends with a line up`).toBeNull();
    // The view at the hand-back is straight ahead of the end spot, so control returns without a turn.
    const a = A(id, seed), end = sceneEnd(scene(id), a);
    const ahead = Math.atan2(frame.cam.lookX - frame.cam.x, -(frame.cam.lookZ - frame.cam.z));
    expect(Math.cos(ahead - end.yaw), id).toBeGreaterThan(0.999);
  }
});

// --- The fire --------------------------------------------------------------------------------------------------------

describe('huskBurns', () => {
  const s = scene('huskBurns');
  const trap = (t: number) => sceneFrame(s, t, A('huskBurns')).props.find((p) => p.id === 'trap');
  const core = (t: number) => sceneFrame(s, t, A('huskBurns')).props.find((p) => p.id === 'core');

  test('ends with the core loose, where the trap stood, and the trap burnt out', () => {
    const at = bySeed.get(1)!.huskBurns.trap!;
    const end = core(s.length)!;
    expect(end.state).toBe('loose');
    expect(Math.hypot(end.x - at.x, end.z - at.z)).toBeLessThan(0.1);
    expect(trap(s.length)?.state).toBe('burnt');
    // There is no core until the Husk has burnt.
    expect(core(0)).toBeUndefined();
    expect(trap(0)?.state).toBe('lit');
  });

  test('is filmed inside the dead end, behind the fire, looking out along the way the Husk comes', () => {
    const site = bySeed.get(1)!.huskBurns.trap!;
    const cam = sceneFrame(s, 0, A('huskBurns')).cam;
    const out = { x: Math.sin(site.yaw), z: -Math.cos(site.yaw) };
    // Behind the trap against the closed end, and looking out through its one open side.
    expect((cam.x - site.x) * out.x + (cam.z - site.z) * out.z).toBeLessThan(0);
    expect((cam.x - site.x) * out.x + (cam.z - site.z) * out.z).toBeGreaterThan(-WALL_FACE);
    expect((cam.lookX - cam.x) * out.x + (cam.lookZ - cam.z) * out.z).toBeGreaterThan(0);
  });

  test('burns with a flash and a sound, and says what it sees in a few short lines', () => {
    const sounds = s.cues.flatMap((c) => (c.kind === 'sound' ? [c.id] : []));
    expect(sounds).toEqual(expect.arrayContaining(['fire', 'blaze', 'burn', 'coreHum']));
    expect(s.cues.some((c) => c.kind === 'flash')).toBe(true);
    expect(s.lines.length).toBeLessThanOrEqual(4);
    expect(s.lines.every((l) => l.who === 'you')).toBe(true);
    expect(s.length).toBeLessThanOrEqual(16);
  });

  test('a burn that drops no core (no `site` passed) shows no core, and the trap still burns out', () => {
    const later = anchorsOf({ trap: bySeed.get(1)!.huskBurns.trap }, playerFor('huskBurns', 1, {}));
    for (let t = 0; t <= s.length; t += 0.5) expect(sceneFrame(s, t, later).props.find((p) => p.id === 'core'), `core at ${t} s`).toBeUndefined();
    expect(sceneFrame(s, s.length, later).props.find((p) => p.id === 'trap')?.state).toBe('burnt');
  });

  test('says nothing that is only true when a core drops', () => {
    expect(s.lines.map((l) => l.text).join(' ')).not.toMatch(/core|glowing/i);
  });
});

describe('coreDoor', () => {
  const s = scene('coreDoor');
  const prop = (id: 'core' | 'socket', t: number) => sceneFrame(s, t, A('coreDoor')).props.find((p) => p.id === id);

  test('carries the core up, sets it in the socket on the door\'s wall face, and ends with the socket filled', () => {
    const site = bySeed.get(1)!.coreDoor.socket!;
    expect(prop('core', 0)?.state).toBe('carried');
    expect(prop('socket', 0)?.state).toBe('empty');
    const wall = { x: site.x + Math.sin(site.yaw) * (WALL_FACE - 1.5), z: site.z - Math.cos(site.yaw) * (WALL_FACE - 1.5) };
    for (const id of ['core', 'socket'] as const) {
      const end = prop(id, s.length)!;
      expect(end.state, id).toBe(id === 'core' ? 'socketed' : 'filled');
      expect(Math.hypot(end.x - wall.x, end.z - wall.z), `${id} is on the wall face`).toBeLessThan(0.05);
    }
  });

  test("sets the plate and the core in the fire beat's own wall yaw, on all four door sides", () => {
    // The scene's yaw is the socket spot's facing; the prop frame is its negative (P4-X27): the fire beat's `wall.yaw`.
    for (const side of ['N', 'E', 'S', 'W'] as const) {
      const [ux, uz] = SIDE_UNIT[side];
      const spot: Spot = { x: 10, z: 20, yaw: Math.atan2(ux, -uz) };
      const frame = sceneFrame(s, s.length, anchorsOf({ socket: spot }, spot));
      const wall = Math.atan2(-ux, -uz);
      for (const id of ['core', 'socket'] as const) {
        const yaw = frame.props.find((p) => p.id === id)!.yaw;
        expect(Math.sin(yaw), `${id} on the ${side} side`).toBeCloseTo(Math.sin(wall));
        expect(Math.cos(yaw), `${id} on the ${side} side`).toBeCloseTo(Math.cos(wall));
      }
    }
  });

  test('stage 6: the door is found under the burnt roots, and no line speaks of a socket or a core', () => {
    expect(s.lines).toEqual([{ t: 0.8, who: 'you', text: 'Under the roots, a door. It was there all along.' }]);
    for (const l of s.lines) expect(l.text).not.toMatch(/socket|core/i);
  });

  test('is filmed from beside the socket, which is the one place it needs, and the core hums', () => {
    const site = bySeed.get(1)!.coreDoor.socket!;
    const cam = sceneFrame(s, 0, A('coreDoor')).cam;
    expect(Math.hypot(cam.x - site.x, cam.z - site.z)).toBeLessThan(1.5);
    expect(s.cues.some((c) => c.kind === 'sound' && c.id === 'coreHum')).toBe(true);
    expect(s.cast).toEqual([]);
  });
});

// --- The council -----------------------------------------------------------------------------------------------------

describe('council', () => {
  const s = scene('council');

  test('is a conversation and not a speech: short lines, no one talking three times running', () => {
    for (const l of s.lines) expect(l.text.length, l.text).toBeLessThanOrEqual(70);
    for (let i = 2; i < s.lines.length; i++) {
      const same = (k: number) => JSON.stringify(s.lines[k].who);
      expect(same(i) === same(i - 1) && same(i - 1) === same(i - 2), `three in a row at line ${i}`).toBe(false);
    }
    expect(s.lines.length).toBeGreaterThanOrEqual(8);
    // The player's own part is small: the council is the people's.
    expect(s.lines.filter((l) => l.who === 'you').length).toBeLessThanOrEqual(Math.ceil(s.lines.length / 3));
  });

  test('has Rook and the crowd and nobody else cast, and stands the crowd across the fire from the player', () => {
    // The beat puts Rook in the crowd with everyone present; casting him too would stand him twice.
    expect(s.cast).toEqual([]);
    expect(s.lines.some((l) => l.who === 'rook')).toBe(true);
    const site = bySeed.get(1)!.council;
    expect(site.crowd).toContain('rook');
    const a = A('council');
    const end = sceneEnd(s, a);
    const first = sceneFrame(s, 0, a).actors;
    expect(first).toHaveLength(site.crowd!.length);
    // The player is handed back on the fire's ring, and the crowd stands on the far side of the fire from them.
    const centre = { x: first.reduce((n, p) => n + p.x, 0) / first.length, z: first.reduce((n, p) => n + p.z, 0) / first.length };
    const ring = Array.from({ length: 18 }, (_, i) => placeSpot('campfire', i));
    expect(ring.some((r) => Math.hypot(r.x - end.x, r.z - end.z) < 0.01)).toBe(true);
    expect(Math.hypot(centre.x - end.x, centre.z - end.z)).toBeGreaterThan(5);
  });

  test('no crowd voice says it will stay: whoever stands there may yet walk out in the column', () => {
    // A crowd voice is whoever is present at that place in the cast's order (often Mara), and the column is drawn from the same people.
    for (const l of s.lines) {
      if (typeof l.who !== 'object' || l.who === null) continue;
      expect(l.text, l.text).not.toMatch(/\bI won't\b|\bI'm (staying|not)\b|\bnot me\b|\bI'll stay\b/i);
    }
  });

  test('ends before Rook asks when, so the talk that follows it asks the question', () => {
    const text = s.lines.map((l) => l.text).join(' ');
    expect(text).not.toMatch(/\bwhen\b|tonight|tomorrow/i);
  });
});

// --- The final run's start --------------------------------------------------------------------------------------------

describe('finalStart', () => {
  const s = scene('finalStart');

  test('shows timber at every gate, and ends with it jammed in the gate the column stands at', () => {
    const timber = new Map<string, { x: number; z: number }>();
    for (let t = 0; t <= s.length; t += 0.1) {
      for (const p of sceneFrame(s, t, A('finalStart')).props) if (p.id === 'timber') timber.set(`${p.x.toFixed(2)},${p.z.toFixed(2)}`, p);
    }
    for (const g of gateLines()) {
      const opening = insideGate(g, 0);
      expect([...timber.values()].some((p) => Math.hypot(p.x - opening.x, p.z - opening.z) < 0.1), `timber in the middle of the ${g.gate} gate's opening`).toBe(true);
    }
    const gate = bySeed.get(1)!.finalStart.gate!;
    const last = lastFrame('finalStart').props.find((p) => p.id === 'timber')!;
    const opening = { x: gate.x - Math.sin(gate.yaw) * CONFIG.FINAL.gateIn, z: gate.z + Math.cos(gate.yaw) * CONFIG.FINAL.gateIn };
    expect(Math.hypot(last.x - opening.x, last.z - opening.z)).toBeLessThan(0.1);
    expect(last.state).toBe('jammed');
    // Every beam goes in with a thud.
    expect(s.cues.filter((c) => c.kind === 'sound' && c.id === 'timber').length).toBeGreaterThanOrEqual(4);
  });

  test('each beam lies across the way through its gate, whichever side the gate is on', () => {
    // The prop runs along its own x and its +z is the way through, so its yaw is the gate's own, to a half turn.
    const seen = new Map<string, number>();
    for (let t = 0; t <= s.length; t += 0.1) {
      for (const p of sceneFrame(s, t, A('finalStart')).props) if (p.id === 'timber') seen.set(`${p.x.toFixed(2)},${p.z.toFixed(2)}`, p.yaw);
    }
    for (const g of gateLines()) {
      const opening = insideGate(g, 0);
      const [, yaw] = [...seen.entries()].find(([k]) => {
        const [px, pz] = k.split(',').map(Number);
        return Math.hypot(px - opening.x, pz - opening.z) < 0.1;
      })!;
      // The beam's length runs across the way out: its local x, (cos yaw, -sin yaw), has no part along the way out.
      expect(Math.abs(Math.cos(yaw) * g.out.x - Math.sin(yaw) * g.out.z), `${g.gate} gate`).toBeLessThan(1e-6);
    }
  });

  test('stands the column facing the player inside the gate, and says nothing a leader would rally with', () => {
    const a = A('finalStart');
    const gate = bySeed.get(1)!.finalStart.gate!;
    const out = { x: -Math.sin(gate.yaw), z: Math.cos(gate.yaw) };
    for (const p of sceneFrame(s, s.length, a).actors) {
      // In front of the player (the way the player faces, in), turned to face them.
      expect((p.x - gate.x) * Math.sin(gate.yaw) - (p.z - gate.z) * Math.cos(gate.yaw)).toBeGreaterThan(0);
      expect(Math.sin(p.yaw) * out.x + -Math.cos(p.yaw) * out.z).toBeGreaterThan(0.99);
    }
    expect(s.cast).toEqual([]);
    for (const l of s.lines) expect(l.text.length, l.text).toBeLessThanOrEqual(70);
  });
});

// --- The ending ------------------------------------------------------------------------------------------------------

describe('ending', () => {
  const s = scene('ending');

  test("its actors are the site's crowd, all of them, and nobody else", () => {
    expect(s.cast).toEqual([]);
    for (const seed of SEEDS) {
      const site = bySeed.get(seed)!.ending;
      for (const t of [0, 5, 10, s.length]) {
        const who = sceneFrame(s, t, A('ending', seed)).actors.map((p) => p.who).sort();
        expect(who).toEqual([...site.crowd!].sort());
      }
    }
    // With a small crowd, or a crowd of one, the same holds.
    for (const out of [[], ['rook'], ['mara', 'kit', 'rook']] as NpcId[][]) {
      const site = { ...bySeed.get(1)!.ending, crowd: out };
      expect(sceneFrame(s, s.length, anchorsOf(site, playerFor('ending', 1, site))).actors.map((p) => p.who)).toEqual(out);
    }
  });

  test('walks the column out of the door onto the slope: they start inside, and end on the grass beyond the wall', () => {
    const site = bySeed.get(1)!.ending;
    const exit = site.exit!, beyond = site.beyond!;
    const out = { x: Math.sin(exit.yaw), z: -Math.cos(exit.yaw) };
    const along = (p: { x: number; z: number }) => (p.x - exit.x) * out.x + (p.z - exit.z) * out.z;
    const a = A('ending');
    for (const p of sceneFrame(s, 0, a).actors) expect(along(p), `${p.who} starts inside`).toBeLessThan(0);
    for (const p of sceneFrame(s, s.length, a).actors) {
      expect(along(p), `${p.who} ends outside the wall`).toBeGreaterThan(CONFIG.WALL_T);
      expect(along(p)).toBeLessThanOrEqual(along(beyond) + 1e-6);
    }
    // They walk in a file through the door's line, so none passes through a wall beside it.
    for (let t = 0; t <= s.length; t += 0.5) {
      for (const p of sceneFrame(s, t, a).actors) {
        const across = Math.abs((p.x - exit.x) * out.z - (p.z - exit.z) * out.x);
        expect(across, `${p.who} at ${t} s`).toBeLessThan(1.3);
      }
    }
  });

  test('keeps every person out of the maze walls and the base\'s solids, at every half second, for crowds of 3, 8, 12 and 18', () => {
    for (const seed of SEEDS) {
      const blocked = blockedIn(seed);
      const site = bySeed.get(seed)!.ending;
      for (const n of [3, 8, 12, 18]) {
        const crowd = EVERYONE.slice(0, n);
        const a = anchorsOf({ ...site, crowd }, playerFor('ending', seed, site));
        for (let t = 0; t <= s.length; t += 0.5) {
          for (const p of sceneFrame(s, t, a).actors) expect(blocked(p.x, p.z), `seed ${seed}, ${n} people, ${p.who} at ${t} s`).toBe(false);
        }
        // Nor on top of the player at the start.
        for (const p of sceneFrame(s, 0, a).actors) expect(Math.hypot(p.x - a.player.x, p.z - a.player.z), `${p.who} on the player`).toBeGreaterThan(0.6);
      }
    }
  });

  /**
   * Where the player can stand when the panel takes the code (B2-I8): within the game's REACH of the panel's use point,
   * inside the exit cell, facing the door. The nearest is a step inside the door and the farthest REACH behind the use
   * point, on the door's axis and a metre to either side.
   */
  function atThePanel(seed: number): Spot[] {
    const world = worldOf(seed);
    const [ux, uz] = SIDE_UNIT[world.exit.side];
    const centre = cellCenter(world.exit.cell);
    const half = CONFIG.CELL / 2;
    const panel = anchorOf(world.exit.cell, world.exit.side);
    const panelIn = half - Math.hypot(panel.x - centre.x, panel.z - centre.z);
    const yaw = Math.atan2(ux, -uz);
    const at = (inside: number, right: number): Spot => ({
      x: centre.x + ux * (half - inside) - uz * right, z: centre.z + uz * (half - inside) + ux * right, yaw,
    });
    const spots = [at(0.2, 0), at(panelIn + REACH, 0), at(panelIn + REACH / 2, -1), at(panelIn + REACH / 2, 1), at(0.2, -1), at(0.2, 1)];
    for (const s of spots) expect(Math.hypot(s.x - panel.x, s.z - panel.z)).toBeLessThanOrEqual(REACH + 1e-9);
    return spots;
  }

  test("no one comes within a metre of the camera, all through it, from the panel's nearest and farthest reach, for any column", () => {
    for (const seed of SEEDS) {
      const site = bySeed.get(seed)!.ending;
      for (const player of atThePanel(seed)) {
        for (const n of [1, 2, 3, 8, 18]) {
          const a = anchorsOf({ ...site, crowd: EVERYONE.slice(0, n) }, player);
          for (let t = 0; t <= s.length + 1e-9; t += 0.1) {
            const f = sceneFrame(s, t, a);
            for (const p of f.actors) {
              const near = Math.hypot(p.x - f.cam.x, p.z - f.cam.z);
              expect(near, `seed ${seed}, ${n} people, ${p.who} at ${t.toFixed(1)} s, the player ${Math.hypot(player.x - site.exit!.x, player.z - site.exit!.z).toFixed(2)} m from the door`).toBeGreaterThanOrEqual(1);
            }
          }
        }
      }
    }
  });

  test('the camera never looks at a point near its own eye, so it never snaps round, and never stands in a wall', () => {
    for (const seed of SEEDS) {
      const blocked = blockedIn(seed);
      for (const player of atThePanel(seed)) {
        const a = anchorsOf(bySeed.get(seed)!.ending, player);
        for (let t = 0; t <= s.length + 1e-9; t += 0.1) {
          const c = sceneFrame(s, t, a).cam;
          expect(Math.hypot(c.lookX - c.x, c.lookZ - c.z), `seed ${seed} at ${t.toFixed(1)} s`).toBeGreaterThan(1);
          expect(blocked(c.x, c.z), `seed ${seed} at ${t.toFixed(1)} s`).toBe(false);
        }
      }
    }
  });

  test('shows the slope at dawn once the door is down: the beyond comes on in a flash of light', () => {
    expect(sceneFrame(s, 0, A('ending')).props.find((p) => p.id === 'beyond')).toBeUndefined();
    expect(lastFrame('ending').props.find((p) => p.id === 'beyond')?.state).toBe('on');
    expect(s.cues.some((c) => c.kind === 'flash')).toBe(true);
    // The player is handed back on the slope, ahead of the column: the end spot is outward of the 'beyond' spot's front.
    const site = bySeed.get(1)!.ending;
    const end = sceneEnd(s, A('ending'));
    const out = { x: Math.sin(site.exit!.yaw), z: -Math.cos(site.exit!.yaw) };
    expect((end.x - site.beyond!.x) * out.x + (end.z - site.beyond!.z) * out.z).toBeGreaterThan(0);
  });
});

// --- A small column ----------------------------------------------------------------------------------------------------

describe('a column of none, one or two', () => {
  // columnFor takes only those present, alive and trusting enough, so a player may walk out alone or with one or two.
  const small: NpcId[][] = [[], ['rook'], ['mara', 'kit']];
  const withColumn = (id: 'finalStart' | 'ending', crowd: readonly NpcId[], seed = 1): AnchorCtx => {
    const site = { ...bySeed.get(seed)![id], crowd };
    return anchorsOf(site, playerFor(id, seed, site));
  };

  test('no line is ever shown with nobody to say it, and each crowd line that plays is said by someone walking out', () => {
    for (const id of ['finalStart', 'ending'] as const) {
      const s = scene(id);
      for (const crowd of small) {
        const a = withColumn(id, crowd);
        const said = new Set<string>();
        for (let t = 0; t <= s.length; t += 0.1) {
          const line = sceneFrame(s, t, a).line;
          if (!line) continue;
          expect(line.who, `${id}, a column of ${crowd.length}, at ${t.toFixed(1)} s: "${line.text}"`).not.toBeNull();
          if (line.who !== 'you') expect(crowd, `${id}: ${line.who} speaks`).toContain(line.who);
          said.add(line.text);
        }
        // The player's own lines still play, whoever is there.
        for (const l of s.lines) if (l.who === 'you') expect(said, `${id}, a column of ${crowd.length}`).toContain(l.text);
      }
    }
  });

  test("the player's own lines read true alone: none speaks to a column or for it, and none answers a crowd line", () => {
    for (const id of ['finalStart', 'ending'] as const) {
      const lines = scene(id).lines;
      lines.forEach((l, i) => {
        if (l.who !== 'you') return;
        expect(l.text, `${id}: ${l.text}`).not.toMatch(/\b(we|us|our|together|stay close|walk where|follow me|everyone)\b/i);
        // A reply to a crowd line would answer nobody when that line is dropped.
        const before = lines[i - 1];
        const asked = before !== undefined && typeof before.who === 'object' && before.who !== null && /\?$/.test(before.text);
        expect(asked, `${id}: "${l.text}" answers a crowd question`).toBe(false);
      });
    }
  });
});

// --- The words -------------------------------------------------------------------------------------------------------

const words = (s: Scene): string => [...s.lines.map((l) => l.text), ...s.cues.flatMap((c) => (c.kind === 'card' ? [c.text] : []))].join('\n');

test('no scene restages a film or a book, names a franchise, or reveals a lab, a test or a rescue', () => {
  const bad = /\b(lab|laborator\w*|organi[sz]ation|experiment\w*|it was (all )?a test|helicopter\w*|rescue team|rescuers?|spear\w*|glade|griever\w*|wicked|keeper\w*|greenie\w*|thomas|minho|newt|alby|gally|chuck|teresa|frypan)\b/i;
  for (const id of IDS) expect(words(scene(id)), id).not.toMatch(bad);
  // The check catches what it says.
  for (const hit of ['The lab was under the hill.', 'It was all a test.', 'A helicopter came.', 'He held a spear.', 'Wicked.']) expect(hit).toMatch(bad);
});

test('nobody missing is named before its act: the fire and the final speak of no whisperer, no Ivo, no lost friend', () => {
  for (const id of IDS) expect(words(scene(id)), id).not.toMatch(/\b(dace|lio|wren|whisperers?|ivo)\b/i);
});

test('every line is plain text in the pages\' tone: no markup, no emoji, none over the talk limit', () => {
  for (const id of IDS) for (const l of scene(id).lines) {
    expect(l.text, l.text).not.toMatch(/[<>{}\u{1F300}-\u{1FAFF}]/u);
    expect(l.text.trim()).toBe(l.text);
    expect(l.text.length).toBeLessThanOrEqual(200);
  }
});

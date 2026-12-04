import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_SOLIDS } from '../../src/core/baseLayout';
import type { TimePoint } from '../../src/core/clock';
import { CELL_COUNT, SIDE_UNIT, WALL_FACE, anchorOf, cellCenter } from '../../src/core/grid';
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
import { standLayout } from '../../src/story/exitStand';
import { huskOf } from '../../src/people/husks';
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
// The council's, the exit night's and the exit ending's scenes went with their beats (beta stage 01).
const IDS = ['huskBurns', 'coreDoor'] as const satisfies readonly SceneId[];
const scene = (id: (typeof IDS)[number]): Scene => ACT34_SCENES[id]!;
const EVERYONE: readonly NpcId[] = CAST.map((d) => d.id);
/** The days these tests play Act 3 and Act 4 on. */
const WHISPER_DAY = 20;
const COUNCIL_DAY = 40;

// --- The sites, from the beats that cue the scenes --------------------------------------------------------------------

interface Sites {
  huskBurns: AnchorCtx['site'];
  coreDoor: AnchorCtx['site'];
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

const sitesOf = (seed: number): Sites => fireSites(seed);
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

test('the kept scenes are registered, so sceneFor gives them and not a placeholder', () => {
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

// --- The exit night's start -------------------------------------------------------------------------------------------

// --- The exit door ---------------------------------------------------------------------------------------------------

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

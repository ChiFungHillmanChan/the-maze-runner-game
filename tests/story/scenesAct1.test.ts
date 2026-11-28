import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_SOLIDS, BASE_WALL_FACE, SPAWN } from '../../src/core/baseLayout';
import { buildLayout } from '../../src/core/layout';
import { wallsAt } from '../../src/core/timeline';
import { edgeBox } from '../../src/core/wallBoxes';
import { createWorld } from '../../src/core/world';
import { CAST, type NpcId } from '../../src/people/cast';
import { placeSpot, type Spot } from '../../src/people/places';
import { becomeRunner, newRunner } from '../../src/people/runner';
import { COURSE } from '../../src/people/runnerPlaces';
import { livePeople, newPeople, setFlag } from '../../src/people/state';
import { TALK_LIMITS } from '../../src/people/talk';
import type { SceneSite, StoryCtx } from '../../src/story/beat';
import { runBeats } from '../../src/story/beats';
import { makeAct1Beats } from '../../src/story/beats/act1';
import { F, GATE_PAIRS, GATE_SCENES, mission, type SceneId } from '../../src/story/ids';
import {
  cuesBetween, checkScene, readFor, resolveAt, sceneEnd, sceneFrame, type AnchorCtx, type Scene, type SceneProbe,
} from '../../src/story/scene';
import { ACT1_SCENES } from '../../src/story/scenes/act1';
import { FACE_UP } from '../../src/story/scene';
import { runnerProps } from '../../src/render/runnerProps';
import { gateLines, insideGate, type GateLine } from '../../src/story/sites';
import { newStory } from '../../src/story/state';

// Act 1's scenes (Task 24): the first night, the four gate blocks, the runner test's intro and pass, the name's flash, the
// welcome and the first run. Each is placed for the site Act 1's beats cue it at, so every spot below is built from the
// base's own places, the gate lines, the course and a generated layout, never from a metre of the base.

const IDS: SceneId[] = ['firstNight', 'gate1', 'gate2', 'gate3', 'gate4', 'testIntro', 'testPass', 'nameFlash', 'welcome', 'firstRun'];
const SEEDS = [1, 2, 3, 4, 5];
const EYE = CONFIG.PLAYER.eye;
const scene = (id: SceneId): Scene => {
  const s = ACT1_SCENES[id];
  if (!s) throw new Error(`${id} is not written`);
  return s;
};

const inside = (b: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
const wallBoxes = new Map(SEEDS.map((seed) => [seed, Array.from(buildLayout(seed).fixed).flatMap((w, e) => (w ? [edgeBox(e)] : []))]));
const blockedIn = (seed: number) => (x: number, z: number): boolean =>
  BASE_SOLIDS.some((b) => inside(b, x, z)) || wallBoxes.get(seed)!.some((b) => inside(b, x, z));

/** The gate's opening facing out, as Act 1's beats cue it (`gateSpot`). */
const gateSpot = (g: GateLine): Spot => ({ ...insideGate(g, 0), yaw: Math.atan2(g.out.x, -g.out.z) });
/** Where a player crosses the trigger line, facing out. */
const crossing = (g: GateLine): Spot => ({ ...insideGate(g, CONFIG.GATES.trigger - 0.2), yaw: gateSpot(g).yaw });
/** The test's finish: the course's east wall, facing it. */
const courseEnd: Spot = { x: COURSE.wallX, z: COURSE.line, yaw: Math.PI / 2 };
/** The people on stage in the Yard when the welcome is cued: the opening cast, Mara excepted. */
const YARD_CROWD: NpcId[] = CAST.filter((d) => d.arrivesOn === undefined && d.id !== 'mara').map((d) => d.id);

/** One place a scene is cued: where the player stands, and the site the beat names. */
interface Rig {
  player: Spot;
  site: SceneSite;
}
/**
 * Where a run can end: it is a sprint into the east wall, so anywhere across the lane (the course's half width) and at any
 * heading within 30 degrees of east. The welcome's site is the fixed finish, whatever the pose.
 */
const finishPoses: Spot[] = [-3, 0, 3].flatMap((dz) => [-30, -15, 0, 15, 30].map((deg) => ({ x: courseEnd.x, z: courseEnd.z + dz, yaw: courseEnd.yaw + (deg * Math.PI) / 180 })));
const nightSpot = placeSpot('campfire', 3);
const rigsOf = (id: SceneId): Rig[] => {
  switch (id) {
    case 'firstNight': return [{ player: nightSpot, site: {} }, { player: { ...SPAWN }, site: {} }];
    case 'gate1': case 'gate2': case 'gate3': case 'gate4': return gateLines().map((g) => ({ player: crossing(g), site: { gate: gateSpot(g) } }));
    case 'testIntro': return [{ player: placeSpot('cookhouse', 0), site: { site: COURSE.post } }];
    case 'testPass': return [{ player: courseEnd, site: { site: COURSE.post } }];
    case 'nameFlash': return [{ player: { ...SPAWN }, site: {} }, { player: courseEnd, site: {} }];
    case 'welcome': return finishPoses.map((player) => ({ player, site: { crowd: YARD_CROWD, site: courseEnd } }));
    case 'firstRun': return gateLines().map((g) => ({ player: insideGate(g, 1), site: { gate: gateSpot(g) } }));
    default: throw new Error(`no rig for ${id}`);
  }
};
const anchorsOf = (r: Rig): AnchorCtx => ({
  player: r.player,
  npc: (id) => placeSpot('cookhouse', CAST.findIndex((d) => d.id === id)),
  place: (p, slot) => placeSpot(p, slot),
  site: r.site,
});
const probesOf = (id: SceneId): SceneProbe[] => SEEDS.flatMap((seed) => rigsOf(id).map((r) => ({ anchors: anchorsOf(r), blocked: blockedIn(seed) })));

const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const texts = (s: Scene): string[] => s.lines.map((l) => l.text);
const castOf = (s: Scene): NpcId[] => s.cast.map((c) => c.who);

test('Act 1 writes exactly its ten scenes', () => {
  expect(Object.keys(ACT1_SCENES).sort()).toEqual([...IDS].sort());
  for (const id of IDS) expect(scene(id).id).toBe(id);
});

test('every scene passes checkScene for the anchors of seeds 1..5', () => {
  for (const id of IDS) expect(checkScene(scene(id), probesOf(id)), id).toEqual([]);
});

test('speakers are the cast or the crowd', () => {
  for (const id of IDS) {
    const s = scene(id);
    const crowdSize = rigsOf(id)[0].site.crowd?.length ?? 0;
    for (const l of s.lines) {
      if (l.who === null || l.who === 'you') continue;
      if (typeof l.who === 'object') {
        expect(s.crowd, `${id}: a crowd voice with no crowd`).toBeDefined();
        expect(l.who.crowd, `${id}: ${l.text}`).toBeLessThan(crowdSize);
      } else expect(castOf(s), `${id}: ${l.who} speaks`).toContain(l.who);
    }
  }
});

// The walk between the marks is a straight line, so one world's walls are enough here: the others' are the same ground for the base (checkScene covers every seed's ends).
test('nobody in any Act 1 scene walks through a solid or a wall, at any time', () => {
  const stuck: string[] = [];
  for (const id of IDS) {
    const s = scene(id);
    for (const p of probesOf(id).slice(0, rigsOf(id).length)) {
      for (let t = 0; t <= s.length; t += 0.5) {
        for (const a of sceneFrame(s, t, p.anchors).actors) if (p.blocked(a.x, a.z)) stuck.push(`${id} at ${t}: ${a.who}`);
      }
    }
  }
  expect([...new Set(stuck)]).toEqual([]);
});

test('the camera never looks at a point at its own eye, so it never snaps round', () => {
  const near: string[] = [];
  for (const id of IDS) {
    const s = scene(id);
    for (const r of rigsOf(id)) {
      const A = anchorsOf(r);
      for (let t = 0; t <= s.length; t += 0.1) {
        const c = sceneFrame(s, t, A).cam;
        if (Math.hypot(c.lookX - c.x, c.lookZ - c.z) < 1) near.push(`${id} at ${t.toFixed(1)}`);
      }
    }
  }
  expect([...new Set(near)]).toEqual([]);
});

test('no line is shared between two Act 1 scenes, and the gates share none, so no block repeats word for word', () => {
  const seen = new Map<string, SceneId>();
  for (const id of IDS) {
    for (const t of texts(scene(id))) {
      expect(seen.get(t), `"${t}" is in ${seen.get(t)} and ${id}`).toBeUndefined();
      seen.set(t, id);
    }
  }
});

/**
 * How far a speaker may stand off the camera's look and still be whole in frame on a 4:3 screen, the narrowest the game
 * plays on: half the view's width at the frame's field of view (a vertical one), less a margin for the body's own width.
 */
const halfWidth = (fovDeg: number): number => Math.atan(Math.tan((fovDeg * Math.PI) / 360) * (4 / 3));
const BODY_MARGIN = (4 * Math.PI) / 180;
/** Every speaker the camera leaves out of the frame while they speak: sampled at each line's start, middle and end. */
function unframed(s: Scene, a: AnchorCtx): string[] {
  const out: string[] = [];
  for (const l of s.lines) {
    const end = l.t + (l.for ?? readFor(l.text));
    for (const t of [l.t + 0.2, (l.t + end) / 2, end - 0.2]) {
      const f = sceneFrame(s, t, a);
      const who = f.line?.who;
      if (!who || who === 'you') continue;
      const p = f.actors.find((x) => x.who === who);
      if (!p) {
        out.push(`${s.id}: ${who} speaks at ${t.toFixed(1)} s and is not there`);
        continue;
      }
      const look = Math.atan2(f.cam.lookX - f.cam.x, -(f.cam.lookZ - f.cam.z));
      const to = Math.atan2(p.x - f.cam.x, -(p.z - f.cam.z));
      const off = Math.abs(Math.atan2(Math.sin(to - look), Math.cos(to - look)));
      if (off > halfWidth(f.cam.fov) - BODY_MARGIN) out.push(`${s.id}: ${who} at ${t.toFixed(1)} s is ${((off * 180) / Math.PI).toFixed(0)} degrees off the look`);
    }
  }
  return out;
}

test('a speaker is in frame for the whole of each line: the welcome\'s Mara and crowd, and the first night\'s Mara, Kit and Rook', () => {
  const off: string[] = [];
  for (const id of ['welcome', 'firstNight'] as const) for (const r of rigsOf(id)) off.push(...unframed(scene(id), anchorsOf(r)));
  // The first night finds people wherever they are: round the fire from the player, each in a different direction.
  const player = placeSpot('campfire', 3);
  for (const [mara, kit, rook] of [[0, 9, 14], [12, 6, 0], [7, 16, 10]]) {
    const at: Partial<Record<NpcId, Spot>> = { mara: placeSpot('campfire', mara), kit: placeSpot('campfire', kit), rook: placeSpot('campfire', rook) };
    off.push(...unframed(scene('firstNight'), { ...anchorsOf({ player, site: {} }), npc: (id) => at[id] ?? player }));
  }
  expect([...new Set(off)]).toEqual([]);
});

test('the first night ends on the player\'s own eye, looking ahead, once Rook has had the last word', () => {
  const s = scene('firstNight');
  const last = s.camera[s.camera.length - 1];
  const rook = s.lines[s.lines.length - 1];
  expect(rook.who).toBe('rook');
  expect(last.eye).toEqual({ ref: 'player' });
  expect(last.t).toBeGreaterThanOrEqual(rook.t + (rook.for ?? readFor(rook.text)));
  expect(last.t).toBeLessThan(s.length);
});

describe('the gate blocks', () => {
  test('say nothing tied to an hour or a night: a block plays at any time of the day or dusk, from day 1, before any night', () => {
    for (const id of GATE_SCENES) {
      for (const l of scene(id).lines) expect(l.text, `${id}: ${l.text}`).not.toMatch(/\b(night|dark|heard them|remember|supper|breakfast|dinner|lunch|morning|tonight)\b/i);
    }
  });

  test('each is at most gateMax seconds and holds exactly its pair', () => {
    GATE_SCENES.forEach((id, i) => {
      const s = scene(id);
      expect(s.length, id).toBeLessThanOrEqual(CONFIG.SCENES.gateMax);
      expect(castOf(s).sort(), id).toEqual([...GATE_PAIRS[i]].sort());
      expect(s.crowd, id).toBeUndefined();
      // Both of the pair speak, and nobody else does.
      const speakers = new Set(s.lines.map((l) => l.who));
      for (const who of GATE_PAIRS[i]) expect(speakers, `${id}: ${who}`).toContain(who);
      for (const w of speakers) expect([...GATE_PAIRS[i], 'you'], id).toContain(w);
    });
  });

  test('the pair step in front of you from the sides, and you are handed back placeGate m inside the gate, facing in', () => {
    for (const id of GATE_SCENES) {
      const s = scene(id);
      for (const r of rigsOf(id)) {
        const A = anchorsOf(r);
        const open = A.site.gate!;
        const end = sceneEnd(s, A);
        // The beat places the player there when the scene is done (CONFIG.GATES.placeIn, facing in), so the hand-back is seamless.
        const g = insideGate(gateLines().find((l) => Math.hypot(l.x - open.x, l.z - open.z) < CONFIG.GATES.trigger + 0.01)!, CONFIG.GATES.placeIn);
        expect(dist(end, g), id).toBeLessThan(0.05);
        expect(Math.cos(end.yaw - g.yaw), id).toBeGreaterThan(0.999);
        const cam = sceneFrame(s, s.length, A).cam;
        expect(dist({ x: cam.x, z: cam.z }, end), id).toBeLessThan(CONFIG.SCENES.endEye);
        // They start apart, on either side of the way out, and end between you and the opening, each side of its middle.
        for (const who of GATE_PAIRS[GATE_SCENES.indexOf(id)]) {
          const from = sceneFrame(s, 0, A).actors.find((a) => a.who === who)!;
          const to = sceneFrame(s, s.length, A).actors.find((a) => a.who === who)!;
          const side = (p: { x: number; z: number }) => (p.x - open.x) * Math.cos(open.yaw) + (p.z - open.z) * Math.sin(open.yaw);
          const ahead = (p: { x: number; z: number }) => (p.x - open.x) * Math.sin(open.yaw) - (p.z - open.z) * Math.cos(open.yaw);
          expect(Math.abs(side(from)), `${id} ${who}`).toBeGreaterThan(Math.abs(side(to)) + 2);
          expect(ahead(to), `${id} ${who}`).toBeLessThan(0);
          expect(ahead(to), `${id} ${who}`).toBeGreaterThan(-CONFIG.GATES.trigger);
          expect(Math.abs(side(to)), `${id} ${who}`).toBeLessThan(2);
        }
      }
    }
  });
});

describe('the first night', () => {
  const s = () => scene('firstNight');
  test('the scream comes first, everyone is still, and Mara explains the Husks and why nobody goes out', () => {
    const scream = s().cues.find((c) => c.kind === 'sound' && c.id === 'scream');
    expect(scream).toBeDefined();
    const firstLine = Math.min(...s().lines.map((l) => l.t));
    expect(scream!.t).toBeLessThan(firstLine);
    // Frozen: nobody moves while the scream rings.
    const A = anchorsOf(rigsOf('firstNight')[0]);
    const at = (t: number) => sceneFrame(s(), t, A).actors;
    expect(at(0)).toEqual(at(scream!.t + 1));
    const mara = s().lines.filter((l) => l.who === 'mara').map((l) => l.text).join(' ');
    expect(mara).toMatch(/Husks/);
    expect(mara).toMatch(/night/i);
    expect(mara).toMatch(/maze/i);
    // Her voice comes after the scream, and she is the one who explains, not Rook.
    expect(s().lines.filter((l) => l.who === 'mara').length).toBeGreaterThanOrEqual(3);
    expect(s().length).toBeLessThanOrEqual(CONFIG.SCENES.sceneMax);
  });

  test('it hands you back where you stood', () => {
    for (const r of rigsOf('firstNight')) {
      const A = anchorsOf(r);
      expect(s().endAt).toBeUndefined();
      expect(dist(sceneEnd(s(), A), r.player)).toBeLessThan(1e-9);
      const cam = sceneFrame(s(), s().length, A).cam;
      expect(dist(cam, r.player)).toBeLessThan(CONFIG.SCENES.endEye);
      expect(cam.y).toBeCloseTo(EYE);
    }
  });
});

describe('the test at the course', () => {
  test('testIntro and testPass are filmed at the post, with Mara there, and hand you back at the post facing the course', () => {
    for (const id of ['testIntro', 'testPass'] as const) {
      const s = scene(id);
      const A = anchorsOf(rigsOf(id)[0]);
      expect(castOf(s), id).toEqual(['mara']);
      expect(s.lines.some((l) => l.who === 'mara'), id).toBe(true);
      const end = sceneEnd(s, A);
      expect(dist(end, COURSE.post), id).toBeLessThan(0.05);
      expect(Math.cos(end.yaw - COURSE.post.yaw), id).toBeGreaterThan(0.999);
      // Mara is by the post when it ends, close enough to talk and facing you.
      const mara = sceneFrame(s, s.length, A).actors.find((a) => a.who === 'mara')!;
      expect(dist(mara, COURSE.post), id).toBeGreaterThan(0.8);
      expect(dist(mara, COURSE.post), id).toBeLessThan(5);
      const toYou = Math.atan2(COURSE.post.x - mara.x, -(COURSE.post.z - mara.z));
      expect(Math.cos(mara.yaw - toYou), id).toBeGreaterThan(0.95);
    }
  });

  test("the start post never stands between the camera and Mara's eyes: the sight line clears its body and its sign by 0.2 m", () => {
    // The post as runnerProps builds it, from its vertices round COURSE.post: the timber and the cloth round it within
    // 0.2 m of its axis, and the sign across its head out to 0.35 m.
    const pos = runnerProps().geometry.getAttribute('position');
    const body: number[] = [], sign: { x: number; y: number; z: number }[] = [];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), r = Math.hypot(x - COURSE.post.x, z - COURSE.post.z);
      if (r <= 0.2) body.push(r);
      else if (r <= 0.5) sign.push({ x, y, z });
    }
    const radius = Math.max(...body), signLow = Math.min(...sign.map((v) => v.y));
    expect(radius).toBeCloseTo(Math.SQRT2 * 0.075, 4); // the cloth's corner (float32)
    expect(signLow).toBeCloseTo(1.9, 4);
    const sx = sign.map((v) => v.x), sz = sign.map((v) => v.z), CLEAR = 0.2;
    const underSign = (x: number, z: number): boolean =>
      x >= Math.min(...sx) - CLEAR && x <= Math.max(...sx) + CLEAR && z >= Math.min(...sz) - CLEAR && z <= Math.max(...sz) + CLEAR;
    for (const id of ['testIntro', 'testPass'] as const) {
      const s = scene(id), A = anchorsOf(rigsOf(id)[0]);
      let framed = 0, least = Infinity;
      for (let t = 0; t <= s.length; t += 0.05) {
        const f = sceneFrame(s, t, A), mara = f.actors.find((a) => a.who === 'mara')!;
        const eye = { x: mara.x, y: FACE_UP.stand, z: mara.z };
        // Only while the camera holds on her eyes.
        if (Math.hypot(f.cam.lookX - eye.x, f.cam.lookY - eye.y, f.cam.lookZ - eye.z) > 1e-6) continue;
        framed++;
        // The body: the nearest the sight line comes to the post's axis, across the ground.
        const dx = eye.x - f.cam.x, dz = eye.z - f.cam.z, len2 = dx * dx + dz * dz;
        const k = Math.max(0, Math.min(1, ((COURSE.post.x - f.cam.x) * dx + (COURSE.post.z - f.cam.z) * dz) / len2));
        least = Math.min(least, Math.hypot(f.cam.x + k * dx - COURSE.post.x, f.cam.z + k * dz - COURSE.post.z));
        // The sign: wherever the line passes over its footprint (and 0.2 m round it), it is 0.2 m under its lowest edge.
        for (let j = 0; j <= 200; j++) {
          const u = j / 200, x = f.cam.x + u * dx, z = f.cam.z + u * dz, y = f.cam.y + u * (eye.y - f.cam.y);
          if (underSign(x, z)) expect(y, `${id} at ${t.toFixed(2)} s`).toBeLessThanOrEqual(signLow - CLEAR);
        }
      }
      expect(framed, id).toBeGreaterThan(50);
      expect(least, id).toBeGreaterThanOrEqual(radius + CLEAR);
    }
  });

  test("the camera at the post still looks down the course between Mara's lines", () => {
    const s = scene('testIntro'), A = anchorsOf(rigsOf('testIntro')[0]);
    const f = sceneFrame(s, 9, A);
    // Along the course, east, from the post: within 15 degrees of it, and 10 m and more down it.
    const yaw = Math.atan2(f.cam.lookX - f.cam.x, -(f.cam.lookZ - f.cam.z));
    expect(Math.cos(yaw - COURSE.post.yaw)).toBeGreaterThan(Math.cos((15 * Math.PI) / 180));
    expect(f.cam.lookX - COURSE.post.x).toBeGreaterThan(10);
  });

  test('the intro names the course in Phase 3\'s terms: three pairs of posts and the time allowed', () => {
    const said = texts(scene('testIntro')).join(' ');
    expect(said).toContain(String(CONFIG.RUNNER_TEST.limit));
    expect(said).toMatch(/posts/i);
    expect(said).toMatch(/sprint/i);
  });

  test('the pass closes on the morning: Mara asks you to the gate, and says nothing of the whisperers, pages or the rescue', () => {
    const said = texts(scene('testPass')).join(' ');
    expect(said).toMatch(/morning/i);
    expect(said).toMatch(/gate/i);
  });

  test('both pass through the dark to get from where you stood to the post, so you are not carried across the base in view', () => {
    for (const id of ['testIntro', 'testPass'] as const) {
      const s = scene(id);
      const A = anchorsOf(rigsOf(id)[0]);
      const faded = Array.from({ length: Math.ceil(s.length * 10) + 1 }, (_, i) => sceneFrame(s, i / 10, A).fade);
      expect(Math.max(...faded), id).toBe(1);
      expect(faded[faded.length - 1], id).toBe(0);
      // The camera cuts only while the screen is black.
      const cut = s.camera.find((k) => k.cut)!;
      expect(cut, id).toBeDefined();
      expect(sceneFrame(s, cut.t, A).fade, id).toBe(1);
    }
  });
});

describe('the name', () => {
  const s = () => scene('nameFlash');
  test('the flash is white, then clear, and it ends at fade 0 on your eye', () => {
    for (const r of rigsOf('nameFlash')) {
      const A = anchorsOf(r);
      const frames = Array.from({ length: Math.ceil(s().length * 20) + 1 }, (_, i) => sceneFrame(s(), Math.min(i / 20, s().length), A));
      expect(Math.max(...frames.map((f) => f.flash))).toBe(1);
      const last = frames[frames.length - 1];
      expect(last.fade).toBe(0);
      expect(last.flash).toBe(0);
      const end = sceneEnd(s(), A);
      expect(dist(last.cam, end)).toBeLessThan(CONFIG.SCENES.endEye);
      expect(last.cam.y).toBeCloseTo(EYE);
      expect(dist(end, r.player)).toBeLessThan(1e-9);
    }
  });

  test('it is sound and fragments only: no cast, no crowd, no faces, and no voice that says the name', () => {
    expect(s().cast).toEqual([]);
    expect(s().crowd).toBeUndefined();
    expect(s().marks).toEqual([]);
    for (const l of s().lines) expect(l.who === null || l.who === 'you').toBe(true);
    expect(texts(s()).join(' ')).not.toContain('{name}');
    const sounds = s().cues.flatMap((c) => (c.kind === 'sound' ? [c.id] : []));
    expect(sounds).toEqual(expect.arrayContaining(['flash', 'breath']));
    expect(s().cues.filter((c) => c.kind === 'flash').length).toBeGreaterThanOrEqual(2);
    // Nothing of a lab, an organisation or a test.
    expect(texts(s()).join(' ')).not.toMatch(/\b(lab|laboratory|experiment|subject|organi[sz]ation|test|they)\b/i);
  });

  test('every cue fires once however the frames split the scene', () => {
    const all = cuesBetween(s(), -1, s().length);
    expect(all).toHaveLength(s().cues.length);
    const split = [-1, 3.3, 6.1, s().length].flatMap((t, i, ts) => (i === 0 ? [] : cuesBetween(s(), ts[i - 1], t)));
    expect(split).toEqual(all);
  });
});

describe('the welcome', () => {
  const s = () => scene('welcome');
  test('your name is said, by the crowd and by Mara, and the player says it first', () => {
    const named = s().lines.filter((l) => l.text.includes('{name}'));
    expect(named.length).toBeGreaterThanOrEqual(3);
    expect(named.some((l) => l.who === 'mara')).toBe(true);
    expect(named.some((l) => typeof l.who === 'object' && l.who !== null)).toBe(true);
    expect(s().lines.find((l) => l.who === 'you')?.text).toContain('{name}');
  });

  test('the crowd is the beat\'s people and Mara is in the cast, never both', () => {
    expect(castOf(s())).toEqual(['mara']);
    expect(s().crowd).toBeDefined();
    const A = anchorsOf(rigsOf('welcome')[0]);
    const actors = sceneFrame(s(), s().length, A).actors;
    expect(actors.map((a) => a.who).sort()).toEqual(['mara', ...YARD_CROWD].sort());
  });

  test('no welcome speech, no taunting and nobody crowds you: short lines from several voices, and the crowd stops an arm\'s length or more away', () => {
    expect(s().lines.every((l) => l.text.length <= 70)).toBe(true);
    const voices = new Set(s().lines.map((l) => JSON.stringify(l.who)));
    expect(voices.size).toBeGreaterThanOrEqual(4);
    // No one voice carries it: no speaker has more than three lines.
    for (const v of voices) expect(s().lines.filter((l) => JSON.stringify(l.who) === v).length).toBeLessThanOrEqual(3);
    expect(texts(s()).join(' ')).not.toMatch(/greenie|newbie|shuck|rookie|welcome to/i);
    const A = anchorsOf(rigsOf('welcome')[0]);
    const end = sceneEnd(s(), A);
    for (let t = 0; t <= s().length; t += 0.5) {
      for (const a of sceneFrame(s(), t, A).actors) expect(dist(a, end), `${a.who} at ${t}`).toBeGreaterThan(1.5);
    }
  });

  test('wherever the run finished (any lane position and heading), nobody in it starts, walks or stands outside the base or in a wall', () => {
    // checkScene covers every seed's walls at every pose; this adds the base's own edge, which the fixed walls only mark at gates.
    const out: string[] = [];
    for (const r of rigsOf('welcome')) {
      const A = anchorsOf(r);
      for (let t = 0; t <= s().length; t += 0.5) {
        for (const a of sceneFrame(s(), t, A).actors) {
          if (Math.abs(a.x) > BASE_WALL_FACE || Math.abs(a.z) > BASE_WALL_FACE) out.push(`${a.who} at ${t}`);
        }
      }
      // The scene itself does not move with the pose: the same people, in the same places.
      expect(sceneFrame(s(), s().length, A).actors).toEqual(sceneFrame(s(), s().length, anchorsOf(rigsOf('welcome')[0])).actors);
      expect(dist(sceneEnd(s(), A), courseEnd)).toBeLessThan(1e-9);
    }
    expect(out).toEqual([]);
  });

  test('the crowd walks up and stops; you are turned to face it, and handed back there', () => {
    const A = anchorsOf(rigsOf('welcome')[0]);
    const crowdAt = (t: number) => sceneFrame(s(), t, A).actors.filter((a) => YARD_CROWD.includes(a.who));
    expect(crowdAt(0)).not.toEqual(crowdAt(s().length));
    expect(crowdAt(s().length - 3)).toEqual(crowdAt(s().length));
    const end = sceneEnd(s(), A);
    // They stand on the side the player is turned to face.
    const facing = { x: Math.sin(end.yaw), z: -Math.cos(end.yaw) };
    for (const a of crowdAt(s().length)) expect((a.x - end.x) * facing.x + (a.z - end.z) * facing.z, a.who).toBeGreaterThan(0);
    expect(dist(end, courseEnd)).toBeLessThan(1e-9);
    // And every one of them faces you where they stand.
    for (const a of crowdAt(s().length)) {
      const toYou = { x: end.x - a.x, z: end.z - a.z };
      expect(Math.sin(a.yaw) * toYou.x - Math.cos(a.yaw) * toYou.z, a.who).toBeGreaterThan(0);
    }
  });
});

describe('the first run', () => {
  test('Mara stands where the beat holds her, facing out, and is there when the scene ends, so her walk starts from where she stood', () => {
    const s = scene('firstRun');
    expect(castOf(s)).toEqual(['mara']);
    const world = createWorld(1);
    const people = livePeople(newPeople());
    const runner = newRunner();
    becomeRunner(runner, CONFIG.RUNNER_TEST.day, 25);
    for (const id of ['trailer', 'arrival', 'place', 'test'] as const) setFlag(people, mission(id), 1);
    setFlag(people, F.test, 1);
    const tp = { day: CONFIG.RUNNER_TEST.day + 1, phase: 'day' as const, t: 100 };
    const ctx = {
      seed: 1, world, tp, dt: 1 / 60, people, runner, zone: null, story: newStory(), run: {} as StoryCtx['run'],
      walls: wallsAt(world, tp, { coreDoorOpen: false }),
      player: { x: COURSE.post.x, z: COURSE.post.z, yaw: 0, cell: 0, crouched: false, sprinting: false, hidden: false, inBase: true },
      poses: [], husks: [], seenBy: () => false, talking: null,
    } as unknown as StoryCtx;
    const out = runBeats(makeAct1Beats(), ctx, [{ kind: 'signal', signal: 'firstRun', npc: 'mara' }]);
    const cue = out.cues.find((c) => c.kind === 'scene' && c.id === 'firstRun');
    if (cue?.kind !== 'scene' || !cue.site?.gate) throw new Error('the beat cues no first-run site');
    const hold = out.stage.find((c) => c.id === 'mara');
    if (hold?.role.kind !== 'hold') throw new Error('Mara is not held');
    const A: AnchorCtx = { ...anchorsOf({ player: hold.role.spot, site: cue.site }), player: insideGate(gateLines().find((g) => dist(insideGate(g, 0), cue.site!.gate!) < 1e-6)!, 1) };
    const start = resolveAt(s.cast[0].at, A);
    expect(dist(start, hold.role.spot)).toBeLessThan(1e-6);
    expect(Math.cos(start.yaw - hold.role.spot.yaw)).toBeGreaterThan(0.999);
    const end = sceneFrame(s, s.length, A).actors[0];
    expect(dist(end, hold.role.spot)).toBeLessThan(1e-6);
  });

  test('she tells you what the first run is, in her own few words, and you are handed back where you stood', () => {
    const s = scene('firstRun');
    const mara = s.lines.filter((l) => l.who === 'mara').map((l) => l.text).join(' ');
    expect(mara).toMatch(/first/i);
    expect(mara).toMatch(/gates?/i);
    expect(mara).toMatch(/map|chart/i);
    expect(s.lines.some((l) => l.who === 'you')).toBe(true);
    for (const r of rigsOf('firstRun')) {
      const A = anchorsOf(r);
      expect(s.endAt).toBeUndefined();
      expect(dist(sceneEnd(s, A), r.player)).toBeLessThan(1e-9);
      expect(dist(sceneFrame(s, s.length, A).cam, r.player)).toBeLessThan(CONFIG.SCENES.endEye);
    }
    // The corridor ahead: at some point the camera looks out through the gate, along the way Mara will lead.
    const A = anchorsOf(rigsOf('firstRun')[0]);
    const gate = A.site.gate!;
    const outward = { x: Math.sin(gate.yaw), z: -Math.cos(gate.yaw) };
    const looksOut = Array.from({ length: Math.ceil(s.length * 4) }, (_, i) => sceneFrame(s, i / 4, A).cam).some(
      (c) => (c.lookX - c.x) * outward.x + (c.lookZ - c.z) * outward.z > 8,
    );
    expect(looksOut).toBe(true);
  });
});

test('every line is short enough to read, and no scene spoils a later act or restages a book or film', () => {
  for (const id of IDS) {
    const said = texts(scene(id)).join(' ');
    for (const l of scene(id).lines) expect(l.text.length, l.text).toBeLessThanOrEqual(TALK_LIMITS.line);
    // Nobody is named a whisperer, nothing mentions pages, the sealed zone or a rescue, before their acts.
    expect(said, id).not.toMatch(/\b(dace|lio|wren|whisper\w*|pages?|sealed|core|cache|rescue\w*|exit|code)\b/i);
    expect(said, id).not.toMatch(/greenie|shuck|klunk|slinthead|\bglade\b|griever|maze runner|wicked/i);
    // No scene shoves, tests or taunts the player: no crowd lines call you names.
    expect(said, id).not.toMatch(/\b(shove|push|grab|hold (him|her|them) down|newbie)\b/i);
  }
});

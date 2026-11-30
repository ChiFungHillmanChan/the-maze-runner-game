import { describe, expect, test } from 'vitest';
import { BASE_SOLIDS } from '../../src/core/baseLayout';
import type { NpcId } from '../../src/people/cast';
import { placeSpot, type PlaceId, type Spot } from '../../src/people/places';
import type { SceneId } from '../../src/story/ids';
import { checkScene, sceneEnd, sceneFrame, type AnchorCtx, type Scene, type SceneProbe } from '../../src/story/scene';
import { SCENES, sceneFor } from '../../src/story/scenes';
import { NPC_SCENES } from '../../src/story/scenes/npc';

// The three personal stories' scenes: Ewan's chair, Fen's kid and Sol's telling. Each plays wherever its person stands when
// the last step of their story is told, so each is placed from the person (`{ npc }`) and the player, and from nothing else.

const WHO = { storyEwan: 'ewan', storyFen: 'fen', storySol: 'sol' } as const satisfies Partial<Record<SceneId, NpcId>>;
const IDS = Object.keys(WHO) as (keyof typeof WHO)[];
const scene = (id: (typeof IDS)[number]): Scene => NPC_SCENES[id]!;

/** Where each of them is found: at their work, and at the fire, wherever a talk catches them. */
const PLACES: readonly [PlaceId, number][] = [['workshop', 0], ['pen', 1], ['campfire', 12], ['cookhouse', 7], ['fields', 2], ['gateN', 0]];

const inside = (b: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
/** A talk: the person where they stand, the player a step and a half off, on the side they face from, looking their way. */
function talk(place: PlaceId, slot: number): AnchorCtx {
  const npc = placeSpot(place, slot);
  const player: Spot = { x: npc.x - Math.sin(npc.yaw) * 1.5, z: npc.z + Math.cos(npc.yaw) * 1.5, yaw: npc.yaw };
  return { player, npc: () => npc, place: (p, s) => placeSpot(p, s), site: {} };
}
const probe = (a: AnchorCtx): SceneProbe => ({ anchors: a, blocked: (x, z) => BASE_SOLIDS.some((b) => inside(b, x, z)) });
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

test('every scene passes checkScene for the anchors of seeds 1..5 (it reads no seed: each place a talk can catch the person)', () => {
  // A scene reads no world, only where its person stands: so the same for every seed, and checked at every place a talk can catch them.
  const probes = PLACES.map(([place, slot]) => probe(talk(place, slot)));
  for (const id of IDS) {
    expect(scene(id).id).toBe(id);
    expect(checkScene(scene(id), probes), id).toEqual([]);
  }
});

test('speakers are the cast or the crowd', () => {
  for (const id of IDS) {
    const s = scene(id);
    expect(s.cast.map((c) => c.who), id).toEqual([WHO[id]]);
    expect(s.crowd, `${id} has no crowd`).toBeUndefined();
    for (const l of s.lines) expect(l.who === 'you' || l.who === WHO[id], `${id}: ${JSON.stringify(l.who)} speaks`).toBe(true);
  }
});

test('the three are registered, so sceneFor gives them and not a placeholder', () => {
  for (const id of IDS) {
    expect(SCENES[id], id).toBe(scene(id));
    expect(sceneFor(id).cues.some((c) => c.kind === 'card' && c.text === id)).toBe(false);
  }
});

describe.each(IDS)('%s', (id) => {
  const s = scene(id);
  const who = WHO[id];

  test('is a quiet scene with two voices: the person speaks most, and the player a little', () => {
    const mine = s.lines.filter((l) => l.who === who).length, yours = s.lines.filter((l) => l.who === 'you').length;
    expect(mine).toBeGreaterThanOrEqual(5);
    expect(yours).toBeGreaterThanOrEqual(1);
    expect(yours).toBeLessThan(mine);
    expect(s.length).toBeLessThanOrEqual(40);
    expect(s.letterbox).toBe(true);
  });

  test('keeps the person where they stand, facing the player, and the camera within arm and a half of the player', () => {
    for (const [place, slot] of PLACES) {
      const a = talk(place, slot);
      const start = a.npc(who);
      const end = sceneEnd(s, a);
      expect(dist(end, a.player), 'the player is handed back where they stood').toBeLessThan(1e-9);
      for (let t = 0; t <= s.length; t += 0.5) {
        const f = sceneFrame(s, t, a);
        const person = f.actors.find((p) => p.who === who)!;
        expect(dist(person, start), `${id} at ${t} s`).toBeLessThan(0.5);
        expect(dist(f.cam, a.player), `the camera at ${t} s`).toBeLessThan(1.5);
        // Never inside the person.
        expect(dist(f.cam, person), `the camera at ${t} s`).toBeGreaterThan(0.5);
      }
    }
  });

  test('ends on the player\'s own eye with nothing on the screen, and no prop left behind', () => {
    const a = talk('workshop', 0);
    const f = sceneFrame(s, s.length, a);
    expect([f.fade, f.flash, f.card, f.line]).toEqual([0, 0, null, null]);
    expect(f.props).toEqual([]);
    expect(f.lights).toBe(1);
  });
});

describe('storyEwan', () => {
  const s = scene('storyEwan');

  test('is in his few words: every line he says is 60 characters at most, as his script keeps it', () => {
    for (const l of s.lines.filter((x) => x.who === 'ewan')) expect(l.text.length, l.text).toBeLessThanOrEqual(60);
  });

  test('is the chair under the cloth: a child\'s chair he cannot say whose it is, finished with the player\'s help', () => {
    const text = s.lines.map((l) => l.text).join(' ');
    expect(text).not.toMatch(/bench|fire\b|carry/i);
    expect(text).toMatch(/chair/i);
    expect(text).toMatch(/child/i);
    expect(text).toMatch(/don't know whose/i);
    // He works it, then bends to the last joint while the player holds it, and stands back when it is done.
    const motions = s.marks.filter((m) => m.who === 'ewan').map((m) => m.motion);
    expect(motions).toContain('pickUp');
  });
});

describe('storyFen', () => {
  const s = scene('storyFen');
  const text = s.lines.map((l) => l.text).join(' ');

  test('is the naming of a kid that is already up: no birth, and no name announced before it is said', () => {
    expect(text).not.toMatch(/first hour|there it is|born|it has a name now/i);
    expect(text).toMatch(/steady on her feet/i);
    // Fen asks, the player answers in words that name nothing, and only then does she say the kid has a name.
    const at = (re: RegExp) => s.lines.findIndex((l) => re.test(l.text));
    expect(at(/say what you'd call her/i)).toBeGreaterThanOrEqual(0);
    expect(s.lines[at(/call her/i) + 1].who).toBe('you');
    expect(at(/she has a name/i)).toBeGreaterThan(at(/call her/i));
    expect(s.lines.find((l) => l.who === 'you' && /\bname\b/i.test(l.text))).toBeUndefined();
    // The old name is kept: she says to say it every morning, as at step one, and never says one.
    expect(text).toMatch(/every morning/i);
  });

  test('starts with her down by the kid, and stands her up to face the player once the name is said', () => {
    const a = talk('pen', 1);
    expect(sceneFrame(s, 0, a).actors[0].motion).toBe('sit');
    const said = s.lines.find((l) => /she has a name/i.test(l.text))!.t;
    expect(sceneFrame(s, said - 0.1, a).actors[0].motion).toBe('sit');
    expect(sceneFrame(s, s.length, a).actors[0].motion).not.toBe('sit');
  });
});

describe('storySol', () => {
  const s = scene('storySol');
  const text = s.lines.map((l) => l.text).join(' ');

  test('names no one and no place from a later act: the pages are told about, the holders only hinted at', () => {
    // The sealed door is the one place he names (stage 6): page 4's road in passes it, and it is no later act's.
    expect(text).not.toMatch(/\b(dace|lio|wren|kit|whisperers?|socket|core|husks?|vault|exit)\b/i);
    expect(text.match(/\bdoor\b/gi)).toHaveLength(1);
    expect(text).toMatch(/pages/i);
    // It says where they went in three parts and no more: two in the camp, two behind nights, two past the sealed door.
    expect(text).toMatch(/camp/i);
  });

  test('the pages are your own: in your hand, out of your coat, written on the way in (spec 5.4)', () => {
    const at = (t: number) => s.lines.find((l) => l.t === t)?.text;
    expect(at(4.7)).toBe('Six pages, in your own hand. You wrote them on the way in.');
    expect(at(8.6)).toBe('I watched what came out of your coat. Nobody looks at the man who never talks.');
    expect(text).toContain('Two you left shut away, in places that open only on certain nights.');
    expect(text).toContain('And two past the sealed door, on the road you came in by.');
    expect(text).not.toMatch(/that hut|under (the|those) boards|before Mara's time|socket/i);
  });

  test('is true on every path that plays it: Ivo home, lost or back alone, any number of pages held, the sealed door shut or open', () => {
    // His story opens on `rescue` or `rescue.lost`: Ivo carried straight home (no night), cached and freed, lost in the
    // night, or back on his own. So he credits no vigil, only that the player went out for him.
    expect(text).not.toMatch(/all night|stayed out|kept watch/i);
    expect(text).toMatch(/went out there for one of ours/i);
    // The vault pages are optional and he may be told before any page is held, or after all six.
    expect(text).not.toMatch(/\byou(?: have|'ve)? found\b|\bnot all\b/i);
    // Where they went, told as where they went: true whether or not the player has them now, and once the door is open.
    expect(text).not.toMatch(/\bhas ever\b|\bare (?:still )?in the camp\b|\bare shut away\b/i);
  });

  test('is where he finally speaks: he sits, turns to the player and stays turned', () => {
    const a = talk('campfire', 12);
    for (const t of [0, s.length / 2, s.length]) {
      const sol = sceneFrame(s, t, a).actors[0];
      expect(sol.motion).toBe('sit');
      // Facing the player (forward is (sin yaw, -cos yaw)).
      const toPlayer = Math.atan2(a.player.x - sol.x, -(a.player.z - sol.z));
      expect(Math.cos(sol.yaw - toPlayer)).toBeGreaterThan(0.999);
    }
  });
});

// --- The words -------------------------------------------------------------------------------------------------------

const words = (s: Scene): string => s.lines.map((l) => l.text).join('\n');

test('no scene restages a film or a book, names a franchise, or reveals a lab, a test or a rescue', () => {
  const bad = /\b(lab|laborator\w*|organi[sz]ation|experiment\w*|it was (all )?a test|helicopter\w*|rescue team|rescuers?|spear\w*|glade|griever\w*|wicked|keeper\w*|greenie\w*|thomas|minho|newt|alby|gally|chuck|teresa|frypan)\b/i;
  for (const id of IDS) expect(words(scene(id)), id).not.toMatch(bad);
});

test('every line is plain text in the pages\' tone: no markup, no emoji, none over the talk limit', () => {
  for (const id of IDS) for (const l of scene(id).lines) {
    expect(l.text, l.text).not.toMatch(/[<>{}\u{1F300}-\u{1FAFF}]/u);
    expect(l.text.trim()).toBe(l.text);
    expect(l.text.length).toBeLessThanOrEqual(200);
  }
});

test('nobody speaks of the player by name: a scene has no `{name}` to fill, the person only talks to them', () => {
  for (const id of IDS) expect(words(scene(id)), id).not.toMatch(/\{name\}|newcomer/i);
});

import * as THREE from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { AudioEngine, type SoundPos } from '../../src/audio/audio';
import { SPAWN } from '../../src/core/baseLayout';
import { createWorld } from '../../src/core/world';
import { CutscenePlayer } from '../../src/game/cutscene';
import { newPlayer } from '../../src/game/player';
import { placeSpot, type Spot } from '../../src/people/places';
import type { Ending, SceneSite } from '../../src/story/beat';
import { burrowStart, heartSpot } from '../../src/story/burrow';
import { GARDEN_SPOT } from '../../src/story/deep';
import type { OldEndingNo as EndingNo } from '../../src/story/oldMovies';
import { exitSites } from '../../src/story/exitStand';
import type { SceneId, StorySound } from '../../src/story/ids';
import { MOVIE_IDS, movieOf, movieSite } from '../../src/story/oldMovies';
import { SCENES } from '../../src/story/scenes';
import { FakeAudioContext, made, resetFake, unlockNow, type FakeNode, type FakeParam } from '../audio/fakeAudio';

// What a scene's placed sounds are heard at (RN-1): the real scenes, played by the real player into the real engine on a
// stand-in AudioContext. While a scene films the ears are at its eye, so a movie that cuts hundreds of metres from where
// the player stands is heard where it is filmed; a scene filmed by the player sounds as it did from the player's own ears.

afterEach(() => {
  vi.unstubAllGlobals();
  resetFake();
});

/** A placed sound as it played: how loud its panners have it at the ears (1 is full), and from the player's own spot. */
interface Heard {
  t: number;
  id: StorySound;
  atEars: number;
  atPlayer: number;
}

/** A panner's level `from` a spot, as the Web Audio inverse distance model has it. */
function level(p: FakeNode, from: SoundPos): number {
  const ref = p.refDistance as number, roll = p.rolloffFactor as number;
  const d = Math.hypot((p.positionX as FakeParam).value - from.x, (p.positionZ as FakeParam).value - from.z);
  return ref / (ref + roll * (Math.max(d, ref) - ref));
}

/**
 * Plays `id` at `site` to its end, the player standing at `player`, and returns every placed sound it played. Each frame
 * goes as the game's does: the scene's frame, then the soundscape telling the engine where the player's ears are.
 */
function film(id: SceneId, site: SceneSite, player: Spot, npc: Spot = player): { heard: Heard[]; ears: () => SoundPos } {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const audio = new AudioEngine();
  unlockNow(audio);
  const you = Object.assign(newPlayer(0), player);
  const heard: Heard[] = [];
  const ears = (): SoundPos => audio.probe().listener!;
  const cut = new CutscenePlayer({
    kit: { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(70, 1.6, 0.1, 100) },
    overlay: { show: () => {}, hide: () => {} }, fade: () => {}, people: { stage: () => {} }, audio,
    cage: Object.assign(new THREE.Object3D(), { storyPose: () => {} }), player: you,
    anchors: () => ({ player: { x: you.x, z: you.z, yaw: you.yaw }, npc: () => npc, place: placeSpot, site: {} }),
    input: () => ({ skipHeld: false }), gate: () => ({ talking: false, menuOpen: false, blackout: false, hidden: false, tabHidden: false }), name: () => 'Ash',
  });
  const story = audio.story.bind(audio);
  audio.story = (sound, at) => {
    const from = made.length;
    story(sound, at);
    if (!at) return;
    const panners = made.slice(from).filter((n) => 'distanceModel' in n);
    const worst = (spot: SoundPos): number => Math.min(1, ...panners.map((p) => level(p, spot))); // none: in the head, at full level
    heard.push({ t: cut.sceneTime() ?? -1, id: sound, atEars: worst(ears()), atPlayer: worst(player) });
  };
  audio.setListener(you.x, you.z, you.yaw);
  cut.play({ id, site });
  cut.startNext();
  expect(cut.playingId, id).toBe(id);
  for (let i = 0; cut.filming(); i++) {
    if (i > 60 * 40) throw new Error(`${id} never ended`);
    cut.advance(1 / 30);
    cut.draw();
    audio.setListener(you.x, you.z, you.yaw);
  }
  return { heard, ears };
}

const world = createWorld(1);
const E: Ending = { out: ['rook', 'mara', 'ivo', 'cass', 'hollis'], stayed: ['oren', 'pell'], lost: [] };
/** Out in the maze, far from the base: where an ending inside finds you, and you 3 m from it. */
const SITE: Spot = { x: 150, z: -120, yaw: 0 };
const NEAR_IT: Spot = { x: 150, z: -117, yaw: 0 };
const BELOW: SceneSite = { heart: heartSpot(), burrow: burrowStart() };
/** The site each ending's cue hands its movie, where it hands one. */
const CUES: Partial<Record<EndingNo, SceneSite>> = {
  7: BELOW, 20: BELOW, 10: { site: SITE }, 11: { site: SITE }, 13: { site: SITE, burrow: burrowStart() }, 14: { site: SITE, garden: GARDEN_SPOT },
  17: { site: SITE, crowd: ['tove'] }, 19: { site: SITE },
};
/** Where you stand as ending `n` comes: at the heart for the two below, at the exit door for the rest out, and out in the maze for those inside. */
const standing = (n: EndingNo): Spot => (n === 7 || n === 20 ? heartSpot() : n <= 8 ? exitSites(world.exit).exit! : NEAR_IT);

/** A scene's own spot `ahead` m in front of `p`, facing back at them: where a beat cues a scene the player walked up to. */
const ahead = (p: Spot, m = 2.5): Spot => ({ x: p.x + Math.sin(p.yaw) * m, z: p.z - Math.cos(p.yaw) * m, yaw: p.yaw + Math.PI });
const key = (id: SceneId, h: Heard): string => `${id} ${h.id}`;

test("an ending's movie is heard where it is filmed: every placed sound, however far from it you stand", () => {
  const quiet: string[] = [], all = new Map<string, Heard>();
  for (const n of MOVIE_IDS.map((_, i) => (i + 1) as EndingNo)) {
    const { heard } = film(movieOf(n), movieSite(n, world, CUES[n], E), standing(n));
    for (const h of heard) {
      all.set(key(movieOf(n), h), h);
      // Clearly heard is 0.4 of full level or more. Ending 19's figure murmurs from past the light, 8 m from the lens: a
      // fifth of a talk's level, as far-off talk is in play.
      if (h.atEars < (n === 19 ? 0.15 : 0.4)) quiet.push(`${key(movieOf(n), h)} at ${h.atEars.toFixed(3)}`);
    }
    resetFake();
  }
  expect(quiet).toEqual([]);
  // The review's cases (RN-1), each at full level: the stranger's breath outside the south gate (the player at the exit,
  // far across the maze; the hatch that closed on the empty base before SP-4), the sleeper's breath in the burrow
  // (1 km), the two campfires and the east gate's timber and slab.
  for (const k of ['end2 breath', 'end13 breath', 'end6 fire', 'end16 fire', 'end15 timber', 'end15 slab']) expect(all.get(k)?.atEars, k).toBe(1);
  // Her door's murmur, from 3.4 m: half a talk's level, as a talk is heard from there in play. From the heart it was nothing.
  expect(all.get('end20 murmur')!.atEars).toBeCloseTo(0.5, 1);
  expect(all.get('end20 murmur')!.atPlayer).toBeLessThan(0.01);
});

test('a scene filmed by the player sounds as it did from their own ears, or louder', () => {
  const you: Spot = { ...SPAWN, yaw: 0 };
  let placed = 0;
  for (const s of Object.values(SCENES)) {
    if (!s || (MOVIE_IDS as readonly string[]).includes(s.id) || !s.cues.some((c) => c.kind === 'sound' && c.at)) continue;
    // Whatever site the scene names stands 2.5 m in front of the player; its crowd is nobody, and nobody is gone.
    const site = new Proxy<SceneSite>({ crowd: [], gone: [] }, { get: (t, k) => (k in t ? t[k as keyof SceneSite] : ahead(you)) });
    const { heard } = film(s.id, site, you, ahead(you));
    for (const h of heard) {
      placed++;
      expect(h.atEars, key(s.id, h)).toBeGreaterThanOrEqual(h.atPlayer - 1e-9);
    }
    resetFake();
  }
  expect(placed).toBeGreaterThan(20);
});

test('when a scene ends the ears are back on the player, where the scene left them', () => {
  const stood = standing(2);
  const { ears } = film('end2', movieSite(2, world, undefined, E), stood);
  expect(ears()).toMatchObject({ x: stood.x, z: stood.z });
});

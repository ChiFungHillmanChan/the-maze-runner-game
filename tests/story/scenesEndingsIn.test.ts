import { describe, expect, test } from 'vitest';
import { BASE_PROPS, BASE_SOLIDS } from '../../src/core/baseLayout';
import { createWorld } from '../../src/core/world';
import type { NpcId } from '../../src/people/cast';
import { placeSpot, type Spot } from '../../src/people/places';
import type { SceneSite } from '../../src/story/beat';
import { burrowStart } from '../../src/story/burrow';
import { GARDEN_SPOT } from '../../src/story/deep';
import type { OldEndingNo as EndingNo } from '../../src/story/oldMovies';
import { twentyFirstSpot } from '../../src/story/husks';
import type { StorySound } from '../../src/story/ids';
import { MOVIE_CAP, movieOf, movieSite, type MovieId } from '../../src/story/oldMovies';
import { atFace, checkScene, propYawFromScene, resolveAt, sceneFrame, type AnchorCtx, type Scene, type SceneCue, type SceneProbe, type Speaker } from '../../src/story/scene';
import { SCENES } from '../../src/story/scenes';
import { ENDINGS_IN_SCENES } from '../../src/story/scenes/endingsIn';

// The movies of the endings that stay in (stage 10, Task 4): 9 to 19. Each is pinned to the plan's table (its length, its
// lines word for word, its named cues), ends black, and fits the site its ending hands it.

const NOS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19] as const satisfies readonly EndingNo[];
type No = (typeof NOS)[number];
const scene = (n: No): Scene => ENDINGS_IN_SCENES.find((s) => s.id === movieOf(n))!;

const world = createWorld(1);
const S: Spot = { x: 4, z: 4, yaw: 0 };
/** The sample site each ending's cue hands its movie. */
const CUES: Partial<Record<No, SceneSite>> = {
  10: { site: S },
  11: { site: S },
  13: { site: S, burrow: burrowStart() },
  14: { site: S, garden: GARDEN_SPOT },
  17: { site: S, crowd: ['tove'] },
  19: { site: S },
};
const siteOf = (n: No): SceneSite => movieSite(n, world, CUES[n] ?? {});
/** You stand 3 m from the site, facing it. */
const PLAYER: Spot = { x: 4, z: 7, yaw: 0 };
const A = (n: No, site: SceneSite = siteOf(n)): AnchorCtx => ({ player: PLAYER, npc: () => PLAYER, place: (p, slot) => placeSpot(p, slot), site });

type Line = [t: number, who: Speaker, text: string];
interface Row {
  length: number;
  lines: Line[];
  /** The sounds, by time. */
  sounds: [t: number, id: StorySound][];
  /** The last fade: to black at `t`, over `over`. */
  fade: [t: number, over: number];
  /** The other cues the table names. */
  cues?: Partial<SceneCue>[];
}

const TABLE: Record<No, Row> = {
  9: {
    length: 14,
    lines: [[2, 'rook', 'We ask the maze to take what we know of them.'], [6, 'rook', 'It always listens.']],
    sounds: [[0, 'fire'], [7, 'blaze']],
    fade: [12, 2],
  },
  10: {
    length: 11,
    lines: [[4, 'juno', 'A touch, and a name goes. Then the next one.']],
    sounds: [[1.5, 'flash']],
    fade: [9, 2],
    cues: [{ t: 1.5, kind: 'flash', over: 0.8 }],
  },
  11: {
    length: 14,
    lines: [
      [3.5, 'you', 'A bicycle shop by the river. My name over the door.'],
      [8, 'you', 'I was riding home in the rain, and the road turned the wrong way.'],
    ],
    sounds: [],
    fade: [12, 2],
    cues: [{ t: 2, kind: 'flash', over: 1 }],
  },
  12: {
    length: 15,
    lines: [
      [1, 'hollis', 'A cleaning rag. Twenty brass ends. My initials in the cloth.'],
      [5.5, 'hollis', 'The gun in that box. I carried it in. A long time ago.'],
      [10, 'hollis', "I came in to bring someone home. I can't remember who."],
    ],
    sounds: [],
    fade: [13.5, 1.5],
  },
  13: {
    length: 13,
    lines: [[2, 'you', 'It went into the ground. Into the roots.'], [8, 'you', "They're grown here."]],
    sounds: [[1, 'hatch'], [7, 'breath']],
    fade: [11, 2],
    cues: [
      { t: 4.5, kind: 'fade', to: 1, over: 1 },
      { t: 5.5, kind: 'prop', id: 'burrow', state: 'on' },
      { t: 5.5, kind: 'prop', id: 'sleeper', state: 'asleep' },
      { t: 5.6, kind: 'fade', to: 0, over: 1 },
    ],
  },
  14: {
    length: 18,
    lines: [[9.5, 'you', "It's a garden. The whole maze is somebody's garden."]],
    sounds: [],
    fade: [16, 2],
    cues: [
      { t: 6, kind: 'fade', to: 1, over: 1 },
      { t: 7.5, kind: 'prop', id: 'garden', state: 'on' },
      { t: 7.6, kind: 'fade', to: 0, over: 1.5 },
    ],
  },
  15: {
    length: 14,
    lines: [[4, 'cass', "The walls. They're coming in."], [8, 'cass', 'It hurts. Whatever we burnt, it felt it.']],
    sounds: [[2, 'timber'], [5, 'slab']],
    fade: [12, 2],
    cues: [
      { t: 0, kind: 'lights', level: 0.5, over: 0.5 },
      { t: 0, kind: 'prop', id: 'roots', state: 'grown' },
    ],
  },
  16: {
    length: 13,
    lines: [[2, 'sol', "There. Doesn't that feel lighter?"], [6.5, 'you', 'Lighter. What was I carrying?']],
    sounds: [[0, 'fire']],
    fade: [11, 2],
  },
  17: {
    length: 13,
    lines: [[2, { crowd: 0 }, 'Is this still the Fernmouth road?'], [6.5, 'you', 'Fernmouth. I know that name.']],
    sounds: [[0.5, 'breath']],
    fade: [11, 2],
  },
  18: {
    length: 14,
    lines: [
      [2, 'oren', 'Three nights out there, and it let you walk back.'],
      [7, 'oren', "It isn't hunting you. It wants you to stay. It asked me the same, once."],
    ],
    sounds: [[0.5, 'bell']],
    fade: [12, 2],
  },
  19: {
    length: 16,
    lines: [
      [1.5, 'dace', 'Twenty-one. I counted it twice.'],
      [6, null, '…I used to sit by this fire.'],
      [10, 'sol', 'Who is that? Why does it know me?'],
    ],
    sounds: [[5.5, 'murmur']],
    fade: [14, 2],
    cues: [{ t: 0, kind: 'prop', id: 'husk21', state: 'standing' }],
  },
};

describe('the table', () => {
  test('eleven movies, in ending order, each registered under its id', () => {
    expect(ENDINGS_IN_SCENES.map((s) => s.id)).toEqual(NOS.map(movieOf));
    for (const n of NOS) expect(SCENES[movieOf(n)], movieOf(n)).toBe(scene(n));
  });

  test.each(NOS)('end%i: its length, its lines word for word and its cues', (n) => {
    const s = scene(n), row = TABLE[n];
    expect(s.length).toBe(row.length);
    expect(s.length).toBeLessThanOrEqual(MOVIE_CAP[s.id as MovieId]);
    expect(s.letterbox).toBe(true);
    expect(s.cues.some((c) => c.kind === 'card')).toBe(false); // no narrator
    expect(s.lines.map((l): Line => [l.t, l.who, l.text])).toEqual(row.lines);
    expect(s.cues.flatMap((c) => (c.kind === 'sound' ? [[c.t, c.id]] : []))).toEqual(row.sounds);
    for (const c of row.cues ?? []) expect(s.cues, JSON.stringify(c)).toContainEqual(expect.objectContaining(c));
    expect(s.cues.some((c) => c.kind === 'sound' && c.id === 'shot')).toBe(false);
  });

  test('each ends on a fade to black that is over by its length', () => {
    for (const n of NOS) {
      const s = scene(n), [t, over] = TABLE[n].fade;
      const last = s.cues[s.cues.length - 1];
      expect(last, s.id).toEqual({ t, kind: 'fade', to: 1, over });
      expect(t + over, s.id).toBeLessThanOrEqual(s.length);
      expect(s.cues.filter((c) => c.kind === 'fade').every((c) => c.t <= t), s.id).toBe(true);
      expect(sceneFrame(s, s.length, A(n)).fade, s.id).toBe(1);
    }
  });
});

describe('each fits its site', () => {
  const free = (n: No): SceneProbe => ({ anchors: A(n), blocked: () => false });

  test('checkScene finds no fault with the sample sites', () => {
    for (const n of NOS) expect(checkScene(scene(n), [free(n)]), movieOf(n)).toEqual([]);
  });

  test('the movies filmed at the base stand nobody inside a solid, and never film from inside one', () => {
    const inSolid = (x: number, z: number, clear = 0): boolean =>
      BASE_SOLIDS.some((b) => x >= b.minX - clear && x <= b.maxX + clear && z >= b.minZ - clear && z <= b.maxZ + clear);
    // Each with the cut its base shot starts at: the catch's second shot is Juno's door, and the twenty-first's is filmed at its real spot.
    const shots: [n: No, from: number, site?: SceneSite][] = [[9, 0], [10, 3], [15, 0], [16, 0], [18, 0], [19, 0, { site: twentyFirstSpot() }]];
    for (const [n, from, site] of shots) {
      const s = scene(n), a = A(n, site);
      expect(checkScene(s, [{ anchors: a, blocked: inSolid }]), s.id).toEqual([]);
      for (let t = from; t <= s.length; t += 0.25) {
        const { cam } = sceneFrame(s, t, a);
        expect(inSolid(cam.x, cam.z, 0.3), `${s.id}'s eye at ${t}`).toBe(false);
      }
    }
  });

  test('no line is lost: each is up at its own time, said by who the table names', () => {
    for (const n of NOS) {
      for (const [t, who, text] of TABLE[n].lines) {
        const said = typeof who === 'object' && who !== null ? siteOf(n).crowd![who.crowd] : who;
        expect(sceneFrame(scene(n), t, A(n)).line, `${movieOf(n)} at ${t}`).toEqual({ who: said, text });
      }
    }
  });

  test("the newcomer's movie has the newcomer as its crowd of one, lying at the site", () => {
    const f = sceneFrame(scene(17), 3, A(17));
    expect(f.actors).toEqual([{ who: 'tove', x: S.x, z: S.z, yaw: S.yaw, motion: 'lie' }]);
    expect(f.line?.who).toBe('tove');
  });

  test('end13 shows the burrow and its sleeper only after the black, and end14 the garden', () => {
    const before = sceneFrame(scene(13), 5.4, A(13)), after = sceneFrame(scene(13), 6, A(13));
    expect(before.props).toEqual([]);
    expect(before.fade).toBeCloseTo(0.9, 9);
    const start = burrowStart();
    expect(after.props.find((p) => p.id === 'burrow')).toEqual({ id: 'burrow', state: 'on', x: start.x, z: start.z, yaw: 0 });
    expect(after.props.find((p) => p.id === 'sleeper')).toMatchObject({ state: 'asleep', x: start.x + 1.1, z: start.z - 6 });
    expect(sceneFrame(scene(14), 7.4, A(14)).props).toEqual([]);
    expect(sceneFrame(scene(14), 7.4, A(14)).fade).toBe(1);
    expect(sceneFrame(scene(14), 8, A(14)).props).toEqual([{ id: 'garden', state: 'on', x: GARDEN_SPOT.x, z: GARDEN_SPOT.z, yaw: 0 }]);
  });
});

test('end14 never looks down on the maze: until the cut to the garden, the look is never under the eye', () => {
  const s = scene(14);
  for (let t = 0; t < 7.5; t += 0.05) {
    const { cam } = sceneFrame(s, t, A(14));
    expect(cam.lookY, `at ${t.toFixed(2)}`).toBeGreaterThanOrEqual(cam.y - 0.5);
  }
  // Then straight down on the garden, off the grid, from 42 m.
  const { cam } = sceneFrame(s, 9, A(14));
  expect(cam).toMatchObject({ x: GARDEN_SPOT.x, y: 42, z: GARDEN_SPOT.z, lookY: 0 });
  expect(Math.hypot(cam.lookX - cam.x, cam.lookZ - cam.z)).toBeLessThan(0.02);
});

test("end19's figure stands at the twenty-first's spot, facing the fire as the beat's own does", () => {
  const spot = twentyFirstSpot();
  const figure = sceneFrame(scene(19), 1, A(19, { site: spot })).props.find((p) => p.id === 'husk21')!;
  expect(figure.x).toBeCloseTo(spot.x, 9);
  expect(figure.z).toBeCloseTo(spot.z, 9);
  // The beat hands the figure its spot's own yaw; a scene's prop yaw is turned about, and the cue's turn undoes it.
  expect(Math.sin(figure.yaw)).toBeCloseTo(Math.sin(spot.yaw), 9);
  expect(Math.cos(figure.yaw)).toBeCloseTo(Math.cos(spot.yaw), 9);
  expect(propYawFromScene(spot.yaw)).not.toBeCloseTo(spot.yaw, 3);
});

test('the fire the movies film is the campfire, and the east gate is looked at from inside it', () => {
  const fire = BASE_PROPS.find((p) => p.id === 'campfire')!;
  const sound = scene(9).cues.find((c) => c.kind === 'sound' && c.id === 'fire') as Extract<SceneCue, { kind: 'sound' }>;
  const at = resolveAt(sound.at!, A(9));
  expect(at.x).toBeCloseTo(fire.x, 6);
  expect(at.z).toBeCloseTo(fire.z, 6);
  const roots = sceneFrame(scene(15), 1, A(15)).props.find((p) => p.id === 'roots')!;
  const cam = sceneFrame(scene(15), 1, A(15)).cam;
  const gate = placeSpot('gateE', 0);
  expect(roots.x).toBeCloseTo(gate.x + 2, 6); // on the opening's line, 2 m out from the gate's spots
  expect(roots.z).toBeCloseTo(0, 6);
  expect(cam.x).toBeLessThan(roots.x - 3);
});

// A2: whoever the stolen gun's line shot is in no later scene of that run. Ending 9's movie is filmed at the fire Mara
// and Ivo sit at, and a line that ends caught after a shot names the shot on its ending's site (`gone`).
describe("ending 9's fire, after the stolen gun's line", () => {
  const s = scene(9);
  const at = (gone?: readonly NpcId[]): AnchorCtx => A(9, movieSite(9, world, gone ? { gone } : {}));
  const cast = (a: AnchorCtx, t = 0) => sceneFrame(s, t, a).actors.map((x) => x.who);

  test('caught with nobody shot, all three sit at it', () => {
    expect(cast(at())).toEqual(['rook', 'mara', 'ivo']);
  });

  test('whoever was shot is in no frame of it, and Rook still says it', () => {
    for (const [gone, left] of [[['ivo'], ['rook', 'mara']], [['ivo', 'mara'], ['rook']]] as [NpcId[], NpcId[]][]) {
      const a = at(gone);
      for (let t = 0; t <= s.length; t += 0.5) expect(cast(a, t), `${gone} at ${t}`).toEqual(left);
      expect(s.lines.map((l) => sceneFrame(s, l.t + 0.1, a).line)).toEqual(s.lines.map((l) => ({ who: 'rook', text: l.text })));
    }
  });

  // NF-9: the scene's last shot is Mara turning away. With her shot it held on her empty seat from 8.5 s to the end.
  test('with Mara shot the camera never turns to her empty seat: it stays on Rook to the black; with her there it turns to her as ever (NF-9)', () => {
    const whole = at(), noIvo = at(['ivo']), noMara = at(['ivo', 'mara']);
    const faceAt = (slot: number, a: AnchorCtx) => {
      const f = resolveAt(atFace({ ref: { place: 'campfire', slot } }), a);
      return [f.x, f.y, f.z];
    };
    const looks = (t: number, a: AnchorCtx) => {
      const { lookX, lookY, lookZ } = sceneFrame(s, t, a).cam;
      return [lookX, lookY, lookZ];
    };
    // Every frame of it looks at Rook, the one who is there.
    for (let t = 0; t <= s.length; t += 0.25) {
      looks(t, noMara).forEach((v, i) => expect(v, `at ${t}`).toBeCloseTo(faceAt(0, noMara)[i], 6));
    }
    // The shot on him is the scene's own, frame for frame, up to its last key on him; from there it holds to the end.
    for (const t of [0, 2, 4, 5.5]) expect(sceneFrame(s, t, noMara).cam).toEqual(sceneFrame(s, t, whole).cam);
    for (const t of [6, 8.5, 9, 12, 14]) expect(sceneFrame(s, t, noMara).cam, `at ${t}`).toEqual(sceneFrame(s, 5.5, whole).cam);
    // And it still ends black, on its two lines.
    expect(sceneFrame(s, s.length, noMara).fade).toBe(1);
    // With Mara at the fire (nobody shot, or Ivo alone) the last shot is hers, as it was.
    for (const a of [whole, noIvo]) {
      for (const t of [8.5, 11, 14]) looks(t, a).forEach((v, i) => expect(v, `at ${t}`).toBeCloseTo(faceAt(1, a)[i], 6));
      expect(sceneFrame(s, 14, a).cam).not.toEqual(sceneFrame(s, 5.5, a).cam);
    }
  });
});

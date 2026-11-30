import { describe, expect, test } from 'vitest';
import { BASE_SOLIDS } from '../../src/core/baseLayout';
import { edgeBox } from '../../src/core/wallBoxes';
import { createWorld } from '../../src/core/world';
import { placeSpot, type Spot } from '../../src/people/places';
import type { Ending, SceneSite } from '../../src/story/beat';
import { burrowBoxes, burrowStart, heartSpot } from '../../src/story/burrow';
import type { EndingNo } from '../../src/story/endings';
import { STAND } from '../../src/story/exitStand';
import { MEMORY_PEOPLE } from '../../src/story/ids';
import { MOVIE_CAP, movieOf, movieSite } from '../../src/story/movies';
import { checkScene, resolveAt, sceneFrame, type AnchorCtx, type Scene, type SceneCue, type SceneProbe, type Speaker } from '../../src/story/scene';
import { SCENES } from '../../src/story/scenes';
import { ENDINGS_OUT_SCENES } from '../../src/story/scenes/endingsOut';

// The movies out (stage 10, Task 3): endings 1 to 8, and 20. The lines and the cues are pinned to the plan's table, and
// each scene is checked against the site its ending hands it (story/movies movieSite) in the world of seed 1.

const NOS = [1, 2, 3, 4, 5, 6, 7, 8, 20] as const satisfies readonly EndingNo[];
type No = (typeof NOS)[number];
const scene = (n: No): Scene => SCENES[movieOf(n)]!;

// --- The sample sites ---------------------------------------------------------------------------------------------------

const world = createWorld(1);
/** Five walked out and two stayed. */
const E: Ending = { out: ['rook', 'mara', 'ivo', 'cass', 'hollis'], stayed: ['oren', 'pell'], lost: [] };
/** What the burrow's beat hands the movies filmed below. */
const BELOW: SceneSite = { heart: heartSpot(), burrow: burrowStart() };
const siteOf = (n: No): SceneSite => movieSite(n, world, n === 7 || n === 20 ? BELOW : undefined, E);

/** The anchors of ending `n`'s sample site. A movie out is never filmed from the player's spot or a person's: either throws. */
const anchorsOf = (n: No, site: SceneSite = siteOf(n)): AnchorCtx => ({
  get player(): Spot {
    throw new Error("the movie reads the player's spot");
  },
  npc: (id) => {
    throw new Error(`the movie reads ${id}'s spot`);
  },
  place: (p, slot) => placeSpot(p, slot),
  site,
});
const A = new Map(NOS.map((n) => [n, anchorsOf(n)]));
const probeOf = (n: No): SceneProbe => ({ anchors: A.get(n)!, blocked: () => false });

// --- The table ----------------------------------------------------------------------------------------------------------

const cueKey = (c: SceneCue): string => {
  switch (c.kind) {
    case 'sound': return `${c.t} sound ${c.id}`;
    case 'fade': return `${c.t} fade ${c.to} over ${c.over}`;
    case 'lights': return `${c.t} lights ${c.level} over ${c.over}`;
    case 'prop': return `${c.t} prop ${c.id} ${c.state}`;
    case 'flash': return `${c.t} flash over ${c.over}`;
    case 'card': return `${c.t} card`;
  }
};

interface Row {
  length: number;
  lines: [number, Speaker, string][];
  cues: string[];
}

const TABLE: Record<No, Row> = {
  1: {
    length: 14,
    lines: [[3, { crowd: 0 }, 'All of us. Every one.'], [8, 'you', 'Grass. Wind. A road somewhere past the hill.']],
    cues: ['0 prop beyond on', '1 sound crowd', '12 fade 1 over 2'],
  },
  2: {
    length: 15,
    lines: [[2, { crowd: 0 }, "Keep walking. Don't look back."], [9.5, null, 'Hello? Is anyone up there?']],
    cues: ['0 prop beyond on', '7.5 sound hatch', '13 fade 1 over 2'],
  },
  3: {
    length: 14,
    lines: [[2, { crowd: 0 }, 'Whoever built these huts stayed too, once.'], [8, 'you', 'Then we stay. All of us.']],
    cues: ['0 sound doorOpen', '12 fade 1 over 2'],
  },
  4: {
    length: 15,
    lines: [[3, 'hollis', 'I did this once. Stayed, so the rest could go.'], [7, 'hollis', 'Keep the fire lit. Someone always comes.']],
    cues: ['0 prop beyond on', '13 fade 1 over 2'],
  },
  5: {
    length: 16,
    lines: [[3, 'you', "The road's paved. There are lights where there was a field."], [8, 'you', 'How long was I in there?']],
    cues: ['0 prop beyond on', '14 fade 1 over 2'],
  },
  6: {
    length: 16,
    lines: [
      [1.5, 'hollis', 'The first of us ended this way too. One by one, and then quiet.'],
      [5, 'hollis', 'And the maze never leaves a place empty.'],
      [9.5, null, 'Hello? The road was right here a minute ago.'],
      [12, null, 'Is somebody in there?'],
    ],
    cues: [
      '0 fade 1 over 0', '0.5 fade 0 over 1.5', '0.5 sound fire', '7.5 prop beyond on', '7.5 lights 0.6 over 1', '13 sound doorOpen',
      '14 fade 1 over 2',
    ],
  },
  7: {
    length: 18,
    lines: [
      [1.5, null, '"Come and find me!"'],
      [6, 'you', "It's gone quiet. All of it."],
      [11, 'rook', '…Who are you?'],
      [13.5, 'mara', "I don't know. I don't know anyone."],
    ],
    // The burrow is drawn for the heart's shot (the plan's `burrow` anchor), as ending 13's movie draws it.
    cues: ['0 prop burrow on', '0 prop heart alive', '4 sound shot', '4.2 prop heart dead', '4.5 lights 0.3 over 3', '16 fade 1 over 2'],
  },
  8: {
    length: 20,
    lines: [[10, null, 'Have you seen them?']],
    cues: ['0 prop beyond on', '0 prop house lit', '8 prop house door', '8 sound doorOpen', '13 fade 1 over 1.5', '17 sound shot'],
  },
  20: {
    length: 30,
    lines: [
      [1.5, 'hollis', 'Come and find me. That was always the game.'],
      [5, 'hollis', "I'm here. I'm sorry it took so long."],
      [12.5, 'hollis', 'I brought them back to you.'],
      [16, null, '…There you are.'],
      [22.5, 'you', 'Look. The roots are letting go.'],
    ],
    cues: [
      '0 prop burrow on', '0 prop heart alive', '7 prop heart given', '7 sound glow', '10 prop beyond on', '10 prop house door',
      '16 sound murmur', '27.5 fade 1 over 2.5',
    ],
  },
};

describe('the table', () => {
  test('nine movies, in ending order, each in the scene table', () => {
    expect(ENDINGS_OUT_SCENES.map((s) => s.id)).toEqual(NOS.map(movieOf));
    for (const n of NOS) expect(scene(n), movieOf(n)).toBe(ENDINGS_OUT_SCENES[NOS.indexOf(n)]);
  });

  test.each(NOS)('ending %i: its length, its bars, its lines and its cues', (n) => {
    const s = scene(n), row = TABLE[n];
    expect(s.length).toBe(row.length);
    expect(s.length).toBeLessThanOrEqual(MOVIE_CAP[movieOf(n)]);
    expect(s.letterbox).toBe(true);
    expect(s.lines.map((l) => [l.t, l.who, l.text])).toEqual(row.lines);
    expect(s.cues.map(cueKey)).toEqual(row.cues);
    // Nobody narrates: no card.
    expect(s.cues.some((c) => c.kind === 'card')).toBe(false);
  });

  test("the maker's house stands on the flat landing, wide of the door's axis", () => {
    const at = { ref: 'exit', fwd: 13, right: 12, turn: -Math.PI / 2 };
    const cues = [scene(8), scene(20)].flatMap((s) => s.cues).filter((c) => c.kind === 'prop' && c.id === 'house');
    expect(cues).toHaveLength(3);
    for (const c of cues) expect(c.kind === 'prop' && c.at).toEqual(at);
    // The house is 4 m wide: all of it is on the landing.
    expect(at.fwd + 2).toBeLessThanOrEqual(STAND.landing);
  });
});

// --- The shots fired ----------------------------------------------------------------------------------------------------

const shots = (s: Scene): number[] => s.cues.flatMap((c) => (c.kind === 'sound' && c.id === 'shot' ? [c.t] : []));

describe('what is fired, and what is shown of it', () => {
  test('ending 20 fires nothing, and only 7 and 8 have a shot', () => {
    expect(shots(scene(20))).toEqual([]);
    for (const n of NOS) expect(shots(scene(n)).length, movieOf(n)).toBe(n === 7 || n === 8 ? 1 : 0);
  });

  test("ending 8's one shot comes in the black, after she asks", () => {
    const s = scene(8), at = shots(s)[0];
    expect(sceneFrame(s, at, A.get(8)!).fade).toBe(1);
    expect(sceneFrame(s, at - 1, A.get(8)!).fade).toBe(1);
    const asked = s.lines.find((l) => l.text === 'Have you seen them?')!;
    expect(asked.who).toBeNull();
    expect(at).toBeGreaterThan(asked.t);
    // Her door opens before she speaks.
    expect(sceneFrame(s, asked.t, A.get(8)!).props.find((p) => p.id === 'house')?.state).toBe('door');
  });

  test("ending 7's shot is at the heart, which dies after it; the base is filmed after", () => {
    const s = scene(7), a = A.get(7)!;
    const heart = (t: number) => sceneFrame(s, t, a).props.find((p) => p.id === 'heart');
    expect(heart(0)?.state).toBe('alive');
    expect(heart(shots(s)[0])?.state).toBe('alive');
    expect(heart(s.length)?.state).toBe('dead');
    expect(heart(0)).toMatchObject({ x: BELOW.heart!.x, z: BELOW.heart!.z });
    expect(s.cast.map((c) => c.who)).toEqual(['rook', 'mara']);
  });
});

// --- Ending 6 (Review Focus 1; spec 10.6) ---------------------------------------------------------------------------------

describe('ending 6 is never shown', () => {
  const s = scene(6), a = A.get(6)!;

  test('it opens black, and lifts the black only on its own first frames', () => {
    expect(sceneFrame(s, 0, a).fade).toBe(1);
    expect(sceneFrame(s, 0.5, a).fade).toBe(1);
    expect(sceneFrame(s, 2, a).fade).toBe(0);
  });

  test('it has no shot, no line of yours, and only Hollis in it', () => {
    expect(shots(s)).toEqual([]);
    expect(s.lines.some((l) => l.who === 'you')).toBe(false);
    expect(s.cast.map((c) => c.who)).toEqual(['hollis']);
    expect(s.crowd).toBeUndefined();
    // Hollis tells how the first people ended; then a stranger, heard and not seen, at the door.
    expect(s.lines.map((l) => l.who)).toEqual(['hollis', 'hollis', null, null]);
    for (let t = 0; t <= s.length; t += 0.5) expect(sceneFrame(s, t, a).actors.map((x) => x.who), `at ${t} s`).toEqual(['hollis']);
  });

  test("nothing in it is placed from the player's spot", () => {
    const refs = [
      ...s.camera.flatMap((k) => [k.eye.ref, k.look.ref]),
      ...s.marks.flatMap((m) => [m.to?.ref, m.face?.ref]),
      ...s.cast.map((c) => c.at.ref),
      ...s.cues.flatMap((c) => (c.kind === 'sound' || c.kind === 'prop' ? [c.at?.ref] : [])),
    ];
    expect(refs).not.toContain('player');
    expect(s.endAt).toBeUndefined();
  });
});

// --- Every movie ----------------------------------------------------------------------------------------------------------

describe('every movie out', () => {
  test.each(NOS)('ending %i ends in black: its last fade is to 1, and over by its length', (n) => {
    const s = scene(n);
    const fades = s.cues.filter((c) => c.kind === 'fade').sort((p, q) => p.t - q.t);
    const last = fades[fades.length - 1];
    expect(last.kind === 'fade' && last.to).toBe(1);
    expect(last.kind === 'fade' && last.t + last.over).toBeLessThanOrEqual(s.length);
    expect(sceneFrame(s, s.length, A.get(n)!).fade).toBe(1);
  });

  test.each(NOS)("ending %i fits its ending's own site: checkScene finds nothing", (n) => {
    expect(checkScene(scene(n), [probeOf(n)])).toEqual([]);
  });

  test('with everyone in it, nobody stands in a wall, a solid or the burrow\'s rock: seeds 1 to 5', () => {
    const inside = (b: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
    const all = MEMORY_PEOPLE.filter((id) => id !== 'hollis');
    for (const seed of [1, 2, 3, 4, 5]) {
      const w = createWorld(seed);
      const walls = Array.from(w.fixed).flatMap((on, e) => (on ? [edgeBox(e)] : []));
      const blocked = (x: number, z: number): boolean =>
        BASE_SOLIDS.some((b) => inside(b, x, z)) || walls.some((b) => inside(b, x, z)) || burrowBoxes(x, z).some((b) => inside(b, x, z));
      for (const n of NOS) {
        // Ending 3: all of them stay. The others: all of them walk.
        const roll: Ending = n === 3 ? { out: [], stayed: [...all, 'hollis'], lost: [] } : { out: [...all, 'hollis'], stayed: [], lost: [] };
        const site = movieSite(n, w, n === 7 || n === 20 ? BELOW : undefined, roll);
        expect(checkScene(scene(n), [{ anchors: anchorsOf(n, site), blocked }]), `seed ${seed}, ${movieOf(n)}`).toEqual([]);
      }
    }
  });

  test.each(NOS)('ending %i loses no line: each is up at its time, said by who is there', (n) => {
    const s = scene(n), a = A.get(n)!;
    for (const l of s.lines) {
      const who = typeof l.who === 'object' && l.who !== null ? a.site.crowd![l.who.crowd] : l.who;
      expect(sceneFrame(s, l.t, a).line, l.text).toEqual({ who, text: l.text });
    }
    expect(sceneFrame(s, s.length, a).line).toBeNull();
  });

  test('a crowd line falls to Rook when he walked (1), and to whoever leads those who stayed (3)', () => {
    expect(sceneFrame(scene(1), 3, A.get(1)!).line?.who).toBe('rook');
    expect(sceneFrame(scene(3), 2, A.get(3)!).line?.who).toBe('oren');
    // Ending 4's reveal is Hollis's, and he is cast, not one of the crowd that walks past him.
    expect(A.get(4)!.site.crowd).not.toContain('hollis');
    expect(sceneFrame(scene(4), 3, A.get(4)!).actors.filter((x) => x.who === 'hollis')).toHaveLength(1);
  });
});

// --- Ending 20 ------------------------------------------------------------------------------------------------------------

describe('giving it back', () => {
  const s = scene(20), a = A.get(20)!;
  const hollis = (t: number) => sceneFrame(s, t, a).actors.find((x) => x.who === 'hollis')!;
  const far = (p: { x: number; z: number }, q: { x: number; z: number }) => Math.hypot(p.x - q.x, p.z - q.z);

  test('Hollis is at the heart while it is filmed, and before her door after the cut', () => {
    const cut = s.camera.find((k) => k.cut)!.t;
    for (const t of [0, 5, cut - 0.1]) expect(far(hollis(t), BELOW.heart!), `at ${t} s`).toBeLessThan(2);
    const house = resolveAt({ ref: 'exit', fwd: 13, right: 12 }, a);
    for (const t of [cut + 0.1, 13, 20, s.length]) expect(far(hollis(t), house), `at ${t} s`).toBeLessThan(6);
    // He has walked up and stands still for his line there: 0.7 m before her door, which is 0.8 m out from the house's middle.
    expect(hollis(12.5).motion).toBe('idle');
    expect(far(hollis(12.5), resolveAt({ ref: 'exit', fwd: 12.5, right: 10.5 }, a))).toBeLessThan(0.01);
    // And he is never between the door and the camera: he stands well to one side of that line.
    const cam = sceneFrame(s, 15, a).cam, h = hollis(15);
    const along = Math.hypot(cam.lookX - cam.x, cam.lookZ - cam.z);
    const aside = Math.abs((h.x - cam.x) * (cam.lookZ - cam.z) - (h.z - cam.z) * (cam.lookX - cam.x)) / along;
    expect(aside).toBeGreaterThan(0.6);
  });

  test('the light is given, not shot, and then everyone walks out', () => {
    const heart = (t: number) => sceneFrame(s, t, a).props.find((p) => p.id === 'heart')?.state;
    expect(heart(0)).toBe('alive');
    expect(heart(7)).toBe('given');
    expect(heart(s.length)).toBe('given');
    expect(a.site.crowd).toHaveLength(18);
    const walking = (t: number) => sceneFrame(s, t, a).actors.filter((x) => x.who !== 'hollis' && x.motion === 'walk').length;
    expect(walking(19)).toBe(0);
    expect(walking(22)).toBe(18);
  });
});

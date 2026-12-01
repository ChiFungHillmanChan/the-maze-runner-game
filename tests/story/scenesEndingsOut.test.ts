import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_SOLIDS } from '../../src/core/baseLayout';
import { edgeBox } from '../../src/core/wallBoxes';
import { createWorld } from '../../src/core/world';
import { placeSpot, type Spot } from '../../src/people/places';
import { DEEP_LOOKS } from '../../src/render/deepProps';
import { EXIT_DOOR, mergeParts } from '../../src/render/props';
import type { Ending, SceneSite } from '../../src/story/beat';
import { burrowBoxes, burrowStart, heartSpot } from '../../src/story/burrow';
import type { OldEndingNo as EndingNo } from '../../src/story/oldMovies';
import { STAND, standLayout } from '../../src/story/exitStand';
import { MEMORY_PEOPLE } from '../../src/story/ids';
import { MOVIE_CAP, movieOf, movieSite } from '../../src/story/oldMovies';
import {
  checkScene, resolveAt, sceneFrame, type AnchorCtx, type Scene, type SceneCue, type SceneFrame, type SceneProbe, type Speaker,
} from '../../src/story/scene';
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
    case 'dev': return `${c.t} dev ${c.id}`;
    case 'screen': return `${c.t} screen ${c.id} ${c.state}`;
    case 'fx': return `${c.t} fx ${c.fx} ${c.state}`;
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
    lines: [[2, { crowd: 0 }, "Keep walking. Don't look back."], [9.5, null, 'Hello? I only stepped off the path for a minute.']],
    cues: ['0 prop beyond on', '7 sound breath', '13 fade 1 over 2'],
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
      [13.5, 'pell', "I don't know. I don't know anyone."],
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
    // Never Mara or Ivo (A2): both were in your way with the gun, and were shot, before anyone could reach the heart.
    expect(s.cast.map((c) => c.who)).toEqual(['rook', 'pell']);
    for (const l of s.lines) expect(['mara', 'ivo']).not.toContain(l.who);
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

// --- Nobody comes up a shaft (spec 5.2: "There is no cage.") ----------------------------------------------------------------

/** Every place a scene is filmed from, stands someone at, or sounds or shows something at. */
function refsOf(s: Scene): unknown[] {
  const ats = [
    ...s.camera.flatMap((k) => [k.eye, k.look]),
    ...s.cast.map((c) => c.at),
    ...s.marks.flatMap((m) => [m.to, m.face]),
    ...(s.crowd ? [s.crowd.at, s.crowd.to] : []),
    ...s.cues.map((c) => ('at' in c ? c.at : undefined)),
  ];
  return ats.flatMap((at) => (at ? [at.ref] : []));
}
const usesPlace = (s: Scene, place: string): boolean =>
  refsOf(s).some((ref) => ref === place || (typeof ref === 'object' && ref !== null && 'place' in ref && ref.place === place));

describe('the stranger who takes your place (ending 2)', () => {
  const s = scene(2), a = A.get(2)!;

  test('wakes outside a gate of the base: no hatch, no lift, and not the place the old arrivals came up at', () => {
    expect(usesPlace(s, 'cage')).toBe(false);
    expect(s.cues.filter((c) => c.kind === 'sound').map((c) => c.id)).not.toEqual(expect.arrayContaining(['hatch']));
    expect(s.cues.filter((c) => c.kind === 'sound').map((c) => c.id)).not.toEqual(expect.arrayContaining(['cageLift']));
    expect(s.cues.filter((c) => c.kind === 'prop').map((c) => c.id)).toEqual(['beyond']);
    expect(s.lines.map((l) => l.text).join(' ')).not.toMatch(/up there|hatch|shaft|lift|cage/i);
  });

  test('the last shot is from the maze cell outside the south gate, low and then up, looking at the gate', () => {
    const cut = s.camera.findIndex((k) => k.cut);
    expect(s.camera[cut].t).toBe(6);
    const gate = placeSpot('gateS', 0), out = placeSpot('outS', 0);
    // The gate's opening: GATE_IN m on from its inside spots, on the way through between them.
    const mid = (p: Spot, q: Spot) => ({ x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 });
    const inside = mid(gate, placeSpot('gateS', 1)), cell = mid(out, placeSpot('outS', 1));
    const along = (p: { x: number; z: number }) => (p.x - inside.x) * Math.sin(gate.yaw) - (p.z - inside.z) * Math.cos(gate.yaw) - 2;
    expect(along(cell)).toBeCloseTo(2); // the cell outside is 4 m deep: its middle is 2 m past the opening
    const keys = s.camera.slice(cut);
    for (const k of keys) {
      const eye = resolveAt(k.eye, a), look = resolveAt(k.look, a);
      expect(along(eye), `the eye at ${k.t}`).toBeGreaterThan(0.5);
      expect(along(eye), `the eye at ${k.t}`).toBeLessThan(3.5);
      expect(along(look), `the look at ${k.t}`).toBeLessThanOrEqual(0.5);
    }
    // They wake on the ground and get up.
    expect(resolveAt(keys[0].eye, a).y).toBeLessThan(0.8);
    expect(resolveAt(keys[keys.length - 1].eye, a).y).toBeGreaterThan(1.4);
  });

  test('the stranger is only heard, after the cut, in the manner of ending 6 and in words of their own', () => {
    const line = s.lines.find((l) => l.who === null)!;
    expect(line.t).toBeGreaterThan(6);
    expect(line.text).toMatch(/^Hello\?/);
    expect(scene(6).lines.map((l) => l.text)).not.toContain(line.text);
    expect(s.cast).toEqual([]);
  });

  test('with nobody in the column it still plays: the open door with no one walking and no line, then the stranger', () => {
    const alone = anchorsOf(2, movieSite(2, world, undefined, { out: [], stayed: [], lost: ['rook'] }));
    expect(checkScene(s, [{ anchors: alone, blocked: () => false }]).filter((m) => !m.includes('crowd member 0'))).toEqual([]);
    expect(sceneFrame(s, 2, alone).line).toBeNull();
    expect(sceneFrame(s, 2, alone).actors).toEqual([]);
    expect(sceneFrame(s, 9.5, alone).line).toEqual({ who: null, text: 'Hello? I only stepped off the path for a minute.' });
  });
});

describe('no ending movie brings anyone up the shaft', () => {
  const MOVIES = Object.values(SCENES).filter((x): x is Scene => x !== undefined && /^end\d+$/.test(x.id));

  test('all twenty are here', () => {
    expect(MOVIES).toHaveLength(20);
  });

  test.each(MOVIES.map((m) => [m.id, m] as const))('%s: not the place of the old arrivals, nor its shaft, its car or its lift', (_id, m) => {
    expect(usesPlace(m, 'cage')).toBe(false);
    const props = m.cues.filter((c) => c.kind === 'prop').map((c) => c.id);
    expect(props).not.toEqual(expect.arrayContaining(['cage']));
    expect(props).not.toEqual(expect.arrayContaining(['shaft']));
    expect(m.cues.filter((c) => c.kind === 'sound').map((c) => c.id)).not.toEqual(expect.arrayContaining(['cageLift']));
  });
});

// --- The maker in her door ------------------------------------------------------------------------------------------------

describe("the maker's door, as the house is built (render/deepProps)", () => {
  // The house with its door open, stood where a movie's own cue stands it.
  const geo = mergeParts(DEEP_LOOKS.house.door.parts());
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  // Her figure in it: the darkest points on its front, as the house's own test finds her.
  const pos = geo.getAttribute('position'), col = geo.getAttribute('color');
  const frontZ = new THREE.Box3().setFromBufferAttribute(mergeParts(DEEP_LOOKS.house.lit.parts()).getAttribute('position') as THREE.BufferAttribute).min.z;
  const figure = new THREE.Box3(), v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    if (col.getX(i) + col.getY(i) + col.getZ(i) < 0.04 && v.z < frontZ + 0.5) figure.expandByPoint(v);
  }
  const mid = figure.getCenter(new THREE.Vector3());
  /** Her head, her chest and her skirt, in the house's own frame. */
  const PARTS = [figure.max.y - 0.12, 1.3, 0.6].map((y) => new THREE.Vector3(mid.x, y, mid.z));
  const ray = new THREE.Raycaster();

  /** At `t` of ending `n`'s movie: the house placed, and from the camera's eye, what each line of sight to her meets first. */
  function sight(n: 8 | 20, t: number) {
    const f = sceneFrame(scene(n), t, A.get(n)!);
    const view = f.props.find((p) => p.id === 'house')!;
    mesh.position.set(view.x, 0, view.z);
    mesh.rotation.y = view.yaw;
    mesh.updateMatrixWorld(true);
    const eye = new THREE.Vector3(f.cam.x, f.cam.y, f.cam.z);
    const her = mesh.localToWorld(mid.clone());
    const met = PARTS.map((p) => {
      const to = mesh.localToWorld(p.clone());
      ray.set(eye, to.clone().sub(eye).normalize());
      return mesh.worldToLocal(ray.intersectObject(mesh)[0].point.clone());
    });
    return { f, view, eye, her, met };
  }

  test('she is found: a figure a person tall, in the front of the house', () => {
    expect(figure.isEmpty()).toBe(false);
    expect(figure.max.y - figure.min.y).toBeGreaterThan(1.5);
    expect(figure.max.z).toBeLessThan(frontZ + 0.5);
  });

  test.each([[8, 8], [8, 10], [8, 13], [20, 10], [20, 12.5], [20, 16], [20, 19.9]] as const)(
    'ending %i at %f s: the camera looks at her, and nothing of the house is before her: not the open leaf',
    (n, t) => {
      const { f, view, her, met } = sight(n, t);
      expect(view.state).toBe('door');
      expect(Math.hypot(f.cam.lookX - her.x, f.cam.lookZ - her.z)).toBeLessThan(0.15);
      const hers = figure.clone().expandByScalar(0.03);
      for (const p of met) expect(hers.containsPoint(p), `the line of sight meets (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}) first`).toBe(true);
    },
  );

  test('ending 20: Hollis stops within a metre of her, clear of her step, and never stands between her and the camera', () => {
    const s = scene(20), a = A.get(20)!;
    const stop = resolveAt(s.marks[s.marks.length - 1].to!, a);
    for (const t of [12.5, 16, 19.9]) {
      const { f, eye, her } = sight(20, t);
      const h = f.actors.find((x) => x.who === 'hollis')!;
      expect(Math.hypot(h.x - stop.x, h.z - stop.z), `at ${t} s`).toBeLessThan(0.01);
      expect(Math.hypot(h.x - her.x, h.z - her.z), `at ${t} s`).toBeGreaterThan(0.6);
      expect(Math.hypot(h.x - her.x, h.z - her.z), `at ${t} s`).toBeLessThan(1);
      // He faces her.
      expect(Math.cos(h.yaw - Math.atan2(her.x - h.x, -(her.z - h.z))), `at ${t} s`).toBeGreaterThan(0.99);
      // On the ground plan, he is more than his own half-width and hers to one side of the line from the eye to her.
      const along = Math.hypot(her.x - eye.x, her.z - eye.z);
      const aside = Math.abs((h.x - eye.x) * (her.z - eye.z) - (h.z - eye.z) * (her.x - eye.x)) / along;
      expect(aside, `at ${t} s`).toBeGreaterThan(0.5);
    }
  });

  // BG-6: he stood 0.54 m off the line from the eye to her middle, and nearer the eye than she is, so his arm lay over
  // hers. Her figure is 0.58 m wide: it is the lines to her edges that he has to stand clear of.
  test("ending 20: every line from the eye to her figure passes Hollis by his half-width and a hand's breadth more, so she is seen whole (BG-6)", () => {
    const s = scene(20);
    const cuts = s.camera.filter((k) => k.cut).map((k) => k.t);
    expect(cuts).toHaveLength(2);
    // The house's shot, from when he is put by it (his mark at the cut is too fast to see) until everyone walks out.
    for (let t = cuts[0] + 0.5; t < cuts[1]; t += 0.25) {
      const { f, eye } = sight(20, t);
      const h = f.actors.find((x) => x.who === 'hollis')!;
      for (const x of [figure.min.x, figure.max.x]) {
        for (const z of [figure.min.z, figure.max.z]) {
          // A corner of her figure on the ground plan, and how far to one side of the line to it he stands.
          const c = mesh.localToWorld(new THREE.Vector3(x, 0, z));
          const aside = Math.abs((h.x - eye.x) * (c.z - eye.z) - (h.z - eye.z) * (c.x - eye.x)) / Math.hypot(c.x - eye.x, c.z - eye.z);
          expect(aside, `at ${t} s`).toBeGreaterThan(CONFIG.PEOPLE.radius + 0.15);
        }
      }
    }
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
    // He has walked up and stands still for his line there.
    expect(hollis(12.5).motion).toBe('idle');
    expect(far(hollis(12.5), house)).toBeLessThan(3);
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

// --- The walk out (BG-12) -------------------------------------------------------------------------------------------------

// The people who walk out were a block 0.7 m apart each way, set off through the door: bodies through each other, and
// one clump in the last shot of the true ending. They walk a body's width of ground apart, and everyone is in the shot.
describe('the walk out: a body\'s width between any two, and everyone in the shot (BG-12)', () => {
  /** A body's width: twice the room a person keeps (CONFIG.PEOPLE.radius). */
  const BODY = 2 * CONFIG.PEOPLE.radius;
  /**
   * The endings whose people walk out: down the landing in 1 and 20, along the maze's wall in 2, where a Husk may be
   * left standing. With ending 4's, who go along the wall too as you stay.
   */
  const OUT = [1, 2, 20] as const;
  const SPACED = [...OUT, 4] as const;
  /** Everyone walks: nineteen in 1 and 2, and the eighteen who are not Hollis in 4, where he stops, and in 20, where he is at her door. */
  const ALL: Ending = { out: [...MEMORY_PEOPLE.filter((id) => id !== 'hollis'), 'hollis'], stayed: [], lost: [] };
  const full = (n: (typeof SPACED)[number]): AnchorCtx => anchorsOf(n, movieSite(n, world, n === 20 ? BELOW : undefined, ALL));
  const walkers = (f: SceneFrame, a: AnchorCtx) => f.actors.filter((x) => a.site.crowd!.includes(x.who));
  /** How far out of the door's line a point is. */
  const outOf = (p: { x: number; z: number }, a: AnchorCtx): number => {
    const d = resolveAt({ ref: 'exit' }, a);
    return (p.x - d.x) * Math.sin(d.yaw) - (p.z - d.z) * Math.cos(d.yaw);
  };

  const cam = new THREE.PerspectiveCamera();
  /** The frame's camera, on a screen `aspect` wide for its height. */
  function film(f: SceneFrame, aspect: number): THREE.PerspectiveCamera {
    cam.fov = f.cam.fov;
    cam.aspect = aspect;
    cam.position.set(f.cam.x, f.cam.y, f.cam.z);
    cam.lookAt(f.cam.lookX, f.cam.lookY, f.cam.lookZ);
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();
    return cam;
  }
  /** Where a person's feet, head and two sides come in the picture, each in it or not: between the bars, and before the eye. */
  function parts(f: SceneFrame, p: { x: number; z: number }, aspect: number): boolean[] {
    const c = film(f, aspect);
    const side = new THREE.Vector3().setFromMatrixColumn(c.matrixWorld, 0).setY(0).normalize().multiplyScalar(CONFIG.PEOPLE.radius);
    const mid = new THREE.Vector3(p.x, CONFIG.PEOPLE.height / 2, p.z);
    const at = [new THREE.Vector3(p.x, 0, p.z), new THREE.Vector3(p.x, CONFIG.PEOPLE.height, p.z), mid.clone().add(side), mid.clone().sub(side)];
    return at.map((v) => {
      const q = v.project(c);
      return q.z < 1 && Math.abs(q.x) <= 1 && Math.abs(q.y) <= 1 - 2 * CONFIG.SCENES.letterbox;
    });
  }
  const whole = (f: SceneFrame, p: { x: number; z: number }, aspect: number): boolean => parts(f, p, aspect).every(Boolean);
  const WIDE = 16 / 9, SQUARE = 4 / 3;
  /** How far across the door's line a point is, to the right going out. */
  const across = (p: { x: number; z: number }, a: AnchorCtx): number => {
    const d = resolveAt({ ref: 'exit' }, a);
    return (p.x - d.x) * Math.cos(d.yaw) + (p.z - d.z) * Math.sin(d.yaw);
  };
  /**
   * Whether the eye sees a person past the door's wall: the lines from it to their middle and their two sides cross
   * each face of the wall (WALL_T thick, on the door's line) inside the opening. An eye and a person on one side of a
   * face have nothing of it between them.
   */
  function seen(f: SceneFrame, p: { x: number; z: number }, a: AnchorCtx): boolean {
    const d = resolveAt({ ref: 'exit' }, a), r = CONFIG.PEOPLE.radius;
    const sides = [0, r, -r].map((k) => ({ x: p.x + k * Math.cos(d.yaw), z: p.z + k * Math.sin(d.yaw) }));
    return sides.every((q) => [-CONFIG.WALL_T / 2, CONFIG.WALL_T / 2].every((face) => {
      const from = outOf(f.cam, a) - face, to = outOf(q, a) - face;
      if (from * to >= 0) return true;
      const u = from / (from - to);
      return Math.abs(across(f.cam, a) + (across(q, a) - across(f.cam, a)) * u) <= EXIT_DOOR.w / 2;
    }));
  }

  test.each(SPACED)("ending %i: with everyone walking, any two people have a body's width of ground between them, in every frame", (n) => {
    const s = scene(n), a = full(n);
    expect(a.site.crowd!.length).toBeGreaterThanOrEqual(18);
    for (let t = 0; t <= s.length; t += 0.25) {
      const actors = sceneFrame(s, t, a).actors;
      let near = Infinity, pair = '';
      for (let i = 0; i < actors.length; i++) {
        for (let j = i + 1; j < actors.length; j++) {
          const d = Math.hypot(actors[i].x - actors[j].x, actors[i].z - actors[j].z);
          if (d < near) [near, pair] = [d, `${actors[i].who} and ${actors[j].who}`];
        }
      }
      // Centre to centre: a body, and a body's width of ground.
      expect(near, `${pair} at ${t} s`).toBeGreaterThanOrEqual(2 * BODY - 1e-6);
    }
  });

  test.each([[1, 7], [20, 20], [20, 22.5], [20, 23]] as const)(
    'ending %i at %f s, from out on the landing: every one of them is whole in the picture, on a wide screen and on a square one',
    (n, t) => {
      const s = scene(n), a = full(n);
      const f = sceneFrame(s, t, a);
      expect(outOf(f.cam, a)).toBeGreaterThan(8); // the shot from the landing
      for (const aspect of [WIDE, SQUARE]) {
        const cut = walkers(f, a).filter((p) => !whole(f, p, aspect)).map((p) => p.who);
        expect(cut, `on a screen ${aspect.toFixed(2)} wide`).toEqual([]);
      }
    },
  );

  test("ending 1: they are all still in the wide screen's picture as you speak, and all walking", () => {
    const s = scene(1), a = full(1);
    const yours = s.lines.find((l) => l.who === 'you')!;
    const f = sceneFrame(s, yours.t, a);
    expect(walkers(f, a).filter((p) => !whole(f, p, WIDE)).map((p) => p.who)).toEqual([]);
    expect(walkers(f, a).every((p) => p.motion === 'walk')).toBe(true);
  });

  test('ending 1, from behind them inside the door: nobody is at the lens, and they walk as the line of theirs is read', () => {
    const s = scene(1), a = full(1);
    const cut = s.camera.find((k) => k.cut)!.t;
    for (let t = 0; t < cut; t += 0.25) {
      const f = sceneFrame(s, t, a);
      expect(outOf(f.cam, a), `at ${t} s`).toBeLessThan(0);
      const near = Math.min(...walkers(f, a).map((p) => Math.hypot(p.x - f.cam.x, p.z - f.cam.z)));
      expect(near, `at ${t} s`).toBeGreaterThan(3);
    }
    // They have set off before the line's reading time is over.
    const said = s.lines[0];
    const up = Math.max(CONFIG.SCENES.readMin, said.text.length / CONFIG.SCENES.readRate);
    expect(walkers(sceneFrame(s, said.t + up - 0.1, a), a).every((p) => p.motion === 'walk')).toBe(true);
    expect(walkers(sceneFrame(s, cut - 0.1, a), a).every((p) => p.motion === 'walk')).toBe(true);
  });

  // In ending 2 a Husk may be left on the landing, so they go along the maze's wall, and the eye is at the door after them.
  test('ending 2, after them from the doorway: nobody is at the lens, and until the cut every one of them is walking, whole in the picture and seen past the door, on a wide screen and on a square one', () => {
    const s = scene(2), a = full(2);
    const cut = s.camera.find((k) => k.cut)!.t;
    expect(walkers(sceneFrame(s, 0, a), a)).toHaveLength(19);
    for (let t = 0; t < cut; t += 0.25) {
      const f = sceneFrame(s, t, a), they = walkers(f, a);
      // In the door's opening, and then a step out of it.
      expect(outOf(f.cam, a), `at ${t} s`).toBeLessThan(1);
      expect(Math.abs(across(f.cam, a)), `at ${t} s`).toBeLessThan(EXIT_DOOR.w / 2);
      expect(Math.min(...they.map((p) => Math.hypot(p.x - f.cam.x, p.z - f.cam.z))), `at ${t} s`).toBeGreaterThan(3);
      if (t > 0) expect(they.every((p) => p.motion === 'walk'), `at ${t} s`).toBe(true); // they set off with the first frame
      for (const aspect of [WIDE, SQUARE]) {
        expect(they.filter((p) => !whole(f, p, aspect) || !seen(f, p, a)).map((p) => p.who), `at ${t} s, on a screen ${aspect.toFixed(2)} wide`).toEqual([]);
      }
    }
  });

  // Ending 4's were a block 0.55 m apart in the doorway, filing out past the eye at arm's length and on over the landing's
  // edge. They stand out by the wall on the other side of the way through from Hollis, and go along it: your own Husk
  // still stands on the landing.
  test('ending 4, from where you stay inside the door: none of the rest is at the lens or on his side of the way through; they stand whole in the picture until his first line comes, go along the wall as it is read, and he goes after them', () => {
    const s = scene(4), a = full(4);
    expect(walkers(sceneFrame(s, 0, a), a)).toHaveLength(18);
    const hollisAt = (t: number) => sceneFrame(s, t, a).actors.find((x) => x.who === 'hollis')!;
    for (let t = 0; t <= s.length; t += 0.25) {
      const f = sceneFrame(s, t, a), rest = walkers(f, a);
      expect(outOf(f.cam, a), `at ${t} s`).toBeLessThan(0);
      expect(Math.min(...rest.map((p) => Math.hypot(p.x - f.cam.x, p.z - f.cam.z))), `at ${t} s`).toBeGreaterThan(3);
      // Out of the door, and a body's width of ground clear of his side of it: none stands behind him, or in his way.
      expect(Math.min(...rest.map((p) => outOf(p, a))), `at ${t} s`).toBeGreaterThan(BODY);
      expect(Math.max(...rest.map((p) => across(p, a))), `at ${t} s`).toBeLessThanOrEqual(across(hollisAt(t), a) - 2 * BODY + 1e-6);
    }
    const first = s.lines[0], goes = s.marks.find((m) => m.who === 'hollis')!.t;
    const black = s.cues.filter((c) => c.kind === 'fade' && c.to === 1).at(-1)!.t;
    // Until his first line comes they stand: every one whole in the picture and seen past the door's edge, on a wide
    // screen and on a square one. He is in it too, from the knees up.
    for (let t = 0; t <= first.t; t += 0.25) {
      const f = sceneFrame(s, t, a), rest = walkers(f, a);
      expect(rest.every((p) => p.motion === 'idle'), `at ${t} s`).toBe(true);
      for (const aspect of [WIDE, SQUARE]) {
        expect(rest.filter((p) => !whole(f, p, aspect) || !seen(f, p, a)).map((p) => p.who), `at ${t} s, on a screen ${aspect.toFixed(2)} wide`).toEqual([]);
        expect(parts(f, hollisAt(t), aspect).slice(1), `him at ${t} s, on a screen ${aspect.toFixed(2)} wide`).toEqual([true, true, true]);
      }
    }
    // "Stayed, so the rest could go": they go while it is up, and walk until the black, along the wall and no further out.
    const up = Math.max(CONFIG.SCENES.readMin, first.text.length / CONFIG.SCENES.readRate);
    for (const t of [first.t + up - 0.1, goes, black]) expect(walkers(sceneFrame(s, t, a), a).every((p) => p.motion === 'walk'), `at ${t} s`).toBe(true);
    const stood = walkers(sceneFrame(s, 0, a), a), gone = walkers(sceneFrame(s, black, a), a);
    stood.forEach((p, i) => {
      expect(outOf(gone[i], a), p.who).toBeCloseTo(outOf(p, a), 6);
      expect(across(gone[i], a), p.who).toBeLessThan(across(p, a) - 10);
    });
    // He stands until his last line is read, then goes the way they went: across, and never out among the slots.
    expect([hollisAt(goes - 0.1).motion, hollisAt(goes + 0.5).motion]).toEqual(['idle', 'walk']);
    expect(across(hollisAt(s.length), a)).toBeLessThan(across(hollisAt(goes), a) - 4);
    expect(outOf(hollisAt(s.length), a)).toBeLessThan(STAND.front - 2 * BODY - 2);
  });

  test.each(SPACED)('ending %i: nobody is in the picture past the flat of the landing before the black', (n) => {
    const s = scene(n), a = full(n);
    const black = s.cues.filter((c) => c.kind === 'fade' && c.to === 1).at(-1)!.t;
    for (let t = 0; t <= black; t += 0.25) {
      const f = sceneFrame(s, t, a);
      // Nobody is drawn past PEOPLE.draw.far: a camera that has cut away to somewhere else sees none of them.
      const seen = walkers(f, a).filter((p) => outOf(p, a) > STAND.landing && Math.hypot(p.x - f.cam.x, p.z - f.cam.z) <= CONFIG.PEOPLE.draw.far);
      expect(seen.filter((p) => parts(f, p, 21 / 9).some(Boolean)).map((p) => p.who), `at ${t} s`).toEqual([]);
    }
  });
});

// --- The Husks left standing ---------------------------------------------------------------------------------------------

// A Husk nobody shot still stands on the landing while the ending's movie plays: on one of the stand's twenty slots, two
// arcs from 7.9 m out of the door (story/exitStand), and the seed says which. The people who walked down the middle of
// the landing walked through those slots. Nobody in a movie comes near one: they leave along the maze's wall, as each
// freed person leaves the stand itself.
describe("the Husks left standing: nobody in a movie comes within a body's width of any of the stand's twenty slots", () => {
  /** A body, and a body's width of grass: 1.4 m from a person's middle to a Husk's, as between two people (BG-12). */
  const CLEAR = 4 * CONFIG.PEOPLE.radius;
  /** Every slot of the stand, whichever Husk the seed stands on it: any of them may be one that is left. */
  const SLOTS = standLayout(world.exit, 1, Array.from({ length: 20 }, (_, i) => i), []).husks;
  const everyone = [...MEMORY_PEOPLE.filter((id) => id !== 'hollis'), 'hollis' as const];
  /** Ending `n` with all nineteen in it: walked out, or (3) stayed. */
  const withAll = (n: No): AnchorCtx =>
    anchorsOf(n, movieSite(n, world, n === 7 || n === 20 ? BELOW : undefined, n === 3 ? { out: [], stayed: everyone, lost: [] } : { out: everyone, stayed: [], lost: [] }));
  /**
   * The movies where a Husk can be left: 2 and 8 leave some, 4 leaves your own, and in 3 nobody fired at all. In 1 every
   * Husk is down, 5's one Husk is down before you can leave, and 6, 7 and 20 come with no stand at the door.
   */
  const LEFT = [2, 3, 4, 8] as const;

  test('the slots are the two arcs, 10 m and 14 m from where you stood', () => {
    const you = standLayout(world.exit, 1, [], []).you;
    expect(SLOTS.map((h) => Math.round(Math.hypot(h.x - you.x, h.z - you.z))).sort((p, q) => p - q)).toEqual([...Array(10).fill(STAND.front), ...Array(10).fill(STAND.back)]);
  });

  test('the movies with people on the landing are 1, 2, 4, 8 and 20; of them a Husk can be left in 2, 4 and 8', () => {
    // The door is the world's, whichever movie is asked: out of its line, and within sight of it.
    const d = resolveAt({ ref: 'exit' }, A.get(1)!);
    const out = (p: { x: number; z: number }): number => (p.x - d.x) * Math.sin(d.yaw) - (p.z - d.z) * Math.cos(d.yaw);
    const onLanding = NOS.filter((n) => {
      const a = withAll(n), s = scene(n);
      for (let t = 0; t <= s.length; t += 0.5) if (sceneFrame(s, t, a).actors.some((p) => out(p) > 0 && Math.hypot(p.x - d.x, p.z - d.z) < 60)) return true;
      return false;
    });
    expect(onLanding).toEqual([1, 2, 4, 8, 20]);
    expect(onLanding.filter((n) => (LEFT as readonly number[]).includes(n))).toEqual([2, 4, 8]);
  });

  test.each(LEFT)("ending %i: with everyone in it, nobody comes within a body's width of a slot in any frame of the movie", (n) => {
    const s = scene(n), a = withAll(n);
    expect(sceneFrame(s, 0, a).actors.length).toBeGreaterThanOrEqual(19);
    let near = Infinity, what = '';
    for (let t = 0; t <= s.length; t += 0.05) {
      for (const p of sceneFrame(s, t, a).actors) {
        for (const h of SLOTS) {
          const d = Math.hypot(p.x - h.x, p.z - h.z);
          if (d < near) [near, what] = [d, `${p.who} at ${t.toFixed(2)} s`];
        }
      }
    }
    expect(near, what).toBeGreaterThanOrEqual(CLEAR);
  });

  // The eye is your own walk in 8, and a Husk at the lens hides the shot in any of them.
  test.each(LEFT)("ending %i: nor does the eye come within a body's width of a slot", (n) => {
    const s = scene(n), a = withAll(n);
    let near = Infinity, when = 0;
    for (let t = 0; t <= s.length; t += 0.05) {
      const f = sceneFrame(s, t, a);
      for (const h of SLOTS) {
        const d = Math.hypot(f.cam.x - h.x, f.cam.z - h.z);
        if (d < near) [near, when] = [d, t];
      }
    }
    expect(near, `at ${when.toFixed(2)} s`).toBeGreaterThanOrEqual(CLEAR);
  });
});

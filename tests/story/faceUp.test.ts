import { afterAll, describe, expect, test, vi } from 'vitest';
import { EYE_LINE } from '../../src/render/characters';
import { GATE_SCENES, type SceneId } from '../../src/story/ids';
import { FACE_UP, atFace, resolveAt, type AnchorCtx, type At, type Scene } from '../../src/story/scene';
import { SCENES } from '../../src/story/scenes';

// The people's eye line (render's EYE_LINE) is where a story camera aims to put a face mid-frame. The story files may not
// import render, so scene.ts holds a copy (FACE_UP) and this test keeps the two equal. The cameras that frame a face aim at
// it, and the shared spots they aim at (a mark, a walk target, a cast spot) keep the standing eye: only a camera's look is lifted.
// This file pins those two things and nothing about the scenes' lines, timings or geometry.

const scene = (id: SceneId): Scene => SCENES[id]!;

test('FACE_UP is the render EYE_LINE, both fields', () => {
  expect(FACE_UP.stand).toBe(EYE_LINE.stand);
  expect(FACE_UP.sit).toBe(EYE_LINE.sit);
});

describe('atFace', () => {
  const at: At = { ref: 'gate', fwd: -0.7, right: 1, turn: 0.2 };

  test('lifts the aim to the standing eye line by default, and to the sitting one when asked', () => {
    expect(atFace(at).up).toBe(FACE_UP.stand);
    expect(atFace(at, 'stand').up).toBe(FACE_UP.stand);
    expect(atFace(at, 'sit').up).toBe(FACE_UP.sit);
  });

  test('keeps every other field, and replaces an `up` already there', () => {
    expect(atFace(at)).toEqual({ ...at, up: FACE_UP.stand });
    expect(atFace({ ...at, up: 0.4 }).up).toBe(FACE_UP.stand);
  });

  test('returns a copy: the spot it was given, which a mark may share, is not touched', () => {
    const shared: At = { ref: 'site', fwd: 1.6, right: 1.4 };
    const aimed = atFace(shared);
    expect(aimed).not.toBe(shared);
    expect(shared).toEqual({ ref: 'site', fwd: 1.6, right: 1.4 });
    expect('up' in shared).toBe(false);
  });
});

// --- The aimed keys, by name --------------------------------------------------------------------------------------

const anchors: AnchorCtx = {
  player: { x: 0, z: 0, yaw: 0 },
  npc: () => ({ x: 1, z: 2, yaw: 0.5 }),
  place: () => ({ x: 3, z: 4, yaw: 1 }),
  site: { gate: { x: 5, z: 6, yaw: 0.3 }, site: { x: 7, z: 8, yaw: 0.9 } } as AnchorCtx['site'],
};
const lookUp = (id: SceneId, key: number): number => resolveAt(scene(id).camera[key].look, anchors).y;

/** Each camera key that frames a face: the scene, the key's index, and whose face it is. */
const STAND = FACE_UP.stand, SIT = FACE_UP.sit;
const AIMED: readonly (readonly [SceneId, number, number, string])[] = [
  ['firstNight', 1, STAND, 'the cut to Mara (what the Husks are)'],
  ['firstNight', 2, STAND, 'the cut to Kit'],
  ['firstNight', 3, STAND, 'the cut to Mara (the player\'s question)'],
  ['firstNight', 4, STAND, 'the cut to Rook'],
  ...GATE_SCENES.flatMap((id) => [2, 3, 4].map((k): readonly [SceneId, number, number, string] => [id, k, STAND, `the look at whoever speaks (line ${k - 1})`])),
  ['testIntro', 1, STAND, 'the cut to Mara'],
  ['testIntro', 2, STAND, 'Mara, held'],
  ['testIntro', 5, STAND, 'back to Mara'],
  ['testIntro', 6, STAND, 'Mara, held'],
  ['testPass', 2, STAND, 'the cut to Mara'],
  ['testPass', 3, STAND, 'Mara, held'],
  ['welcome', 3, STAND, 'the people coming up'],
  ['welcome', 4, STAND, 'the people, held'],
  ['firstRun', 0, STAND, 'Mara at the gate'],
  ['firstRun', 2, STAND, 'back to Mara'],
  ['rescueHome', 2, STAND, 'Ivo walking to the player'],
  ['storyFen', 0, SIT, 'Fen, sitting'],
  ['storyFen', 1, SIT, 'Fen, sitting, nearer'],
  ['storySol', 0, SIT, 'Sol, sitting'],
  ['storySol', 1, SIT, 'Sol, sitting, nearer'],
];

describe('the cameras that frame a face aim at the eye line', () => {
  test.each(AIMED)('%s camera[%i] aims at %f (%s)', (id, key, up) => {
    expect(lookUp(id, key)).toBe(up);
  });
});

// --- Ruling 3: only a camera's look is lifted --------------------------------------------------------------------------

const TOUCHED: readonly SceneId[] = ['firstNight', ...GATE_SCENES, 'testIntro', 'testPass', 'welcome', 'firstRun', 'rescueHome', 'storyFen', 'storySol'];

/** Every `up` in `value` that is the eye line, with where it was found. */
function eyeLines(value: unknown, path: string, out: string[]): string[] {
  if (Array.isArray(value)) value.forEach((v, i) => eyeLines(v, `${path}[${i}]`, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === 'up' && (v === FACE_UP.stand || v === FACE_UP.sit)) out.push(`${path}.up`);
      else eyeLines(v, `${path}.${k}`, out);
    }
  }
  return out;
}

describe('only the camera looks carry the eye line', () => {
  test.each(TOUCHED)('%s: no mark, walk target, cast or crowd spot, camera eye or facing is lifted', (id) => {
    const s = scene(id);
    const rest = { ...s, camera: s.camera.map((k) => ({ t: k.t, eye: k.eye })) };
    expect(eyeLines(rest, id, [])).toEqual([]);
  });

  // The same scenes with `atFace` made the identity: with every look's `up` set aside, nothing else may differ from the real
  // ones. This is what proves a shared spot (a stand, Mara's post, Ivo's meeting spot) was not changed by being aimed at.
  describe('without atFace', () => {
    afterAll(() => { vi.doUnmock('../../src/story/scene'); vi.resetModules(); });

    test.each(TOUCHED)('%s resolves the same marks, spots and eyes', async (id) => {
      vi.resetModules();
      vi.doMock('../../src/story/scene', async (orig) => ({ ...(await orig<typeof import('../../src/story/scene')>()), atFace: (at: At) => at }));
      const plain = (await import('../../src/story/scenes')).SCENES[id]!;
      const noLookUp = (s: Scene) => ({ ...s, camera: s.camera.map((k) => ({ ...k, look: { ...k.look, up: undefined } })) });
      expect(noLookUp(scene(id))).toEqual(noLookUp(plain));
    });
  });
});

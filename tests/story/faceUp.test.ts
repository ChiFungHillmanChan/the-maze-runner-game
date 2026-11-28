import { describe, expect, test } from 'vitest';
import { EYE_LINE } from '../../src/render/characters';
import { FACE_UP, resolveAt, type AnchorCtx, type At, type CamKey, type Scene } from '../../src/story/scene';
import { SCENES } from '../../src/story/scenes';
import baseline from './fixtures/cameraBaseline.json';

// The people's eye line (render's EYE_LINE) is where a story camera aims to put a face mid-frame. The story files may not
// import render, so scene.ts holds a copy (FACE_UP) and this test keeps the two equal. The cameras that frame a face are
// re-aimed at it; every other number in those scenes (actor marks, walk targets, camera eyes, lines, timings, fovs, looks
// that are not a face) is pinned against a snapshot taken before the re-aim.

test('FACE_UP is the render EYE_LINE, both fields', () => {
  expect(FACE_UP.stand).toBe(EYE_LINE.stand);
  expect(FACE_UP.sit).toBe(EYE_LINE.sit);
});

type Json = Record<string, any>;
const was = baseline as unknown as Record<string, Json>;
const now = (id: string): Json => JSON.parse(JSON.stringify((SCENES as Record<string, Scene>)[id]));

const is = (look: Json, ref: unknown, fwd: number, right?: number): boolean =>
  JSON.stringify(look.ref) === JSON.stringify(ref) && look.fwd === fwd && (look.right ?? 0) === (right ?? 0) && look.up === undefined;

/** Which camera keys of the baseline scene are the re-aimed ones, and what `up` each should now have. */
type Pick = (look: Json) => number | undefined;
// Literals, not FACE_UP, so a wrong constant cannot make a wrong scene pass: the first test ties the constant to render.
const stand = 1.49, sit = 1.31;
const AIMS: Record<string, { pick: Pick; keys: number }> = {
  firstNight: { pick: (l) => (l.ref?.npc && l.fwd === undefined && l.up === undefined ? stand : undefined), keys: 4 },
  testIntro: { pick: (l) => (is(l, 'site', 1.6, 1.4) ? stand : undefined), keys: 4 },
  testPass: { pick: (l) => (is(l, 'site', 1.6, 1.4) ? stand : undefined), keys: 2 },
  welcome: { pick: (l) => (is(l, 'site', -4.3) ? stand : undefined), keys: 2 },
  firstRun: { pick: (l) => (is(l, 'gate', -2.5) ? stand : undefined), keys: 2 },
  rescueHome: { pick: (l) => (is(l, 'player', 2.2, 0.8) ? stand : undefined), keys: 1 },
  storyFen: { pick: (l) => (l.up === 0.9 ? sit : undefined), keys: 2 },
  storySol: { pick: (l) => (l.up === 1.0 ? sit : undefined), keys: 2 },
};
// The four gate scenes: the look at whoever of the pair stands in the opening (gate(-0.7, +-1)), one key a line.
const GATE_LINES: Record<string, number> = { gate1: 0, gate2: 0, gate3: 0, gate4: 0 };
const isGateStand = (l: Json): boolean => l.ref === 'gate' && l.fwd === -0.7 && Math.abs(l.right) === 1 && l.up === undefined;
const aims = (id: string): { pick: Pick; keys?: number } => (id in AIMS ? AIMS[id] : { pick: (l) => (isGateStand(l) ? stand : undefined) });

function expected(id: string): { scene: Json; aimed: number[]; ups: number[] } {
  const scene = JSON.parse(JSON.stringify(was[id])) as Json;
  const aimed: number[] = [], ups: number[] = [];
  scene.camera.forEach((k: Json, i: number) => {
    const up = aims(id).pick(k.look);
    if (up !== undefined) { k.look.up = up; aimed.push(i); ups.push(up); }
  });
  return { scene, aimed, ups };
}

const IDS = [...Object.keys(AIMS), ...Object.keys(GATE_LINES)];

describe.each(IDS)('%s', (id) => {
  test('exactly the face-framing looks changed, to the eye line, and nothing else', () => {
    // Everything but those looks: cast, crowd, marks (walk targets), camera eyes, fovs, cuts, times, lines, cues, endAt.
    expect(now(id)).toEqual(expected(id).scene);
  });

  test('the number of re-aimed keys is as written', () => {
    const { aimed } = expected(id);
    if (id in AIMS) expect(aimed.length).toBe(AIMS[id].keys);
    else expect(aimed.length).toBeGreaterThanOrEqual(3); // one key a line, and a gate scene has at least three
  });

  test('each re-aimed look resolves to the eye line', () => {
    const anchors: AnchorCtx = {
      player: { x: 0, z: 0, yaw: 0 },
      npc: () => ({ x: 1, z: 2, yaw: 0.5 }),
      place: () => ({ x: 3, z: 4, yaw: 1 }),
      site: { gate: { x: 5, z: 6, yaw: 0.3 }, site: { x: 7, z: 8, yaw: 0.9 } } as AnchorCtx['site'],
    };
    const { aimed, ups } = expected(id);
    const cam = (now(id).camera as CamKey[]);
    aimed.forEach((i, n) => expect(resolveAt(cam[i].look as At, anchors).y).toBe(ups[n]));
  });
});

test('the shared marks keep the standing eye: nothing walks or stands at the eye line', () => {
  // gate's stand(who) is both the pair's walk target and the camera's look; Mara, Mara's held spot and Ivo's meeting spot
  // are marks and casts too. None of those may have gained an `up`.
  for (const id of ['gate1', 'gate2', 'gate3', 'gate4', 'testIntro', 'testPass', 'firstRun', 'rescueHome']) {
    const s = now(id);
    for (const m of s.marks ?? []) expect(m.to?.up, `${id} mark`).toBeUndefined();
    for (const c of s.cast ?? []) expect(c.at?.up, `${id} cast`).toBeUndefined();
  }
});

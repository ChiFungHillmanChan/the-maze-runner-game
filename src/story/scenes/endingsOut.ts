import type { SceneId } from '../ids';
import type { Scene } from '../scene';

// The movies of the endings that walk out (stage 10): the exit endings 1 to 4 and 8, the final endings 5, 6 and 7, and
// the true ending, 20. Stubs for now, so the table is whole: each is one second on the player's own eye, fading to
// black. Stage 10's Task 3 writes them. They never import from `./index` (the scene format is `../scene`).

const stub = (id: SceneId): Scene => ({
  id,
  length: 1,
  letterbox: true,
  cast: [],
  camera: [{ t: 0, eye: { ref: 'player' }, look: { ref: 'player', fwd: 4 } }],
  marks: [],
  lines: [],
  cues: [{ t: 0, kind: 'fade', to: 1, over: 1 }],
});

/** One scene each, in ending order. */
export const ENDINGS_OUT_SCENES: Scene[] = (['end1', 'end2', 'end3', 'end4', 'end5', 'end6', 'end7', 'end8', 'end20'] as const).map(stub);

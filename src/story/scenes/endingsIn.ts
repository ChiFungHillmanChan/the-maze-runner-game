import type { SceneId } from '../ids';
import type { Scene } from '../scene';

// The movies of the endings that stay in (stage 10): the ordinary endings, 9 to 19. Stubs for now, so the table is whole:
// each is one second on the player's own eye, fading to black. Stage 10's Task 4 writes them. They never import from
// `./index` (the scene format is `../scene`).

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
export const ENDINGS_IN_SCENES: Scene[] = (
  ['end9', 'end10', 'end11', 'end12', 'end13', 'end14', 'end15', 'end16', 'end17', 'end18', 'end19'] as const
).map(stub);

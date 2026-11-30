import type { SceneId } from '../ids';
import type { At, Scene } from '../scene';

// The box (stage 6, spec 8): `boxSet`, the five wayfinders keying its password after the trial, and `boxOpen`, the box
// opened once the exit is found, with the rule of twenty. Stubs until their lane writes them: a second on the player's
// own eye, with nobody cast and nothing said. They never import from `./index` (the scene format is `../scene`).

/** The player's own eye, `fwd` m the way they face. */
const player = (fwd = 0): At => ({ ref: 'player', fwd });

const stub = (id: SceneId): Scene => ({
  id,
  length: 1,
  letterbox: false,
  cast: [],
  camera: [{ t: 0, eye: player(), look: player(4) }],
  marks: [],
  lines: [],
  cues: [],
});

export const BOX_SCENES: Partial<Record<SceneId, Scene>> = { boxSet: stub('boxSet'), boxOpen: stub('boxOpen') };

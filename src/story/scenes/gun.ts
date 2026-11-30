import type { SceneId } from '../ids';
import type { At, Scene } from '../scene';

// The stolen gun (stage 7, spec 8): `wrongCode`, the known password failing at the box, and `gunTaken`, the box opened on
// the right one and Ivo coming. Stubs until Task 3: one still shot from your own eye. They never import from `./index`
// (the scene format is `../scene`).

const player = (fwd = 0): At => ({ ref: 'player', fwd });

/** A one-second stub: no cast, no lines, the camera on your own eye looking ahead. */
const stub = (id: SceneId): Scene => ({
  id, length: 1, letterbox: false, cast: [], camera: [{ t: 0, eye: player(), look: player(4) }], marks: [], lines: [], cues: [],
});

export const GUN_SCENES: Partial<Record<SceneId, Scene>> = { wrongCode: stub('wrongCode'), gunTaken: stub('gunTaken') };

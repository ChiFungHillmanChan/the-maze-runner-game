import { CONFIG } from '../../config';
import { BASE_PROPS } from '../../core/baseLayout';
import type { SceneId } from '../ids';
import type { At, Scene, SceneCue } from '../scene';

// The lift's three scenes (beta stage 07, spec §8.1–§8.3): a ride down the shaft, a ride up it, and the shaft climbed.
// Each is eight seconds or so of the shaft seen from the car (or the rungs), between two fades: the ride's beat has
// already put you at the other end, so the scene's end hands you back there. The car is the hatch's (render/base
// CageView, posed by the scene's `cage` cues: game/cutscene storyCage) and the shaft is drawn while `shaft` is on. They
// are placed from the hatch's rim (never a world coordinate). They import from `../scene` only, never from `./index`.

const EYE = CONFIG.PLAYER.eye;
const WAY = CONFIG.CAGE.liftSeconds;
const DEPTH = 40;
const HATCH = BASE_PROPS.find((p) => p.id === 'cage')!;
/** The rim's south slot, facing south (people/places): the hatch's middle is BACK m behind it. */
const RIM: At['ref'] = { place: 'cage', slot: 0 };
const BACK = HATCH.d / 2 + 0.7;
/** A point on the car's axis at height `up` (negative down the shaft), `ahead` m toward the door. */
const onAxis = (up: number, ahead = 0): At => ({ ref: RIM, fwd: -BACK + ahead, up });
/** The fades in and out: from black as it starts, to black as it ends. */
const FADE = 0.6;
const fades = (length: number): SceneCue[] => [
  { t: 0, kind: 'fade', to: 1, over: 0 },
  { t: 0.05, kind: 'fade', to: 0, over: FADE },
  { t: length - FADE - 0.1, kind: 'fade', to: 1, over: FADE },
];

/** Down: from the car's floor, the hatch's square of sky shrinking overhead as the car sinks 40 m past the ribs. */
const liftDown: Scene = {
  id: 'liftDown',
  length: WAY,
  letterbox: false,
  cast: [],
  marks: [],
  lines: [],
  camera: [
    { t: 0, eye: onAxis(EYE, 0.3), look: onAxis(EYE + 8, -0.2) },
    { t: WAY, eye: onAxis(EYE - DEPTH, 0.3), look: onAxis(EYE - DEPTH + 8, -0.2) },
  ],
  cues: [
    ...fades(WAY),
    { t: 0, kind: 'prop', id: 'shaft', state: 'on' },
    { t: 0, kind: 'prop', id: 'cage', state: 'sinking', over: WAY },
    { t: 0, kind: 'lights', level: 0.85, over: 0.4 },
    { t: 0.1, kind: 'sound', id: 'cageLift' },
  ],
};

/** Up: the car rises out of the dark, the leaves overhead parting as it nears the top. */
const liftUp: Scene = {
  id: 'liftUp',
  length: WAY,
  letterbox: false,
  cast: [],
  marks: [],
  lines: [],
  camera: [
    { t: 0, eye: onAxis(EYE - DEPTH, 0.3), look: onAxis(EYE - DEPTH + 8, -0.2) },
    { t: WAY, eye: onAxis(EYE, 0.3), look: onAxis(EYE + 8, -0.2) },
  ],
  cues: [
    ...fades(WAY),
    { t: 0, kind: 'prop', id: 'shaft', state: 'on' },
    { t: 0, kind: 'prop', id: 'cage', state: 'rising', over: WAY },
    { t: WAY - CONFIG.CAGE.hatch - 0.4, kind: 'prop', id: 'cage', state: 'open' },
    { t: 0, kind: 'lights', level: 0.85, over: 0.4 },
    { t: 0.1, kind: 'sound', id: 'cageLift' },
  ],
};

/** The shaft climbed (§8.3): rung over rung up the wall beside the car below, the lamps passed, the leaves at the top. */
const CLIMB = 12;
const liftClimb: Scene = {
  id: 'liftClimb',
  length: CLIMB,
  letterbox: false,
  cast: [],
  marks: [],
  lines: [],
  camera: [
    { t: 0, eye: onAxis(EYE - DEPTH + 0.4, 1.1), look: onAxis(EYE - DEPTH + 4, 2) },
    { t: CLIMB, eye: onAxis(EYE - 1.4, 1.1), look: onAxis(EYE + 2.6, 2) },
  ],
  cues: [
    ...fades(CLIMB),
    { t: 0, kind: 'prop', id: 'shaft', state: 'on' },
    { t: 0, kind: 'prop', id: 'cage', state: 'shut' },
    { t: CLIMB - CONFIG.CAGE.hatch - 0.6, kind: 'prop', id: 'cage', state: 'down' },
    { t: 0, kind: 'lights', level: 0.6, over: 0.4 },
  ],
};

export const LIFT_SCENES: Partial<Record<SceneId, Scene>> = { liftDown, liftUp, liftClimb };

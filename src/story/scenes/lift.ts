import { CONFIG } from '../../config';
import { BASE_PROPS } from '../../core/baseLayout';
import type { SceneId } from '../ids';
import { deckHeight, LANDING } from '../liftRide';
import type { At, CamKey, Scene, SceneCue } from '../scene';

const EYE = CONFIG.PLAYER.eye;
const WAY = CONFIG.CAGE.liftSeconds;
const RIM: At['ref'] = { place: 'cage', slot: 0 };
const BACK = BASE_PROPS.find((p) => p.id === 'cage')!.d / 2 + 0.7;
// The rim faces +Z. The car, shaft and inspection room share a frame centred behind it.
const at = (x: number, y: number, z: number): At => ({ ref: RIM, right: -x, fwd: -BACK + z, up: y });
const start: SceneCue[] = [
  { t: 0, kind: 'fade', to: 1, over: 0 },
  { t: 0.04, kind: 'fade', to: 0, over: 0.32 },
  { t: 0, kind: 'prop', id: 'shaft', state: 'on', at: at(0, 0, 0) },
];

// The lens rides on the sprung deck. Down opens tight on the live call panel, then follows
// the valve to the observation window. On the return, look up through the gantry to daylight.
function ride(up: boolean): Scene {
  const pass: CamKey[] = up ? [
    { t: 0, eye: at(-0.03, 1.29, -0.05), look: at(-0.72, 1.26, 0.81), fov: 57 },
    { t: 0.54, eye: at(-0.01, 1.33, -0.08), look: at(-0.68, 1.32, 0.81), fov: 57 },
    { t: 1.36, eye: at(0.08, 1.39, -0.28), look: at(-0.25, 2.25, 2.2), fov: 73 },
    { t: 2.62, eye: at(-0.19, 1.55, 0.12), look: at(0.35, 1.84, 2.1), fov: 65 },
    { t: 3.55, eye: at(-0.39, 1.55, -0.18), look: at(0.36, 1.48, 3.0), fov: 63 },
    { t: 4.74, eye: at(0.22, 1.48, 0.18), look: at(1.33, 1.79, 0.91), fov: 71 },
    { t: 5.6, eye: at(0.06, 1.48, -0.25), look: at(0.15, 2.08, 2), fov: 68 },
  ] : [
    { t: 0, eye: at(-0.33, 1.47, 0.15), look: at(-0.72, 1.32, 0.81), fov: 54 },
    { t: 0.72, eye: at(-0.27, 1.5, 0.09), look: at(-0.69, 1.31, 0.88), fov: 59 },
    { t: 1.56, eye: at(0, 1.61, -0.29), look: at(0, 1.13, 2), fov: 68 },
    { t: 2.3, eye: at(0.27, 1.54, 0.12), look: at(1.32, 1.47, 0.78), fov: 69 },
    { t: 3.55, eye: at(0.08, 1.55, 0.3), look: at(-0.13, 1.39, 3), fov: 58 },
    { t: 4.41, eye: at(-0.1, 1.57, 0.05), look: at(-0.25, 1.24, 1.9), fov: 63 },
    { t: 5.43, eye: at(-0.05, 1.63, -0.25), look: at(0, 0.98, 2.2), fov: 72 },
  ];
  return {
    id: up ? 'liftUp' : 'liftDown', length: WAY, letterbox: true, cast: [], marks: [], lines: [],
    cameraHeight: (t) => t < LANDING ? deckHeight(up, t) : 0,
    camera: [
      ...pass,
      { t: LANDING - 0.34, eye: at(0, 1.59, -0.28), look: at(0, 1.59, 2), fov: 66 },
      { t: LANDING - 0.2, eye: at(0, 1.53, -0.28), look: at(0, 1.49, 2), fov: 66 },
      { t: LANDING - 0.04, eye: at(0, 1.58, -0.28), look: at(0, 1.58, 2), fov: 66 },
      // The car has stopped. Keep the identical framing across the cut and walk out onto the real map.
      { t: LANDING, cut: true, eye: { ref: 'player', up: 1.58, fwd: -1.55 }, look: { ref: 'player', up: 1.58, fwd: 1 }, fov: 66 },
      { t: WAY, eye: { ref: 'player', up: EYE }, look: { ref: 'player', up: EYE, fwd: 3 } },
    ],
    endAt: { ref: 'player' },
    cues: [
      ...start,
      { t: 0.07, kind: 'sound', id: 'cageLift' },
      { t: LANDING, kind: 'sound', id: 'liftDoors' },
      { t: 0, kind: 'lights', level: up ? 0.52 : 0.92, over: 0 },
      { t: up ? 1.53 : 2.65, kind: 'lights', level: 0.26, over: 0.13 },
      { t: up ? 1.79 : 2.86, kind: 'lights', level: 0.98, over: 0.21 },
      { t: 4.25, kind: 'lights', level: up ? 0.83 : 0.47, over: 0.45 },
      { t: LANDING - 0.6, kind: 'lights', level: 1, over: 0.55 },
      { t: LANDING, kind: 'prop', id: 'shaft', state: 'off', at: at(0, 0, 0) },
      ...(!up ? [{ t: LANDING, kind: 'prop', id: 'burrow', state: 'on', at: { ref: 'player', up: 0 } } as const] : []),
    ],
  };
}

// The escape branch has a fixed ladder against the -X wall. Look across the shaft on the way past the lab.
const CLIMB = 12;
const liftClimb: Scene = {
  id: 'liftClimb', length: CLIMB, letterbox: false, cast: [], marks: [], lines: [],
  cameraHeight: (t) => -36.35 + t * 33.7 / CLIMB + 0.042 * Math.sin(13 * t),
  camera: [
    { t: 0, eye: at(-0.74, 0, 0.94), look: at(-1.7, 0.83, 1) },
    { t: 3.75, eye: at(-0.91, 0, 1.06), look: at(-1.66, 0.65, 1.12) },
    { t: 4.87, eye: at(-0.85, 0, 0.9), look: at(0, 0, 2.7) },
    { t: 6.35, eye: at(-0.91, 0, 0.88), look: at(-1.65, 0.58, 0.94) },
    { t: CLIMB, eye: at(-0.68, 0, 0.94), look: at(-1.53, 0.96, 1) },
  ],
  endAt: { ref: 'player' },
  cues: [...start, { t: 1.7, kind: 'sound', id: 'breath' }, { t: CLIMB - 0.64, kind: 'fade', to: 1, over: 0.57 }],
};

export const LIFT_SCENES: Partial<Record<SceneId, Scene>> = { liftDown: ride(false), liftUp: ride(true), liftClimb };

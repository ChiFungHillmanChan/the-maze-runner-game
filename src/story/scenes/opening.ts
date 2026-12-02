import { CONFIG } from '../../config';
import { BASE_PROPS, SPAWN } from '../../core/baseLayout';
import type { At, CamKey, Scene, SceneCue, ThirdScene, YouKey } from '../scene';
import type { SceneId } from '../ids';

// The opening's two scenes (beats 1 and 2): the trailer in the rising cage, and the arrival on the grass. Both are
// placed from the hatch's own places (never a world coordinate), so they fit every seed, and neither needs a site point.
// They import from `../scene` only, never from `./index`.
//
// The cage's story states, for the game that plays the scenes: `cage` is `shut` (the car 40 m down, the hatch closed),
// `rising` (the car lifts, easing to the ground by the next cage cue, or over the cue's own `over` seconds) and `open` (the hatch slides open on sky; at the ground once the rise is done).
// The `lights` cues are the lamp's flicker down the shaft, and the sky's light once the hatch is open.

const EYE = CONFIG.PLAYER.eye;
const HATCH = BASE_PROPS.find((p) => p.id === 'cage')!;

/** How deep the shaft is, as render/shaft.ts has it: the car starts this far below the ground. */
const SHAFT_DEPTH = 40;
/** The step round the hatch's rim, as people/places has it (`RIM_OUT`): slot 0 stands this far from its south face. A test pins the two. */
const RIM_STEP = 0.7;

/** The rim's south slot, where an arrival stands facing south; `fwd` runs south from it, `right` west. Slot 1 is the west rim, facing east. */
const RIM: At['ref'] = { place: 'cage', slot: 0 };
const WEST_RIM: At['ref'] = { place: 'cage', slot: 1 };
/** From the rim into the car: the player's eye stands in it, this far behind the rim's step (inside the hatch's footprint). */
const CAR_BACK = HATCH.d / 2 + RIM_STEP;
/** From the rim to where a New Game puts the player (SPAWN), south of the hatch. */
const SPAWN_OUT = SPAWN.z - HATCH.z - CAR_BACK;
/** How far from the hatch's centre the watchers stand, in metres: across the base, well beyond a shout. */
const WATCH_DIST = 22;
const WATCH_OUT = WATCH_DIST - CAR_BACK;

const inCar = (up?: number, fwd = 0): At => ({ ref: RIM, fwd: -CAR_BACK + fwd, up });
/** The player's end spot, and the people who stand round it, measured from the rim. */
const spawnAt = (right = 0, up?: number): At => ({ ref: RIM, fwd: SPAWN_OUT, right, up });
/** A spot in the watchers' front row: `across` m south of the line through the player's end spot (z = SPAWN.z), `ahead` m east of the row. */
const watcherAt = (across = 0, ahead = 0, up?: number): At => ({ ref: WEST_RIM, fwd: -WATCH_OUT + ahead, right: SPAWN.z - HATCH.z + across, up });

// --- Third person ------------------------------------------------------------------------------------------------------

/** The top of the car's floor with the car up, as render/base's CageView has it: the leaves' height (LEAF_Y), and the plank floor's 0.08 m on it. A test pins it against CageView. */
const CAR_FLOOR = 0.3 + 0.08;
const DEG = Math.PI / 180;
/**
 * The chase camera's pivot over the feet and its arm, from CONFIG.CHASE exactly as game/chase computes PIVOT_Y and ARM
 * (a scene never imports the game): the pivot `overHead` over the head top less the drop along the `down` line, and the
 * arm `back` m flat on that line.
 */
const PIVOT_UP = CONFIG.CHASE.headTop + CONFIG.CHASE.overHead - CONFIG.CHASE.back * Math.tan(CONFIG.CHASE.down * DEG);
const CHASE_ARM = CONFIG.CHASE.back / Math.cos(CONFIG.CHASE.down * DEG);

/**
 * The chase camera behind a "you" key, as play has it: CHASE_ARM from the pivot over your feet, `downDeg` below it, back
 * along your facing in the key's own frame (its `turn` turns which way is back), looking at the pivot.
 */
function chaseBehind(k: YouKey, downDeg: number): CamKey {
  const { ref, fwd = 0, right = 0, up: feet = 0, turn = 0 } = k.at;
  const down = downDeg * DEG, r = CHASE_ARM * Math.cos(down);
  return {
    t: k.t,
    cut: k.cut,
    eye: { ref, fwd: fwd - r * Math.cos(turn), right: right - r * Math.sin(turn), up: feet + PIVOT_UP + CHASE_ARM * Math.sin(down) },
    look: { ref, fwd, right, up: feet + PIVOT_UP },
  };
}

// --- The trailer -------------------------------------------------------------------------------------------------------

/** The lamp's flicker down the shaft: a level, and when it takes it. Short and uneven, never a pulse; it stops before the sky's light comes (HATCH_OPEN). */
const FLICKER: readonly (readonly [number, number])[] = [
  [1.5, 0.55], [1.62, 0.12], [1.74, 0.6], [2.9, 0.5], [3.0, 0.1], [3.1, 0.45], [3.18, 0.08], [3.3, 0.6],
  [4.6, 0.55], [4.72, 0.14], [4.84, 0.62], [5.9, 0.48], [6.02, 0.1], [6.12, 0.55],
];

const TRAILER_LENGTH = 9.6;
/** The shaft comes up out of the black here, and the eye stands up from the floor over the next second. */
const LIGHT_UP = 1.0;
/** The car starts to rise as the eye is up (the camera's own rise starts here too, so the two ease over the same span and the eye stays EYE above the floor). */
const LIFT_FROM = 2;
const LIFT_TO = 7.4;
/**
 * The hatch starts to slide open here, while the car is still rising, so its leaves are fully apart before the car's top
 * reaches them (storyCage eases the lift on to LIFT_TO through the `open` cue). The yoke over the car meets the leaves at about
 * lift 0.924, at 6.5 s; a test pins that the hatch is open by then.
 */
const HATCH_OPENS = 4.4;
/** The sky's light comes as the leaves finish parting. */
const HATCH_OPEN = HATCH_OPENS + CONFIG.CAGE.hatch;
/** The trailer goes to black for its hand-back (the player is stood at the rim, outside the hatch), this long before its end. */
const BLACK_BY = 0.55;

/**
 * Third person in the trailer: you stand on the car's floor (its height at each key), riding it up on the same ease as
 * the lift, so the feet never leave the planks. Still from the start: the shaft is black until LIGHT_UP.
 */
const RIDE: readonly (readonly [number, number])[] = [
  [0, CAR_FLOOR - SHAFT_DEPTH], [LIFT_FROM, CAR_FLOOR - SHAFT_DEPTH], [LIFT_TO, CAR_FLOOR], [TRAILER_LENGTH, CAR_FLOOR],
];
/**
 * The trailer's camera rides RIDE_UP m over the car's floor and RIDE_BACK m behind you, looking down at you through the
 * car's open top. Over the car's own footprint and inside the hatch's opening (its curb's inner face is 1.15 m from the
 * middle), so it comes up through the opening and never through the stone round it.
 */
const RIDE_UP = 2.6;
const RIDE_BACK = 0.8;

const trailer: ThirdScene = {
  id: 'trailer',
  length: TRAILER_LENGTH,
  letterbox: true,
  cast: [],
  // From the car's floor, 40 m down, looking up the shaft; the car stands you up, rises, and stops at the ground.
  camera: [
    { t: 0, eye: inCar(0.35 - SHAFT_DEPTH), look: inCar(7 - SHAFT_DEPTH, 0.5) },
    { t: LIGHT_UP, eye: inCar(0.35 - SHAFT_DEPTH), look: inCar(7 - SHAFT_DEPTH, 0.5) },
    { t: LIFT_FROM, eye: inCar(EYE - SHAFT_DEPTH), look: inCar(EYE + 7 - SHAFT_DEPTH, 0.4) },
    { t: LIFT_TO, eye: inCar(), look: inCar(EYE + 7, 0.4) },
    { t: TRAILER_LENGTH, eye: inCar(), look: inCar(EYE + 14, 1) },
  ],
  marks: [],
  lines: [],
  cues: [
    // Black, with the chains and the breathing, and then the shaft comes up out of the dark.
    { t: 0, kind: 'fade', to: 1, over: 0 },
    { t: 0, kind: 'lights', level: 0.08, over: 0 },
    { t: 0, kind: 'prop', id: 'shaft', state: 'on', at: inCar() },
    { t: 0, kind: 'prop', id: 'cage', state: 'shut', at: inCar() },
    { t: 0, kind: 'sound', id: 'chains' },
    { t: 0.8, kind: 'sound', id: 'breath' },
    { t: LIGHT_UP, kind: 'fade', to: 0, over: 1.4 },
    { t: LIGHT_UP, kind: 'lights', level: 0.45, over: 0.5 },
    { t: LIFT_FROM, kind: 'sound', id: 'cageLift' },
    { t: LIFT_FROM, kind: 'prop', id: 'cage', state: 'rising', at: inCar(), over: LIFT_TO - LIFT_FROM },
    ...FLICKER.map(([t, level]): SceneCue => ({ t, kind: 'lights', level, over: 0.05 })),
    // The hatch above slides open on the sky while the car is still rising, and the car comes up through it and stops at the ground.
    { t: HATCH_OPENS, kind: 'prop', id: 'cage', state: 'open', at: inCar() },
    { t: HATCH_OPENS, kind: 'sound', id: 'hatch' },
    { t: HATCH_OPEN, kind: 'lights', level: 1, over: 1.6 },
    { t: HATCH_OPEN + 0.3, kind: 'flash', over: 1.0 },
    // Black again, so the hand-back (a step outside the hatch, never inside its solid box) is not seen: the arrival comes up from it.
    { t: TRAILER_LENGTH - BLACK_BY, kind: 'fade', to: 1, over: BLACK_BY * 0.9 },
  ],
  endAt: { ref: RIM },
  third: {
    you: RIDE.map(([t, floor]) => ({ t, at: inCar(floor) })),
    camera: RIDE.map(([t, floor]) => ({ t, eye: inCar(floor + RIDE_UP, -RIDE_BACK), look: inCar(floor + 1.0, 0.3) })),
  },
};

// --- The arrival -------------------------------------------------------------------------------------------------------

const ARRIVAL_LENGTH = 25;
/** The camera is over the rim and on the grass by here. */
const ON_GRASS = 6.6;
/** The first-person eye stands over the rim at the climb's top. */
const ON_RIM = 4.4;
/** Facing the watchers on the hand-back spot: the rim faces south, so a quarter turn to its right faces west. */
const FACING_WATCHERS: At = { ...spawnAt(), turn: Math.PI / 2 };
/** The top of the hatch's stone curb, as render/base has it (CURB_H), round the car from the shaft's edge to the hatch's face. A test pins it against propParts. */
const CURB_TOP = 0.45;
/** In the car the chase looks down at 35°, so its line of sight comes in over the car's rails rather than through them. */
const CAR_DOWN = 35;
/**
 * At the curb's foot the chase's own 13° would look through the car's far rails, so 20° there: the line of sight runs
 * in at the car's way out and up out of its open top. On the curb itself, and from the hand-back spot on, it is play's.
 */
const CURB_FOOT_DOWN = 20;
/**
 * You climb out (R9: the feet always on something real): you cross the car's floor to just inside its way out, step up
 * onto the curb at its outer edge, step down onto the grass at its foot, walk to the hand-back spot and turn to the
 * people across the base. Each key with the chase's angle down at it (chaseBehind). Each step up or down runs between
 * two keys of its own, short and at the edge it crosses, so the feet never glide over a level.
 */
const ARRIVAL_YOU: readonly (readonly [YouKey, number])[] = [
  [{ t: 0, at: inCar(CAR_FLOOR) }, CAR_DOWN],
  [{ t: 2.6, at: inCar(CAR_FLOOR) }, CAR_DOWN],
  [{ t: 3.5, at: inCar(CAR_FLOOR, 0.75) }, CAR_DOWN],
  [{ t: ON_RIM, at: { ref: RIM, fwd: -RIM_STEP - 0.02, up: CURB_TOP } }, CONFIG.CHASE.down],
  [{ t: 5, at: { ref: RIM, fwd: 0.35 - RIM_STEP } }, CURB_FOOT_DOWN],
  [{ t: 7.2, at: spawnAt() }, CONFIG.CHASE.down],
  [{ t: 8.4, at: FACING_WATCHERS }, CONFIG.CHASE.down],
  [{ t: ARRIVAL_LENGTH, at: FACING_WATCHERS }, CONFIG.CHASE.down],
];

/** Rook sets his tool down, then walks over: the walk's pace is a brisk one, so he reaches the player with the scene's last seconds to speak in. */
const TOOL_DOWN = 9.8;
const ROOK_SETS_OFF = 11.2;
const ROOK_PACE = 1.8;
const ROOK_SPEAKS = 22;
/** Rook's place, this far ahead of the watchers' front row; and where he stops, this far in front of you on the hand-back spot. */
const ROOK_AHEAD = 1.2;
const ROOK_STOPS = 2.2;
const ROOK_AT_YOU: At = spawnAt(ROOK_STOPS);
/**
 * When Rook reaches you: his walk is straight along the line through the hand-back spot (both his place and his stop
 * are on it), WATCH_DIST from the hatch's middle less his place ahead of the row and his stop in front of you, at his
 * pace. A test checks it against the scene's own walk.
 */
const ROOK_REACHES_YOU = ROOK_SETS_OFF + (WATCH_DIST - ROOK_AHEAD - ROOK_STOPS) / ROOK_PACE;
/** The third camera eases from the chase behind you to the talk's framing over this long, ending as Rook reaches you. */
const TO_TALK = 3;

/**
 * The talk's own framing (game/chase ChaseRig.talk, from CONFIG.CHASE as it computes it: a scene never imports the
 * game), on its right-hand side, as the yard has no wall in it: you at `you` turned to `partner`, the camera `talk.dist`
 * m from the midpoint between you, `talk.angle`° off the line through you both on the side behind you, at the standing
 * eye, looking at the midpoint `talk.lookUp` m up (R16). Both are in the rim's frame, where a quarter turn clockwise of
 * the way (fwd, right) is (−right, fwd). Rook's talk opens as the arrival ends, so its first frame is the scene's last (R12).
 */
function talkFraming(t: number, you: At, partner: At): CamKey {
  const yf = you.fwd ?? 0, yr = you.right ?? 0, pf = partner.fwd ?? 0, pr = partner.right ?? 0;
  const len = Math.hypot(pf - yf, pr - yr), df = (pf - yf) / len, dr = (pr - yr) / len, mf = (yf + pf) / 2, mr = (yr + pr) / 2;
  const { dist, angle, lookUp } = CONFIG.CHASE.talk, back = dist * Math.cos((angle * Math.PI) / 180), aside = dist * Math.sin((angle * Math.PI) / 180);
  return {
    t,
    eye: { ref: RIM, fwd: mf - df * back - dr * aside, right: mr - dr * back + df * aside, up: CONFIG.PLAYER.eye },
    look: { ref: RIM, fwd: mf, right: mr, up: lookUp },
  };
}

/**
 * The arrival's third camera: the chase behind each "you" key through your turn to the watchers, held there while Rook
 * walks over, then eased round to the talk's framing of you and him as he reaches you, and held on it to the end.
 */
const ARRIVAL_THIRD_CAMERA: readonly CamKey[] = (() => {
  const behind = ARRIVAL_YOU.slice(0, -1).map(([k, down]) => chaseBehind(k, down));
  const turned = behind[behind.length - 1];
  return [
    ...behind,
    { ...turned, t: ROOK_REACHES_YOU - TO_TALK },
    talkFraming(ROOK_REACHES_YOU, FACING_WATCHERS, ROOK_AT_YOU),
    talkFraming(ARRIVAL_LENGTH, FACING_WATCHERS, ROOK_AT_YOU),
  ];
})();

const arrival: ThirdScene = {
  id: 'arrival',
  length: ARRIVAL_LENGTH,
  letterbox: true,
  // Rook stands in front of the watchers, with two more who have a word; the rest of the watchers come from the beat's site.
  cast: [
    { who: 'rook', at: watcherAt(0, ROOK_AHEAD) },
    { who: 'mara', at: watcherAt(-2.5, 1) },
    { who: 'kit', at: watcherAt(2.5, 1) },
  ],
  crowd: { at: watcherAt(), rows: 3, gap: 1.1, motion: 'idle' },
  // The hatch is open on an empty sky; the camera climbs out alone onto the grass and turns to the people across the base.
  camera: [
    { t: 0, eye: inCar(), look: inCar(EYE + 8, 0.6) },
    { t: 2.6, eye: inCar(), look: inCar(EYE + 8, 0.6) },
    { t: ON_RIM, eye: { ref: RIM, fwd: 0.4, up: EYE + 0.5 }, look: { ref: RIM, fwd: 9, up: EYE } },
    { t: ON_GRASS, eye: spawnAt(), look: watcherAt(0, 0, EYE) },
    { t: ARRIVAL_LENGTH, eye: spawnAt(), look: watcherAt(0, 0, EYE) },
  ],
  marks: [
    // He puts his tool down, and walks over to stand an arm's length and a bit from the newcomer, facing them.
    { who: 'rook', t: TOOL_DOWN, motion: 'pickUp' },
    { who: 'rook', t: ROOK_SETS_OFF, to: ROOK_AT_YOU, speed: ROOK_PACE, then: 'talk', face: spawnAt() },
  ],
  lines: [
    { t: 1.4, who: 'you', text: 'Sky. And nobody at the edge.' },
    { t: 4.6, who: 'you', text: "I don't know where this is." },
    { t: 7.2, who: 'you', text: 'So many of them. All watching.' },
    { t: 9.4, who: 'kit', text: 'Another one.' },
    { t: 12, who: 'mara', text: "He's coming over. Nobody move." },
    { t: ROOK_SPEAKS, who: 'rook', text: "Easy. You're all right. I'm Rook." },
  ],
  cues: [
    { t: 0, kind: 'lights', level: 1, over: 0 },
    { t: 0, kind: 'prop', id: 'shaft', state: 'off', at: inCar() },
    { t: 0, kind: 'prop', id: 'cage', state: 'open', at: inCar() },
    { t: 6.8, kind: 'sound', id: 'murmur', at: watcherAt() },
  ],
  endAt: FACING_WATCHERS,
  third: { you: ARRIVAL_YOU.map(([k]) => k), camera: ARRIVAL_THIRD_CAMERA },
};

export const OPENING_SCENES: Partial<Record<SceneId, Scene>> & { trailer: ThirdScene; arrival: ThirdScene } = { trailer, arrival };

import { CONFIG } from '../../config';
import { WALL_FACE } from '../../core/grid';
import type { SceneId } from '../ids';
import { atFace, type At, type CamKey, type Scene, type SceneCue } from '../scene';

// Act 2's scenes (the rescue, beat 8): Ivo under the stone, the dead end and the slab, the two dawns at the cache, and
// the walk home through the gate. Each is placed from the anchors the rescue's beats give it (src/story/beats/rescue.ts):
//   rescueFound  `site` (the stone's cell) and `cache`, the player within RESCUE.reach of him;
//   cacheSettle  `site` and `cache`, the player at the slab;
//   dawnSafe     `cache` only: a cut-away to the cache, wherever the player is (awake: no bed is offered while he is in it);
//   dawnLost     `site`, the place he spent the night, read from its way out as the cache is (his cache, or his own cell if
//                he was lost where he lay), and `cache` only when it was his cache: a cut-away there, wherever the player is
//                (asleep, perhaps, since the loss), with the slab standing only at a cache;
//   rescueHome   a crowd only, the player just through the gate, walking inward.
// They import from `../scene` only, never from `./index`.
//
// The cache is a dead end with one way out, and its `cache` anchor faces out of that mouth: `fwd` runs out of the dead end,
// along the corridor, and `right` is to the left of someone looking into the cell. The slab stands across the mouth.
// The slab's and the stone's yaw follow Task 18's prop frame (render/storyProps: +z is the way through). A prop cue's `At`
// is in the people's frame, and `sceneFrame` converts it into the prop frame (scene.ts `propYawFromScene`), so a slab put
// at the cache anchor with no `turn` stands exactly where beats/rescue's `slabPose` puts the world's.

const EYE = CONFIG.PLAYER.eye;
const HALF_TURN = Math.PI;

// --- The cache --------------------------------------------------------------------------------------------------------

/** Where Ivo lies from the cache cell's centre, and how far the slab stands inside the cell's wall face: beats/rescue's CACHE_DEPTH and SLAB_INSET (a test pins both). */
const CACHE_DEPTH = 0.8;
const SLAB_INSET = 0.15;
/** The cell's wall face, across the mouth, along the cache anchor's `fwd`, and the slab, which stands just inside it. */
const MOUTH = CACHE_DEPTH + WALL_FACE;
const SLAB_FWD = MOUTH - SLAB_INSET;
/**
 * The corridor outside the mouth, where a camera stands on its line: close to the slab, and as far out as is safe. The
 * cell beyond the mouth has its centre a cell's length from the cache cell's (CACHE_DEPTH + CELL from the anchor), and
 * its far wall may be shut, so nothing stands more than 0.4 m past that centre.
 */
const OUTSIDE_NEAR = MOUTH + 1.05;
const OUTSIDE_FAR = CACHE_DEPTH + CONFIG.CELL + 0.4;

const cache = (fwd = 0, right = 0, up?: number, turn?: number): At => ({ ref: 'cache', fwd, right, up, turn });
/** The slab itself, across the mouth. */
const slabAt = (up?: number): At => cache(SLAB_FWD, 0, up);
/** Looking into the cache from outside: the way a person standing in its corridor faces. */
const intoCache = HALF_TURN;

const slab = (t: number, state: 'open' | 'shut'): SceneCue => ({ t, kind: 'prop', id: 'slab', state, at: slabAt() });
const dawnCard = (t: number, text = 'Dawn, at the cache.'): SceneCue => ({ t, kind: 'card', text, for: 3 });

/** The last key of a cut-away: back at the player's eye, wherever that is, cut to under the fade. */
const backToPlayer = (t: number): CamKey => ({ t, eye: { ref: 'player' }, look: { ref: 'player', fwd: 5 }, cut: true });

// --- Ivo under the stone ----------------------------------------------------------------------------------------------

const FOUND_LENGTH = 27.2;
/** The player's eye drops this low to look at him (a kneel), from the second key to the one before the last. */
const KNEEL = 1.15;

const rescueFound: Scene = {
  id: 'rescueFound',
  length: FOUND_LENGTH,
  letterbox: true,
  // He lies where the stone came down, turned to whoever reached him.
  cast: [{ who: 'ivo', at: { ref: 'site' }, motion: 'hurt' }],
  // Filmed from where the player stands (they can be on any side of him), who looks, kneels and stands up again.
  camera: [
    { t: 0, eye: { ref: 'player' }, look: { ref: 'site', up: 0.7 } },
    { t: 3, eye: { ref: 'player', up: KNEEL }, look: { ref: 'site', up: 0.45 }, fov: 62 },
    { t: 23.2, eye: { ref: 'player', up: KNEEL }, look: { ref: 'site', up: 0.45 }, fov: 62 },
    { t: FOUND_LENGTH, eye: { ref: 'player' }, look: { ref: 'site', up: 1 } },
  ],
  marks: [{ who: 'ivo', t: 0, face: { ref: 'player' } }],
  // The board had him running another zone, and he is found in the player's (P4-X71): he says he went off his own line,
  // which is true whichever zone this is, his or theirs.
  lines: [
    { t: 0.8, who: 'you', text: "Ivo. It's me, I'm here." },
    { t: 3.2, who: 'ivo', text: "Of course it's you. Nobody else is daft enough to be out this late." },
    { t: 8.2, who: 'ivo', text: 'I went off my line. Stupid.' },
    { t: 10.3, who: 'ivo', text: "A wall let go right behind me. Don't bother with the stone. I tried it all afternoon." },
    { t: 16.3, who: 'you', text: 'How long have you been down here?' },
    { t: 18.9, who: 'ivo', text: 'Long enough to learn every crack in this wall. It is a short list.' },
    { t: 23.6, who: 'ivo', text: 'Listen. Before you decide anything, listen to me.' },
  ],
  cues: [
    { t: 0, kind: 'prop', id: 'stone', state: 'fallen', at: { ref: 'site' } },
    { t: 0, kind: 'sound', id: 'cry', at: { ref: 'site' } },
  ],
};

// --- Into the dead end -------------------------------------------------------------------------------------------------

const SETTLE_LENGTH = 20;
/** Ivo's pace, leaning on the player's arm, and where he starts and the player is handed back: in the corridor outside the mouth. */
const LEANING = 0.8;
const IVO_FROM = OUTSIDE_NEAR + 0.4;
const PLAYER_OUT = OUTSIDE_NEAR + 1.0;
/** The slab is dragged across between these: the scrape begins, and the slab stands shut. */
const DRAG_FROM = 11.2;
const SHUT_AT = 12.8;

/** An eye on the corridor's line, `fwd` out of the dead end (the player's when `up` is left out). */
const outsideEye = (fwd: number, up?: number): At => cache(fwd, 0, up);

const cacheSettle: Scene = {
  id: 'cacheSettle',
  length: SETTLE_LENGTH,
  letterbox: true,
  // He comes in from the corridor, leaning, to the place the cache holds, and sits.
  cast: [{ who: 'ivo', at: cache(IVO_FROM, 0, undefined, intoCache), motion: 'walk' }],
  camera: [
    { t: 0, eye: outsideEye(PLAYER_OUT), look: cache(IVO_FROM - 0.5, 0, 1) },
    { t: 4, eye: outsideEye(PLAYER_OUT), look: cache(0, 0, 0.9) },
    { t: 9, eye: outsideEye(PLAYER_OUT), look: slabAt(1) },
    // In close to drag the slab, then back out to the corridor.
    { t: DRAG_FROM, eye: outsideEye(OUTSIDE_NEAR + 0.2, EYE - 0.1), look: slabAt(1) },
    { t: SHUT_AT + 2.5, eye: outsideEye(PLAYER_OUT), look: slabAt(1.1) },
    { t: SETTLE_LENGTH, eye: outsideEye(PLAYER_OUT), look: slabAt(EYE) },
  ],
  marks: [{ who: 'ivo', t: 0, to: cache(), speed: LEANING, then: 'sit', face: cache(PLAYER_OUT) }],
  lines: [
    { t: 0.8, who: 'you', text: 'Easy. Lean on me. Nearly there.' },
    { t: 5.2, who: 'ivo', text: "Old wayfinders' hole. One bed, no window, and a door heavier than I am." },
    { t: 10, who: 'you', text: "I'll be right outside." },
    { t: 13.8, who: 'ivo', text: "Keep it quiet out there. They go where the noise is. And don't be noble about it." },
  ],
  cues: [
    slab(0, 'open'),
    { t: DRAG_FROM, kind: 'sound', id: 'slab', at: slabAt() },
    slab(SHUT_AT, 'shut'),
  ],
  // Handed back in the corridor outside, facing the slab, never in the cell the slab has just closed.
  endAt: cache(PLAYER_OUT, 0, undefined, intoCache),
};

// --- The mornings at the cache -----------------------------------------------------------------------------------------

/**
 * A cut-away: black at once, the cache coming up out of it, and at the end black again; under the black the camera cuts to
 * the player's eye (and the light is the world's again), and the scene fades up on them, so it ends clear on the eye.
 */
const DAWN_FADE_IN = 1.4;
const DAWN_FADE_OUT = 1.2;
const FADE_BACK = 1.2;

/** The cut-away's last cues: out to black ending at `cut`, the light restored under it, and up again on the player. */
const cutBack = (cut: number): SceneCue[] => [
  { t: cut - DAWN_FADE_OUT, kind: 'fade', to: 1, over: DAWN_FADE_OUT },
  { t: cut, kind: 'lights', level: 1, over: 0 },
  { t: cut, kind: 'fade', to: 0, over: FADE_BACK },
];

const DAWN_SAFE_CUT = 19;
const SLAB_PUSHED = 4.2;
const IVO_STANDS = 4.6;
const IVO_OUT = 5.6;
/** Where he stops: just outside the mouth, to wait for the player. */
const IVO_WAITS = MOUTH + 0.9;

const dawnSafe: Scene = {
  id: 'dawnSafe',
  length: DAWN_SAFE_CUT + FADE_BACK,
  letterbox: true,
  // He has sat the night out behind the slab. The player is not in view: they may be at the cache, elsewhere in the maze, or
  // awake in the base (no bed is offered while he is in the cache, so nobody slept through his night).
  cast: [{ who: 'ivo', at: cache(), motion: 'sit' }],
  camera: [
    { t: 0, eye: outsideEye(OUTSIDE_FAR), look: slabAt(1) },
    { t: DAWN_SAFE_CUT - DAWN_FADE_OUT, eye: outsideEye(OUTSIDE_NEAR + 0.8), look: slabAt(1.1) },
    backToPlayer(DAWN_SAFE_CUT),
  ],
  marks: [
    // He gets up, drags the slab aside from the inside by its ring, and walks out into the light.
    { who: 'ivo', t: IVO_STANDS, motion: 'idle', face: cache(OUTSIDE_FAR) },
    { who: 'ivo', t: IVO_OUT, to: cache(IVO_WAITS), speed: 0.7, then: 'idle', face: cache(OUTSIDE_FAR) },
  ],
  // What he says is true whoever is, or is not, out there: he was alone in the dark, and he waits for whoever comes.
  lines: [
    { t: 5, who: 'ivo', text: 'Morning. I did not think I would see another.' },
    { t: 8.4, who: 'ivo', text: 'I heard things moving out there all night. Nothing got in.' },
    { t: 12.8, who: 'ivo', text: "I'll wait right here. I've learned my lesson about going alone." },
  ],
  cues: [
    { t: 0, kind: 'fade', to: 1, over: 0 },
    { t: 0, kind: 'lights', level: 0.3, over: 0 },
    slab(0, 'shut'),
    { t: 0.4, kind: 'fade', to: 0, over: DAWN_FADE_IN },
    { t: 0.4, kind: 'lights', level: 0.7, over: 10 },
    dawnCard(1),
    { t: IVO_STANDS - 0.8, kind: 'sound', id: 'slab', at: slabAt() },
    slab(SLAB_PUSHED, 'open'),
    ...cutBack(DAWN_SAFE_CUT),
  ],
};

const DAWN_LOST_CUT = 17;
/**
 * Where he spent the night, measured as the cache is (its `site` faces out of the way in): his cache, or his own cell when
 * he was lost where he lay. The same shots fit both: from the corridor outside, in through the way in, to where he was.
 */
const held = (fwd = 0, right = 0, up?: number): At => ({ ref: 'site', fwd, right, up });

const dawnLost: Scene = {
  id: 'dawnLost',
  length: DAWN_LOST_CUT + FADE_BACK,
  letterbox: true,
  // Nobody: where he spent the night is empty but for his map tube (the slab open, if it was his cache). He got away to a
  // gate in the night, hurt (beats/rescue dawnLost); the player does not know that yet.
  cast: [],
  camera: [
    { t: 0, eye: held(OUTSIDE_FAR), look: held(SLAB_FWD, 0, 1) },
    { t: 5, eye: held(OUTSIDE_NEAR), look: held(MOUTH - 1.15, 0, 0.8) },
    // Slowly in through the way in to the bare floor where he was.
    { t: DAWN_LOST_CUT - DAWN_FADE_OUT - 2, eye: held(MOUTH - 0.95, 0, EYE - 0.2), look: held(-0.2, 0, 0.1) },
    { t: DAWN_LOST_CUT - DAWN_FADE_OUT, eye: held(MOUTH - 0.95, 0, EYE - 0.2), look: held(-0.2, 0, 0.1) },
    backToPlayer(DAWN_LOST_CUT),
  ],
  marks: [],
  // True wherever the player is and wherever he was lost: they name no slab and no cache, and they hope; he is alive.
  lines: [
    { t: 5.2, who: 'you', text: "He isn't here." },
    { t: 8, who: 'you', text: "His map tube. He'd never leave that." },
    { t: 10.6, who: 'you', text: 'Let him have made it to a gate.' },
  ],
  cues: [
    { t: 0, kind: 'fade', to: 1, over: 0 },
    { t: 0, kind: 'lights', level: 0.25, over: 0 },
    // The slab stands only at a cache the beat gives: a loss where he lay has none.
    slab(0, 'open'),
    // His map tube, on the bare floor where he was: the camera comes down to it.
    { t: 0, kind: 'prop', id: 'tube', state: 'lying', at: held(-0.2, 0.25) },
    { t: 0.4, kind: 'fade', to: 0, over: DAWN_FADE_IN },
    // The light never comes fully up.
    { t: 0.4, kind: 'lights', level: 0.55, over: 12 },
    dawnCard(1, 'Dawn, where Ivo was.'),
    ...cutBack(DAWN_LOST_CUT),
  ],
};

// --- Home --------------------------------------------------------------------------------------------------------------

const HOME_LENGTH = 24;
/** The player is just inside the gate and walking inward, so the base is `fwd` of them: the crowd comes out along the path to this far from them. */
const CROWD_FAR = 9;
const CROWD_NEAR = 4.6;
const CROWD_SETS_OFF = 1.2;
/** Ivo follows 1.2 m behind (ESCORT.spacing) and walks on to this spot, just ahead of the player and to one side. */
const IVO_BEHIND = -1.2;
const IVO_MEETS: At = { ref: 'player', fwd: 2.2, right: 0.8 };

const rescueHome: Scene = {
  id: 'rescueHome',
  length: HOME_LENGTH,
  letterbox: true,
  cast: [{ who: 'ivo', at: { ref: 'player', fwd: IVO_BEHIND }, motion: 'walk' }],
  // Whoever is in the base comes to the gate, facing the two of them: it is a crowd, so no one is named.
  crowd: {
    at: { ref: 'player', fwd: CROWD_FAR, turn: HALF_TURN },
    to: { ref: 'player', fwd: CROWD_NEAR, turn: HALF_TURN },
    t: CROWD_SETS_OFF,
    rows: 3,
    gap: 1.1,
    motion: 'walk',
  },
  // The player's eye the whole way: looking in at the people coming, then round at him, then back to the crowd.
  camera: [
    { t: 0, eye: { ref: 'player' }, look: { ref: 'player', fwd: CROWD_FAR, up: 1.5 } },
    { t: 5, eye: { ref: 'player' }, look: { ref: 'player', fwd: CROWD_NEAR, up: 1.5 } },
    { t: 9, eye: { ref: 'player' }, look: atFace(IVO_MEETS) },
    { t: 17, eye: { ref: 'player' }, look: { ref: 'player', fwd: CROWD_NEAR - 1, up: 1.4 } },
    { t: HOME_LENGTH, eye: { ref: 'player' }, look: { ref: 'player', fwd: CROWD_NEAR, up: EYE } },
  ],
  marks: [{ who: 'ivo', t: 0, to: IVO_MEETS, speed: 0.9, then: 'idle', face: { ref: 'player', fwd: CROWD_NEAR } }],
  lines: [
    { t: 1, who: { crowd: 0 }, text: "Two! There's two of them!" },
    { t: 3.4, who: { crowd: 1 }, text: "He's walking. Look, he's walking!" },
    { t: 6.4, who: 'ivo', text: "Don't all rush me at once. I'm in one piece. Mostly." },
    { t: 11, who: 'ivo', text: '{name} came out for me when nobody else could.' },
    { t: 16.4, who: { crowd: 2 }, text: 'Get him sat down. Get him some water.' },
    { t: 20.2, who: 'you', text: 'Look after him.' },
  ],
  cues: [
    { t: 0.4, kind: 'sound', id: 'murmur', at: { ref: 'player', fwd: CROWD_FAR } },
    { t: 4.6, kind: 'sound', id: 'crowd', at: { ref: 'player', fwd: CROWD_NEAR } },
  ],
};

export const ACT2_SCENES: Partial<Record<SceneId, Scene>> = { rescueFound, cacheSettle, dawnSafe, dawnLost, rescueHome };

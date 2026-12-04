import { CONFIG } from '../../config';
import { BASE_PROPS, SPAWN } from '../../core/baseLayout';
import { atFace, type At, type Scene } from '../scene';
import type { SceneId } from '../ids';

// The opening's scene (beats 1 and 2): Found. You wake on your back in the maze, in the corridor outside the south gate;
// Cass (it is her gate) finds you and calls Mara, who gets you up and walks you to the gate. Then a cut to the yard,
// where everyone watches and Rook walks over. It is placed from the base's own places (never a world coordinate), so it
// fits every seed, and needs no site point but the beat's crowd. It imports from `../scene` only, never from `./index`.

const EYE = CONFIG.PLAYER.eye;
const HATCH = BASE_PROPS.find((p) => p.id === 'cage')!;

/** The step round the hatch's rim, as people/places has it (`RIM_OUT`): the rim's slots stand this far out from its faces. */
const RIM_STEP = 0.7;

/** The rim's south slot, facing south; `fwd` runs south from it, `right` west. Slot 1 is the west rim, facing east. */
const RIM: At['ref'] = { place: 'cage', slot: 0 };
const WEST_RIM: At['ref'] = { place: 'cage', slot: 1 };
/** From the hatch's centre to a rim slot. */
const RIM_BACK = HATCH.d / 2 + RIM_STEP;
/** From the rim to where a New Game puts the player (SPAWN), south of the hatch. */
const SPAWN_OUT = SPAWN.z - HATCH.z - RIM_BACK;
/** How far west of the hatch's centre the watchers stand, in metres: across the yard, a walk for Rook. */
const WATCH_DIST = 16;
const WATCH_OUT = WATCH_DIST - RIM_BACK;

/** A spot by the player's end spot: `right` m west of it and `ahead` m south, measured from the rim. */
const spawnAt = (right = 0, up?: number, ahead = 0): At => ({ ref: RIM, fwd: SPAWN_OUT + ahead, right, up });
/** A spot in the watchers' front row: `across` m south of the line through the player's end spot (z = SPAWN.z), `ahead` m east of the row. */
const watcherAt = (across = 0, ahead = 0, up?: number): At => ({ ref: WEST_RIM, fwd: -WATCH_OUT + ahead, right: SPAWN.z - HATCH.z + across, up });

// --- The corridor ---------------------------------------------------------------------------------------------------

/**
 * The maze cell just outside the south gate, its slot facing out of the base (south): `fwd` runs away from the gate,
 * `right` west. The cell is one CELL across, so everything here stays within a metre or so of its middle.
 */
const OUT: At['ref'] = { place: 'outS', slot: 0 };
/** Where you lie: a metre on from the slot, about three from the gate, inside the cell whatever its far wall is. */
const LIE_AT = 1;
const lying = (up: number): At => ({ ref: OUT, fwd: LIE_AT, up });
/** Cass comes out of the gate and stands over you; Mara kneels at your side, off the line from you to the gate. */
const CASS_BY: At = { ref: OUT, fwd: -0.4, right: 1.3 };
const MARA_BY: At = { ref: OUT, fwd: 0.3, right: 0.9 };
/** Where Cass starts, just inside her gate, and Mara, in the yard a few steps off it. */
const CASS_FROM: At = { ref: { place: 'gateS', slot: 1 } };
const MARA_FROM: At = { ref: { place: 'gateS', slot: 0 }, fwd: -3, right: 3 };

const FOUND_LENGTH = 24;
/** The corridor goes to black here; the cut to the yard comes under it, and the yard comes up from it. */
const BLACK_FROM = 12;
const BLACK_OVER = 0.6;
const CUT = 12.8;
/** Under the black, Cass and Mara are put by your side in the yard (a walk too quick to be a walk, never seen). */
const MOVE_UNDER = BLACK_FROM + BLACK_OVER + 0.05;
const UNSEEN_PACE = 1000;
/** Rook sets his tool down, then walks over at a brisk pace, there with the scene's last seconds to speak in. */
const TOOL_DOWN = 13.4;
const ROOK_SETS_OFF = 14.4;
const ROOK_PACE = 2;
const ROOK_SPEAKS = 21;
/** Where Rook stops: an arm's length and a bit west of the player, between them and the watchers. */
const ROOK_STOP = spawnAt(2.2);

const found: Scene = {
  id: 'found',
  length: FOUND_LENGTH,
  letterbox: true,
  // Cass and Mara in the corridor; Rook and Kit in front of the watchers across the yard. The rest of the watchers come from the beat's site.
  cast: [
    { who: 'cass', at: CASS_FROM },
    { who: 'mara', at: MARA_FROM },
    { who: 'rook', at: watcherAt(0, 1.2) },
    { who: 'kit', at: watcherAt(2.5, 2) },
  ],
  crowd: { at: watcherAt(), rows: 3, gap: 1.1, motion: 'idle' },
  camera: [
    // On your back: stone and the sky between the walls, then a turn of the head toward the gate as someone comes.
    { t: 0, eye: lying(0.3), look: { ref: OUT, fwd: -0.6, right: -1.6, up: 4.5 } },
    { t: 2.8, eye: lying(0.3), look: { ref: OUT, fwd: -0.6, right: -1.6, up: 4.5 } },
    { t: 4.2, eye: lying(0.3), look: { ref: OUT, fwd: -3.5, right: 0.8, up: 1.3 } },
    { t: 7, eye: lying(0.3), look: { ref: OUT, fwd: -3.5, right: 0.8, up: 1.3 } },
    // Mara kneels by you, gets you up, and walks you to the gate, looking into the yard and not back at the maze.
    { t: 8.2, eye: lying(0.35), look: { ...MARA_BY, up: 1.1 } },
    { t: 9.4, eye: lying(0.35), look: { ...MARA_BY, up: 1.1 } },
    { t: 10.8, eye: lying(EYE), look: atFace(MARA_BY) },
    { t: BLACK_FROM + BLACK_OVER, eye: { ref: OUT, fwd: -1 }, look: { ref: OUT, fwd: -9 } },
    // The yard: you stand at SPAWN, the watchers across from you, and Rook comes.
    { t: CUT, cut: true, eye: spawnAt(), look: watcherAt(0, 0, EYE) },
    { t: 17, eye: spawnAt(), look: watcherAt(0, 6, EYE) },
    { t: 20.7, eye: spawnAt(), look: atFace(ROOK_STOP) },
    { t: FOUND_LENGTH, eye: spawnAt(), look: atFace(ROOK_STOP) },
  ],
  marks: [
    // Cass jogs out of her gate, sees you, and calls back over her shoulder; then she looks down at you.
    { who: 'cass', t: 3.2, to: CASS_BY, speed: 2.4, motion: 'jog', then: 'idle', face: MARA_FROM },
    { who: 'cass', t: 7, face: lying(0) },
    // Mara runs over and bends to you, then stands as you do.
    { who: 'mara', t: 5.8, to: MARA_BY, speed: 3.2, motion: 'jog', then: 'pickUp', face: lying(0) },
    { who: 'mara', t: 9.4, motion: 'idle' },
    // Under the black, both are put by your side in the yard, facing the watchers.
    { who: 'cass', t: MOVE_UNDER, to: spawnAt(0.6, undefined, -1.6), speed: UNSEEN_PACE, then: 'idle', face: watcherAt() },
    { who: 'mara', t: MOVE_UNDER, to: spawnAt(0.6, undefined, 1.6), speed: UNSEEN_PACE, then: 'idle', face: watcherAt() },
    // Rook puts his tool down, and walks over to stand in front of you.
    { who: 'rook', t: TOOL_DOWN, motion: 'pickUp' },
    { who: 'rook', t: ROOK_SETS_OFF, to: ROOK_STOP, speed: ROOK_PACE, then: 'talk', face: spawnAt() },
  ],
  lines: [
    { t: 0.9, who: 'you', text: 'Stone. Roots in the stone.' },
    { t: 2.8, who: 'you', text: 'Where is this? How did I get here?' },
    { t: 5.2, who: 'cass', text: 'Mara! Here, by the wall!' },
    { t: 8.3, who: 'mara', text: 'Another one. Can you stand? Slowly.' },
    { t: 10.8, who: 'mara', text: "Don't look back at it. The gate's just there." },
    { t: 14.2, who: 'you', text: 'So many of them. All watching.' },
    { t: 16.6, who: 'kit', text: 'Found in the maze, like the rest of us.' },
    { t: ROOK_SPEAKS, who: 'rook', text: "Easy. You're all right. I'm Rook." },
  ],
  cues: [
    // Black, a breath, and your eyes open slowly on the corridor.
    { t: 0, kind: 'fade', to: 1, over: 0 },
    { t: 0, kind: 'lights', level: 1, over: 0 },
    { t: 0.3, kind: 'fade', to: 0, over: 1.4 },
    { t: 0.4, kind: 'sound', id: 'breath' },
    // Black again for the cut, and the yard comes up out of it with the watchers' murmur.
    { t: BLACK_FROM, kind: 'fade', to: 1, over: BLACK_OVER },
    { t: CUT, kind: 'fade', to: 0, over: 0.9 },
    { t: CUT + 0.2, kind: 'sound', id: 'murmur', at: watcherAt() },
  ],
  // The rim faces south, so a quarter turn to its right faces west: the watchers.
  endAt: { ...spawnAt(), turn: Math.PI / 2 },
};

export const OPENING_SCENES: Partial<Record<SceneId, Scene>> = { found };

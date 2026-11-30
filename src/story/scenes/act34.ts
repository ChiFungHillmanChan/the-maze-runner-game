import { CONFIG } from '../../config';
import { ANCHOR_OFFSET, WALL_FACE } from '../../core/grid';
import type { PlaceId } from '../../people/places';
import type { SceneId } from '../ids';
import type { At, CamKey, Scene, SceneCue } from '../scene';

// Acts 3 and 4 (spec §7 beats 11, 13, 14 and 15): the Husk burning in the trap, the core going into the door, the
// council, the gates jammed open, and the column walking out into the morning. Each is placed from the site its beat
// hands it (`trap`, `socket`, `campfire`, `gate`, `exit` and `beyond`) and from the base's own places, never from a
// world coordinate. They never import from `./index` (the scene format is `../scene`).
//
// The council and the ending are for people, not for a leader: short exchanges, a doubt or two, no speech and no
// charge. Rook is in the council's crowd (the beat stands everyone present there), so nobody is cast; the ending's only
// actors are the people who got out. The crowd's voices are `{ crowd: n }`, whoever stands there.

/** Where the player stands when a scene hands back and looks straight ahead: the end spot's own eye. */
const player = (fwd = 0, right = 0): At => ({ ref: 'player', fwd, right });

/** A shot that ends the scene on the end spot's own eye, `ahead` m the way it faces, so control comes back without a turn. */
const handBack = (t: number, spot: At['ref'] = 'player', cut = false, ahead = 4): CamKey => ({ t, cut, eye: { ref: spot }, look: { ref: spot, fwd: ahead } });

/** A dip and recovery of the world's light: flame and the core's glow, never a steady change. */
const flicker = (t: number, ...levels: number[]): SceneCue[] => levels.map((level, i): SceneCue => ({ t: t + i * 0.15, kind: 'lights', level, over: 0.05 }));

// --- The Husk burns (beat 11) --------------------------------------------------------------------------------------

/** The trap's site faces out of the dead end through its one open side: the camera stands in the dead end, behind the fire. */
const BEHIND_FIRE = 1.3;
const BURN_LENGTH = 12.2;
/** The scene cuts away to the trap, and cuts back to the player under a short blink, so the hand-back is on the player's own eye. */
const BURN_CUT_BACK = 10.6;

const huskBurns: Scene = {
  id: 'huskBurns',
  length: BURN_LENGTH,
  letterbox: true,
  cast: [],
  camera: [
    { t: 0, eye: { ref: 'trap', fwd: -BEHIND_FIRE }, look: { ref: 'trap', fwd: 2.5, up: 0.7 } },
    { t: 6, eye: { ref: 'trap', fwd: -BEHIND_FIRE + 0.2, right: 0.4 }, look: { ref: 'trap', fwd: 0.5, up: 0.8 } },
    handBack(BURN_CUT_BACK, 'player', true),
    handBack(BURN_LENGTH),
  ],
  marks: [],
  lines: [
    { t: 0.6, who: 'you', text: "It followed the smoke. It's right there." },
    { t: 4.4, who: 'you', text: 'Root and stone. Burn, then.' },
    { t: 7.0, who: 'you', text: 'The fire is dying down. Look in the ash.' },
  ],
  cues: [
    { t: 0, kind: 'prop', id: 'trap', state: 'lit' },
    { t: 0, kind: 'sound', id: 'fire', at: { ref: 'trap' } },
    // It steps into the light, and the whole dead end goes up at once.
    { t: 3.4, kind: 'sound', id: 'blaze', at: { ref: 'trap' } },
    { t: 3.4, kind: 'flash', over: 0.5 },
    { t: 3.5, kind: 'sound', id: 'burn', at: { ref: 'trap' } },
    ...flicker(3.3, 0.55, 1, 0.5, 1),
    // The fire dies down on a glowing core in the ash.
    { t: 6.4, kind: 'prop', id: 'trap', state: 'burnt' },
    // The core drops only on the burn that gives one: the beat passes `site` then (where it falls) and not on a later burn, so
    // a burn with no `site` places no core.
    { t: 6.6, kind: 'prop', id: 'core', state: 'loose', at: { ref: 'site' } },
    { t: 6.6, kind: 'sound', id: 'coreHum', at: { ref: 'trap' } },
    // A blink for the cut back to the player.
    { t: BURN_CUT_BACK - 0.6, kind: 'fade', to: 1, over: 0.5 },
    { t: BURN_CUT_BACK, kind: 'fade', to: 0, over: 0.7 },
  ],
};

// --- The core door (beat 11) ---------------------------------------------------------------------------------------

/**
 * The socket's wall face, m ahead of its use point: the plate and the core stand there, as the fire beat's own props do.
 * The use point is the cell's centre moved ANCHOR_OFFSET toward the door; the wall's face is WALL_FACE from the centre.
 */
const WALL_GAP = WALL_FACE - ANCHOR_OFFSET;
const plateAt = (up?: number): At => ({ ref: 'socket', fwd: WALL_GAP, up });
const DOOR_LENGTH = 14;

const coreDoor: Scene = {
  id: 'coreDoor',
  length: DOOR_LENGTH,
  letterbox: true,
  cast: [],
  // From beside the socket, close on its plate; the camera comes round to the player's own eye as the stone begins to move.
  camera: [
    { t: 0, eye: { ref: 'socket', fwd: -0.6, right: -0.8 }, look: plateAt(1.35) },
    { t: 7, eye: { ref: 'socket', fwd: -0.3, right: -0.5 }, look: plateAt(1.35) },
    handBack(11.5, 'player', false, 3),
    handBack(DOOR_LENGTH, 'player', false, 3),
  ],
  marks: [],
  // Stage 6: the right root wall has burnt away, and the door is under it. The cues below still set the retired socket and
  // core, which the dev shots read; the master review re-cuts them with their views.
  lines: [{ t: 0.8, who: 'you', text: 'Under the roots, a door. It was there all along.' }],
  cues: [
    { t: 0, kind: 'prop', id: 'socket', state: 'empty', at: plateAt() },
    { t: 0, kind: 'prop', id: 'core', state: 'carried', at: player(0.5) },
    { t: 0.3, kind: 'sound', id: 'coreHum', at: player() },
    { t: 3.4, kind: 'prop', id: 'core', state: 'carried', at: { ref: 'socket', fwd: -0.1 } },
    // It goes in, and the plate takes its light.
    { t: 4.4, kind: 'prop', id: 'core', state: 'socketed', at: plateAt() },
    { t: 4.4, kind: 'prop', id: 'socket', state: 'filled', at: plateAt() },
    { t: 4.4, kind: 'sound', id: 'coreHum', at: plateAt() },
    ...flicker(4.4, 0.5, 1),
    { t: 9.0, kind: 'sound', id: 'slab', at: plateAt() },
  ],
};

// --- The council (beat 13) -----------------------------------------------------------------------------------------

/**
 * The fire's ring has 18 seats, each facing the flames. The player is handed back in seat 13, on the north side; the
 * people stand across the fire from them, in a block behind seat 4 on the south side, so the camera sees all of them.
 */
const SEAT: At['ref'] = { place: 'campfire', slot: 13 };
const FAR_SEAT: At['ref'] = { place: 'campfire', slot: 4 };
/** How far behind the far seat the people's front row stands, and the middle of the block as the camera looks at it. */
const PEOPLE_BACK = 1.2;
const PEOPLE_MIDDLE: At = { ref: FAR_SEAT, fwd: -PEOPLE_BACK - 1.1, up: 1.2 };
const COUNCIL_LENGTH = 42.5;

const council: Scene = {
  id: 'council',
  length: COUNCIL_LENGTH,
  letterbox: true,
  cast: [],
  crowd: { at: { ref: FAR_SEAT, fwd: -PEOPLE_BACK }, rows: 3, gap: 1.1, motion: 'idle' },
  camera: [
    { t: 0, eye: { ref: SEAT, fwd: -1.2, right: 2.2 }, look: PEOPLE_MIDDLE },
    { t: 16, eye: { ref: SEAT, fwd: -0.4, right: 1.0 }, look: { ...PEOPLE_MIDDLE, right: 0.8 } },
    handBack(COUNCIL_LENGTH - 3, SEAT),
    handBack(COUNCIL_LENGTH, SEAT),
  ],
  marks: [],
  // The code, the door, the gates, what rule three meant, who will not come. Rook answers the doubts; he does not rally anyone.
  lines: [
    { t: 1.5, who: 'you', text: 'I know the code. All six. And I have seen the door.' },
    { t: 5.5, who: 'rook', text: 'You heard. The door is real, and it opens at night.' },
    { t: 9.5, who: { crowd: 1 }, text: 'At night. With the Husks out.' },
    { t: 12.0, who: 'you', text: 'The door only answers after dark. So the gates stay open.' },
    { t: 16.4, who: { crowd: 2 }, text: 'Open. All night. Rule three says never go out.' },
    { t: 20.1, who: 'rook', text: 'Rule three kept us alive. It never said we had to stay.' },
    { t: 24.4, who: { crowd: 3 }, text: 'And who goes? All of us?' },
    { t: 26.6, who: 'rook', text: 'Whoever wants to. Nobody gets dragged.' },
    // Said for some, not for the speaker: crowd 1 is whoever stands there, who may yet walk out in the column.
    { t: 29.7, who: { crowd: 1 }, text: "Some of us won't leave the fire." },
    { t: 33.7, who: 'rook', text: 'Then you stay. Nobody here will think less of you.' },
    { t: 37.7, who: { crowd: 4 }, text: 'Ewan has firebrands ready. Three of them.' },
  ],
  cues: [{ t: 0.3, kind: 'sound', id: 'crowd', at: { ref: FAR_SEAT, fwd: -PEOPLE_BACK } }],
  endAt: { ref: SEAT },
};

// --- The final run's start (beat 14) -------------------------------------------------------------------------------

/**
 * The four gates by their places. A gate place's spots face out and stand GATE_IN m inside the opening, GATE_SIDE m to
 * either side of the way through (slot 0 to its left), so `through` runs down the middle of the opening: `fwd` m past
 * the opening, with 0 at it. The yaw of the spot is the gate's own, and a timber beam laid there lies across the way.
 */
const GATES = ['gateN', 'gateE', 'gateS', 'gateW'] as const satisfies readonly PlaceId[];
const GATE_IN = 2;
const GATE_SIDE = 0.8;
const through = (place: PlaceId, fwd = 0, up?: number): At => ({ ref: { place, slot: 0 }, fwd: GATE_IN + fwd, right: GATE_SIDE, up });

/** Each gate is shown for this long, from the cut to the next; the beam goes in this long after the cut. */
const GATE_SHOT = 3.4;
const BEAM_IN = 0.7;
const FIRST_SHOT = 4.3;
const BACK_AT_THE_GATE = FIRST_SHOT + GATES.length * GATE_SHOT;
const START_LENGTH = 29.2;

/** One gate: cut to it, 3.6 m inside the opening and looking at it, and edge a little closer. */
const gateShot = (t: number, place: PlaceId): CamKey[] => [
  { t, cut: true, eye: through(place, -3.6), look: through(place, 0, 1.4) },
  { t: t + GATE_SHOT - 0.2, eye: through(place, -2.6), look: through(place, 0, 1.4) },
];

const finalStart: Scene = {
  id: 'finalStart',
  length: START_LENGTH,
  letterbox: true,
  cast: [],
  // The column forms up inside the gate, facing the player, with its back to the base.
  crowd: { at: { ref: 'gate', fwd: 2.2, turn: Math.PI }, rows: 3, gap: 1.1, motion: 'idle' },
  camera: [
    // From the player's own gate, looking out at it, and then round the four of them as the beams go in.
    { t: 0, eye: { ref: 'gate' }, look: { ref: 'gate', fwd: -CONFIG.FINAL.gateIn, up: 1.4 } },
    ...GATES.flatMap((place, i) => gateShot(FIRST_SHOT + i * GATE_SHOT, place)),
    handBack(BACK_AT_THE_GATE, 'gate', true),
    handBack(START_LENGTH, 'gate'),
  ],
  marks: [],
  // The column may be none, one or two (columnFor), and a crowd line nobody stands to say is dropped: so the player's own
  // lines read true alone and answer no one, and a question is only ever answered by someone further down the column.
  lines: [
    { t: 1.0, who: 'you', text: 'Dusk. And nobody is shutting the gates.' },
    { t: 8.0, who: { crowd: 0 }, text: 'Four gates, four beams. Nothing swings shut.' },
    { t: 18.5, who: { crowd: 2 }, text: "That's all of them held, then." },
    { t: 21.0, who: 'you', text: 'No turning back tonight.' },
    { t: 23.6, who: { crowd: 1 }, text: "And if the door doesn't open?" },
    { t: 26.1, who: { crowd: 2 }, text: 'Then we find out together.' },
  ],
  cues: [
    { t: 0.4, kind: 'sound', id: 'crowd', at: { ref: 'gate', fwd: 2.2 } },
    // One beam, jammed into each gate in turn: the prop shows the gate the camera is at.
    ...GATES.flatMap((place, i): SceneCue[] => {
      const goes = FIRST_SHOT + i * GATE_SHOT + BEAM_IN;
      return [
        { t: goes, kind: 'prop', id: 'timber', state: 'jammed', at: through(place) },
        { t: goes, kind: 'sound', id: 'timber', at: through(place) },
      ];
    }),
    // Back at the player's own gate, its beam is in.
    { t: BACK_AT_THE_GATE, kind: 'prop', id: 'timber', state: 'jammed', at: { ref: 'gate', fwd: -CONFIG.FINAL.gateIn } },
  ],
};

// --- The ending (beat 15) ------------------------------------------------------------------------------------------

/** The player is handed back on the grass, this far on from the 'beyond' spot, ahead of the column. */
const ON_THE_GRASS = 1.5;
const END_SPOT: At['ref'] = 'beyond';
const grass = (fwd = 0, up?: number): At => ({ ref: END_SPOT, fwd, up });
const door = (fwd: number, right = 0, up?: number): At => ({ ref: 'exit', fwd, right, up });
/**
 * The people start in a compact block inside the exit cell, 4 m deep and about 3.4 m across: its front row this far
 * inside the door, FILE_ROWS rows of FILE_GAP m, so 18 people are 5 abreast (2.2 m) and 4 deep (1.65 m) and the last row is
 * still short of the cell's back wall. They walk out through the door's line, and stop on the grass this far short of
 * the 'beyond' spot (the front row there, the rest behind it), clear of where the player is handed back.
 */
const FILE_BEHIND_DOOR = 1.8;
const FILE_ROWS = 4;
const FILE_GAP = 0.55;
const FILE_SETS_OFF = 7;
const FILE_STOPS = -3;
/**
 * The camera never stands where the people do (B2-I8, and the real play's head in the lens): it waits in the doorway,
 * this far inside the door's line and in front of the block, wherever the player stood at the panel (anywhere within
 * the panel's reach, which may be behind the block's front row); then it goes out and steps off to the side of the
 * people's way, ON_THE_SIDE m from the door's axis, to watch them come through; and it comes round to the hand-back on
 * the axis only once they have stopped, short of it.
 */
const IN_THE_DOORWAY = 0.7;
const ON_THE_SIDE = 3.3;
const ENDING_LENGTH = 24;

const ending: Scene = {
  id: 'ending',
  length: ENDING_LENGTH,
  letterbox: true,
  cast: [],
  // A block that fits the exit cell and the door's width, behind the camera and out of its view until it walks out.
  crowd: { at: door(-FILE_BEHIND_DOOR), to: grass(FILE_STOPS), t: FILE_SETS_OFF, rows: FILE_ROWS, gap: FILE_GAP, motion: 'walk' },
  camera: [
    // The door is open: from the doorway the camera looks out at the light, and goes out through it.
    { t: 0, eye: door(-IN_THE_DOORWAY), look: door(6, 0, 1.4) },
    { t: 2.6, eye: door(-IN_THE_DOORWAY), look: door(7, 0, 1.2) },
    // Out on the slope, off to the side of their way, it turns to see them come through the door into the light.
    { t: FILE_SETS_OFF, eye: door(4.5, ON_THE_SIDE), look: door(-0.3, 0, 1.3) },
    { t: 11, eye: door(5, ON_THE_SIDE + 0.2), look: door(2.5, 0, 1.3) },
    // Round to the hand-back ahead of them once they have stopped, looking back at them, and then turns to the sky.
    { t: 15.5, eye: grass(ON_THE_GRASS), look: grass(FILE_STOPS, 1.2) },
    { t: 19, cut: true, eye: grass(ON_THE_GRASS), look: grass(40, 1.3) },
    { t: ENDING_LENGTH, eye: grass(ON_THE_GRASS), look: grass(40, 1.3) },
  ],
  marks: [],
  lines: [
    { t: 2.0, who: 'you', text: 'Light. Real morning light.' },
    { t: 5.4, who: { crowd: 0 }, text: "Don't stop in the doorway. Keep moving." },
    { t: 9.2, who: { crowd: 1 }, text: "I didn't know it could be this wide." },
    { t: 12.2, who: { crowd: 2 }, text: 'Is that the sun?' },
    { t: 14.4, who: { crowd: 0 }, text: "We're out." },
    { t: 19.4, who: 'you', text: 'Sky again. And still nobody at the edge.' },
  ],
  cues: [
    // The door is already down as the scene begins: the light spills in, and the grass and the sky are there to be seen.
    { t: 0.2, kind: 'prop', id: 'beyond', state: 'on' },
    { t: 0.2, kind: 'flash', over: 2.2 },
    { t: 9, kind: 'sound', id: 'crowd', at: grass() },
  ],
  endAt: grass(ON_THE_GRASS),
};

export const ACT34_SCENES: Partial<Record<SceneId, Scene>> = { huskBurns, coreDoor, council, finalStart, ending };

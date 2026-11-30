import { CONFIG } from '../../config';
import { ANCHOR_OFFSET, WALL_FACE } from '../../core/grid';
import type { PlaceId } from '../../people/places';
import type { SceneId } from '../ids';
import type { At, CamKey, Scene, SceneCue } from '../scene';

// Acts 3 and 4 (spec §7 beats 11, 13, 14 and 15): the Husk burning in the trap (retired), the door under the roots, the
// council, the gates jammed open on the exit's night, and the exit door opening on the twenty Husks. Each is placed from
// the site its beat hands it (`trap`, `socket`, `campfire`, `exit`) and from the base's own places, never from a world
// coordinate. They never import from `./index` (the scene format is `../scene`).
//
// The council is for people, not for a leader: short exchanges, a doubt or two, no speech and no charge. Rook is in the
// council's crowd (the beat stands everyone present there), so nobody is cast; a named line is said from the crowd, and
// dropped when its speaker is not there. At the exit door only Mara and Rook are cast.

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
/** The wide shot of the people across the fire, from beside the player's seat. */
const ACROSS: CamKey['eye'] = { ref: SEAT, fwd: -1.2, right: 2.2 };
const COUNCIL_LENGTH = 30;

const council: Scene = {
  id: 'council',
  length: COUNCIL_LENGTH,
  letterbox: true,
  cast: [],
  crowd: { at: { ref: FAR_SEAT, fwd: -PEOPLE_BACK }, rows: 3, gap: 1.1, motion: 'idle' },
  camera: [
    { t: 0, eye: ACROSS, look: PEOPLE_MIDDLE },
    { t: 14, eye: { ref: SEAT, fwd: -0.4, right: 1.0 }, look: { ...PEOPLE_MIDDLE, right: 0.8 } },
    handBack(COUNCIL_LENGTH - 3, SEAT),
    handBack(COUNCIL_LENGTH, SEAT),
  ],
  marks: [],
  // Stage 6: the door is found and the box is open. Rook says so, Mara names the rule of twenty, and he leaves the night
  // to his talk after it. Each speaker is in the crowd: a line nobody present can say is dropped (scene lineAt).
  lines: [
    { t: 1.5, who: 'rook', text: 'Everyone. Sit.' },
    { t: 4.0, who: 'rook', text: 'The door is found. Six glyphs, and the dial takes them.' },
    { t: 8.6, who: 'mara', text: 'And the box is open. Twenty bullets. You all heard the rule.' },
    { t: 13.4, who: 'tamsin', text: 'One for each of us.' },
    { t: 15.8, who: 'bram', text: 'And if somebody misses?' },
    { t: 18.4, who: 'mara', text: 'Then somebody stays. That is the rule of twenty.' },
    { t: 22.6, who: 'rook', text: 'We go together, or we talk again. Nobody goes alone.' },
  ],
  cues: [{ t: 0.3, kind: 'sound', id: 'crowd', at: { ref: FAR_SEAT, fwd: -PEOPLE_BACK } }],
  endAt: { ref: SEAT },
};

// --- The exit night's start (beat 14) ------------------------------------------------------------------------------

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
const BACK_AT_THE_FIRE = FIRST_SHOT + GATES.length * GATE_SHOT;
const START_LENGTH = 27;

/** One gate: cut to it, 3.6 m inside the opening and looking at it, and edge a little closer. */
const gateShot = (t: number, place: PlaceId): CamKey[] => [
  { t, cut: true, eye: through(place, -3.6), look: through(place, 0, 1.4) },
  { t: t + GATE_SHOT - 0.2, eye: through(place, -2.6), look: through(place, 0, 1.4) },
];

/**
 * Stage 6: at dusk on the chosen night everyone is at the fire (the beat's crowd: everyone present), and the four gates
 * are jammed open in turn. Then back to the fire, where Rook sends them after you. The player is handed back in the
 * council's seat, and everyone follows from there.
 */
const finalStart: Scene = {
  id: 'finalStart',
  length: START_LENGTH,
  letterbox: true,
  cast: [],
  crowd: { at: { ref: FAR_SEAT, fwd: -PEOPLE_BACK }, rows: 3, gap: 1.1, motion: 'idle' },
  camera: [
    { t: 0, eye: ACROSS, look: PEOPLE_MIDDLE },
    ...GATES.flatMap((place, i) => gateShot(FIRST_SHOT + i * GATE_SHOT, place)),
    { t: BACK_AT_THE_FIRE, cut: true, eye: ACROSS, look: PEOPLE_MIDDLE },
    handBack(START_LENGTH - 3, SEAT),
    handBack(START_LENGTH, SEAT),
  ],
  marks: [],
  lines: [
    { t: 1.0, who: 'rook', text: 'It is time. Close behind, all of you.' },
    { t: 18.5, who: 'mara', text: 'Nobody runs ahead. Nobody falls behind.' },
    { t: 21.6, who: 'ivo', text: 'The gates are held. Walk.' },
  ],
  cues: [
    { t: 0.4, kind: 'sound', id: 'crowd', at: { ref: FAR_SEAT, fwd: -PEOPLE_BACK } },
    // One beam, jammed into each gate in turn: the prop shows the gate the camera is at.
    ...GATES.flatMap((place, i): SceneCue[] => {
      const goes = FIRST_SHOT + i * GATE_SHOT + BEAM_IN;
      return [
        { t: goes, kind: 'prop', id: 'timber', state: 'jammed', at: through(place) },
        { t: goes, kind: 'sound', id: 'timber', at: through(place) },
      ];
    }),
  ],
  endAt: { ref: SEAT },
};

// --- The exit door (beat 15) ---------------------------------------------------------------------------------------

/** A point by the exit door: `fwd` m out past its line (inside is minus), `right` m across, `up` m high. */
const door = (fwd: number, right = 0, up?: number): At => ({ ref: 'exit', fwd, right, up });
/** Where you stand for the stand: STAND.inside m inside the door's line, on its axis, facing out (story/exitStand). */
const STAND_SPOT = -0.4;
const ENDING_LENGTH = 10;

/**
 * Stage 6: the door opens on your twenty Husks rising on the grass beyond (the beat stands them as the scene starts), and
 * Mara hands you the gun. Filmed from your own eye on the stand's spot, looking out; it hands back there.
 */
const ending: Scene = {
  id: 'ending',
  length: ENDING_LENGTH,
  letterbox: true,
  cast: [
    { who: 'mara', at: door(-1.0, 0.9) },
    { who: 'rook', at: door(-1.0, -0.9) },
  ],
  // One shot held throughout. Its keys mark the moments the dev views stand at (dev/shots endingKeys: the two keys
  // before a cut, and the cut), and the cut, to the same eye and look, moves nothing.
  camera: [0, 2, 4, 6, ENDING_LENGTH].map((t): CamKey => ({ t, cut: t === 6, eye: door(STAND_SPOT, 0, CONFIG.PLAYER.eye), look: door(10, 0, 1.4) })),
  marks: [],
  lines: [
    { t: 1.5, who: 'mara', text: 'Here. Twenty.' },
    { t: 3.6, who: 'rook', text: 'Every one you hit, one of us walks.' },
    { t: 6.3, who: 'mara', text: 'Know them by what they wear. Then take your time.' },
  ],
  cues: [
    // The door is down as the scene begins: the light spills in, and the grass and the sky are there to be seen.
    { t: 0.2, kind: 'prop', id: 'beyond', state: 'on' },
    { t: 0.2, kind: 'flash', over: 2.2 },
  ],
  endAt: door(STAND_SPOT),
};

export const ACT34_SCENES: Partial<Record<SceneId, Scene>> = { huskBurns, coreDoor, council, finalStart, ending };

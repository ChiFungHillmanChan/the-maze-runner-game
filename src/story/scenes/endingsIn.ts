import type { PlaceId } from '../../people/places';
import { twentyFirstSpot } from '../husks';
import { atFace, type At, type Scene, type SceneCue } from '../scene';

// The movies of the endings that stay in (stage 10): the ordinary endings, 9 to 19. Each tells its ending's reveal
// (spec 10.3) in a shot or two, the first time the ending is reached, and ends on a fade to black, so the black that
// follows is a cut. Nobody narrates: every line is said by someone who is there, by you, or by a voice heard from someone
// in the shot. Each is placed from the site its ending hands it (`site`, `burrow`, `garden`) and from the base's own
// places, never from a world coordinate. They use the sounds and props the game already has, and no light of their own.
// They never import from `./index` (the scene format is `../scene`).

/** The fade every movie ends on: to black, over by the scene's length. */
const toBlack = (t: number, over = 2): SceneCue => ({ t, kind: 'fade', to: 1, over });

// --- The base's fixed places ---------------------------------------------------------------------------------------

/** A seat of the fire's ring: each faces the flames, the even ones FIRE_NEAR m from them. */
const seat = (slot: number): At['ref'] => ({ place: 'campfire', slot });
const FIRE_NEAR = 2.6;
/** The fire itself: seat 0's spot, moved in to the ring's centre. */
const FIRE: At = { ref: seat(0), fwd: FIRE_NEAR };

/**
 * A gate by its place. A gate place's spots face out and stand GATE_IN m inside the opening, GATE_SIDE m to either side
 * of the way through (slot 0 to its left), so `through` runs down the middle of the opening: `fwd` m past the opening
 * (inside is minus), `right` m across it.
 */
const GATE_IN = 2;
const GATE_SIDE = 0.8;
const through = (place: PlaceId, fwd = 0, right = 0, up?: number): At => ({ ref: { place, slot: 0 }, fwd: GATE_IN + fwd, right: GATE_SIDE + right, up });

// --- 9: nobody remembers you ---------------------------------------------------------------------------------------

/**
 * How people vanished before: the base asks the maze to take what it knows of someone. Rook says it at the fire, with
 * Mara and Ivo beside him, filmed across the flames; and Mara, who has a name to hide, turns away. The last shot is
 * hers: with her gone (shot on the stolen gun's line) the camera never turns to her empty seat, and it ends on Rook.
 */
const end9: Scene = {
  id: 'end9',
  length: 14,
  letterbox: true,
  cast: [
    { who: 'rook', at: { ref: seat(0) } },
    { who: 'mara', at: { ref: seat(1) } },
    { who: 'ivo', at: { ref: seat(2) } },
  ],
  camera: [
    { t: 0, eye: { ref: seat(1), fwd: 5.6, up: 1.5 }, look: atFace({ ref: seat(0) }) },
    { t: 5.5, eye: { ref: seat(1), fwd: 5.3, up: 1.5 }, look: atFace({ ref: seat(0) }) },
    { t: 8.5, of: 'mara', eye: { ref: seat(1), fwd: 5.0, up: 1.5 }, look: atFace({ ref: seat(1) }) },
    { t: 14, of: 'mara', eye: { ref: seat(1), fwd: 4.8, up: 1.5 }, look: atFace({ ref: seat(1) }) },
  ],
  marks: [{ who: 'mara', t: 9, face: { ref: seat(1), fwd: -3 } }],
  lines: [
    { t: 2, who: 'rook', text: 'We ask the maze to take what we know of them.' },
    { t: 6, who: 'rook', text: 'It always listens.' },
  ],
  cues: [
    { t: 0, kind: 'sound', id: 'fire', at: FIRE },
    { t: 7, kind: 'sound', id: 'blaze', at: FIRE },
    toBlack(12),
  ],
};

// --- 10: died in the maze ------------------------------------------------------------------------------------------

/** Juno's place at the healer's door. Its spots face the building, so she is turned round to face the yard. */
const HEALER: At['ref'] = { place: 'healer', slot: 0 };

/**
 * How Husks eat memories: the touch, from just behind you, is a white flash and nothing else. Then Juno, who has seen it
 * done to others, says what it takes. `site` is the Husk that caught you, or your own spot when none did.
 */
const end10: Scene = {
  id: 'end10',
  length: 11,
  letterbox: true,
  cast: [{ who: 'juno', at: { ref: HEALER, turn: Math.PI } }],
  camera: [
    { t: 0, eye: { ref: 'player', fwd: -1, up: 1.7 }, look: { ref: 'site', up: 1.4 } },
    { t: 3, cut: true, eye: { ref: HEALER, fwd: -2.2, right: 0.5, up: 1.5 }, look: atFace({ ref: HEALER }) },
    { t: 11, eye: { ref: HEALER, fwd: -1.9, right: 0.4, up: 1.5 }, look: atFace({ ref: HEALER }) },
  ],
  marks: [],
  lines: [{ t: 4, who: 'juno', text: 'A touch, and a name goes. Then the next one.' }],
  cues: [
    { t: 1.5, kind: 'flash', over: 0.8 },
    { t: 1.5, kind: 'sound', id: 'flash', at: { ref: 'site' } },
    toBlack(9),
  ],
};

// --- 11: your own Husk ---------------------------------------------------------------------------------------------

/** Who you were outside: your own Husk, face to face, gives it back in the flash of its touch. `site` is that Husk, facing you. */
const end11: Scene = {
  id: 'end11',
  length: 14,
  letterbox: true,
  cast: [],
  camera: [
    { t: 0, eye: { ref: 'site', fwd: 1.5, up: 1.6 }, look: { ref: 'site', up: 1.4 } },
    { t: 14, eye: { ref: 'site', fwd: 1.1, up: 1.6 }, look: { ref: 'site', up: 1.4 } },
  ],
  marks: [],
  lines: [
    { t: 3.5, who: 'you', text: 'A bicycle shop by the river. My name over the door.' },
    { t: 8, who: 'you', text: 'I was riding home in the rain, and the road turned the wrong way.' },
  ],
  cues: [
    { t: 2, kind: 'flash', over: 1 },
    toBlack(12),
  ],
};

// --- 12: where the gun came from -----------------------------------------------------------------------------------

/** Hollis stands this far in front of you, turned to face you. */
const HOLLIS_AHEAD = 1.6;
const HOLLIS: At = { ref: 'player', fwd: HOLLIS_AHEAD, turn: Math.PI };

/** The first people brought the gun, and it is his: Hollis, before you, with what his bundle gave back. */
const end12: Scene = {
  id: 'end12',
  length: 15,
  letterbox: true,
  cast: [{ who: 'hollis', at: HOLLIS }],
  camera: [
    { t: 0, eye: { ref: 'player' }, look: atFace(HOLLIS) },
    { t: 15, eye: { ref: 'player', fwd: 0.4 }, look: atFace(HOLLIS) },
  ],
  marks: [],
  lines: [
    { t: 1, who: 'hollis', text: 'A cleaning rag. Twenty brass ends. My initials in the cloth.' },
    { t: 5.5, who: 'hollis', text: 'The gun in that box. I carried it in. A long time ago.' },
    { t: 10, who: 'hollis', text: "I came in to bring someone home. I can't remember who." },
  ],
  cues: [toBlack(13.5, 1.5)],
};

// --- 13: following a Husk home -------------------------------------------------------------------------------------

/** The movie's own sleeper, a little way down the burrow's first passage, by its wall. */
const SLEEPER: At = { ref: 'burrow', fwd: 6, right: 1.1 };

/**
 * Husks are born inside the roots: the hole it sank into (`site`), from where you stand; then, under a blink of black,
 * the burrow's first passage (`burrow`) and one that sleeps there, not yet risen.
 */
const end13: Scene = {
  id: 'end13',
  length: 13,
  letterbox: true,
  cast: [],
  camera: [
    { t: 0, eye: { ref: 'player' }, look: { ref: 'site', up: 0.2 } },
    { t: 5.5, cut: true, eye: { ref: 'burrow', fwd: 3, up: 1.2 }, look: { ...SLEEPER, up: 0.3 } },
    { t: 13, eye: { ref: 'burrow', fwd: 3.8, up: 1.2 }, look: { ...SLEEPER, up: 0.3 } },
  ],
  marks: [],
  lines: [
    { t: 2, who: 'you', text: 'It went into the ground. Into the roots.' },
    { t: 8, who: 'you', text: "They're grown here." },
  ],
  cues: [
    { t: 1, kind: 'sound', id: 'hatch', at: { ref: 'site' } },
    { t: 4.5, kind: 'fade', to: 1, over: 1 },
    { t: 5.5, kind: 'prop', id: 'burrow', state: 'on' },
    { t: 5.5, kind: 'prop', id: 'sleeper', state: 'asleep', at: SLEEPER },
    { t: 5.6, kind: 'fade', to: 0, over: 1 },
    { t: 7, kind: 'sound', id: 'breath', at: SLEEPER },
    toBlack(11),
  ],
};

// --- 14: the top of the wall ---------------------------------------------------------------------------------------

/** The climb's camera hangs this far back from Kit's spot, which itself stands WALL_AHEAD m off the wall's face. */
const CLIMB_BACK = -1.5;
const WALL_AHEAD = 1.2;
/** The eye's height at the foot and near the top of the 30 m wall, and how far above the eye it looks at the wall's face. */
const CLIMB_FOOT = 1.6;
const CLIMB_TOP = 28;
const CLIMB_LOOK = 1.4;
/** The garden's top view is seen straight down from this high: the look is a hair ahead of the eye, so the view has a way up. */
const GARDEN_EYE = 42;
const climb = (up: number, look: number): { eye: At; look: At } => ({
  eye: { ref: 'site', fwd: CLIMB_BACK, up },
  look: { ref: 'site', fwd: WALL_AHEAD, up: look },
});
const ABOVE_GARDEN: { eye: At; look: At } = { eye: { ref: 'garden', up: GARDEN_EYE }, look: { ref: 'garden', fwd: 0.01, up: 0 } };

/**
 * The maze's shape, the garden: up the wall's face from Kit's spot (`site`), always looking up, and out at the sky. The
 * black hides the cut to the garden (`garden`, a drawn prop off the grid) from straight above. The live maze is never
 * looked down on.
 */
const end14: Scene = {
  id: 'end14',
  length: 18,
  letterbox: true,
  cast: [],
  camera: [
    { t: 0, ...climb(CLIMB_FOOT, CLIMB_FOOT + CLIMB_LOOK) },
    { t: 5, ...climb(CLIMB_TOP, CLIMB_TOP + CLIMB_LOOK) },
    { t: 6.5, ...climb(CLIMB_TOP, CLIMB_TOP * 2) },
    { t: 7.5, cut: true, ...ABOVE_GARDEN },
    { t: 18, ...ABOVE_GARDEN },
  ],
  marks: [],
  lines: [{ t: 9.5, who: 'you', text: "It's a garden. The whole maze is somebody's garden." }],
  cues: [
    { t: 6, kind: 'fade', to: 1, over: 1 },
    { t: 7.5, kind: 'prop', id: 'garden', state: 'on' },
    { t: 7.6, kind: 'fade', to: 0, over: 1.5 },
    toBlack(16),
  ],
};

// --- 15: the wrong wall --------------------------------------------------------------------------------------------

/** Cass stands this far inside the east gate and to the side of the way through; the camera is behind her shoulder. */
const CASS: At = through('gateE', -2, 0.7);
const BEHIND_CASS: At = through('gateE', -4, -0.5, 1.8);

/**
 * The maze feels pain: overnight the walls grow into the base. The east gate, dimmed to night, with roots grown across
 * its opening, and Cass before it, who turns to say what she felt.
 */
const end15: Scene = {
  id: 'end15',
  length: 14,
  letterbox: true,
  cast: [{ who: 'cass', at: CASS }],
  camera: [
    { t: 0, eye: BEHIND_CASS, look: through('gateE', 0, 0, 2.2) },
    { t: 6.5, eye: BEHIND_CASS, look: through('gateE', 0, 0, 2.2) },
    { t: 8.5, eye: through('gateE', -3.7, -0.3, 1.7), look: atFace(CASS) },
    { t: 14, eye: through('gateE', -3.5, -0.2, 1.7), look: atFace(CASS) },
  ],
  marks: [{ who: 'cass', t: 7.5, face: BEHIND_CASS }],
  lines: [
    { t: 4, who: 'cass', text: "The walls. They're coming in." },
    { t: 8, who: 'cass', text: 'It hurts. Whatever we burnt, it felt it.' },
  ],
  cues: [
    { t: 0, kind: 'lights', level: 0.5, over: 0.5 },
    // Stage 6's root wall, unburnt, across the opening: its face is toward whoever looks out through the gate.
    { t: 0, kind: 'prop', id: 'roots', state: 'grown', at: through('gateE') },
    { t: 2, kind: 'sound', id: 'timber', at: through('gateE') },
    { t: 5, kind: 'sound', id: 'slab', at: through('gateE') },
    toBlack(12),
  ],
};

// --- 16: forgetting ------------------------------------------------------------------------------------------------

/** The happiest people in the base have drunk it: Sol, at the fire, glad for you. Filmed from seat 1's side, by the flames. */
const end16: Scene = {
  id: 'end16',
  length: 13,
  letterbox: true,
  cast: [{ who: 'sol', at: { ref: seat(0) }, motion: 'sit' }],
  camera: [
    { t: 0, eye: { ref: seat(1), fwd: 1.6, up: 1.3 }, look: atFace({ ref: seat(0) }, 'sit') },
    { t: 13, eye: { ref: seat(1), fwd: 1.4, up: 1.3 }, look: atFace({ ref: seat(0) }, 'sit') },
  ],
  marks: [],
  lines: [
    { t: 2, who: 'sol', text: "There. Doesn't that feel lighter?" },
    { t: 6.5, who: 'you', text: 'Lighter. What was I carrying?' },
  ],
  cues: [
    { t: 0, kind: 'sound', id: 'fire', at: FIRE },
    toBlack(11),
  ],
};

// --- 17: the newcomer ----------------------------------------------------------------------------------------------

/**
 * They come from the same place as you: the newcomer where they lie (`site`, with the newcomer as its crowd of one),
 * from a knee beside them, asking after a road you know the name of.
 */
const end17: Scene = {
  id: 'end17',
  length: 13,
  letterbox: true,
  cast: [],
  crowd: { at: { ref: 'site' }, rows: 1, gap: 1, motion: 'lie' },
  camera: [
    { t: 0, eye: { ref: 'site', fwd: -1.6, up: 1.0 }, look: { ref: 'site', up: 0.3 } },
    { t: 13, eye: { ref: 'site', fwd: -1.3, up: 1.0 }, look: { ref: 'site', up: 0.3 } },
  ],
  marks: [],
  lines: [
    { t: 2, who: { crowd: 0 }, text: 'Is this still the Fernmouth road?' },
    { t: 6.5, who: 'you', text: 'Fernmouth. I know that name.' },
  ],
  cues: [
    { t: 0.5, kind: 'sound', id: 'breath', at: { ref: 'site' } },
    toBlack(11),
  ],
};

// --- 18: the maze's own --------------------------------------------------------------------------------------------

/** Oren's place at the north gate: he looks out through it, as its spots do. */
const OREN: At = { ref: { place: 'gateN', slot: 0 } };

/** The maze is looking for a new caretaker: Oren at the north gate at dawn, filmed from the maze's side, who was asked once too. */
const end18: Scene = {
  id: 'end18',
  length: 14,
  letterbox: true,
  cast: [{ who: 'oren', at: OREN }],
  camera: [
    { t: 0, eye: through('gateN', 2.5, 0.3, 1.6), look: atFace(OREN) },
    { t: 14, eye: through('gateN', 1.6, 0, 1.6), look: atFace(OREN) },
  ],
  marks: [],
  lines: [
    { t: 2, who: 'oren', text: 'Three nights out there, and it let you walk back.' },
    { t: 7, who: 'oren', text: "It isn't hunting you. It wants you to stay. It asked me the same, once." },
  ],
  cues: [
    { t: 0.5, kind: 'sound', id: 'bell' },
    toBlack(12),
  ],
};

// --- 19: the twenty-first ------------------------------------------------------------------------------------------

/**
 * The twenty-first is one of the night's Husks, stood by its prop's yaw as a person's facing (game/story), where a
 * scene's prop yaw is turned the other way about (propYawFromScene). This turn undoes that, so the figure faces the fire
 * as its spot does. `site` is always twentyFirstSpot, which never moves.
 */
const FIGURE_TURN = -2 * twentyFirstSpot().yaw;
/** The figure faces the fire from past the light: `fwd` m along its facing is toward the fire, and on past it. */
const pastFire = (fwd: number, right = 0): At => ({ ref: 'site', fwd, right, up: 1.5 });

/**
 * A Husk that remembers being human: the dusk count at the fire, Dace and Sol in their seats, and the one too many
 * standing past the light behind them (`site`), filmed across the flames and past Dace. Its one line is its own voice.
 */
const end19: Scene = {
  id: 'end19',
  length: 16,
  letterbox: true,
  cast: [
    { who: 'dace', at: { ref: seat(0) } },
    { who: 'sol', at: { ref: seat(1) } },
  ],
  camera: [
    { t: 0, eye: pastFire(8.4, 0.3), look: atFace({ ref: seat(0) }) },
    { t: 4, eye: pastFire(8.2, 0.3), look: atFace({ ref: seat(0) }) },
    { t: 5.5, eye: pastFire(8.0, 0.2), look: { ref: 'site', up: 1.4 } },
    { t: 16, eye: pastFire(7.5), look: { ref: 'site', up: 1.4 } },
  ],
  marks: [
    { who: 'sol', t: 9.6, face: { ref: 'site' } },
    { who: 'dace', t: 10.6, face: { ref: 'site' } },
  ],
  lines: [
    { t: 1.5, who: 'dace', text: 'Twenty-one. I counted it twice.' },
    { t: 6, who: null, text: '…I used to sit by this fire.' },
    { t: 10, who: 'sol', text: 'Who is that? Why does it know me?' },
  ],
  cues: [
    { t: 0, kind: 'prop', id: 'husk21', state: 'standing', at: { ref: 'site', turn: FIGURE_TURN } },
    { t: 5.5, kind: 'sound', id: 'murmur', at: { ref: 'site' } },
    toBlack(14),
  ],
};

/** One scene each, in ending order. */
export const ENDINGS_IN_SCENES: Scene[] = [end9, end10, end11, end12, end13, end14, end15, end16, end17, end18, end19];

import { atFace, type At, type AtRef, type Crowd, type Scene, type SceneCue } from '../scene';

// The movies of the endings that walk out (stage 10): the exit endings 1 to 4 and 8, the final endings 5, 6 and 7, and
// the true ending, 20. Each plays the first time its ending is reached (story/movies) and tells that ending's reveal
// (spec 10.3). The ending is already chosen when one starts, so a movie decides nothing.
//
// Each is placed from the anchors its `movieSite` gives (`exit` and `beyond`, and `heart` and `burrow` below) and from
// the base's own places, never from the player's spot: nothing is handed back, since every one ends in black and the
// ending goes on from there. Nobody narrates (spec non-goal): a line is said by someone in the shot, by you, or by a
// voice heard from someone there (`who: null`: a stranger, the child, the maker). No new prop, light or sound.
// They never import from `./index` (the scene format is `../scene`).

/** A point by the exit door: `fwd` m out past its line (inside is minus), `right` m across, `up` m high. */
const door = (fwd: number, right = 0, up?: number): At => ({ ref: 'exit', fwd, right, up });
/** A point on the landing, from the `beyond` anchor 8 m out of the door: `fwd` m further out. The landing is flat for 16 m. */
const grass = (fwd: number, right = 0, up?: number): At => ({ ref: 'beyond', fwd, right, up });
/** A point by the heart of the roots, which faces north: the way in is behind it (`fwd` below 0). */
const heart = (fwd = 0, right = 0, up?: number): At => ({ ref: 'heart', fwd, right, up });

/** The grass and the sky beyond the door, shown from `t`. */
const beyondOn = (t: number): SceneCue => ({ t, kind: 'prop', id: 'beyond', state: 'on' });
/** The burrow drawn round the heart for a movie filmed below. */
const BURROW_ON: SceneCue = { t: 0, kind: 'prop', id: 'burrow', state: 'on' };
/** Every movie's end: to black over `over` s, done by its length, so the blackout that follows is a cut. */
const toBlack = (t: number, over: number): SceneCue => ({ t, kind: 'fade', to: 1, over });

/**
 * The people who walk out down the middle of the landing, from `t`: only where no Husk is left standing on it (1, where
 * every one is down, and 20, which has no stand). They stand out on the landing just past the door, five abreast at most
 * and four rows deep (a few stand in single file), with a body's width of grass between any two: rows and files are
 * 1.4 m apart, twice the room a person keeps. Then they walk on down it together. Nobody comes through the door in the
 * movie: it is 2.4 m wide and the maze's own walls stand 4 m inside it, so nineteen that far apart would be a file 12 m
 * long. The front row is on the flat until about 7.5 s after they set off, and each movie has cut away, has that row
 * behind its camera or is fading by then (BG-12).
 */
const walkOut = (t: number): Crowd => ({ at: door(5.2), to: door(30), t, rows: 4, gap: 1.4, motion: 'walk' });

/** Along the maze's wall, away from the door on the side the walkers of 2 and 4 take: a turn for those who face that way. */
const ALONG = -Math.PI / 2;
/**
 * The people who walk out where a Husk may be left standing (2 and 4): along the maze's wall, as each freed person
 * leaves the stand itself (story/exitStand walkOutRoute), and never down the middle of the landing. The stand's twenty
 * slots lie on two arcs from 7.9 m out of the door, and a Husk nobody shot is still on one of them, the seed says which.
 * So they keep to the strip by the wall: four files at most, 2.1 to 6.3 m out from it, the rows one behind another, all
 * 1.4 m apart (BG-12); the row that leads is `right` m across from the door's axis, and from `t` they walk away from the
 * door. The outer file passes the nearest slot 1.6 m off: a body, and more than a body's width of grass.
 */
const alongWall = (t: number, right: number): Crowd => ({
  at: { ...door(4.2, right), turn: ALONG }, to: { ...door(4.2, right - 30), turn: ALONG }, t, rows: 5, gap: 1.4, motion: 'walk',
});

/** The shot of them from behind, out through the door from inside it, until the cut at `until`. */
const fromBehind = (until: number): Scene['camera'] => [
  { t: 0, eye: door(-3, 0, 1.8), look: door(8, 0, 1.3) },
  { t: until, eye: door(-2.2, 0, 1.8), look: door(10, 0, 1.3) },
];

/** The maker's house: on the flat landing, wide of the stand's arcs, its front to the door's axis. */
const HOUSE: At = { ref: 'exit', fwd: 13, right: 12, turn: -Math.PI / 2 };
const house = (t: number, state: 'lit' | 'door'): SceneCue => ({ t, kind: 'prop', id: 'house', state, at: HOUSE });
/**
 * Her door, as a camera looks at it: where she stands in it once it is open (render/deepProps). The door is in the
 * house's front, 0.5 m to the maze's side of its middle. Its leaf swings out on the far side of her, and the lit window
 * is past that. A camera stays on the maze's side of the leaf, or the leaf lies across her.
 */
const HER_DOOR: At = door(12.5, 11.1, 1.45);

/** Two seats of the fire's ring, side by side, each facing the flames (2.6 m ahead of the first). */
const FIRE0: AtRef = { place: 'campfire', slot: 0 };
const FIRE1: AtRef = { place: 'campfire', slot: 1 };
const FLAMES: At = { ref: FIRE0, fwd: 2.6 };

// --- 1, All Together: what lies outside the maze -----------------------------------------------------------------------

const end1: Scene = {
  id: 'end1',
  length: 14,
  letterbox: true,
  cast: [],
  // They stand a breath before the open world, and go as Rook's line is read: at the cut, and as you speak, all of them
  // are whole before the wide shot's eye, which stands at the landing's edge.
  crowd: walkOut(4),
  camera: [
    ...fromBehind(7),
    // Wide, from out on the landing: the door behind them, and all of them coming.
    { t: 7, cut: true, eye: grass(7, 4, 2.2), look: door(0, 0, 1.6) },
    { t: 14, eye: grass(8, 4.6, 2.4), look: door(2, 0, 1.6) },
  ],
  marks: [],
  lines: [
    { t: 3, who: { crowd: 0 }, text: 'All of us. Every one.' },
    { t: 8, who: 'you', text: 'Grass. Wind. A road somewhere past the hill.' },
  ],
  cues: [beyondOn(0), { t: 1, kind: 'sound', id: 'crowd', at: door(1) }, toBlack(12, 2)],
};

// --- 2, Someone Missing: when you leave, the maze swallows a stranger to replace you -----------------------------------

/**
 * Out past the south gate (spec 5.2: "There is no cage." A swallowed stranger wakes inside the maze, and is found at a
 * gate, 9.3). A gate place's spots face out and stand GATE_IN m inside the opening, GATE_SIDE m to either side of the
 * way through (people/places), so this runs down its middle: `fwd` m past the opening, into the maze cell outside it,
 * which is 4 m deep.
 */
const GATE_IN = 2;
const GATE_SIDE = 0.8;
const pastGate = (fwd: number, right = 0, up?: number): At => ({ ref: { place: 'gateS', slot: 0 }, fwd: GATE_IN + fwd, right: GATE_SIDE + right, up });
/** The gate as a camera in that cell looks at it. */
const THE_GATE: At = pastGate(0, 0, 1.3);

const end2: Scene = {
  id: 'end2',
  length: 15,
  letterbox: true,
  cast: [],
  // They are out and walking, along the wall: the last of them a step past the door, 3 m and more from the eye.
  crowd: alongWall(0, -6.6),
  camera: [
    // After them, from the doorway and then a step out of it: every one of them is whole in the picture until the cut.
    { t: 0, eye: door(0, 0.8, 1.8), look: door(4.1, -3.6, 1.3) },
    { t: 6, eye: door(0.8, 0.6, 1.8), look: door(4.5, -10.8, 1.3) },
    // Someone else's eyes: a stranger wakes on the ground in the maze, outside a gate of the base, and gets up. Nobody is
    // in frame: the stranger is only heard, as ending 6's is.
    { t: 6, cut: true, eye: pastGate(3.2, 0.3, 0.4), look: THE_GATE },
    { t: 11, eye: pastGate(2.9, 0.1, 1.55), look: THE_GATE },
    { t: 15, eye: pastGate(2.2, 0, 1.6), look: THE_GATE },
  ],
  marks: [],
  lines: [
    { t: 2, who: { crowd: 0 }, text: "Keep walking. Don't look back." },
    { t: 9.5, who: null, text: 'Hello? I only stepped off the path for a minute.' },
  ],
  cues: [beyondOn(0), { t: 7, kind: 'sound', id: 'breath', at: pastGate(3.2, 0.3) }, toBlack(13, 2)],
};

// --- 3, Not One Shot: the base's huts were built by an earlier group who stayed ------------------------------------------

/** Hut 1's door step, facing its door. The huts stand in a row to its right. */
const HUT: AtRef = { place: 'hut1', slot: 0 };

const end3: Scene = {
  id: 'end3',
  length: 14,
  letterbox: true,
  cast: [],
  // Where they stood for the stand (story/exitStand: rows of five, 0.55 m apart, from 1.5 m inside the line): nobody comes.
  crowd: { at: door(-1.5), rows: 4, gap: 0.55, motion: 'idle' },
  camera: [
    { t: 0, eye: door(5, 0.8, 1.6), look: door(-2, 0, 1.4) },
    { t: 6, eye: door(6.2, 0.8, 1.6), look: door(-2, 0, 1.4) },
    // The huts, along their row.
    { t: 6, cut: true, eye: { ref: HUT, fwd: -6, right: -4, up: 2.2 }, look: { ref: HUT, fwd: 2, right: 8, up: 1.5 } },
    { t: 14, eye: { ref: HUT, fwd: -5.2, right: -3, up: 2.2 }, look: { ref: HUT, fwd: 2, right: 8, up: 1.5 } },
  ],
  marks: [],
  lines: [
    { t: 2, who: { crowd: 0 }, text: 'Whoever built these huts stayed too, once.' },
    { t: 8, who: 'you', text: 'Then we stay. All of us.' },
  ],
  cues: [{ t: 0, kind: 'sound', id: 'doorOpen', at: door(0) }, toBlack(12, 2)],
};

// --- 4, Staying Behind: Hollis once stayed behind the same way ---------------------------------------------------------

/** Where Hollis stops, just out of the door and to one side of the way through, to look back in at you. */
const HOLLIS_STOPS: At = door(1.5, 0.8);
/** When he turns and goes: once his last line is read. */
const HOLLIS_GOES = 9.8;

const end4: Scene = {
  id: 'end4',
  length: 15,
  letterbox: true,
  cast: [{ who: 'hollis', at: { ...HOLLIS_STOPS, turn: Math.PI } }],
  // The rest are out past him, on the other side of the way through, turned to go along the wall: a body's width of grass
  // between any two, the nearest as far again from him, and nobody within 3 m of the eye (BG-12). They stand whole in the
  // picture until his first line comes, and go as it is read ("so the rest could go"), out of your sight past the door's
  // edge. Your own Husk still stands out on the landing, and nobody's way crosses where it may be.
  crowd: alongWall(3, -6.2),
  // From where you stay, inside the door: him to one side of the picture and the rest beyond the other, then his back
  // as he goes after them.
  camera: [
    { t: 0, eye: door(-0.3, 0.8, 1.6), look: door(4, -1.7, 1.5) },
    { t: HOLLIS_GOES, eye: door(-0.1, 0.8, 1.6), look: door(4, -1.7, 1.5) },
    { t: 15, eye: door(-0.1, 0.8, 1.6), look: door(3.6, -4.4, 1.4) },
  ],
  marks: [{ who: 'hollis', t: HOLLIS_GOES, to: door(5, -12), speed: 1.2 }],
  lines: [
    { t: 3, who: 'hollis', text: 'I did this once. Stayed, so the rest could go.' },
    { t: 7, who: 'hollis', text: 'Keep the fire lit. Someone always comes.' },
  ],
  cues: [beyondOn(0), toBlack(13, 2)],
};

// --- 5, Alone: years have passed outside -------------------------------------------------------------------------------

const end5: Scene = {
  id: 'end5',
  length: 16,
  letterbox: true,
  cast: [],
  // Your own walk across the landing, with nobody beside you. It stops short of the slope.
  camera: [
    { t: 0, eye: door(0.6), look: door(30, 0, 1.0) },
    { t: 14, eye: door(13), look: door(45, 0, 0.4) },
    { t: 16, eye: door(13.6), look: door(45, 0, 0.4) },
  ],
  marks: [],
  lines: [
    { t: 3, who: 'you', text: "The road's paved. There are lights where there was a field." },
    { t: 8, who: 'you', text: 'How long was I in there?' },
  ],
  cues: [beyondOn(0), toBlack(14, 2)],
};

// --- 6, The Last Bullet: how the first people ended --------------------------------------------------------------------

/** When the fire is left for the door. Hollis's two lines are read by then. */
const TO_THE_DOOR = 7.5;

/**
 * Spec 10.6: ending 6 is never shown. This plays only after its black and its one shot (Game.lastBullet), so it opens
 * black and lifts that itself, and it has no shot of its own. It never films you, the gun, a shot or a body, nor the spot
 * you stood on. Hollis, alone at the fire, tells how the first people ended. Then a stranger's voice at the exit door:
 * the maze takes someone in, in your place. (Ending 2's stranger wakes outside a gate after you have walked out.)
 */
const end6: Scene = {
  id: 'end6',
  length: 16,
  letterbox: true,
  cast: [{ who: 'hollis', at: { ref: FIRE0 }, motion: 'sit' }],
  camera: [
    // From across the fire, the flames to one side of him.
    { t: 0, eye: { ref: FIRE0, fwd: 4.8, right: 1.6, up: 1.4 }, look: atFace({ ref: FIRE0 }, 'sit') },
    { t: TO_THE_DOOR, eye: { ref: FIRE0, fwd: 4.2, right: 1.4, up: 1.4 }, look: atFace({ ref: FIRE0 }, 'sit') },
    // The landing outside the exit door, looking back at it. Nobody is in frame: the stranger is only heard.
    { t: TO_THE_DOOR, cut: true, eye: grass(3, 2.5, 1.7), look: door(0, 0, 1.5) },
    { t: 16, eye: grass(-2, 1.5, 1.7), look: door(0, 0, 1.5) },
  ],
  marks: [],
  // The two long lines are held a little short of their reading time, so each is down before the next thing comes.
  lines: [
    { t: 1.5, who: 'hollis', text: 'The first of us ended this way too. One by one, and then quiet.', for: 3.5 },
    { t: 5, who: 'hollis', text: 'And the maze never leaves a place empty.', for: 2.5 },
    { t: 9.5, who: null, text: 'Hello? The road was right here a minute ago.', for: 2.5 },
    { t: 12, who: null, text: 'Is somebody in there?' },
  ],
  cues: [
    { t: 0, kind: 'fade', to: 1, over: 0 },
    { t: 0.5, kind: 'fade', to: 0, over: 1.5 },
    { t: 0.5, kind: 'sound', id: 'fire', at: FLAMES },
    beyondOn(TO_THE_DOOR),
    { t: TO_THE_DOOR, kind: 'lights', level: 0.6, over: 1 },
    { t: 13, kind: 'sound', id: 'doorOpen', at: door(0) },
    toBlack(14, 2),
  ],
};

// --- 7, The Heart: the heart holds the memory of the maker's child -----------------------------------------------------

/**
 * Between Rook and Pell at the fire, as a camera looks at the two of them. Pell, whose map has the path to the heart
 * (spec 6.3): never Mara or Ivo, who were both in your way with the gun and shot before the heart could be reached.
 */
const THE_TWO: At = { ref: FIRE0, fwd: -0.2, right: -0.5, up: 1.4 };

const end7: Scene = {
  id: 'end7',
  length: 18,
  letterbox: true,
  cast: [
    { who: 'rook', at: { ref: FIRE0 } },
    { who: 'pell', at: { ref: FIRE1 } },
  ],
  camera: [
    // The heart, from the way in. The shot is at a root, and only heard.
    { t: 0, eye: heart(-3, 0, 1.6), look: heart(0, 0, 1.1) },
    { t: 9, eye: heart(-2.4, 0, 1.6), look: heart(0, 0, 1.1) },
    // The base: two people who have known each other for years, side on, with the fire before them.
    { t: 9, cut: true, eye: { ref: FIRE0, fwd: 4, right: -2.2, up: 1.5 }, look: THE_TWO },
    { t: 18, eye: { ref: FIRE0, fwd: 3.4, right: -2, up: 1.5 }, look: THE_TWO },
  ],
  marks: [
    { who: 'rook', t: 0, face: { ref: FIRE1 } },
    { who: 'pell', t: 0, face: { ref: FIRE0 } },
  ],
  lines: [
    { t: 1.5, who: null, text: '"Come and find me!"' },
    { t: 6, who: 'you', text: "It's gone quiet. All of it." },
    { t: 11, who: 'rook', text: '…Who are you?' },
    { t: 13.5, who: 'pell', text: "I don't know. I don't know anyone." },
  ],
  cues: [
    BURROW_ON,
    { t: 0, kind: 'prop', id: 'heart', state: 'alive' },
    { t: 4, kind: 'sound', id: 'shot', at: heart(-3) },
    { t: 4.2, kind: 'prop', id: 'heart', state: 'dead' },
    // The maze dies, and everyone's memories with it: the light stays down for the fire's shot.
    { t: 4.5, kind: 'lights', level: 0.3, over: 3 },
    toBlack(16, 2),
  ],
};

// --- 8, The Maker: who she is, and whom she keeps remembering -----------------------------------------------------------

const end8: Scene = {
  id: 'end8',
  length: 20,
  letterbox: true,
  cast: [],
  // Those who walked out stand along your way, turned to watch you go by: four deep, 2.8 to 6.4 m out of the door, short
  // of the slots where the Husks you left still stand (the nearest is 2.3 m from any of them).
  crowd: { at: { ref: 'exit', fwd: 4.6, right: -1.6, turn: Math.PI / 2 }, rows: 4, gap: 0.9, motion: 'idle' },
  camera: [
    // Your own walk out: them on your left, then round to the lit window.
    { t: 0, eye: door(-0.4), look: door(12, 2, 1.5) },
    { t: 6, eye: door(8, 1.5), look: door(13, 10, 1.5) },
    // Her door, from 4 m off the house. She opens it, and she does not run. The eye is a body's width and more from
    // every slot of the stand, as your walk's is: a Husk left on one is never at the lens.
    { t: 6, cut: true, eye: door(13.3, 6.9, 1.6), look: HER_DOOR },
    { t: 10, eye: door(13, 8, 1.6), look: HER_DOOR },
    { t: 20, eye: door(13, 8, 1.6), look: HER_DOOR },
  ],
  marks: [],
  lines: [{ t: 10, who: null, text: 'Have you seen them?' }],
  cues: [
    beyondOn(0),
    house(0, 'lit'),
    house(8, 'door'),
    { t: 8, kind: 'sound', id: 'doorOpen', at: HER_DOOR },
    toBlack(13, 1.5),
    // The one shot comes in the black. Nothing of it is shown (spec 10.6).
    { t: 17, kind: 'sound', id: 'shot', at: door(13, 8) },
  ],
};

// --- 20, Giving It Back: the whole truth -------------------------------------------------------------------------------

/** The heart's shot ends, and the house's begins. */
const TO_THE_HOUSE = 10;
/** The house's shot ends, and everyone walks out. */
const ALL_OUT = 20;
/**
 * Where Hollis stands at the heart, and where he stops before her door: under a metre from her, clear of her step, and
 * far enough to the maze's side that the house shot's eye sees all of her past him. He is nearer that eye than she is,
 * so it is the lines from it to her figure's edges he stands clear of, by his half-width and more (BG-6).
 */
const AT_THE_LIGHT: At = heart(-1.2, 0.6);
const BEFORE_HER: At = door(11.8, 10.45);

/**
 * Nothing is fired. Hollis touches the light and remembers his child; he carries that out to the maker, and the roots
 * let go. He is in two places, so at the cut he is put by her house with one mark too fast to see, and walks from there.
 */
const end20: Scene = {
  id: 'end20',
  length: 30,
  letterbox: true,
  cast: [{ who: 'hollis', at: AT_THE_LIGHT }],
  crowd: walkOut(ALL_OUT),
  camera: [
    // The heart, past his shoulder.
    { t: 0, eye: heart(-3.2, -1.2, 1.6), look: heart(0, 0, 1.2) },
    { t: TO_THE_HOUSE, eye: heart(-2.7, -1, 1.6), look: heart(0, 0, 1.2) },
    // Her house: he walks up to the open door. Side by side in the frame: him, her in the door, its leaf, and the window.
    { t: TO_THE_HOUSE, cut: true, eye: door(13.8, 7.6, 1.65), look: HER_DOOR },
    { t: ALL_OUT, eye: door(13.6, 8, 1.65), look: HER_DOOR },
    // The door of the maze, from out on the landing: everyone, whole in the picture until they come up to the eye.
    { t: ALL_OUT, cut: true, eye: grass(6, -4, 2), look: door(0, 0, 1.5) },
    { t: 30, eye: grass(7, -4.6, 2.2), look: door(2, 0, 1.5) },
  ],
  marks: [
    { who: 'hollis', t: 0, face: heart() },
    { who: 'hollis', t: TO_THE_HOUSE, to: door(11, 9), speed: 1e6, motion: 'idle' },
    { who: 'hollis', t: TO_THE_HOUSE + 0.4, to: BEFORE_HER, speed: 1.2, face: HER_DOOR },
  ],
  lines: [
    { t: 1.5, who: 'hollis', text: 'Come and find me. That was always the game.' },
    { t: 5, who: 'hollis', text: "I'm here. I'm sorry it took so long." },
    { t: 12.5, who: 'hollis', text: 'I brought them back to you.' },
    { t: 16, who: null, text: '…There you are.' },
    { t: 22.5, who: 'you', text: 'Look. The roots are letting go.' },
  ],
  cues: [
    BURROW_ON,
    { t: 0, kind: 'prop', id: 'heart', state: 'alive' },
    { t: 7, kind: 'prop', id: 'heart', state: 'given' },
    { t: 7, kind: 'sound', id: 'glow', at: heart() },
    beyondOn(TO_THE_HOUSE),
    house(TO_THE_HOUSE, 'door'),
    { t: 16, kind: 'sound', id: 'murmur', at: HER_DOOR },
    toBlack(27.5, 2.5),
  ],
};

/** One scene each, in ending order. */
export const ENDINGS_OUT_SCENES: Scene[] = [end1, end2, end3, end4, end5, end6, end7, end8, end20];

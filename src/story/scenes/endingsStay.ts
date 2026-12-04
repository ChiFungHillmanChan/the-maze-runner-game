import type { NpcId } from '../../people/cast';
import type { SceneMotion } from '../ids';
import type { CastMember, Scene } from '../scene';
import { S5 } from '../script/s5';
import { FLAMES, OVER_HATCH, TEN, arc, cageRises, dev, door, fire, fromBlack, grass, room, screen, shaftOff, toBlack } from './endingsBits';

// The Stay endings' scenes (beta spec §12.4, beta stage 12): Release, Everyone, Co-Developer, Strike, Nobody Left. Each
// plays the first time its ending is reached (story/movies), after the ending is chosen: it decides nothing. The dev's
// lines (S5) are typed in their caption (`dev` cues; Release's by its variant tags, story/endingVariants); the special
// screens (§17.10) come up by `screen` cues. Every one has a third track: you are in the shot.

const line = (id: 'ship' | 'all' | 'coop' | 'strike' | 'clear', i: number): string => S5[id].lines[i]!.text;

// --- Release: outside the exit is not grass but the title screen ---------------------------------------------------------

/** The cover art: the ten in two rows of five behind where you stand, each in their own promo pose (a walk for the ninth: the carry clips are gone, base detail R40). */
const PROMO: readonly SceneMotion[] = ['scan', 'talk', 'ring', 'chart', 'idle', 'gather', 'pound', 'tend', 'walk', 'chop'];
/** Where you stand on the cover: out on the flat past the door, facing back out toward the camera. */
const COVER = 7.5;
const coverCast = (): CastMember[] => TEN.map((who, i) => ({
  who, at: door(COVER - 2.2 - Math.floor(i / 5) * 1.5, ((i % 5) - 2) * 1.4 + (i >= 5 ? 0.7 : 0)), motion: PROMO[i],
}));

const ship: Scene = {
  id: 'end.ship',
  length: 24,
  letterbox: true,
  cast: coverCast(),
  marks: [],
  camera: [
    // Your eyes, out past the door: nothing out there is grass. You turn: the nine behind you, posing.
    { t: 0, eye: door(COVER, 0, 1.6), look: door(COVER + 8, 0, 1.5) },
    { t: 2.5, eye: door(COVER, 0, 1.6), look: door(COVER + 8, 0.5, 1.5) },
    { t: 5.5, eye: door(COVER + 0.2, 0, 1.6), look: door(COVER - 3, 0, 1.4) },
    // The cover, wide: the logo above, the empty middle is you.
    { t: 9, cut: true, eye: door(COVER + 7.5, 0, 2.1), look: door(COVER - 1.5, 0, 2.6) },
    { t: 24, eye: door(COVER + 6.4, 0, 2.0), look: door(COVER - 1.5, 0, 2.7) },
  ],
  third: {
    // Facing out (toward the camera), turning to the nine, and back to face the camera for the cover.
    you: [{ t: 0, at: door(COVER, 0) }, { t: 4, at: door(COVER, 0) }, { t: 5.5, at: door(COVER, 0, 0, Math.PI) }, { t: 7.5, at: door(COVER, 0, 0, Math.PI) }, { t: 9, at: door(COVER, 0) }],
    camera: [
      { t: 0, eye: door(COVER + 4.5, 1.2, 1.9), look: door(COVER, 0, 1.4) },
      { t: 9, cut: true, eye: door(COVER + 7.5, 0, 2.1), look: door(COVER - 1.5, 0, 2.6) },
      { t: 24, eye: door(COVER + 6.4, 0, 2.0), look: door(COVER - 1.5, 0, 2.7) },
    ],
  },
  lines: [],
  cues: [
    { t: 0, kind: 'flash', over: 1.6 },
    screen(0.6, 'slip', 'ship'),
    screen(7.5, 'slip', 'off'),
    screen(9, 'title'),
    dev(10, 'end.ship.0', line('ship', 0), 'clean'),
    dev(10, 'end.ship.2', line('ship', 2), 'notclean'),
    dev(13.5, 'end.ship.1', line('ship', 1), 'bot'),
    dev(11, 'end.ship.3', line('ship', 3), 'knows'),
    toBlack(21.5, 2.5),
  ],
};

// --- Everyone: dawn, a huge door, and everyone walks out ------------------------------------------------------------------

const all: Scene = {
  id: 'end.all',
  length: 30,
  letterbox: true,
  cast: [],
  // Everyone the run brought back walks out down the middle of the landing (site.crowd: the ten, and the nine rescued).
  crowd: { at: door(5.2), to: door(30), t: 4, rows: 4, gap: 1.4, motion: 'walk' },
  marks: [],
  camera: [
    // From inside, behind them, through the door: the morning beyond.
    { t: 0, eye: door(-3, 0, 1.8), look: door(8, 0, 1.4) },
    { t: 9, eye: door(-1.6, 0, 1.8), look: door(11, 0, 1.4) },
    // The lift rises one last time, empty.
    { t: 13, cut: true, ...OVER_HATCH },
    { t: 19, ...OVER_HATCH },
    // A high shot down: the maze is small, the grass is big.
    { t: 19, cut: true, eye: grass(14, 0, 30), look: door(-24, 0, 0) },
    { t: 30, eye: grass(22, 0, 52), look: door(-24, 0, 0) },
  ],
  third: {
    you: [{ t: 0, at: door(2.6, -0.8) }, { t: 4, at: door(2.6, -0.8) }, { t: 13, at: door(13, -0.8) }, { t: 30, at: door(30, -0.8) }],
    camera: [
      { t: 0, eye: door(-2.4, 0.9, 2.0), look: door(5, -0.6, 1.3) },
      { t: 13, cut: true, ...OVER_HATCH },
      { t: 19, ...OVER_HATCH },
      { t: 19, cut: true, eye: grass(14, 0, 30), look: door(-24, 0, 0) },
      { t: 30, eye: grass(22, 0, 52), look: door(-24, 0, 0) },
    ],
  },
  lines: [],
  cues: [
    ...fromBlack(1.2),
    screen(0.6, 'slip', 'all'),
    screen(7, 'slip', 'off'),
    { t: 0, kind: 'prop', id: 'beyond', state: 'on' },
    { t: 1.5, kind: 'sound', id: 'crowd', at: door(1) },
    dev(5, 'end.all.0', line('all', 0)),
    dev(9.5, 'end.all.1', line('all', 1)),
    ...cageRises(13, 5.5),
    shaftOff(19),
    toBlack(27.5, 2.5),
  ],
};

// --- Co-Developer: the ugly exit works; you stay, and your room has a second chair ------------------------------------------

/** The second chair, beside yours, both facing the room's front. */
const SEATS = { yours: room(-1.2, -0.6), theirs: room(-1.2, 0.6) };

const coop: Scene = {
  id: 'end.coop',
  length: 26,
  letterbox: true,
  cast: [],
  // The ten out of your exit (site.crowd: those of them still here), and none of the rest: it is only wide enough for ten.
  crowd: { at: door(4.2), to: door(26), t: 1.5, rows: 3, gap: 1.4, motion: 'walk' },
  marks: [],
  camera: [
    { t: 0, eye: door(-3.2, 0.6, 1.8), look: door(8, 0, 1.4) },
    { t: 9, eye: door(-2.4, 0.4, 1.8), look: door(12, 0, 1.4) },
    // Your room: two seats.
    { t: 10, cut: true, eye: room(0.4, 1.5, 1.6), look: room(-1.4, 0, 0.8) },
    { t: 26, eye: room(0.2, 1.2, 1.5), look: room(-1.4, 0, 0.8) },
  ],
  third: {
    you: [{ t: 0, at: door(-1.6, -0.9) }, { t: 10, cut: true, at: { ...SEATS.yours, turn: Math.PI } }],
    camera: [
      { t: 0, eye: door(-3.2, 0.6, 1.8), look: door(8, 0, 1.4) },
      { t: 10, cut: true, eye: room(0.4, 1.5, 1.6), look: room(-1.4, 0, 0.8) },
      { t: 26, eye: room(0.2, 1.2, 1.5), look: room(-1.4, 0, 0.8) },
    ],
  },
  lines: [],
  cues: [
    ...fromBlack(1),
    { t: 0, kind: 'prop', id: 'beyond', state: 'on' },
    { t: 10, kind: 'prop', id: 'bench', state: 'on', at: { ...SEATS.theirs, turn: Math.PI } },
    dev(12, 'end.coop.0', line('coop', 0)),
    dev(15.5, 'end.coop.1', line('coop', 1)),
    dev(19, 'end.coop.2', line('coop', 2), 'first'),
    toBlack(23.5, 2.5),
  ],
};

// --- Strike: everyone at the fire, and the build fails halfway --------------------------------------------------------------

/** The ten round the fire, every other seat, facing in. */
const ringCast = (): CastMember[] => TEN.map((who: NpcId, i) => ({ who, at: { ref: fire(i * 2) }, motion: 'idle' }));
/** Your seat: between two of them, on the inner ring. */
const YOUR_SEAT = { ref: fire(1) };

const strike: Scene = {
  id: 'end.strike',
  length: 24,
  letterbox: true,
  cast: ringCast(),
  marks: [],
  camera: [
    // Your eyes at the fire: nobody moves.
    { t: 0, eye: { ...YOUR_SEAT, up: 1.6 }, look: FLAMES },
    { t: 5, eye: { ...YOUR_SEAT, up: 1.6 }, look: { ref: fire(10), up: 1.3 } },
    // Wide over the ring: the walls stopped mid-build behind them, the red line.
    { t: 8, cut: true, eye: { ref: fire(0), fwd: -7, up: 5.5 }, look: FLAMES },
    { t: 17, eye: { ref: fire(0), fwd: -8.5, up: 7 }, look: FLAMES },
    // Only the fire.
    { t: 17, cut: true, eye: { ref: fire(5), fwd: 1.2, up: 0.9 }, look: FLAMES },
    { t: 24, eye: { ref: fire(5), fwd: 1.5, up: 0.85 }, look: FLAMES },
  ],
  third: {
    you: [{ t: 0, at: YOUR_SEAT }],
    camera: [
      { t: 0, eye: { ref: fire(1), fwd: -2.2, right: 0.6, up: 1.9 }, look: FLAMES },
      { t: 8, cut: true, eye: { ref: fire(0), fwd: -7, up: 5.5 }, look: FLAMES },
      { t: 17, eye: { ref: fire(0), fwd: -8.5, up: 7 }, look: FLAMES },
      { t: 17, cut: true, eye: { ref: fire(5), fwd: 1.2, up: 0.9 }, look: FLAMES },
      { t: 24, eye: { ref: fire(5), fwd: 1.5, up: 0.85 }, look: FLAMES },
    ],
  },
  lines: [],
  cues: [
    { t: 0.2, kind: 'sound', id: 'fire', at: FLAMES },
    dev(2.5, 'end.strike.0', line('strike', 0)),
    screen(9, 'error'),
    dev(11, 'end.strike.1', line('strike', 1)),
    screen(17, 'error', 'off'),
    toBlack(21.5, 2.5),
  ],
};

// --- Nobody Left: the silent base ------------------------------------------------------------------------------------------

const clear: Scene = {
  id: 'end.clear',
  length: 28,
  letterbox: true,
  cast: [],
  marks: [],
  camera: [
    // The cookhouse with nobody at it.
    { t: 0, eye: { ref: arc(15), fwd: -3, up: 2.2 }, look: { ref: arc(2), up: 1.2 } },
    { t: 7, eye: { ref: arc(15), fwd: -2, up: 2 }, look: { ref: arc(3), up: 1.2 } },
    // The lift rises empty.
    { t: 7, cut: true, ...OVER_HATCH },
    { t: 14, ...OVER_HATCH },
    // The fire burns by itself.
    { t: 14, cut: true, eye: { ref: fire(4), fwd: -2.5, up: 1.8 }, look: FLAMES },
    { t: 28, eye: { ref: fire(4), fwd: -1.2, up: 1.4 }, look: FLAMES },
  ],
  third: {
    you: [{ t: 0, at: { ref: arc(9), fwd: 0.5 } }, { t: 7, cut: true, at: { ref: fire(4), turn: 0 } }],
    camera: [
      { t: 0, eye: { ref: arc(15), fwd: -3, up: 2.2 }, look: { ref: arc(2), up: 1.2 } },
      { t: 7, cut: true, ...OVER_HATCH },
      { t: 14, ...OVER_HATCH },
      { t: 14, cut: true, eye: { ref: fire(4), fwd: -3.6, right: 1, up: 2 }, look: FLAMES },
      { t: 28, eye: { ref: fire(4), fwd: -2.4, right: 0.8, up: 1.7 }, look: FLAMES },
    ],
  },
  lines: [],
  cues: [
    ...fromBlack(1.2),
    screen(1.5, 'roster'),
    dev(3, 'end.clear.0', line('clear', 0)),
    screen(7, 'roster', 'off'),
    ...cageRises(7.2, 5.5),
    shaftOff(14),
    { t: 14.2, kind: 'sound', id: 'fire', at: FLAMES },
    screen(15, 'slip', 'clear'),
    dev(19, 'end.clear.1', line('clear', 1)),
    toBlack(25.5, 2.5),
  ],
};

export const ENDINGS_STAY_SCENES: readonly Scene[] = [ship, all, coop, strike, clear];

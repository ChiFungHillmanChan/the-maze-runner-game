import type { NpcId } from '../../people/cast';
import type { SceneMotion } from '../ids';
import type { At, CastMember, Scene } from '../scene';
import { S5 } from '../script/s5';
import { TEN, arc, dev, door, fromBlack, room, screen, toBlack } from './endingsBits';

// The Dev endings' scenes (beta spec §12.5, beta stage 12): No Response, Shelved, Too Soon, Disconnected, and the egg, A
// Week Late (§12.8). As endingsStay: each plays the first time its ending is reached, decides nothing, and ends in black;
// the dev's S5 lines are typed in their caption, and the special screens come up by `screen` cues. `freeze` is not a
// picture: it holds the people still where they stand (game/lastNights hands it to the people), until the scene ends.

const line = (id: 'idle' | 'axed' | 'scare' | 'dc' | 'late', i: number): string => S5[id].lines[i]!.text;

// --- No Response: the screen flickers; you wake in the bed again, at 12:00 again ------------------------------------------

/** Lying on the bedroll, looking up at the shelter's roof. */
const IN_BED: { eye: At; look: At } = { eye: room(-2.5, 0, 0.45), look: room(-1.2, 0, 2.6) };

const idle: Scene = {
  id: 'end.idle',
  length: 12,
  letterbox: false,
  cast: [],
  marks: [],
  camera: [
    // Out of the room, toward the yard, as you stood these two minutes.
    { t: 0, eye: room(0.2, 0, 1.6), look: room(8, 0, 1.4) },
    { t: 3.5, eye: room(0.2, 0, 1.6), look: room(8, 0.3, 1.4) },
    // Under the black, the bed again.
    { t: 3.5, cut: true, ...IN_BED },
    { t: 12, eye: room(-2.5, 0, 0.5), look: room(-1, 0.2, 2.5) },
  ],
  third: {
    you: [{ t: 0, at: room(0.2, 0) }],
    camera: [
      { t: 0, eye: room(-2.2, 0.6, 1.9), look: room(0.6, 0, 1.2) },
      { t: 3.5, cut: true, ...IN_BED },
      { t: 12, eye: room(-2.5, 0, 0.5), look: room(-1, 0.2, 2.5) },
    ],
  },
  lines: [],
  cues: [
    screen(0, 'flicker'),
    dev(0.8, 'end.idle.0', line('idle', 0)),
    { t: 3.2, kind: 'fade', to: 1, over: 0.3 },
    screen(3.5, 'flicker', 'off'),
    { t: 4, kind: 'fade', to: 0, over: 1.5 },
    dev(5.5, 'end.idle.1', line('idle', 1)),
    toBlack(10.5, 1.5),
  ],
};

// --- Shelved: the ten freeze mid-motion at supper; you are the only thing still moving -------------------------------------

/** At supper, each at their own work or their bowl: Tamsin at the hearth, pouring. Pell walks (the carry clips are gone: base detail R40). */
const SUPPER: readonly [NpcId, number, SceneMotion][] = [
  ['tamsin', 0, 'tend'], ['rook', 1, 'talk'], ['mara', 2, 'sit'], ['pell', 3, 'walk'], ['kit', 4, 'talk'], ['hollis', 7, 'sit'],
  ['lio', 8, 'gather'], ['sol', 9, 'sit'], ['dace', 10, 'pickUp'], ['tove', 13, 'sit'],
];
const supperCast = (): CastMember[] => SUPPER.filter(([who]) => TEN.includes(who)).map(([who, slot, motion]) => ({ who, at: { ref: arc(slot) }, motion }));

const axed: Scene = {
  id: 'end.axed',
  length: 26,
  letterbox: true,
  cast: supperCast(),
  marks: [],
  camera: [
    // Your eyes, walking slowly in among them.
    { t: 0, eye: { ref: arc(16), fwd: -1.5, up: 1.6 }, look: { ref: arc(1), up: 1.2 } },
    { t: 12, eye: { ref: arc(8), fwd: 0.6, up: 1.6 }, look: { ref: arc(0), up: 1.2 } },
    // Tamsin, close, still.
    { t: 12, cut: true, eye: { ref: arc(0), fwd: 1.3, right: 0.7, up: 1.5 }, look: { ref: arc(0), fwd: -0.2, up: 1.15 } },
    { t: 17, eye: { ref: arc(0), fwd: 1.2, right: 0.6, up: 1.5 }, look: { ref: arc(0), fwd: -0.2, up: 1.15 } },
  ],
  third: {
    you: [{ t: 0, at: { ref: arc(16), fwd: -0.6 } }, { t: 12, at: { ref: arc(8), fwd: 1.4 } }],
    camera: [
      { t: 0, eye: { ref: arc(17), fwd: -2.5, up: 2.2 }, look: { ref: arc(9), up: 1 } },
      { t: 12, eye: { ref: arc(14), fwd: -1.6, up: 2.1 }, look: { ref: arc(2), up: 1 } },
      { t: 12, cut: true, eye: { ref: arc(0), fwd: 1.3, right: 0.7, up: 1.5 }, look: { ref: arc(0), fwd: -0.2, up: 1.15 } },
      { t: 17, eye: { ref: arc(0), fwd: 1.2, right: 0.6, up: 1.5 }, look: { ref: arc(0), fwd: -0.2, up: 1.15 } },
    ],
  },
  lines: [],
  cues: [
    ...fromBlack(0.8),
    dev(1.2, 'end.axed.0', line('axed', 0)),
    dev(4.8, 'end.axed.1', line('axed', 1)),
    screen(6.5, 'freeze'),
    screen(17.5, 'folder'),
    toBlack(23.5, 2.5),
  ],
};

// --- Too Soon: no build, a long quiet, then black row by row and a very slow uninstall --------------------------------------

/** Over the north gate, looking out over the maze. */
const OUT_N: At = { ref: { place: 'gateN', slot: 0 }, fwd: 0.5, up: 5.5 };
const FAR_N: At = { ref: { place: 'gateN', slot: 0 }, fwd: 40, up: 2 };

const scare: Scene = {
  id: 'end.scare',
  length: 28,
  letterbox: false,
  cast: [],
  marks: [],
  camera: [
    { t: 0, eye: OUT_N, look: FAR_N },
    { t: 13, eye: { ...OUT_N, up: 6.5 }, look: { ...FAR_N, right: 4 } },
    { t: 28, eye: { ...OUT_N, up: 6.6 }, look: { ...FAR_N, right: 4.2 } },
  ],
  third: {
    you: [{ t: 0, at: { ref: { place: 'gateN', slot: 0 } } }],
    camera: [
      { t: 0, eye: { ref: { place: 'gateN', slot: 0 }, fwd: -3.5, right: 1.2, up: 2.6 }, look: FAR_N },
      { t: 13, eye: { ...OUT_N, up: 6.5 }, look: { ...FAR_N, right: 4 } },
      { t: 28, eye: { ...OUT_N, up: 6.6 }, look: { ...FAR_N, right: 4.2 } },
    ],
  },
  lines: [],
  cues: [
    dev(2, 'end.scare.0', line('scare', 0)),
    dev(6, 'end.scare.1', line('scare', 1)),
    screen(12, 'rows'),
    screen(17, 'uninstall'),
    { t: 27.2, kind: 'fade', to: 1, over: 0.8 },
  ],
};

// --- Disconnected: the maze stuck mid-build, walls floating, Husks stuck in walls --------------------------------------------

const dc: Scene = {
  id: 'end.dc',
  length: 14,
  letterbox: true,
  cast: [],
  marks: [],
  camera: [
    { t: 0, eye: { ...OUT_N, up: 9 }, look: { ...FAR_N, fwd: 24, up: 0 } },
    { t: 14, eye: { ...OUT_N, fwd: 3, up: 14 }, look: { ...FAR_N, fwd: 30, up: 0 } },
  ],
  third: {
    you: [{ t: 0, at: { ref: { place: 'gateN', slot: 0 }, fwd: 1 } }],
    camera: [
      { t: 0, eye: { ref: { place: 'gateN', slot: 0 }, fwd: -3, up: 3 }, look: { ...FAR_N, fwd: 20, up: 0.5 } },
      { t: 6, cut: true, eye: { ...OUT_N, up: 10 }, look: { ...FAR_N, fwd: 26, up: 0 } },
      { t: 14, eye: { ...OUT_N, fwd: 3, up: 14 }, look: { ...FAR_N, fwd: 30, up: 0 } },
    ],
  },
  lines: [],
  cues: [
    ...fromBlack(0.6),
    dev(1.5, 'end.dc.0', line('dc', 0)),
    toBlack(11.5, 2.5),
  ],
};

// --- A Week Late: dust, slips you never saw, the sealed door open -----------------------------------------------------------

const late: Scene = {
  id: 'end.late',
  length: 16,
  letterbox: true,
  cast: [],
  marks: [],
  camera: [
    // Your room, dusty.
    { t: 0, eye: room(-2.4, -1.2, 1.5), look: room(1.5, 0.4, 1.3) },
    { t: 6, eye: room(-2.1, -1, 1.5), look: room(1.5, 0.3, 1.3) },
    // Out of the front: the yard as it is now, a week on.
    { t: 6, cut: true, eye: room(0.4, 0, 1.6), look: room(14, 0, 1.4) },
    { t: 16, eye: room(1.4, 0, 1.6), look: room(14, 1, 1.4) },
  ],
  third: {
    you: [{ t: 0, at: room(-0.6, 0) }, { t: 6, at: room(-0.6, 0) }, { t: 14, at: room(2.4, 0) }],
    camera: [
      { t: 0, eye: room(-2.4, -1.2, 1.7), look: room(0.2, 0, 1.2) },
      { t: 6, cut: true, eye: room(-1.9, 0.7, 2.0), look: room(6, 0, 1.3) },
      { t: 16, eye: room(-0.6, 0.6, 2.0), look: room(8, 0, 1.3) },
    ],
  },
  lines: [],
  cues: [
    ...fromBlack(1.2),
    screen(0, 'dust'),
    dev(3, 'end.late.0', line('late', 0)),
    toBlack(13.5, 2.5),
  ],
};

export const ENDINGS_DEV_SCENES: readonly Scene[] = [idle, axed, scare, dc, late];

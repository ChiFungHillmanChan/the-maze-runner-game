import { urgencyAt } from './musicCue';
import { CONFIG } from '../config';

/**
 * One zone's maze music: `root` is a MIDI note, `chords` the chord of each bar as semitone offsets from the root, and
 * `pulse` the 16 steps of a bar, each an accent from 0 (silent) to 1 (hardest).
 */
export interface ZoneMusic {
  root: number;
  chords: readonly (readonly number[])[];
  pulse: readonly number[];
}

/**
 * The six zones' music, indexed by sector id. Each zone has its own key, chords and pulse pattern, uneasy and minor or
 * modal. A first draft for the ear: the owner tunes the notes by listening.
 */
export const ZONE_MUSIC: readonly ZoneMusic[] = [
  // A: Ashen Reach. D minor, falling; a slow knock on the beat.
  {
    root: 38,
    chords: [[0, 3, 7], [8, 12, 15], [5, 8, 12], [7, 10, 14]],
    pulse: [1, 0, 0, 0, 0.5, 0, 0, 0, 0.8, 0, 0, 0, 0.4, 0, 0.3, 0],
  },
  // B: Mossdeep. F dorian, the chords leaning on the major sixth; a soft double beat.
  {
    root: 41,
    chords: [[0, 3, 7, 10], [5, 9, 12], [0, 3, 7, 10], [10, 14, 17]],
    pulse: [1, 0, 0.4, 0, 0, 0, 0.7, 0, 0.9, 0, 0.4, 0, 0, 0, 0.5, 0],
  },
  // C: Sunscar. A phrygian, the flat second pressing on the root; a dry, dragging pulse.
  {
    root: 45,
    chords: [[0, 3, 7], [1, 5, 8], [0, 3, 7], [10, 14, 17]],
    pulse: [1, 0, 0, 0.5, 0, 0, 0.8, 0, 0, 0.4, 0, 0, 0.7, 0, 0, 0.3],
  },
  // D: Chalkfield. C with open fifths and suspended chords, nothing settled; a sparse pulse.
  {
    root: 48,
    chords: [[0, 7], [0, 5, 7], [3, 7, 10], [5, 8, 12]],
    pulse: [1, 0, 0, 0, 0, 0, 0.6, 0, 0, 0, 0.8, 0, 0, 0, 0, 0.4],
  },
  // E: Thornwall. E with a tritone and a flat second, the harshest of the six; a hard, uneven pulse.
  {
    root: 52,
    chords: [[0, 3, 6], [0, 1, 7], [6, 9, 12], [3, 6, 10]],
    pulse: [1, 0.3, 0, 0, 0.6, 0, 0.3, 0, 1, 0, 0, 0.3, 0.6, 0, 0, 0],
  },
  // F: Duskmere. G aeolian over a low drone, wide and cold; an even, steady pulse.
  {
    root: 43,
    chords: [[0, 7, 12], [3, 7, 10], [8, 12, 15], [5, 10, 14]],
    pulse: [0.9, 0, 0.4, 0, 0.6, 0, 0.4, 0, 0.8, 0, 0.4, 0, 0.6, 0, 0.4, 0],
  },
];

/** The speed-up's tempo range (bpm): `TEMPO_MIN` at urgency 0 to `TEMPO_MAX` at urgency 1. */
const TEMPO_MIN = 80;
const TEMPO_MAX = 130;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/** The maze music's tempo (bpm) by urgency: a straight rise, so it is clearly faster by the start of dusk. */
export function mazeTempo(urgency: number): number {
  return TEMPO_MIN + (TEMPO_MAX - TEMPO_MIN) * clamp01(urgency);
}

/** `floor` at urgency `from` and below, rising straight to 1 at `to`. */
const ramp = (urgency: number, from: number, to: number, floor = 0): number =>
  floor + (1 - floor) * clamp01((urgency - from) / (to - from));

/**
 * The pad's and the pulse's share at urgency 0: soft, so the day's long stretch before the speed-up is slow and spare,
 * yet each zone's chords and pulse pattern are heard from the start (ruling R14).
 */
const PAD_FLOOR = 0.35;
const PULSE_FLOOR = 0.3;

/**
 * How much of each maze layer sounds at an urgency (0..1 each). The drone is always there, with a soft pad and a soft
 * pulse; ticking joins from the runners' return, the pad swells towards the start of dusk, the pulse builds on to its
 * end, and every layer is full by the gates' last GATE_CLOSE s. The marks come from `urgencyAt`, so they follow the
 * speed-up's curve.
 */
export function mazeLayers(urgency: number): { drone: number; pad: number; pulse: number; tick: number } {
  const duskStart = urgencyAt({ day: 1, phase: 'dusk', t: 0 });
  const lastGate = urgencyAt({ day: 1, phase: 'dusk', t: CONFIG.DUSK - CONFIG.GATE_CLOSE });
  return {
    drone: 1,
    tick: ramp(urgency, 0, duskStart * 0.5),
    pad: ramp(urgency, duskStart * 0.25, duskStart, PAD_FLOOR),
    pulse: ramp(urgency, duskStart * 0.5, lastGate, PULSE_FLOOR),
  };
}

/** How long one bar of 4 beats lasts (seconds) at a tempo (bpm). */
export function barSeconds(bpm: number): number {
  return 240 / bpm;
}

/** The frequency (Hz) of a MIDI note: 69 is A at 440. */
export function midiHz(note: number): number {
  return 440 * Math.pow(2, (note - 69) / 12);
}

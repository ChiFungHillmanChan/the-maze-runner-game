import { CONFIG } from '../config';
import type { Surface } from '../render/base/pure/surface';
import type { StorySound } from '../story/ids';
import { STUCK, TUNE_GAP, playTune, startStuck, type Playing } from './endingSounds';
import { MazeVoice } from './mazeMusic';
import { MUSIC } from './musicCue';
import { ENGINE_SOUNDS, STORY_ENGINE, playStorySound } from './storySounds';
import { typeClick } from './typing';
import type { KeyKind } from '../story/typer';

// Every sound in the game is synthesised with WebAudio except the files: the base music's pieces, the Husk's recorded
// roars and the recorded footsteps, played once decoded (decode, basePlay, setRoars, setSteps). AudioEngine only makes
// sounds; when to make them is soundscape.ts's job (ruling R16), and the music's is its director's.
//
// - Nothing is built until unlock(), which must run inside a user gesture: it resumes the context there (made at idle
//   after load by prewarm(), or in the tap if that hasn't run), and the graph is built a task later, so the tap that
//   starts a run doesn't carry the build. Nothing throws without WebAudio.
// - AudioParams only move by setTargetAtTime or ramps, never by a .value write mid-play, so nothing zippers.
// - One-shots build their nodes and let them go. Wind, the heartbeat and the grind and breath pools are built once
//   and reused; the maze music's voice (mazeMusic.ts) builds its nodes when it starts and lets them go once silent.
// - The sound field is flat: the listener and every source sit at y = 0, so panning goes by bearing alone.
// - Music plays on its own bus under the master: its volume, then the duck (a talk, a cutscene, and dips under the
//   horn, the bell and the grind). The bus carries the base pieces and the maze voice.

/** A point on the ground in world metres. */
export interface SoundPos {
  readonly x: number;
  readonly z: number;
}

/** The tools the base is worked with, each with a sound of its own (AudioEngine.tool). */
export const TOOLS = ['chop', 'till', 'hammer', 'saw', 'pour', 'stir'] as const;
export type Tool = (typeof TOOLS)[number];
/** Short, positional one-shots. The long chain grind and stone slide belong to the film tracks. */
type LiftSound = 'take' | 'chain' | 'blocked' | 'release' | 'glass';

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
/** clamp01, with anything not a number taken as 0: an AudioParam refuses a non-finite value with a throw. */
const finite01 = (x: number): number => (Number.isFinite(x) ? clamp01(x) : 0);

/** Beats per minute: CONFIG.AUDIO.heartbeat.slow at `far` m or more from the nearest Husk, `fast` at `near` or less. */
export function heartbeatBpm(nearestHuskDist: number): number {
  const { far, near, slow, fast } = CONFIG.AUDIO.heartbeat;
  return slow + (fast - slow) * clamp01((far - nearestHuskDist) / (far - near));
}

/** The DEV debug read: the listener and the grind and breath pools as their AudioParams stand now. */
export interface AudioProbe {
  state: AudioContextState | 'locked' | 'unavailable';
  /** Null before the graph is built. */
  listener: { x: number; z: number; forward: [number, number, number]; up: [number, number, number] } | null;
  /** One entry per pooled voice; `id` is null while the voice is free. */
  grind: { id: number | null; x: number; z: number; gain: number; ratchet: boolean }[];
  /** Likewise for the Husk breath voices; `id` is the Husk's. */
  breath: { id: number | null; x: number; z: number; gain: number }[];
  /** The cookhouse murmur's level now; null before the graph is built. */
  cookhouse: number | null;
  /** How many recorded Husk roars are set (AudioEngine.setRoars): 0 means screams use the synth. */
  roars: number;
  /**
   * The music bus: the setting's on, the music gain (its volume) and the duck as they stand now, whether a base piece
   * is playing, and the maze music playing (null when it isn't: stopped, resolving or never started). Absent before
   * the graph is built.
   */
  music?: { on: boolean; volume: number; duck: number; base: boolean; maze: { zone: number; urgency: number; tempo: number } | null };
}

// ---- levels and timings (sound design, not spec values) ----

/** Overall loudness at setMaster(1), ahead of the limiter. */
const MASTER = 0.8;
/** Time constants (s) for param glides: the listener and master, grind voices fading in or following, fading out. */
const GLIDE_FAST = 0.02;
/** The dev's spoken lines at full Dev voice, under the master (the clips are made at about -16 LUFS). */
const DEV_VOICE_LEVEL = 0.9;
/** The breath between two clips of one spoken line (a name between words). */
const SPEECH_JOIN = 0.04;
const GLIDE_VOICE = 0.1;
const GLIDE_RELEASE = 0.15;
const GLIDE_WIND = 1.5;
/** A yaw change bigger than this (a snap into a hide spot) turns the listener at once instead of gliding. */
const LISTENER_SNAP = Math.PI / 2;

const GRIND_LEVEL = 0.55;
const WIND_PEAK = 0.3;
/** Wind changes smaller than this are not worth a new glide. */
const WIND_STEP = 0.01;
const HEART_LEVEL = 0.35;
const BREATH_LEVEL = 0.45;
/** Heartbeats are scheduled this far ahead of the audio clock (and the maze music's steps: mazeMusic.ts's LOOKAHEAD). */
export const HEART_LOOKAHEAD = 0.2;
/** How long doorOpen() rumbles by default: as long as the exit door takes to sink (Doors). */
const DOOR_SECONDS = 2;
/** The longest a gesture's resume() still in flight counts as running for one-shots (AudioEngine.waking). */
const RESUME_GRACE_MS = 250;

/**
 * A voice let go less than HANDOVER s ago is still fading. Handed to a new piece, it first dips to silence with time
 * constant HANDOVER_DIP, and only HANDOVER_GAP s later moves, takes its new character and comes back up.
 */
const HANDOVER = 0.3;
const HANDOVER_DIP = 0.008;
const HANDOVER_GAP = 0.04;
/** R17: a vault door grinding through its warning is a slow, deep ratchet: judder rate and depth, and pitch scales. */
const RATCHET = { judder: 2.2, depth: 0.55, rumble: 0.7, grit: 0.65 };

/** Inverse distance falloff: full level within `ref` metres. */
interface Falloff {
  ref: number;
  rolloff: number;
}
const GRIND_FALLOFF: Falloff = { ref: 4, rolloff: 1 };
const HUSK_FALLOFF: Falloff = { ref: 2, rolloff: 1.1 };
/** A Husk's scream carries across the maze: full level within 8 m, and a slow fall beyond. */
const SCREAM_FALLOFF: Falloff = { ref: 8, rolloff: 0.6 };
/** Someone talking is heard close by: full level within 2 m, and a fast fall beyond. */
const VOICE_FALLOFF: Falloff = { ref: 2, rolloff: 1.4 };
/** The dusk bell carries across the base from its tower. */
const BELL_FALLOFF: Falloff = { ref: 14, rolloff: 0.5 };
/** A tool at work is heard about the place it is worked. */
const TOOL_FALLOFF: Falloff = { ref: 3, rolloff: 1.2 };
/** The cage's winch, from the hatch. */
const LIFT_FALLOFF: Falloff = { ref: 4, rolloff: 1 };
/** A story sound carries about a scene: full level within 6 m, and a steady fall beyond (40 m away is about a seventh). */
const STORY_FALLOFF: Falloff = { ref: 6, rolloff: 1 };
/** Someone's step is heard close by, as a voice is: full level within 2 m, and a fast fall beyond (15 m away is a tenth). */
export const STEP_FALLOFF: Readonly<Falloff> = { ref: 2, rolloff: 1.4 };

/**
 * A recorded step's level (AudioEngine.step), one for every ground (R26): each ground's takes keep the loudness they were
 * levelled to, the harder grounds a little louder (src/audio/stepFiles). Set so a walking step on grass is as loud as the
 * step made in code it replaces, footstep(false, 1). Measured outside the browser: footstep's graph rendered sample by
 * sample in Node (its filters by the Web Audio formulas, 200 renders of its random grit), against the grass takes
 * decoded by afconvert, each K-weighted (scripts/loudness.mjs's filters) over its loudest 400 ms: footstep -38.7 LUFS,
 * the grass takes -24.7, so 0.201 (-13.9 dB) matches them; a grass take's peak would match at 0.145, its loudest 50 ms
 * RMS at 0.229.
 */
export const STEP_LEVEL = 0.2;
/** A running step against a walking one: `gain` times as loud, and played `rate` times as fast, so a touch higher. */
const STEP_RUN = { gain: 1.25, rate: 1.06 } as const;

/**
 * A toll of the dusk bell: [ratio to its strike note `note` Hz, level, seconds to die away] for each partial (the hum
 * an octave down, the prime, the minor-third tierce, the quint, the nominal and two above), the hum and prime doubled
 * `beat` Hz apart so they waver; the strike is a `strike` s knock of noise at `strikeBand` Hz. Peak level `level`.
 */
const BELL = {
  note: 233, beat: 0.7, strike: 0.05, strikeBand: 2600, level: 0.5,
  partials: [[0.5, 0.2, 7], [1, 0.26, 5], [1.19, 0.15, 3.5], [1.5, 0.1, 2.5], [2, 0.13, 2], [2.52, 0.05, 1.2], [3.01, 0.04, 0.9]],
} as const;
/** The cage's winch: the pawl clicks `click` times a second, under a strained rumble; no lift is longer than `max` s. */
const LIFT = { click: 6, max: 30, level: 0.24 } as const;
/** The cookhouse murmur at level 1, and the glide to a new level (s). Clinks of bowls come `clinkGap` [least, most] s apart at level 1. */
const COOK_PEAK = 0.2;
/** The roots' drone at a full glow: the level the story's own `glow` sound swells to. */
const GLOW_PEAK = 0.5;
const GLIDE_COOK = 0.6;
const COOK_CLINK_GAP = [0.4, 2.2] as const;

/**
 * A murmur under a talk's lines (spec §13): a phrase for each line shown, `phrases` at most, `pause` s apart. A phrase
 * is `syllables` [fewest, most] of `length` [shortest, longest] s, `gap` s apart. A voice's pitch lies in `pitch` Hz
 * and its vowel band in `vowel` Hz, both from its number; each syllable moves them by up to ±`wander` of themselves,
 * and each phrase falls by `fall`. All of it goes through a lowpass at `muffle` Hz, so it is a voice and never a word.
 * Peak level `level`. A murmur cut off (the next node's, or the talk's end) fades with time constant `cut` s and stops
 * `cutStop` s on.
 */
const MURMUR = {
  phrases: 4, pause: 0.22, syllables: [3, 5], length: [0.09, 0.17], gap: 0.05, pitch: [95, 240], vowel: [450, 1100], wander: 0.06,
  fall: 0.08, muffle: 1400, level: 0.14, cut: 0.03, cutStop: 0.2,
} as const;

/** The dusk horn: [Hz, detune in cents] per sawtooth (D2 twice, A2, D3), and [delay s, level] per far-wall echo. */
const HORN_VOICES: readonly [number, number][] = [[73.42, -5], [73.42, 6], [110, 3], [146.83, -4]];
const HORN_ECHOES: readonly [number, number][] = [[0.6, 0.32], [1.35, 0.16]];
/** Seconds the horn holds before it dies away. */
const HORN_HOLD = 4.2;
/** When each sniff of a sniff() starts, in seconds. */
const SNIFF_TIMES = [0, 0.22, 0.44, 1.0, 1.22];

// ---- the music bus: levels and timings (sound design, not spec values) ----

/** The music under the horn and each toll of the bell, as a share of its level: about −8 dB, so each stands clear. */
const DIP_DEPTH = 0.4;
/** The music under a grinding gate or wall: about −3 dB, a lighter dip, as walls move often. */
const GRIND_DIP = 0.7;
/** The duck's time constants (s): down fast, so a horn's onset reads; back slowly (about 3 s), so it never pumps. */
const DUCK_FALL = 0.15;
const DUCK_RISE = 0.6;
/** How long a toll of the bell holds the music down (s): its strike and the prime's ring; the hum rings on under it. */
const BELL_DIP = 2.5;
/** A faded-out piece's source stops this many time constants on (twice its fade), at about −52 dB, so it never clicks. */
const FADE_STOP = 6;

/**
 * The synth scream, the fallback for when no recorded roar is set (AudioEngine.setRoars). It sits an octave below the
 * old shriek and carries no waver or flutter, so it can never cackle: no low-frequency oscillator moves its pitch or
 * its level, and only the glide and the envelope shape it.
 *
 * A Husk's scream at pitch 1. The voice: Hz `from`, up to `peak` by `rise` s, sagging to `sag` by `sagAt` of its
 * length, falling to `to` at the end; the two saws sit `detune` cents apart, so close that their beat stays under 3 Hz
 * at the peak (480 Hz × 8 cents is about 2.2 Hz): a slow swell, where a wider gap would beat at laugh rate an octave
 * down. The throat: two formants [Hz, Q, level].
 * The breath: noise in a band at `raspBand` Hz, swelling from `rasp` to `raspTail` as the scream dies, and rattled by
 * the voice by ±`rattle` (the voice's own audio-rate signal, not a slow wobble).
 *
 * Levels: the formants pass at most 4/π of the squared-off voice, so formants and rasp together peak near 0.8, and
 * the envelope peaks at `level`, so about 0.7 reaches the panner (the graph is float: nothing clips there). `level`
 * is set so the fallback is as loud as the old shriek: an octave down, the loudness meter weighs it lighter, so it
 * needs more gain (measured as for ROAR_LEVEL: -24.2 LUFS at 0.7, so 0.9 puts it at -22.0 against the old -21.9).
 */
const SHRIEK = {
  from: 210, peak: 480, rise: 0.25, sag: 400, sagAt: 0.6, to: 150,
  detune: [-4, 4],
  formants: [[900, 5, 0.3], [2600, 7, 0.22]] as const,
  raspBand: 1800, rasp: 0.1, raspTail: 0.18, rattle: 0.07,
  attack: 0.04, level: 0.9,
};
/**
 * A recorded roar's level at the panner, set so a roar is as loud as the synth scream it replaces. Measured with
 * scripts/loudness.mjs's K-weighting (short-term max) on offline renders in Chrome (listener 3 m away, pitch 1,
 * length 1.6 s): the old shriek -21.9 LUFS; the three roars at 0.7 -13.1, -13.9 and -13.1, and at 0.26 -21.7, -22.4
 * and -21.4.
 */
export const ROAR_LEVEL = 0.26;

/**
 * Which recorded roar a scream plays, of `n`: a hash of where it stands (to a tenth of a metre) and how many screams
 * there have been, so it is the same for the same inputs and spreads over every variant by position and count. It is a
 * spread, not a no-repeat rule: back-to-back screams from one spot can pick the same roar.
 */
export function roarPick(pos: SoundPos, count: number, n: number): number {
  let h = 0x811c9dc5; // FNV-1a over the three integers' bytes
  for (const v of [Math.round(pos.x * 10), Math.round(pos.z * 10), count]) {
    for (let shift = 0; shift < 32; shift += 8) h = Math.imul(h ^ ((v >>> shift) & 0xff), 0x01000193);
  }
  h ^= h >>> 15; // fold the high bits down: FNV's low bits alone are weak for a small modulus
  return (h >>> 0) % n;
}

/**
 * The scream's distortion: a hard tanh soft clip that squares the saws off and fills in their harmonics. Worked out at
 * the first scream, not when the module loads, so the title's first paint doesn't wait for it.
 */
let shriekCurveMemo: Float32Array<ArrayBuffer> | undefined;
function shriekCurve(): Float32Array<ArrayBuffer> {
  if (shriekCurveMemo) return shriekCurveMemo;
  const n = 1024, drive = 4, c = new Float32Array(n);
  for (let i = 0; i < n; i++) c[i] = Math.tanh(drive * ((2 * i) / (n - 1) - 1)) / Math.tanh(drive);
  return (shriekCurveMemo = c);
}

// ---- the graph ----

/** A story sound sounding: the gain it plays through, and the sources still to end. */
interface StoryVoice {
  fade: GainNode;
  live: Set<AudioScheduledSourceNode>;
  /** hushStory() has cut it: let go of the fade when the last source ends. */
  hushed: boolean;
}

/** While story() starts one of the engine's own sounds, every source osc() and noise() make is logged here. */
let sourceLog: AudioScheduledSourceNode[] | null = null;

/** The roots' drone, sounding: its level, its rumble and its hum, and the glow level last applied. */
interface Drone {
  env: GainNode;
  sources: AudioScheduledSourceNode[];
  at: number;
}

/** A long-lived spatial voice in a pool: a grind voice or a breath voice. */
interface PoolVoice {
  /** The piece or Husk it sounds for, or null while free. */
  id: number | null;
  out: GainNode;
  panner: PannerNode;
  /** Audio time it was last let go: the voice free longest is taken first. */
  freeSince: number;
}

interface GrindVoice extends PoolVoice {
  /** Sounding as a ratchet (a warning vault door) rather than a sliding wall. */
  ratchet: boolean;
  /** The params a ratchet changes, and their plain values. */
  judderRate: AudioParam;
  judderDepth: AudioParam;
  rumblePitch: AudioParam;
  gritTone: AudioParam;
  plain: { judder: number; depth: number; rumble: number; grit: number };
}

interface Heart {
  env: GainNode;
  pitch: AudioParam;
  /** Audio time of the last beat scheduled. */
  last: number;
}

/** A base piece playing or fading out: its source, and the gain it fades and levels by. */
interface BasePiece {
  src: AudioBufferSourceNode;
  out: GainNode;
  /** The level and time constant baseLevel last gave it (NaN before any), so a call per frame adds nothing new. */
  level: number;
  tau: number;
  /** When its source stops: Infinity while it plays, then the end of its fade out. */
  stopAt: number;
}

interface Graph {
  ctx: AudioContext;
  master: GainNode;
  /** The music bus: its volume (setMusic), feeding the duck (musicDuck and the dips), feeding the master. */
  music: GainNode;
  duck: GainNode;
  white: AudioBuffer;
  brown: AudioBuffer;
  wind: GainNode;
  /** The cookhouse murmur's level. */
  cook: GainNode;
  heart: Heart;
  grind: GrindVoice[];
  breath: PoolVoice[];
  /** The maze music, into the music gain. */
  maze: MazeVoice;
}

function audioContextClass(): typeof AudioContext | undefined {
  const g = globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  return g.AudioContext ?? g.webkitAudioContext;
}

/**
 * The game's sound. Long-lived voices (wind, heartbeat, grind pool, maze music) follow every call once the graph exists;
 * one-shots also need the context running (or the gesture's own resume in flight, for RESUME_GRACE_MS at most), so
 * sounds never pile up in a suspended context and burst out on resume.
 */
export class AudioEngine {
  private g: Graph | null = null;
  /**
   * From unlock() to the build a task later: the context, made and resumed in the gesture, and the build's timer.
   * Meanwhile every call behaves as while locked, but suspend() and resume() reach this context, the build takes
   * setMaster()'s level as it stands when it runs, and a one-shot in a context already running lands the build at once
   * (live).
   */
  private pending: { ctx: AudioContext; timer: ReturnType<typeof setTimeout> } | null = null;
  /**
   * From prewarm() to unlock(): the context, as the browser made it outside a gesture: suspended, or running if the page
   * has already had a gesture; silent until unlock. Only unlock() resumes it; suspend() and resume() don't reach it, and
   * every call behaves as while locked.
   */
  private warm: AudioContext | null = null;
  /**
   * unlock()'s resume() in the gesture is in flight: until it settles, either way, or RESUME_GRACE_MS on, one-shots take
   * the context as running (live), and land the build. Chromium reads a context made without a gesture (prewarm) as
   * suspended until that resume settles, which can be after the run's first frame has asked for its opening sound, asked
   * only once; the sound is scheduled now and heard as the context starts. The bound keeps a resume that never settles
   * (iOS 'interrupted') from piling sounds up. Per-frame calls never count it; suspend(), dispose() and a failed build
   * end it.
   */
  private waking: { timer: ReturnType<typeof setTimeout> } | null = null;
  /** dispose() has run: no context is made again. */
  private disposed = false;
  private level = 1;
  /** The wind level last applied, -1 for none yet. */
  private windAt = -1;
  /** The cookhouse level last applied, and the audio time its next clink may fall. */
  private cookAt = -1;
  private nextClink = 0;
  /** The murmur now playing, if any: the next one, or hush(), cuts it off. */
  private talk: { env: GainNode; throat: OscillatorNode; syllables: number[] } | null = null;
  /** The story sounds still sounding, so hushStory() can fade and stop them. */
  private storyVoices: StoryVoice[] = [];
  /** The roots' drone while they glow (glow), or null while it is silent. */
  private drone: Drone | null = null;
  /** silence() cut the drone: it stays off for the rest of that glow, until glow() hears level 0. */
  private droneCut = false;
  /** The recorded Husk roars a scream can play (setRoars); none means the synth. */
  private roars: readonly AudioBuffer[] = [];
  /** Screams played so far, so the same spot does not always pick the same roar. */
  private screams = 0;
  /** The recorded steps on each ground a step can play (setSteps); a ground with none steps in code (footstep). */
  private readonly steps: Record<Surface, readonly AudioBuffer[]> = { grass: [], dirt: [], soil: [], plank: [], stone: [] };
  /** The take each ground played last, -1 for none yet: the next is another. */
  private readonly lastTake: Record<Surface, number> = { grass: -1, dirt: -1, soil: -1, plank: -1, stone: -1 };
  /** The listener as last applied. */
  private readonly lis = { x: NaN, z: NaN, yaw: NaN };
  /** The player's ears as last told (setListener): where the listener goes back to when a scene's film lets go of it. */
  private readonly ears = { x: NaN, z: NaN, yaw: NaN };
  /** A scene films (filmFrom): the listener is at its eye, and the player's ears wait. */
  private filming = false;
  /** The music setting (setMusic) and the director's duck (musicDuck), kept for the build when set before it. */
  private musicOn = true;
  private musicVolume = 1;
  private duckLevel = 1;
  /** The audio time the horn's or the bell's dip lasts to, and whether a grind voice is taken (its dip is on). */
  private dipUntil = -Infinity;
  private grindDipped = false;
  /** The base piece playing, if any: the next one, baseStop() or silence() fades it out. */
  private base: BasePiece | null = null;
  /** The Dev voice setting (setDevVoice) and the bus the dev's spoken lines play on, made with the first line said. */
  private devVoiceLevel = 1;
  private speechOut: { ctx: BaseAudioContext; node: GainNode } | null = null;
  /** The clips of the line being said (speak). */
  private readonly speaking: AudioBufferSourceNode[] = [];
  /** The pieces still fading out until their sources end, so a shorter fade (silence(), music off) can overtake theirs. */
  private readonly fading = new Set<BasePiece>();
  /** The urgency mazeMusic() last played at, for the probe. */
  private mazeUrgency = 0;
  /** Not Responding's stuck buffer while it loops (stuck), the master hushed under it. */
  private stuckLoop: Playing | null = null;
  /** The First Game's tune since tune(true), till tune(false) or the next tune(true). */
  private tuning: Playing | null = null;

  get state(): AudioProbe['state'] {
    if (this.g) return this.g.ctx.state;
    if (this.disposed) return 'closed';
    return audioContextClass() ? 'locked' : 'unavailable';
  }

  /** The graph is built (a task after unlock()): decode() and the music's calls act only from then. */
  get ready(): boolean {
    return this.g !== null;
  }

  /** The music setting's on, as the engine holds it (setMusic), graph or none: the dev read's (window.__music, W-MU). */
  get musicEnabled(): boolean {
    return this.musicOn;
  }

  /** The audio nodes the maze voice's bank holds: 0 with none, and before the graph. The dev read's, and the bench's. */
  get mazeNodes(): number {
    return this.g?.maze.nodes ?? 0;
  }

  /** performance.now() (ms) at the maze voice's last bank build; null before any. Read each frame by the bench: no allocation. */
  get mazeBuiltAt(): number | null {
    return this.g?.maze.builtAt ?? null;
  }

  /**
   * Call once at idle after load: makes the context, which takes about 100 ms, so the tap that starts a run doesn't.
   * It is left as the browser makes it without a gesture: suspended, or running if the page has already had a gesture;
   * silent until unlock. It is never resumed or suspended here, and nothing is built, until unlock().
   * Again, or once there is a context, or after dispose(), it does nothing; it never throws, and if the context can't be
   * made here, unlock() makes it in the tap.
   */
  prewarm(): void {
    if (this.g || this.pending || this.warm || this.disposed) return;
    const Ctx = audioContextClass();
    if (!Ctx) return;
    try {
      this.warm = new Ctx();
    } catch {
      // unlock() tries again in the tap.
    }
  }

  /**
   * Call from a user gesture. The first time it resumes the context, which is all a gesture is needed for (the one
   * prewarm() made, or one it makes now), and builds the graph a task later (setTimeout 0): the build takes tens of
   * milliseconds, too long to hold the tap that starts a run. Later it resumes a context that is not running
   * (suspended, or iOS's 'interrupted' after an app switch, which only a gesture's resume brings back); a running one is
   * left alone. A call before the build lands (a second tap inside the window) is such a later call: one context, one
   * build. Till a resume it makes settles (RESUME_GRACE_MS at most), one-shots take the context as running (waking).
   */
  unlock(): void {
    if (this.g) {
      if (this.g.ctx.state !== 'running') this.wake(this.g.ctx);
      return;
    }
    if (this.pending) {
      if (this.pending.ctx.state !== 'running') this.wake(this.pending.ctx);
      return;
    }
    const Ctx = audioContextClass();
    if (!Ctx || this.disposed) return;
    let ctx: AudioContext | null = this.warm;
    this.warm = null;
    try {
      ctx ??= new Ctx();
      // Not only 'suspended': iOS can make a context that is already 'interrupted' (during a call, or while another
      // app holds the audio session), and only this gesture's resume brings it back.
      if (ctx.state !== 'running') this.wake(ctx);
    } catch {
      // No sound rather than a broken game.
      ctx?.close().catch(() => {});
      return;
    }
    this.pending = { ctx, timer: setTimeout(() => this.land(), 0) };
  }

  /**
   * The build unlock() put off, from its timer or from the first one-shot to need it (live), at the master level as it
   * stands now; if it fails, no sound and the context closed.
   */
  private land(): void {
    const p = this.pending;
    this.pending = null;
    if (!p) return;
    clearTimeout(p.timer);
    try {
      this.g = build(p.ctx, this.level, this.musicOn ? this.musicVolume : 0, this.duckLevel);
    } catch {
      // No sound rather than a broken game.
      this.endWaking();
      p.ctx.close().catch(() => {});
    }
  }

  /** Resumes `ctx` in the gesture, and one-shots take it as running till that resume settles (waking). */
  private wake(ctx: AudioContext): void {
    const resumed = ctx.resume();
    this.endWaking();
    const w = { timer: setTimeout(() => this.endWaking(w), RESUME_GRACE_MS) };
    this.waking = w;
    resumed.then(() => this.endWaking(w), () => this.endWaking(w));
  }

  /** Ends the window `w` opened (by default the one open now), unless a later tap's has taken its place. */
  private endWaking(w = this.waking): void {
    if (!w || this.waking !== w) return;
    clearTimeout(w.timer);
    this.waking = null;
  }

  /**
   * The sound ends for good: a build still to come is called off, the context (built, waiting for its graph, or made by
   * prewarm() and waiting for unlock()) is closed, and every later call does nothing, unlock() and prewarm() too.
   * Nothing calls it yet: one engine serves the page.
   */
  dispose(): void {
    const ctx = this.ctx ?? this.warm;
    this.g?.maze.dispose();
    this.endWaking();
    if (this.pending) clearTimeout(this.pending.timer);
    this.pending = this.g = this.warm = this.base = this.drone = null;
    this.stuckLoop = this.tuning = null; // they end with the context
    this.fading.clear();
    this.disposed = true;
    ctx?.close().catch(() => {});
  }

  /**
   * Pause: the audio clock stops, so everything scheduled waits with it. Neither call checks the state first, so a
   * suspend still settling can never swallow the resume that follows it; the context runs them in order. Before the
   * build lands they reach the context all the same, so a pause in a run's first moment holds once the graph is there.
   */
  suspend(): void {
    this.endWaking(); // a sound asked for now would wait in the paused context and burst out on resume
    this.ctx?.suspend().catch(() => {});
  }

  resume(): void {
    this.ctx?.resume().catch(() => {});
  }

  /**
   * Every long-lived voice falls silent: the grind and breath pools, the wind, the cookhouse murmur, a talk's murmur, the
   * heartbeat, the base music (the piece playing, and any still fading out), the maze music and the roots' drone. Each
   * starts on its next call, but the drone: it is told its level every frame drawn, under a black or an end screen too,
   * so it stays off until that glow is over (glow).
   */
  silence(): void {
    const g = this.g;
    if (!g) return;
    for (const v of g.grind) if (v.id !== null) this.grindStop(v.id);
    for (const v of g.breath) if (v.id !== null) this.breathStop(v.id);
    const t = g.ctx.currentTime, h = g.heart;
    this.endBase(t, GLIDE_RELEASE);
    g.maze.stop(t, 3 * GLIDE_RELEASE); // a fade of three time constants: GLIDE_RELEASE's, as the base piece's
    // Not wind(0): its slow weather glide would blow on under the end screen for seconds.
    for (const v of [g.wind, g.cook]) {
      v.gain.cancelScheduledValues(t);
      glide(v.gain, 0, t, GLIDE_RELEASE);
    }
    this.windAt = this.cookAt = 0;
    this.hush();
    this.hushStory();
    this.stuck(false); // the master comes back, for the sounds after
    this.tune(false);
    this.endDrone(t);
    this.droneCut = true;
    h.env.gain.cancelScheduledValues(t); // the beats already scheduled ahead
    glide(h.env.gain, 0, t, GLIDE_FAST);
    h.last = -Infinity;
  }

  /** Overall volume, 0..1. Kept for the build when called before it lands. */
  setMaster(v: number): void {
    this.level = v;
    const g = this.g;
    if (g) glide(g.master.gain, v * MASTER, g.ctx.currentTime, GLIDE_FAST);
  }

  /**
   * The player's ears at (x, z), facing forward = (sin yaw, 0, −cos yaw) with up = +y. While a scene films, the listener
   * stays at its eye (filmFrom), and these are where it goes back to.
   */
  setListener(x: number, z: number, yaw: number): void {
    const e = this.ears;
    e.x = x;
    e.z = z;
    e.yaw = yaw;
    if (!this.filming) this.listenAt(x, z, yaw);
  }

  /**
   * A scene films from `eye`: the listener is there, not on the player, so the scene's placed sounds are heard where it
   * is filmed, however far from it the player stands (an ending's movie cuts hundreds of metres off), and everything else
   * placed is heard from there too. Told every frame it films; null when it ends, which puts the listener back on the
   * player's ears as last told. It makes no sound and no node.
   */
  filmFrom(eye: (SoundPos & { readonly yaw: number }) | null): void {
    this.filming = eye !== null;
    const to = eye ?? this.ears;
    if (Number.isFinite(to.x)) this.listenAt(to.x, to.z, to.yaw);
  }

  /** The listener at (x, z), facing `yaw`: a step glides, a big turn jumps. */
  private listenAt(x: number, z: number, yaw: number): void {
    const g = this.g;
    if (!g) return;
    const l = this.lis;
    if (Math.abs(x - l.x) < 1e-3 && Math.abs(z - l.z) < 1e-3 && Math.abs(yaw - l.yaw) < 1e-4) return;
    const snap = !(Math.abs(Math.atan2(Math.sin(yaw - l.yaw), Math.cos(yaw - l.yaw))) < LISTENER_SNAP);
    l.x = x;
    l.z = z;
    l.yaw = yaw;
    const L = g.ctx.listener, t = g.ctx.currentTime;
    const fx = Math.sin(yaw), fz = -Math.cos(yaw);
    if (!L.positionX) {
      L.setPosition(x, 0, z);
      L.setOrientation(fx, 0, fz, 0, 1, 0);
      return;
    }
    glide(L.positionX, x, t, GLIDE_FAST);
    glide(L.positionZ, z, t, GLIDE_FAST);
    // Gliding the forward vector through a half turn would pass through zero length, so a big turn jumps.
    const turn = snap ? jump : glide;
    turn(L.forwardX, fx, t, GLIDE_FAST);
    turn(L.forwardZ, fz, t, GLIDE_FAST);
  }

  // ---- long-lived voices ----

  /**
   * Lowpassed noise with a rumble, from `pos`, for the moving piece `id`; again for the same id follows it.
   * `ratchet` makes it the slower, deeper judder of a vault door grinding through its warning (R17).
   */
  grindStart(id: number, pos: SoundPos, ratchet = false): void {
    const g = this.g;
    if (!g) return;
    const t = g.ctx.currentTime;
    const held = g.grind.find((v) => v.id === id);
    if (held) {
      movePanner(held.panner, pos, t, GLIDE_VOICE);
      if (held.ratchet !== ratchet) voiceCharacter(held, ratchet, t, glide);
      return;
    }
    const claimed = claim(g.grind, id, t);
    if (!claimed) return; // every voice is taken; the soundscape decides which pieces get them
    const { voice, at } = claimed;
    movePanner(voice.panner, pos, at, 0);
    if (voice.ratchet !== ratchet) voiceCharacter(voice, ratchet, at, jump);
    glide(voice.out.gain, GRIND_LEVEL, at, GLIDE_VOICE);
    this.grinding(g);
  }

  /** The nearest sliding stone seating into its track. A short low knock under the last grains. */
  wallLock(pos: SoundPos): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g, t = ctx.currentTime;
    const to = panner(ctx, GRIND_FALLOFF, pos, g.master);
    const body = gain(ctx, 0, to), grit = gain(ctx, 0, to);
    const note = osc(ctx, 'sine', 92), dust = noise(ctx, g.brown);
    note.frequency.setValueAtTime(92, t);
    note.frequency.exponentialRampToValueAtTime(38, t + 0.16);
    note.connect(body);
    dust.connect(filter(ctx, 'lowpass', 650)).connect(grit);
    pulse(body.gain, t, 0.24, 0.005, 0.075);
    pulse(grit.gain, t, 0.18, 0.003, 0.048);
    note.start(t);
    note.stop(t + 0.5);
    dust.start(t, 0, 0.35);
  }

  grindStop(id: number): void {
    const g = this.g;
    if (!g) return;
    release(g.grind, id, g.ctx.currentTime);
    this.grinding(g);
  }

  /** A slow, rasping breath from Husk `id` at `pos` (M10); again for the same id follows it. */
  breathStart(id: number, pos: SoundPos): void {
    const g = this.g;
    if (!g) return;
    const t = g.ctx.currentTime;
    const held = g.breath.find((v) => v.id === id);
    if (held) return movePanner(held.panner, pos, t, GLIDE_VOICE);
    const claimed = claim(g.breath, id, t);
    if (!claimed) return;
    movePanner(claimed.voice.panner, pos, claimed.at, 0);
    glide(claimed.voice.out.gain, BREATH_LEVEL, claimed.at, GLIDE_VOICE);
  }

  breathStop(id: number): void {
    if (this.g) release(this.g.breath, id, this.g.ctx.currentTime);
  }

  /** Beats per minute, or 0 for none. Call every frame while it plays: beats are scheduled a little ahead. */
  heartbeat(bpm: number): void {
    const g = this.g;
    if (!g || !(bpm > 0)) return;
    const h = g.heart, now = g.ctx.currentTime, period = 60 / bpm;
    // From silence, or after a stall, the first beat comes at once instead of a burst of missed ones.
    if (h.last + period < now) h.last = now + 0.02 - period;
    while (h.last + period < now + HEART_LOOKAHEAD) {
      h.last += period;
      beat(h, h.last, period);
    }
  }

  /** 0..1, gliding there over a few seconds. */
  wind(level: number): void {
    const g = this.g;
    if (!g) return;
    const v = clamp01(level);
    if (v === this.windAt || (Math.abs(v - this.windAt) < WIND_STEP && v !== 0 && v !== 1)) return;
    this.windAt = v;
    glide(g.wind.gain, v * WIND_PEAK, g.ctx.currentTime, GLIDE_WIND);
  }

  /**
   * The cookhouse at mealtimes (spec §13), 0..1, gliding there: a crowd's muffled talk, and now and then the clink of
   * a bowl, more often the louder it is. Not placed: the caller levels it by how near it is (soundscape cookhouseLevel).
   * Call it every step; the clinks are one-shots, so they wait while the context is not running.
   */
  cookhouse(level: number): void {
    const g = this.g;
    if (!g) return;
    const v = Number.isFinite(level) ? clamp01(level) : 0, t = g.ctx.currentTime;
    if (v !== this.cookAt && !(Math.abs(v - this.cookAt) < WIND_STEP && v !== 0 && v !== 1)) {
      this.cookAt = v;
      glide(g.cook.gain, v * COOK_PEAK, t, GLIDE_COOK);
    }
    if (v <= 0.05 || g.ctx.state !== 'running' || t < this.nextClink) return;
    const [least, most] = COOK_CLINK_GAP;
    this.nextClink = t + (least + Math.random() * (most - least)) / v;
    clink(g, t + Math.random() * 0.1, 0.05 * v);
  }

  /**
   * The roots' low drone for as long as they glow (spec 7.2: "a low sound plays ... for as long as it lasts"), at the
   * glow's own `level`, 0..1. Told every frame drawn: it starts as the level leaves 0, rides it (the glow's fades are its
   * fades), and ends when the level is back at 0, so a glow cut short (a sleep to dawn) takes its sound with it and
   * nothing drones into the morning. `hushed` holds it silent while a scene films, and it comes back with the glow after.
   * In the head, as the story's `glow` sound is: brown noise under a 120 Hz low-pass with a 38 Hz sine beneath it. It is
   * not a story sound, so a skipped scene's hushStory() leaves it; silence() ends it for the rest of that glow.
   */
  glow(level: number, hushed = false): void {
    const g = this.g;
    if (!g) return;
    const own = Number.isFinite(level) ? clamp01(level) : 0, t = g.ctx.currentTime;
    if (own <= 0) this.droneCut = false; // that glow is over: the next one sounds
    const v = hushed || this.droneCut ? 0 : own;
    if (v <= 0) return this.endDrone(t);
    let d = this.drone;
    if (!d) {
      const { ctx } = g;
      const env = gain(ctx, 0, g.master);
      const rumble = noise(ctx, g.brown), hum = osc(ctx, 'sine', 38);
      rumble.connect(filter(ctx, 'lowpass', 120)).connect(gain(ctx, 0.7, env));
      hum.connect(gain(ctx, 0.3, env));
      rumble.start(t, Math.random() * g.brown.duration);
      hum.start(t);
      d = this.drone = { env, sources: [rumble, hum], at: 0 };
    }
    if (v === d.at) return;
    d.at = v;
    glide(d.env.gain, v * GLOW_PEAK, t, GLIDE_VOICE);
  }

  /** The drone fades out and its sources stop once it has: the glow is over, a scene hushes it, or silence(). */
  private endDrone(t: number): void {
    const d = this.drone;
    if (!d) return;
    this.drone = null;
    d.env.gain.cancelScheduledValues(t);
    glide(d.env.gain, 0, t, GLIDE_RELEASE);
    d.sources[0].onended = () => d.env.disconnect();
    for (const s of d.sources) s.stop(t + FADE_STOP * GLIDE_RELEASE);
  }

  // ---- music ----

  /** The audio clock (s), or 0 before the graph. It stops while the context is suspended (pause). */
  now(): number {
    return this.g ? this.g.ctx.currentTime : 0;
  }

  /**
   * The music's own volume, 0..1, under the master: the music gain's target is `on ? volume : 0`. Off fades out, and
   * on comes back, over MUSIC.offFade; a new volume while on follows at once, as setMaster does. Kept for the build when
   * called before it lands.
   */
  setMusic(on: boolean, volume: number): void {
    const flip = on !== this.musicOn;
    this.musicOn = on;
    this.musicVolume = finite01(volume);
    const g = this.g;
    if (!g || !(on || flip)) return; // off already: a new volume leaves its fade alone
    glide(g.music.gain, on ? this.musicVolume : 0, g.ctx.currentTime, flip ? fadeTau(MUSIC.offFade) : GLIDE_FAST);
  }

  /**
   * The director's duck, 0..1: 1 for none, MUSIC.talkDuck while someone talks, MUSIC.cutsceneDuck in a cutscene. The
   * horn's, the bell's and the grind's dips go under it. Kept for the build when called before it lands.
   */
  musicDuck(level: number): void {
    const v = finite01(level);
    if (v === this.duckLevel) return;
    const g = this.g, before = g ? this.duckTarget(g.ctx.currentTime) : 0;
    this.duckLevel = v;
    if (g) this.moveDuck(g, before);
  }

  /** A sound file (a base piece, a Husk roar) as an AudioBuffer. Rejects before the graph, and never throws. */
  decode(bytes: ArrayBuffer): Promise<AudioBuffer> {
    const g = this.g;
    if (!g) return Promise.reject(new Error('no audio graph yet'));
    try {
      return g.ctx.decodeAudioData(bytes);
    } catch (e) {
      return Promise.reject(e); // a detached buffer can throw at once in some browsers
    }
  }

  /**
   * Plays `buffer` once from now, fading in to `level` (0..1) over `fadeIn` s. A piece already playing fades out over
   * the same time and stops, so one base piece at most is heard once the fade ends. Like the long-lived voices it needs
   * the graph only: in a suspended context it starts on resume, with now() stopped meanwhile.
   */
  basePlay(buffer: AudioBuffer, level: number, fadeIn: number): void {
    const g = this.g;
    if (!g) return;
    const { ctx } = g, t = ctx.currentTime, tau = fadeTau(fadeIn);
    this.endBase(t, tau);
    const out = gain(ctx, 0, g.music);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(out);
    glide(out.gain, finite01(level), t, tau);
    src.start(t);
    const piece: BasePiece = { src, out, level: NaN, tau: NaN, stopAt: Infinity };
    // Played through, or stopped after its fade: let it go.
    src.onended = () => {
      out.disconnect();
      this.fading.delete(piece);
      if (this.base === piece) this.base = null;
    };
    this.base = piece;
  }

  /**
   * The base piece playing moves to `level` (0..1), about there `fade` s from now (Ruling R2: seconds, not a time
   * constant). Called every frame (Ruling R5): the same level and fade again add nothing.
   */
  baseLevel(level: number, fade: number): void {
    const g = this.g, piece = this.base;
    if (!g || !piece) return;
    const v = finite01(level), tau = fadeTau(fade);
    if (v === piece.level && tau === piece.tau) return;
    piece.level = v;
    piece.tau = tau;
    glide(piece.out.gain, v, g.ctx.currentTime, tau);
  }

  /** The base piece playing fades out over `fade` s and stops; so does any still fading slower. */
  baseStop(fade: number): void {
    if (this.g) this.endBase(this.g.ctx.currentTime, fadeTau(fade));
  }

  /**
   * The base piece playing, and every one still fading out, fade from `t` with time constant `tau` and stop once
   * silent. A piece already fading faster is left alone; a slower one is faded again, and its stop (the last one asked
   * for is the one that holds) moves sooner.
   */
  private endBase(t: number, tau: number): void {
    if (this.base) this.fading.add(this.base);
    this.base = null;
    const stopAt = t + FADE_STOP * tau;
    for (const piece of this.fading) {
      if (piece.stopAt <= stopAt) continue;
      piece.stopAt = stopAt;
      piece.out.gain.cancelScheduledValues(t);
      glide(piece.out.gain, 0, t, tau);
      try {
        piece.src.stop(stopAt);
      } catch {
        // already ended
      }
    }
  }

  /**
   * The maze music of `zone` (a sector id) at `urgency` (0..1): call every frame in the maze by day. It starts fading in
   * over MUSIC.crossfade, its nodes built then; a new zone crossfades in through a bar line. Needs the graph only, like
   * the heartbeat: its steps are scheduled a little ahead on the audio clock, which stands still while the context is
   * paused.
   */
  mazeMusic(zone: number, urgency: number): void {
    const g = this.g;
    if (!g) return;
    this.mazeUrgency = finite01(urgency);
    g.maze.play(g.ctx.currentTime, zone, this.mazeUrgency);
  }

  /** The maze music fades out over `fade` s (MUSIC.closeFade at the gates' close); its nodes go once the fade has ended. */
  mazeStop(fade: number): void {
    const g = this.g;
    if (g) g.maze.stop(g.ctx.currentTime, fade);
  }

  /** Home during the speed-up: the maze music's pulse and ticking drop, and it ends on a chord held about MUSIC.resolve s. */
  mazeResolve(): void {
    const g = this.g;
    if (g) g.maze.resolve(g.ctx.currentTime);
  }

  /** The duck at audio time `t`: the director's level, times the deeper of the horn's or bell's dip and the grind's. */
  private duckTarget(t: number): number {
    return this.duckLevel * Math.min(t < this.dipUntil ? DIP_DEPTH : 1, this.grindDipped ? GRIND_DIP : 1);
  }

  /** The horn or the bell is sounding: the music dips under it until `until`, then comes back. */
  private dip(g: Graph, until: number): void {
    if (until <= this.dipUntil) return;
    const before = this.duckTarget(g.ctx.currentTime);
    this.dipUntil = until;
    this.moveDuck(g, before);
  }

  /**
   * The grind's dip follows the pool: on while any voice in it is taken (a gate or a wall moving). A plain loop, so a
   * grindStart or grindStop makes no closure (review M4).
   */
  private grinding(g: Graph): void {
    let on = false;
    for (let k = 0; k < g.grind.length && !on; k++) on = g.grind[k]!.id !== null;
    if (on === this.grindDipped) return;
    const before = this.duckTarget(g.ctx.currentTime);
    this.grindDipped = on;
    this.moveDuck(g, before);
  }

  /**
   * The duck glides to where it now stands (duckTarget), from `before`: down with DUCK_FALL, up with DUCK_RISE. A horn's
   * or bell's dip still to end is scheduled to come back up then.
   */
  private moveDuck(g: Graph, before: number): void {
    const t = g.ctx.currentTime, p = g.duck.gain, now = this.duckTarget(t);
    p.cancelScheduledValues(t); // a dip's end still to come
    glide(p, now, t, now < before ? DUCK_FALL : DUCK_RISE);
    if (t < this.dipUntil) glide(p, this.duckTarget(this.dipUntil), this.dipUntil, DUCK_RISE);
  }

  // ---- one-shots ----

  /** One step: grit and a heel knock, brighter and louder sprinting. `volume` (0..1) scales it: crouched steps are soft. */
  footstep(sprint: boolean, volume = 1): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g, t = ctx.currentTime, v = clamp01(volume);
    const env = gain(ctx, 0, g.master);
    const src = noise(ctx, g.white, 0.85 + Math.random() * 0.3);
    src.connect(filter(ctx, 'highpass', 90)).connect(filter(ctx, 'lowpass', (sprint ? 1500 : 950) + Math.random() * 250, 0.9)).connect(env);
    pulse(env.gain, t, (sprint ? 0.14 : 0.08) * v, 0.004, sprint ? 0.05 : 0.038);
    src.start(t, Math.random(), 0.3);
    // The heel: a short low knock under the grit.
    const knock = osc(ctx, 'sine', 110);
    knock.frequency.setValueAtTime(110, t);
    knock.frequency.exponentialRampToValueAtTime(55, t + 0.08);
    const knockEnv = gain(ctx, 0, g.master);
    knock.connect(knockEnv);
    pulse(knockEnv.gain, t, (sprint ? 0.16 : 0.1) * v, 0.003, 0.03);
    knock.start(t);
    knock.stop(t + 0.25);
  }

  /** Sets the recorded steps on `surface`, replacing any set before; none goes back to the step made in code (footstep). */
  setSteps(surface: Surface, buffers: readonly AudioBuffer[]): void {
    this.steps[surface] = buffers;
    this.lastTake[surface] = -1;
  }

  /**
   * One step on `surface` (render/base/pure/surface): one of its recorded takes (setSteps), never the one it played last,
   * at STEP_LEVEL times `volume` (0..1: crouched steps are soft), louder and a touch higher at a run (STEP_RUN), and
   * `rate` times as fast on top (a goat's hoof). At `at` it sounds there (STEP_FALLOFF: someone's); null plays it on the
   * listener with no panner (your own). Before the ground's takes decode, or if none did, it is the step made in code
   * (footstep), placed the same way. Its sources are logged (sourceLog), so a story's hush cuts it.
   */
  step(surface: Surface, at: SoundPos | null, run: boolean, volume = 1, rate = 1): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g, takes = this.steps[surface], n = takes.length;
    if (n === 0) {
      if (at === null) return this.footstep(run, volume);
      // footstep builds on g.master: for this call that is a gain into the step's place, as story() does with its fade.
      const real = g.master;
      g.master = gain(ctx, 1, panner(ctx, STEP_FALLOFF, at, real));
      try {
        this.footstep(run, volume);
      } finally {
        g.master = real;
      }
      return;
    }
    const to = at === null ? g.master : panner(ctx, STEP_FALLOFF, at, g.master);
    // Any take but the last one played, at random (cosmetic, so Math.random).
    const last = this.lastTake[surface], other = last >= 0 && last < n && n > 1;
    let k = Math.floor(Math.random() * (other ? n - 1 : n));
    if (other && k >= last) k++;
    this.lastTake[surface] = k;
    const src = sample(ctx, takes[k], (run ? STEP_RUN.rate : 1) * rate);
    src.connect(gain(ctx, STEP_LEVEL * (run ? STEP_RUN.gain : 1) * finite01(volume), to));
    src.start(ctx.currentTime);
  }

  /** The dusk horn: a low brass chord that swells, holds and dies away, with two echoes off far walls. */
  horn(): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g, t = ctx.currentTime, end = t + HORN_HOLD + 3;
    const env = gain(ctx, 0, g.master);
    for (const [delay, level] of HORN_ECHOES) {
      const echo = ctx.createDelay(2);
      echo.delayTime.value = delay;
      env.connect(echo).connect(gain(ctx, level, g.master));
    }
    const tone = filter(ctx, 'lowpass', 180, 1.2);
    tone.connect(env);
    const mix = gain(ctx, 0.25, tone);
    const vibrato = osc(ctx, 'sine', 4.6);
    const depth = gain(ctx, 7); // cents
    vibrato.connect(depth);
    for (const [f, detune] of HORN_VOICES) {
      const o = osc(ctx, 'sawtooth', f);
      o.detune.value = detune;
      depth.connect(o.detune);
      o.frequency.setValueAtTime(f * 0.93, t);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.6);
      o.connect(mix);
      o.start(t);
      o.stop(end);
    }
    vibrato.start(t);
    vibrato.stop(end);
    tone.frequency.setValueAtTime(180, t);
    tone.frequency.linearRampToValueAtTime(820, t + 1.4);
    tone.frequency.linearRampToValueAtTime(520, t + HORN_HOLD);
    tone.frequency.setTargetAtTime(160, t + HORN_HOLD, 0.5);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.5, t + 0.9);
    env.gain.setValueAtTime(0.5, t + HORN_HOLD);
    env.gain.setTargetAtTime(0, t + HORN_HOLD, 0.45);
    this.dip(g, t + HORN_HOLD); // the music, under it while it holds
  }

  /**
   * One toll of the dusk bell from `pos`: a bronze strike, and its partials ringing on, the low hum longest, with a
   * slow waver in it.
   */
  bell(pos: SoundPos): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g, t = ctx.currentTime, B = BELL;
    const out = gain(ctx, B.level, panner(ctx, BELL_FALLOFF, pos, g.master));
    for (const [ratio, level, seconds] of B.partials) {
      const env = gain(ctx, 0, out);
      const f = B.note * ratio;
      for (const detune of ratio <= 1 ? [0, B.beat] : [0]) {
        const o = osc(ctx, 'sine', f + detune);
        o.connect(env);
        o.start(t);
        o.stop(t + seconds + 0.3);
      }
      pulse(env.gain, t, ratio <= 1 ? level / 2 : level, 0.004, seconds / 4);
    }
    const strike = gain(ctx, 0, out);
    const src = noise(ctx, g.white);
    src.connect(filter(ctx, 'bandpass', B.strikeBand, 2)).connect(strike);
    pulse(strike.gain, t, 0.5, 0.001, B.strike / 3);
    src.start(t, Math.random(), B.strike * 4);
    this.dip(g, t + BELL_DIP);
  }

  /**
   * The cage coming up the shaft from `pos` for `seconds` (LIFT.max at most): the winch's strained rumble under its
   * pawl clicking, and a clank as it comes to the top.
   */
  cageLift(pos: SoundPos, seconds: number): void {
    const g = this.live;
    const len = Math.min(LIFT.max, seconds);
    if (!g || !(len > 0)) return;
    const { ctx } = g, t = ctx.currentTime, end = t + len;
    const out = panner(ctx, LIFT_FALLOFF, pos, g.master);
    // The strain: low rumble of brown noise and a sawtooth hum, swelling in and falling away at the top.
    const body = gain(ctx, 0, out);
    const grit = noise(ctx, g.brown, 0.8);
    grit.connect(filter(ctx, 'lowpass', 240)).connect(body);
    const hum = osc(ctx, 'sawtooth', 46);
    hum.connect(filter(ctx, 'lowpass', 140)).connect(gain(ctx, 0.5, body));
    body.gain.setValueAtTime(0, t);
    body.gain.linearRampToValueAtTime(LIFT.level, t + Math.min(0.4, len / 3));
    body.gain.setValueAtTime(LIFT.level, Math.max(t, end - 0.25));
    body.gain.setTargetAtTime(0, Math.max(t, end - 0.25), 0.08);
    grit.start(t, Math.random(), len + 0.5);
    hum.start(t);
    hum.stop(end + 0.5);
    // The pawl: a short click of filtered noise, LIFT.click times a second.
    const pawl = gain(ctx, 0, out);
    const tick = noise(ctx, g.white);
    tick.connect(filter(ctx, 'bandpass', 1900, 4)).connect(pawl);
    for (let k = 0; k * (1 / LIFT.click) < len - 0.1; k++) pulse(pawl.gain, t + k / LIFT.click, 0.3, 0.002, 0.012);
    tick.start(t, Math.random(), len + 0.2);
    // The top: a heavy clank, a knock and a ring of iron.
    const clank = gain(ctx, 0, out);
    const knock = osc(ctx, 'sine', 150);
    knock.frequency.setValueAtTime(150, end);
    knock.frequency.exponentialRampToValueAtTime(60, end + 0.15);
    knock.connect(clank);
    const ring = osc(ctx, 'triangle', 1240);
    ring.connect(gain(ctx, 0.25, clank));
    pulse(clank.gain, end, 0.4, 0.003, 0.09);
    for (const o of [knock, ring]) {
      o.start(end);
      o.stop(end + 0.8);
    }
  }

  /**
   * One stroke of a tool at `pos`: an axe or a split log (chop), a spade in soil (till), a hammer on a nail, a saw's
   * push and pull, water or feed poured, a spoon round a pot (stir).
   */
  tool(kind: Tool | LiftSound, pos: SoundPos): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g, t = ctx.currentTime;
    const out = panner(ctx, TOOL_FALLOFF, pos, g.master);
    const r = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
    /** A knock: a sine falling from `from` to `to` Hz, peaking at `peak`, dying with time constant `tau`. */
    const knock = (from: number, to: number, peak: number, tau: number, at = t) => {
      const o = osc(ctx, 'sine', from);
      o.frequency.setValueAtTime(from, at);
      o.frequency.exponentialRampToValueAtTime(to, at + 0.1);
      const env = gain(ctx, 0, out);
      o.connect(env);
      pulse(env.gain, at, peak, 0.002, tau);
      o.start(at);
      o.stop(at + tau * 8 + 0.05);
    };
    /** Noise through `type` at `freq` Hz, the gain it feeds returned for its envelope; it plays `len` s. */
    const hiss = (buffer: AudioBuffer, type: BiquadFilterType, freq: number, q: number, len: number, at = t): { env: GainNode; band: BiquadFilterNode } => {
      const env = gain(ctx, 0, out);
      const band = filter(ctx, type, freq, q);
      const src = noise(ctx, buffer, r(0.9, 1.1));
      src.connect(band).connect(env);
      src.start(at, Math.random(), len);
      return { env, band };
    };
    switch (kind) {
      case 'take':
        pulse(hiss(g.brown, 'bandpass', 940, 1, 0.21).env.gain, t, 0.26, 0.04, 0.043);
        knock(265, 172, 0.14, 0.025, t + 0.05);
        knock(1130, 1110, 0.034, 0.023, t + 0.082);
        return;
      case 'glass':
        pulse(hiss(g.white, 'highpass', 2300, 0.8, 0.31).env.gain, t, 0.22, 0.002, 0.048);
        for (let i = 0; i < 9; i++) {
          const f = r(1800, 5500);
          knock(f, f * 0.99, i < 3 ? 0.055 : 0.029, 0.035, t + i * i * 0.008);
        }
        return;
      case 'chain':
      case 'blocked':
      case 'release': {
        const dull = kind === 'blocked';
        knock(dull ? 155 : 300, 92, 0.22, 0.036);
        pulse(hiss(g.white, 'bandpass', 2350, 2, 0.16).env.gain, t, 0.19, 0.001, 0.019);
        for (const pitch of [1230, 2210, 3520]) {
          const f = pitch * r(0.97, 1.03);
          knock(f, f, dull ? 0.035 : 0.067, dull ? 0.024 : 0.064);
        }
        if (kind === 'release') {
          for (const delay of [0.085, 0.2, 0.32, 0.36, 0.42, 0.51]) {
            const f = r(980, 2800);
            knock(f, f * 0.98, 0.051, 0.033, t + delay);
          }
          knock(202, 107, 0.18, 0.053, t + 0.32);
        }
        return;
      }
      case 'chop': {
        knock(r(130, 150), 55, 0.32, 0.04);
        pulse(hiss(g.white, 'bandpass', r(1000, 1300), 1.5, 0.3).env.gain, t, 0.3, 0.001, 0.025);
        return;
      }
      case 'till': {
        knock(95, 50, 0.16, 0.05);
        const { env } = hiss(g.brown, 'lowpass', r(650, 800), 0.8, 0.4);
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime(0.3, t + 0.05);
        env.gain.setTargetAtTime(0, t + 0.07, 0.07);
        pulse(hiss(g.white, 'highpass', 2600, 0.7, 0.2).env.gain, t + 0.02, 0.04, 0.01, 0.04);
        return;
      }
      case 'hammer': {
        knock(230, 110, 0.2, 0.03);
        for (const [f, peak, tau] of [[r(2000, 2200), 0.1, 0.05], [r(3200, 3400), 0.05, 0.03]] as const) {
          const o = osc(ctx, 'sine', f);
          const env = gain(ctx, 0, out);
          o.connect(env);
          pulse(env.gain, t, peak, 0.001, tau);
          o.start(t);
          o.stop(t + 0.4);
        }
        pulse(hiss(g.white, 'highpass', 3000, 0.7, 0.1).env.gain, t, 0.18, 0.0008, 0.008);
        return;
      }
      case 'saw': {
        const { env, band } = hiss(g.white, 'bandpass', 2400, 2.5, 0.6);
        for (const at of [t, t + 0.26]) {
          env.gain.setValueAtTime(0, at);
          env.gain.linearRampToValueAtTime(0.15, at + 0.06);
          env.gain.setTargetAtTime(0, at + 0.18, 0.03);
          band.frequency.setValueAtTime(2200, at);
          band.frequency.linearRampToValueAtTime(3000, at + 0.2);
        }
        return;
      }
      case 'pour': {
        const { env, band } = hiss(g.white, 'bandpass', 900, 0.9, 0.8);
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime(0.13, t + 0.1);
        env.gain.setValueAtTime(0.13, t + 0.45);
        env.gain.setTargetAtTime(0, t + 0.45, 0.08);
        for (let k = 0; k < 6; k++) band.frequency.setTargetAtTime(r(700, 1300), t + k * 0.09, 0.03);
        return;
      }
      case 'stir': {
        const { env, band } = hiss(g.brown, 'bandpass', 420, 2, 0.8);
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime(0.14, t + 0.15);
        env.gain.setTargetAtTime(0, t + 0.5, 0.08);
        band.frequency.setValueAtTime(350, t);
        band.frequency.linearRampToValueAtTime(650, t + 0.3);
        band.frequency.linearRampToValueAtTime(400, t + 0.6);
        knock(380, 300, 0.05, 0.05, t + 0.3);
        return;
      }
    }
  }

  /**
   * A house's door (base detail part 6.3), from `pos`: opening, its latch's click and a short creak of its hinges as it
   * swings; shutting, the creak and then the latch dropping with a knock of the leaf on its frame. Synthesized and quiet:
   * the repo has no door samples, and nothing is generated for it.
   */
  door(open: boolean, pos: SoundPos): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g, t = ctx.currentTime;
    const out = panner(ctx, TOOL_FALLOFF, pos, g.master);
    const r = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
    const click = (at: number, peak: number): void => {
      const env = gain(ctx, 0, out);
      const src = noise(ctx, g.white);
      src.connect(filter(ctx, 'bandpass', r(2600, 3200), 4)).connect(env);
      pulse(env.gain, at, peak, 0.0008, 0.007);
      src.start(at, Math.random(), 0.06);
    };
    // The creak: a buzz through a narrow band, its pitch wandering as the hinge turns.
    const creakAt = open ? t + 0.08 : t, len = open ? 0.42 : 0.3;
    const o = osc(ctx, 'sawtooth', r(140, 170));
    const band = filter(ctx, 'bandpass', r(900, 1100), 9);
    const env = gain(ctx, 0, out);
    o.connect(band).connect(env);
    env.gain.setValueAtTime(0, creakAt);
    env.gain.linearRampToValueAtTime(0.022, creakAt + 0.05);
    env.gain.setValueAtTime(0.022, creakAt + len - 0.08);
    env.gain.linearRampToValueAtTime(0, creakAt + len);
    for (let k = 0; k < 5; k++) o.frequency.setTargetAtTime(r(120, 200), creakAt + (k * len) / 5, 0.03);
    o.start(creakAt);
    o.stop(creakAt + len + 0.05);
    if (open) click(t, 0.12);
    else {
      click(t + len + 0.05, 0.16);
      const k = osc(ctx, 'sine', 120), ke = gain(ctx, 0, out);
      k.frequency.setValueAtTime(120, t + len + 0.05);
      k.frequency.exponentialRampToValueAtTime(60, t + len + 0.15);
      k.connect(ke);
      pulse(ke.gain, t + len + 0.05, 0.12, 0.002, 0.04);
      k.start(t + len + 0.05);
      k.stop(t + len + 0.5);
    }
  }

  /** A burst of two to four sharp clicks from `pos`. */
  huskClick(pos: SoundPos): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g, t = ctx.currentTime;
    const env = gain(ctx, 0, panner(ctx, HUSK_FALLOFF, pos, g.master));
    const src = noise(ctx, g.white);
    src.connect(filter(ctx, 'bandpass', 2200 + Math.random() * 1400, 3)).connect(env);
    const clicks = 2 + Math.floor(Math.random() * 3);
    const gap = 0.04 + Math.random() * 0.03;
    for (let i = 0; i < clicks; i++) pulse(env.gain, t + i * gap, 2.2 - i * 0.3, 0.0015, 0.006);
    src.start(t, Math.random(), clicks * gap + 0.1);
  }

  /** Short wet sniffs from `pos`: three, a pause, two more. */
  sniff(pos: SoundPos): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g, t = ctx.currentTime;
    const env = gain(ctx, 0, panner(ctx, HUSK_FALLOFF, pos, g.master));
    const band = filter(ctx, 'bandpass', 1100, 1.4);
    const src = noise(ctx, g.white);
    src.connect(band).connect(env);
    for (const at of SNIFF_TIMES) {
      env.gain.setValueAtTime(0, t + at);
      env.gain.linearRampToValueAtTime(0.9, t + at + 0.07);
      env.gain.setTargetAtTime(0, t + at + 0.07, 0.04);
      band.frequency.setValueAtTime(1100, t + at);
      band.frequency.linearRampToValueAtTime(2100, t + at + 0.15);
    }
    src.start(t, Math.random(), SNIFF_TIMES[SNIFF_TIMES.length - 1] + 0.4);
  }

  /** Sets the recorded roars a Husk's scream plays, replacing any set before; none goes back to the synth. */
  setRoars(buffers: readonly AudioBuffer[]): void {
    this.roars = buffers;
  }

  /**
   * A Husk's scream from `pos`, starting `delay` s from now and silent again `length` s later: two detuned saws,
   * distorted, through two throat formants, over a rasp of breath. It shoots up, wails and falls away with a fast
   * waver; `pitch` scales the voice and the throat together. With recorded roars set (setRoars) it plays one of those
   * instead, at `pitch` as its playback rate, through the same envelope and panner.
   */
  scream(pos: SoundPos, opts: { delay: number; pitch: number; length: number }): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g, S = SHRIEK, k = opts.pitch, len = opts.length;
    const t = ctx.currentTime + Math.max(0, opts.delay), end = t + len, stop = end + 0.05;
    const env = gain(ctx, 0, panner(ctx, SCREAM_FALLOFF, pos, g.master));
    if (this.roars.length > 0) {
      // A recorded roar: the length and the fall are shaped by the envelope, as the synth's are, and `pitch` is the rate.
      const roar = sample(ctx, this.roars[roarPick(pos, this.screams++, this.roars.length)], k);
      roar.connect(env);
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(ROAR_LEVEL, t + S.attack);
      env.gain.setValueAtTime(ROAR_LEVEL, t + len * 0.6);
      env.gain.linearRampToValueAtTime(ROAR_LEVEL * 0.3, t + len * 0.85);
      env.gain.linearRampToValueAtTime(0, end);
      roar.start(t);
      roar.stop(stop);
      return;
    }
    // The voice: two saws a few cents apart, held steady, squared off by the shaper.
    const shaper = ctx.createWaveShaper();
    shaper.curve = shriekCurve();
    shaper.oversample = '4x'; // the clipped saws are bright: keep their top end from folding back down
    const voices = gain(ctx, 0.5, shaper);
    for (const cents of S.detune) {
      const o = osc(ctx, 'sawtooth', S.from * k);
      o.detune.value = cents;
      const f = o.frequency;
      f.setValueAtTime(S.from * k, t);
      f.exponentialRampToValueAtTime(S.peak * k, t + S.rise);
      f.exponentialRampToValueAtTime(S.sag * k, t + len * S.sagAt);
      f.exponentialRampToValueAtTime(S.to * k, end);
      o.connect(voices);
      o.start(t);
      o.stop(stop);
    }
    // The throat: the voice's harmonics sweep through two formants, the lower opening as the scream climbs.
    const [[f1, q1, l1], [f2, q2, l2]] = S.formants;
    const mouth = filter(ctx, 'bandpass', f1 * k, q1);
    shaper.connect(mouth).connect(gain(ctx, l1, env));
    shaper.connect(filter(ctx, 'bandpass', f2 * k, q2)).connect(gain(ctx, l2, env));
    mouth.frequency.setValueAtTime(f1 * k * 0.75, t);
    mouth.frequency.linearRampToValueAtTime(f1 * k, t + S.rise);
    mouth.frequency.linearRampToValueAtTime(f1 * k * 0.85, end);
    // The breath: hissing noise, rattled by the voice itself, louder as the scream gives out.
    const rasp = gain(ctx, S.rasp, env);
    const src = noise(ctx, g.white, 0.9 + Math.random() * 0.2);
    src.connect(filter(ctx, 'bandpass', S.raspBand * k, 1.1)).connect(rasp);
    shaper.connect(gain(ctx, S.rattle)).connect(rasp.gain);
    rasp.gain.setValueAtTime(S.rasp, t);
    rasp.gain.linearRampToValueAtTime(S.raspTail, end);
    // A fast attack, a hold, and a release over the last 40%: two ramps, so it falls fast and then trails off.
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(S.level, t + S.attack);
    env.gain.setValueAtTime(S.level, t + len * 0.6);
    env.gain.linearRampToValueAtTime(S.level * 0.3, t + len * 0.85);
    env.gain.linearRampToValueAtTime(0, end);
    src.start(t, Math.random(), len + 0.05);
  }

  /**
   * Someone talking, from `pos`: a phrase of a few soft syllables for each of the `lines` shown (one at least, and
   * MURMUR.phrases at most), muffled so no word is heard. `voice` (a hash of who it is) gives them their own pitch and
   * vowel, so each person sounds like themselves every time.
   */
  murmur(pos: SoundPos, voice: number, lines = 1): void {
    const g = this.live;
    if (!g) return;
    this.hush(); // one voice at a time: the last node's murmur ends where this one starts
    const { ctx } = g, M = MURMUR, t0 = ctx.currentTime;
    const phrases = Math.min(Math.max(1, Math.floor(lines)), M.phrases);
    const v = voice >>> 0;
    const pitch = M.pitch[0] + ((v & 0xffff) / 0xffff) * (M.pitch[1] - M.pitch[0]);
    const vowel = M.vowel[0] + ((v >>> 16) / 0xffff) * (M.vowel[1] - M.vowel[0]);
    const env = gain(ctx, 0, panner(ctx, VOICE_FALLOFF, pos, g.master));
    const muffle = filter(ctx, 'lowpass', M.muffle);
    muffle.connect(env);
    const mouth = filter(ctx, 'bandpass', vowel, 1.6);
    mouth.connect(muffle);
    const throat = osc(ctx, 'sawtooth', pitch);
    throat.connect(mouth);
    const wander = (x: number): number => x * (1 + (Math.random() * 2 - 1) * M.wander);
    const syllables: number[] = [];
    let t = t0 + 0.02;
    for (let phrase = 0; phrase < phrases; phrase++) {
      if (phrase > 0) t += M.pause - M.gap; // a breath between lines
      const n = M.syllables[0] + Math.floor(Math.random() * (M.syllables[1] - M.syllables[0] + 1));
      for (let i = 0; i < n; i++) {
        const len = M.length[0] + Math.random() * (M.length[1] - M.length[0]);
        syllables.push(t, len);
        throat.frequency.setTargetAtTime(wander(pitch) * (1 - (M.fall * i) / n), t, 0.02);
        mouth.frequency.setTargetAtTime(wander(vowel), t, 0.03);
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime(M.level, t + 0.03);
        env.gain.setTargetAtTime(0, t + len * 0.6, len * 0.25);
        t += len + M.gap;
      }
    }
    throat.start(t0);
    throat.stop(t + 0.3);
    this.talk = { env, throat, syllables };
  }

  /** Mouth opening for the current voice. Read the audio clock directly so dropped frames do not shift a phrase. */
  get murmurOpen(): number {
    const voice = this.talk, ctx = this.g?.ctx;
    if (!voice || ctx?.state !== 'running') return 0;
    const now = ctx.currentTime, beats = voice.syllables;
    for (let i = 0; i < beats.length; i += 2) {
      const t = now - beats[i], len = beats[i + 1];
      if (t < 0) break;
      if (t >= len) continue;
      // Follow the attack, relax through the vowel, then close during the scheduled gap.
      const f = Math.min(t / 0.035, (len - t) / (len * 0.67), 1);
      return f * f * (3 - 2 * f) * (0.64 + 0.36 * (len - MURMUR.length[0]) / (MURMUR.length[1] - MURMUR.length[0]));
    }
    return 0;
  }

  /** Cuts off the murmur playing, with a short fade: the talk is over, or the next node's murmur is to start. */
  hush(): void {
    const g = this.g, voice = this.talk;
    this.talk = null;
    if (!g || !voice) return;
    const t = g.ctx.currentTime;
    voice.env.gain.cancelScheduledValues(t); // the syllables still to come
    glide(voice.env.gain, 0, t, MURMUR.cut);
    voice.throat.stop(t + MURMUR.cutStop);
  }

  /**
   * A sound of the story, at `at` if it has a place (it fades with distance as everything placed does), or in the head
   * if not. The story's own sounds are made by storySounds.ts; the engine's own ids go to the methods it already has,
   * with fixed options (STORY_ENGINE), the spatial ones sounding where the listener stands when no place is given.
   */
  story(id: StorySound, at?: SoundPos, liftSeconds: number = STORY_ENGINE.cageLiftSeconds): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g, t = ctx.currentTime;
    const here = (): SoundPos => (Number.isFinite(this.lis.x) ? { x: this.lis.x, z: this.lis.z } : { x: 0, z: 0 });
    // Everything the sound plays goes through `fade` and every source it starts is logged, so hushStory() can end it.
    const real = g.master, sources: AudioScheduledSourceNode[] = [];
    const fade = gain(ctx, 1, ENGINE_SOUNDS.has(id) || !at ? real : panner(ctx, STORY_FALLOFF, at, real));
    try {
      switch (id) {
        // The engine's own: its methods build their nodes on g.master, so for this call that is the fade.
        case 'scream': case 'bell': case 'cageLift': case 'murmur': case 'horn': case 'doorOpen':
          g.master = fade;
          sourceLog = sources;
          if (id === 'scream') this.scream(at ?? here(), STORY_ENGINE.scream);
          else if (id === 'bell') this.bell(at ?? here());
          else if (id === 'cageLift') this.cageLift(at ?? here(), liftSeconds);
          else if (id === 'murmur') this.murmur(at ?? here(), STORY_ENGINE.murmur.voice, STORY_ENGINE.murmur.lines);
          else if (id === 'horn') this.horn();
          else this.doorOpen();
          break;
        default:
          playStorySound(ctx, fade, id, t, 1, sources);
      }
    } finally {
      g.master = real;
      sourceLog = null;
    }
    const voice: StoryVoice = { fade, live: new Set(sources), hushed: false };
    // Once every source has ended there is nothing to cut: let the entry go.
    for (const s of sources) {
      s.onended = () => {
        voice.live.delete(s);
        if (voice.live.size > 0) return;
        this.storyVoices = this.storyVoices.filter((v) => v !== voice);
        if (voice.hushed) fade.disconnect();
      };
    }
    if (voice.live.size > 0) this.storyVoices.push(voice);
  }

  /**
   * A skipped scene's sounds end: every sound `story()` started and that is still sounding (the story's own, and the
   * engine's scream, bell, horn, cageLift, doorOpen and murmur when a scene asked for them) fades with a talk's cut
   * time constant, its sources stop MURMUR.cutStop s on, and its fade is let go once they have. The game's own plays of
   * those same sounds, outside a story, are not touched.
   */
  hushStory(): void {
    const g = this.g, voices = this.storyVoices;
    this.storyVoices = [];
    if (!g) return;
    const t = g.ctx.currentTime;
    for (const v of voices) {
      v.hushed = true;
      glide(v.fade.gain, 0, t, MURMUR.cut);
      for (const s of v.live) {
        try {
          s.stop(t + MURMUR.cutStop);
        } catch {
          // already ended
        }
      }
    }
  }

  /** Taking a page: a crinkle of paper and a soft two-note chime. */
  pickup(): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g, t = ctx.currentTime;
    const paper = gain(ctx, 0, g.master);
    const src = noise(ctx, g.white);
    src.connect(filter(ctx, 'highpass', 2400)).connect(paper);
    for (const [at, peak] of [[0, 0.16], [0.07, 0.11], [0.15, 0.08]]) pulse(paper.gain, t + at, peak, 0.004, 0.025);
    src.start(t, Math.random(), 0.4);
    for (const [f, at] of [[784, 0.05], [1175, 0.17]]) {
      const bell = osc(ctx, 'sine', f);
      const env = gain(ctx, 0, g.master);
      bell.connect(env);
      pulse(env.gain, t + at, 0.09, 0.01, 0.3);
      bell.start(t + at);
      bell.stop(t + at + 1.8);
    }
  }

  /** The Dev voice setting, 0..1 (Settings › Sound): the dev's spoken lines' own volume under the master. */
  setDevVoice(volume: number): void {
    this.devVoiceLevel = finite01(volume);
    const out = this.speechOut;
    if (out && out.ctx === this.g?.ctx) glide(out.node.gain, this.devVoiceLevel * DEV_VOICE_LEVEL, out.ctx.currentTime, GLIDE_FAST);
  }

  /**
   * Says a dev line (audio/devSpeech): its clips one after another from now, each from its `from` to its `to` second
   * (the silence either end trimmed), a gap's seconds of nothing, and SPEECH_JOIN s between two clips. A line still
   * being said is stopped first. Returns how long it lasts (s); 0 with no running sound, when nothing is said.
   */
  speak(parts: readonly ({ buffer: AudioBuffer; from: number; to: number } | { gap: number })[]): number {
    const g = this.live;
    if (!g) return 0;
    this.stopSpeech();
    const { ctx } = g;
    if (!this.speechOut || this.speechOut.ctx !== ctx) this.speechOut = { ctx, node: gain(ctx, this.devVoiceLevel * DEV_VOICE_LEVEL, g.master) };
    const start = ctx.currentTime + 0.02;
    let t = start, clips = 0;
    for (const p of parts) {
      if ('gap' in p) {
        t += Math.max(0, p.gap);
        continue;
      }
      const len = Math.max(0, p.to - p.from);
      if (len <= 0) continue;
      if (clips > 0) t += SPEECH_JOIN;
      const src = ctx.createBufferSource();
      src.buffer = p.buffer;
      src.connect(this.speechOut.node);
      src.start(t, p.from, len);
      this.speaking.push(src);
      src.onended = () => {
        src.disconnect();
        const i = this.speaking.indexOf(src);
        if (i >= 0) this.speaking.splice(i, 1);
      };
      t += len;
      clips++;
    }
    return clips > 0 ? t - ctx.currentTime : 0;
  }

  /** Stops the dev's line being said, if one is (a run's end, a new line). */
  stopSpeech(): void {
    for (const src of this.speaking.splice(0)) {
      try {
        src.stop();
      } catch {
        /* not started yet in a suspended context, or already stopped */
      }
      src.disconnect();
    }
  }

  /**
   * One key of the dev's typing (beta §17.1, audio/typing): a quiet click, a space softer, a backspace sharper. `ahead`
   * puts it that many seconds on, for a frame that strikes more than one key.
   */
  keyClick(kind: KeyKind, ahead = 0): void {
    const g = this.live;
    if (!g) return;
    typeClick(g.ctx, g.master, g.white, kind, g.ctx.currentTime + Math.max(0, ahead), Math.random());
  }

  /** Two hollow taps close to the listener, answering the player's signal. */
  devKnock(): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g;
    const start = ctx.currentTime;
    for (const offset of [0, 0.32]) {
      const at = start + offset, weight = offset ? 0.84 : 1;
      // A knuckle hitting the pane, then the brief resonance of the glass and frame.
      const hit = noise(ctx, g.white, offset ? 0.92 : 1);
      const strike = gain(ctx, 0, g.master);
      hit.connect(filter(ctx, 'lowpass', 2600, 0.9)).connect(strike);
      pulse(strike.gain, at, 0.36 * weight, 0.0008, 0.009);
      hit.start(at, offset, 0.09);
      for (const [hz, end, level, decay] of [[181, 98, 0.18, 0.029], [447, 409, 0.066, 0.022], [1316, 1316, 0.018, 0.04]] as const) {
        const tone = osc(ctx, 'sine', hz);
        tone.frequency.setValueAtTime(hz, at);
        tone.frequency.exponentialRampToValueAtTime(end, at + 0.055);
        const body = gain(ctx, 0, g.master);
        tone.connect(body);
        pulse(body.gain, at, level * weight, 0.002, decay);
        tone.start(at);
        tone.stop(at + 0.3);
      }
    }
  }

  /** A wrong code on the exit panel: a short, low, beating buzz. */
  buzz(): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g, t = ctx.currentTime;
    const env = gain(ctx, 0, g.master);
    const tone = filter(ctx, 'lowpass', 1300, 0.8);
    tone.connect(env);
    for (const f of [98, 103.6]) {
      const o = osc(ctx, 'square', f);
      o.connect(tone);
      o.start(t);
      o.stop(t + 0.7);
    }
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.09, t + 0.012);
    env.gain.setValueAtTime(0.09, t + 0.42);
    env.gain.setTargetAtTime(0, t + 0.42, 0.03);
  }

  /**
   * Not Responding's freeze (audio/endingSounds): on, the master (every other sound, music too) goes under at once and
   * one ~120 ms slice of sound loops straight to the speakers at the master's level; on again adds nothing. Off, the
   * loop fades out quickly and the master comes back to setMaster()'s level, so what was hushed is heard again. Starting
   * needs the context running, as a one-shot does; silence() ends it too.
   */
  stuck(on: boolean): void {
    if (!on) {
      const g = this.g, loop = this.stuckLoop;
      this.stuckLoop = null;
      if (!g || !loop) return;
      const t = g.ctx.currentTime;
      loop.stop(t);
      g.master.gain.cancelScheduledValues(t);
      glide(g.master.gain, this.level * MASTER, t, STUCK.back);
      return;
    }
    if (this.stuckLoop) return;
    const g = this.live;
    if (!g) return;
    const { ctx } = g, t = ctx.currentTime;
    g.master.gain.cancelScheduledValues(t);
    glide(g.master.gain, 0, t, STUCK.hush);
    // Past the master (it is hushed) and its limiter: at its level, the loop stays well under the limiter's threshold.
    this.stuckLoop = startStuck(ctx, ctx.destination, this.level * MASTER);
  }

  /**
   * MAZE!!'s credits tune (The First Game, audio/endingSounds): on plays it once from the start, about 11 s, through the
   * master (not the music bus: the music setting and the duck leave it alone); on while it plays fades that one out and
   * starts again. Off fades it out quickly and stops every note. Starting needs the context running, as a one-shot does.
   */
  tune(on: boolean): void {
    const g0 = this.g, playing = this.tuning;
    this.tuning = null;
    if (g0 && playing) playing.stop(g0.ctx.currentTime);
    if (!on) return;
    const g = this.live;
    if (!g) return;
    this.tuning = playTune(g.ctx, g.master, g.ctx.currentTime + (playing ? TUNE_GAP : 0));
  }

  /** The exit door sinking: a juddering stone rumble for `seconds`, then a thud as it bottoms out. */
  doorOpen(seconds = DOOR_SECONDS): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g, t = ctx.currentTime, end = t + seconds + 1;
    const env = gain(ctx, 0, g.master);
    const body = gain(ctx, 0.75, env);
    const grit = noise(ctx, g.brown);
    grit.connect(filter(ctx, 'lowpass', 260)).connect(body);
    const rumble = osc(ctx, 'sawtooth', 30);
    rumble.connect(filter(ctx, 'lowpass', 110)).connect(gain(ctx, 0.4, body));
    const judder = osc(ctx, 'sine', 7);
    judder.connect(gain(ctx, 0.25)).connect(body.gain);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.3, t + 0.25);
    env.gain.setValueAtTime(0.3, t + seconds - 0.3);
    env.gain.setTargetAtTime(0, t + seconds - 0.3, 0.12);
    grit.start(t, Math.random(), seconds + 1);
    for (const o of [rumble, judder]) {
      o.start(t);
      o.stop(end);
    }
    const thud = osc(ctx, 'sine', 60);
    thud.frequency.setValueAtTime(60, t + seconds);
    thud.frequency.exponentialRampToValueAtTime(32, t + seconds + 0.3);
    const thudEnv = gain(ctx, 0, g.master);
    thud.connect(thudEnv);
    pulse(thudEnv.gain, t + seconds, 0.45, 0.006, 0.11);
    thud.start(t + seconds);
    thud.stop(end);
  }

  /** DEV debug read of the listener, the grind and breath pools, the cookhouse murmur and the music bus. */
  probe(): AudioProbe {
    const g = this.g;
    if (!g) return { state: this.state, listener: null, grind: [], breath: [], cookhouse: null, roars: this.roars.length };
    const L = g.ctx.listener, l = this.lis;
    const listener: AudioProbe['listener'] = L.positionX
      ? { x: L.positionX.value, z: L.positionZ.value, forward: [L.forwardX.value, L.forwardY.value, L.forwardZ.value], up: [L.upX.value, L.upY.value, L.upZ.value] }
      : { x: l.x, z: l.z, forward: [Math.sin(l.yaw), 0, -Math.cos(l.yaw)], up: [0, 1, 0] };
    const read = (v: PoolVoice) => ({ id: v.id, x: v.panner.positionX?.value ?? NaN, z: v.panner.positionZ?.value ?? NaN, gain: v.out.gain.value });
    const grind = g.grind.map((v) => ({ ...read(v), ratchet: v.ratchet }));
    const maze = g.maze.state;
    const music = {
      on: this.musicOn, volume: g.music.gain.value, duck: g.duck.gain.value, base: this.base !== null,
      maze: maze.sounding ? { zone: maze.zone, urgency: this.mazeUrgency, tempo: maze.tempo } : null,
    };
    return { state: g.ctx.state, listener, grind, breath: g.breath.map(read), cookhouse: g.cook.gain.value, roars: this.roars.length, music };
  }

  /** The graph, when one-shots can play now. */
  private get live(): Graph | null {
    // A run's first frame can come before the build's task, and a sound it asks for (the opening's chains, at t = 0)
    // is never asked again: in a context already running, or whose gesture's resume is in flight (waking), it lands the
    // build here. A context neither would drop the sound anyway, so the build waits for its task.
    const waking = this.waking !== null;
    if (this.pending && (waking || this.pending.ctx.state === 'running')) this.land();
    return this.g && (waking || this.g.ctx.state === 'running') ? this.g : null;
  }

  /** The context, built or still waiting for its graph. */
  private get ctx(): AudioContext | null {
    return this.g?.ctx ?? this.pending?.ctx ?? null;
  }
}

// ---- building blocks ----

/**
 * Takes the pool's voice free longest for `id`, or null when every one is taken. A voice let go less than HANDOVER
 * s ago is still fading for its last owner, so it dips to silence first: `at` is when it is silent, and only then may
 * it move, change character and come back up.
 */
function claim<V extends PoolVoice>(pool: V[], id: number, t: number): { voice: V; at: number } | null {
  let free: V | undefined;
  for (const v of pool) if (v.id === null && (!free || v.freeSince < free.freeSince)) free = v;
  if (!free) return null;
  free.id = id;
  free.out.gain.cancelScheduledValues(t); // a rise still pending from an earlier hand-over
  if (t - free.freeSince >= HANDOVER) return { voice: free, at: t };
  glide(free.out.gain, 0, t, HANDOVER_DIP);
  return { voice: free, at: t + HANDOVER_GAP };
}

/** Lets go of the voice `id` holds, fading it out. */
function release(pool: PoolVoice[], id: number, t: number): void {
  const v = pool.find((voice) => voice.id === id);
  if (!v) return;
  v.id = null;
  v.freeSince = t;
  // A hand-over's rise may still be scheduled up to HANDOVER_GAP ahead; dropping it makes the stop final.
  v.out.gain.cancelScheduledValues(t);
  glide(v.out.gain, 0, t, GLIDE_RELEASE);
}

function glide(p: AudioParam, v: number, t: number, tau: number): void {
  p.setTargetAtTime(v, t, tau);
}

/**
 * A fade of `fade` s as a glide's time constant: about 95% of the way there by then (three time constants). Never under
 * GLIDE_FAST, so a fade of 0, or one that is not a number, still never clicks.
 */
function fadeTau(fade: number): number {
  return Math.max(GLIDE_FAST, (Number.isFinite(fade) ? fade : 0) / 3);
}

/** setValueAtTime under glide's signature, so either can be picked. */
function jump(p: AudioParam, v: number, t: number, _tau?: number): void {
  p.setValueAtTime(v, t);
}

/** A spike on `p`: up to `peak` over `attack` seconds, then a decay with time constant `tau`. */
function pulse(p: AudioParam, t: number, peak: number, attack: number, tau: number): void {
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + attack);
  p.setTargetAtTime(0, t + attack, tau);
}

function gain(ctx: BaseAudioContext, v: number, to?: AudioNode): GainNode {
  const n = ctx.createGain();
  n.gain.value = v;
  if (to) n.connect(to);
  return n;
}

function filter(ctx: BaseAudioContext, type: BiquadFilterType, freq: number, q = 0.707): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}

function osc(ctx: BaseAudioContext, type: OscillatorType, freq: number): OscillatorNode {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  sourceLog?.push(o);
  return o;
}

/** A looping noise source; one-shots stop it with start()'s duration. */
function noise(ctx: BaseAudioContext, buffer: AudioBuffer, rate = 1): AudioBufferSourceNode {
  const s = ctx.createBufferSource();
  s.buffer = buffer;
  s.loop = true;
  s.playbackRate.value = rate;
  sourceLog?.push(s);
  return s;
}

/** A recorded sound played once, at `rate`, not looping; logged like the other sources so hushStory() can cut it. */
function sample(ctx: BaseAudioContext, buffer: AudioBuffer, rate: number): AudioBufferSourceNode {
  const s = ctx.createBufferSource();
  s.buffer = buffer;
  s.playbackRate.value = rate;
  sourceLog?.push(s);
  return s;
}

/** An HRTF panner at `pos` feeding `to`. */
function panner(ctx: BaseAudioContext, f: Falloff, pos: SoundPos, to: AudioNode): PannerNode {
  const p = ctx.createPanner();
  p.panningModel = 'HRTF';
  p.distanceModel = 'inverse';
  p.refDistance = f.ref;
  p.rolloffFactor = f.rolloff;
  p.maxDistance = 10000;
  if (p.positionX) {
    p.positionX.value = pos.x;
    p.positionY.value = 0;
    p.positionZ.value = pos.z;
  } else p.setPosition(pos.x, 0, pos.z);
  p.connect(to);
  return p;
}

/** Glides a long-lived panner to `pos`; a time constant of 0 puts it there at once. */
function movePanner(p: PannerNode, pos: SoundPos, t: number, tau: number): void {
  if (!p.positionX) return p.setPosition(pos.x, 0, pos.z);
  const set = tau > 0 ? glide : jump;
  set(p.positionX, pos.x, t, tau);
  set(p.positionZ, pos.z, t, tau);
}

/**
 * `seconds` of mono noise. White is flat; brown is integrated white, so mostly low rumble, with its mean removed
 * and its ends matched so it loops without a click. Cosmetic, so Math.random is allowed.
 */
function noiseBuffer(ctx: BaseAudioContext, seconds: number, brown: boolean): AudioBuffer {
  const buf = ctx.createBuffer(1, Math.round(seconds * ctx.sampleRate), ctx.sampleRate);
  const d = buf.getChannelData(0);
  const n = d.length;
  let b = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    d[i] = brown ? (b = (b + 0.02 * w) / 1.02) : w;
  }
  if (brown) {
    const drift = d[n - 1] - d[0];
    let mean = 0;
    for (let i = 0; i < n; i++) mean += (d[i] -= (drift * i) / (n - 1));
    mean /= n;
    let peak = 0;
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs((d[i] -= mean)));
    for (let i = 0; i < n; i++) d[i] *= 0.9 / (peak || 1);
  }
  return buf;
}

/** The graph, at master level `level`, the music gain at `music` and the duck at `duck`. */
function build(ctx: AudioContext, level: number, music: number, duck: number): Graph {
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.25;
  limiter.connect(ctx.destination);
  const master = gain(ctx, level * MASTER, limiter);
  const duckGain = gain(ctx, duck, master);
  const musicGain = gain(ctx, music, duckGain);
  const white = noiseBuffer(ctx, 2, false);
  const brown = noiseBuffer(ctx, 6, true);
  const L = ctx.listener;
  if (L.positionX) {
    L.positionY.value = 0;
    L.forwardY.value = 0;
    L.upX.value = 0;
    L.upY.value = 1;
    L.upZ.value = 0;
  } else L.setOrientation(0, 0, -1, 0, 1, 0);
  return {
    ctx,
    master,
    music: musicGain,
    duck: duckGain,
    white,
    brown,
    wind: windVoice(ctx, brown, master),
    cook: cookhouseVoice(ctx, white, brown, master),
    heart: heartVoice(ctx, brown, master),
    grind: Array.from({ length: CONFIG.AUDIO.grindVoices }, () => grindVoice(ctx, white, brown, master)),
    breath: Array.from({ length: CONFIG.AUDIO.breathVoices }, () => breathVoice(ctx, white, master)),
    maze: new MazeVoice(ctx, musicGain, white, brown),
  };
}

/** Two decorrelated bands of brown noise, one per ear, whose pitch howls and whose level gusts. Starts silent. */
function windVoice(ctx: AudioContext, brown: AudioBuffer, master: AudioNode): GainNode {
  const level = gain(ctx, 0, master);
  const gusts = gain(ctx, 0.8, level);
  const merge = ctx.createChannelMerger(2);
  merge.connect(gusts);
  const gust = osc(ctx, 'sine', 0.11);
  gust.connect(gain(ctx, 0.25)).connect(gusts.gain);
  const howl = osc(ctx, 'sine', 0.07);
  const howlDepth = gain(ctx, 160);
  howl.connect(howlDepth);
  for (const ear of [0, 1]) {
    const band = filter(ctx, 'bandpass', 420 + ear * 80, 0.6);
    howlDepth.connect(band.frequency);
    const src = noise(ctx, brown);
    src.connect(band).connect(merge, 0, ear);
    src.start(0, Math.random() * brown.duration);
  }
  gust.start();
  howl.start();
  return level;
}

/**
 * The cookhouse murmur: a crowd's talk, muffled, as three bands of noise where voices sit, each swelling and falling
 * on slow beats of its own so it comes and goes as talk does. Starts silent; AudioEngine.cookhouse levels it.
 */
function cookhouseVoice(ctx: AudioContext, white: AudioBuffer, brown: AudioBuffer, master: AudioNode): GainNode {
  const level = gain(ctx, 0, master);
  const muffle = filter(ctx, 'lowpass', 2000);
  muffle.connect(level);
  for (const [buffer, freq, q, share, rates] of [
    [brown, 520, 1.4, 0.9, [1.7, 0.63]], [white, 1250, 2.2, 0.18, [2.3, 0.9]], [brown, 300, 1, 0.6, [0.8, 0.37]],
  ] as const) {
    const band = gain(ctx, share * 0.5, muffle);
    const src = noise(ctx, buffer, 0.9 + Math.random() * 0.2);
    src.connect(filter(ctx, 'bandpass', freq, q)).connect(band);
    for (const rate of rates) {
      const lfo = osc(ctx, 'sine', rate);
      lfo.connect(gain(ctx, share * 0.22)).connect(band.gain);
      lfo.start();
    }
    src.start(0, Math.random() * buffer.duration);
  }
  return level;
}

/** A bowl or a spoon set down at the cookhouse at audio time `t`: two short pings, at `peak`. Cosmetic, so Math.random. */
function clink(g: Graph, t: number, peak: number): void {
  const { ctx } = g, f = 2400 + Math.random() * 1400;
  const env = gain(ctx, 0, g.master);
  for (const [ratio, share] of [[1, 1], [2.7, 0.4]] as const) {
    const o = osc(ctx, 'sine', f * ratio);
    o.connect(gain(ctx, share, env));
    o.start(t);
    o.stop(t + 0.4);
  }
  pulse(env.gain, t, peak, 0.001, 0.05);
}

/** A soft low thump (a triangle that drops in pitch, plus muffled noise) gated by an envelope the beats drive. */
function heartVoice(ctx: AudioContext, brown: AudioBuffer, master: AudioNode): Heart {
  const env = gain(ctx, 0);
  env.connect(filter(ctx, 'lowpass', 320)).connect(gain(ctx, HEART_LEVEL, master));
  const body = osc(ctx, 'triangle', 55);
  body.connect(env);
  const thump = noise(ctx, brown);
  thump.connect(filter(ctx, 'lowpass', 160)).connect(gain(ctx, 0.5, env));
  body.start();
  thump.start(0, Math.random() * brown.duration);
  return { env, pitch: body.frequency, last: -Infinity };
}

/** One lub-dub at audio time `t`; the dub follows closer at a fast rate. */
function beat(h: Heart, t: number, period: number): void {
  const dub = t + Math.min(0.18, period * 0.35);
  pulse(h.env.gain, t, 1, 0.012, 0.03);
  pulse(h.env.gain, dub, 0.6, 0.012, 0.03);
  h.pitch.setValueAtTime(68, t);
  h.pitch.exponentialRampToValueAtTime(42, t + 0.1);
  h.pitch.setValueAtTime(62, dub);
  h.pitch.exponentialRampToValueAtTime(40, dub + 0.1);
}

/**
 * One pooled grind voice: brown-noise grit and a sawtooth rumble, a little white-noise scrape, all juddering at
 * a few hertz, through an HRTF panner. Every voice gets its own pitches and noise offsets so a chorus of them does
 * not phase. Silent until grindStart.
 */
function grindVoice(ctx: AudioContext, white: AudioBuffer, brown: AudioBuffer, master: AudioNode): GrindVoice {
  const plain = { judder: 5 + Math.random() * 4, depth: 0.3, rumble: 34 + Math.random() * 10, grit: 380 + Math.random() * 160 };
  const p = panner(ctx, GRIND_FALLOFF, { x: 0, z: 0 }, master);
  const out = gain(ctx, 0, p);
  const body = gain(ctx, 0.7, out);
  const grit = noise(ctx, brown, 0.9 + Math.random() * 0.2);
  const gritTone = filter(ctx, 'lowpass', plain.grit, 0.9);
  grit.connect(gritTone).connect(body);
  const scrape = noise(ctx, white);
  scrape.connect(filter(ctx, 'bandpass', 1400 + Math.random() * 500, 1.2)).connect(gain(ctx, 0.1, body));
  const rumble = osc(ctx, 'sawtooth', plain.rumble);
  rumble.connect(filter(ctx, 'lowpass', 130)).connect(gain(ctx, 0.35, body));
  const judder = osc(ctx, 'sine', plain.judder);
  const depth = gain(ctx, plain.depth);
  judder.connect(depth).connect(body.gain);
  grit.start(0, Math.random() * brown.duration);
  scrape.start(0, Math.random() * white.duration);
  rumble.start();
  judder.start();
  return {
    id: null, out, panner: p, freeSince: -Infinity, ratchet: false,
    judderRate: judder.frequency, judderDepth: depth.gain, rumblePitch: rumble.frequency, gritTone: gritTone.frequency, plain,
  };
}

/**
 * One pooled Husk breath: white noise through a throaty band, rattled at a low buzz for the rasp, swelling and
 * fading on a slow breath cycle whose pitch lifts on the draw in. Each voice breathes at its own rate. Silent until
 * breathStart.
 */
function breathVoice(ctx: AudioContext, white: AudioBuffer, master: AudioNode): PoolVoice {
  const p = panner(ctx, HUSK_FALLOFF, { x: 0, z: 0 }, master);
  const out = gain(ctx, 0, p);
  const cycle = gain(ctx, 0.5, out);
  const rasp = gain(ctx, 0.55, cycle);
  const band = filter(ctx, 'bandpass', 520 + Math.random() * 160, 2.2);
  const src = noise(ctx, white, 0.8 + Math.random() * 0.2);
  src.connect(band).connect(rasp);
  const rattle = osc(ctx, 'sawtooth', 24 + Math.random() * 8);
  rattle.connect(gain(ctx, 0.45)).connect(rasp.gain);
  const lung = osc(ctx, 'sine', 0.22 + Math.random() * 0.08);
  lung.connect(gain(ctx, 0.5)).connect(cycle.gain);
  lung.connect(gain(ctx, 220)).connect(band.frequency);
  src.start(0, Math.random() * white.duration);
  rattle.start();
  lung.start();
  return { id: null, out, panner: p, freeSince: -Infinity };
}

/** Moves a grind voice to the ratchet's character or back to its own plain one. */
function voiceCharacter(v: GrindVoice, ratchet: boolean, t: number, set: typeof glide): void {
  v.ratchet = ratchet;
  const p = v.plain;
  set(v.judderRate, ratchet ? RATCHET.judder : p.judder, t, GLIDE_VOICE);
  set(v.judderDepth, ratchet ? RATCHET.depth : p.depth, t, GLIDE_VOICE);
  set(v.rumblePitch, p.rumble * (ratchet ? RATCHET.rumble : 1), t, GLIDE_VOICE);
  set(v.gritTone, p.grit * (ratchet ? RATCHET.grit : 1), t, GLIDE_VOICE);
}

import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';

/** Where the player is for the music's sake: the camp (base) or out in the maze. */
export type MusicPlace = 'base' | 'maze';

/**
 * What the music should be doing right now: the base pieces, the maze music, or nothing. `urgency` (0..1) is the maze
 * music's speed-up, `zone` the version to play, and `baseLevel` how much of the base music's day level is left.
 */
export interface MusicCue {
  kind: 'base' | 'maze' | 'none';
  urgency: number;
  zone: number;
  baseLevel: number;
}

/** The music's timing (seconds) and levels (0..1), read by the engine, the maze voice and the director. */
export const MUSIC = {
  /** The silence between two base pieces, drawn at random from this range. */
  gapMin: 60,
  gapMax: 180,
  /** The first base piece of a day starts this long after the day begins, drawn from this range. */
  firstMin: 5,
  firstMax: 20,
  /**
   * The next base piece is asked for (fetched and decoded) this long before it is due (ruling R55), so the song is not held
   * through the silence between plays. It covers a slow fetch and decode on a weak phone. A piece due now is asked for now.
   */
  preload: 20,
  /** Coming home at urgency 0 starts a base piece at once if none has played for longer than this. */
  homeAfter: 60,
  /** The crossfade at the gates, between the base music and the maze music. */
  crossfade: 3,
  /** The maze music's fade-out when the gates close. */
  closeFade: 1,
  /** How long the maze music's held chord lasts when the player comes home during the speed-up. */
  resolve: 3,
  /** The fade-out when the player turns the music off. */
  offFade: 1,
  /** Music level while someone talks (a fraction of its level), and while a cutscene plays. */
  talkDuck: 0.5,
  cutsceneDuck: 0,
  /** Music level on the title screen. */
  titleLevel: 0.6,
} as const;

/**
 * The exponent on the speed-up's rise: 1 is a straight line, above 1 holds back early and rushes late. The ear may
 * tune it; the endpoints and the rise stay true for any positive value.
 */
export const URGENCY_CURVE = 1;

/** The speed-up: 0 until the runners are back, rising to 1 as the gates shut at the end of dusk, 0 at night and dawn. */
export function urgencyAt(tp: TimePoint): number {
  const span = CONFIG.DAY - CONFIG.RUNNERS.back + CONFIG.DUSK;
  let elapsed: number;
  switch (tp.phase) {
    case 'day':
      elapsed = tp.t - CONFIG.RUNNERS.back;
      break;
    case 'dusk':
      elapsed = CONFIG.DAY - CONFIG.RUNNERS.back + tp.t;
      break;
    default:
      return 0;
  }
  const line = Math.min(1, Math.max(0, elapsed / span));
  return Math.pow(line, URGENCY_CURVE);
}

/** The base music through dusk: full by day, falling straight to silence by the gates' last GATE_CLOSE s, then none. */
export function baseDuskLevel(tp: TimePoint): number {
  switch (tp.phase) {
    case 'day':
      return 1;
    case 'dusk':
      return Math.min(1, Math.max(0, 1 - tp.t / (CONFIG.DUSK - CONFIG.GATE_CLOSE)));
    default:
      return 0;
  }
}

/** The cue by time and place: night and dawn are silent; by day and dusk the camp has the base, the maze its own music. */
export function musicCue(tp: TimePoint, place: MusicPlace, zone: number): MusicCue {
  return musicCueInto({ kind: 'none', urgency: 0, zone, baseLevel: 0 }, tp, place, zone);
}

/** musicCue written into `out`, which it returns: the director's one scratch cue, so no frame makes one (review M4). */
export function musicCueInto(out: MusicCue, tp: TimePoint, place: MusicPlace, zone: number): MusicCue {
  const silent = tp.phase === 'night' || tp.phase === 'dawn';
  out.kind = silent ? 'none' : place;
  out.urgency = silent ? 0 : urgencyAt(tp);
  out.zone = zone;
  out.baseLevel = !silent && place === 'base' ? baseDuskLevel(tp) : 0;
  return out;
}

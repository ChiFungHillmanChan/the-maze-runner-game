import { CONFIG } from '../config';
import type { Phase, TimePoint } from '../core/clock';
import type { AudioEngine } from './audio';
import { baseDuskLevel, MUSIC, musicCueInto, type MusicCue, type MusicPlace } from './musicCue';
import type { PieceSource } from './musicLoader';

// What music plays when: the base pieces with silence between, the maze music by zone and urgency, the homecoming,
// the dusk fade, the silent night, the ducks and the title. AudioEngine only makes the sounds (ruling R16); the
// director decides when, from each frame's time and place (musicCue), as Soundscape does for the other sounds. Game
// calls update() once a frame of a run, the title updateTitle() once a second, Settings setEnabled(), and the run's end
// stop(). The base schedule runs on the audio clock (MusicFrame.now), which stands still while paused. One decoded base
// piece (about 46 MB) is held at a time (ruling R37), and not through the silence between plays (ruling R55): the next is
// asked for MUSIC.preload s before it is due, not when the last has ended or been stopped, and only where a base piece
// could start (not in the maze, at night, in dusk's fade or a homecoming's quiet, nor for a piece due after the day's end). Whatever makes a piece due now (a
// homecoming, music turned on, a day's or the title's first piece, within preload) asks for it at once, and it starts as
// soon as it has loaded. The game ships one piece (ruling R52), so the same piece is asked for again (R53, R54): it is
// never the same twice running only while another can play.

/** Ruling R18: a change of place counts once it has held this long (s), so the gate line itself changes nothing. */
export const PLACE_HOLD = 0.5;
/** Ruling R13: the base piece's level is sent again once its target has moved this far, or when the cue changes. */
export const LEVEL_STEP = 0.02;
/**
 * The fade (s) each of those steps takes. Each step aims at the dusk's level this far ahead (ruling R25), so the base
 * piece is at 0 by the gates' last 15 s, not a fade after.
 */
export const STEP_FADE = 1;

export interface MusicFrame {
  /** AudioEngine.now(): the audio clock, frozen while paused. */
  now: number;
  tp: TimePoint;
  place: MusicPlace;
  /** The zone (sector) stood in, for the maze music's version. */
  zone: number;
  /** A dialogue is open. */
  talking: boolean;
  /** A story movie is playing. */
  cutscene: boolean;
}

/** The AudioEngine calls the director makes; the tests stand a recorder in for it. */
export type MusicOut = Pick<AudioEngine, 'basePlay' | 'baseLevel' | 'baseStop' | 'mazeMusic' | 'mazeStop' | 'mazeResolve' | 'musicDuck'>;

/** What the music was playing to: a run's cue, or the title. */
type Scene = MusicCue['kind'] | 'title';

export class MusicDirector {
  private enabled = true;
  /** The last frame's audio time: what setEnabled() and stop() act at between frames. */
  private now = 0;
  /** The last run frame's phase and day; null before a run's first frame. */
  private phase: Phase | null = null;
  private day = 0;
  /** What the last frame (or title tick) played to; null before any, and after stop(). */
  private scene: Scene | null = null;
  /** The place that counts (R18), and another one the frames have shown since `since`. */
  private place: MusicPlace = 'base';
  private pending: MusicPlace | null = null;
  private since = 0;
  /** The maze voice: off, on (asked to play, not stopped since), or resolving (its held chord may still ring). */
  private voice: 'off' | 'on' | 'resolving' = 'off';
  /** The base piece playing (-1 for none), when it ends, and the level last sent to it. */
  private playing = -1;
  private endsAt = 0;
  private sent = 0;
  /** The piece wanted to play next (-1 for none; never while one plays), and the last one played: the next is never it. */
  private next = -1;
  private last = -1;
  /** When the next piece is due: Infinity until a day (or the title) begins. */
  private nextAt = Infinity;
  /** When a base piece was last heard (one running on at 0 under the maze music is not), for the homecoming. */
  private heardAt = -Infinity;
  /** Home during the speed-up: no base piece until the next day begins (or a jump back to urgency 0). */
  private quiet = false;
  /** A base piece could start here and now (R55): the yard by day at full level, not quiet, or the title. Only then is one asked for. */
  private open = false;
  /** When the day ends on the audio clock (the last frame's), -Infinity from dusk on, Infinity on the title: a piece due at or after it cannot start in the day (R55). */
  private dayEnds = Infinity;
  /** A scratch time point for the base level's look-ahead, and the frame's cue (review M4), so no frame allocates. */
  private readonly ahead: TimePoint = { day: 1, phase: 'day', t: 0 };
  private readonly cue: MusicCue = { kind: 'none', urgency: 0, zone: 0, baseLevel: 0 };
  /** The duck last sent. */
  private ducked = 1;

  /** `random` is cosmetic (the gaps, the next piece), so Math.random is allowed. */
  constructor(
    private readonly out: MusicOut,
    private readonly pieces: PieceSource,
    private readonly random: () => number = Math.random,
  ) {}

  /** The base piece playing (its index in the pieces, at 0 under the maze music too), or null for none: the dev read's (W-MU). */
  get playingPiece(): number | null {
    return this.playing >= 0 ? this.playing : null;
  }

  /** One frame of a run. */
  update(f: MusicFrame): void {
    this.now = f.now;
    this.duck(f.cutscene ? MUSIC.cutsceneDuck : f.talking ? MUSIC.talkDuck : 1);
    this.tick();
    // A day begins with the phase turning to day, or with a run's first frame by day (a new run, a load).
    const first = this.phase === null;
    if (f.tp.phase === 'day' && (first || this.phase !== 'day' || this.day !== f.tp.day)) this.dayBegins();
    this.phase = f.tp.phase;
    this.day = f.tp.day;
    const cue = musicCueInto(this.cue, f.tp, this.settle(f.place, first), f.zone);
    this.maze(cue);
    this.base(cue, f.tp);
    this.scene = cue.kind;
  }

  /** The title's tick, about once a second: the base pieces at MUSIC.titleLevel, with the same gaps. */
  updateTitle(now: number): void {
    this.now = now;
    this.duck(1);
    this.tick();
    const changed = this.scene !== 'title';
    if (changed && this.playing < 0) this.nextAt = now + this.draw(MUSIC.firstMin, MUSIC.firstMax);
    this.open = true;
    this.dayEnds = Infinity;
    if (this.enabled) {
      this.queue();
      if (this.playing < 0) {
        if (now >= this.nextAt) this.play(MUSIC.titleLevel);
      } else this.level(MUSIC.titleLevel, changed);
    }
    this.scene = 'title';
  }

  /**
   * Music on or off (Settings). Off fades both voices out over MUSIC.offFade, the maze voice's nodes then let go (R19),
   * and lets go of every piece it asked for (R21); nothing more is asked for until on. On picks the cue up where the
   * game stands (R23): in the yard by day or on the title a piece is due at once, so it is asked for at once and starts
   * as soon as it has loaded; in the maze it is asked for at the homecoming (R55). The maze music comes back next
   * frame; dusk's fade, a homecoming's quiet, the night and the dawn still start no piece.
   */
  setEnabled(on: boolean): void {
    if (on === this.enabled) return;
    this.enabled = on;
    if (on) {
      if (this.scene === 'base' || this.scene === 'title') this.nextAt = this.now; // none is playing: off let it go
      this.queue(); // asks only where a piece could start
      return;
    }
    this.halt();
    if (this.next >= 0) this.pieces.release(this.next);
    this.next = -1;
  }

  /** The run is over: both voices stop, and the next frame (a new run) or title tick starts afresh. */
  stop(): void {
    this.halt();
    this.phase = null;
    this.scene = null;
    this.quiet = false;
    this.open = false;
    this.dayEnds = Infinity;
  }

  /** Both voices fade out over MUSIC.offFade, and the piece playing is let go. */
  private halt(): void {
    this.out.baseStop(MUSIC.offFade);
    this.out.mazeStop(MUSIC.offFade);
    this.voice = 'off';
    if (this.playing >= 0) this.ended(this.now);
  }

  /** The place that counts: the frame's once it has held PLACE_HOLD s (R18), and at once on a run's first frame. */
  private settle(place: MusicPlace, first: boolean): MusicPlace {
    if (first || place === this.place) {
      this.place = place;
      this.pending = null;
    } else if (place !== this.pending) {
      this.pending = place;
      this.since = this.now;
    } else if (this.now - this.since >= PLACE_HOLD) {
      this.place = place;
      this.pending = null;
    }
    return this.place;
  }

  /**
   * The maze voice: every frame in the maze; home in the speed-up, resolved; home by day, crossfaded out under the base;
   * and at the gates' close (or a jump into the night), stopped within MUSIC.closeFade, cutting short a resolve still
   * holding its chord (R25).
   */
  private maze(cue: MusicCue): void {
    if (!this.enabled) return; // R19: setEnabled(false) stopped it once
    if (cue.kind === 'maze') {
      this.out.mazeMusic(cue.zone, cue.urgency);
      this.voice = 'on';
    } else if (cue.kind === 'none') {
      if (this.voice !== 'off') this.out.mazeStop(MUSIC.closeFade);
      this.voice = 'off';
    } else if (this.voice === 'on') {
      if (cue.urgency > 0) {
        this.out.mazeResolve();
        this.voice = 'resolving';
      } else {
        this.out.mazeStop(MUSIC.crossfade);
        this.voice = 'off';
      }
    }
  }

  /** The base pieces: the schedule, the homecoming, and the piece's level by place and dusk. */
  private base(cue: MusicCue, tp: TimePoint): void {
    const changed = cue.kind !== this.scene;
    if (this.scene === 'maze' && cue.kind === 'base') {
      if (cue.urgency > 0) this.quiet = true; // the maze music resolves instead, and the horn and the bell follow
      else if (this.playing < 0 && this.now - this.heardAt > MUSIC.homeAfter) this.nextAt = this.now; // "made it home"
    }
    if (cue.kind === 'base' && cue.urgency === 0) this.quiet = false; // set only above 0: a jump back lifts it (R25)
    this.open = cue.kind === 'base' && !this.quiet && cue.baseLevel >= 1;
    this.dayEnds = tp.phase === 'day' ? this.now + CONFIG.DAY - tp.t : -Infinity;
    if (!this.enabled) return;
    this.queue();
    if (cue.kind === 'none') this.cut(MUSIC.closeFade);
    else if (cue.kind === 'maze') this.level(0, changed); // it runs on under the maze music, for a step back in
    else if (this.quiet) this.cut(MUSIC.crossfade);
    else if (this.playing >= 0) this.level(this.aheadLevel(tp), changed);
    else if (this.now >= this.nextAt && cue.baseLevel >= 1) this.play(1); // none starts once dusk has begun its fade
  }

  /** Keeps when a base piece was last heard, and lets the piece go once it has played to its end. */
  private tick(): void {
    if (this.playing < 0) return;
    if (this.scene === 'base' || this.scene === 'title') this.heardAt = Math.min(this.now, this.endsAt);
    if (this.now >= this.endsAt) this.ended(this.endsAt);
  }

  /** The base level STEP_FADE s after `tp`: what a step sent now should land on (R25). */
  private aheadLevel(tp: TimePoint): number {
    const a = this.ahead;
    a.day = tp.day;
    a.phase = tp.phase;
    a.t = tp.t + STEP_FADE;
    return baseDuskLevel(a);
  }

  private dayBegins(): void {
    this.quiet = false;
    if (this.playing < 0) this.nextAt = this.now + this.draw(MUSIC.firstMin, MUSIC.firstMax);
  }

  /** The piece wanted next starts, if it has loaded (else it starts once it lands). The one after waits for its end. */
  private play(level: number): void {
    const i = this.next, buffer = i >= 0 ? this.pieces.buffer(i) : null;
    if (!buffer) return;
    this.out.basePlay(buffer, level, MUSIC.crossfade);
    this.playing = this.last = i;
    this.endsAt = this.now + buffer.duration;
    this.sent = level;
    this.next = -1;
  }

  /** The piece playing fades out over `fade` s and is let go. */
  private cut(fade: number): void {
    if (this.playing < 0) return;
    this.out.baseStop(fade);
    this.ended(this.now);
  }

  /** The piece playing ended at `at` (played through, or stopped): it is let go, and the next is due after a gap. */
  private ended(at: number): void {
    this.pieces.release(this.playing);
    this.playing = -1;
    this.nextAt = at + this.draw(MUSIC.gapMin, MUSIC.gapMax);
  }

  /**
   * Picks and asks for the next piece, if none is wanted (or the one wanted failed) and none is playing (R37: the one
   * playing is let go first): never a failed one, and never the last played while another piece can play (R53), so a
   * lone piece, or the one survivor, plays again after its gap. Not before MUSIC.preload s ahead of its due time, not
   * where no base piece could start, and not for a piece due once the day has ended (it could not start in dusk's fade,
   * and the next day re-times it): the decoded song is not held through the rest (R55). A piece due now (nextAt now or
   * past) is asked for at once. An ask already made stays as it is.
   */
  private queue(): void {
    if (this.playing >= 0 || !this.open || this.now < this.nextAt - MUSIC.preload || this.nextAt >= this.dayEnds) return;
    if (this.next >= 0 && !this.pieces.failed(this.next)) return;
    this.next = -1;
    const { count } = this.pieces;
    let options = 0;
    for (let i = 0; i < count; i++) if (this.playable(i)) options++;
    if (options === 0) {
      // None but the last played can play: it plays again if it hasn't failed, else nothing is wanted (and nothing spins).
      if (this.last >= 0 && !this.pieces.failed(this.last)) this.want(this.last);
      return;
    }
    let k = Math.min(options - 1, Math.floor(this.random() * options));
    for (let i = 0; i < count; i++) {
      if (!this.playable(i) || k-- > 0) continue;
      this.want(i);
      return;
    }
  }

  private want(i: number): void {
    this.next = i;
    this.pieces.want(i);
  }

  private playable(i: number): boolean {
    return i !== this.last && !this.pieces.failed(i);
  }

  /**
   * The piece playing moves to `target`: sent when the cue changed (over MUSIC.crossfade), or once the target has moved
   * LEVEL_STEP from the last sent (R13), or reached 0 or 1, so a fade's last small step still lands.
   */
  private level(target: number, changed: boolean): void {
    if (this.playing < 0) return;
    const moved = Math.abs(target - this.sent);
    if (!changed && moved < LEVEL_STEP && !(moved > 0 && (target === 0 || target === 1))) return;
    this.out.baseLevel(target, changed ? MUSIC.crossfade : STEP_FADE);
    this.sent = target;
  }

  private duck(level: number): void {
    if (level === this.ducked) return;
    this.ducked = level;
    this.out.musicDuck(level);
  }

  private draw(min: number, max: number): number {
    return min + this.random() * (max - min);
  }
}

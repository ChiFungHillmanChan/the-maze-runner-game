// The live narrator in a run (S19; design docs/superpowers/specs/2026-12-05-live-dev-narrator-design.md): the dev
// talking while you play. It hears every dev-log event as it is written (game/betaLog onEvent) and offers a reaction
// (story/liveLines LivePicker), sometimes an "I didn't ask for that" for an act no TODO asked for; it watches today's
// TODOs for their prompts and reminders (story/promptWatch, logging `ignored` as a TODO's time ends), the dev's own night
// (story/nightLife), standing still, and long quiet (a doubt). No live lines during a talk, a scene, a set piece,
// the black or a card, or while the dev's own lines are queued: those come first. As a build
// runs it says what it is fixing, straight after the build's own lines. It speaks through DevVoice.sayCue, so caption,
// voice and the journal's Log tab are the dev's as ever.

import type { TimePoint } from '../core/clock';
import { tpAt } from '../core/hours';
import { rngFor } from '../core/rng';
import type { DevLine } from '../story/devLines';
import { absOf, buildTime, ctOf, type DevSave, type LogKind, type PatchNote } from '../story/devlog';
import type { HeardView } from '../story/heard';
import type { HumanityStage } from '../story/humanity';
import { LivePicker, type Want } from '../story/liveLines';
import { fixLines, nightWant } from '../story/nightLife';
import { promptStep } from '../story/promptWatch';
import { REPLIES, type LiveTrigger } from '../story/script/s19live';
import { THREAD_DRY } from '../story/script/s21thread';
import type { TodoId } from '../story/todos';
import type { Fills } from '../story/typer';
import type { RunSystem, StepFrame } from './system';

/** The dev log as the narrator hears it. */
export interface NarratorLog {
  readonly dev: DevSave;
  stage(): HumanityStage;
  logEvent(kind: LogKind, subject?: string, place?: string): void;
  /** Calls `fn` with every event written from now on; returns the way to stop. */
  onEvent(fn: (kind: LogKind, subject?: string, place?: string) => void): () => void;
  onBuild: ((note: PatchNote, changed: readonly string[]) => void) | null;
}

export interface NarratorHost {
  readonly seed: number;
  readonly log: NarratorLog;
  /** The dev's voice: how many lines wait there, and what it will not say now (DevVoice.closed). */
  readonly voice: { sayCue(id: string | undefined, text: string, fills?: Fills): void; readonly pending: number; readonly closed: HeardView };
  /** A talk, a scene, the black, a card or a menu is up: no live line now. */
  busy(): boolean;
  /** Work is in hand (game/duties): whoever stands at it is not standing still. */
  working?(): boolean;
  /** A set piece is in play (S20, beats/setPieces): its lines are the dev's, so no reaction is offered. */
  pieceActive?(): boolean;
  /** Daytime and on solid ground in camp. Only invite an answer where jumping is safe. */
  inCamp?(): boolean;
  /** Today's TODO lines (dayTodos and the extras). */
  todos(day: number): readonly TodoId[];
  /** How a person's id is said ({person}). */
  nameOf(subject: string): string;
  readonly player: { readonly x: number; readonly z: number };
}

/** The dev log's kinds the dev reacts to, and as what. `talk` is `duty` when its place says so. */
export const TRIGGER_OF: Readonly<Record<string, LiveTrigger>> = {
  wall: 'climbStart', climb: 'climbTop', fell: 'fell', jump: 'jump', jumpgap: 'jumpgap', maze: 'maze', breakdoor: 'breakdoor',
  hithusk: 'hithusk', truck: 'truck', stack: 'stack', shortcut: 'shortcut', sunset: 'sunset', walkback: 'walkback', map: 'map',
  journal: 'journal', axe: 'axe', door: 'door', vault: 'vault', cutdown: 'cutdown', callright: 'callright', callwrong: 'callwrong',
  message: 'message', talk: 'talk',
};
/** After a specific reaction, an unsolicited repeat can get "I didn't ask for that" (OFFSCRIPT_ODDS). */
const OFFSCRIPT: ReadonlySet<string> = new Set(['wall', 'truck', 'breakdoor', 'hithusk', 'stack', 'shortcut', 'door', 'axe']);
export const OFFSCRIPT_ODDS = 0.35;
/** Real seconds standing still before the dev notices; the least move that counts as moving (m). */
export const STILL_AFTER = 45;
const STILL_MOVE = 0.5;
/** The same out in the maze by day, where there is nobody else to notice (blind round 5: 40 s in a corner, unremarked). */
export const STILL_IN_MAZE = 25;
/** What the dev says of the walk itself (a dead end, a note) leaves this long since anything they said (real s). */
export const WALK_QUIET = 25;
const WALK: ReadonlySet<LiveTrigger> = new Set(['note', 'deadend', 'circle', 'landmark']);
/** Real seconds with no event before the dev may doubt itself. */
export const DOUBT_AFTER = 60;
/** Real seconds the dev has said nothing, with something to say something of, before "I've run out of things to say". */
export const DRY_AFTER = 300;
/** A day's TODOs are prompted only once the run has gone this many game seconds (day 1's wake lines first). */
const SETTLE = 30;
/** A build's fix lines only when the build is this recent (game s): a load's catch-up builds say nothing. */
const FIX_FRESH = 30;

export class LiveNarrator implements RunSystem {
  private readonly picker: LivePicker;
  private now = 0;
  private lastEvent = 0;
  private lastSaid = 0;
  private stillAt = { x: 0, z: 0, since: 0, told: false };
  private prev: TimePoint | null = null;
  /** The day number of the night last slept through: its dawn is no night stayed up (nightWant held). */
  private slept = -1;
  private settledFrom: number | null = null;
  private note: PatchNote | null = null;
  private rolls = 0;
  private readonly stop: () => void;
  private readonly chained: NarratorLog['onBuild'];

  get awaitingAnswer(): boolean {
    return this.picker.awaitingAnswer;
  }

  constructor(private readonly host: NarratorHost) {
    this.picker = new LivePicker(host.seed);
    this.stop = host.log.onEvent((kind, subject, place) => this.heard(kind, subject, place));
    this.chained = host.log.onBuild;
    host.log.onBuild = (note, changed) => {
      this.chained?.(note, changed);
      this.note = note;
    };
    this.stillAt = { x: host.player.x, z: host.player.z, since: 0, told: false };
  }

  step(f: StepFrame): void {
    const tp = f.tp, abs = absOf(tp.day, ctOf(tp));
    if (this.settledFrom === null && tp.phase === 'dawn') this.slept = tp.day; // a Continue or a rollback wakes at the dawn: no night stayed up
    this.settledFrom ??= abs + SETTLE;
    const log = this.host.log, stage = log.stage();
    // A queued line isn't logged until typing starts. Rebuild these requests from the latest log each step so
    // a prompt can't outlive its task or repeat after the voice has caught up. The wake line is a one-off.
    this.picker.forget('prompt');
    this.picker.forget('night', (w) => f.jumped || (w.kind === 'night' && w.id !== 'goodnight'));
    if (f.jumped) {
      this.picker.forget('react');
      this.picker.forget('doubt');
      this.lastEvent = this.now;
      this.stillAt = { x: this.host.player.x, z: this.host.player.z, since: this.now, told: false };
    }
    // The night slept through: the clock jumped from after 21:00 to the morning. The bedroll wakes you at the dawn of the
    // same day number (Clock.wakeAtDawn: the day turns after the dawn); a jump can land in the next day.
    const prev = this.prev;
    const morning = prev !== null && ((tp.phase === 'dawn' && tp.day === prev.day && prev.phase !== 'dawn') || (tp.phase === 'day' && tp.day === prev.day + 1));
    if (f.jumped && prev && morning && ctOf(prev) >= ctOf(tpAt(prev.day, '21:00'))) {
      this.slept = prev.day;
      this.offer({ kind: 'night', id: 'goodnight' });
    }
    this.prev = tp;
    const note = this.note;
    this.note = null;
    if (note && !f.jumped && abs - buildTime(note.day, note.build) <= FIX_FRESH) {
      for (const l of fixLines(note, stage, this.host.voice.closed)) this.say(l);
    }
    if (f.input.interact || f.input.useHeld) this.stillAt.since = this.now; // slamming the gate twenty times is not standing about (blind play, round 7)
    if (f.jumped) return;
    const p = promptStep(tp, log.dev, stage, this.host.todos(tp.day), this.settledFrom, this.host.voice.closed);
    for (const id of p.ignored) log.logEvent('ignored', id);
    if (this.host.pieceActive?.()) return;
    for (const w of p.wants) this.offer(w);
    const n = this.slept === tp.day ? null : nightWant(tp, log.dev);
    if (n) this.offer(n);
  }

  draw(_dt: number, realDt: number): void {
    this.now += realDt;
    const pl = this.host.player, s = this.stillAt;
    const piece = this.host.pieceActive?.() === true;
    if (piece || this.host.busy()) {
      // Reactions still age during a conversation, but reading it isn't time spent standing around.
      if (piece) this.picker.forget('react');
      s.since += realDt;
      this.lastEvent += realDt;
      return;
    }
    if (Math.hypot(pl.x - s.x, pl.z - s.z) > STILL_MOVE) {
      if (s.told) this.picker.forget('react', (w) => w.kind === 'react' && w.trigger === 'still');
      this.stillAt = { x: pl.x, z: pl.z, since: this.now, told: false };
    } else if (this.host.working?.() === true) s.since = this.now; // `Waiting for a task`, to someone picking the dev's herbs
    else if (!s.told && this.now - s.since >= (this.host.inCamp?.() === false ? STILL_IN_MAZE : STILL_AFTER)) {
      s.told = true;
      this.offer({ kind: 'react', trigger: 'still' });
    }
    if (this.now - this.lastEvent >= DOUBT_AFTER && this.picker.quietFor(this.now) >= DOUBT_AFTER) this.offer({ kind: 'doubt' });
    else this.picker.forget('doubt');
    const busy = this.host.voice.pending > 0;
    const day = this.prev?.day ?? 1;
    const inCamp = this.prev?.phase === 'day' && this.host.inCamp?.() === true;
    const line = this.picker.next(this.now, { dev: this.host.log.dev, seed: this.host.seed, stage: this.host.log.stage(), nameOf: (x) => this.host.nameOf(x), heard: this.host.voice.closed }, day, busy, inCamp);
    if (line) {
      this.say(line);
      // The first steps into the maze: the button is a corner or two off, and not pressed yet.
      const dev = this.host.log.dev;
      if (day === 1 && line.id.startsWith('live.maze.') && !dev.log.some((e) => e.p === dev.pass && e.kind === 'setpiece' && e.subject === 'button')) {
        this.host.voice.sayCue('live.maze.button', REPLIES['live.maze.button']);
      }
    }
    // The player goes on, and there is nothing new left to say of it: the dev says that, once a game.
    else if (!busy && this.picker.dry && this.now - this.lastSaid >= DRY_AFTER) this.host.voice.sayCue('thread.dry', THREAD_DRY);
  }

  dispose(): void {
    this.stop();
    this.host.log.onBuild = this.chained;
  }

  /**
   * What the walk through the maze comes to (game/mazeWalk): `trigger` is said like a deed the log heard, but a remark on
   * the walk itself only when the dev has been quiet a while: the maze has a dead end every half minute.
   */
  notice(trigger: LiveTrigger, subject?: string): void {
    if (this.host.pieceActive?.() === true) return;
    if (WALK.has(trigger) && this.now - this.lastSaid < WALK_QUIET) return;
    this.lastEvent = this.now;
    this.offer({ kind: 'react', trigger, subject });
  }

  private offer(w: Want): void {
    this.picker.offer(w, this.now);
  }

  private say(l: DevLine): void {
    this.host.voice.sayCue(l.id, l.text, l.fills);
  }

  private heard(kind: LogKind, subject?: string, place?: string): void {
    if (kind === 'said') {
      this.lastSaid = this.now;
      this.picker.dry = false;
      if (subject === 'live.jump.listen') this.picker.listen(this.now);
      return;
    }
    if (kind !== 'walk') this.lastEvent = this.now; // a step on through the maze is no event: the dev may still doubt itself
    if (this.host.pieceActive?.() === true) return;
    let trigger = TRIGGER_OF[kind];
    if (!trigger) return;
    if (kind === 'talk' && place === 'duty') trigger = 'duty';
    const fills: Record<string, string | number> = {};
    if ((kind === 'talk' || kind === 'breakdoor' || kind === 'callright') && subject !== undefined) fills.person = this.host.nameOf(subject);
    const dev = this.host.log.dev;
    if (OFFSCRIPT.has(kind) && dev.log.some((e) => e.p === dev.pass && e.kind === 'said' && e.subject?.startsWith(`live.${trigger}.`))
      && rngFor(this.host.seed, 'live.offscript', this.rolls++).next() < OFFSCRIPT_ODDS) trigger = 'offscript';
    const inCamp = kind === 'jump' && this.prev?.phase === 'day' && this.host.inCamp?.() === true;
    this.offer({ kind: 'react', trigger, subject, fills, inCamp });
  }
}

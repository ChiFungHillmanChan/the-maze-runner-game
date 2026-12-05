// The live narrator in a run (S19; design docs/superpowers/specs/2026-12-05-live-dev-narrator-design.md): the dev
// talking while you play. It hears every dev-log event as it is written (game/betaLog onEvent) and offers a reaction
// (story/liveLines LivePicker), sometimes an "I didn't ask for that" for an act no TODO asked for; it watches today's
// TODOs for their prompts and the ignore ladder (story/promptWatch, logging `ignored` at a give-up), the dev's own night
// (story/nightLife), standing still, and long quiet (a doubt). At most one live line every GAP real seconds, never while
// a talk, a scene, the black or a card is up, nor while the dev's own lines are queued: those come first. As a build
// runs it says what it is fixing, straight after the build's own lines. It speaks through DevVoice.sayCue, so caption,
// voice and the journal's Log tab are the dev's as ever.

import type { TimePoint } from '../core/clock';
import { tpAt } from '../core/hours';
import { rngFor } from '../core/rng';
import type { DevLine } from '../story/devLines';
import { absOf, buildTime, ctOf, type DevSave, type LogKind, type PatchNote } from '../story/devlog';
import type { HumanityStage } from '../story/humanity';
import { LivePicker, type Want } from '../story/liveLines';
import { fixLines, nightWant } from '../story/nightLife';
import { promptStep } from '../story/promptWatch';
import type { LiveTrigger } from '../story/script/s19live';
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
  readonly voice: { sayCue(id: string | undefined, text: string, fills?: Fills): void; readonly pending: number };
  /** A talk, a scene, the black, a card or a menu is up: no live line now. */
  busy(): boolean;
  /** A set piece is in play (S20, beats/setPieces): its lines are the dev's, so no reaction is offered. */
  pieceActive?(): boolean;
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
/** Acts no TODO ever asks for: sometimes said as "I didn't ask for that" (OFFSCRIPT_ODDS). */
const OFFSCRIPT: ReadonlySet<string> = new Set(['wall', 'truck', 'breakdoor', 'hithusk', 'stack', 'shortcut', 'door', 'axe', 'jump']);
export const OFFSCRIPT_ODDS = 0.35;
/** Real seconds standing still before the dev notices; the least move that counts as moving (m). */
export const STILL_AFTER = 45;
const STILL_MOVE = 0.5;
/** Real seconds with no event before the dev may doubt itself. */
export const DOUBT_AFTER = 60;
/** A day's TODOs are prompted only once the run has gone this many game seconds (day 1's wake lines first). */
const SETTLE = 30;
/** A build's fix lines only when the build is this recent (game s): a load's catch-up builds say nothing. */
const FIX_FRESH = 30;

export class LiveNarrator implements RunSystem {
  private readonly picker: LivePicker;
  private now = 0;
  private lastEvent = 0;
  private stillAt = { x: 0, z: 0, since: 0, told: false };
  private prev: TimePoint | null = null;
  /** The day number of the night last slept through: its dawn is no night stayed up (nightWant held). */
  private slept = -1;
  private settledFrom: number | null = null;
  private note: PatchNote | null = null;
  private rolls = 0;
  private readonly stop: () => void;
  private readonly chained: NarratorLog['onBuild'];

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
    this.settledFrom ??= abs + SETTLE;
    const log = this.host.log, stage = log.stage();
    // The night slept through: the clock jumped from after 21:00 to the morning. The bedroll wakes you at the dawn of the
    // same day number (Clock.wakeAtDawn: the day turns after the dawn); a jump can land in the next day.
    const prev = this.prev;
    const morning = prev !== null && ((tp.phase === 'dawn' && tp.day === prev.day && prev.phase !== 'dawn') || (tp.phase === 'day' && tp.day === prev.day + 1));
    if (f.jumped && prev && morning && ctOf(prev) >= ctOf(tpAt(prev.day, '21:00'))) {
      this.slept = prev.day;
      this.picker.forget('night'); // what the night asked before the sleep is not for the morning after
      this.offer({ kind: 'night', id: 'goodnight' });
    }
    this.prev = tp;
    const note = this.note;
    this.note = null;
    if (note && !f.jumped && abs - buildTime(note.day, note.build) <= FIX_FRESH) {
      for (const l of fixLines(note, stage)) this.say(l);
    }
    if (f.jumped) return;
    const p = promptStep(tp, log.dev, stage, this.host.todos(tp.day), this.settledFrom);
    for (const id of p.ignored) log.logEvent('ignored', id);
    for (const w of p.wants) this.offer(w);
    const n = this.slept === tp.day ? null : nightWant(tp, log.dev);
    if (n) this.offer(n);
  }

  draw(_dt: number, realDt: number): void {
    this.now += realDt;
    const pl = this.host.player, s = this.stillAt;
    if (Math.hypot(pl.x - s.x, pl.z - s.z) > STILL_MOVE) this.stillAt = { x: pl.x, z: pl.z, since: this.now, told: false };
    else if (!s.told && this.now - s.since >= STILL_AFTER && !this.host.busy()) {
      s.told = true;
      this.offer({ kind: 'react', trigger: 'still' });
    }
    if (this.now - this.lastEvent >= DOUBT_AFTER && this.picker.quietFor(this.now) >= DOUBT_AFTER) this.offer({ kind: 'doubt' });
    const busy = this.host.busy() || this.host.voice.pending > 0;
    const day = this.prev?.day ?? 1;
    const line = this.picker.next(this.now, { dev: this.host.log.dev, seed: this.host.seed, stage: this.host.log.stage(), nameOf: (x) => this.host.nameOf(x) }, day, busy);
    if (line) this.say(line);
  }

  dispose(): void {
    this.stop();
    this.host.log.onBuild = this.chained;
  }

  private offer(w: Want): void {
    this.picker.offer(w, this.now);
  }

  private say(l: DevLine): void {
    this.host.voice.sayCue(l.id, l.text, l.fills);
  }

  private heard(kind: LogKind, subject?: string, place?: string): void {
    if (kind === 'said') return;
    this.lastEvent = this.now;
    if (this.host.pieceActive?.() === true) return;
    let trigger = TRIGGER_OF[kind];
    if (!trigger) return;
    if (kind === 'talk' && place === 'duty') trigger = 'duty';
    const fills: Record<string, string | number> = {};
    if ((kind === 'talk' || kind === 'breakdoor') && subject !== undefined) fills.person = this.host.nameOf(subject);
    if (OFFSCRIPT.has(kind) && rngFor(this.host.seed, 'live.offscript', this.rolls++).next() < OFFSCRIPT_ODDS) trigger = 'offscript';
    this.offer({ kind: 'react', trigger, fills });
  }
}

import type { TimePoint } from '../core/clock';
import { tpAt } from '../core/hours';
import { rngFor } from '../core/rng';
import { SECTORS } from '../core/sectors';
import { testLabel } from '../story/book';
import {
  buildCall, caughtLine, devHistory, duskLines, glyphOf, lunchLines, nightLine, openLine, saidEntry, type DevLine, type DuskExtra,
  type Glyph, type LogRow, type VoiceCtx,
} from '../story/devLines';
import { lineKey, type Heard, type HeardView } from '../story/heard';
import { isInstruction } from '../story/pieceIds';
import { CYCLE, LUNCH_START, PHASE_START, absOf, buildTime, ctOf, type DevSave, type PatchNote } from '../story/devlog';
import type { HumanityStage } from '../story/humanity';
import { defaultNameOf } from '../story/patches';
import type { S2Id } from '../story/script/s2';
import { ThreadClock, beatFacts, closedNow, isBeat, isFixed, threadLine, type BeatMoment, type ThreadLine } from '../story/thread';
import { CHASE_NIGHT, doneOn } from '../story/todos';
import { tr } from '../core/i18n';
import { CHAR_MS, columns, keysBetween, planLine, typedAt, type Fills, type KeyKind, type TypePlan } from '../story/typer';
import { CONFIG } from '../config';
import type { Utterance } from '../audio/devSpeech';
import type { RunSystem, StepFrame } from './system';
import { scrub } from '../ui/scrub';

// The dev's voice in a run (beta spec §15, §16, §17.1, §17.3; script S2–S4, S6, S16; beta stage 03). The one system that
// speaks as the dev: it queues lines (they never overlap), types them on real seconds with key clicks (or shows them
// whole with Instant text), holds them while the black or a card is up, and writes each line it begins into the dev log
// (`said`: the journal's Log tab) and into the game's memory (story/heard). A line is said once a game: one heard, or
// waiting already, is refused, whoever asks. It fires the dev's moments by the clock (day 1's S2 lines,
// lunch on days 2–7, dusk, the build call, the night's two lines; none on a jump), the thread's beats, each in a quiet
// moment (story/thread; the night's over the black as the player goes to sleep), the waking after a catch, the
// opening's typed `Test #n started.`, the story's dev lines (storyHost: a `say` cue as the dev), and each build's slip.
// What it says is story/devLines'; this only times and shows it.

/** The caption's parts as the voice drives them (ui/devCaption). */
export interface CaptionView {
  show(text: string, glyph: Glyph, done: boolean): void;
  hide(): void;
  showSystem(text: string, done: boolean): void;
  hideSystem(): void;
  dispose(): void;
}

/** The slip as the voice drives it (ui/patchSlip). */
export interface SlipView {
  show(note: PatchNote): void;
  /** `talking`: a caption of the dev's is up. */
  step(realDt: number, talking: boolean): void;
  dispose(): void;
}

/** The dev log's system as the voice reads and writes it (game/betaLog). */
export interface VoiceLog {
  readonly dev: DevSave;
  logEvent(kind: 'said', subject?: string, place?: string): void;
  stage(): HumanityStage;
  onBuild: ((note: PatchNote, changed: readonly string[]) => void) | null;
}

export interface VoiceHost {
  readonly seed: number;
  timePoint(): TimePoint;
  readonly log: VoiceLog;
  /** What was heard in this game. */
  readonly heard: Heard;
  readonly caption: CaptionView;
  readonly slip: SlipView;
  /** The key clicks (AudioEngine.keyClick); none in a test's rig. */
  readonly audio?: { keyClick(kind: KeyKind, ahead?: number): void; devKnock?(): void } | null;
  /**
   * The dev's spoken lines (audio/devSpeech; a test, owner 2026-12-05): a line is asked for as it is queued and said as
   * it begins typing, and its caption stays up till it is said. None: every line is only typed.
   */
  readonly speech?: SpeechPort | null;
  /** Settings › Game's Instant text, read live. */
  instantText(): boolean;
  /** True while the black (Blackout) or an ending's card is up: dev captions wait. */
  veiled(): boolean;
  /** True while somebody else's words are up (a talk, a person's last word, a `say` line): the dev's next line waits. */
  spoken?(): boolean;
  /** True when a beat of the thread may begin: no talk, scene, set piece, menu or chase. None: always. */
  quiet?(): boolean;
  /** True while the black's caption time lasts (Blackout.captioning): the opening's typed line shows. */
  captioning(): boolean;
  /** The run's test number (`Test #{n}`). */
  test(): number;
  /** Day 1's wait for the first input: the seconds it waited, once an input started it (TestStart.waited); else null. */
  waited(): number | null;
  /** The Log tab's rows (Journal.setLog). */
  setLog?(rows: readonly LogRow[]): void;
}

/** The speech as the voice drives it (audio/devSpeech DevSpeech). */
export interface SpeechPort {
  prepare(template: string, fills: Fills): Utterance;
  say(u: Utterance): number;
  stop(): void;
}

export interface VoiceStart {
  /** The run wakes after a catch (a death's reload with no ending): S6.3's line once the black clears. */
  caught?: boolean;
  /** That catch went back to the evening, not to the morning (game/carry eveningSave). */
  dusk?: boolean;
}

/** S2: open.moved when the first input came within this many seconds of the waking; open.moved_late after LATE. */
export const MOVED_SOON = 10;
export const MOVED_LATE = 30;
/** The most lines waiting: a line past it is dropped (the moments are minutes apart; this only guards a pile-up). */
export const QUEUE_MAX = 8;
/** How long a typed line stays up: its reading time, at least HOLD_MIN s, at most HOLD_MAX s. */
export const HOLD_MIN = 2.5;
export const HOLD_MAX = 6;
const HOLD_PER_CHAR = 0.055;
/** The longest a line waits for its clips still loading before it is typed silent (s). */
export const SPEECH_WAIT = 1.5;
/** A spoken line's caption stays this long after the voice ends (s). */
const SPEECH_AFTER = 0.4;
/** The pause between two lines. */
export const LINE_GAP = 0.35;
/** The most clicks one frame plays (a slow frame strikes several keys: the rest are let go). */
const CLICKS_MAX = 3;
/** A build's slip shows only when its build is this recent (game seconds): a load's catch-up builds put none up. */
const SLIP_FRESH = 30;

/** Seconds of silence kept after a beat of the thread, before the dev talks of anything else. */
export const BEAT_REST = 4;

/** When in a day (cycle seconds) each of the dev's moments comes, in order. */
const AT = {
  morning: ctOf(tpAt(1, '06:30')),
  boardHint: ctOf(tpAt(1, '12:15')),
  noon: LUNCH_START,
  dusk: PHASE_START.dusk,
  build: ctOf(tpAt(1, '20:59')),
  late: ctOf(tpAt(1, '22:30')),
  midnight: PHASE_START.night + CONFIG.WAVE_TIMES[1]!,
  small: ctOf(tpAt(1, '04:30')),
  dawn: PHASE_START.dawn,
} as const;
type Moment = keyof typeof AT;
const MOMENTS = Object.keys(AT) as Moment[];
/** The moments that have a beat of the thread, and which. */
const BEAT_AT: Readonly<Partial<Record<Moment, BeatMoment>>> = { morning: 'morning', noon: 'noon', dusk: 'dusk', build: 'build', late: 'night' };
/** The run's first words after a waking (story/beats/open). */
const WAKING = /^(?:open\.(?:wake|idle\d)$|next\.|again\.)/;

/** A line in the queue, or on show. */
interface Saying {
  line: DevLine;
  plan: TypePlan;
  /** Real milliseconds since it began typing. */
  ms: number;
  /** Real seconds it has been whole (null: still typing). */
  held: number | null;
  hold: number;
  /** Its spoken line (null: typed only), how long it has waited for it, and the seconds of voice still to come. */
  speech: Utterance | null;
  knocked: boolean;
  waited: number;
  voiceLeft: number;
}

export class DevVoice implements RunSystem {
  /** Let the player finish answering the dev before pointing them to the board. */
  awaitingAnswer?: () => boolean;
  /** Tonight's cut, yesterday's zero and the bench (lanes 04 and 05): read at each dusk. */
  duskExtra: ((day: number) => DuskExtra) | null = null;
  /** The night-7 lines and the night-6 question (stage 12): lines in place of the build call; null for the usual one. */
  buildCallFor: ((day: number) => readonly DevLine[] | null) | null = null;
  /** How a subject is printed ({person}, {husk}): lane 06 may print a plate for a name not yet learned. */
  nameOf: ((subject: string) => string) | null = null;
  /** The zone that moves tonight, for the editing remark's {zone} (stage 08's world); none: one by the seed and day. */
  zoneOf: ((day: number) => string) | null = null;

  private readonly queue: Saying[] = [];
  private current: Saying | null = null;
  private gap = 0;
  /** The line over the black: the opening's, or the night's beat as the player goes to sleep (`beat`, kept till read). */
  private system: { plan: TypePlan; ms: number; done?: boolean; speech: Utterance | null; beat?: Saying } | null = null;
  /** The beats to follow it over the black, in order. */
  private overBlack: Saying[] = [];
  private readonly thread = new ThreadClock((day, at) => this.beatLine(day, at));
  /** Real seconds drawn, and until when the silence after a beat lasts. */
  private real = 0;
  private restUntil = 0;
  private prev: number | null = null;
  private moved = false;
  private boardRead = false;
  private hintDue = false;
  private caughtDue: boolean;
  private readonly caughtDusk: boolean;
  private note: PatchNote | null = null;
  private readonly chained: VoiceLog['onBuild'];

  constructor(private readonly host: VoiceHost, o: VoiceStart = {}) {
    this.caughtDue = o.caught === true;
    this.caughtDusk = o.dusk === true;
    // Heard after the dev log's own listeners: a later lane's handler set before this one still runs.
    this.chained = host.log.onBuild;
    host.log.onBuild = (note, changed) => {
      this.chained?.(note, changed);
      this.note = note;
    };
    this.pushHistory();
  }

  // ---- what others call ----

  /** The mission board was read (Game.openMissionBoard): day 1's 12:15 hint is not needed. */
  noteBoard(): void {
    this.boardRead = true;
  }

  /** A line the story says as the dev (a `say` cue, `who: 'dev'`): its id, markup and fills. */
  sayCue(id: string | undefined, text: string, fills: Fills = {}): void {
    this.enqueue({ id: id ?? 'story', text, fills, glyph: null, stage: this.host.log.stage() });
  }

  /** The opening's `Test #{n} started.`, typed over the black while its caption time lasts (Game's opening black). */
  opening(): void {
    const l = openLine(this.ctx(), 'open.black', { n: testLabel(this.host.test()) });
    this.system = { plan: planLine(tr(l.text), l.fills), ms: 0, speech: this.host.speech?.prepare(l.text, l.fills) ?? null };
    this.logSaid(l);
  }

  /** The opening's line (opening()) is still typing: its black waits for it (ui/overlays BlackoutOpts.waitWhile). */
  get typingOpening(): boolean {
    return this.system !== null && this.system.done !== true;
  }

  /** The lines waiting and on show, a beat that is due or has only just been told with them: nobody else talks then. */
  get pending(): number {
    const beat = this.real < this.restUntil || (this.thread.ready(this.real) && this.quiet());
    return this.queue.length + (this.current ? 1 : 0) + (beat ? 1 : 0);
  }

  /** What the dev will not say now: the lines heard, and those the story has made untrue (story/thread closedNow). */
  get closed(): HeardView {
    const tp = this.host.timePoint();
    return closedNow(absOf(tp.day, ctOf(tp)), this.host.heard);
  }

  /**
   * The player lies down for the night: a beat being said or waiting its turn is said over the black, else the night's own
   * if it is still to come; one that is never dropped (night 6's) follows whatever was being said. Returns whether the
   * black has a line to wait for (tellingOverBlack).
   */
  goToSleep(): boolean {
    const beats: Saying[] = [], { day } = this.host.timePoint();
    if (this.current && isBeat(this.current.line.id)) {
      this.current.speech = null; // being spoken already
      beats.push(this.current);
      this.current = null;
      this.host.caption.hide();
    }
    // Logged now, while it is still that night.
    const add = (s: Saying): void => {
      beats.push(s);
      this.logSaid(s.line);
    };
    for (let i = 0; i < this.queue.length;) {
      if (isBeat(this.queue[i]!.line.id)) add(this.queue.splice(i, 1)[0]!);
      else i++;
    }
    const l = beats.length === 0 || isFixed(day, 'night') ? this.beatLine(day, 'night') : null;
    if (l && !beats.some((s) => s.line.id === l.id)) add(this.saying(this.devLine(l)));
    this.thread.endNight();
    this.overBlack = beats;
    return this.nextOverBlack();
  }

  /** Starts the next beat over the black; false when none is left. */
  private nextOverBlack(): boolean {
    const s = this.overBlack.shift();
    if (s) this.system = { plan: s.plan, ms: 0, speech: null, beat: s };
    return s !== undefined;
  }

  /** The beat over the black is not yet read: the sleep's black waits for it. */
  get tellingOverBlack(): boolean {
    return this.system?.beat !== undefined;
  }

  // ---- the run system ----

  step(f: StepFrame): void {
    const now = absOf(f.tp.day, ctOf(f.tp));
    if (this.hintDue && (f.jumped || this.boardRead || !this.awaitingAnswer?.())) {
      this.hintDue = false;
      if (!f.jumped && !this.boardRead && f.tp.day === 1 && now < AT.noon) this.sayOpen('open.board_hint');
    }
    const note = this.note;
    this.note = null;
    if (note && !f.jumped && now - buildTime(note.day, note.build) <= SLIP_FRESH) this.print(note);
    if (!this.moved) this.checkMoved(f.tp);
    const from = this.prev;
    this.prev = now;
    if (from === null && now < AT.boardHint) this.thread.open(1, 'wake'); // after the waking's own line, which this step queues
    if (from === null || now <= from) return;
    if (f.jumped) this.thread.endNight();
    for (let day = Math.floor(from / CYCLE) + 1; day <= f.tp.day; day++) {
      for (const m of MOMENTS) {
        const at = absOf(day, AT[m]);
        if (from >= at || at > now) continue;
        if (!f.jumped) this.moment(m, day);
        else if (BEAT_AT[m]) this.thread.miss(day, BEAT_AT[m]);
      }
    }
    // Home from the chase: the night's beat is about who was out there.
    if (f.tp.day === CHASE_NIGHT && f.tp.phase === 'night' && doneOn(this.host.log.dev, 'todo.3.a', CHASE_NIGHT)) this.beat(CHASE_NIGHT, 'night');
  }

  draw(_dt: number, realDt: number): void {
    this.real += realDt;
    this.host.slip.step(realDt, this.current !== null);
    this.drawSystem(realDt);
    if (this.host.veiled()) {
      this.host.caption.hide();
      return;
    }
    if (this.caughtDue) {
      this.caughtDue = false;
      const l = caughtLine(this.ctx(), this.caughtDusk);
      if (l) this.enqueue(l);
    }
    if (!this.current && this.queue.length === 0 && this.quiet()) {
      const l = this.thread.take(this.real);
      if (l) this.enqueue(this.devLine(l));
    }
    this.drawCaption(realDt);
  }

  dispose(): void {
    this.host.log.onBuild = this.chained;
    this.host.speech?.stop();
    this.host.caption.dispose();
    this.host.slip.dispose();
  }

  // ---- inside ----

  /** Puts `note`'s slip up, once a game: an evening played again after a catch prints the same note again. */
  private print(note: PatchNote): void {
    const key = `slip ${note.day}.${note.build} ${note.lines.map((l) => l.text).join(' | ')}`;
    if (this.host.heard.has(key)) return;
    this.host.heard.add(key);
    this.host.slip.show(note);
  }

  private ctx(): VoiceCtx {
    return { dev: this.host.log.dev, seed: this.host.seed, stage: this.host.log.stage(), nameOf: this.nameOf ?? defaultNameOf, heard: this.closed };
  }

  private quiet(): boolean {
    return (this.host.quiet?.() ?? true) && !this.awaitingAnswer?.();
  }

  private beatLine(day: number, at: BeatMoment): ThreadLine | null {
    const { log, heard } = this.host;
    return threadLine(day, at, beatFacts(log.dev, log.stage(), heard.starts, day === 6 && this.duskExtra?.(day).cut !== undefined), heard);
  }

  private devLine(l: ThreadLine): DevLine {
    return { ...l, fills: {}, glyph: glyphOf(l.id), stage: this.host.log.stage() };
  }

  /** The thread's moment: says the fixed beats still waiting, and returns whether this one has a beat to follow. */
  private beat(day: number, at: BeatMoment): boolean {
    for (const l of this.thread.open(day, at)) this.enqueue(this.devLine(l));
    return this.thread.waits(day, at);
  }

  /** Day 1's first input: open.moved when it came soon, open.moved_late when it came late. */
  private checkMoved(tp: TimePoint): void {
    const w = this.host.waited();
    if (w === null) return;
    this.moved = true;
    if (tp.day !== 1) return;
    const id: S2Id | null = w <= MOVED_SOON ? 'open.moved' : w >= MOVED_LATE ? 'open.moved_late' : null;
    if (id) this.sayOpen(id);
  }

  private sayOpen(id: S2Id): void {
    this.enqueue(openLine(this.ctx(), id));
  }

  private moment(m: Moment, day: number): void {
    const c = this.ctx();
    switch (m) {
      case 'morning':
        this.beat(day, 'morning');
        return;
      case 'late':
        this.beat(day, 'night');
        return;
      case 'small':
        for (const l of this.thread.flush()) this.enqueue(this.devLine(l)); // night 6's says "tomorrow"
        return;
      case 'boardHint':
        if (day === 1 && !this.boardRead) {
          if (this.awaitingAnswer?.()) this.hintDue = true;
          else this.sayOpen('open.board_hint');
        }
        return;
      case 'noon':
        for (const l of lunchLines(c, day, this.beat(day, 'noon'))) this.enqueue(l);
        return;
      case 'dusk': {
        const beat = this.beat(day, 'dusk');
        for (const l of duskLines(c, day, this.zoneOf?.(day) ?? zoneFor(this.host.seed, day), this.duskExtra?.(day) ?? {}, beat)) this.enqueue(l);
        return;
      }
      case 'build': {
        // The build is a minute off: night 6's beat takes the call's place at once.
        const beat = this.beat(day, 'build') ? this.beatLine(day, 'build') : null;
        this.thread.flush();
        for (const l of this.buildCallFor?.(day) ?? [beat ? this.devLine(beat) : buildCall(c, day)]) if (l) this.enqueue(l);
        return;
      }
      case 'midnight':
      case 'dawn': {
        const l = nightLine(c, m === 'dawn' ? 'dawn' : 2);
        if (l) this.enqueue(l);
        return;
      }
    }
  }

  private enqueue(line: DevLine): void {
    const key = lineKey(line.text);
    if (!isInstruction(line.id) && (this.closed.has(line.text) || [...this.queue, this.current].some((s) => s && lineKey(s.line.text) === key))) return;
    // A fast player can finish a test before the dev finishes reading it out. Only trim *unstarted*
    // instructions from that same test. Keep the opening, the reveal and the player's actual answer.
    if (line.id.startsWith('piece.promptMark.') || line.id.startsWith('piece.button.press')) {
      for (let i = this.queue.length - 1; i >= 0; i--) {
        const id = this.queue[i]!.line.id;
        if (line.id.startsWith('piece.promptMark.')) {
          if (/^piece\.promptMark\.(mark|north|jump|still|speak|leave|good|nudge)\./.test(id)) this.queue.splice(i, 1);
        } else if (id.startsWith('piece.button.thanks.') ||
            (line.id.startsWith('piece.button.press3.') && /^piece\.button\.press([12]|Again)\./.test(id))) this.queue.splice(i, 1);
      }
    }
    if (this.queue.length >= QUEUE_MAX) return;
    const saying = this.saying(line);
    // Input on the first playable frame reaches the voice before the story's wake cue.
    if (WAKING.test(line.id) && this.queue[0]?.line.id === 'open.moved') this.queue.unshift(saying);
    else this.queue.push(saying);
  }

  /** `line`, planned to be said. */
  private saying(line: DevLine): Saying {
    // Beta stage 10: a deleted name is blank squares in the caption too (ui/scrub keeps each length, so {del:N} holds).
    // The line in the language on now (its markup is the translation's own), and each word it fills in too (a zone's name).
    const fills = Object.fromEntries(Object.entries(line.fills ?? {}).map(([k, v]) => [k, typeof v === 'string' ? scrub(tr(v)) : v]));
    const plan = planLine(scrub(tr(line.text)), fills);
    const quick = /^piece\.(button|promptMark)\./.test(line.id);
    const hold = Math.min(HOLD_MAX, Math.max(quick ? 1.1 : HOLD_MIN, columns(plan.last) * HOLD_PER_CHAR));
    // The voice says the English line, with each fill's own value (a deleted name: a silence, audio/devSpeech).
    const speech = this.host.speech?.prepare(line.text, line.fills ?? {}) ?? null;
    return { line, plan, ms: 0, held: null, hold, speech, knocked: false, waited: 0, voiceLeft: 0 };
  }

  private logSaid(l: DevLine): void {
    const e = saidEntry(l);
    this.host.log.logEvent('said', e.subject, e.place);
    this.host.heard.add(l.text);
    this.pushHistory();
  }

  private pushHistory(): void {
    this.host.setLog?.(devHistory(this.host.log.dev));
  }

  private drawSystem(realDt: number): void {
    const s = this.system;
    if (!s) return;
    if (!this.host.captioning()) {
      this.system = null;
      this.host.caption.hideSystem();
      return;
    }
    const instant = this.host.instantText();
    if (s.beat) {
      this.drawNightBeat(s.beat, realDt, instant);
      return;
    }
    const from = s.ms;
    if (from === 0 && s.speech && s.speech.state !== 'loading') {
      this.host.speech?.say(s.speech);
      s.speech = null;
    }
    s.ms += realDt * 1000;
    if (!instant) this.click(s.plan, from, s.ms);
    const t = instant ? { text: s.plan.final, done: true } : typedAt(s.plan, s.ms);
    s.done = t.done;
    this.host.caption.showSystem(t.text, t.done);
  }

  /** The night's beat over the black: typed and spoken as a caption is, and gone once it has been read. */
  private drawNightBeat(s: Saying, realDt: number, instant: boolean): void {
    this.thread.telling(this.real);
    if (s.ms === 0) {
      if (s.speech?.state === 'loading' && s.waited < SPEECH_WAIT) {
        s.waited += realDt;
        return;
      }
      if (s.speech) s.voiceLeft = this.host.speech?.say(s.speech) ?? 0;
    }
    const done = this.type(s, realDt, instant);
    this.host.caption.showSystem(typedAt(s.plan, s.ms).text, s.held !== null);
    if (done && !this.nextOverBlack()) this.system = { plan: s.plan, ms: s.plan.length, speech: null, done: true }; // up until the black's caption time ends
  }

  /** Types `s` on by `realDt`; true once it has been whole for its reading time and its voice has ended. */
  private type(s: Saying, realDt: number, instant: boolean): boolean {
    s.voiceLeft -= realDt;
    if (s.held === null) {
      const from = s.ms;
      s.ms = from < 0 ? 0 : from + realDt * 1000;
      if (instant) s.ms = Math.max(s.ms, s.plan.length);
      else this.click(s.plan, from, s.ms);
      if (typedAt(s.plan, s.ms).done) s.held = 0;
      return false;
    }
    s.held += realDt;
    return s.held >= s.hold && s.voiceLeft <= -SPEECH_AFTER;
  }

  private drawCaption(realDt: number): void {
    if (!this.current) {
      if (this.gap > 0) {
        this.gap = Math.max(0, this.gap - realDt);
        return;
      }
      const next = this.queue[0];
      if (!next || this.host.spoken?.()) return;
      // Let the taps land in the silence before the dev reacts. Both captions also describe the sound.
      if (!next.knocked && this.host.audio?.devKnock &&
          (next.line.id === 'nightlife.notAsleep.window' || next.line.id.startsWith('piece.button.press3.'))) {
        this.host.audio.devKnock();
        next.knocked = true;
        this.gap = 0.8;
        return;
      }
      // Its clips still loading: wait a moment for them, then type it anyway.
      if (next.speech?.state === 'loading' && next.waited < SPEECH_WAIT) {
        next.waited += realDt;
        return;
      }
      this.queue.shift();
      this.current = next;
      if (next.speech) next.voiceLeft = this.host.speech?.say(next.speech) ?? 0;
      this.logSaid(next.line);
      realDt = 0; // its first key shows this frame
      next.ms = -1e-6;
    }
    const s = this.current;
    const beat = isBeat(s.line.id), typing = s.held === null;
    if (beat) this.thread.telling(this.real);
    const over = this.type(s, realDt, this.host.instantText());
    if (typing) {
      const t = typedAt(s.plan, s.ms);
      this.host.caption.show(t.text, s.line.glyph, t.done);
    }
    if (over) {
      if (beat) this.restUntil = this.real + BEAT_REST;
      this.current = null;
      this.gap = LINE_GAP;
      this.host.caption.hide();
    }
  }

  private click(plan: TypePlan, from: number, to: number): void {
    const audio = this.host.audio;
    if (!audio) return;
    const keys = keysBetween(plan, from, to).slice(0, CLICKS_MAX);
    keys.forEach((k, i) => audio.keyClick(k, (i * CHAR_MS) / 1000));
  }
}

/** The zone the editing remark names on `day` when the world names none: one by the seed and the day. */
export function zoneFor(seed: number, day: number): string {
  return rngFor(seed, 'dev.zone', day).pick(SECTORS).name;
}

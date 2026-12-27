// The thread (script S21; design docs/superpowers/specs/2026-12-26-continuing-story-design.md, Design 2): which beat of
// the dev's one story is due, and when it is said. A beat comes at its moment of the day and waits for a quiet one. One
// still waiting when the next moment comes is dropped for that day, and stays untold, so it can be told on the same day if
// day 1 begins again; five are never dropped (FIXED) and are said before what comes next. A beat told once is told: that
// day goes on without it. It also says which old lines the story has made untrue (closedNow). Pure: game/devVoice says it.

import { DUSK_OPENERS } from './script/s4';
import { LUNCH_CLOSERS, LUNCH_OPENERS } from './script/s3';
import { LIVE, NIGHT_LIFE } from './script/s19live';
import { THREAD, THREAD_AGAIN, THREAD_DRY } from './script/s21thread';
import { CYCLE, PHASE_START, type DevSave } from './devlog';
import { lineKey, type HeardView } from './heard';
import type { HumanityStage } from './humanity';
import { BUTTON_PRESSES } from './patches';
import { dayDone, doneOn } from './todos';

/** A day's moments, in order: 12:00 on day 1, 06:30, 12:30, 18:00, 20:59, and 22:30 or lying down. */
export type BeatMoment = 'wake' | 'morning' | 'noon' | 'dusk' | 'build' | 'night';

/** What a beat's words depend on. */
export interface BeatFacts {
  stage: HumanityStage;
  /** The button was pressed often enough on day 1 to be taken away. */
  pressed: boolean;
  /** Every TODO of days 1 to 6 done. */
  allDone: boolean;
  /** Night 6: somebody is cut, on the board or by the rule. */
  cutTonight: boolean;
  /** How many times day 1 has begun in this game (story/heard). */
  starts: number;
}

/** A line of the thread: `thread.<key>`, `thread.again.<day>` or `thread.dry`, and its words. */
export interface ThreadLine {
  id: string;
  text: string;
}

const KEYS = Object.keys(THREAD) as (keyof typeof THREAD)[];
const PREFIX = 'thread.';

/** Whether `id` is a beat's. */
export const isBeat = (id: string): boolean => id.startsWith(PREFIX);

/** The words line `id` stands for, or null when it is not the thread's. */
export function threadTemplate(id: string): string | null {
  if (!isBeat(id)) return null;
  const key = id.slice(PREFIX.length);
  if (key === 'dry') return THREAD_DRY;
  const again = /^again\.(\d)$/.exec(key);
  if (again) return THREAD_AGAIN[Number(again[1]) - 1] ?? null;
  return Object.hasOwn(THREAD, key) ? THREAD[key as keyof typeof THREAD] : null;
}

/** The version of `day`'s beat at `at` these facts ask for; null when that moment has none. */
function keyOf(day: number, at: BeatMoment, f: BeatFacts): keyof typeof THREAD | null {
  const suspects = f.stage === 's' || f.stage === 'k', knows = f.stage === 'k';
  const base = `${day}.${at}`;
  let key = base;
  if (base === '2.morning' && f.pressed) key = '2.morning.pressed';
  else if (base === '4.morning' && suspects) key = '4.morning.s';
  else if (base === '6.build') {
    if (f.cutTonight) return null; // the TODO's own line, or the cut's, has said it
    if (suspects) key = '6.build.s';
  } else if ((base === '6.night' || base === '7.dusk') && knows) return null; // the question and its choice speak then (S7)
  else if (base === '7.dusk') key = suspects ? '7.dusk.s' : f.allDone ? '7.dusk.done' : base;
  return Object.hasOwn(THREAD, key) ? (key as keyof typeof THREAD) : null;
}

/** The beat to tell on `day` at `at`, or null: none there, or told already in one version or another. */
export function threadLine(day: number, at: BeatMoment, f: BeatFacts, heard: HeardView): ThreadLine | null {
  const key = keyOf(day, at, f), base = `${day}.${at}`;
  const told = (of: string): boolean => KEYS.some((k) => (k === of || k.startsWith(`${of}.`)) && heard.has(THREAD[k]));
  if (key !== null && !told(base)) return { id: PREFIX + key, text: THREAD[key] };
  // Day 6 has no dusk of its own: that it was played before shows by what is told after it.
  if (key === null && !(base === '6.dusk' && ['6.build', '6.night', '7.morning'].some(told))) return null;
  const again = at === 'dusk' && f.starts >= 2 ? THREAD_AGAIN[day - 1] : undefined;
  return again === undefined || heard.has(again) ? null : { id: `${PREFIX}again.${day}`, text: again };
}

/** The facts as the dev log has them. `cutTonight`: whether the rule cuts somebody at tonight's build. */
export function beatFacts(dev: DevSave, stage: HumanityStage, starts: number, cutTonight: boolean): BeatFacts {
  const presses = dev.log.filter((e) => e.p === dev.pass && e.day === 1 && e.kind === 'setpiece' && e.subject === 'button' && e.place === 'press');
  const allDone = [1, 2, 3, 4, 5, 6].every((day) => dayDone(dev, day));
  return { stage, starts, pressed: presses.reduce((n, e) => n + e.n, 0) >= BUTTON_PRESSES, allDone, cutTonight: cutTonight || doneOn(dev, 'todo.6.a', 6) };
}

/** The beats never dropped, for whoever sleeps, runs or talks through their moment. */
const FIXED: ReadonlySet<string> = new Set(['1.wake', '3.noon', '5.dusk', '6.night', '7.dusk']);
/** Whether `day`'s beat at `at` is never dropped. */
export const isFixed = (day: number, at: BeatMoment): boolean => FIXED.has(`${day}.${at}`);
/** Real seconds of quiet between two beats. */
export const BEAT_GAP = 40;

/** The beats waiting for a quiet moment. */
export class ThreadClock {
  private due: { day: number; at: BeatMoment }[] = [];
  /** Real second the last beat ended. */
  private last = -Infinity;

  constructor(private readonly line: (day: number, at: BeatMoment) => ThreadLine | null) {}

  /**
   * `day`'s moment `at` has come: its beat waits from now on. Returns the lines to say first: fixed beats still waiting
   * from before. The others that waited are dropped.
   */
  open(day: number, at: BeatMoment): ThreadLine[] {
    if (this.due.some((d) => d.day === day && d.at === at)) return [];
    const late = this.flush();
    if (this.line(day, at) !== null) this.due.push({ day, at });
    return late;
  }

  /** The clock jumped over `day`'s moment `at`: only a fixed beat is still told. */
  miss(day: number, at: BeatMoment): void {
    if (isFixed(day, at) && at !== 'night' && this.line(day, at) !== null && !this.waits(day, at)) this.due.push({ day, at });
  }

  /** The fixed beats still waiting, to be said now; the rest are dropped. */
  flush(): ThreadLine[] {
    const lines = this.due.flatMap((d) => (isFixed(d.day, d.at) ? this.line(d.day, d.at) ?? [] : []));
    this.due = [];
    return lines;
  }

  /** The night is over: what was to be said in it is not said in the morning. */
  endNight(): void {
    this.due = this.due.filter((d) => d.at !== 'night');
  }

  waits(day: number, at: BeatMoment): boolean {
    return this.due.some((d) => d.day === day && d.at === at);
  }

  /** Whether a beat would be said now, were it quiet. */
  ready(now: number): boolean {
    return this.due.length > 0 && now - this.last >= BEAT_GAP;
  }

  /** The beat to say now that it is quiet, or null. */
  take(now: number): ThreadLine | null {
    while (this.ready(now)) {
      const d = this.due.shift()!, l = this.line(d.day, d.at);
      if (l) return l;
    }
    return null;
  }

  /** A beat is being said at `now` (real seconds): the gap to the next counts from its end. */
  telling(now: number): void {
    this.last = now;
  }
}

const keysIn = (...lines: readonly string[]): ReadonlySet<string> => new Set(lines.map(lineKey));
const every = (pools: Readonly<Record<string, readonly string[]>>): string[] => Object.values(pools).flat();
/** The line of LIVE's `trigger` pools with `words` in it. */
function liveWith(trigger: keyof typeof LIVE, words: string): string {
  const found = Object.values(LIVE[trigger]).flatMap((tier) => every(tier as Readonly<Record<string, readonly string[]>>)).find((t) => t.includes(words));
  if (found === undefined) throw new Error(`no ${trigger} line with "${words}"`);
  return found;
}

/** Said on night 2: the Husks had names. "They're just enemies" and "I'd forgotten that" are then no longer so. */
const NAMED = THREAD['2.night'];
const AFTER_NAMED = keysIn(liveWith('hithusk', "They're just enemies"), liveWith('callright', "I'd forgotten that"));
/** Day 7 is a day off: no lunch break, no coming home. */
const WORKDAY = keysIn(...every(LUNCH_OPENERS), ...every(LUNCH_CLOSERS), ...every(DUSK_OPENERS));
/** Nor a morning before work, from the dawn that ends night 6. */
const WORK_MORNING = keysIn(...every(NIGHT_LIFE.dawnUp));
const DAY_OFF = 7;

/** What the dev will not say at `now` (story/devlog absOf seconds): what was heard, and what the story has made untrue. */
export function closedNow(now: number, heard: HeardView): HeardView {
  const day = Math.floor(now / CYCLE) + 1, ct = now - (day - 1) * CYCLE;
  const off = day === DAY_OFF, morningOff = off || (day === DAY_OFF - 1 && ct >= PHASE_START.dawn);
  return {
    has(template) {
      if (heard.has(template)) return true;
      const key = lineKey(template);
      return (off && WORKDAY.has(key)) || (morningOff && WORK_MORNING.has(key)) || (AFTER_NAMED.has(key) && heard.has(NAMED));
    },
  };
}

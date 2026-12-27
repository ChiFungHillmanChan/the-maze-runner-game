import { logRev, newDev, type DevSave, type LogEntry, type LogKind } from './devlog';

// Humanity (人味, beta spec §6): a hidden number. What a bot would not do raises it; obeying like a bot lowers it. It
// is never saved as a number: it is the dev log (story/devlog) replayed in the order it was written, from the memory's
// base, so it goes wherever the log goes (through rollbacks and Back to Day 1), and a "once per day" rule never pays
// twice for a day played again after a rollback. Pure.

/** How often a rule pays: every time; once a game day (per pass); once a run; once per subject a run; once per subject a day. */
export type HumanityOnce = 'each' | 'day' | 'run' | 'subject' | 'daySubject';

export interface HumanityRule {
  /** A short id, for tests and the credits. */
  id: string;
  /** The log kind it reads. */
  kind: LogKind;
  delta: number;
  once: HumanityOnce;
  /** Only an entry with this subject counts (the board message `human`). */
  subject?: string;
  /** Only while Humanity stands at this or more when the entry is read (I'm human. at 10+). */
  atLeast?: number;
  /** Only once the same person has this many interactions that day (the talk rule). */
  talks?: number;
  /** §6's wording. */
  about: string;
}

/** §6's table, row by row. Floor 0, no cap. */
export const HUMANITY_RULES: readonly HumanityRule[] = Object.freeze([
  { id: 'sunset', kind: 'sunset', delta: 2, once: 'day', about: 'Stand still at dusk watching the sunset for 30 real seconds' },
  { id: 'callright', kind: 'callright', delta: 2, once: 'subject', about: 'Call a Husk by its right name (first time per Husk)' },
  { id: 'lead', kind: 'lead', delta: 2, once: 'each', about: 'Lead a chasing Husk away from a person' },
  { id: 'refuse', kind: 'refuse_cut', delta: 3, once: 'run', about: 'Refuse the day-6 cut (choose "Don\'t" on the roster)' },
  { id: 'human', kind: 'message', subject: 'human', atLeast: 10, delta: 5, once: 'day', about: 'Leave "I\'m human." at Humanity ≥ 10' },
  { id: 'strike', kind: 'strike', delta: 5, once: 'day', about: 'Organise a strike (Strike ending)' },
  { id: 'cutdown', kind: 'cutdown', delta: 2, once: 'run', about: 'First time down in _cut/' },
  { id: 'talk', kind: 'talk', talks: 3, delta: 1, once: 'day', about: 'Talk to the same person 3+ times in a day' },
  { id: 'room', kind: 'room', delta: 1, once: 'day', about: 'Place something in your room' },
  { id: 'awake', kind: 'awake', delta: 1, once: 'day', about: 'Stay awake all night (never sleep 21:00–06:00)' },
  { id: 'walkback', kind: 'walkback', delta: 1, once: 'day', about: 'Walk back the way you came (turn around in a corridor and retrace 3+ cells)' },
  { id: 'todo_fast', kind: 'todo_fast', delta: -1, once: 'daySubject', about: 'Finish a TODO by the shortest route without stopping' },
].map((r) => Object.freeze(r as HumanityRule)));

/** The four stages (S1): Bot, Odd bot, Suspicion, Knows. Every dev line picks its variant by them. */
export type HumanityStage = 'b' | 'o' | 's' | 'k';

/** The optional prompt puzzle pays once for a deliberate refusal. Walking past it has no cost or reward. */
const WITH_MAZE: readonly HumanityRule[] = [
  ...HUMANITY_RULES,
  { id: 'defy', kind: 'setpiece', subject: 'defy', delta: 1, once: 'run', about: 'Jump when told to stand still' },
];
/** Where each stage starts: b 0–4, o 5–9, s 10–14, k 15+. */
export const STAGE_FROM: Readonly<Record<HumanityStage, number>> = Object.freeze({ b: 0, o: 5, s: 10, k: 15 });
/** Humanity the run after Too Soon starts at (§6, §12.4). */
export const TOO_SOON_BASE = 5;

/** The stage Humanity `n` stands at, before Knows' stickiness. */
export function stageOf(n: number): HumanityStage {
  return n >= STAGE_FROM.k ? 'k' : n >= STAGE_FROM.s ? 's' : n >= STAGE_FROM.o ? 'o' : 'b';
}

export interface Humanity {
  /** The number, floor 0. */
  n: number;
  /** The stage the dev's lines use: Knows once reached, whatever n does after. */
  stage: HumanityStage;
  /** The dev knows you are human (15 reached once): it never goes back. */
  knows: boolean;
  /** The day it happened (the credits' "found you human on day N"), 0 for never. */
  knowsDay: number;
  /** The day each stage above Bot was first reached (0 for not yet): o is "first passes 4" (the fault-check TODO). */
  reached: Readonly<Record<'o' | 's' | 'k', number>>;
}

/** What one entry pays by `rule` (the rule's own tests passed), given the keys already paid. */
function onceKey(rule: HumanityRule, e: LogEntry): string {
  switch (rule.once) {
    case 'each': return '';
    case 'day': return `${rule.id}|${e.p}|${e.day}`;
    case 'run': return rule.id;
    case 'subject': return `${rule.id}|${e.subject ?? ''}`;
    case 'daySubject': return `${rule.id}|${e.p}|${e.day}|${e.subject ?? ''}`;
  }
}

/**
 * Humanity as the memory `d` stands: its base, then every entry in the order it was written, through §6's rules. A
 * rule pays at most as often as its `once` says, keyed by pass and day where it is per day; floor 0 after each change.
 * Knows is reached the first time n stands at 15 and is kept with its day; the day each stage was first reached too.
 */
export function humanityOf(d: Pick<DevSave, 'base' | 'log'>): Humanity {
  // Read several times a frame (the live narrator, the TODO watch, the last nights): the walk is kept until the log
  // changes (devlog's logRev, bumped by every appendEntry), its length moves or the base does.
  const rev = logRev(d.log), kept = humanityKept.get(d.log);
  if (kept && kept.rev === rev && kept.length === d.log.length && kept.base === d.base) return kept.value;
  const value = humanityWalk(d);
  humanityKept.set(d.log, { rev, length: d.log.length, base: d.base, value });
  return value;
}

const humanityKept = new WeakMap<readonly LogEntry[], { rev: number; length: number; base: number; value: Humanity }>();

function humanityWalk(d: Pick<DevSave, 'base' | 'log'>): Humanity {
  let n = Math.max(0, d.base);
  const paid = new Set<string>();
  const talks = new Map<string, number>();
  const reached = { o: 0, s: 0, k: 0 };
  const mark = (day: number): void => {
    const s = stageOf(n);
    if (s !== 'b' && reached.o === 0) reached.o = day;
    if ((s === 's' || s === 'k') && reached.s === 0) reached.s = day;
    if (s === 'k' && reached.k === 0) reached.k = day;
  };
  if (n > 0) mark(1);
  for (const e of d.log) {
    let count = 0;
    if (e.kind === 'talk' && e.subject !== undefined) {
      const key = `${e.p}|${e.day}|${e.subject}`;
      count = (talks.get(key) ?? 0) + e.n;
      talks.set(key, count);
    }
    for (const rule of WITH_MAZE) {
      if (rule.kind !== e.kind || (rule.subject !== undefined && e.subject !== rule.subject)) continue;
      if (rule.atLeast !== undefined && n < rule.atLeast) continue;
      if (rule.talks !== undefined && count < rule.talks) continue;
      const key = onceKey(rule, e);
      if (key !== '') {
        if (paid.has(key)) continue;
        paid.add(key);
      }
      n = Math.max(0, n + rule.delta);
      mark(e.day);
    }
  }
  const knows = reached.k > 0;
  return { n, stage: knows ? 'k' : stageOf(n), knows, knowsDay: reached.k, reached };
}

/** The memory a reinstall starts with (§6): nothing of the old one, Humanity from 0, or from 5 after Too Soon. */
export function reinstallDev(afterTooSoon: boolean): DevSave {
  return newDev(afterTooSoon ? TOO_SOON_BASE : 0);
}

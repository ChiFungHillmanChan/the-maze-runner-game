// The live narrator's choice (S19; design docs/superpowers/specs/2026-12-05-live-dev-narrator-design.md): what the dev
// says now, of everything that asked to be said since its last live line. The narrator (game/liveNarrator) offers wants
// as things happen. next() picks one, giving immediate answers a shorter wait than reminders and idle thoughts.
// A reaction's tier is how often its trigger has been said this pass
// (1st, 2nd, 3rd+), and the 2nd and 3rd are said only some of the time; on a trigger's first time in a later pass the dev
// may say it remembers instead (lastTime). Directed replies use their own ids for the journal and later callbacks.
// A line is said once a game (story/heard): a want with nothing new to say lets the next one speak.

import { rngFor } from '../core/rng';
import { CONFIG } from '../config';
import { countKind, todayEvents, type DevSave } from './devlog';
import { pickPool, saidThisPass, type DevLine, type VoiceCtx } from './devLines';
import { livePool, todoKey, type Rung } from './liveIds';
import { DOUBT, LIVE, NIGHT_LIFE, PROMPTS, REPLIES, type ReplyId, type LivePools, type LiveTrigger, type NightLifeId } from './script/s19live';
import { doneOn, type TodoId } from './todos';
import type { Fills } from './typer';

/** The one reminder of a TODO (story/promptWatch): its own other words, else its easier version, else the shared line. */
export const REMINDERS = ['rephrase', 'lower', 'again'] as const satisfies readonly Rung[];

/** What can ask to be said. */
export type Want =
  | { kind: 'react'; trigger: LiveTrigger; fills?: Fills; subject?: string; inCamp?: boolean }
  | { kind: 'prompt'; todo: TodoId; rung: Rung | 'request' | 'refuse' }
  | { kind: 'night'; id: NightLifeId }
  | { kind: 'doubt' };

/** Higher first: a prompt or rung, a reaction, the dev's night, a doubt. */
export const PRIORITY: Readonly<Record<Want['kind'], number>> = { prompt: 4, react: 3, night: 2, doubt: 1 };
/** The least real seconds between two live lines. */
export const GAP = 40;
/** A reaction to what you just did needs only this long since the last live line (the owner: climbing talks more). */
export const REACT_GAP = 9;
/** How long a want waits to be said (real s): a reaction goes stale fast; the rest wait. */
export const STALE: Readonly<Record<Want['kind'], number>> = { prompt: 120, react: 6, night: 90, doubt: 20 };
/** You are still up there, or still in it, when the dev has finished what they were telling: these reactions wait longer. */
const LINGERS: ReadonlySet<LiveTrigger> = new Set(['climbTop', 'maze']);
export const LINGER = 25;
const staleAfter = (w: Want): number => (w.kind === 'react' && LINGERS.has(w.trigger) ? LINGER : STALE[w.kind]);
/** The odds a reaction is said, by tier. */
export const TIER_ODDS: Readonly<Record<1 | 2 | 3, number>> = { 1: 1, 2: 0.7, 3: 0.4 };
/** The odds a trigger's first time in a later pass is said as "you did this last time". */
export const LAST_TIME_ODDS = 1 / 3;

/** A real answer or a narrow deadline shouldn't sit behind a 40-second reminder timer. */
function waitFor(w: Want): number {
  if (w.kind === 'react') return REACT_GAP;
  if (w.kind === 'prompt' && (w.rung === 'ask' || w.rung === 'request' || w.rung === 'refuse' || w.rung === 'done' || w.rung === 'late' || w.todo === 'todo.2.b')) return REACT_GAP;
  if (w.kind === 'night' && w.id === 'goodnight') return REACT_GAP;
  return GAP;
}

/** Directed reply `id`; null once it was heard. */
function reply(c: VoiceCtx, id: ReplyId, fills: Fills = {}): DevLine | null {
  return c.heard.has(REPLIES[id]) ? null : { id, text: REPLIES[id], stage: c.stage, fills, glyph: null };
}

/** The window only answers a hello the player actually gave. Sleeping through the scare still earns the memory. */
function nightReply(c: VoiceCtx, id: NightLifeId, day: number): DevLine | null {
  if (id === 'rest' || id === 'dawnUp') return null;
  if (!saidThisPass(c.dev, 'signal.twice') && !saidThisPass(c.dev, 'signal.many')) return null;
  if (id === 'notAsleep') return reply(c, 'nightlife.notAsleep.window');
  if (id === 'stillUp' && saidOnDay(c.dev, 'nightlife.notAsleep.window', day)) return reply(c, 'nightlife.stillUp.answer');
  if (id === 'goodnight') return reply(c, 'nightlife.goodnight.wall');
  return null;
}

/** A short exchange timed from the first word on screen. The jump that prompted it never counts as an answer. */
const ANSWERS = ['signal.none', 'signal.once', 'signal.twice', 'signal.many'] as const;
export const LISTEN_SECONDS = 8;

/** The said entries of this pass whose id starts `prefix`. */
function saidCount(dev: Pick<DevSave, 'log' | 'pass'>, prefix: string, pass: 'this' | 'before'): number {
  let n = 0;
  for (const e of dev.log) {
    if (e.kind !== 'said' || e.subject === undefined || !e.subject.startsWith(prefix)) continue;
    if (pass === 'this' ? e.p === dev.pass : e.p < dev.pass) n++;
  }
  return n;
}

/** Whether a line of `prefix` was said on `day` of this pass. */
export function saidOnDay(dev: Pick<DevSave, 'log' | 'pass'>, prefix: string, day: number): boolean {
  return dev.log.some((e) => e.kind === 'said' && e.p === dev.pass && e.day === day && e.subject?.startsWith(prefix) === true);
}

/** What makes two wants the same ask. */
function keyOf(w: Want): string {
  switch (w.kind) {
    case 'react': return `react.${w.trigger}`;
    case 'prompt': return `prompt.${w.todo}.${w.rung}`;
    case 'night': return `night.${w.id}`;
    case 'doubt': return 'doubt';
  }
}

export class LivePicker {
  /** What waits to be said, each with when it asked; a stale one is let go, so it never hides a fresher, lower one. */
  private wants: { w: Want; at: number }[] = [];
  private last = -Infinity;
  private rolls = 0;
  private listening: { until: number; jumps: number } | null = null;
  /** Something was to be said of what the player did, and every line for it was heard. */
  dry = false;

  constructor(private readonly seed: number) {}

  get awaitingAnswer(): boolean {
    return this.listening !== null;
  }

  listen(now: number): void {
    this.listening = { until: now + LISTEN_SECONDS, jumps: 0 };
    this.forget('react', (w) => w.kind === 'react' && w.trigger === 'jump');
  }

  /** `w` asks to be said, at real second `now` (in place of an earlier ask of the same thing). */
  offer(w: Want, now: number): void {
    if (w.kind === 'react') {
      if (w.trigger === 'jump' && this.listening && now <= this.listening.until) {
        const l = this.listening;
        l.jumps++;
        // Leave a beat after the second jump for a deliberately overenthusiastic answer.
        if (l.jumps === 2) l.until = Math.min(l.until, now + 1.4);
        return;
      }
      if (w.trigger === 'fell' || w.trigger === 'jumpgap' || w.trigger === 'maze' || w.trigger === 'cutdown') {
        this.listening = null;
        this.forget('react', (old) => old.kind === 'react' && old.trigger === 'jump');
      }
      // Don't keep pushing a landing check into the future when the player holds jump.
      if (w.trigger === 'jump' && this.wants.some(({ w }) => w.kind === 'react' && w.trigger === 'jump')) return;
    }
    const same = keyOf(w);
    this.wants = this.wants.filter((x) => keyOf(x.w) !== same);
    this.wants.push({ w, at: now });
  }

  /** Lets go every ask of `kind` (the night's, once it was slept through). */
  forget(kind: Want['kind'], test?: (w: Want) => boolean): void {
    if (kind === 'react' && !test) this.listening = null;
    for (let i = this.wants.length - 1; i >= 0; i--) {
      const { w } = this.wants[i]!;
      if (w.kind === kind && (!test || test(w))) this.wants.splice(i, 1);
    }
  }

  /** Real seconds since the last live line. */
  quietFor(now: number): number {
    return now - this.last;
  }

  /**
   * The line to say now, or null: none waits, it has gone stale, the gap since the last live line is short, or the dev
   * is busy (a talk, a scene, a scheduled line queued). A want whose odds said no, or whose lines were all heard, is let
   * go, and the next one is tried.
   */
  next(now: number, c: VoiceCtx, day: number, busy: boolean, inCamp = true): DevLine | null {
    if (this.wants.length) this.wants = this.wants.filter((x) => now - x.at <= staleAfter(x.w));
    if (this.listening && (!inCamp || now > this.listening.until + STALE.react)) this.listening = null;
    if (this.listening) {
      if (busy || now < this.listening.until) return null;
      const id = ANSWERS[Math.min(3, this.listening.jumps)]!;
      this.forget('react');
      const line = reply(c, id);
      if (line) this.last = now;
      return line;
    }
    if (this.wants.length === 0 || busy) return null;
    // Of those whose gap has passed (a reaction's is shorter), the highest priority; the latest of equals.
    const since = now - this.last;
    if (since < REACT_GAP) return null;
    const ready: { w: Want; at: number }[] = [];
    for (const x of this.wants) {
      // A player's own signal takes precedence over chatter. The window closes at 01:00.
      const callback = x.w.kind === 'night' ? nightReply(c, x.w.id, day) : null;
      if (callback) return this.say(x, callback, now);
      if (since < waitFor(x.w)) continue;
      if (x.w.kind === 'react' && x.w.trigger === 'jump' && x.w.inCamp && !inCamp) continue;
      // On a wall, wait for the landing so a fall or a gap crossing gets the line.
      if (x.w.kind === 'react' && x.w.trigger === 'jump' && !x.w.inCamp && now - x.at < CONFIG.JUMP.air + 0.1) continue;
      ready.unshift(x);
    }
    ready.sort((a, b) => PRIORITY[b.w.kind] - PRIORITY[a.w.kind]); // stable: the latest of equals stays first
    for (const x of ready) {
      const line = this.lineOf(x.w, c, day);
      if (line) return this.say(x, line, now);
      this.wants = this.wants.filter((y) => y !== x);
    }
    return null;
  }

  /** `line` answers want `x`, now. */
  private say(x: { w: Want; at: number }, line: DevLine, now: number): DevLine {
    this.wants = this.wants.filter((y) => y !== x);
    this.last = now;
    return line;
  }

  private lineOf(w: Want, c: VoiceCtx, day: number): DevLine | null {
    switch (w.kind) {
      case 'react':
        return this.reaction(w, c, day);
      case 'prompt': {
        if (w.rung === 'refuse') return reply(c, 'prompt.refuse.6a.0');
        const p = PROMPTS[w.todo];
        if (!p) return null;
        const key = todoKey(w.todo);
        if (w.rung === 'request') return c.heard.has(p.request) ? null : { id: `prompt.request.${key}`, text: p.request, fills: {}, glyph: null, stage: c.stage };
        for (const rung of w.rung === 'rephrase' ? REMINDERS : [w.rung]) {
          const line = p[rung] && this.fromPool(`prompt.${rung}.${key}`, p[rung], {}, c);
          if (line) return line;
        }
        return null;
      }
      case 'night':
        return this.inOrder(`nightlife.${w.id}`, NIGHT_LIFE[w.id], c);
      case 'doubt':
        return saidOnDay(c.dev, 'doubt.', day) ? null : this.fromPool('doubt', DOUBT, {}, c);
    }
  }

  private reaction(w: Extract<Want, { kind: 'react' }>, c: VoiceCtx, day: number): DevLine | null {
    const { trigger, fills = {}, subject } = w;
    const heard = (id: ReplyId) => saidThisPass(c.dev, id);
    const fresh = (id: ReplyId) => !c.heard.has(REPLIES[id]);
    const count = saidCount(c.dev, `live.${trigger}.`, 'this');
    let tier = Math.min(3, count + 1) as 1 | 2 | 3;
    const rollCall = day === 1 && saidOnDay(c.dev, 'prompt.ask.1a.', day) && !doneOn(c.dev, 'todo.1.a', day);
    if (trigger === 'jump' && w.inCamp && c.stage !== 'k' && fresh('live.jump.listen')) return reply(c, 'live.jump.listen');
    // Once two jumps have been the bot's hello, a jump is no joke of the dev's ("Bots love jumping").
    if (trigger === 'jump' && (heard('signal.twice') || heard('signal.many'))) return null;
    if (trigger === 'maze' && rollCall && fresh('live.maze.rollCall')) return reply(c, 'live.maze.rollCall');
    if (trigger === 'walkback' && rollCall && heard('live.maze.rollCall') && fresh('live.walkback.rollCall')) return reply(c, 'live.walkback.rollCall');
    if (trigger === 'note' && subject === 'kit' && fresh('live.kit.chalk')) return reply(c, 'live.kit.chalk');
    if (trigger === 'talk' && subject) {
      const visits = countKind(todayEvents(c.dev, day).filter((e) => e.place !== 'duty'), 'talk', subject);
      if (rollCall && visits >= 2 && fresh('live.talk.return')) return reply(c, 'live.talk.return', fills);
      // Different people are never a repeat visit. Don't narrate a whole roll call one name at a time.
      if (visits <= 1 && count >= 2) return null;
      tier = Math.min(3, Math.max(1, visits)) as 1 | 2 | 3;
    }
    if (trigger === 'callright' && fills.person && fresh('live.callright.name')) return reply(c, 'live.callright.name', fills);
    if (trigger === 'callwrong' && fresh('live.callwrong.name')) return reply(c, 'live.callwrong.name');
    if (trigger === 'cutdown' && heard('nightlife.notAsleep.window') && fresh('live.cutdown.wall')) return reply(c, 'live.cutdown.wall');
    if (trigger === 'sunset' && heard('nightlife.goodnight.wall') && fresh('live.sunset.here')) return reply(c, 'live.sunset.here');
    if (trigger === 'fell' && (c.stage === 's' || c.stage === 'k' || heard('signal.twice') || heard('signal.many')) && fresh('live.fell.worry')) return reply(c, 'live.fell.worry');
    const roll = rngFor(this.seed, 'live.odds', trigger, c.dev.pass, count, this.rolls++).next();
    if (roll >= TIER_ODDS[tier]) return null;
    if (tier === 1 && trigger !== 'lastTime' && c.dev.pass > 0 && saidCount(c.dev, `live.${trigger}.`, 'before') > 0 && roll < LAST_TIME_ODDS) {
      const n = saidCount(c.dev, 'live.lastTime.', 'this');
      const t = Math.min(3, n + 1) as 1 | 2 | 3;
      return this.fromPool(`live.lastTime.${t}`, LIVE.lastTime[t], fills, c);
    }
    // The glass box is the fire axe's: Bram's stands in a stump by the woodpile (blind play, 2026-12-27).
    const skip = trigger === 'axe' && subject !== 'cass' ? LIVE.axe[1].b[0] : undefined;
    // A tier with nothing new left (a later test of the same game starts again at the first) gives way to the next.
    for (let t = tier; t <= 3; t++) {
      const line = this.fromPool(`live.${trigger}.${t}`, LIVE[trigger][t as 1 | 2 | 3], fills, c, skip);
      if (line) return line;
    }
    this.dry = true;
    return null;
  }

  /** The first line of `pools` not heard yet, in the order they are written: one night's follows the last one's. */
  private inOrder(slot: string, pools: LivePools, c: VoiceCtx): DevLine | null {
    const pool = livePool(pools, c.stage), i = pool.findIndex((t) => !c.heard.has(t));
    return i < 0 ? null : { id: `${slot}.${i}`, text: pool[i]!, fills: {}, glyph: null, stage: c.stage };
  }

  /** A line of `pools` not heard yet, never `skip` (one that does not fit what was done). */
  private fromPool(slot: string, pools: LivePools, fills: Fills, c: VoiceCtx, skip?: string): DevLine | null {
    const pool = livePool(pools, c.stage), heard = c.heard;
    const i = pickPool(slot, pool, c.seed, skip === undefined ? heard : { has: (t) => t === skip || heard.has(t) });
    return i === null ? null : { id: `${slot}.${i}`, text: pool[i]!, fills, glyph: null, stage: c.stage };
  }
}

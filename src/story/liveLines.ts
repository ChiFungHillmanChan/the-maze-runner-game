// The live narrator's choice (S19; design docs/superpowers/specs/2026-12-05-live-dev-narrator-design.md): what the dev
// says now, of everything that asked to be said since its last live line. The narrator (game/liveNarrator) offers wants
// as things happen. next() picks one, giving immediate answers a shorter wait than reminders and idle thoughts.
// A reaction's tier is how often its trigger has been said this pass
// (1st, 2nd, 3rd+), and the 2nd and 3rd are said only some of the time; on a trigger's first time in a later pass the dev
// may say it remembers instead (lastTime). Directed replies use their own ids for the journal and later callbacks.

import { rngFor } from '../core/rng';
import { CONFIG } from '../config';
import { countKind, todayEvents, type DevSave } from './devlog';
import { pickPool, saidThisPass, type DevLine, type VoiceCtx } from './devLines';
import { livePool, todoKey, type Rung } from './liveIds';
import { DOUBT, LIVE, NIGHT_LIFE, PROMPTS, REPLIES, type ReplyId, type LivePools, type LiveTrigger, type NightLifeId } from './script/s19live';
import { doneOn, type TodoId } from './todos';
import type { Fills } from './typer';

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

function reply(c: VoiceCtx, id: ReplyId, fills: Fills = {}): DevLine {
  return { id, text: REPLIES[id], stage: c.stage, fills, glyph: null };
}

/** The window only answers a hello the player actually gave. Sleeping through the scare still earns the memory. */
function nightReply(c: VoiceCtx, id: NightLifeId, day: number): DevLine | null {
  if (id === 'rest' || id === 'dawnUp') return null;
  const heard = (key: ReplyId) => saidThisPass(c.dev, key);
  if (!heard('signal.twice') && !heard('signal.many')) return null;
  if (id === 'notAsleep' && !heard('nightlife.notAsleep.window')) return reply(c, 'nightlife.notAsleep.window');
  if (id === 'stillUp' && saidOnDay(c.dev, 'nightlife.notAsleep.window', day)) return reply(c, 'nightlife.stillUp.answer');
  if (id === 'goodnight' && !heard('nightlife.goodnight.wall')) return reply(c, 'nightlife.goodnight.wall');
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
   * The line to say now, or null: none waits, it has gone stale, the gap since the last live line is short, the dev is
   * busy (a talk, a scene, a scheduled line queued), or a reaction's odds said no (then it is let go).
   */
  next(now: number, c: VoiceCtx, day: number, busy: boolean, inCamp = true): DevLine | null {
    if (this.wants.length) this.wants = this.wants.filter((x) => now - x.at <= STALE[x.w.kind]);
    if (this.listening && (!inCamp || now > this.listening.until + STALE.react)) this.listening = null;
    if (this.listening) {
      if (busy || now < this.listening.until) return null;
      const id = ANSWERS[Math.min(3, this.listening.jumps)]!;
      this.forget('react');
      this.last = now;
      return reply(c, id);
    }
    if (this.wants.length === 0 || busy) return null;
    // Of those whose gap has passed (a reaction's is shorter), the highest priority; the latest of equals.
    const since = now - this.last;
    if (since < REACT_GAP) return null;
    let best: { w: Want; at: number } | null = null;
    let callback: DevLine | null = null;
    for (const x of this.wants) {
      // A player's own signal takes precedence over chatter. The window closes at 01:00.
      if (x.w.kind === 'night') {
        callback = nightReply(c, x.w.id, day);
        if (callback) {
          best = x;
          break;
        }
      }
      if (since < waitFor(x.w)) continue;
      if (x.w.kind === 'react' && x.w.trigger === 'jump' && x.w.inCamp && !inCamp) continue;
      // On a wall, wait for the landing so a fall or a gap crossing gets the line.
      if (x.w.kind === 'react' && x.w.trigger === 'jump' && !x.w.inCamp && now - x.at < CONFIG.JUMP.air + 0.1) continue;
      if (!best || PRIORITY[x.w.kind] >= PRIORITY[best.w.kind]) best = x;
    }
    if (!best) return null;
    this.wants = this.wants.filter((x) => x !== best);
    const line = callback ?? this.lineOf(best.w, c, day);
    if (line) this.last = now;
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
        if (w.rung === 'request') return { id: `prompt.request.${key}`, text: p.request, fills: {}, glyph: null, stage: c.stage };
        const pools = p[w.rung];
        return pools ? this.fromPool(`prompt.${w.rung}.${key}`, pools, {}, c) : null;
      }
      case 'night':
        return this.fromPool(`nightlife.${w.id}`, NIGHT_LIFE[w.id], {}, c);
      case 'doubt':
        return saidOnDay(c.dev, 'doubt.', day) ? null : this.fromPool('doubt', DOUBT, {}, c);
    }
  }

  private reaction(w: Extract<Want, { kind: 'react' }>, c: VoiceCtx, day: number): DevLine | null {
    const { trigger, fills = {}, subject } = w;
    const heard = (id: ReplyId) => saidThisPass(c.dev, id);
    const count = saidCount(c.dev, `live.${trigger}.`, 'this');
    let tier = Math.min(3, count + 1) as 1 | 2 | 3;
    const rollCall = day === 1 && saidOnDay(c.dev, 'prompt.ask.1a.', day) && !doneOn(c.dev, 'todo.1.a', day);
    // A load, scene or fall can interrupt the exchange. Try again another day until an answer actually played.
    if (trigger === 'jump' && w.inCamp && c.stage !== 'k' && !saidOnDay(c.dev, 'live.jump.listen', day)
        && !ANSWERS.some(heard)) return reply(c, 'live.jump.listen');
    if (trigger === 'maze' && rollCall && !heard('live.maze.rollCall')) return reply(c, 'live.maze.rollCall');
    if (trigger === 'walkback' && rollCall && heard('live.maze.rollCall') && !heard('live.walkback.rollCall')) return reply(c, 'live.walkback.rollCall');
    if (trigger === 'talk' && subject) {
      const visits = countKind(todayEvents(c.dev, day).filter((e) => e.place !== 'duty'), 'talk', subject);
      if (rollCall && visits >= 2 && !heard('live.talk.return')) return reply(c, 'live.talk.return', fills);
      // Different people are never a repeat visit. Don't narrate a whole roll call one name at a time.
      if (visits <= 1 && count >= 2) return null;
      tier = Math.min(3, Math.max(1, visits)) as 1 | 2 | 3;
    }
    if (trigger === 'callright' && fills.person && !heard('live.callright.name')) return reply(c, 'live.callright.name', fills);
    if (trigger === 'callwrong' && !heard('live.callwrong.name')) return reply(c, 'live.callwrong.name');
    if (trigger === 'cutdown' && heard('nightlife.notAsleep.window') && !heard('live.cutdown.wall')) return reply(c, 'live.cutdown.wall');
    if (trigger === 'sunset' && heard('nightlife.goodnight.wall') && !heard('live.sunset.here')) return reply(c, 'live.sunset.here');
    if (trigger === 'fell' && (c.stage === 's' || c.stage === 'k' || heard('signal.twice') || heard('signal.many')) && !heard('live.fell.worry')) return reply(c, 'live.fell.worry');
    const roll = rngFor(this.seed, 'live.odds', trigger, c.dev.pass, count, this.rolls++).next();
    if (roll >= TIER_ODDS[tier]) return null;
    if (tier === 1 && trigger !== 'lastTime' && c.dev.pass > 0 && saidCount(c.dev, `live.${trigger}.`, 'before') > 0 && roll < LAST_TIME_ODDS) {
      const n = saidCount(c.dev, 'live.lastTime.', 'this');
      const t = Math.min(3, n + 1) as 1 | 2 | 3;
      return this.fromPool(`live.lastTime.${t}`, LIVE.lastTime[t], fills, c);
    }
    const slot = `live.${trigger}.${tier}`, pools = LIVE[trigger][tier];
    if (tier === 3 && livePool(pools, c.stage).length === 1 && saidOnDay(c.dev, `${slot}.`, day)) return null;
    return this.fromPool(slot, pools, fills, c);
  }

  private fromPool(slot: string, pools: LivePools, fills: Fills, c: VoiceCtx): DevLine {
    const pool = livePool(pools, c.stage);
    const i = pickPool(c.dev, slot, pool.length, c.seed);
    return { id: `${slot}.${i}`, text: pool[i]!, fills, glyph: null, stage: c.stage };
  }
}

// The live narrator's choice (S19; design docs/superpowers/specs/2026-12-05-live-dev-narrator-design.md): what the dev
// says now, of everything that asked to be said since its last live line. The narrator (game/liveNarrator) offers wants
// as things happen (a reaction, a TODO's prompt or rung, the dev's night, a doubt); next() picks at most one, at most one
// every GAP real seconds, the highest priority first. A reaction's tier is how often its trigger has been said this pass
// (1st, 2nd, 3rd+), and the 2nd and 3rd are said only some of the time; on a trigger's first time in a later pass the dev
// may say it remembers instead (lastTime). Every pick is a pool's `<slot>.<i>` (story/liveIds), never one of the slot's
// last three (pickPool). Pure.

import { rngFor } from '../core/rng';
import type { DevSave } from './devlog';
import { pickPool, type DevLine, type VoiceCtx } from './devLines';
import { livePool, todoKey, type Rung } from './liveIds';
import { DOUBT, LIVE, NIGHT_LIFE, PROMPTS, type LivePools, type LiveTrigger, type NightLifeId } from './script/s19live';
import type { TodoId } from './todos';
import type { Fills } from './typer';

/** What can ask to be said. */
export type Want =
  | { kind: 'react'; trigger: LiveTrigger; fills?: Fills }
  | { kind: 'prompt'; todo: TodoId; rung: Rung | 'request' }
  | { kind: 'night'; id: NightLifeId }
  | { kind: 'doubt' };

/** Higher first: a prompt or rung, a reaction, the dev's night, a doubt. */
export const PRIORITY: Readonly<Record<Want['kind'], number>> = { prompt: 4, react: 3, night: 2, doubt: 1 };
/** The least real seconds between two live lines. */
export const GAP = 40;
/** A reaction to what you just did needs only this long since the last live line (the owner: climbing talks more). */
export const REACT_GAP = 15;
/** How long a want waits to be said (real s): a reaction goes stale fast; the rest wait. */
export const STALE: Readonly<Record<Want['kind'], number>> = { prompt: 120, react: 12, night: 90, doubt: 20 };
/** The odds a reaction is said, by tier. */
export const TIER_ODDS: Readonly<Record<1 | 2 | 3, number>> = { 1: 1, 2: 0.7, 3: 0.4 };
/** The odds a trigger's first time in a later pass is said as "you did this last time". */
export const LAST_TIME_ODDS = 1 / 3;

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

  constructor(private readonly seed: number) {}

  /** `w` asks to be said, at real second `now` (in place of an earlier ask of the same thing). */
  offer(w: Want, now: number): void {
    const same = keyOf(w);
    this.wants = this.wants.filter((x) => keyOf(x.w) !== same);
    this.wants.push({ w, at: now });
  }

  /** Lets go every ask of `kind` (the night's, once it was slept through). */
  forget(kind: Want['kind']): void {
    this.wants = this.wants.filter((x) => x.w.kind !== kind);
  }

  /** Real seconds since the last live line. */
  quietFor(now: number): number {
    return now - this.last;
  }

  /**
   * The line to say now, or null: none waits, it has gone stale, the gap since the last live line is short, the dev is
   * busy (a talk, a scene, a scheduled line queued), or a reaction's odds said no (then it is let go).
   */
  next(now: number, c: VoiceCtx, day: number, busy: boolean): DevLine | null {
    this.wants = this.wants.filter((x) => now - x.at <= STALE[x.w.kind]);
    if (this.wants.length === 0 || busy) return null;
    // Of those whose gap has passed (a reaction's is shorter), the highest priority; the latest of equals.
    const since = now - this.last;
    let best: { w: Want; at: number } | null = null;
    for (const x of this.wants) {
      if (since < (x.w.kind === 'react' ? REACT_GAP : GAP)) continue;
      if (!best || PRIORITY[x.w.kind] >= PRIORITY[best.w.kind]) best = x;
    }
    if (!best) return null;
    this.wants = this.wants.filter((x) => x !== best);
    const line = this.lineOf(best.w, c, day);
    if (line) this.last = now;
    return line;
  }

  private lineOf(w: Want, c: VoiceCtx, day: number): DevLine | null {
    switch (w.kind) {
      case 'react':
        return this.reaction(w.trigger, w.fills ?? {}, c);
      case 'prompt': {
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

  private reaction(trigger: LiveTrigger, fills: Fills, c: VoiceCtx): DevLine | null {
    const count = saidCount(c.dev, `live.${trigger}.`, 'this');
    const tier = Math.min(3, count + 1) as 1 | 2 | 3;
    const roll = rngFor(this.seed, 'live.odds', trigger, c.dev.pass, count, this.rolls++).next();
    if (roll >= TIER_ODDS[tier]) return null;
    if (tier === 1 && trigger !== 'lastTime' && c.dev.pass > 0 && saidCount(c.dev, `live.${trigger}.`, 'before') > 0 && roll < LAST_TIME_ODDS) {
      const n = saidCount(c.dev, 'live.lastTime.', 'this');
      const t = Math.min(3, n + 1) as 1 | 2 | 3;
      return this.fromPool(`live.lastTime.${t}`, LIVE.lastTime[t], fills, c);
    }
    return this.fromPool(`live.${trigger}.${tier}`, LIVE[trigger][tier], fills, c);
  }

  private fromPool(slot: string, pools: LivePools, fills: Fills, c: VoiceCtx): DevLine {
    const pool = livePool(pools, c.stage);
    const i = pickPool(c.dev, slot, pool.length, c.seed);
    return { id: `${slot}.${i}`, text: pool[i]!, fills, glyph: null, stage: c.stage };
  }
}

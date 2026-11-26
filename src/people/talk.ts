import { CONFIG } from '../config';
import type { Phase } from '../core/clock';
import type { NpcId } from './cast';
import {
  applyTrust, hasFlag, isFlagName, setFlag, trustLevel, type Carry, type PeopleState, type TrustChange, type TrustEvent, type TrustLevel,
} from './state';

// Conversations (spec §6.4): written lines and two to four replies, gated on trust, the act, the day, the story's flags
// and what is going on around the talk. A script is data (lines/<id>.ts); this is the engine that opens one, follows
// the replies chosen, hands back their effects for the caller to apply to the people state, and checks a script for
// dead ends. Pure: the clock behind a session's grace is the caller's.

/**
 * When a line, reply or opener holds: every field present must hold. Ranges include both ends; `trust` is in levels
 * (state trustLevel). `since` holds when the flag was set at least `days` days ago, `within` at most `days` ago (a flag
 * holds the day it was last set). `carrying: null` asks for empty hands.
 */
export interface Cond {
  trust?: [TrustLevel, TrustLevel];
  act?: number[];
  days?: [number, number];
  flag?: string;
  notFlag?: string;
  since?: { flag: string; days: number };
  within?: { flag: string; days: number };
  phase?: Phase[];
  carrying?: Carry | null;
  meeting?: boolean;
  dutyToday?: boolean;
}

/**
 * What choosing a reply does: set a story flag (kept at the day it was first set), a trust event with the partner,
 * hand over the meal in the player's hands (a `meal` trust event), or break up the meeting the partner was in.
 */
export type Effect = { flag: string } | { trust: TrustEvent } | { giveMeal: true } | { breakMeeting: true };

/** A reply the player can choose, while `when` holds; it leads to the node `next`, or ends the talk. */
export interface Reply {
  text: string;
  when?: Cond;
  next: string | 'end';
  effects?: Effect[];
}

/** What the partner says (all of `lines`, together) and the replies on offer. */
export interface TalkNode {
  lines: string[];
  replies: Reply[];
}

/** An everyday line, said while `when` holds. */
export interface Line {
  text: string;
  when?: Cond;
}

/**
 * One person's conversations. The first of `openers` that holds starts a talk at its node; with `everyday`, the day's
 * everyday line comes before the node's lines. That line is taken from the first group of `everyday` that holds, in
 * list order (a group is every line whose `when` is the same), in turn by day. `silent` is a person who will not talk:
 * while it holds, approaching them gives one of its lines (in turn by day) and opens nothing. `caught` is a
 * whisperer's curt lines when a meeting breaks (Task 9). `storyTopics` names the personal story's later steps, which
 * Phase 4 writes.
 */
export interface Script {
  npc: NpcId;
  openers: { when: Cond; node: string; everyday?: boolean }[];
  nodes: Record<string, TalkNode>;
  everyday: Line[];
  silent?: { when: Cond; lines: string[] };
  caught?: string[];
  storyTopics: { step: 2 | 3 | 4; topic: string }[];
}

/**
 * What a talk is gated on: the partner's trust (0..100), the day (the clock's tp.day), the act, the phase, the story's
 * flags (each the day it was set), what the player carries, whether the partner is in a meeting and whether the
 * player has a duty with them today.
 */
export interface TalkCtx {
  npc: NpcId;
  trust: number;
  day: number;
  act: number;
  phase: Phase;
  flags: Record<string, number>;
  carrying: Carry | null;
  meeting: boolean;
  dutyToday: boolean;
}

/** What a talk shows: the node's lines, and only the replies that hold, each with `index`, its place in the node. */
export interface TalkView {
  npc: NpcId;
  node: string;
  lines: string[];
  replies: { text: string; index: number }[];
}

/** What a script may hold (checkScript): line and reply lengths, replies a node shows, and flags a script names. */
export const TALK_LIMITS = Object.freeze({ line: 200, reply: 80, minReplies: 2, maxReplies: 4, flags: 8 });

/** Whether every field of `c` holds in `ctx`; no condition always holds. */
export function holds(c: Cond | undefined, ctx: TalkCtx): boolean {
  if (!c) return true;
  const { flags, day } = ctx;
  const has = (f: string) => Object.hasOwn(flags, f);
  if (c.trust) {
    const level = trustLevel(ctx.trust);
    if (level < c.trust[0] || level > c.trust[1]) return false;
  }
  if (c.act && !c.act.includes(ctx.act)) return false;
  if (c.days && (day < c.days[0] || day > c.days[1])) return false;
  if (c.flag !== undefined && !has(c.flag)) return false;
  if (c.notFlag !== undefined && has(c.notFlag)) return false;
  if (c.since && !(has(c.since.flag) && day - flags[c.since.flag] >= c.since.days)) return false;
  if (c.within && !(has(c.within.flag) && day - flags[c.within.flag] <= c.within.days)) return false;
  if (c.phase && !c.phase.includes(ctx.phase)) return false;
  if (c.carrying !== undefined && c.carrying !== ctx.carrying) return false;
  if (c.meeting !== undefined && c.meeting !== ctx.meeting) return false;
  if (c.dutyToday !== undefined && c.dutyToday !== ctx.dutyToday) return false;
  return true;
}

/** The entry of `list` for `day`, in turn: day 1 the first, day 2 the next, and round again. */
const inTurn = <T>(list: readonly T[], day: number): T => list[(((day - 1) % list.length) + list.length) % list.length];

/** `v` with every object's keys in order, so two deep-equal conditions write the same JSON. */
function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (typeof v !== 'object' || v === null) return v;
  const o = v as Record<string, unknown>;
  return Object.fromEntries(Object.keys(o).sort().map((k) => [k, canonical(o[k])]));
}

/** A condition's group: lines whose `when` are deep-equal share it. */
const groupOf = (c: Cond | undefined): string => JSON.stringify(canonical(c ?? {}));

const isNode = (s: Script, id: string): boolean => Object.hasOwn(s.nodes, id);

function nodeOf(s: Script, id: string): TalkNode {
  if (!isNode(s, id)) throw new RangeError(`${s.npc} has no node ${JSON.stringify(id)}`);
  return s.nodes[id];
}

/** The day's everyday line: from the first group that holds, in list order, taken in turn by day. Null when none holds. */
function everydayLine(s: Script, ctx: TalkCtx): string | null {
  const first = s.everyday.find((l) => holds(l.when, ctx));
  if (!first) return null;
  const group = groupOf(first.when);
  return inTurn(s.everyday.filter((l) => groupOf(l.when) === group), ctx.day).text;
}

function viewOf(s: Script, node: string, ctx: TalkCtx, lead: string | null): TalkView {
  const n = nodeOf(s, node);
  return {
    npc: s.npc,
    node,
    lines: lead === null ? [...n.lines] : [lead, ...n.lines],
    replies: n.replies.flatMap((r, index) => (holds(r.when, ctx) ? [{ text: r.text, index }] : [])),
  };
}

/**
 * `ctx` as a talk goes on after `effects`: a flag not yet set is set today, and a meal handed over leaves empty hands.
 * A new context when anything changed; `ctx` itself is never touched.
 */
function afterEffects(ctx: TalkCtx, effects: readonly Effect[]): TalkCtx {
  let { flags, carrying } = ctx;
  for (const e of effects) {
    if ('flag' in e && !Object.hasOwn(flags, e.flag)) flags = { ...flags, [e.flag]: ctx.day };
    if ('giveMeal' in e) carrying = null;
  }
  return flags === ctx.flags && carrying === ctx.carrying ? ctx : { ...ctx, flags, carrying };
}

/** A silent script's line while its `silent` holds, else whether some opener holds, and which. */
function opening(s: Script, ctx: TalkCtx): { silent: string } | { opener: Script['openers'][number] } | null {
  if (s.silent && s.silent.lines.length > 0 && holds(s.silent.when, ctx)) return { silent: inTurn(s.silent.lines, ctx.day) };
  const opener = s.openers.find((o) => holds(o.when, ctx));
  return opener ? { opener } : null;
}

/**
 * Walking up to someone: their silent line while `silent` holds (it opens nothing), else a talk at the first opener
 * that holds, else null (nothing to say).
 */
export function openTalk(s: Script, ctx: TalkCtx): { kind: 'talk'; view: TalkView } | { kind: 'silent'; line: string } | null {
  const o = opening(s, ctx);
  if (!o) return null;
  if ('silent' in o) return { kind: 'silent', line: o.silent };
  return { kind: 'talk', view: viewOf(s, o.opener.node, ctx, o.opener.everyday ? everydayLine(s, ctx) : null) };
}

/**
 * Choosing reply `index` (its place in the node) of `view`: its effects, for the caller to apply (applyEffects), and
 * the view of its next node, seen with the reply's flags already set; null when it ends the talk. A reply `view` does
 * not show chooses nothing: the same view, no effects.
 */
export function chooseReply(s: Script, view: TalkView, index: number, ctx: TalkCtx): { view: TalkView | null; effects: Effect[] } {
  if (!view.replies.some((r) => r.index === index)) return { view, effects: [] };
  const r = nodeOf(s, view.node).replies[index];
  const effects = [...(r.effects ?? [])];
  if (r.next === 'end') return { view: null, effects };
  return { view: viewOf(s, r.next, afterEffects(ctx, effects), null), effects };
}

/**
 * Applies a chosen reply's `effects` on `day` (the clock's tp.day) with `npc`. A flag keeps the day it was first set
 * (a reply marks something said), trust events go through applyTrust, and `giveMeal` hands over the meal only from
 * full hands, emptying them, as a `meal` trust event. What trust did, and whether the partner's meeting is to break up.
 */
export function applyEffects(st: PeopleState, npc: NpcId, effects: readonly Effect[], day: number): { changes: TrustChange[]; breakMeeting: boolean } {
  const changes: TrustChange[] = [];
  let breakMeeting = false;
  const count = (c: TrustChange | null): void => {
    if (c) changes.push(c);
  };
  for (const e of effects) {
    if ('flag' in e) {
      if (!hasFlag(st, e.flag)) setFlag(st, e.flag, day);
    } else if ('trust' in e) {
      count(applyTrust(st, npc, e.trust, day));
    } else if ('giveMeal' in e) {
      if (st.hands !== 'meal') continue;
      st.hands = null;
      count(applyTrust(st, npc, 'meal', day));
    } else {
      breakMeeting = true;
    }
  }
  return { changes, breakMeeting };
}

/**
 * One conversation, from opening to its end or close(). `openedAt` and every `now` are real seconds
 * (performance.now() / 1000), since the talk pause holds the game clock. `view` is null once it has ended, been closed,
 * or when the script had nothing to say (or only a silent line: openTalk gives that one).
 */
export class TalkSession {
  private shown: TalkView | null;
  /** The session's own context: the caller's, plus the flags and the meal its replies have dealt with so far. */
  private ctx: TalkCtx;

  constructor(private readonly script: Script, ctx: TalkCtx, private readonly openedAt: number) {
    this.ctx = { ...ctx, flags: { ...ctx.flags } };
    const o = openTalk(script, this.ctx);
    this.shown = o?.kind === 'talk' ? o.view : null;
  }

  get view(): TalkView | null {
    return this.shown;
  }

  /**
   * The reply at position `shown` on screen (view.replies[shown]) is chosen: its effects, for the caller to apply, and
   * the next node, which sees the flags it set. Null, choosing nothing, within TALK.openGrace of opening (the press
   * that opened the talk is not a pick: Review Focus 3), with nothing on screen there, or once the talk is over.
   */
  press(shown: number, now: number): Effect[] | null {
    if (!this.shown || now - this.openedAt < CONFIG.TALK.openGrace) return null;
    const r = this.shown.replies[shown];
    if (!r) return null;
    const { view, effects } = chooseReply(this.script, this.shown, r.index, this.ctx);
    this.ctx = afterEffects(this.ctx, effects);
    this.shown = view;
    return effects;
  }

  /** Walking away, Esc, the journal, a pause or a blackout: the talk ends here and applies nothing (Review Focus 4). */
  close(): void {
    this.shown = null;
  }
}

const CHECK_TRUST = [0, 25, 50, 75];
const CHECK_DAYS = [1, 2, 4, 6, 9, 18, 34];
const CHECK_PHASES: readonly Phase[] = ['day', 'dusk', 'night', 'dawn'];
const CHECK_CARRY: readonly (Carry | null)[] = [null, 'meal'];

/** Every condition in a script: its openers', silent line's, everyday lines' and replies'. */
function conditions(s: Script): Cond[] {
  const out: Cond[] = s.openers.map((o) => o.when);
  if (s.silent) out.push(s.silent.when);
  for (const l of s.everyday) if (l.when) out.push(l.when);
  for (const n of Object.values(s.nodes)) for (const r of n.replies) if (r.when) out.push(r.when);
  return out;
}

/** Every flag a script names, in its conditions and its replies' effects, sorted. */
function flagsNamed(s: Script): string[] {
  const names = new Set<string>();
  for (const c of conditions(s)) {
    for (const f of [c.flag, c.notFlag, c.since?.flag, c.within?.flag]) if (f !== undefined) names.add(f);
  }
  for (const n of Object.values(s.nodes)) for (const r of n.replies) for (const e of r.effects ?? []) if ('flag' in e) names.add(e.flag);
  return [...names].sort();
}

/** A context, as a fault names it. */
function describe(c: TalkCtx): string {
  const flags = Object.keys(c.flags).sort().join(' ') || 'none';
  const parts = [`trust ${c.trust}`, `day ${c.day}`, c.phase, `flags ${flags}`, c.carrying === 'meal' ? 'carrying a meal' : 'empty hands'];
  if (c.act !== 1) parts.push(`act ${c.act}`);
  if (c.meeting) parts.push('in a meeting');
  if (c.dutyToday) parts.push('a duty today');
  return parts.join(', ');
}

const clip = (text: string): string => `"${text.slice(0, 40)}…"`;

/**
 * A script's faults, one message each, or [] for a sound one. First what can be read off the page: an opener or a
 * reply leading to no node; an empty line or reply; a line over 200 characters or a reply over 80; a storyTopics step
 * (2, 3, 4) missing or repeated; a flag name setFlag would refuse; more than 8 flags named. Then, unless there are too
 * many flags, a walk under every combination of trust 0, 25, 50 and 75; days 1, 2, 4, 6, 9, 18 and 34; the four
 * phases; every subset of the flags the script names, each set flag dated the day before; empty hands or a meal; and a
 * meeting, a duty today and an act other than 1 where the script names them. Each walk opens the talk as openTalk
 * would and follows every reply on show, its effects applied as a session applies them, to every node it can reach.
 * Faults: no opener and no silent line holds; a node shows fewer than 2 or more than 4 replies; a node from which no
 * path reaches 'end'. A walk's fault names the first combination it was found in.
 */
export function checkScript(s: Script): string[] {
  const faults: string[] = [];
  const found = new Set<string>();
  const fault = (key: string, message: string): void => {
    if (found.has(key)) return;
    found.add(key);
    faults.push(message);
  };
  const lines = (list: readonly string[], where: string): void => {
    for (const text of list) {
      if (text.trim() === '') fault(`empty ${where}`, `an empty line in ${where}`);
      else if (text.length > TALK_LIMITS.line) fault(`long ${where} ${text}`, `a line over ${TALK_LIMITS.line} characters in ${where}: ${clip(text)}`);
    }
  };

  s.openers.forEach((o, i) => {
    if (!isNode(s, o.node)) fault(`opener ${i}`, `opener ${i} opens "${o.node}", which is no node`);
  });
  for (const [id, n] of Object.entries(s.nodes)) {
    const where = `node "${id}"`;
    lines(n.lines, where);
    n.replies.forEach((r, i) => {
      if (r.text.trim() === '') fault(`empty reply ${id}`, `an empty reply in ${where}`);
      else if (r.text.length > TALK_LIMITS.reply) fault(`long reply ${id} ${r.text}`, `a reply over ${TALK_LIMITS.reply} characters in ${where}: ${clip(r.text)}`);
      if (r.next !== 'end' && !isNode(s, r.next)) fault(`next ${id} ${i}`, `${where} reply ${i} leads to "${r.next}", which is no node`);
    });
  }
  lines(s.everyday.map((l) => l.text), 'the everyday lines');
  if (s.silent) lines(s.silent.lines, 'the silent lines');
  if (s.caught) lines(s.caught, 'the caught lines');
  for (const step of [2, 3, 4]) {
    const n = s.storyTopics.filter((t) => t.step === step).length;
    if (n === 0) fault(`step ${step}`, `storyTopics: step ${step} is missing`);
    if (n > 1) fault(`step ${step}`, `storyTopics: step ${step} is repeated`);
  }
  const names = flagsNamed(s);
  for (const f of names) if (!isFlagName(f)) fault(`name ${f}`, `not a flag name: ${JSON.stringify(f)}`);
  if (names.length > TALK_LIMITS.flags) {
    fault('flags', `${names.length} flags, more than ${TALK_LIMITS.flags}: ${names.join(' ')}`);
    return faults;
  }

  const conds = conditions(s);
  const named = (k: 'meeting' | 'dutyToday'): boolean[] => (conds.some((c) => c[k] !== undefined) ? [false, true] : [false]);
  const meetings = named('meeting'), duties = named('dutyToday');
  const acts = [...new Set([1, ...conds.flatMap((c) => c.act ?? [])])].sort((a, b) => a - b);

  /** One walk: the talk opened under `start`, and every node its replies reach. */
  const walk = (start: TalkCtx): void => {
    const o = opening(s, start);
    if (!o) {
      fault('none', `no opener or silent line holds at ${describe(start)}`);
      return;
    }
    if ('silent' in o || !isNode(s, o.opener.node)) return;
    // Each node as reached with its own flags and hands, what it leads to, and whether a reply on show ends the talk.
    const states = new Map<string, { node: string; ctx: TalkCtx; next: string[]; ends: boolean }>();
    const visit = (node: string, ctx: TalkCtx): string => {
      const key = `${node}|${Object.keys(ctx.flags).sort().join(' ')}|${ctx.carrying}`;
      if (states.has(key)) return key;
      const state = { node, ctx, next: [] as string[], ends: false };
      states.set(key, state);
      const shown = s.nodes[node].replies.filter((r) => holds(r.when, ctx));
      const n = shown.length;
      if (n < TALK_LIMITS.minReplies || n > TALK_LIMITS.maxReplies) {
        fault(`${n < TALK_LIMITS.minReplies ? 'few' : 'many'} ${node}`, `node "${node}" shows ${n} ${n === 1 ? 'reply' : 'replies'} at ${describe(ctx)}`);
      }
      for (const r of shown) {
        if (r.next === 'end') state.ends = true;
        else if (isNode(s, r.next)) state.next.push(visit(r.next, afterEffects(ctx, r.effects ?? [])));
      }
      return key;
    };
    visit(o.opener.node, start);
    const out = new Set([...states].filter(([, st]) => st.ends).map(([k]) => k));
    for (let grew = true; grew;) {
      grew = false;
      for (const [k, st] of states) {
        if (!out.has(k) && st.next.some((n) => out.has(n))) {
          out.add(k);
          grew = true;
        }
      }
    }
    for (const [k, st] of states) if (!out.has(k)) fault(`end ${st.node}`, `node "${st.node}" cannot reach the end at ${describe(st.ctx)}`);
  };

  for (const trust of CHECK_TRUST) {
    for (const day of CHECK_DAYS) {
      for (const phase of CHECK_PHASES) {
        for (let mask = 0; mask < 1 << names.length; mask++) {
          const flags: Record<string, number> = {};
          names.forEach((f, b) => {
            if (mask & (1 << b)) flags[f] = day - 1;
          });
          for (const carrying of CHECK_CARRY) {
            for (const meeting of meetings) {
              for (const dutyToday of duties) {
                for (const act of acts) walk({ npc: s.npc, trust, day, act, phase, flags, carrying, meeting, dutyToday });
              }
            }
          }
        }
      }
    }
  }
  return faults;
}

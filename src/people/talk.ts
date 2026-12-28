import { CONFIG } from '../config';
import type { Phase } from '../core/clock';
import { MISSION_IDS, type MissionId, type RescueOutcome, type SceneId, type StorySignal } from '../story/ids';
import type { HeardView } from '../story/heard';
import { withName } from '../story/names';
import type { NpcId } from './cast';
import type { PlaceId } from './places';
import {
  applyTrust, hasFlag, isFlagName, setFlag, trustLevel, type Carry, type PeopleState, type Stores, type TrustChange, type TrustEvent, type TrustLevel,
} from './state';

// Conversations (spec §6.4): written lines and two to four replies, gated on trust, the act, the day, the story's flags
// and what is going on around the talk. A script is data (lines/<id>.ts); this is the engine that opens one, follows
// the replies chosen, hands back their effects for the caller to apply to the people state, and checks a script for
// dead ends. Pure: the clock behind a session's grace is the caller's.

/**
 * When a line, reply or opener holds: every field present must hold. Ranges include both ends; `trust` is in levels
 * (state trustLevel). `since` holds when the flag was set at least `days` days ago, `within` at most `days` ago (a flag
 * holds the day it was last set). `carrying: null` asks for empty hands. `allFlags` holds when every one of its flags is
 * set, `noFlags` when none of them is. `rescue` holds in any of the outcomes listed. `stores` holds when each store
 * named has at least that much. `at` holds while the partner stands at one of the places (the walk checks it free: both
 * ways, at no flag's cost).
 */
export interface Cond {
  trust?: [TrustLevel, TrustLevel];
  act?: number[];
  days?: [number, number];
  flag?: string;
  allFlags?: string[];
  notFlag?: string;
  noFlags?: string[];
  since?: { flag: string; days: number };
  within?: { flag: string; days: number };
  phase?: Phase[];
  carrying?: Carry | null;
  meeting?: boolean;
  dutyToday?: boolean;
  rescue?: RescueOutcome[];
  stores?: Partial<Stores>;
  at?: PlaceId[];
}

/**
 * What choosing a reply does: set a story flag (kept at the day it was first set), a trust event with the partner,
 * hand over the meal in the player's hands (a `meal` trust event), break up the meeting the partner was in, play a
 * scene, or send the story a signal (a choice that can be made again). Scenes and signals are for the caller to act on.
 */
export type Effect =
  | { flag: string } | { trust: TrustEvent } | { giveMeal: true } | { breakMeeting: true } | { scene: SceneId } | { signal: StorySignal };

/** A reply the player can choose, while `when` holds; it leads to the node `next`, or ends the talk. */
export interface Reply {
  text: string;
  when?: Cond;
  next: string | 'end';
  effects?: Effect[];
  /**
   * On a reply that ends the talk: the partner's last word, said as it closes (a question, or a remark about them, was left
   * in the air: four blind players, 2026-12-27). Once a game.
   */
  last?: string;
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
 * whisperer's curt lines when a meeting breaks (Task 9). `again` is a first meeting's words for a player who has heard the
 * first meeting's (a Reinstall: they do not know you, you know them). `storyTopics` names the personal story's later steps, which
 * Phase 4 writes.
 */
export interface Script {
  npc: NpcId;
  openers: { when: Cond; node: string; everyday?: boolean }[];
  nodes: Record<string, TalkNode>;
  everyday: Line[];
  silent?: { when: Cond; lines: string[] };
  caught?: string[];
  again?: string;
  storyTopics: { step: 2 | 3 | 4; topic: string }[];
}

/**
 * What a talk is gated on: the partner's trust (0..100), the day (the clock's tp.day), the act, the phase, the story's
 * flags (each the day it was set), what the player carries, whether the partner is in a meeting and whether the
 * player has a duty with them today; and the story: the name the player gave (null before one), how the rescue ended,
 * the base's stores, what was heard in this game and, where the caller knows it, the place the partner is at. Lines and replies say `{name}` for
 * the name ("newcomer" before one).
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
  name: string | null;
  rescue: RescueOutcome;
  stores: Stores;
  at?: PlaceId;
  /** What was heard in this game (story/heard); none: nothing was, as a script's check walks it. */
  heard?: HeardView;
}

/** What a talk shows: the node's lines, and only the replies that hold, each with `index`, its place in the node. */
export interface TalkView {
  npc: NpcId;
  node: string;
  lines: string[];
  replies: { text: string; index: number }[];
}

/** What a script may hold (checkScript): line and reply lengths, replies a node shows, and flags a script names. */
export const TALK_LIMITS = Object.freeze({ line: 200, reply: 80, minReplies: 2, maxReplies: 4, flags: 9 });

/**
 * The first day a first meeting is late (P4-PF13): by then the newcomer has been here a while, and an intro that greets
 * "the new one" is no longer true. A script with a second intro for it puts that opener, `metLate(id)`, ahead of the first.
 */
export const LATE_MEETING_DAY = 4;

/** When a late intro holds: `id` not met yet, on LATE_MEETING_DAY or later. */
export const metLate = (id: NpcId): Cond => ({ notFlag: `met.${id}`, days: [LATE_MEETING_DAY, Infinity] });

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
  if (c.allFlags && !c.allFlags.every(has)) return false;
  if (c.notFlag !== undefined && has(c.notFlag)) return false;
  if (c.noFlags && c.noFlags.some(has)) return false;
  if (c.since && !(has(c.since.flag) && day - flags[c.since.flag] >= c.since.days)) return false;
  if (c.within && !(has(c.within.flag) && day - flags[c.within.flag] <= c.within.days)) return false;
  if (c.phase && !c.phase.includes(ctx.phase)) return false;
  if (c.carrying !== undefined && c.carrying !== ctx.carrying) return false;
  if (c.meeting !== undefined && c.meeting !== ctx.meeting) return false;
  if (c.dutyToday !== undefined && c.dutyToday !== ctx.dutyToday) return false;
  if (c.rescue && !c.rescue.includes(ctx.rescue)) return false;
  if (c.stores && !(Object.entries(c.stores) as [keyof Stores, number][]).every(([k, n]) => ctx.stores[k] >= n)) return false;
  if (c.at && !(ctx.at !== undefined && c.at.includes(ctx.at))) return false;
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

/** The same JSON for deep-equal values, whatever order their keys were written in. */
const keyOf = (v: unknown): string => JSON.stringify(canonical(v));

/** A condition's group: lines whose `when` are deep-equal share it. */
const groupOf = (c: Cond | undefined): string => keyOf(c ?? {});

const isNode = (s: Script, id: string): boolean => Object.hasOwn(s.nodes, id);

function nodeOf(s: Script, id: string): TalkNode {
  if (!isNode(s, id)) throw new RangeError(`${s.npc} has no node ${JSON.stringify(id)}`);
  return s.nodes[id];
}

/** Whether the player has heard `text`, said with their name, in this game. */
const wasHeard = (text: string, ctx: TalkCtx): boolean => ctx.heard?.has(withName(text, ctx.name)) === true;

/**
 * The day's everyday line, among those not heard in this game: from the first group that holds, in list order, taken in
 * turn by day; with that group heard out, the first new line of any other that holds. Null when there is none.
 */
function everydayLine(s: Script, ctx: TalkCtx): string | null {
  const open = s.everyday.filter((l) => holds(l.when, ctx));
  if (open.length === 0) return null;
  const group = groupOf(open[0]!.when), fresh = open.filter((l) => !wasHeard(l.text, ctx));
  const own = fresh.filter((l) => groupOf(l.when) === group);
  return own.length > 0 ? inTurn(own, ctx.day).text : fresh[0]?.text ?? null;
}

/** What stands before the replies of someone who walks up and has nothing new to be told: a look, no words. */
export const NOTHING_NEW = '…';

/**
 * Node `node` as a talk shows it, after `lead` when there is one. A node heard in full is not said again: its lead alone
 * stands before the replies, or, with none, NOTHING_NEW when they open the talk with it (`opens`). An answer asked for
 * again keeps its last line: the player asked.
 */
function viewOf(s: Script, node: string, ctx: TalkCtx, lead: string | null, opens = false): TalkView {
  const n = nodeOf(s, node);
  const again = opens ? [NOTHING_NEW] : n.lines.slice(-1);
  const own = n.lines.every((l) => wasHeard(l, ctx)) ? (lead === null ? again : []) : n.lines;
  return {
    npc: s.npc,
    node,
    lines: (lead === null ? [...own] : [lead, ...own]).map((l) => withName(l, ctx.name)),
    replies: repliesOf(s, n, ctx).map(({ r, index }) => ({ text: withName(r.text, ctx.name), index })),
  };
}

/**
 * The replies of `n` that hold, without those that lead only to words heard in full already: the same question had the
 * same answer, word for word, on three days running (blind play, round 7). All of them when none is left.
 */
function repliesOf(s: Script, n: TalkNode, ctx: TalkCtx): { r: Reply; index: number }[] {
  const open = n.replies.flatMap((r, index) => (holds(r.when, ctx) ? [{ r, index }] : []));
  const fresh = open.filter(({ r }) => r.next === 'end' || leadsOn(s, r, ctx, new Set()));
  return fresh.length > 0 ? fresh : open;
}

/** Whether `r` does something, or leads, by any reply that holds, to words not heard yet or to one that does something. */
function leadsOn(s: Script, r: Reply, ctx: TalkCtx, seen: Set<string>): boolean {
  if ((r.effects?.length ?? 0) > 0 || r.last !== undefined) return true;
  if (r.next === 'end' || seen.has(r.next)) return false;
  seen.add(r.next);
  const n = nodeOf(s, r.next);
  return n.lines.some((l) => !wasHeard(l, ctx)) || n.replies.some((x) => holds(x.when, ctx) && leadsOn(s, x, ctx, seen));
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
  if (s.silent && s.silent.lines.length > 0 && holds(s.silent.when, ctx)) {
    const fresh = s.silent.lines.filter((l) => !wasHeard(l, ctx));
    return { silent: withName(inTurn(fresh.length > 0 ? fresh : s.silent.lines, ctx.day), ctx.name) };
  }
  const opener = s.openers.find((o) => holds(o.when, ctx));
  return opener ? { opener } : null;
}

/**
 * The words a whisperer caught mid-meeting says as they break up: their `caught` lines in turn by day, or none written,
 * with `{name}` filled in ("newcomer" before the player has a name).
 */
export function caughtLine(s: Script, day: number, name: string | null = null): string {
  return withName(s.caught && s.caught.length > 0 ? inTurn(s.caught, day) : 'Not now.', name);
}

/**
 * Walking up to someone: their silent line while `silent` holds (it opens nothing), else a talk at the first opener
 * that holds, else null (nothing to say).
 */
export function openTalk(s: Script, ctx: TalkCtx): { kind: 'talk'; view: TalkView } | { kind: 'silent'; line: string } | null {
  const o = opening(s, ctx);
  if (!o) return null;
  if ('silent' in o) return { kind: 'silent', line: o.silent };
  const { node, everyday } = o.opener;
  // A first meeting the player has had in this game: their second words for it, once.
  const again = s.again !== undefined && !Object.hasOwn(ctx.flags, `met.${s.npc}`) && !wasHeard(s.again, ctx) && nodeOf(s, node).lines.every((l) => wasHeard(l, ctx));
  return { kind: 'talk', view: viewOf(s, node, ctx, again ? s.again! : everyday ? everydayLine(s, ctx) : null, true) };
}

/**
 * Choosing reply `index` (its place in the node) of `view`: its effects, for the caller to apply (applyEffects), and
 * the view of its next node, seen with the reply's flags already set; null when it ends the talk. A reply `view` does
 * not show chooses nothing: the same view, no effects.
 */
export function chooseReply(s: Script, view: TalkView, index: number, ctx: TalkCtx): { view: TalkView | null; effects: Effect[]; last?: string } {
  if (!view.replies.some((r) => r.index === index)) return { view, effects: [] };
  const r = nodeOf(s, view.node).replies[index];
  const effects = [...(r.effects ?? [])];
  if (r.next === 'end') return { view: null, effects, ...(r.last === undefined ? {} : { last: r.last }) };
  return { view: viewOf(s, r.next, afterEffects(ctx, effects), null), effects };
}

/**
 * The replies that lead from the opener `ctx` opens to one that sets `want` (a flag, or a signal, or the bowl handed
 * over): each reply's place in its node (the `index` chooseReply takes), first to last, by the fewest replies. The walk
 * follows only replies that show, with the flags and hands the replies before them leave. Null when no path does, or
 * when nothing opens a talk (a silent line opens none).
 */
export function offers(s: Script, ctx: TalkCtx, want: { flag: string } | { signal: StorySignal } | { giveMeal: true }): number[] | null {
  const o = opening(s, ctx);
  if (!o || 'silent' in o || !isNode(s, o.opener.node)) return null;
  const sets = (e: Effect): boolean => {
    if ('giveMeal' in want) return 'giveMeal' in e;
    return 'flag' in want ? 'flag' in e && e.flag === want.flag : 'signal' in e && e.signal === want.signal;
  };
  const seen = new Set<string>();
  let level = [{ node: o.opener.node, ctx, path: [] as number[] }];
  while (level.length > 0) {
    const next: typeof level = [];
    for (const at of level) {
      const key = `${at.node}|${Object.keys(at.ctx.flags).sort().join(' ')}|${at.ctx.carrying}`;
      if (seen.has(key)) continue;
      seen.add(key);
      for (const [index, r] of s.nodes[at.node].replies.entries()) {
        if (!holds(r.when, at.ctx)) continue;
        const path = [...at.path, index];
        if (r.effects?.some(sets)) return path;
        if (r.next !== 'end' && isNode(s, r.next)) next.push({ node: r.next, ctx: afterEffects(at.ctx, r.effects ?? []), path });
      }
    }
    level = next;
  }
  return null;
}

/**
 * Applies a chosen reply's `effects` on `day` (the clock's tp.day) with `npc`. A flag keeps the day it was first set
 * (a reply marks something said), trust events go through applyTrust, and `giveMeal` hands over the meal only from
 * full hands, emptying them, as a `meal` trust event. What trust did, whether the partner's meeting is to break up, and
 * the scenes and signals the reply asks for, in order, for the caller to play and send.
 */
export function applyEffects(
  st: PeopleState, npc: NpcId, effects: readonly Effect[], day: number,
): { changes: TrustChange[]; breakMeeting: boolean; scenes: SceneId[]; signals: StorySignal[] } {
  const changes: TrustChange[] = [];
  const scenes: SceneId[] = [];
  const signals: StorySignal[] = [];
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
    } else if ('breakMeeting' in e) {
      breakMeeting = true;
    } else if ('scene' in e) {
      scenes.push(e.scene);
    } else if ('signal' in e) {
      signals.push(e.signal);
    }
  }
  return { changes, breakMeeting, scenes, signals };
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
  private last_: string | null = null;

  constructor(private readonly script: Script, ctx: TalkCtx, private readonly openedAt: number) {
    this.ctx = { ...ctx, flags: { ...ctx.flags } };
    const o = openTalk(script, this.ctx);
    this.shown = o?.kind === 'talk' ? o.view : null;
  }

  get view(): TalkView | null {
    return this.shown;
  }

  /** The partner's last word to the reply that ended the talk (Reply.last), or null. */
  get last(): string | null {
    return this.last_;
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
    const { view, effects, last } = chooseReply(this.script, this.shown, r.index, this.ctx);
    this.last_ = last ?? null;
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
/** Every act of the story (StoryState.act). */
const CHECK_ACTS = [1, 2, 3, 4] as const;

/**
 * Every condition in a script that decides what a talk opens and offers: its openers', silent line's and replies'.
 * With `everyday`, its everyday lines' too, which only choose the lead-in line.
 */
function conditions(s: Script, everyday = true): Cond[] {
  const out: Cond[] = s.openers.map((o) => o.when);
  if (s.silent) out.push(s.silent.when);
  if (everyday) for (const l of s.everyday) if (l.when) out.push(l.when);
  for (const n of Object.values(s.nodes)) for (const r of n.replies) if (r.when) out.push(r.when);
  return out;
}

/**
 * What a field of Cond reads: the story's flags or the player's hands (which a talk changes, by its replies' effects),
 * or one of what a talk leaves as it is: the trust, the day, the phase, the act, a meeting, a duty, or an extra
 * (the rescue, the stores, the place: extrasFor's). checkScript splits a condition by it and walks each axis by it.
 */
export type CondReads = 'flags' | 'hands' | 'trust' | 'day' | 'phase' | 'act' | 'meeting' | 'duty' | 'extra';

/** What each field of Cond reads, every field named: a new field does not compile until it says what it reads. */
export const COND_READS = {
  trust: 'trust', act: 'act', days: 'day', phase: 'phase',
  flag: 'flags', notFlag: 'flags', since: 'flags', within: 'flags', allFlags: 'flags', noFlags: 'flags',
  carrying: 'hands', meeting: 'meeting', dutyToday: 'duty', rescue: 'extra', stores: 'extra', at: 'extra',
} satisfies Record<keyof Cond, CondReads>;

/** The fields of Cond that read `R`. */
type Reading<R extends CondReads> = { [K in keyof Cond]-?: (typeof COND_READS)[K] extends R ? K : never }[keyof Cond];
/** The fields of Cond that read the flags. */
type FlagField = Reading<'flags'>;
/** The flags each of those fields names: every one, so a new flag field does not compile until it gives its names. */
const FLAG_NAMES: { [K in FlagField]: (v: NonNullable<Cond[K]>) => readonly string[] } = {
  flag: (f) => [f], notFlag: (f) => [f], since: (s) => [s.flag], within: (w) => [w.flag], allFlags: (fs) => fs, noFlags: (fs) => fs,
};
const FLAG_FIELDS = Object.keys(FLAG_NAMES) as FlagField[];

/** The flags a condition reads. */
const flagsRead = (c: Cond): string[] =>
  FLAG_FIELDS.flatMap((k) => (c[k] === undefined ? [] : FLAG_NAMES[k](c[k] as never)));

/** The fields of `c` that read `reads`, alone; null when it has none. */
function readOf(c: Cond, reads: CondReads): Cond | null {
  let out: Record<string, unknown> | null = null;
  for (const k of Object.keys(c) as (keyof Cond)[]) if (c[k] !== undefined && COND_READS[k] === reads) (out ??= {})[k] = c[k];
  return out as Cond | null;
}
/** Whether any of `conds` reads `reads`. */
const anyReads = (conds: readonly Cond[], reads: CondReads): boolean => conds.some((c) => readOf(c, reads) !== null);

/** Every flag a script names, in its conditions and its replies' effects, sorted. */
export function flagsNamed(s: Script): string[] {
  const names = new Set<string>();
  for (const c of conditions(s)) for (const f of flagsRead(c)) names.add(f);
  for (const n of Object.values(s.nodes)) for (const r of n.replies) for (const e of r.effects ?? []) if ('flag' in e) names.add(e.flag);
  return [...names].sort();
}

/**
 * A condition in three parts, which hold together exactly when it does (holds asks every field alone): what reads the
 * flags, what reads the hands, and the rest (`fixed`), which nothing in a talk changes. COND_READS sorts every field.
 */
function partsOf(c: Cond): { fixed: Cond; flags: Cond; hands: Cond } {
  const parts: Record<'fixed' | 'flags' | 'hands', Record<string, unknown>> = { fixed: {}, flags: {}, hands: {} };
  for (const k of Object.keys(c) as (keyof Cond)[]) {
    const reads = COND_READS[k];
    parts[reads === 'flags' || reads === 'hands' ? reads : 'fixed'][k] = c[k];
  }
  return parts as { fixed: Cond; flags: Cond; hands: Cond };
}

/** The conditions on the replies of every node a talk at `node` can reach, by any of its replies. */
function scopeOf(s: Script, node: string): Cond[] {
  const out: Cond[] = [];
  const reached = new Set<string>();
  const queue = [node];
  while (queue.length > 0) {
    const id = queue.pop()!;
    if (reached.has(id) || !isNode(s, id)) continue;
    reached.add(id);
    for (const r of s.nodes[id].replies) {
      if (r.when) out.push(r.when);
      if (r.next !== 'end') queue.push(r.next);
    }
  }
  return out;
}

/**
 * The ages (days since it was set) the walk gives `flag` when it starts set: the day before, and one more for each
 * other way the script's `since` and `within` conditions on it read, so a flag old enough to turn a `within` off or a
 * `since` on is walked too (an age of 0 is set today).
 */
function agesFor(flag: string, conds: readonly Cond[]): number[] {
  const tests: ((age: number) => boolean)[] = [];
  const edges = new Set([1, 0]);
  for (const c of conds) {
    if (c.since?.flag === flag) {
      const d = c.since.days;
      tests.push((age) => age >= d);
      for (const e of [d - 1, d]) edges.add(e);
    }
    if (c.within?.flag === flag) {
      const d = c.within.days;
      tests.push((age) => age <= d);
      for (const e of [d, d + 1]) edges.add(e);
    }
  }
  const ages: number[] = [];
  const readings = new Set<string>();
  for (const age of edges) {
    if (!Number.isInteger(age) || age < 0) continue;
    const reading = tests.map((t) => (t(age) ? 1 : 0)).join('');
    if (readings.has(reading)) continue;
    readings.add(reading);
    ages.push(age);
  }
  return ages;
}

/**
 * The days the walk opens a talk on: CHECK_DAYS, and either side of every end of a `days` range in the script's
 * openers, silent line and replies, so a range between the sampled days is opened too.
 */
function daysFor(conds: readonly Cond[]): number[] {
  if (!conds.some((c) => c.days)) return CHECK_DAYS.slice(0, 1); // no range to read: every day walks alike
  const days = new Set(CHECK_DAYS);
  for (const c of conds) {
    if (!c.days) continue;
    const [a, b] = c.days;
    for (const d of [a - 1, a, b, b + 1]) if (Number.isInteger(d) && d >= 1) days.add(d);
  }
  return [...days].sort((x, y) => x - y);
}

/** The rescue's four outcomes, as the walk tries them for a script that reads them. */
const CHECK_RESCUES: readonly RescueOutcome[] = ['none', 'home', 'lost', 'left'];
/** A name as long as one can be (CONFIG.NAME.max letters), for measuring a line or reply that says `{name}` (P4-PF18). */
const LONGEST_NAME = 'N'.repeat(CONFIG.NAME.max);
/** The personal story's chain: `story.<id>.N`, N the step. */
const STORY_CHAIN = /^(story\.[a-z0-9]+)\.(\d+)$/;

/**
 * Where a flag stands in a chain the story sets in order: `story.<id>.N` by its step, or `m.<id>` by its place in
 * MISSION_IDS. Null for any other flag.
 */
function chainOf(flag: string): { key: string; order: number } | null {
  const step = STORY_CHAIN.exec(flag);
  if (step) return { key: step[1], order: Number(step[2]) };
  const mission = flag.startsWith('m.') ? MISSION_IDS.indexOf(flag.slice(2) as MissionId) : -1;
  return mission >= 0 ? { key: 'm', order: mission } : null;
}

/** One state of a flag the walk varies: each flag then set, with its age (days since it was set). */
type FlagState = Record<string, number>;

/**
 * What the walk varies for the flags `names`: each flag alone (not set, or set at each of its ages, agesFor), and each
 * chain (chainOf) as one, which is never set out of order: not set, or its first flags set together, up to each one in
 * turn, at each age any of them reads another way. So a chain is one flag to the walk, and to the flag count.
 */
function flagVariables(names: readonly string[], conds: readonly Cond[]): FlagState[][] {
  const out: FlagState[][] = [];
  const chains = new Map<string, { flag: string; order: number }[]>();
  for (const flag of names) {
    const c = chainOf(flag);
    if (c) chains.set(c.key, [...(chains.get(c.key) ?? []), { flag, order: c.order }]);
    else out.push([{}, ...agesFor(flag, conds).map((age) => ({ [flag]: age }))]);
  }
  for (const list of chains.values()) {
    list.sort((a, b) => a.order - b.order);
    const states: FlagState[] = [{}];
    for (let n = 1; n <= list.length; n++) {
      const set = list.slice(0, n).map((c) => c.flag);
      for (const age of new Set(set.flatMap((f) => agesFor(f, conds)))) states.push(Object.fromEntries(set.map((f) => [f, age])));
    }
    out.push(states);
  }
  return out;
}

/** What else the walk varies, for the conditions a script has: the rescue's outcome, the stores and the partner's place. */
type Extra = { rescue: RescueOutcome; stores: Stores; at: PlaceId | undefined };
/** The extras COND_READS names are Extra's, each way: a field it calls an extra does not compile until it is walked. */
const EXTRAS_WALKED: [Reading<'extra'>, keyof Extra] extends [keyof Extra, Reading<'extra'>] ? true : never = true;
void EXTRAS_WALKED;

/**
 * What else the walk tries, kept small because every one multiplies the rest of the walk. The defaults first: the
 * rescue 'none', every store empty, the partner nowhere. Then each new axis alone against the defaults of the others
 * (the rescue's other outcomes; the stores as each `stores` condition asks, alone, and all of them together at the
 * largest amounts; the partner at each place `at` names), then every pair of different axes and then the one triple of
 * them, each axis at one of its non-default states. Three axes is every axis there is, so every combination of
 * non-default states is walked. What is not: two `stores` conditions held at once without a third, apart from all of
 * them together. An axis no condition reads has only its default, and stores asked for twice are tried once.
 */
function extrasFor(conds: readonly Cond[]): Extra[] {
  const none = { seeds: 0, crops: 0, meals: 0, logs: 0, resin: 0, herbs: 0, cloth: 0 };
  // The same `stores` asked twice (Ewan's opener and his reply) is one way to stock the base, walked once.
  const asked = [...new Map(conds.flatMap((c) => (c.stores ? [{ ...none, ...c.stores }] : [])).map((st) => [keyOf(st), st])).values()];
  const all = asked.reduce<Stores>((m, st) => Object.fromEntries(Object.entries(m).map(([k, n]) => [k, Math.max(n, st[k as keyof Stores])])) as unknown as Stores, none);
  const rescues = conds.some((c) => c.rescue) ? CHECK_RESCUES.slice(1) : [];
  const storeSets = asked.length > 1 && !asked.some((st) => keyOf(st) === keyOf(all)) ? [...asked, all] : asked;
  const places = [...new Set(conds.flatMap((c) => c.at ?? []))];
  const alone: Partial<Extra>[] = [
    ...rescues.map((rescue) => ({ rescue })),
    ...storeSets.map((stores) => ({ stores })),
    ...places.map((at) => ({ at })),
  ];
  const axis = (x: Partial<Extra>): string => Object.keys(x)[0];
  const out: Partial<Extra>[] = [{}, ...alone];
  alone.forEach((x, i) => {
    for (const [j, y] of alone.entries()) {
      if (j <= i || axis(x) === axis(y)) continue;
      out.push({ ...x, ...y });
      for (const z of alone.slice(j + 1)) if (axis(z) !== axis(x) && axis(z) !== axis(y)) out.push({ ...x, ...y, ...z });
    }
  });
  return out.map((x) => ({ rescue: 'none', stores: none, at: undefined, ...x }));
}

/** A context, as a fault names it: a flag set before yesterday says how long ago. */
function describe(c: TalkCtx): string {
  const flags = Object.keys(c.flags).sort().map((f) => {
    const age = c.day - c.flags[f];
    return age > 1 ? `${f} (${age} days ago)` : f;
  }).join(' ') || 'none';
  const parts = [`trust ${c.trust}`, `day ${c.day}`, c.phase, `flags ${flags}`, c.carrying === 'meal' ? 'carrying a meal' : 'empty hands'];
  if (c.act !== 1) parts.push(`act ${c.act}`);
  if (c.meeting) parts.push('in a meeting');
  if (c.dutyToday) parts.push('a duty today');
  if (c.rescue !== 'none') parts.push(`rescue ${c.rescue}`);
  const stores = (Object.entries(c.stores) as [string, number][]).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`);
  if (stores.length > 0) parts.push(`stores ${stores.join(' ')}`);
  if (c.at !== undefined) parts.push(`at ${c.at}`);
  return parts.join(', ');
}

const clip = (text: string): string => `"${text.slice(0, 40)}…"`;

/**
 * A script's faults, one message each, or [] for a sound one.
 *
 * First what can be read off the page: an opener or a reply leading to no node; an empty line or reply; a line over 200
 * characters or a reply over 80, measured with a longest name in place of `{name}`; a storyTopics step (2, 3, 4)
 * missing or repeated; a flag name setFlag would refuse; more than TALK_LIMITS.flags (9) flags named. A chain
 * (`story.<id>.N`, or the `m.<id>` missions) counts as one flag, and `allFlags` and `noFlags` names count too.
 *
 * Then, unless there are too many flags, a walk under every combination of: trust 0, 25, 50 and 75; days 1, 2, 4, 6, 9,
 * 18 and 34, and either side of each end of the script's own day ranges (daysFor); the four phases; every subset of the
 * flags the script names, each set flag dated the day before (a chain is set only in order), and a flag a `since` or
 * `within` asks about also at each age that reads it another way (agesFor); empty hands or a meal; each of the four
 * acts; and a meeting and a duty today where the script names them. On top of those, where the script reads them, the
 * rescue's outcomes, the stores and the partner's place are tried one axis at a time, in pairs and all three together
 * (extrasFor), not every combination of their states, since each would multiply the whole walk.
 *
 * Each walk opens the talk as openTalk would (only the opener that wins: one it hides is never shown) and follows every
 * reply on show, its effects applied as a session applies them, to every node it can reach. Faults: no opener and no
 * silent line holds; a node shows fewer than 2 or more than 4 replies; a node from which no path reaches 'end'. A
 * walk's fault names the first combination it was found in. A combination that would walk exactly as an earlier one
 * did (the same opener wins, and everything its replies can read reads alike) is not walked again: it could find
 * nothing new, so the faults and their messages are the same as walking it.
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
      else if (withName(text, LONGEST_NAME).length > TALK_LIMITS.line) fault(`long ${where} ${text}`, `a line over ${TALK_LIMITS.line} characters in ${where}: ${clip(text)}`);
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
      else if (withName(r.text, LONGEST_NAME).length > TALK_LIMITS.reply) fault(`long reply ${id} ${r.text}`, `a reply over ${TALK_LIMITS.reply} characters in ${where}: ${clip(r.text)}`);
      if (r.next !== 'end' && !isNode(s, r.next)) fault(`next ${id} ${i}`, `${where} reply ${i} leads to "${r.next}", which is no node`);
    });
  }
  lines(s.everyday.map((l) => l.text), 'the everyday lines');
  if (s.silent) lines(s.silent.lines, 'the silent lines');
  if (s.caught) lines(s.caught, 'the caught lines');
  if (s.again !== undefined) lines([s.again], 'the second first meeting');
  for (const step of [2, 3, 4]) {
    const n = s.storyTopics.filter((t) => t.step === step).length;
    if (n === 0) fault(`step ${step}`, `storyTopics: step ${step} is missing`);
    if (n > 1) fault(`step ${step}`, `storyTopics: step ${step} is repeated`);
  }
  const names = flagsNamed(s);
  for (const f of names) if (!isFlagName(f)) fault(`name ${f}`, `not a flag name: ${JSON.stringify(f)}`);
  const deciding = conditions(s, false);
  const variables = flagVariables(names, deciding);
  if (variables.length > TALK_LIMITS.flags) {
    fault('flags', `${variables.length} flags, more than ${TALK_LIMITS.flags}: ${names.join(' ')}`);
    return faults;
  }

  const conds = conditions(s);
  const both = (reads: CondReads): boolean[] => (anyReads(conds, reads) ? [false, true] : [false]);
  const meetings = both('meeting'), duties = both('duty');
  const hands = anyReads(deciding, 'hands') ? CHECK_CARRY : CHECK_CARRY.slice(0, 1);
  const extras = extrasFor(conds);
  const blank: TalkCtx = { npc: s.npc, trust: 0, day: 0, act: 1, phase: 'day', flags: {}, carrying: null, meeting: false, dutyToday: false, name: null, ...extras[0] };
  /**
   * The values in `values` that some condition, through its fields that read `reads` (COND_READS), reads unlike every
   * value before them (`put` sets one in a context). Two values every condition reads alike walk alike, and the first
   * is walked first, so only it is kept: an axis no condition reads keeps its first value alone.
   */
  const telling = <T>(values: readonly T[], reads: 'trust' | 'day' | 'phase' | 'act', put: (v: T) => Partial<TalkCtx>): T[] => {
    const readers = deciding.flatMap((c) => readOf(c, reads) ?? []);
    const readings = new Set<string>();
    return values.filter((v) => {
      const c = { ...blank, ...put(v) };
      const reading = readers.map((r) => (holds(r, c) ? 1 : 0)).join('');
      if (readings.has(reading)) return false;
      readings.add(reading);
      return true;
    });
  };
  const trusts = telling(CHECK_TRUST, 'trust', (trust) => ({ trust }));
  const days = telling(daysFor(deciding), 'day', (day) => ({ day }));
  const phases = telling(CHECK_PHASES, 'phase', (phase) => ({ phase }));
  const acts = telling(CHECK_ACTS, 'act', (act) => ({ act }));
  // Each variable's states, counted through like digits, the first fastest.
  const combos = variables.reduce((n, v) => n * v.length, 1);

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

  // The memo. Once an opener wins, a walk reads nothing but the conditions on the replies its node can lead to (its
  // scope), and a talk changes only the flags (setting each today) and the hands. So a walk is decided by the opener
  // that wins, how each condition in its scope reads with the flags and hands set aside, the ages of the flags the scope
  // names, and the hands if the scope reads them. A start that agrees with an earlier one on all of these shows the
  // same replies at the same nodes and can find no fault the earlier walk did not: it is skipped, and every fault keeps
  // the message the full walk gave it.
  const silent = s.silent && s.silent.lines.length > 0 ? partsOf(s.silent.when) : null;
  const openers = s.openers.map((o) => {
    const scope = isNode(s, o.node) ? scopeOf(s, o.node) : null; // null: a walk from it stops before any node
    return {
      when: partsOf(o.when),
      walks: scope !== null,
      fixed: (scope ?? []).map((c) => partsOf(c).fixed),
      flags: [...new Set((scope ?? []).flatMap(flagsRead))],
      readsHands: anyReads(scope ?? [], 'hands'),
      /** Each way the scope's fixed parts read, and each way its flags' ages stand, by number. */
      readings: new Map<string, number>(),
      ageSets: new Map<string, number>(),
      walked: new Set<number>(),
    };
  });
  const idOf = (ids: Map<string, number>, key: string): number => {
    let id = ids.get(key);
    if (id === undefined) ids.set(key, (id = ids.size));
    return id;
  };
  // The hands each opener (and the silent line) holds with.
  const handsHold = hands.map((carrying) => {
    const c = { ...blank, carrying };
    return { silent: !silent || holds(silent.hands, c), opens: openers.map((o) => holds(o.when.hands, c)) };
  });
  /** A combination of the flags, as the ages it sets them to, and how the openers read them (the same on any day). */
  type FlagReading = { ages: Record<string, number>; silent: boolean; opens: boolean[]; ageSet: number[] };
  const flagReadings: FlagReading[] = [];
  const flagReading = (combo: number): FlagReading => {
    const ages: Record<string, number> = {};
    let rest = combo;
    for (const states of variables) {
      Object.assign(ages, states[rest % states.length]);
      rest = Math.floor(rest / states.length);
    }
    // On day 0 a flag set `age` days ago is dated -age.
    const c = { ...blank, flags: Object.fromEntries(Object.entries(ages).map(([f, age]) => [f, -age])) };
    return { ages, silent: !silent || holds(silent.flags, c), opens: openers.map((o) => holds(o.when.flags, c)), ageSet: openers.map(() => -1) };
  };
  /** How the fixed parts read at one start's trust, day, phase, meeting, duty, act and extra. */
  type FixedReading = { ctx: TalkCtx; silent: boolean; opens: boolean[]; reading: number[] };
  const fixedReading = (c: TalkCtx): FixedReading =>
    ({ ctx: c, silent: !silent || holds(silent.fixed, c), opens: openers.map((o) => holds(o.when.fixed, c)), reading: openers.map(() => -1) });

  for (const trust of trusts) {
    for (const day of days) {
      for (const phase of phases) {
        const fixedReadings: FixedReading[] = [];
        for (let combo = 0; combo < combos; combo++) {
          const fl = (flagReadings[combo] ??= flagReading(combo));
          let flags: Record<string, number> | null = null;
          for (const [h, carrying] of hands.entries()) {
            for (const [m, meeting] of meetings.entries()) {
              for (const [u, dutyToday] of duties.entries()) {
                for (const [a, act] of acts.entries()) {
                  for (const [x, extra] of extras.entries()) {
                    const slot = ((m * duties.length + u) * acts.length + a) * extras.length + x;
                    const fx = (fixedReadings[slot] ??= fixedReading({ ...blank, trust, day, act, phase, meeting, dutyToday, ...extra }));
                    if (silent && fx.silent && fl.silent && handsHold[h].silent) continue; // a silent line: nothing to walk
                    const k = openers.findIndex((_, i) => fx.opens[i] && fl.opens[i] && handsHold[h].opens[i]);
                    const o = openers[k];
                    if (o && !o.walks) continue;
                    if (o) {
                      if (fx.reading[k] < 0) fx.reading[k] = idOf(o.readings, o.fixed.map((c) => (holds(c, fx.ctx) ? 1 : 0)).join(''));
                      if (fl.ageSet[k] < 0) fl.ageSet[k] = idOf(o.ageSets, o.flags.map((f) => fl.ages[f] ?? '-').join(' '));
                      const key = (fx.reading[k] * combos + fl.ageSet[k]) * hands.length + (o.readsHands ? h : 0);
                      if (o.walked.has(key)) continue;
                      o.walked.add(key);
                    } else if (found.has('none')) continue;
                    flags ??= Object.fromEntries(Object.entries(fl.ages).map(([f, age]) => [f, day - age]));
                    walk({ npc: s.npc, trust, day, act, phase, flags, carrying, meeting, dutyToday, name: null, ...extra });
                  }
                }
              }
            }
          }
        }
      }
    }
  }
  return faults;
}

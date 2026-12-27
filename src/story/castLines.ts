import { listOf, tr } from '../core/i18n';
import type { Phase } from '../core/clock';
import type { NpcId } from '../people/cast';
import { zoneLetter } from '../people/runnerTypes';
import { ROSTER_START, type RosterSave } from '../people/roster';
import { NOTHING_NEW, type TalkView } from '../people/talk';
import { LUNCH_START, countKind, interactionsOn, todayEvents, type DevSave, type LogKind } from './devlog';
import { fill } from './patches';
import { learnedFlag, type NameSource } from './huskNames';
import { S10 } from './script/s10';
import { S9, plainLine } from './script/s9';
import { devNote, nextTodo, todoText } from './todos';

// People's beta lines (beta spec §7.8, S9): the line a talk opens with, ahead of the person's own; Tove's copy rule;
// the "Don't move tonight." option; the unnamed character's talk. The lines that answer a question asked or an act
// seen (the gloves, the chain, the tape, the glass, the camp, the trees, Bram) are the stages that build those things;
// Kit's chalk lines are the climb's, said at the wall (beats/climb). Kit's "Bell!" is the bell beat's (beats/bell). Pure.

export interface LeadCtx {
  id: NpcId;
  day: number;
  /** Cycle seconds now (ctOf): 0 at 06:00. */
  ct: number;
  phase: Phase;
  /** Their trust, as the talk opens. */
  trust: number;
  dev: DevSave;
  roster: RosterSave;
  flags: Readonly<Record<string, number>>;
  /** No Response's restarts ("Get up." on the TODO). */
  idles: number;
  /** The zone tonight's build moves ("zone C"), for Dace; null when none is known. */
  zone: string | null;
}

/** Tonight's moving zones as Dace says them (`zone C`, `zones B and D`), when the next night is `day`'s; else null. */
export function zonesTonight(next: { night: number; zones: readonly number[] } | null, day: number): string | null {
  if (!next || next.night !== day || next.zones.length === 0) return null;
  const l = next.zones.map(zoneLetter);
  return tr(l.length === 1 ? `zone ${l[0]}` : `zones ${listOf(l)}`);
}

/** Rook warns below this trust. */
export const TRUST_LOW = 30;
/** "Don't move tonight." is on offer from this trust. */
export const STRIKE_TRUST = 70;
/** The flag a "Don't move tonight." sets: `strike.<id>`, the day. */
export const strikeFlag = (id: NpcId): string => `strike.${id}`;

/** Tove's copy kinds (§7.8), in the order a tie goes, and the log kinds each counts. */
export const COPY_KINDS: readonly { id: 'climb' | 'doors' | 'sunset' | 'talk'; kinds: readonly LogKind[] }[] = Object.freeze([
  { id: 'climb', kinds: ['wall'] },
  { id: 'doors', kinds: ['breakdoor'] },
  { id: 'sunset', kinds: ['sunset'] },
  { id: 'talk', kinds: ['talk'] },
]);

/** A TODO line as Rook reads it: its parenthesis and full stop dropped (a Chinese line's too), its first letter lower case. */
export function spokenTodo(text: string): string {
  const t = text.replace(/\s*(?:\([^)]*\)|（[^）]*）)\s*$/, '').replace(/[.。]$/, '').trim();
  return t.charAt(0).toLowerCase() + t.slice(1);
}

/** What Tove copies today: yesterday's most frequent kind of act, or null with none of them (§7.8). */
export function toveCopy(d: DevSave, day: number): (typeof COPY_KINDS)[number]['id'] | null {
  const ev = todayEvents(d, day - 1);
  let best: (typeof COPY_KINDS)[number]['id'] | null = null, most = 0;
  for (const c of COPY_KINDS) {
    const n = c.kinds.reduce((s, k) => s + countKind(ev, k), 0);
    if (n > most) [best, most] = [c.id, n];
  }
  return best;
}

/** Whether an unnamed character came to the roster this morning. */
const unnamedCame = (r: RosterSave, day: number): boolean => r.slots.some((s) => s.who === 'unnamed' && s.since === day);
/** Whether the player was caught (a chase that ended badly) since yesterday's start. */
const chasedSince = (d: DevSave, day: number): boolean => countKind(todayEvents(d, day - 1), 'caught') + countKind(todayEvents(d, day), 'caught') > 0;

/** The S9 line a talk with `c.id` opens with, ahead of their own; null for none. */
export function leadLine(c: LeadCtx): string | null {
  const first = interactionsOn(c.dev, c.id, c.day) === 0; // the talk opening now is logged after it
  const morning = c.phase === 'day' && c.ct < LUNCH_START;
  switch (c.id) {
    case 'rook': {
      if (c.trust < TRUST_LOW) return S9['rook.trustlow'];
      // Day 1 starts at 12:00, 30 minutes before lunch: his first talk that day is the morning's all day (§16.3; beta 15a).
      if (!first || !(morning || (c.day === 1 && c.phase === 'day'))) return null;
      if (unnamedCame(c.roster, c.day)) return S9['rook.unnamed'];
      if (devNote(c.dev, c.day) !== null) return S9['rook.todo_none'];
      const todo = nextTodo(c.dev, c.day, c.idles);
      // Day 1's list is three names, his first among them: not for him to read out.
      return todo === null || todo === todoText('todo.1.a') ? null : fill(tr(S9['rook.todo']), { todo: spokenTodo(tr(todo)) }); // translated here: the TODO is reworded
    }
    case 'mara':
      return first && chasedSince(c.dev, c.day) ? S9['mara.patch'] : null;
    case 'pell':
      return first && morning ? S9['pell.map'] : null;
    case 'tamsin':
      return S9['tamsin.tea'];
    case 'dace':
      return c.phase === 'dusk' && c.zone !== null ? fill(tr(S9['dace.build']), { zone: tr(c.zone) }) : null;
    case 'tove': {
      if (!Object.hasOwn(c.flags, 'met.tove')) return S9['tove.arrive'];
      const copy = first ? toveCopy(c.dev, c.day) : null;
      return copy === null ? null : S9[`tove.copy.${copy}`];
    }
    default:
      return null;
  }
}

/** Whether "Don't move tonight." is on offer to `id`: one of the ten, trust 70+, before dusk, not asked today. */
export function strikeOffered(id: NpcId, trust: number, phase: Phase, flags: Readonly<Record<string, number>>, day: number): boolean {
  return ROSTER_START.includes(id) && trust >= STRIKE_TRUST && phase === 'day' && flags[strikeFlag(id)] !== day;
}

/** Their answer to it: Rook's own, everyone else's (added by cast). */
export const strikeAnswer = (id: NpcId): string => (id === 'rook' ? S9['rook.strike'] : S9['any.strike_ok']);

/** The node id of the beta's own views, so a pick on them is the beta's (castPick). */
export const STRIKE_NODE = 'cast.strike';
export const UNNAMED_NODE = 'cast.unnamed';
/** The node of a name option's answer (beta 15a). */
export const NAME_NODE = 'cast.name';

/** A reply of the beta's own views that ends the talk (castPick). */
export const END_INDEX = -2;

/** The unnamed character's whole talk: "(unwritten)", and the one reply that ends it. */
export function unnamedTalk(id: NpcId): TalkView {
  return { npc: id, node: UNNAMED_NODE, lines: [S9['unnamed.any']], replies: [{ text: S9['unnamed.leave'], index: END_INDEX }] };
}

/** A name a talk teaches (§8.5): the option you say, the name source, and their answer. */
export interface NameOption {
  text: string;
  source: NameSource;
  answer: string;
}

/**
 * The name `id`'s talk offers while it is not learned (§8.5, beta 15a), or null: Fen's sleep line said to Tamsin (S10,
 * heard by her bed: offered once you have been down in `_cut/`), and Dace's tape (S9 dace.tape_ask).
 */
export function nameOption(id: NpcId, flags: Readonly<Record<string, number>>, dev: Pick<DevSave, 'log'>): NameOption | null {
  const unlearned = (o: 'fen' | 'wren'): boolean => !Object.hasOwn(flags, learnedFlag(o));
  if (id === 'tamsin' && unlearned('fen') && dev.log.some((e) => e.kind === 'cutdown')) {
    return { text: S10.fen.sleep[0]!, source: 'fen.tamsin', answer: S9['tamsin.fen'] };
  }
  if (id === 'dace' && unlearned('wren')) return { text: S9['dace.tape_ask'], source: 'wren.tape', answer: S9['dace.tape'] };
  return null;
}

/** The name option's index (after the strike's -1 and the end's END_INDEX): the session never sees it either. */
const NAME_INDEX = -3;
/** A question's index (S9's question lines, story/askLines; beta 15d). */
const ASK_INDEX = -4;
/** The node of a question's answer. */
export const ASK_NODE = 'cast.ask';

/**
 * A talk's opening as the beta shows it: the lead line ahead of the person's own (pause marks dropped), and the
 * strike option, then a name option (`name`'s text: nameOption), then a question (`ask`'s text: askOption, beta 15d),
 * after their replies while the node holds fewer than four (TALK_LIMITS.maxReplies). Their indexes are -1, -3 and -4: the
 * session never sees them (castPick takes them first).
 */
export function decorateOpening(view: TalkView, lead: string | null, strike: boolean, name: string | null = null, ask: string | null = null): TalkView {
  const lines = lead === null ? view.lines : [plainLine(lead), ...view.lines.filter((l) => l !== NOTHING_NEW)];
  let replies = strike && view.replies.length < 4 ? [...view.replies, { text: S9['any.strike_opt'], index: -1 }] : view.replies;
  if (name !== null && replies.length < 4) replies = [...replies, { text: name, index: NAME_INDEX }];
  if (ask !== null && replies.length < 4) replies = [...replies, { text: ask, index: ASK_INDEX }];
  return lines === view.lines && replies === view.replies ? view : { ...view, lines, replies };
}

/** Whether reply `shown` of `view` is the name option (castPick). */
export const isNamePick = (view: TalkView, shown: number): boolean => view.replies[shown]?.index === NAME_INDEX;

/** A name option's answer: their line, and one reply that ends the talk. */
export function nameView(id: NpcId, answer: string): TalkView {
  return { npc: id, node: NAME_NODE, lines: [plainLine(answer)], replies: [{ text: S9['unnamed.leave'], index: END_INDEX }] };
}

/** Whether reply `shown` of `view` is the question (castPick). */
export const isAskPick = (view: TalkView, shown: number): boolean => view.replies[shown]?.index === ASK_INDEX;

/** A question's answer: their line, and one reply that ends the talk. */
export function askView(id: NpcId, answer: string): TalkView {
  return { npc: id, node: ASK_NODE, lines: [plainLine(answer)], replies: [{ text: S9['unnamed.leave'], index: END_INDEX }] };
}

/** Whether reply `shown` of `view` is the strike option (castPick). */
export const isStrikePick = (view: TalkView, shown: number): boolean => view.replies[shown]?.index === -1;

/** The answer's view: their line, and the one reply that ends the talk. */
export function strikeView(id: NpcId): TalkView {
  return { npc: id, node: STRIKE_NODE, lines: [strikeAnswer(id)], replies: [{ text: S9['any.strike_end'], index: END_INDEX }] };
}

/** Whether reply `shown` of `view` ends one of the beta's own talks. */
export const isEndPick = (view: TalkView, shown: number): boolean => view.replies[shown]?.index === END_INDEX;

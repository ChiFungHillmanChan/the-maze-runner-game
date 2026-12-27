import { markedCut } from './cast';
import { huskName } from './huskNames';
import { npcDef, type NpcId } from '../people/cast';
import { arrived } from '../people/lives';
import { isRemy, rosterOf, type RosterSave } from '../people/roster';
import type { PeopleSave } from '../people/state';
import type { DevSave } from './devlog';
import { canLeave, isTooSoon, pinnedMessages, slips, stageNow, type MessageSlip, type PinnedMessage } from './messages';
import { nightSixView, pickedChoice, questionUp, type NightSixView } from './nightSix';
import { fill, noteHeader } from './patches';
import { S17 } from './script/s17';
import { BOARD_LINES, BOARD_TABS } from './script/s18';
import { devNote, todayCards, type TodoCard } from './todos';

// The duty board (beta spec §5, §17): what its four paper tags show, as data for ui/dutyBoard. Today: the TODO cards
// with the dev's ticks, or the dev's note once they know, and the duty and Chart House lines; Patch notes: every slip,
// newest first; Roster: the ten cards in two rows of five, the waiting strip and the cut flow; Message: the five slips
// and the dev's replies. On night 6, once asked, the question card takes the board's place. Pure.

export const BOARD_TAB_IDS = ['today', 'notes', 'roster', 'message'] as const;
export type BoardTab = (typeof BOARD_TAB_IDS)[number];
/** Remy's name on the board (NPC_10's, as the plate and the ring write it). */
const REMY_NAME = huskName('you');

/** The day whose TODO is a cut on the roster. */
export const CUT_DAY = 6;

export interface RosterCard {
  slot: number;
  /** Who holds it: a person, the unnamed character's actor, or null for an empty pin. */
  id: NpcId | null;
  kind: 'person' | 'unnamed' | 'empty' | 'pending';
  /** The plate: a name, "Unnamed", or null for an empty pin. */
  name: string | null;
  /** Their duty, under the name; null for the unnamed and the empty. */
  job: string | null;
  /** The pink stamp of the last cut from this slot, or of tonight's from 18:00 (`CUT · day N`), or null. */
  stamp: string | null;
  /** Whether the card can be picked to cut now. */
  cuttable: boolean;
}

export interface NoteSlip {
  header: string;
  lines: { text: string; mine: boolean }[];
}

export interface DutyBoardView {
  tabs: { id: BoardTab; label: string }[];
  /** What the duty board says about today's duty (the Today tab's foot), and tonight's Chart House lines. */
  today: string | null;
  tonight: string | null;
  /** The paper scrap pinned at the Today tab's foot: S18 box.board, the box's code as the board gives it (wrong). */
  scrap: string | null;
  todo: { cards: (TodoCard & { head: string })[]; note: string | null };
  notes: NoteSlip[];
  roster: {
    cards: RosterCard[];
    /** The names on the "Waiting" strip (reserves). */
    reserves: string[];
    /** Someone back while the roster is full: their name, for the Cut… or Wait banner; null with none. */
    waiting: string | null;
    /** A cut may be made now: day 6 before its cut, or someone waiting. */
    canCut: boolean;
  };
  message: { slips: MessageSlip[]; risky?: MessageSlip['id'][]; canLeave: boolean; pinned: PinnedMessage[] };
  /** Night 6's question, while it is up; null otherwise. */
  question: NightSixView | null;
}

export interface BoardInput {
  dev: DevSave;
  people: PeopleSave;
  day: number;
  /** absOf seconds now. */
  now: number;
  today: string | null;
  tonight: string | null;
  /** No Response's restarts (the third puts "Get up." up). */
  idles?: number;
  /** The name a person goes by now (the unnamed character's actor: "Unnamed"). */
  nameOf(id: NpcId): string;
  remyBack?: boolean;
}

/** Whether a cut may be made on the board now. */
export function cutOpen(r: RosterSave, day: number): boolean {
  return r.waiting !== null || (day === CUT_DAY && !r.cuts.some((c) => c.how === 'board' && c.day === CUT_DAY));
}

/** The roster's ten cards. `marked`: whom tonight's build cuts, stamped already (story/cast markedCut). */
export function rosterCards(s: PeopleSave, day: number, nameOf: (id: NpcId) => string, marked: NpcId | null = null): RosterCard[] {
  const r = rosterOf(s), can = cutOpen(r, day);
  return r.slots.map((slot, i): RosterCard => {
    const stamp = slot.cut ? fill(BOARD_LINES.stamp, { day: slot.cut.day }) : null;
    if (slot.who === null) return { slot: i, id: null, kind: 'empty', name: null, job: null, stamp, cuttable: false };
    if (slot.who === 'unnamed') return { slot: i, id: null, kind: 'unnamed', name: BOARD_LINES.unnamed, job: null, stamp, cuttable: false };
    // Beta 15e: Remy (NPC_10) restored holds a slot by name; no duty, and never cut.
    if (isRemy(slot.who)) return { slot: i, id: null, kind: 'person', name: REMY_NAME, job: null, stamp: null, cuttable: false };
    const id = slot.who, here = arrived(s, id, day);
    return {
      slot: i, id, kind: here ? 'person' : 'pending', name: nameOf(id), job: npcDef(id).dutyLabel,
      stamp: id === marked ? fill(BOARD_LINES.stamp, { day }) : null, cuttable: can && here,
    };
  });
}

/**
 * Today's lines on the board painted in the yard (people/dutyBoard dutyBoardWords; beta spec §5): what tops the Today
 * tab on `day`. The dev's note once they know (devNote); else the top TODO card's lines, today's, or on a day with none
 * the latest card the tab still pins (one of the two days before) under its head; nothing with neither. The tab's
 * ticks are the dev's pen, not words, so they are not painted. Pure.
 */
export function paintedToday(dev: DevSave, day: number, idles = 0): string[] {
  const note = devNote(dev, day);
  if (note !== null) return [note];
  const card = todayCards(dev, day, 0, idles)[0];
  if (card === undefined) return [];
  const lines = card.lines.map((l) => l.text);
  return card.day === day ? lines : [fill(BOARD_LINES.todo, { day: card.day }), ...lines];
}

/**
 * The roster on the board painted in the yard (beta spec §5, §17.4): the ten slots as the Roster tab's cards name them,
 * one line each in slot order. A name, or "Unnamed"; a slot someone was cut from, or is cut from tonight (`marked`),
 * has its card's stamp in words ("CUT · day 6"); an empty or deleted slot is a blank line. Only a slot's holder and its cut decide a line (a holder
 * by name is never the unnamed character's actor, so their own name is the one the tab shows). Pure.
 */
export function paintedRoster(s: PeopleSave, day: number, marked: NpcId | null = null): string[] {
  return rosterCards(s, day, (id) => npcDef(id).name, marked).map((c) => [c.name, c.stamp].filter((t) => t !== null).join(', '));
}

/**
 * The old patch notes slip pinned on the board from day 1, under the dev's own (§16.4: "beside it an old patch notes
 * slip"; S17 patch.first_old): the nine cut before the test. Its header is the build before night 1's. Beta 15a.
 */
export const OLD_SLIP: Readonly<NoteSlip> = Object.freeze({
  header: noteHeader({ day: 0, build: 1 }),
  lines: [{ text: S17['patch.first_old'], mine: false }],
});

/** The board as it stands. */
export function dutyBoardView(i: BoardInput): DutyBoardView {
  const r = rosterOf(i.people);
  const picked = pickedChoice(i.people.story.flags) !== null;
  const note = devNote(i.dev, i.day);
  const stage = stageNow(i.dev), options = slips();
  const risky = options.filter(({ id }) => isTooSoon({ id, stage })).map(s => s.id);
  return {
    tabs: BOARD_TAB_IDS.map((id) => ({ id, label: BOARD_TABS[id] })),
    today: i.today,
    tonight: i.tonight,
    scrap: BOARD_LINES.box,
    todo: {
      cards: note === null ? todayCards(i.dev, i.day, i.now, i.idles ?? 0).map((c) => ({ ...c, head: fill(BOARD_LINES.todo, { day: c.day }) })) : [],
      note,
    },
    notes: [
      ...[...i.dev.notes].reverse().map((n) => ({ header: noteHeader(n), lines: n.lines.map((l) => ({ text: l.text, mine: l.mine })) })),
      { header: OLD_SLIP.header, lines: OLD_SLIP.lines.map((l) => ({ ...l })) },
    ],
    roster: {
      cards: rosterCards(i.people, i.day, i.nameOf, markedCut(i.dev, i.people, i.day, i.now)),
      reserves: r.reserves.map((w) => (isRemy(w) ? REMY_NAME : i.nameOf(w))),
      waiting: r.waiting === null ? null : isRemy(r.waiting) ? REMY_NAME : i.nameOf(r.waiting),
      canCut: cutOpen(r, i.day),
    },
    message: { slips: options, risky, canLeave: canLeave(i.dev, i.day), pinned: pinnedMessages(i.dev, i.now) },
    question: questionUp(i.dev, i.day, i.now, picked) ? nightSixView(r, { nameOf: i.nameOf, remyBack: i.remyBack }) : null,
  };
}

/** A board with nothing on it: before the first read, and for a test's UI. */
export const EMPTY_DUTY_BOARD: DutyBoardView = Object.freeze({
  tabs: BOARD_TAB_IDS.map((id) => ({ id, label: BOARD_TABS[id] })),
  today: null,
  tonight: null,
  scrap: null,
  todo: { cards: [], note: null },
  notes: [],
  roster: { cards: [], reserves: [], waiting: null, canCut: false },
  message: { slips: [], canLeave: false, pinned: [] },
  question: null,
}) as DutyBoardView;

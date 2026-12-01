import { BASE_PROPS } from '../core/baseLayout';
import { npcDef } from '../people/cast';
import type { StoryTarget } from './beat';
import { hasEnding, type EndingsBook } from './book';
import { mission, type MissionId, type MissionKind, type PinId } from './ids';
import { GRAPH, missionOutcome, type Flags, type MissionDef, type MissionGraph } from './missions';

// The view models of the mission board, the HUD pin and the Missions tab (spec 9.8): the contract with the owner's later
// UI pass. Pure: each reads the graph (missions.ts), the warnings and the endings book, and decides nothing on its own
// (spec 9.4's one source of truth).

/**
 * One card on the board or in the Missions tab: a mission's, a warning's (0 stars), or one of the people's view-only
 * cards (story/peopleCards: a story step or a daily ask, whose id is a PersonCardId).
 */
export interface MissionCard {
  id: string;
  kind: MissionKind;
  stars: number;
  title: string;
  /** What to do, in one plain line. */
  what: string;
  where: string;
  /** By when: a mission's own limit, or ANY_TIME with none (SP-11). Null only on a warning, which is a state. */
  when: string | null;
  /** Who gives it, by name. */
  who: string | null;
  reward: string | null;
  /** A BASE_PROPS id a direction marker can point at. */
  at: string | null;
}

/** A warning as src/story/warnings.ts gives it: a state, not a mission, so it brings its own text. */
export interface WarningCardInput {
  id: string;
  title: string;
  what: string;
  where: string;
  at: string | null;
}

export interface BoardInput {
  flags: Flags;
  day: number;
  book: EndingsBook;
  warnings: readonly WarningCardInput[];
  /**
   * The people's view-only cards (story/peopleCards; spec 9.6, SP-6): each person's next story step, then the daily
   * asks. Request cards like the graph's, and after them. None when left out.
   */
  people?: readonly MissionCard[];
  /** The mission or the person's card the player pinned, or null. */
  pin: PinId | null;
  /** The Today card's line, passed through. */
  today: string | null;
  /** Tonight's forecast line, passed through. */
  tonight: string | null;
}

export interface MissionBoardView {
  warnings: readonly MissionCard[];
  /** The one main mission the board shows: the first open one in graph order. */
  main: MissionCard | null;
  /**
   * The request cards the board shows, REQUESTS_SHOWN at most in all (spec 9.6): the open requests and memory missions
   * in graph order first, then the people's cards (SP-6).
   */
  requests: readonly MissionCard[];
  /**
   * Every open card the board leaves off, for the Missions tab: the main missions past the first, then the requests
   * past the third (SP-1), the people's among them. Spec 9.6 caps the board's request cards, and nothing open drops
   * out of the journal.
   */
  more: readonly MissionCard[];
  today: string | null;
  tonight: string | null;
  /** The pin while its card is open, on the board or left off it, else the main card's id. */
  pinned: PinId | null;
}

/** How many requests the board shows; the rest are listed in the Missions tab (`more`). */
export const REQUESTS_SHOWN = 3;

/** What a card says for a mission with no time limit: the spec's anti-goal wants every card to say by when. */
export const ANY_TIME = 'Any time';

/**
 * A mission's card. Its line adds the mission's book hint once that ending is in `book` (Wren's after ending 15), and a
 * mission with no time limit says ANY_TIME.
 */
export function missionCard(def: MissionDef, book: EndingsBook = {}): MissionCard {
  const hint = def.bookHint;
  return {
    id: def.id,
    kind: def.kind,
    stars: def.stars,
    title: def.title,
    what: hint && hasEnding(book, hint.ending) ? `${def.objective} ${hint.text}` : def.objective,
    where: def.where.label,
    when: def.when ?? ANY_TIME,
    who: def.who === undefined ? null : npcDef(def.who).name,
    reward: def.reward ?? null,
    at: def.where.at ?? null,
  };
}

const warningCard = (w: WarningCardInput): MissionCard => ({
  id: w.id, kind: 'warning', stars: 0, title: w.title, what: w.what, where: w.where, when: null, who: null, reward: null, at: w.at,
});

/** The cards a pin can be on: the main mission, the requests, and every open card left off. Never a warning (Decision 6). */
const pinnable = (v: MissionBoardView): MissionCard[] => [...(v.main ? [v.main] : []), ...v.more, ...v.requests];

/**
 * The mission board: warnings, then the one main mission, then up to three requests (spec 9.8): the graph's requests and
 * memory missions first, then the people's cards. The open ones it has no card for go to `more`, so each can still be
 * read and pinned in the Missions tab.
 */
export function missionBoard(i: BoardInput, graph: MissionGraph = GRAPH): MissionBoardView {
  const open = graph.open(i.flags, i.day, i.book).map((id) => graph.def(id));
  const card = (m: MissionDef): MissionCard => missionCard(m, i.book);
  const mains = open.filter((m) => m.kind === 'main' && !m.scene).map(card);
  const requests = [...open.filter((m) => m.kind === 'request' || m.kind === 'memory').map(card), ...(i.people ?? [])];
  const view: MissionBoardView = {
    warnings: i.warnings.map(warningCard),
    main: mains[0] ?? null,
    requests: requests.slice(0, REQUESTS_SHOWN),
    more: [...mains.slice(1), ...requests.slice(REQUESTS_SHOWN)],
    today: i.today,
    tonight: i.tonight,
    pinned: null,
  };
  const pinned = i.pin !== null && pinnable(view).some((c) => c.id === i.pin) ? i.pin : (view.main?.id as MissionId | undefined) ?? null;
  return { ...view, pinned };
}

/** The pinned card, or null. */
export function pinnedCard(v: MissionBoardView): MissionCard | null {
  return v.pinned === null ? null : pinnable(v).find((c) => c.id === v.pinned) ?? null;
}

/** A done mission's line in the Missions tab: its title, and its outcome when it has one. */
export interface DoneRow {
  id: MissionId;
  line: string;
}

/** A hidden mission in the Missions tab: its title and objective once done, `???` and its hint before. */
export interface HiddenRow {
  id: MissionId;
  title: string;
  text: string;
  done: boolean;
}

export interface MissionsTabView {
  cards: readonly MissionCard[];
  more: readonly MissionCard[];
  done: readonly DoneRow[];
  hidden: readonly HiddenRow[];
  pinned: PinId | null;
}

export const EMPTY_TAB: MissionsTabView = { cards: [], more: [], done: [], hidden: [], pinned: null };

/**
 * The Missions tab: the board's cards (warnings, main, requests) and the open missions it leaves off (`more`); the done
 * missions in graph order, scenes and hidden ones left out; and, once one is found, every hidden mission.
 */
export function missionsTab(v: MissionBoardView, flags: Flags, graph: MissionGraph = GRAPH): MissionsTabView {
  const isDone = (m: MissionDef): boolean => Object.hasOwn(flags, mission(m.id));
  const done = graph.defs
    .filter((m) => m.kind !== 'hidden' && !m.scene && isDone(m))
    .map((m): DoneRow => {
      const outcome = missionOutcome(flags, m.id, graph);
      return { id: m.id, line: outcome === null ? m.title : `${m.title}: ${outcome}` };
    });
  const hiddenDefs = graph.defs.filter((m) => m.kind === 'hidden');
  const hidden = hiddenDefs.some(isDone)
    ? hiddenDefs.map((m): HiddenRow => (isDone(m)
      ? { id: m.id, title: m.title, text: m.objective, done: true }
      : { id: m.id, title: '???', text: m.hint ?? '', done: false }))
    : [];
  return { cards: [...v.warnings, ...(v.main ? [v.main] : []), ...v.requests], more: v.more, done, hidden, pinned: v.pinned };
}

/** A card's size as stars: `★★★`. */
export function starsText(n: number): string {
  return '★'.repeat(Math.max(0, Math.floor(n)));
}

/** The HUD pin's one line: the stars and the title. */
export function pinLine(card: MissionCard): string {
  return card.stars > 0 ? `${starsText(card.stars)} ${card.title}` : card.title;
}

/**
 * Where the HUD pin points: the story's own target when it is for this mission, or for this card (SP-7: the haul's);
 * else `person`, where the person a people's card is for stands now (the story's `pinAt`, given only for such a card,
 * while they are about in the Yard); else the card's base prop, labelled with its `where`; null when none is known.
 */
export function pinTarget(
  card: MissionCard | null,
  story: StoryTarget | null | undefined,
  person?: { x: number; z: number; label: string } | null,
): { x: number; z: number; label: string } | null {
  if (card === null) return null;
  if (story && (story.mission === card.id || story.card === card.id)) return { x: story.x, z: story.z, label: story.label };
  if (person) return { x: person.x, z: person.z, label: person.label };
  if (card.at === null) return null;
  const prop = BASE_PROPS.find((p) => p.id === card.at);
  return prop ? { x: prop.x, z: prop.z, label: card.where } : null;
}

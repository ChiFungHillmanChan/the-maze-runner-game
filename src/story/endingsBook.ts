import { HUSK_OWNERS, nameIdOf, plateOf, type HuskOwner } from '../people/husks';
import { hasEnding, type EndingsBook } from './book';
import { ENDING_IDS, ENDINGS, endingLinks, type EndingGroup, type EndingId } from './endings';
import type { GreyWorldId } from './grey';
import { huskName } from './huskNames';
import { GREY_TEXT } from './script/s5grey';

// The endings book's pages (beta spec §17.11), as data: the map page (the §12.6 link web), a page for each ending found,
// the names book, the abandoned games (once Keep Them Company is found) and the secret page (once A Week Late is). The
// UI draws them (ui/bookPages); this says what is on each. Pure.

/** One page of the book. `secret` is A Week Late's (§12.8), apart from the twenty. */
export type BookPage =
  | { kind: 'map' }
  | { kind: 'ending'; id: EndingId }
  | { kind: 'names' }
  | { kind: 'games' }
  | { kind: 'secret' };

/** The pages of `book`, in order: the map, each found ending in the table's order, the names, then the two that wait to be found. */
export function bookPages(book: EndingsBook): BookPage[] {
  return [
    { kind: 'map' },
    ...ENDING_IDS.filter((id) => hasEnding(book, id)).map((id): BookPage => ({ kind: 'ending', id })),
    { kind: 'names' },
    ...(hasEnding(book, 'stay') ? [{ kind: 'games' } as const] : []),
    ...(hasEnding(book, 'late') ? [{ kind: 'secret' } as const] : []),
  ];
}

/** Where page `p` is in `pages`, or -1: an ending's page by its id, any other by its kind. */
export function pageIndex(pages: readonly BookPage[], p: BookPage): number {
  return pages.findIndex((q) => q.kind === p.kind && (q.kind !== 'ending' || (p.kind === 'ending' && q.id === p.id)));
}

// ---- the map page: the link web ----

/** The map's frame, in its own units: the SVG's viewBox. */
export const MAP_VIEW = Object.freeze({ w: 700, h: 380 });

/**
 * Each ending's spot on the map, laid out by hand so every link runs left to right and the web reads as §12.6 draws
 * it: the climb's line along the top (Not Responding to The First Game), the lift and the white door in the middle, the
 * dev's three below, the base's along the foot, and Everyone alone at the right end of every path.
 */
export const MAP_SPOTS: Readonly<Record<EndingId, { x: number; y: number }>> = Object.freeze({
  crash: { x: 60, y: 40 }, nowall: { x: 160, y: 40 }, out: { x: 260, y: 40 }, stay: { x: 360, y: 40 }, first: { x: 460, y: 40 },
  white: { x: 60, y: 120 }, dc: { x: 60, y: 195 }, write: { x: 160, y: 158 }, swap: { x: 280, y: 148 }, coop: { x: 560, y: 115 },
  idle: { x: 60, y: 270 }, scare: { x: 60, y: 340 }, axed: { x: 160, y: 270 }, sunset: { x: 270, y: 305 },
  double: { x: 410, y: 230 }, clear: { x: 500, y: 160 }, strike: { x: 450, y: 295 }, ship: { x: 370, y: 345 }, bin: { x: 510, y: 335 },
  all: { x: 650, y: 205 },
});

/** A node of the web: found (its name in lines, lit in its group's colour) or not (`???`). */
export interface MapNode {
  id: EndingId;
  x: number;
  y: number;
  group: EndingGroup;
  found: boolean;
  /** Its label's lines: the name, broken in two when long, or `???` while it is not found. */
  label: string[];
  /** Everyone: the end of every path, drawn larger. */
  end: boolean;
}

/** A link shown on the web: `lit` between two found endings, `hint` (dashed) from a found one to one not yet found. */
export interface MapLink {
  from: EndingId;
  to: EndingId;
  state: 'lit' | 'hint';
}

/** The web of `book`: twenty nodes, and the links it shows (a link with its source not found is not shown at all). */
export function mapWeb(book: EndingsBook): { nodes: MapNode[]; links: MapLink[] } {
  const nodes = ENDINGS.filter((e) => !e.egg).map((e): MapNode => {
    const id = e.id as EndingId, found = hasEnding(book, id);
    return { id, ...MAP_SPOTS[id], group: e.group, found, label: found ? labelLines(e.name) : ['???'], end: id === 'all' };
  });
  const links = endingLinks().flatMap(([from, to]): MapLink[] =>
    !hasEnding(book, from) ? [] : [{ from, to, state: hasEnding(book, to) ? 'lit' : 'hint' }]);
  return { nodes, links };
}

/** A name longer than this is broken over two lines on the map. */
const LABEL_ONE_LINE = 10;

/** `name` as a node's label: one line, or two broken at the space nearest its middle. */
export function labelLines(name: string): string[] {
  if (name.length <= LABEL_ONE_LINE || !name.includes(' ')) return [name];
  const mid = name.length / 2;
  let at = -1;
  for (let i = 0; i < name.length; i++) if (name[i] === ' ' && (at < 0 || Math.abs(i - mid) < Math.abs(at - mid))) at = i;
  return [name.slice(0, at), name.slice(at + 1)];
}

// ---- the names book ----

/** One plate of the names book: the Husk's plate, and its name once learned; a deleted one's cell is blank. */
export interface NamePlate {
  owner: HuskOwner;
  plate: string;
  /** The name written in, or null while it is not learned (or deleted). */
  name: string | null;
  deleted: boolean;
}

/** The ten plates NPC_01–NPC_10, in order, from the names learned (the names book's ids) and this run's deletions. */
export function namePlates(learned: readonly string[], deleted: readonly HuskOwner[] = []): NamePlate[] {
  return HUSK_OWNERS.map((owner, i): NamePlate => {
    const gone = deleted.includes(owner);
    const name = !gone && learned.includes(nameIdOf(owner)) ? huskName(owner) : null;
    return { owner, plate: plateOf(i), name, deleted: gone };
  });
}

// ---- the abandoned games ----

/** The five games the grey zone keeps (§10.1), in the order they were left; MAZE!! is the slot at the bottom. */
const ABANDONED: readonly GreyWorldId[] = ['jump', 'rally', 'pal', 'signal', 'untitled'];

/** One line of the abandoned games: a name and its last-modified line, or the empty slot (both null). */
export interface GameRow {
  name: string | null;
  modified: string | null;
}

/** The page after Keep Them Company: five names with their dates and one empty slot, which The First Game fills (MAZE!!). */
export function gamesPage(book: EndingsBook): GameRow[] {
  const last = hasEnding(book, 'first') ? { ...GREY_TEXT.maze } : { name: null, modified: null };
  return [...ABANDONED.map((id): GameRow => ({ ...GREY_TEXT[id] })), last];
}

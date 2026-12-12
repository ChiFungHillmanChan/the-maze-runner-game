import type { RouteStatus } from '../story/routeProgress';
import { replay } from '../game/replay';
import { S14 } from '../story/script/s14';
import { tr } from '../core/i18n';
import type { HuskOwner } from '../people/husks';
import { reachedCount, type EndingsBook } from '../story/book';
import { MAP_VIEW, gamesPage, mapWeb, namePlates, type BookPage } from '../story/endingsBook';
import { ENDINGS, GROUP_LABELS, bookCount, endingDef, isEndingId, type EndingGroup } from '../story/endings';
import type { BookId } from '../story/ids';
import { BOOK_UI } from '../story/script/s18book';
import { BOOK_LINES } from '../story/script/s18';
import { keepsakeSvg } from './keepsakeArt';
import { scrub } from './scrub';

// The endings book's pages as HTML (beta spec §17.11): the map page (the link web as an inline SVG), an ending's page,
// the names book, the abandoned games and the secret page. The journal's Endings tab and the title's book both draw
// them (ui/bookPager), as innerHTML, so every string is escaped here, and every name goes through scrub (stage 10's
// blank squares).

/** What the book draws from: the browser's endings book, the names learned (core/keep's names book ids), this run's deletions. */
export interface BookView {
  book: EndingsBook;
  names: readonly string[];
  deleted: readonly HuskOwner[];
  progress?: RouteStatus;
}

/**
 * One ending's page. Only its group shows until it is found; then its name, its card line, how many times it was seen,
 * the test (and day) it was first seen in, its keepsake and what it teaches (the keepsake's hint, S12).
 */
export interface BookRow {
  id: BookId;
  group: EndingGroup;
  /** The group's label (S18 groups). */
  groupLabel: string;
  name: string | null;
  card: string | null;
  times: number | null;
  firstTest: number | null;
  firstDay: number | null;
  keepsake: string | null;
  teaches: string | null;
}

/**
 * The twenty rows in the table's order (by group), a found ending in full, the rest as blanks that keep only their
 * group; then the egg's secret page (A Week Late), once it is found.
 */
export function bookRows(book: EndingsBook): BookRow[] {
  return ENDINGS.flatMap((e): BookRow[] => {
    const entry = book[e.id];
    const blank: BookRow = {
      id: e.id, group: e.group, groupLabel: GROUP_LABELS[e.group], name: null, card: null, times: null, firstTest: null, firstDay: null,
      keepsake: null, teaches: null,
    };
    if (!entry) return e.egg ? [] : [blank];
    return [{
      ...blank, name: e.name, card: e.card, times: entry.times, firstTest: entry.firstTest ?? null, firstDay: entry.firstDay,
      keepsake: e.keepsake?.name ?? null, teaches: e.keepsake?.hint ?? null,
    }];
  });
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ESCAPES[c]);
const div = (cls: string, text: string): string => `<div class="${cls}">${esc(scrub(tr(text)))}</div>`;
const fill = (text: string, n: number): string => text.replace('{n}', String(n));

/** A page's key, for data-page attributes: `ending:crash`, or the page's kind. */
export const pageKey = (p: BookPage): string => (p.kind === 'ending' ? `ending:${p.id}` : p.kind);

/** The map's line under the web by touch (beta 15b: a phone draws the web too small to read its labels). */
export const TAP_HINT = 'Tap an ending for its name';
/** Said after the name of the node tapped: a second tap opens its page. */
export const TAP_AGAIN = 'tap again to open';

/** Page `p` of the book `v`, as HTML; on the map, `named` is the node a finger has named. */
export function pageHtml(p: BookPage, v: BookView, named: string | null = null): string {
  switch (p.kind) {
    case 'map':
      return mapHtml(v.book, named);
    case 'ending':
      return endingHtml(rowOf(v.book, p.id), false);
    case 'names':
      return namesHtml(v) + (replay.pages.length ? '<div class="book-memories">' + div('book-title', 'Script pages') +
        replay.pages.map((n) => div('book-keep-name', S14[n - 1].title) + div('book-fact', S14[n - 1].text)).join('') + '</div>' : '');
    case 'games':
      return gamesHtml(v.book);
    case 'secret':
      return endingHtml(rowOf(v.book, 'late'), true);
  }
}

const rowOf = (book: EndingsBook, id: BookId): BookRow => bookRows(book).find((r) => r.id === id) ?? bookRows({ [id]: { firstDay: 1, times: 1 } })[0];

/**
 * The map page: "Endings found n / 20", then the web. A link is a line (dashed while only its source is found); a found
 * node is lit in its group's colour with its name under it, and turns to its page when pressed; the rest are `???`.
 * Under the web, a line shown only by touch (beta 15b): what a tap does, or the name of the node `named` (the pager's:
 * the first tap names a node, the second opens it).
 */
export function mapHtml(book: EndingsBook, named: string | null = null): string {
  const web = mapWeb(book);
  const at = new Map(web.nodes.map((n) => [n.id, n]));
  const links = web.links.map((l) => {
    const a = at.get(l.from)!, b = at.get(l.to)!;
    return `<line class="book-link ${l.state} book-g-${a.group}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`;
  });
  const nodes = web.nodes.map((n) => {
    const r = n.end ? 16 : 11;
    // The lines step in ems from just under the node (beta 15b), so a phone's bigger label keeps them apart.
    const text = n.label.map((line, i) => (i === 0 ? `<tspan x="${n.x}" y="${n.y + r + 3}" dy="0.8em">` : `<tspan x="${n.x}" dy="1.1em">`) + `${esc(line)}</tspan>`).join('');
    const cls = `book-node ${n.found ? 'found' : 'unfound'} book-g-${n.group}${n.end ? ' end' : ''}${n.found && n.id === named ? ' named' : ''}`;
    const page = n.found ? ` data-page="ending:${n.id}" data-name="${esc(n.label.join(' '))}"` : ` data-route="${n.id}"`;
    return `<g class="${cls}"${page}><circle cx="${n.x}" cy="${n.y}" r="${r}"/><text class="book-label">${text}</text></g>`;
  });
  const head = `<div class="book-head"><span class="book-title">${esc(BOOK_UI.map)}</span>` +
    `<span class="book-found">${esc(bookCount(reachedCount(book)))}</span></div>`;
  const node = web.nodes.find((n) => n.found && n.id === named);
  const tap = `<div class="book-tapname" aria-live="polite">${esc(node ? `${node.label.join(' ')} · ${TAP_AGAIN}` : TAP_HINT)}</div>`;
  return `${head}<svg class="book-map" viewBox="0 0 ${MAP_VIEW.w} ${MAP_VIEW.h}" role="img" aria-label="${esc(BOOK_UI.map)}">` +
    `${links.join('')}${nodes.join('')}</svg>${tap}`;
}

/**
 * A found ending's page: its group, its name, its card line, how many times it was seen, the test (or the day) it was
 * first seen in, its keepsake drawn beside its name, and what it teaches (the keepsake's hint) in the dev's mono. The
 * secret page (A Week Late) is headed as one, and has no keepsake.
 */
export function endingHtml(r: BookRow, secret: boolean): string {
  const top = secret
    ? `<div class="book-kicker book-g-${r.group}">${esc(BOOK_UI.secret)}</div>`
    : `<div class="book-kicker book-g-${r.group}">${esc(r.groupLabel)}</div>`;
  const name = `<h3 class="book-name">${r.name === null ? '???' : esc(r.name)}</h3>`;
  const facts = [
    ...(r.card !== null ? [div('book-card', r.card)] : []),
    ...(r.times !== null ? [div('book-fact', fill(BOOK_LINES.times, r.times))] : []),
    ...(r.firstTest !== null ? [div('book-fact', fill(BOOK_LINES.test, r.firstTest))] : []),
    ...(r.firstTest === null && r.firstDay !== null ? [div('book-fact', fill(BOOK_LINES.day, r.firstDay))] : []),
  ];
  const keep = r.keepsake !== null && isEndingId(r.id)
    ? `<div class="book-keep">${keepsakeSvg(r.id, 'book-keep-art')}${div('book-keep-name', BOOK_LINES.keepsake.replace('{name}', r.keepsake))}</div>` : '';
  const teaches = r.teaches !== null ? div('book-teaches', r.teaches) : '';
  return `<div class="book-ending book-page-${endingDef(r.id).group}">${top}${name}<div class="book-facts">${facts.join('')}</div>${keep}${teaches}</div>`;
}

/** The names book: the ten plates in a grid, a learned name written under its plate, a deleted one's cell left blank. */
export function namesHtml(v: BookView): string {
  const cells = namePlates(v.names, v.deleted).map((p) => {
    const cls = `book-plate${p.deleted ? ' deleted' : p.name === null ? ' unlearned' : ' learned'}`;
    const plate = p.deleted ? '' : `<span class="book-plate-tag">${esc(p.plate)}</span>`;
    const name = p.name === null ? '<span class="book-plate-name"></span>' : `<span class="book-plate-name">${esc(scrub(p.name))}</span>`;
    return `<div class="${cls}">${plate}${name}</div>`;
  });
  return `<div class="book-head"><span class="book-title">${esc(BOOK_UI.names)}</span></div><div class="book-plates">${cells.join('')}</div>`;
}

/** The abandoned games: five names and the years they were last touched, and one empty line at the bottom. */
export function gamesHtml(book: EndingsBook): string {
  const rows = gamesPage(book).map((g) => g.name === null
    ? '<div class="book-game empty"><span class="book-game-name"></span><span class="book-game-year"></span></div>'
    : `<div class="book-game"><span class="book-game-name">${esc(g.name)}</span><span class="book-game-year">${esc(g.modified ?? '')}</span></div>`);
  return `<div class="book-head"><span class="book-title">${esc(BOOK_UI.games)}</span></div><div class="book-games">${rows.join('')}</div>`;
}

/** Beside the bar while the journal's tab holds more of a page than it can show (Journal.fitEndings). */
export const SCROLL_HINT = 'Scroll for more';

/** The page bar: ‹, the page's number of all of them, ›, and how to turn (keys, or a finger). */
export function barHtml(at: number, total: number, touch: boolean): string {
  const count = BOOK_UI.page.replace('{n}', String(at + 1)).replace('{total}', String(total));
  const turn = (d: -1 | 1, glyph: string, label: string): string =>
    `<button type="button" class="book-turn" data-turn="${d}" aria-label="${esc(label)}"${total <= 1 ? ' disabled' : ''}>${glyph}</button>`;
  return `<div class="book-bar">${turn(-1, '‹', BOOK_UI.prev)}<span class="book-count">${esc(count)}</span>${turn(1, '›', BOOK_UI.next)}` +
    `<span class="book-keys">${esc(touch ? BOOK_UI.keys.touch : BOOK_UI.keys.hint)}<span class="endings-more"> · ${esc(tr(SCROLL_HINT))}</span></span></div>`;
}

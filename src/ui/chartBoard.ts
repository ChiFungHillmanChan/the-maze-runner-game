import { listOf, punct, tidy, trf } from '../core/i18n';
import type { TimePoint } from '../core/clock';
import { RUN_DAYS } from '../core/hours';
import type { Layout } from '../core/layout';
import { lockLabels, type NightView } from '../core/schedule';
import type { BoardView } from '../people/board';
import { npcDef } from '../people/cast';
import type { RotaEntry } from '../people/rota';
import { zoneLetter } from '../people/runnerTypes';
import type { DutyBoardWords } from '../people/dutyBoard';
import { BOARD_TABS } from '../story/script/s18';

// The Chart House board (C11): its lines, worded once for the board's own panel and the journal's Schedule tab, and
// the panel the board is read on. Reading it holds nothing still: the walls and the clock run on.

/** `a`, `a and b`, `a, b and c`. */
function listed(items: readonly string[]): string {
  return listOf(items);
}

/** `zone B`, `zones B, D and F`. */
const zonesNamed = (zones: readonly number[]): string =>
  trf(zones.length === 1 ? 'zone {letters}' : 'zones {letters}', { letters: listed(zones.map(zoneLetter)) });

/** The separators the board's lists use, in the language on: `; ` and `, ` in English. */
const semi = (): string => punct().semi;
const comma = (): string => punct().comma;

/** What a night's moves read as: `zones B, D and F move`, `zone B moves`, or `no zone moves` (a night of fallbacks). */
function moves(zones: readonly number[]): string {
  if (zones.length === 0) return trf('no zone moves', {});
  return trf(zones.length === 1 ? '{zones} moves' : '{zones} move', { zones: zonesNamed(zones) });
}

/** A board's names for its passages: edge to name (boardLockNames). */
type LockNames = ReadonlyMap<number, string>;

/** The locks' names on the board, `; ` between them. */
const lockNames = (names: LockNames, edges: readonly number[]): string => edges.map((e) => trf(names.get(e) ?? '', {})).join(semi());

/** `night 8`, `nights 8 and 10`. */
const nightsNamed = (nights: readonly number[]): string => trf(nights.length === 1 ? 'night {nights}' : 'nights {nights}', { nights: listed(nights.map(String)) });

/**
 * Who runs where today: `you in zone B, Mara in A, …`, the first zone named in full. Runners who share a zone (the
 * player and Mara on a 'first' day) are named together, in the rota's order.
 */
function runnersLine(entries: readonly RotaEntry[], unrun: readonly number[]): string {
  const byZone = new Map<number, string[]>();
  for (const e of entries) {
    const names = byZone.get(e.zone) ?? [];
    names.push(e.who === 'player' ? trf('you', {}) : npcDef(e.who).name);
    byZone.set(e.zone, names);
  }
  const groups = [...byZone].map(([zone, names], i) =>
    trf(i === 0 ? '{names} in zone {letter}' : '{names} in {letter}', { names: listed(names), letter: zoneLetter(zone) }));
  const runners = groups.length > 0 ? trf('Wayfinders today: {groups}.', { groups: groups.join(comma()) }) : trf('No wayfinders today.', {});
  if (unrun.length === 0) return runners;
  const letters = listed(unrun.map(zoneLetter));
  return tidy(`${runners} ${trf(unrun.length === 1 ? 'Zone {letters} goes unrun.' : 'Zones {letters} go unrun.', { letters })}`);
}

/**
 * A night's locks against the night before's (`before`): the ones it newly locks, and the ones it keeps locked
 * (P3-X25). Both keep the night's order.
 */
function lockSplit(locks: readonly number[], before: readonly number[]): { fresh: number[]; held: number[] } {
  return { fresh: locks.filter((e) => !before.includes(e)), held: locks.filter((e) => before.includes(e)) };
}

/**
 * A forecast night's line, against the night before's locks: `Night 8: zones A and C move. Locks: …. Still locked: ….
 * Unlocks: ….`, with `No new locks.` in the Locks sentence's place, and the other two left out when empty.
 */
function forecastLine(names: LockNames, n: NightView, before: readonly number[]): string {
  const { fresh, held } = lockSplit(n.locks, before);
  const locks = fresh.length > 0 ? trf('Locks: {locks}.', { locks: lockNames(names, fresh) }) : trf('No new locks.', {});
  const still = held.length > 0 ? ` ${trf('Still locked: {locks}.', { locks: lockNames(names, held) })}` : '';
  const unlocks = n.unlocks.length > 0 ? ` ${trf('Unlocks: {locks}.', { locks: lockNames(names, n.unlocks) })}` : '';
  return tidy(`${trf('Night {night}: {moves}.', { night: n.night, moves: moves(n.zones) })} ${locks}${still}${unlocks}`);
}

/**
 * The names one board gives the passages it names, in every line alike: what is locked now, and each night's locks and
 * the ones it lets go. Each is its own on the board; a passage keeps its short name unless another on the board shares
 * it (P3-X26, lockLabels).
 */
export function boardLockNames(v: BoardView, world: Layout): LockNames {
  const nights = [v.next, ...v.forecast];
  return lockLabels(world, [v.lockedNow, ...nights.flatMap((n) => [n.locks, n.unlocks])].flat());
}

/**
 * The board at `tp`, line by line: the coming night's moves (marked "tonight" by day and at dusk of its own day), the
 * locks new at its nightfall, the ones it keeps locked and the ones it lets go (P3-X25), what is locked now, the vaults'
 * next nights, today's runners and the unrun zones, the last dusk's charting when there is one, then a line for each
 * forecast night, each against the night before it.
 */
export function boardLines(v: BoardView, tp: TimePoint, world: Layout, surveyVaults?: readonly string[]): string[] {
  const { next } = v;
  const tonight = (tp.phase === 'day' || tp.phase === 'dusk') && next.night === tp.day;
  const { fresh, held } = lockSplit(next.locks, v.lockedNow);
  const names = boardLockNames(v, world);
  const lines = [
    trf(tonight ? 'Night {night} (tonight): {moves}.' : 'Night {night}: {moves}.', { night: next.night, moves: moves(next.zones) }),
    fresh.length > 0 ? trf('Locks at nightfall: {locks}.', { locks: lockNames(names, fresh) }) : trf('No new locks.', {}),
  ];
  if (held.length > 0) lines.push(trf('Still locked at nightfall: {locks}.', { locks: lockNames(names, held) }));
  if (next.unlocks.length > 0) lines.push(trf('Unlocks at nightfall: {locks}.', { locks: lockNames(names, next.unlocks) }));
  if (surveyVaults && next.night > RUN_DAYS) lines.length = 0;
  lines.push(v.lockedNow.length > 0 ? trf('Locked now: {locks}.', { locks: lockNames(names, v.lockedNow) }) : trf('Nothing is locked now.', {}));
  // The beta has no wayfinders. Replace their rota and the old open-ended vault forecast with actual door times.
  if (surveyVaults) lines.unshift(...surveyVaults);
  else if (v.vaults.length > 0) {
    const vaults = v.vaults.map((x, i) =>
      trf(i === 0 ? "zone {letter}'s opens on {nights}" : "zone {letter}'s on {nights}", { letter: zoneLetter(x.zone), nights: nightsNamed(x.nights) }));
    lines.push(trf('Vaults: {vaults}.', { vaults: vaults.join(semi()) }));
  }
  if (!surveyVaults) lines.push(runnersLine(v.rota.entries, v.rota.unrun));
  if (v.charted && !surveyVaults) {
    const { day, zones } = v.charted;
    lines.push(zones.length > 0 ? trf('Charted at dusk on day {day}: {zones}.', { day, zones: zonesNamed(zones) }) : trf('Nothing was charted at dusk on day {day}.', { day }));
  }
  v.forecast.forEach((n, i) => {
    if (!surveyVaults || n.night <= RUN_DAYS) lines.push(forecastLine(names, n, i === 0 ? next.locks : v.forecast[i - 1].locks));
  });
  return lines;
}

/** The map's lock marks: the passages locked now, and the ones the coming nightfall newly locks (P3-X25). */
export interface BoardLocks {
  now: readonly number[];
  coming: readonly number[];
}

/** boardLocks' answers, kept per board: the map tick asks for the same board's four times a second. */
const locksOfBoard = new WeakMap<BoardView, BoardLocks>();

/** The board's lock marks for the map (BoardLocks), made once per board. */
export function boardLocks(v: BoardView): BoardLocks {
  let marks = locksOfBoard.get(v);
  if (!marks) locksOfBoard.set(v, (marks = { now: v.lockedNow, coming: lockSplit(v.next.locks, v.lockedNow).fresh }));
  return marks;
}

const div = (doc: Document, className: string, text = ''): HTMLDivElement =>
  Object.assign(doc.createElement('div'), { className, textContent: text });

/** The sheet's text scale (CSS --board-fit): from whole, it shrinks in steps to its floor until every line fits. */
const BOARD_FIT_MAX = 1;
const BOARD_FIT_MIN = 0.6;
const BOARD_FIT_STEP = 0.05;
/** A press and its release this close (CSS px) are a tap; further apart is a drag, which scrolls the sheet instead. */
export const BOARD_TAP_SLOP = 8;

/** The titles of the two boards the one panel reads. */
export const CHART_TITLE = 'The Chart House board';
export const DUTY_TITLE = 'The duty board';

/**
 * The board as it is read at the Chart House (or the duty board in the yard, openDuty): a pinned sheet of its lines. It holds neither the player nor the clock;
 * GameUi puts it away on E, Esc or a walk off, and in touch mode a tap on the sheet does (styles.css lets only touch
 * mode's sheet, and a short screen's, take the pointer). Its text shrinks until every line fits (a forecast's lines);
 * on a phone or a short screen it stops at a 12 px floor and the sheet scrolls, and only a tap that stayed put closes it.
 */
export class ChartBoardPanel {
  private readonly root: HTMLElement;
  private readonly sheet: HTMLElement;
  private readonly title: HTMLElement;
  private readonly list: HTMLElement;
  private shown = false;

  constructor(parent: HTMLElement) {
    const doc = parent.ownerDocument;
    this.root = div(doc, 'chart-board');
    this.root.hidden = true;
    const sheet = (this.sheet = this.root.appendChild(div(doc, 'chart-board-sheet')));
    this.title = sheet.appendChild(div(doc, 'chart-board-title', CHART_TITLE));
    this.list = sheet.appendChild(div(doc, 'chart-board-lines'));
    // One of the two shows: the keys on a desktop, the tap in touch mode.
    sheet.append(
      div(doc, 'chart-board-foot chart-board-keys', 'E or Esc to stop reading'),
      div(doc, 'chart-board-foot chart-board-tap', 'Tap to stop reading'),
    );
    // A tap puts the sheet away, on the release: a finger that moved (the sheet scrolls under it) or was taken over for
    // a scroll (pointercancel) never does.
    let down: { id: number; x: number; y: number } | null = null;
    sheet.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      down = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    sheet.addEventListener('pointerup', (e) => {
      const d = down;
      down = null;
      if (d && d.id === e.pointerId && Math.hypot(e.clientX - d.x, e.clientY - d.y) <= BOARD_TAP_SLOP) this.close();
    });
    sheet.addEventListener('pointercancel', () => {
      down = null;
    });
    parent.append(this.root);
  }

  get isOpen(): boolean {
    return this.shown;
  }

  /** Shows `lines`, in place of any shown before, at the largest text that fits them all. */
  open(lines: readonly string[]): void {
    const doc = this.root.ownerDocument;
    this.title.textContent = CHART_TITLE;
    this.root.className = 'chart-board';
    // Each line is already in the language on (trf): read again by the page translator, a translated line can pass
    // for an English key ("zona B se move" as "{zones} move").
    this.list.replaceChildren(...lines.map((l) => Object.assign(div(doc, 'chart-board-line', l), { translate: false })));
    this.show();
  }

  /**
   * Shows the duty board's papers in place of any shown before: today's notice, the roster, then each standing
   * notice in a hand of its own. It is the same sheet as the Chart House board's, so it takes the same keys, tap and
   * fit; only the root's `duty-board` class tells the two apart.
   */
  openDuty(words: DutyBoardWords): void {
    const doc = this.root.ownerDocument;
    const lines = (cls: string, texts: readonly string[]) => texts.map((t) => div(doc, cls, t));
    const paper = (cls: string, ...kids: HTMLElement[]) => {
      const p = div(doc, `chart-board-paper ${cls}`.trim());
      p.append(...kids);
      return p;
    };
    this.title.textContent = DUTY_TITLE;
    this.root.className = 'chart-board duty-board';
    this.list.replaceChildren(
      paper('chart-board-notice', ...lines('chart-board-line', words.notice)),
      paper('', div(doc, 'chart-board-paper-head', BOARD_TABS.roster), ...lines('chart-board-line', words.roster)),
      ...words.standing.map((n) => paper('chart-board-hand', ...lines('chart-board-line', n))),
    );
    this.show();
  }

  /** Shows the sheet at the largest text that fits it: from whole, it shrinks in steps to its floor. */
  private show(): void {
    this.root.hidden = false;
    this.shown = true;
    const sheet = this.sheet;
    for (let fit = BOARD_FIT_MAX; ; fit = Math.round((fit - BOARD_FIT_STEP) * 1e6) / 1e6) {
      sheet.style.setProperty('--board-fit', String(Math.max(BOARD_FIT_MIN, fit)));
      if (fit <= BOARD_FIT_MIN || sheet.scrollHeight <= sheet.clientHeight) return;
    }
  }

  close(): void {
    this.root.hidden = true;
    this.shown = false;
  }
}

import { lang } from '../core/i18n';
import { replay } from '../game/replay';
import { ENDING_IDS, isEndingId, type EndingId } from '../story/endings';
import { trackerBar, trackerHtml } from './routeTracker';
import { bookPages, pageIndex, type BookPage } from '../story/endingsBook';
import { barHtml, pageHtml, pageKey, type BookView } from './bookPages';

// The endings book turned page by page (beta spec §17.11), in a pane the owner gives it: the journal's Endings tab and
// the title's Endings layer. A page bar on top (‹, its number, ›); the keys ← → (also [ ] and Page Up / Page Down); a
// gamepad's shoulder buttons and d-pad, polled only while the book is on show; a finger's swipe; and a found ending's
// node on the map turns to its page. The pane is written only when what it shows changes.

/** A gamepad as far as the book reads one: its buttons pressed or not, its sticks. */
export interface PadLike {
  buttons: readonly { pressed: boolean }[];
  axes: readonly number[];
}

/** Whether a pad holds a turn back or on now: the left shoulder or d-pad left (4, 14), the right ones (5, 15), or the left stick held far over. */
export interface PadHold {
  back: boolean;
  on: boolean;
}

export const NO_HOLD: PadHold = Object.freeze({ back: false, on: false });
/** The left stick counts as held over past this. */
export const STICK_TURN = 0.6;

/** What the pads hold now, all of them together (a missing pad holds nothing). */
export function padHold(pads: readonly (PadLike | null)[]): PadHold {
  let back = false, on = false;
  for (const p of pads) {
    if (!p) continue;
    const down = (i: number): boolean => p.buttons[i]?.pressed === true;
    const x = p.axes[0] ?? 0;
    back ||= down(4) || down(14) || x < -STICK_TURN;
    on ||= down(5) || down(15) || x > STICK_TURN;
  }
  return { back, on };
}

/** The turn a pad gives between two reads: -1 or 1 the moment a turn is first held, 0 while it is still held or none is. */
export function padTurn(was: PadHold, now: PadHold): -1 | 0 | 1 {
  if (now.back && !was.back && !now.on) return -1;
  if (now.on && !was.on && !now.back) return 1;
  return 0;
}

/** The turn a key gives: ← [ Page Up back, → ] Page Down on; 0 for any other key, or with Alt, Ctrl or the command key. */
export function keyTurn(e: Pick<KeyboardEvent, 'code' | 'altKey' | 'ctrlKey' | 'metaKey'>): -1 | 0 | 1 {
  if (e.altKey || e.ctrlKey || e.metaKey) return 0;
  if (e.code === 'ArrowLeft' || e.code === 'BracketLeft' || e.code === 'PageUp') return -1;
  if (e.code === 'ArrowRight' || e.code === 'BracketRight' || e.code === 'PageDown') return 1;
  return 0;
}

/** A finger's swipe turns the page once it has moved this far sideways, and more sideways than down. */
export const SWIPE_PX = 48;

export class BookPager {
  private view: BookView = { book: {}, names: [], deleted: [] };
  private viewKey = '';
  private pages: BookPage[] = bookPages({});
  private at = 0;
  private selected: EndingId = replay.pin ?? ENDING_IDS[0];
  private routes = false;
  private get tracking(): boolean { return this.routes && this.at === 0; }

  /** Show all routes on the first leaf, preserving the map, page numbers and won pages. */
  showTracker(id: EndingId = replay.pin ?? this.selected): void {
    this.routes = true;
    this.at = 0;
    this.selected = id;
    this.named = null;
    this.render();
    this.follow();
  }

  private follow(): void {
    this.pane.querySelector?.('.route-row.selected')?.scrollIntoView?.({ block: 'nearest' });
  }

  private action(what: string): boolean {
    if (what === 'list') this.showTracker();
    else if (what === 'map') {
      this.routes = false;
      this.goTo({ kind: 'map' });
    } else if (this.tracking) {
      if (what === 'page' && this.view.book[this.selected]) {
        this.goTo({ kind: 'ending', id: this.selected });
        return true;
      }
      if (what === 'pin') replay.toggle(this.selected);
      else if (what === 'more' || what === 'hide') replay.cycle(this.selected, what === 'hide');
      else return false;
      this.render();
      this.follow();
    } else return false;
    return true;
  }

  /** ↑ ↓ stay available even when the game owns the mouse. */
  select(e: KeyboardEvent): boolean {
    if (!this.tracking || e.altKey || e.ctrlKey || e.metaKey) return false;
    const d = e.code === 'ArrowDown' ? 1 : e.code === 'ArrowUp' ? -1 : 0;
    if (d === 0) return false;
    e.preventDefault();
    const at = ENDING_IDS.indexOf(this.selected);
    this.showTracker(ENDING_IDS[(at + d + ENDING_IDS.length) % ENDING_IDS.length]);
    return true;
  }
  /** What the pane holds now (its page, the view, touch), so it is written only on a change. */
  private drawn = '';
  private touchMode = false;
  /** The map's node a finger has named (beta 15b): a second tap on it opens its page. */
  private named: string | null = null;
  private padWas: PadHold = NO_HOLD;
  private padRaf = 0;
  private swipeFrom: { id: number; x: number; y: number } | null = null;
  /** The page shown changed (a turn, a new book): the owner fits its pane again. */
  onChange: (() => void) | null = null;

  /** `shown`: whether the book is on show now (the gamepad is read only then). */
  constructor(readonly pane: HTMLElement, private readonly shown: () => boolean) {
    pane.addEventListener('click', this.onClick);
    pane.addEventListener('pointerdown', this.onPointerDown);
    pane.addEventListener('pointerup', this.onPointerUp);
    pane.addEventListener('pointercancel', () => void (this.swipeFrom = null));
  }

  /** The page on show. */
  get page(): BookPage {
    return this.pages[this.at];
  }

  /** The pages there are now. */
  get count(): number {
    return this.pages.length;
  }

  /** A key for what the pane shows: it changes whenever the pane is written. */
  get key(): string {
    return this.drawn;
  }

  /** Touch mode: the bar says how a finger turns the page. */
  set touch(on: boolean) {
    if (on === this.touchMode) return;
    this.touchMode = on;
    this.render();
  }

  /** The book to show. The page on show stays on show if it is still a page of the new book; else the map. */
  set(view: BookView): void {
    const key = JSON.stringify([view.book, view.names, view.deleted, view.progress]);
    if (key === this.viewKey) return this.render();
    const was = this.page;
    this.view = view;
    this.viewKey = key;
    this.pages = bookPages(view.book);
    this.at = Math.max(0, pageIndex(this.pages, was));
    this.render();
  }

  /** Turns `d` pages, no further than the first or the last. True when the page changed. */
  turn(d: number): boolean {
    const to = Math.max(0, Math.min(this.pages.length - 1, this.at + d));
    if (to === this.at) return false;
    this.at = to;
    this.pane.scrollTop = 0;
    this.named = null;
    this.render();
    return true;
  }

  /** Opens on page `p` (the map when it is not a page of the book). */
  goTo(p: BookPage): void {
    if (p.kind === 'map') this.routes = false;
    this.at = Math.max(0, pageIndex(this.pages, p));
    this.pane.scrollTop = 0;
    this.named = null;
    this.render();
  }

  /** A key pressed while the book is on show: true (and the page turned, or held at an end) when it was a turn key. */
  keydown(e: KeyboardEvent): boolean {
    if (this.select(e)) return true;
    if (!e.altKey && !e.ctrlKey && !e.metaKey) {
      const enter = e.code === 'Enter' && !(e.target as Element | null)?.closest?.('button:not(.route-select[aria-expanded="true"])');
      const task = e.code === 'KeyV' ? (this.tracking ? 'map' : 'list')
        : enter ? 'more' : e.code === 'KeyT' ? 'pin' : e.code === 'Backspace' ? 'hide' : '';
      if (task && this.action(task)) {
        e.preventDefault();
        return true;
      }
    }
    const d = keyTurn(e);
    if (d === 0) return false;
    e.preventDefault();
    this.turn(d);
    return true;
  }

  /** Writes the pane when what it shows has changed, and reads the gamepad while the book is on show. */
  render(): void {
    const key = `${this.viewKey}|${this.at}|${this.pages.length}|${this.touchMode}|${this.named}|${this.tracking}|${this.selected}|${replay.version}|${lang()}`;
    if (key !== this.drawn) {
      this.drawn = key;
      const content = this.tracking ? trackerHtml(this.view.book, this.selected, this.touchMode, this.view.progress)
        : pageHtml(this.page, this.view, this.named);
      const page = `<div class="book-page${this.touchMode ? ' book-touch' : ''}" data-page="${pageKey(this.page)}">${content}</div>`;
      this.pane.innerHTML = barHtml(this.at, this.pages.length, this.touchMode) + trackerBar(this.tracking) + page;
      this.onChange?.();
    }
    this.watchPad();
  }

  /** Stops reading the gamepad (the owner is put away). */
  dispose(): void {
    const win = this.pane.ownerDocument?.defaultView;
    if (this.padRaf) win?.cancelAnimationFrame(this.padRaf);
    this.padRaf = 0;
  }

  private readonly onClick = (e: Event): void => {
    const hit = (e.target as Element | null)?.closest?.('[data-turn], .book-node[data-page], [data-route], [data-route-action]');
    if (!hit) return;
    const idHit = hit.getAttribute('data-route');
    if (isEndingId(idHit)) return this.showTracker(idHit);
    const act = hit.getAttribute('data-route-action');
    if (act && this.action(act)) return;
    const turn = hit.getAttribute('data-turn');
    if (turn) {
      this.turn(Number(turn));
      (hit as HTMLElement).blur?.();
      return;
    }
    const page = hit.getAttribute('data-page') ?? '';
    const id = page.startsWith('ending:') ? page.slice(7) : null;
    // By touch the first tap names the node (the phone's web is too small to read), the second opens it (beta 15b).
    if (this.touchMode && id !== null && this.named !== id) {
      this.named = id;
      this.render();
      return;
    }
    const at = this.pages.findIndex((p) => p.kind === 'ending' && p.id === id);
    if (at >= 0) {
      this.at = at;
      this.pane.scrollTop = 0;
      this.named = null;
      this.render();
    }
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') return;
    this.swipeFrom = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    const from = this.swipeFrom;
    this.swipeFrom = null;
    if (!from || from.id !== e.pointerId) return;
    const dx = e.clientX - from.x, dy = e.clientY - from.y;
    if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy)) this.turn(dx < 0 ? 1 : -1);
  };

  /** Reads the pads once a frame while the book is on show, and stops when it is not; a press turns the page once. */
  private watchPad(): void {
    const win = this.pane.ownerDocument?.defaultView;
    const pads = (): readonly (PadLike | null)[] => (win?.navigator?.getGamepads?.() ?? []) as readonly (PadLike | null)[];
    if (this.padRaf || !win?.requestAnimationFrame || !win.navigator?.getGamepads || !this.shown()) return;
    this.padWas = padHold(pads());
    const tick = (): void => {
      if (!this.shown()) {
        this.padRaf = 0;
        return;
      }
      const now = padHold(pads());
      const d = padTurn(this.padWas, now);
      this.padWas = now;
      if (d !== 0) this.turn(d);
      this.padRaf = win.requestAnimationFrame(tick);
    };
    this.padRaf = win.requestAnimationFrame(tick);
  }
}

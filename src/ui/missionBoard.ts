import type { TimePoint } from '../core/clock';
import { isPinId, type PinId } from '../story/ids';
import { starsText, type MissionBoardView, type MissionCard } from '../story/missionBoard';
import { gatesShutIn } from '../story/sites';
import { dayLabel, hudDay } from './hud';

// The plain mission board (spec 9.8), read at the duty board: the warnings, the one main mission, up to three requests
// (the graph's requests and memories first, then the people's own cards: someone's next story step, a small daily
// ask), then today's and tonight's lines. What the three leave off is on the journal's Missions tab. It draws
// MissionBoardView (src/story/missionBoard.ts) and decides nothing itself: Pin hands back the card's own id, a
// mission's or a person's card's (PinId), and the story keeps it.
// While it is open the run is held under it and the mouse is free (Decision 13), so its Pin and Close buttons can be
// clicked; in touch mode they are 44 px. The panel never resumes the run itself. Its own Close hides it and says so
// (onClose), and Game takes the mouse back; E or Esc are heard by Game (Game.update), which hides it with close() and
// takes the mouse back there. The owner's later UI pass restyles it.

/** Where the main card would be when no main mission is open. */
export const NOTHING_ON_BOARD = 'Nothing new on the board.';

/** Whole seconds, rounded up, as `M:SS`. */
const mss = (seconds: number): string => {
  const s = Math.max(0, Math.ceil(seconds - 1e-6));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * The board's heading: the day the HUD shows, and the gates. `Day 12 · gates close in 7:20` by day and at dusk until
 * they start to close, then `gates closing`; `gates shut` by night, and `gates opening` at dawn, which reads as the
 * coming day (hudDay).
 */
export function boardHeading(tp: TimePoint): string {
  const day = dayLabel(hudDay(tp));
  if (tp.phase === 'night') return `${day} · gates shut`;
  if (tp.phase === 'dawn') return `${day} · gates opening`;
  const left = gatesShutIn(tp);
  return left > 0 ? `${day} · gates close in ${mss(left)}` : `${day} · gates closing`;
}

const div = (doc: Document, className: string, text = ''): HTMLDivElement =>
  Object.assign(doc.createElement('div'), { className, textContent: text });

function button(doc: Document, className: string, text: string, onClick: () => void): HTMLButtonElement {
  const b = Object.assign(doc.createElement('button'), { className, textContent: text, type: 'button' });
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return b;
}

/**
 * The mission board's panel: one root in the game UI, hidden until opened. `open` draws a view under a heading; a card's
 * Pin button calls `onPin` with its id and marks that card pinned. The Close button hides the panel and then calls
 * `onClose`; `close()` itself only hides it, for Game's E and Esc (Game.update) and for GameUi.closeOverlays, which do
 * their own resuming.
 */
export class MissionBoardPanel {
  onPin: (id: PinId) => void = () => {};
  onClose: () => void = () => {};
  private readonly root: HTMLElement;
  private readonly headingEl: HTMLElement;
  private readonly body: HTMLElement;
  private readonly closeButton: HTMLButtonElement;
  private view: MissionBoardView | null = null;
  private shown = false;

  constructor(root: HTMLElement) {
    const doc = root.ownerDocument;
    this.root = div(doc, 'mission-board');
    this.root.hidden = true;
    const sheet = this.root.appendChild(div(doc, 'mission-board-sheet'));
    const head = sheet.appendChild(div(doc, 'mission-board-head'));
    this.headingEl = head.appendChild(div(doc, 'mission-board-heading'));
    this.closeButton = head.appendChild(button(doc, 'mission-board-close', 'Close', () => {
      this.close();
      this.onClose();
    }));
    this.body = sheet.appendChild(div(doc, 'mission-board-body'));
    // A tap or click beside the sheet (on the board's own box, round it) closes the board as Close does, and tells
    // Game the same way, so the board never rests on that one button (review UI-1).
    this.root.addEventListener('click', (e) => {
      if (e.target !== this.root) return;
      this.close();
      this.onClose();
    });
    root.append(this.root);
  }

  get isOpen(): boolean {
    return this.shown;
  }

  /** Shows `view` under `heading`, in place of anything shown before; the first button (Close) takes the focus. */
  open(view: MissionBoardView, heading: string): void {
    this.headingEl.textContent = heading;
    this.draw(view);
    this.root.hidden = false;
    this.shown = true;
    this.closeButton.focus();
  }

  close(): void {
    this.root.hidden = true;
    this.shown = false;
  }

  private draw(view: MissionBoardView): void {
    this.view = view;
    const doc = this.root.ownerDocument;
    const parts: HTMLElement[] = [];
    if (view.warnings.length > 0) {
      const list = div(doc, 'mission-board-warnings');
      list.append(...view.warnings.map((c) => this.card(c, view.pinned)));
      parts.push(list);
    }
    const main = div(doc, 'mission-board-main');
    main.append(view.main ? this.card(view.main, view.pinned) : div(doc, 'mission-board-empty', NOTHING_ON_BOARD));
    parts.push(main);
    if (view.requests.length > 0) {
      const list = div(doc, 'mission-board-requests');
      list.append(div(doc, 'mission-board-label', 'Requests'), ...view.requests.map((c) => this.card(c, view.pinned)));
      parts.push(list);
    }
    for (const [label, line, cls] of [['Today', view.today, 'today'], ['Tonight', view.tonight, 'tonight']] as const) {
      if (line === null) continue;
      const row = div(doc, `mission-board-line mission-board-${cls}`);
      row.append(div(doc, 'mission-board-label', label), div(doc, 'mission-board-text', line));
      parts.push(row);
    }
    this.body.replaceChildren(...parts);
  }

  /**
   * One card: its stars, title, who gives it, what, where, when and reward, then Pin (or Pinned). A mission's card always
   * has a when (missionCard: its limit, or "Any time"), and so has a person's (a story step or a daily ask, SP-6), which
   * pins by its own id; a warning has none, and no pin.
   */
  private card(c: MissionCard, pinned: PinId | null): HTMLElement {
    const doc = this.root.ownerDocument;
    const warning = c.kind === 'warning';
    const el = div(doc, `mission-card mission-card-${c.kind}${warning ? ' warning' : ''}`);
    if (c.stars > 0) el.append(div(doc, 'mission-card-stars', starsText(c.stars)));
    el.append(div(doc, 'mission-card-title', c.title));
    if (c.who !== null) el.append(div(doc, 'mission-card-who', `From ${c.who}`));
    el.append(div(doc, 'mission-card-what', c.what), div(doc, 'mission-card-where', `Where: ${c.where}`));
    if (c.when !== null) el.append(div(doc, 'mission-card-when', `When: ${c.when}`));
    if (c.reward !== null) el.append(div(doc, 'mission-card-reward', `Reward: ${c.reward}`));
    const id = c.id;
    if (warning || !isPinId(id)) return el;
    if (pinned === id) {
      el.append(div(doc, 'mission-card-pinned', 'Pinned'));
    } else {
      const pin = button(doc, 'mission-card-pin', 'Pin', () => {
        // The pressed button goes with the redraw, so the focus goes back to Close.
        if (this.view) this.draw({ ...this.view, pinned: id });
        this.closeButton.focus();
        this.onPin(id);
      });
      pin.setAttribute('data-pin', id);
      el.append(pin);
    }
    return el;
  }
}

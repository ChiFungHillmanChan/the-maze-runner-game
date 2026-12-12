import { tr, trIn } from '../core/i18n';
import type { NpcId } from '../people/cast';
import { BOARD_TAB_IDS, type BoardTab, type DutyBoardView, type RosterCard } from '../story/dutyBoard';
import type { NightSixChoice, NightSixView } from '../story/nightSix';
import { fill } from '../story/patches';
import type { MessageId } from '../story/script/s8';
import { BOARD_LINES } from '../story/script/s18';
import { plainLine } from '../story/script/s9';
import { scrub } from './scrub';

// The duty board (beta spec §5, §17.5–§17.6): a cork board in the mission board's Lantern & Paper shell, read at the
// board by the kitchen. Four paper tags (Today, Patch notes, Roster, Message); on night 6, once asked, the question
// card in their place. It draws DutyBoardView (story/dutyBoard) and decides nothing itself: a cut, a Don't, a Wait, a
// message and a pinned choice are handed back (onCut, onDont, onWait, onMessage, onPick) and the game redraws it
// (update). While it is open the run is held under it and the mouse is free; E or Esc are Game's, as for the old
// mission board. Keyboard: Tab moves through its buttons, Left and Right move between the tags. In touch mode every
// button is 44 px (17-duty-board.css).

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

/** The dev's tick beside a TODO line done, from the next lunch. */
export const TICK = '✓';

export class DutyBoardPanel {
  onClose: () => void = () => {};
  /** Cut on the confirm: `id` goes to `_cut/`. */
  onCut: (id: NpcId) => void = () => {};
  /** Don't on the confirm (on day 6: the refused cut). */
  onDont: () => void = () => {};
  /** Wait on the full-roster banner: the one waiting sits with the reserves. */
  onWait: () => void = () => {};
  onMessage: (id: MessageId) => void = () => {};
  /** Pin it on night 6's question. */
  onPick: (choice: NightSixChoice) => void = () => {};
  private readonly root: HTMLElement;
  private readonly headingEl: HTMLElement;
  private readonly tabsEl: HTMLElement;
  private readonly body: HTMLElement;
  private readonly closeButton: HTMLButtonElement;
  private view: DutyBoardView | null = null;
  private shown = false;
  private current: BoardTab = 'today';
  private confirming: NpcId | null = null;
  private picking = false;
  private choice: NightSixChoice | null = null;

  constructor(root: HTMLElement) {
    const doc = root.ownerDocument;
    this.root = div(doc, 'mission-board duty-board');
    this.root.hidden = true;
    const sheet = this.root.appendChild(div(doc, 'mission-board-sheet duty-board-sheet'));
    const head = sheet.appendChild(div(doc, 'mission-board-head'));
    this.headingEl = head.appendChild(div(doc, 'mission-board-heading'));
    this.closeButton = head.appendChild(button(doc, 'mission-board-close', 'Close', () => {
      this.close();
      this.onClose();
    }));
    this.tabsEl = sheet.appendChild(div(doc, 'duty-tabs'));
    this.tabsEl.setAttribute('role', 'tablist');
    this.tabsEl.addEventListener('keydown', (e) => {
      const k = (e as KeyboardEvent).key;
      if (k !== 'ArrowLeft' && k !== 'ArrowRight') return;
      e.preventDefault();
      const at = BOARD_TAB_IDS.indexOf(this.current), n = BOARD_TAB_IDS.length;
      this.show(BOARD_TAB_IDS[(at + (k === 'ArrowRight' ? 1 : n - 1)) % n], true);
    });
    this.body = sheet.appendChild(div(doc, 'mission-board-body duty-board-body'));
    // A tap or click beside the sheet closes the board as Close does (review UI-1).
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

  /** The tag on show. */
  get tab(): BoardTab {
    return this.current;
  }

  /** Shows `view` under `heading` on `tab` (Today by default); Close takes the focus. */
  open(view: DutyBoardView, heading: string, tab: BoardTab = 'today'): void {
    this.headingEl.textContent = heading;
    this.current = tab;
    this.confirming = null;
    this.picking = false;
    this.choice = null;
    this.draw(view);
    this.root.hidden = false;
    this.shown = true;
    this.closeButton.focus();
  }

  /** Redraws on `view`, on the same tag (after a cut, a message, a pick). */
  update(view: DutyBoardView): void {
    this.draw(view);
  }

  /** Turns to `tab`; `focus` puts the focus on its tag (the arrow keys). */
  show(tab: BoardTab, focus = false): void {
    this.current = tab;
    this.confirming = null;
    this.picking = false;
    if (this.view) this.draw(this.view);
    if (focus) (this.tabsEl.querySelector?.('.duty-tab.on') as HTMLElement | null)?.focus();
  }

  close(): void {
    this.root.hidden = true;
    this.shown = false;
  }

  private draw(view: DutyBoardView): void {
    this.view = view;
    const doc = this.root.ownerDocument;
    this.root.className = view.question ? 'mission-board duty-board asking' : 'mission-board duty-board';
    if (view.question) {
      this.tabsEl.hidden = true;
      this.body.replaceChildren(this.question(doc, view.question, view.roster.waiting));
      return;
    }
    this.tabsEl.hidden = false;
    this.tabsEl.replaceChildren(...view.tabs.map((t) => {
      const on = t.id === this.current;
      const b = button(doc, `duty-tab${on ? ' on' : ''}`, t.label, () => this.show(t.id));
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(on));
      b.setAttribute('data-tab', t.id);
      return b;
    }));
    const parts = this.current === 'today' ? this.today(doc, view)
      : this.current === 'notes' ? this.notes(doc, view)
        : this.current === 'roster' ? this.roster(doc, view) : this.message(doc, view);
    this.body.replaceChildren(...parts);
  }

  private today(doc: Document, view: DutyBoardView): HTMLElement[] {
    const parts: HTMLElement[] = [];
    if (view.todo.note !== null) parts.push(div(doc, 'duty-dev-note', view.todo.note));
    for (const card of view.todo.cards) {
      const el = div(doc, 'duty-todo');
      el.append(div(doc, 'duty-todo-head', card.head), ...card.lines.map((l) => {
        const line = div(doc, `duty-todo-line${l.done ? ' done' : ''}${l.ticked ? ' ticked' : ''}`);
        line.append(div(doc, 'duty-tick', l.ticked ? TICK : ''), div(doc, 'duty-todo-text', scrub(tr(l.text))));
        const progress = l.done && !l.ticked ? tr('Done') : l.expired ? tr('Too late.') : l.progress;
        if (progress) line.append(div(doc, 'duty-progress', progress));
        return line;
      }));
      parts.push(el);
    }
    for (const [line, cls] of [[view.today, 'today'], [view.tonight, 'tonight']] as const) {
      if (line === null) continue;
      const row = div(doc, `mission-board-line duty-board-line mission-board-${cls}`);
      if (cls === 'today') row.append(div(doc, 'duty-optional', tr('Free time')));
      row.append(div(doc, 'mission-board-text', line));
      parts.push(row);
    }
    if (view.scrap !== null) parts.push(div(doc, 'duty-scrap', view.scrap)); // beta stage 10: the box's code, as the board has it
    return parts;
  }

  private notes(doc: Document, view: DutyBoardView): HTMLElement[] {
    return view.notes.map((n) => {
      const slip = div(doc, 'duty-slip');
      slip.append(div(doc, 'duty-slip-head', n.header), ...n.lines.map((l) => div(doc, `duty-slip-line${l.mine ? ' mine' : ''}`, scrub(l.text)))); // beta stage 10: blank squares
      return slip;
    });
  }

  private roster(doc: Document, view: DutyBoardView): HTMLElement[] {
    const r = view.roster, parts: HTMLElement[] = [];
    if (r.waiting !== null && !this.picking) {
      const full = div(doc, 'duty-roster-full');
      full.append(
        div(doc, 'duty-roster-full-text', BOARD_LINES.full),
        button(doc, 'duty-button duty-cut-start', BOARD_LINES.cutButton, () => {
          this.picking = true;
          this.draw(view);
        }),
        button(doc, 'duty-button duty-wait', BOARD_LINES.waitButton, () => this.onWait()),
      );
      parts.push(full);
    }
    const choosing = r.canCut && (r.waiting === null || this.picking);
    if (choosing && this.confirming === null) parts.push(div(doc, 'duty-pick-hint', BOARD_LINES.pick));
    if (this.confirming !== null) {
      const who = r.cards.find((c) => c.id === this.confirming);
      const confirm = div(doc, 'duty-confirm');
      const id = this.confirming;
      confirm.append(
        div(doc, 'duty-confirm-text', fill(BOARD_LINES.cutConfirm, { person: who?.name ?? '' })),
        // Cut someone from the game, not the chain at the lift (whose touch button reads the bare "Cut"): its own word,
        // put in the language here, so the page translator leaves it be.
        Object.assign(button(doc, 'duty-button duty-confirm-cut', trIn('roster', BOARD_LINES.cut), () => {
          this.confirming = null;
          this.picking = false;
          this.onCut(id);
        }), { translate: false }),
        button(doc, 'duty-button duty-confirm-dont', BOARD_LINES.dont, () => {
          this.confirming = null;
          this.draw(view);
          this.onDont();
        }),
      );
      parts.push(div(doc, 'duty-pick-hint', 'You can refuse. A cut rules out Everyone.'), confirm);
    }
    const grid = div(doc, 'duty-roster');
    grid.append(...r.cards.map((c) => this.card(doc, view, c, choosing)));
    parts.push(grid);
    if (r.reserves.length > 0) {
      const strip = div(doc, 'duty-reserves');
      strip.append(div(doc, 'duty-reserves-label', BOARD_LINES.waiting), ...r.reserves.map((n) => div(doc, 'duty-reserve', scrub(n))));
      parts.push(strip);
    }
    return parts;
  }

  private card(doc: Document, view: DutyBoardView, c: RosterCard, choosing: boolean): HTMLElement {
    const cls = `duty-card ${c.kind}${this.confirming !== null && c.id === this.confirming ? ' picked' : ''}`;
    const pick = choosing && c.cuttable && c.id !== null;
    const id = c.id;
    const el = pick
      ? button(doc, `${cls} cuttable`, '', () => {
        this.confirming = id;
        this.draw(view);
      })
      : div(doc, cls);
    if (c.name !== null) el.append(div(doc, 'duty-card-name', scrub(c.name)));
    if (c.job !== null) el.append(div(doc, 'duty-card-job', c.job));
    if (c.stamp !== null) el.append(div(doc, 'duty-stamp', c.stamp));
    if (c.kind === 'empty') el.append(div(doc, 'duty-pin'));
    return el;
  }

  private message(doc: Document, view: DutyBoardView): HTMLElement[] {
    const m = view.message;
    const list = div(doc, 'duty-msg-slips');
    list.append(...m.slips.map((s) => {
      const b = button(doc, 'duty-button duty-msg-pick', s.text, () => this.onMessage(s.id));
      b.disabled = !m.canLeave;
      if (m.canLeave && m.risky?.includes(s.id)) b.className += ' duty-msg-risk';
      b.setAttribute('data-msg', s.id);
      return b;
    }));
    const pinned = m.pinned.map((p) => {
      const el = div(doc, 'duty-msg');
      el.append(div(doc, 'duty-msg-text', scrub(tr(p.text))));
      if (p.reply !== null) el.append(div(doc, 'duty-reply', p.reply));
      return el;
    });
    const warning = m.canLeave && m.risky?.length
      ? [div(doc, 'duty-pick-hint duty-msg-warning', '⚠ These messages could end the test at 21:00.')] : [];
    return [...warning, list, ...pinned];
  }

  private question(doc: Document, q: NightSixView, waiting: string | null): HTMLElement {
    const card = div(doc, 'duty-question');
    card.append(div(doc, 'duty-q-intro', plainLine(q.intro)), div(doc, 'duty-q-ask', q.ask));
    if (waiting !== null) {
      const full = div(doc, 'duty-roster-full');
      full.append(
        div(doc, 'duty-roster-full-text', scrub(waiting)),
        button(doc, 'duty-button duty-wait', tr('Add to reserves'), () => this.onWait()),
      );
      card.append(full);
    }
    for (const c of q.choices) {
      const row = div(doc, `duty-q-row${c.greyed !== null ? ' greyed' : ''}`);
      const b = button(doc, `duty-button duty-q-choice${this.choice === c.id ? ' on' : ''}`, c.text, () => {
        this.choice = c.id;
        if (this.view) this.draw(this.view);
      });
      b.disabled = c.greyed !== null;
      b.setAttribute('data-choice', c.id);
      row.append(b);
      if (c.greyed !== null) row.append(div(doc, 'duty-q-reason', c.greyed));
      card.append(row);
    }
    const pin = button(doc, 'duty-button duty-q-pin', q.pin, () => {
      if (this.choice !== null) this.onPick(this.choice);
    });
    pin.disabled = this.choice === null;
    card.append(pin);
    return card;
  }
}

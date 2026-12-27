import type { Guide, GuideStep } from '../game/guide';
import type { TaskPanelState } from './taskHud';

// The HUD's Today card (docs/superpowers/specs/2026-11-29-guide-design.md §4), in the top-left stack where the story's
// objective card stood, and with its classes, so the stack's layout and the sheets' step-aside hold: the label (`Today`
// or `Now`), the title, the steps (done struck, the one now in the accent with its count and a rhythm's beat dot, those
// to come muted), the how keycap and the where line. While it shows a task it carries the task panel's bar and beat
// too (TaskHud's state), and the panel itself hides. Every part is written only when what it shows changes.

/** The most steps a card shows: the longest task's (people/tasks), and room for no more. */
export const CARD_STEPS = 4;

const div = (doc: Document, className: string, text = ''): HTMLDivElement =>
  Object.assign(doc.createElement('div'), { className, textContent: text });

/** The how line's parts: the words before the key, the key on its cap, and the words after. A touch verb is the cap itself. */
export function howParts(how: string): { pre: string; key: string; post: string } {
  const words = how.split(' '), k = words.indexOf('E');
  if (k < 0) return { pre: '', key: how, post: '' };
  return { pre: words.slice(0, k).join(' '), key: 'E', post: words.slice(k + 1).join(' ') };
}

/** The hows that are the Use key and nothing more, as its keycap or as the touch button's verb. */
const USE_KEYS: ReadonlySet<string> = new Set(['E', 'Use', 'Read', 'Work']);

/**
 * The how line `g` shows: its own, but the plain Use key only while the key would do something (`usable`: the HUD has a
 * prompt up). It stood on the card from the far side of the Yard, and first-time players pressed E at people, boards and
 * walls that did not answer yet (blind play, round 6). A task's stays: how its work is done is told on the way there.
 */
export const howShown = (g: Guide | null, usable: boolean): string | null =>
  g === null || (!usable && g.source !== 'task' && g.how !== null && USE_KEYS.has(g.how)) ? null : g.how;

/** One step's row and what it shows. */
interface Row {
  root: HTMLElement;
  text: HTMLElement;
  count: HTMLElement;
  beat: HTMLElement;
  shown: { hidden: boolean; text: string; state: string; count: string; beat: boolean };
}

export class GuideCard {
  readonly root: HTMLElement;
  private readonly label: HTMLElement;
  private readonly title: HTMLElement;
  private readonly tip: HTMLElement;
  private readonly lead: HTMLElement;
  private readonly mystery: HTMLElement;
  private readonly rows: Row[] = [];
  private readonly bar: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly foot: HTMLElement;
  private readonly howEl: HTMLElement;
  private readonly howPre: HTMLElement;
  private readonly howKey: HTMLElement;
  private readonly howPost: HTMLElement;
  private readonly whereEl: HTMLElement;
  /** The guide drawn last: the same one again skips every part. */
  private guide: Guide | null = null;
  /** Which row is the step now, for the beat's pulse; -1 for none. */
  private nowRow = -1;
  private readonly shown = {
    hidden: true, label: '', title: '', how: null as string | null, where: null as string | null, foot: false,
    bar: false, fill: '', beat: '', flash: '', minimized: false,
  };

  constructor(doc: Document) {
    this.root = div(doc, 'hud-objective hud-chip');
    this.root.hidden = true;
    this.tip = this.root.appendChild(div(doc, 'hud-field-tip'));
    this.label = this.root.appendChild(div(doc, 'hud-objective-label'));
    this.title = this.root.appendChild(div(doc, 'hud-objective-text'));
    this.title.hidden = true; // as shown.title '' says
    const list = this.root.appendChild(div(doc, 'hud-guide-steps'));
    for (let i = 0; i < CARD_STEPS; i++) {
      const root = list.appendChild(div(doc, 'hud-guide-step'));
      root.hidden = true;
      const text = root.appendChild(div(doc, 'hud-guide-step-text'));
      const count = root.appendChild(div(doc, 'hud-guide-step-count'));
      count.hidden = true;
      const beat = root.appendChild(div(doc, 'hud-guide-beat'));
      beat.hidden = true;
      this.rows.push({ root, text, count, beat, shown: { hidden: true, text: '', state: '', count: '', beat: false } });
    }
    this.bar = this.root.appendChild(div(doc, 'hud-guide-bar'));
    this.fill = this.bar.appendChild(div(doc, 'hud-guide-fill'));
    this.bar.hidden = true;
    this.foot = this.root.appendChild(div(doc, 'hud-guide-foot'));
    this.foot.hidden = true;
    this.howEl = this.foot.appendChild(div(doc, 'hud-guide-how'));
    this.howPre = this.howEl.appendChild(div(doc, 'hud-guide-how-words'));
    this.howKey = this.howEl.appendChild(div(doc, 'hud-guide-key'));
    this.howPost = this.howEl.appendChild(div(doc, 'hud-guide-how-words'));
    this.howEl.hidden = true;
    this.whereEl = this.foot.appendChild(div(doc, 'hud-guide-where'));
    this.whereEl.hidden = true;
    this.lead = this.root.appendChild(div(doc, 'hud-field-lead'));
    this.mystery = this.root.appendChild(div(doc, 'hud-field-mystery'));
    this.tip.hidden = this.lead.hidden = this.mystery.hidden = true;
  }

  /**
   * The card for `guide` (null hides it), its where line (`↙ woodpile · 50 m`, or null), and while it shows a task the
   * task panel's state (its bar, beat and flash, live every frame). `usable` as howShown has it. Cheap every frame.
   */
  update(guide: Guide | null, where: string | null, task: TaskPanelState | null, compact = false, usable = true): void {
    const shown = this.shown;
    // An urgent "Now" and a task with its live progress never fold, even mid-sprint.
    const minimized = compact && guide?.label === 'Today' && guide.source !== 'task';
    if (minimized !== shown.minimized) this.root.classList.toggle('minimized', (shown.minimized = minimized));
    if (guide !== this.guide) {
      const split = (g: Guide | null): boolean => g?.source === 'todo' && g.steps.some((s) => s.state === 'todo' && s.count !== undefined);
      if (split(guide) !== split(this.guide)) this.root.classList.toggle('checklist', split(guide));
      if (guide?.tip !== this.guide?.tip) this.note(this.tip, guide?.tip);
      if (guide?.lead !== this.guide?.lead) this.note(this.lead, guide?.lead);
      if (guide?.mystery !== this.guide?.mystery) this.note(this.mystery, guide?.mystery);
      this.guide = guide;
      this.draw(guide);
    }
    if (guide) this.drawHow(howShown(guide, usable));
    const w = guide ? where : null;
    if (w !== shown.where) {
      if ((w === null) !== (shown.where === null)) this.whereEl.hidden = w === null;
      if (w !== null) this.whereEl.textContent = w;
      shown.where = w;
    }
    const foot = guide !== null && (shown.how !== null || w !== null);
    if (foot !== shown.foot) this.foot.hidden = !(shown.foot = foot);
    this.live(guide?.source === 'task' ? task : null);
  }

  private note(el: HTMLElement, text?: string): void {
    el.hidden = !text;
    el.textContent = text ?? '';
  }

  private draw(g: Guide | null): void {
    const shown = this.shown;
    const hidden = g === null;
    if (hidden !== shown.hidden) this.root.hidden = shown.hidden = hidden;
    if (!g) return;
    if (g.label !== shown.label) this.label.textContent = shown.label = g.label;
    if (g.title !== shown.title) {
      if ((g.title === '') !== (shown.title === '')) this.title.hidden = g.title === '';
      this.title.textContent = shown.title = g.title;
    }
    this.nowRow = -1;
    this.rows.forEach((row, i) => {
      const step: GuideStep | undefined = g.steps[i];
      if (step?.state === 'now') this.nowRow = i;
      this.drawRow(row, step);
    });
  }

  private drawHow(how: string | null): void {
    const shown = this.shown;
    if (how === shown.how) return;
    if ((how === null) !== (shown.how === null)) this.howEl.hidden = how === null;
    shown.how = how;
    if (how === null) return;
    const { pre, key, post } = howParts(how);
    this.howPre.textContent = pre;
    this.howPre.hidden = pre === '';
    this.howKey.textContent = key;
    this.howPost.textContent = post;
    this.howPost.hidden = post === '';
  }

  private drawRow(row: Row, step: GuideStep | undefined): void {
    const s = row.shown, hidden = step === undefined;
    if (hidden !== s.hidden) row.root.hidden = s.hidden = hidden;
    if (!step) return;
    if (step.text !== s.text) row.text.textContent = s.text = step.text;
    if (step.state !== s.state) row.root.className = `hud-guide-step ${(s.state = step.state)}`;
    const count = step.count ?? '';
    if (count !== s.count) {
      if ((count === '') !== (s.count === '')) row.count.hidden = count === '';
      if (count !== '') row.count.textContent = count;
      s.count = count;
    }
    const beat = step.beat === true;
    if (beat !== s.beat) row.beat.hidden = !(s.beat = beat);
  }

  /** The task's live parts: the bar's fill, the beat dot's pulse on the step now, and a count's flash. */
  private live(t: TaskPanelState | null): void {
    const shown = this.shown;
    const bar = t !== null;
    if (bar !== shown.bar) this.bar.hidden = !(shown.bar = bar);
    const fill = t ? Math.min(1, Math.max(0, t.fill)).toFixed(3) : '';
    if (fill !== shown.fill && t) this.fill.style.transform = `scaleX(${fill})`;
    shown.fill = fill;
    const row = this.nowRow >= 0 ? this.rows[this.nowRow] : null;
    const beat = t && t.beat !== null && row?.shown.beat ? `${this.nowRow}|${t.beat.toFixed(2)}|${t.inBeat}` : '';
    if (beat !== shown.beat) {
      shown.beat = beat;
      if (row && t && t.beat !== null && beat !== '') {
        row.beat.style.opacity = (0.3 + 0.7 * t.beat).toFixed(2);
        row.beat.style.transform = `scale(${(0.6 + 0.5 * t.beat).toFixed(2)})`;
        row.beat.classList.toggle('on', t.inBeat);
      }
    }
    const flash = t?.flash ?? '';
    if (flash !== shown.flash) {
      shown.flash = flash;
      this.root.classList.toggle('hit', flash === 'hit');
      this.root.classList.toggle('miss', flash === 'miss');
    }
  }
}

import { Layer, button, el } from './menus';

// Report a Problem, from the title: the player says what went wrong, sees what goes with it, and either opens the
// report on the game's GitHub page with the text filled in, or copies it to send another way. Nothing leaves the page
// until one of those two buttons is pressed, and the page itself sends nothing: there is no server behind the game.

/** Where a report would be opened: a new issue on the game's repository. */
export const REPORT_URL = 'https://github.com/ChiFungHillmanChan/the-maze-runner-game/issues/new';
/**
 * Whether the panel offers to open the report there. The repository is private now, so its issue page answers a player
 * with a 404: the panel offers Copy report alone until the game has a public place to take reports (the owner's call).
 */
export const REPORT_OPENS_LINK = false;
/** The most a report's own words may run to, so the link GitHub is opened with stays a link a browser will follow. */
export const REPORT_MAX = 1500;
/** The longest a report's title runs before it is cut. */
const TITLE_MAX = 70;

export const REPORT_HEADING = 'Report a Problem';
export const REPORT_LINE = REPORT_OPENS_LINK
  ? 'Say what went wrong and what you expected instead. The report opens on GitHub, where anyone can read it, so leave out anything private.'
  : 'Say what went wrong and what you expected instead, then copy the report to send it on. Leave out anything private.';
export const REPORT_FACTS_HEADING = 'Goes with your report';
export const REPORT_COPIED = 'Copied. Paste it wherever you send it.';
export const REPORT_NOT_COPIED = "This browser wouldn't copy it. Select the text below instead.";

/** What a report says about the page it came from. Nothing here names the player. */
export interface ReportFacts {
  /** The commit the page was built from. */
  build: string;
  /** The graphics chip and the preset in use. */
  graphics: string;
  /** The window's size and pixel ratio. */
  screen: string;
  /** 'Touch' or 'Keyboard and mouse'. */
  controls: string;
  /** The furthest run's slot, day and seed, or 'None'. */
  run: string;
  /** The browser as it names itself. */
  browser: string;
}

/** The facts as the panel lists them and as the report carries them, as [label, value]. */
export function factRows(f: ReportFacts): [string, string][] {
  return [['Build', f.build], ['Graphics', f.graphics], ['Screen', f.screen], ['Controls', f.controls], ['Latest run', f.run], ['Browser', f.browser]];
}

/** The player's words, trimmed and held to REPORT_MAX. */
const said = (what: string): string => what.trim().slice(0, REPORT_MAX);

/** The report as text: the player's words, then a line per fact. */
export function reportText(what: string, f: ReportFacts): string {
  return [said(what) || '(nothing written)', '', ...factRows(f).map(([label, value]) => `${label}: ${value}`)].join('\n');
}

/** The report's title: the first line of the player's words, cut at a word where it runs long; 'Problem report' with none. */
export function reportTitle(what: string): string {
  const first = said(what).split('\n')[0].trim();
  if (first === '') return 'Problem report';
  if (first.length <= TITLE_MAX) return first;
  const cut = first.slice(0, TITLE_MAX);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 20 ? cut.lastIndexOf(' ') : TITLE_MAX)}…`;
}

/** The longest link the panel opens: GitHub turns away an address much past 8,000 characters. */
export const LINK_MAX = 6000;
/** Ends the words in a link that had to be cut to fit. */
export const LINK_CUT = '… (cut to fit the link: Copy report has all of it)';

/**
 * The link that opens the report as a new issue, its title and text filled in. A letter outside plain English takes up
 * to nine characters of a link, so long words in such a script are cut to the most that fits LINK_MAX, and say so.
 */
export function reportLink(what: string, f: ReportFacts): string {
  const title = reportTitle(what);
  const link = (words: string): string => `${REPORT_URL}?${new URLSearchParams({ title, body: reportText(words, f) })}`;
  const whole = link(what);
  if (whole.length <= LINK_MAX) return whole;
  // By whole characters, never half of a pair. The most of them that fits, found by halving.
  const letters = Array.from(said(what));
  let fits = 0;
  for (let lo = 0, hi = letters.length; lo <= hi;) {
    const mid = (lo + hi) >> 1;
    if (link(letters.slice(0, mid).join('') + LINK_CUT).length <= LINK_MAX) [fits, lo] = [mid, mid + 1];
    else hi = mid - 1;
  }
  return link(letters.slice(0, fits).join('') + LINK_CUT);
}

export interface ReportActions {
  /** The facts as they are now, read each time the panel opens or a button is pressed. */
  facts(): ReportFacts;
  /** Opens `url` in a new tab, in the press's gesture. */
  openLink(url: string): void;
  /** Puts `text` on the clipboard; rejects where the browser will not. */
  copy(text: string): Promise<void>;
}

/**
 * The panel: the heading, a line on what to write and where it goes, the field, the facts that go with it, then Open
 * on GitHub, Copy report and Back. A copy that the browser refuses shows the whole report in a box to select by hand.
 * Escape closes it wherever the focus is, and the focus goes back to what opened it.
 */
export class ReportPanel extends Layer {
  private readonly what: HTMLTextAreaElement;
  private readonly facts: HTMLElement;
  private readonly status: HTMLElement;
  private readonly whole: HTMLTextAreaElement;
  private readonly box: HTMLElement;
  /** What had the keyboard's focus when the panel opened: it gets it back. */
  private opener: HTMLElement | null = null;

  constructor(uiRoot: HTMLElement, private readonly a: ReportActions) {
    super(uiRoot, 'menu-report');
    const doc = this.doc;
    const box = this.box = el(doc, 'div', 'menu-box report-box');
    box.tabIndex = -1; // takes the focus in touch mode, where focusing the field would bring the keyboard up over the panel
    this.what = Object.assign(el(doc, 'textarea', 'report-field report-what'), { rows: 5, maxLength: REPORT_MAX, placeholder: 'What happened, and what did you expect?' });
    this.what.setAttribute('aria-label', 'What happened');
    this.facts = el(doc, 'dl', 'report-facts');
    this.status = el(doc, 'p', 'report-status');
    this.status.setAttribute('role', 'status');
    this.whole = Object.assign(el(doc, 'textarea', 'report-field report-whole'), { rows: 6, readOnly: true });
    this.whole.setAttribute('aria-label', 'The whole report');
    this.whole.hidden = true;
    const row = el(doc, 'div', 'menu-row');
    row.append(
      ...(REPORT_OPENS_LINK ? [button(doc, 'Open on GitHub', () => a.openLink(reportLink(this.what.value, a.facts())), 'menu-button menu-primary')] : []),
      button(doc, 'Copy report', () => this.copy(), REPORT_OPENS_LINK ? undefined : 'menu-button menu-primary'),
      button(doc, 'Back', () => this.hide()),
    );
    box.append(
      el(doc, 'h2', 'menu-heading', REPORT_HEADING),
      el(doc, 'p', 'report-line', REPORT_LINE),
      this.what,
      el(doc, 'h3', 'menu-subheading report-facts-heading', REPORT_FACTS_HEADING),
      this.facts,
      row,
      this.status,
      this.whole,
    );
    this.root.append(box);
    // On the document, not the panel: after a click on the dimmed page around it the focus is nowhere in the panel.
    doc.addEventListener('keydown', (e) => {
      if (!this.isOpen || (e as KeyboardEvent).key !== 'Escape') return;
      e.preventDefault();
      this.hide();
    });
  }

  /** Up with the facts as they are now. What was written before stays, so a report can be finished after a look elsewhere. */
  open(): void {
    this.facts.replaceChildren(...factRows(this.a.facts()).flatMap(([label, value]) => [el(this.doc, 'dt', '', label), el(this.doc, 'dd', '', value)]));
    this.status.textContent = '';
    this.whole.hidden = true;
    const active = this.doc.activeElement as HTMLElement | null;
    this.opener = active && typeof active.focus === 'function' ? active : null;
    this.reveal();
    // Ready to type, except in touch mode: there the field is tapped when the words are ready.
    (this.doc.documentElement?.classList?.contains('touch-input') ? this.box : this.what).focus();
  }

  override hide(): void {
    if (!this.isOpen) return;
    super.hide();
    const back = this.opener;
    this.opener = null;
    if (back?.isConnected) back.focus();
  }

  private copy(): void {
    const text = reportText(this.what.value, this.a.facts());
    this.a.copy(text).then(
      () => {
        this.whole.hidden = true;
        this.status.textContent = REPORT_COPIED;
      },
      () => {
        this.whole.value = text;
        this.whole.hidden = false;
        this.status.textContent = REPORT_NOT_COPIED;
        this.whole.select();
      },
    );
  }
}

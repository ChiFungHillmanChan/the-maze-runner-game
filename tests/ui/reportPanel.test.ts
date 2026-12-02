import { afterEach, expect, test, vi } from 'vitest';
import {
  LINK_CUT, LINK_MAX, REPORT_COPIED, REPORT_LINE, REPORT_MAX, REPORT_NOT_COPIED, REPORT_OPENS_LINK, REPORT_URL, ReportPanel, factRows, reportLink, reportText, reportTitle,
  type ReportFacts,
} from '../../src/ui/reportPanel';

// Report a Problem's text and link, which are pure: what goes with a report, and how it reaches GitHub.

const FACTS: ReportFacts = {
  build: 'a1b2c3d', graphics: 'Apple M5 · Auto (High)', screen: '1440 × 900 at 2×', controls: 'Keyboard and mouse', run: 'Slot 1 · Day 14 · seed 7',
  browser: 'Mozilla/5.0 (test)',
};

test('the facts are listed in one order, in the panel and in the report', () => {
  expect(factRows(FACTS).map(([label]) => label)).toEqual(['Build', 'Graphics', 'Screen', 'Controls', 'Latest run', 'Browser']);
  expect(reportText('The east gate stayed shut at dawn.', FACTS)).toBe([
    'The east gate stayed shut at dawn.', '',
    'Build: a1b2c3d', 'Graphics: Apple M5 · Auto (High)', 'Screen: 1440 × 900 at 2×', 'Controls: Keyboard and mouse', 'Latest run: Slot 1 · Day 14 · seed 7',
    'Browser: Mozilla/5.0 (test)',
  ].join('\n'));
});

test('a report with nothing written still carries the facts, and says nothing was written', () => {
  expect(reportText('   \n ', FACTS).split('\n')[0]).toBe('(nothing written)');
  expect(reportTitle('  ')).toBe('Problem report');
});

test('the title is the first line, cut at a word where it runs long', () => {
  expect(reportTitle('The gate stayed shut.\nIt was dawn.')).toBe('The gate stayed shut.');
  const long = 'The east gate stayed shut at dawn and nobody in the base seemed to notice that it had happened at all';
  const title = reportTitle(long);
  expect(title.length).toBeLessThanOrEqual(71);
  expect(title.endsWith('…')).toBe(true);
  expect(long.startsWith(title.slice(0, -1))).toBe(true);
  expect(title.slice(0, -1).endsWith(' ')).toBe(false);
});

test('the link opens a new issue on the game\'s repository with the title and the text filled in', () => {
  const link = new URL(reportLink('The gate stayed shut.', FACTS));
  expect(`${link.origin}${link.pathname}`).toBe(REPORT_URL);
  expect(REPORT_URL).toMatch(/^https:\/\/github\.com\/[^/]+\/[^/]+\/issues\/new$/);
  expect(link.searchParams.get('title')).toBe('The gate stayed shut.');
  expect(link.searchParams.get('body')).toBe(reportText('The gate stayed shut.', FACTS));
});

test('the words are held to REPORT_MAX', () => {
  const text = reportText('x'.repeat(REPORT_MAX * 3), FACTS);
  expect(text.split('\n')[0].length).toBe(REPORT_MAX);
  // Plain English at full length still fits a link whole.
  const link = reportLink('x'.repeat(REPORT_MAX), FACTS);
  expect(link.length).toBeLessThanOrEqual(LINK_MAX);
  expect(new URL(link).searchParams.get('body')).toBe(text);
});

test('words in a script that takes more of a link are cut to fit it, by whole characters, and say so', () => {
  for (const letter of ['é', '迷', '🧱']) {
    const link = reportLink(letter.repeat(REPORT_MAX), FACTS);
    expect(link.length, letter).toBeLessThanOrEqual(LINK_MAX);
    const words = new URL(link).searchParams.get('body')!.split('\n')[0];
    expect(words.endsWith(LINK_CUT), letter).toBe(true);
    const kept = words.slice(0, -LINK_CUT.length);
    expect(kept.length, letter).toBeGreaterThan(100);
    expect(kept, letter).toBe(letter.repeat(Array.from(kept).length)); // no half of a pair, no stray character
    // As much as fits: one more character would not.
    const more = new URLSearchParams({ title: reportTitle(letter.repeat(REPORT_MAX)), body: reportText(kept + letter + LINK_CUT, FACTS) });
    expect(`${REPORT_URL}?${more}`.length, letter).toBeGreaterThan(LINK_MAX);
  }
  // The facts always come through whole.
  expect(new URL(reportLink('迷'.repeat(REPORT_MAX), FACTS)).searchParams.get('body')).toContain('Browser: Mozilla/5.0 (test)');
});

// The panel itself, on just enough of a DOM to open it, press its buttons and send it a key (Node has none).

type Listener = (e: { key?: string; preventDefault(): void; stopPropagation(): void }) => void;

class El {
  className = '';
  textContent = '';
  hidden = false;
  type = '';
  value = '';
  tabIndex = 0;
  isConnected = true;
  selected = false;
  kids: El[] = [];
  parent: El | null = null;
  private readonly listeners = new Map<string, Listener[]>();
  constructor(readonly ownerDocument: Doc | null, readonly tag = 'div') {}
  readonly classList = { contains: (c: string): boolean => this.has(c) };
  setAttribute(): void {}
  appendChild(c: El): El {
    c.parent = this;
    this.kids.push(c);
    return c;
  }
  append(...cs: El[]): void {
    cs.forEach((c) => this.appendChild(c));
  }
  replaceChildren(...cs: El[]): void {
    this.kids = [];
    this.append(...cs);
  }
  addEventListener(type: string, fn: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  /** Fires `type` here, then up the tree to the document. */
  fire(type: string, key?: string): void {
    const e = { key, preventDefault() {}, stopPropagation() {} };
    for (let at: El | null = this; at; at = at.parent) for (const fn of at.listeners.get(type) ?? []) fn(e);
  }
  all(): El[] {
    return this.kids.flatMap((k) => [k, ...k.all()]);
  }
  find(pred: (e: El) => boolean): El {
    const hit = this.all().find(pred);
    if (!hit) throw new Error('not found');
    return hit;
  }
  has(cls: string): boolean {
    return this.className.split(' ').includes(cls);
  }
  contains(o: El): boolean {
    return o === this || this.kids.some((k) => k.contains(o));
  }
  click(): void {
    this.fire('click');
  }
  focus(): void {
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
  }
  blur(): void {
    if (this.ownerDocument?.activeElement === this) this.ownerDocument.activeElement = null;
  }
  select(): void {
    this.selected = true;
  }
}

class Doc extends El {
  activeElement: El | null = null;
  readonly documentElement = new El(null, 'html');
  constructor() {
    super(null, 'document');
  }
  createElement(tag: string): El {
    return new El(this, tag);
  }
}

afterEach(() => void vi.unstubAllGlobals());

function panel(copy: () => Promise<void> = () => Promise.resolve()) {
  vi.stubGlobal('HTMLElement', El); // Layer.hide asks whether the focused thing is an element
  const doc = new Doc();
  const ui = doc.appendChild(new El(doc));
  // What opens the panel in the game: the title's entry, which has the focus as it is pressed.
  const opener = ui.appendChild(new El(doc, 'button'));
  const opened: string[] = [];
  const copied: string[] = [];
  const report = new ReportPanel(ui as unknown as HTMLElement, {
    facts: () => FACTS,
    openLink: (url) => void opened.push(url),
    copy: (text) => {
      copied.push(text);
      return copy();
    },
  });
  const root = ui.kids[1];
  const button = (text: string): El => root.find((e) => e.tag === 'button' && e.textContent === text);
  return {
    doc, report, root, opener, opened, copied, button,
    box: root.find((e) => e.has('report-box')),
    what: root.find((e) => e.has('report-what')),
    whole: root.find((e) => e.has('report-whole')),
    status: (): string => root.find((e) => e.has('report-status')).textContent,
    /** Opens it as a press of the title's entry does: the entry has the focus. */
    open: (): void => {
      opener.focus();
      report.open();
    },
  };
}

test('the panel opens with the facts listed and the field ready to type in', () => {
  const p = panel();
  expect(p.root.hidden).toBe(true);
  p.open();
  expect(p.root.hidden).toBe(false);
  const facts = p.root.find((e) => e.has('report-facts')).kids;
  expect(facts.map((e) => e.tag)).toEqual(Array.from({ length: 6 }, () => ['dt', 'dd']).flat());
  expect(facts.filter((e) => e.tag === 'dt').map((e) => e.textContent)).toEqual(factRows(FACTS).map(([label]) => label));
  expect(facts.filter((e) => e.tag === 'dd').map((e) => e.textContent)).toEqual(factRows(FACTS).map(([, value]) => value));
  expect(p.doc.activeElement).toBe(p.what);
  expect(p.root.all().filter((e) => e.tag === 'button').every((b) => b.type === 'button')).toBe(true);
});

test('in touch mode the panel takes the focus itself, so no keyboard comes up over it until the field is tapped', () => {
  const p = panel();
  p.doc.documentElement.className = 'touch-input';
  p.open();
  expect(p.doc.activeElement).toBe(p.box);
  expect(p.box.tabIndex).toBe(-1);
});

test('Escape closes the panel wherever the focus is, Back does too, and the focus goes back to what opened it', () => {
  const p = panel();
  p.open();
  p.what.fire('keydown', 'Escape');
  expect([p.root.hidden, p.doc.activeElement]).toEqual([true, p.opener]);
  // After a click on the dimmed page around the panel nothing in it has the focus: the key reaches only the document.
  p.open();
  p.doc.activeElement = null;
  p.doc.fire('keydown', 'Escape');
  expect([p.root.hidden, p.doc.activeElement]).toEqual([true, p.opener]);
  p.open();
  p.button('Back').click();
  expect([p.root.hidden, p.doc.activeElement]).toEqual([true, p.opener]);
  // Another key closes nothing, and Escape with the panel down is not the panel's.
  p.open();
  p.what.fire('keydown', 'Enter');
  expect(p.root.hidden).toBe(false);
  p.report.hide();
  p.doc.activeElement = null;
  p.doc.fire('keydown', 'Escape');
  expect(p.doc.activeElement).toBeNull();
});

test('with the repository private the panel offers Copy report alone, first, and says nothing of GitHub', () => {
  // Its issue page answers a player with a 404 (the repository went private), so the panel has no link to open.
  expect(REPORT_OPENS_LINK).toBe(false);
  const p = panel();
  p.open();
  const buttons = p.root.all().filter((e) => e.tag === 'button');
  expect(buttons.map((b) => b.textContent)).toEqual(['Copy report', 'Back']);
  expect(p.button('Copy report').has('menu-primary')).toBe(true);
  expect(REPORT_LINE).not.toMatch(/GitHub/);
  expect(REPORT_LINE).toMatch(/copy the report/);
  // The words stay for a second look.
  p.what.value = 'The gate stayed shut.';
  p.report.hide();
  p.open();
  expect(p.what.value).toBe('The gate stayed shut.');
  expect(p.opened).toEqual([]);
});

test('Copy report copies the whole report and says so; a refused copy shows it to select by hand', async () => {
  const ok = panel();
  ok.open();
  ok.what.value = 'The gate stayed shut.';
  ok.button('Copy report').click();
  await Promise.resolve();
  expect(ok.copied).toEqual([reportText('The gate stayed shut.', FACTS)]);
  expect([ok.status(), ok.whole.hidden]).toEqual([REPORT_COPIED, true]);

  const refused = panel(() => Promise.reject(new Error('no clipboard')));
  refused.open();
  refused.what.value = 'The gate stayed shut.';
  expect(refused.whole.hidden).toBe(true);
  refused.button('Copy report').click();
  await Promise.resolve();
  await Promise.resolve();
  expect([refused.status(), refused.whole.hidden, refused.whole.selected]).toEqual([REPORT_NOT_COPIED, false, true]);
  expect(refused.whole.value).toBe(reportText('The gate stayed shut.', FACTS));
  // Opened again, the box is put away.
  refused.report.hide();
  refused.open();
  expect([refused.status(), refused.whole.hidden]).toEqual(['', true]);
});

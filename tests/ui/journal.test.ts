import { expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { MapMemory } from '../../src/core/mapMemory';
import { newRun } from '../../src/core/rules';
import { createWorld, type World } from '../../src/core/world';
import type { PlayerState } from '../../src/game/player';
import { EMPTY_TAB, type MissionCard, type MissionsTabView } from '../../src/story/missionBoard';
import {
  Journal, PEOPLE_FIT_MAX, PEOPLE_FIT_MIN, PEOPLE_FIT_STEP, TAB_NAMES, TABS, fitPaged, lockedTabs, pageOfRow, tabCounts,
  type JournalStory, type JournalTab,
} from '../../src/ui/journal';
import type { PeopleRow } from '../../src/ui/peopleTab';

// The journal's tab counts and its refit when a web font lands, on a stand-in DOM (Node has none): it keeps class
// names, text, hidden, children, style properties and listeners, and measures every box as 0, so each fit takes its
// first size.

test('tabCounts gives Pages and Endings always, People and Missions only when there are any', () => {
  expect(tabCounts({ pagesHeld: 3, pagesTotal: 6, peopleMet: 9, missionsOpen: 2, endingsReached: 2 }))
    .toEqual({ pages: '3/6', people: '9', missions: '2', endings: '2/20' });
  expect(tabCounts({ pagesHeld: 0, pagesTotal: 6, peopleMet: 0, missionsOpen: 0, endingsReached: 0 })).toEqual({ pages: '0/6', endings: '0/20' });
});

test('the Endings tab is the last, named Endings, and never locked', () => {
  expect(TABS[TABS.length - 1]).toBe('endings');
  expect(TAB_NAMES.endings).toBe('Endings');
  for (const stage of [0, 1, 2, 3] as const) expect(lockedTabs(stage).has('endings')).toBe(false);
});

type Listener = (e?: unknown) => void;

/** Listeners by event type, as addEventListener and removeEventListener keep them. */
class Target {
  readonly listeners = new Map<string, Set<Listener>>();
  addEventListener(type: string, fn: Listener): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: Listener): void {
    this.listeners.get(type)?.delete(fn);
  }
  fire(type: string, e?: unknown): void {
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn(e);
  }
  count(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
}

class El extends Target {
  className = '';
  hidden = false;
  disabled = false;
  type = '';
  innerHTML = '';
  width = 0;
  height = 0;
  readonly clientWidth: number = 0;
  readonly clientHeight = 0;
  readonly offsetWidth = 0;
  readonly offsetHeight = 0;
  readonly scrollHeight = 0;
  kids: (El | null)[] = [];
  /** How many times textContent was written. */
  writes = 0;
  private text = '';
  readonly attrs: Record<string, string> = {};
  /** Every style property set, in order. */
  readonly props: [string, string][] = [];
  readonly style = { setProperty: (k: string, v: string) => void this.props.push([k, v]) };
  readonly classList = {
    toggle: (c: string, on?: boolean) => {
      const has = this.className.split(' ').includes(c);
      const want = on ?? !has;
      if (want && !has) this.className = `${this.className} ${c}`.trim();
      if (!want && has) this.className = this.className.split(' ').filter((x) => x !== c).join(' ');
      return want;
    },
    contains: (c: string) => this.className.split(' ').includes(c),
  };
  constructor(readonly tagName: string) {
    super();
  }
  get textContent(): string {
    return this.text;
  }
  set textContent(v: string) {
    this.text = v;
    this.writes++;
  }
  setAttribute(k: string, v: string): void {
    this.attrs[k] = v;
  }
  appendChild(c: El): El {
    this.kids.push(c);
    return c;
  }
  append(...cs: (El | null)[]): void {
    this.kids.push(...cs);
  }
  replaceChildren(...cs: El[]): void {
    this.kids = [...cs];
  }
  remove(): void {}
  blur(): void {}
  contains(): boolean {
    return false;
  }
  getContext(): object {
    return {};
  }
  /** The rows innerHTML last made (the Endings tab's), one stand-in each, kept while the HTML is the same. */
  private rowsOf = '';
  private rows: El[] = [];
  querySelectorAll(selector: string): El[] {
    if (selector !== '.endings-row') throw new Error(`the stand-in answers only '.endings-row', not ${selector}`);
    if (this.rowsOf !== this.innerHTML) {
      this.rowsOf = this.innerHTML;
      this.rows = [...this.innerHTML.matchAll(/class="endings-row( [a-z]+)?"/g)].map(() => new El('div'));
    }
    return this.rows;
  }
  /** Every element below this one (and itself) with `cls` among its class names. */
  all(cls: string): El[] {
    const out: El[] = this.className.split(' ').includes(cls) ? [this] : [];
    for (const k of this.kids) if (k) out.push(...k.all(cls));
    return out;
  }
  find(cls: string): El {
    const f = this.all(cls)[0];
    if (!f) throw new Error(`no .${cls}`);
    return f;
  }
}

/** A document of Els; `fonts` stands in for document.fonts, or is left out as where there is none. */
function fakeDoc(withFonts: boolean) {
  const fonts = new Target();
  const doc = Object.assign(new Target(), {
    createElement: (tag: string) => new El(tag),
    pointerLockElement: null,
    defaultView: undefined,
    ...(withFonts ? { fonts } : {}),
  });
  const root = new El('div');
  const journal = new Journal(root as unknown as HTMLElement, doc as unknown as Document);
  return { doc, fonts, root, journal };
}

const TAB_ORDER: JournalTab[] = ['map', 'schedule', 'pages', 'code', 'people', 'missions', 'endings'];

/** Each tab's count element, by tab, in the order the tabs stand. */
function counts(root: El): Record<JournalTab, El> {
  const buttons = root.find('journal-tabs').kids as El[];
  expect(buttons.map((b) => b.textContent)).toEqual(['Map', 'Schedule', 'Pages', 'Code', 'People', 'Missions', 'Endings']);
  return Object.fromEntries(TAB_ORDER.map((t, i) => [t, buttons[i]!.find('journal-tab-count')])) as Record<JournalTab, El>;
}

const world = {
  pages: Array.from({ length: CONFIG.PAGES }, (_, i) => ({ page: i + 1, hint: `Hint ${i + 1}` })),
  code: Array.from({ length: CONFIG.PAGES }, (_, i) => i),
} as unknown as World;
const player = { x: 0, z: 0, yaw: 0 } as PlayerState;
const tp: TimePoint = { day: 3, phase: 'day', t: 10 };
const person = (name: string): PeopleRow => ({ id: 'bram', name, duty: 'Farmer', trust: 'Wary', bar: 1, special: null, remembered: null });
const card = (id: string, kind: MissionCard['kind'] = 'main'): MissionCard => ({
  id, kind, stars: kind === 'warning' ? 0 : 2, title: id, what: 'Go.', where: 'Here', when: null, who: null, reward: null, at: null,
});
/** A Missions tab view of `cards` and `more`, nothing done. */
const tab = (cards: MissionCard[], more: MissionCard[] = [], pinned: MissionsTabView['pinned'] = null): MissionsTabView => ({
  ...EMPTY_TAB, cards, more, pinned,
});

function render(j: Journal, held: number[], people: PeopleRow[], missions: MissionsTabView = EMPTY_TAB): void {
  const run = newRun();
  for (const i of held) run.pages[i] = true;
  const story: JournalStory = { missions, overheard: [] };
  j.render(world, new MapMemory(), run, player, 0, people, tp, undefined, story);
}

test('render fills the tab counts from what it is given', () => {
  const { root, journal } = fakeDoc(false); // no document.fonts here: the journal is built all the same
  const c = counts(root);
  // Before any render every count is empty and hidden.
  for (const t of TAB_ORDER) expect([t, c[t].textContent, c[t].hidden]).toEqual([t, '', true]);

  journal.open('pages');
  // A warning, a main card and one left off: the warning is a state, not a mission, so two are counted.
  render(journal, [0, 2, 3], [person('Bram'), person('Fen')], tab([card('rest', 'warning'), card('ready')], [card('code')]));
  expect(c.pages.textContent).toBe(`3/${CONFIG.PAGES}`);
  expect(c.people.textContent).toBe('2');
  expect(c.missions.textContent).toBe('2');
  expect(c.endings.textContent).toBe('0/20'); // no book given yet
  for (const t of ['pages', 'people', 'missions', 'endings'] as const) expect(c[t].hidden).toBe(false);
  for (const t of ['map', 'schedule', 'code'] as const) expect([c[t].textContent, c[t].hidden]).toEqual(['', true]);

  // The same again writes nothing; a count gone hides.
  const writes = c.pages.writes;
  render(journal, [0, 2, 3], [person('Bram'), person('Fen')], tab([card('rest', 'warning'), card('ready')], [card('code')]));
  expect(c.pages.writes).toBe(writes);
  render(journal, [], [], tab([card('rest', 'warning')]));
  expect([c.pages.textContent, c.pages.hidden]).toEqual([`0/${CONFIG.PAGES}`, false]);
  expect([c.people.textContent, c.people.hidden]).toEqual(['', true]);
  expect([c.missions.textContent, c.missions.hidden]).toEqual(['', true]);

  // A closed journal still keeps its counts true for the next open.
  journal.close();
  render(journal, [1], [person('Bram')]);
  expect([c.pages.textContent, c.people.textContent]).toEqual([`1/${CONFIG.PAGES}`, '1']);
});

test('with no pages held, the Pages tab says you wrote them on the road in (stage 6)', () => {
  const { root, journal } = fakeDoc(false);
  journal.open('pages');
  render(journal, [], []);
  expect(root.find('journal-pages').find('journal-empty').textContent).toBe('No pages yet. You wrote them on the road in, and left them behind you.');
});

test('the Endings tab draws the book setEndings last gave, and counts it', () => {
  const { root, journal } = fakeDoc(false);
  const c = counts(root);
  const pane = root.find('journal-endings');
  journal.setEndings({ 10: { firstDay: 3, times: 2 }, 9: { firstDay: 5, times: 1 } });
  journal.open('endings');
  render(journal, [], []);
  expect(c.endings.textContent).toBe('2/20');
  expect(pane.innerHTML).toContain('2 / 20 found');
  expect(pane.innerHTML).toContain('Died in the Maze');
  expect(pane.props.some(([k]) => k === '--endings-fit')).toBe(true);
  journal.setEndings({});
  expect(pane.innerHTML).toContain('0 / 20 found');
});

test('a Pin button on the Missions tab calls onPin with its mission, once', () => {
  const { root, journal } = fakeDoc(false);
  const pane = root.find('journal-missions');
  const pinned: string[] = [];
  journal.onPin = (id) => void pinned.push(id);
  journal.open('missions');
  render(journal, [], [], tab([card('rest', 'warning'), card('ready')], [card('code')], 'ready'));
  expect(pane.innerHTML).toContain('data-pin="code"');
  // A click lands on the button's text or the button: closest finds the button, whose data-pin names the mission.
  const button = Object.assign(new El('button'), { blurred: 0 });
  button.setAttribute('data-pin', 'code');
  button.blur = () => void button.blurred++;
  const getAttribute = (k: string): string | null => button.attrs[k] ?? null;
  pane.fire('click', { target: { closest: (sel: string) => (sel === '[data-pin]' ? Object.assign(button, { getAttribute }) : null) } });
  expect(pinned).toEqual(['code']);
  expect(button.blurred).toBe(1);
  // A click on the card's text, or on a button naming no mission, pins nothing.
  pane.fire('click', { target: { closest: () => null } });
  pane.fire('click', { target: null });
  const odd = Object.assign(new El('button'), { getAttribute: () => 'nowhere' });
  pane.fire('click', { target: { closest: () => odd } });
  expect(pinned).toEqual(['code']);
});

test('journal refits once fonts finish loading', () => {
  const { root, fonts, journal } = fakeDoc(true);
  expect(fonts.count('loadingdone')).toBe(1);
  const people = root.find('journal-people');
  const pages = root.find('journal-pages');
  const fits = (pane: El, prop: string): number => pane.props.filter(([k]) => k === prop).length;

  journal.open('people');
  render(journal, [0], [person('Bram')]);
  expect(fits(people, '--people-fit')).toBe(1);
  journal.render(world, new MapMemory(), newRun(), player, 0, [person('Bram')], tp); // nothing changed: no refit
  expect(fits(people, '--people-fit')).toBe(1);

  // The web font lands: the open pane is fitted once more, at once.
  fonts.fire('loadingdone');
  expect(fits(people, '--people-fit')).toBe(2);

  // The Pages tab was fitted in the old font too: it is fitted again when next shown, and only once.
  journal.open('pages');
  render(journal, [0], [person('Bram')]);
  const pagesFits = fits(pages, '--hint-size');
  expect(pagesFits).toBeGreaterThan(0);
  fonts.fire('loadingdone');
  expect(fits(pages, '--hint-size')).toBe(pagesFits + 1);
  render(journal, [0], [person('Bram')]);
  expect(fits(pages, '--hint-size')).toBe(pagesFits + 1);

  // A closed journal fits nothing; dispose lets go of the font set.
  journal.close();
  fonts.fire('loadingdone');
  expect(fits(pages, '--hint-size')).toBe(pagesFits + 1);
  journal.dispose();
  expect(fonts.count('loadingdone')).toBe(0);
});

/** A map canvas 600 CSS px across whose context draws nothing and logs its calls: `ink` for one given a path (inkMarks's). */
class MapCanvas extends El {
  override readonly clientWidth = 600;
  constructor(private readonly log: string[]) {
    super('canvas');
  }
  override getContext(): object {
    const log = this.log;
    const target: Record<string | symbol, unknown> = { canvas: this };
    return new Proxy(target, {
      get: (t, k) => (k in t ? t[k] : (...args: unknown[]) => void log.push(args[0] instanceof FakePath ? 'ink' : String(k))),
      set: (t, k, v) => ((t[k] = v), true),
    });
  }
}

/** Path2D, which Node has not: the ink's paths. */
class FakePath {
  moveTo(): void {}
  lineTo(): void {}
  arc(): void {}
}

test("the glow's footprints go over the ink on the Map tab, and setGlow(null) takes them off at the next drawing", () => {
  vi.stubGlobal('Path2D', FakePath);
  try {
    const log: string[] = [];
    const doc = Object.assign(new Target(), {
      createElement: (tag: string) => (tag === 'canvas' ? new MapCanvas(log) : new El(tag)),
      pointerLockElement: null,
      defaultView: undefined,
    });
    const journal = new Journal(new El('div') as unknown as HTMLElement, doc as unknown as Document);
    const real = createWorld(1);
    const draw = (): void => journal.render(real, new MapMemory(), newRun(), player, 0, [], tp);
    journal.setStage(1);
    journal.open('map');
    journal.setMarks([[70, 70, 72, 71]]);
    journal.setGlow({ level: 1, marks: [{ x: 0, z: 0, heading: 0.3, size: 1 }], onMap: true });
    draw();
    const ellipses = log.filter((n) => n === 'ellipse').length;
    expect(ellipses).toBe(1);
    expect(log.lastIndexOf('ink')).toBeGreaterThan(-1);
    expect(log.indexOf('ellipse')).toBeGreaterThan(log.lastIndexOf('ink'));
    journal.setGlow(null);
    log.length = 0;
    draw();
    expect(log).toContain('ink');
    expect(log).not.toContain('ellipse');
  } finally {
    vi.unstubAllGlobals();
  }
});

// --- The Endings tab on pages (review UI-17) ----------------------------------------------------------------------------

test('fitPaged: one page at the largest size that fits; more pages only when one does not fit even at the smallest', () => {
  const tried: [number, number][] = [];
  const run = (fits: (pages: number, size: number) => boolean, rows = 20) => {
    tried.length = 0;
    return fitPaged((pages, size) => (tried.push([pages, size]), fits(pages, size)), rows, PEOPLE_FIT_MAX, PEOPLE_FIT_MIN, PEOPLE_FIT_STEP);
  };
  // It all fits at full size: asked once.
  expect(run(() => true)).toEqual({ pages: 1, size: 1 });
  expect(tried).toEqual([[1, 1]]);
  // One page fits from 0.7 down: the type shrinks before a page is added, as it did before there were pages.
  expect(run((_, size) => size <= 0.7)).toEqual({ pages: 1, size: 0.7 });
  // One page never fits; two do from 0.85: every size of one page is tried first, then two pages from the top.
  expect(run((pages, size) => pages >= 2 && size <= 0.85)).toEqual({ pages: 2, size: 0.85 });
  expect(tried.filter(([p]) => p === 1).map(([, size]) => size)).toEqual([1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6]);
  expect(tried.filter(([p]) => p === 2).map(([, size]) => size)).toEqual([1, 0.95, 0.9, 0.85]);
  // The size returned is the last one the pane was set to.
  expect(tried.at(-1)).toEqual([2, 0.85]);
});

test('fitPaged tries only the page counts that split the rows differently, and gives a row a page when nothing fits', () => {
  const counts: number[] = [];
  const out = fitPaged((pages) => (counts.includes(pages) || counts.push(pages), false), 20, 1, 0.6, 0.05);
  // Twenty rows: 20, 10, 7, 5, 4, 3, 2 and 1 to a page. Six pages would be five again (4 a page), and so on.
  expect(counts).toEqual([1, 2, 3, 4, 5, 7, 10, 20]);
  expect(out).toEqual({ pages: 20, size: 0.6 });
  // No rows at all (nothing drawn yet): one page.
  expect(fitPaged(() => true, 0, 1, 0.6, 0.05)).toEqual({ pages: 1, size: 1 });
  expect(fitPaged(() => false, 0, 1, 0.6, 0.05)).toEqual({ pages: 1, size: 0.6 });
});

test('pageOfRow: the rows go on their pages in order, evenly, the last page the short one', () => {
  const pagesOf = (rows: number, pages: number): number[] => Array.from({ length: rows }, (_, i) => pageOfRow(i, rows, pages));
  expect(pagesOf(20, 1)).toEqual(Array(20).fill(0));
  expect(pagesOf(20, 2)).toEqual([...Array(10).fill(0), ...Array(10).fill(1)]);
  expect(pagesOf(20, 3)).toEqual([...Array(7).fill(0), ...Array(7).fill(1), ...Array(6).fill(2)]);
  expect(pagesOf(20, 7).filter((p) => p === 6)).toHaveLength(2);
  expect(new Set(pagesOf(20, 4)).size).toBe(4);
});

/** A book with every ending found. */
const FULL_BOOK = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [i + 1, { firstDay: 3 + i, times: 1 }]));

/**
 * A journal whose Endings pane measures as a short window's does: `room` px tall, its head 28 px and each row on show
 * `rowPx` px, all times the size it is set to (one column, for the sum's sake). The real pane is a grid; the journal
 * only ever asks whether the page on show is taller than the pane.
 */
function shortWindow(room: number, rowPx: number) {
  const made = fakeDoc(false);
  const pane = made.root.find('journal-endings');
  const scale = (): number => Number(pane.props.filter(([k]) => k === '--endings-fit').at(-1)?.[1] ?? 1);
  const shown = (): El[] => pane.querySelectorAll('.endings-row').filter((r) => !r.hidden);
  Object.defineProperty(pane, 'clientHeight', { get: () => room });
  Object.defineProperty(pane, 'scrollHeight', { get: () => Math.ceil((28 + shown().length * rowPx) * scale()) });
  const pager = (): El => pane.find('endings-pager');
  /** The numbers of the endings on show, read from the pane's HTML in the rows' order. */
  const numbers = [...Array(20).keys()].map((i) => i + 1);
  const onShow = (): number[] => pane.querySelectorAll('.endings-row').flatMap((r, i) => (r.hidden ? [] : [numbers[i]]));
  return { ...made, pane, scale, shown, pager, onShow, key: (code: string): void => made.doc.fire('keydown', { code, repeat: false }) };
}

test('a short window with a mouse: twenty found rows that cannot fit even at the smallest size go on pages, with a visible 1/7 and R to turn (UI-17)', () => {
  // 296 px of pane, as at 640x360; a found row of seven lines is about 140 px at full size, 84 at the smallest.
  const w = shortWindow(296, 140);
  w.journal.setEndings(FULL_BOOK);
  w.journal.open('endings');
  render(w.journal, [], []);
  expect(w.pane.innerHTML).toContain('20 / 20 found');
  expect(w.pane.querySelectorAll('.endings-row')).toHaveLength(20);
  // One page needs (28 + 20 x 140) x 0.6 = 1697 px; three rows a page, (28 + 420) x 0.65 = 291.2, is the first that fits.
  expect(w.scale()).toBe(0.65);
  expect(w.onShow()).toEqual([1, 2, 3]);
  expect([w.pager().hidden, w.pager().textContent]).toEqual([false, 'Page 1/7  ·  R  next page']);
  expect(w.pane.scrollHeight).toBeLessThanOrEqual(w.pane.clientHeight);
  // R turns the page, and from the last goes back to the first; every page fits.
  const seen: number[] = [...w.onShow()];
  for (let page = 2; page <= 7; page++) {
    w.key('KeyR');
    expect(w.pager().textContent).toBe(`Page ${page}/7  ·  R  next page`);
    expect(w.pane.scrollHeight).toBeLessThanOrEqual(w.pane.clientHeight);
    seen.push(...w.onShow());
  }
  expect(seen).toEqual(Array.from({ length: 20 }, (_, i) => i + 1)); // every ending is on some page, once, in order
  w.key('KeyR');
  expect([w.pager().textContent, w.onShow()]).toEqual(['Page 1/7  ·  R  next page', [1, 2, 3]]);
  // Q still turns the tab, and R on another tab turns no page.
  w.key('KeyR');
  w.key('KeyQ');
  expect(w.root.find('journal-endings').hidden).toBe(true);
  w.key('KeyR');
  w.journal.open('endings');
  expect(w.pager().textContent).toBe('Page 2/7  ·  R  next page');
});

test('a pane with room for all twenty keeps one page and shows no page line; R does nothing there', () => {
  const w = shortWindow(600, 30); // (28 + 600) x 0.95 = 596.6
  w.journal.setEndings(FULL_BOOK);
  w.journal.open('endings');
  render(w.journal, [], []);
  expect(w.scale()).toBe(0.95);
  expect(w.shown()).toHaveLength(20);
  expect(w.pager().hidden).toBe(true);
  w.key('KeyR');
  expect(w.shown()).toHaveLength(20);
});

test('the book changing draws the pane anew and lays its pages out again, and the page on show is kept', () => {
  const w = shortWindow(296, 140);
  w.journal.setEndings(FULL_BOOK);
  w.journal.open('endings');
  render(w.journal, [], []);
  for (let i = 0; i < 6; i++) w.key('KeyR');
  expect(w.pager().textContent).toBe('Page 7/7  ·  R  next page');
  // The stand-in measures every row alike, so the same seven pages; the pane is drawn anew and the last page is kept.
  w.journal.setEndings({ ...FULL_BOOK, 20: { firstDay: 40, times: 2 } });
  expect(w.pane.querySelectorAll('.endings-row')).toHaveLength(20);
  expect(w.pager().textContent).toBe('Page 7/7  ·  R  next page');
  expect(w.onShow()).toEqual([19, 20]);
});

test('in touch mode the pane scrolls by finger: every row on one page at full size, and no page line', () => {
  const w = shortWindow(296, 140);
  w.journal.setTouch(true);
  w.journal.setEndings(FULL_BOOK);
  w.journal.open('endings');
  render(w.journal, [], []);
  expect(w.scale()).toBe(1);
  expect(w.shown()).toHaveLength(20);
  expect(w.pager().hidden).toBe(true);
  w.key('KeyR');
  expect(w.shown()).toHaveLength(20);
});

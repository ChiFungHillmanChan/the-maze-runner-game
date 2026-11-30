import { expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { MapMemory } from '../../src/core/mapMemory';
import { newRun } from '../../src/core/rules';
import { createWorld, type World } from '../../src/core/world';
import type { PlayerState } from '../../src/game/player';
import { EMPTY_TAB, type MissionCard, type MissionsTabView } from '../../src/story/missionBoard';
import { Journal, TAB_NAMES, TABS, lockedTabs, tabCounts, type JournalStory, type JournalTab } from '../../src/ui/journal';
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
  contains: (t?: unknown) => boolean = () => false;
  getContext(): object {
    return {};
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

/** Every ending found: the book at its fullest. */
const FULL_BOOK = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [i + 1, { firstDay: i + 2, times: 1 }]));

/**
 * The Endings pane measured as a real one is: `client` px tall, its rows `full` px tall at full size and less in step
 * with --endings-fit. Returns the pane and a wheel on the document, which says whether the journal took it.
 */
function endingsPane(full: number, client = 600) {
  const { doc, root, journal } = fakeDoc(false);
  const pane = root.find('journal-endings') as El & { scrollTop: number };
  const fit = (): number => Number([...pane.props].reverse().find(([k]) => k === '--endings-fit')?.[1] ?? 1);
  Object.defineProperty(pane, 'clientHeight', { value: client });
  Object.defineProperty(pane, 'scrollHeight', { get: () => full * fit() });
  pane.scrollTop = 0;
  const wheel = (deltaY: number, target: unknown = null, deltaMode = 0): boolean => {
    let taken = false;
    doc.fire('wheel', { deltaY, deltaMode, target, preventDefault: () => void (taken = true) });
    return taken;
  };
  return { doc, root, journal, pane, fit, wheel };
}

test('the Endings tab shrinks to fit while its text stays readable', () => {
  const { journal, pane, fit, wheel } = endingsPane(700);
  journal.setEndings(FULL_BOOK);
  journal.open('endings');
  render(journal, [], []);
  expect(fit()).toBe(0.85); // 700 px of rows in a 600 px pane
  expect(pane.classList.contains('scrolls')).toBe(false);
  expect(pane.innerHTML).toContain('Scroll for more');
  // It all fits, so the wheel is left alone.
  expect(wheel(120)).toBe(false);
  expect(pane.scrollTop).toBe(0);
});

test('a book too full to fit at a readable size goes back to full size, and the wheel scrolls it', () => {
  const { doc, root, journal, pane, fit, wheel } = endingsPane(1500);
  journal.setEndings(FULL_BOOK);
  journal.open('endings');
  render(journal, [], []);
  expect(fit()).toBe(1); // not left small and cut off
  expect(pane.classList.contains('scrolls')).toBe(true);
  // Under pointer lock the wheel reaches no element of the journal: it scrolls the book all the same.
  (doc as { pointerLockElement: unknown }).pointerLockElement = {};
  expect(wheel(120)).toBe(true);
  expect(pane.scrollTop).toBe(120);
  expect(wheel(3, null, 1)).toBe(true); // a wheel that counts in lines
  expect(pane.scrollTop).toBeGreaterThan(120 + 3);
  expect(wheel(-10000)).toBe(true);
  expect(pane.scrollTop).toBe(0);
  // With the pointer free, a wheel over another layer of the UI (a menu's list) is that layer's.
  (doc as { pointerLockElement: unknown }).pointerLockElement = null;
  const menu = {};
  root.contains = (t?: unknown) => t === menu;
  expect(wheel(120, menu)).toBe(false);
  expect(pane.scrollTop).toBe(0);
  expect(wheel(120, {})).toBe(true); // over the view, or the journal's own tabs
  expect(pane.scrollTop).toBe(120);
  // On another tab, or with the journal shut, the wheel is not the book's.
  journal.open('people');
  expect(wheel(120)).toBe(false);
  journal.open('endings');
  journal.close();
  expect(wheel(120)).toBe(false);
  expect(pane.scrollTop).toBe(120);
});

test('in touch mode the Endings tab keeps its full size and scrolls by finger', () => {
  const { journal, pane, fit, wheel } = endingsPane(700);
  journal.setTouch(true);
  journal.setEndings(FULL_BOOK);
  journal.open('endings');
  render(journal, [], []);
  expect(fit()).toBe(1);
  expect(pane.classList.contains('scrolls')).toBe(true);
  // The pane takes the finger, and a mouse's wheel over it, itself: the journal does not scroll it twice.
  pane.contains = () => true;
  expect(wheel(120, pane)).toBe(false);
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

test("a person's card on the Missions tab pins by its own id, and the tab's count is of missions only (SP-6)", () => {
  const { root, journal } = fakeDoc(false);
  const pane = root.find('journal-missions');
  const c = counts(root);
  const pinned: string[] = [];
  journal.onPin = (id) => void pinned.push(id);
  journal.open('missions');
  // A main card, a memory card, a story step and a daily ask on the board's list; a main mission and a story step left off.
  render(journal, [], [], tab(
    [card('ready'), card('memrook', 'memory'), card('story.juno', 'story'), card('bowl.fen', 'daily')], [card('code'), card('story.bram', 'story')], 'ready'));
  for (const id of ['memrook', 'story.juno', 'bowl.fen', 'code', 'story.bram']) expect(pane.innerHTML, id).toContain(`data-pin="${id}"`);
  // The count is the open missions: ready, Rook's memory and code. A person's card is not a mission.
  expect(c.missions.textContent).toBe('3');
  const press = (id: string): void => {
    const button = Object.assign(new El('button'), { blur: () => {} });
    pane.fire('click', { target: { closest: (sel: string) => (sel === '[data-pin]' ? Object.assign(button, { getAttribute: () => id }) : null) } });
  };
  press('story.juno');
  press('bowl.fen');
  press('story.nobody');
  press('rest');
  expect(pinned).toEqual(['story.juno', 'bowl.fen']);
  // With only people's cards open, the tab carries no count.
  render(journal, [], [], tab([card('story.juno', 'story')], [card('herbs.juno', 'daily')]));
  expect([c.missions.textContent, c.missions.hidden]).toEqual(['', true]);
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

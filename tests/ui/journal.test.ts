import { expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { MapMemory } from '../../src/core/mapMemory';
import { newRun } from '../../src/core/rules';
import { createWorld, type World } from '../../src/core/world';
import type { PlayerState } from '../../src/game/player';
import { EMPTY_TAB, type MissionCard, type MissionsTabView } from '../../src/story/missionBoard';
import { logHtml } from '../../src/ui/logTab';
import { S14, pageSeven } from '../../src/story/script/s14';
import { Journal, MAP_KEY, TAB_NAMES, TABS, lockedTabs, tabCounts, type JournalStory, type JournalTab } from '../../src/ui/journal';
import { heldLine, type PeopleRow } from '../../src/ui/peopleTab';
import { ENDING_IDS } from '../../src/story/ids';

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

const TAB_ORDER: JournalTab[] = ['map', 'schedule', 'pages', 'code', 'people', 'missions', 'log', 'endings'];

/** Each tab's count element, by tab, in the order the tabs stand. */
function counts(root: El): Record<JournalTab, El> {
  const buttons = root.find('journal-tabs').kids as El[];
  expect(buttons.map((b) => b.textContent)).toEqual(['Map', 'Schedule', 'Pages', 'Code', 'People', 'Missions', 'Log', 'Endings']);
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
  for (const t of ['map', 'schedule', 'code', 'log'] as const) expect([c[t].textContent, c[t].hidden]).toEqual(['', true]);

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

test("beta stage 07: each held page carries the build's words (S14); page 7 is the terminal's, with the dev's footer", () => {
  const { root, journal } = fakeDoc(false);
  journal.open('pages');
  render(journal, [0, 3], []);
  const pane = root.find('journal-pages');
  expect(pane.all('journal-page-script-title').map((e) => e.textContent)).toEqual([`"${S14[0].title}"`, `"${S14[3].title}"`]);
  expect(pane.all('journal-page-script').map((e) => e.textContent)).toEqual([S14[0].text, S14[3].text]);
  expect(pane.all('journal-page-seven')).toEqual([]);
  journal.setPageSeven(pageSeven('Ada', 'Grew up here.'));
  render(journal, [], []);
  const seven = root.find('journal-pages').find('journal-page-seven');
  expect(seven.all('journal-page-script').map((e) => e.textContent)).toEqual(['Name: Ada', 'Background: Grew up here.']);
  expect(seven.find('journal-page-footer').textContent).toBe('(not mine)');
  expect(root.find('journal-pages').all('journal-empty')).toEqual([]); // page 7 alone is a page held
});

test("beta 15b: the Pages tab's count takes page 7 once it is printed, out of seven", () => {
  const { root, journal } = fakeDoc(false);
  const c = counts(root);
  render(journal, [0, 1, 2, 3, 4, 5], []);
  expect(c.pages.textContent).toBe(`6/${CONFIG.PAGES}`);
  journal.setPageSeven(pageSeven('Ada', 'Grew up here.'));
  render(journal, [0, 1, 2, 3, 4, 5], []);
  expect(c.pages.textContent).toBe('7/7');
});

test('the Endings tab draws the book setEndings last gave, and counts it', () => {
  const { root, journal } = fakeDoc(false);
  const c = counts(root);
  const pane = root.find('journal-endings');
  journal.setEndings({ crash: { firstDay: 3, times: 2 }, idle: { firstDay: 5, times: 1 } });
  journal.open('endings');
  render(journal, [], []);
  expect(c.endings.textContent).toBe('2/20');
  expect(pane.innerHTML).toContain('Endings found 2 / 20');
  expect(pane.innerHTML).toContain('data-page="ending:crash"'); // the map page: a found ending's node
  expect(pane.props.some(([k]) => k === '--endings-fit')).toBe(true);
  journal.setEndings({});
  expect(pane.innerHTML).toContain('Endings found 0 / 20');
});

test("the Log tab (beta §17.1) draws the dev's captions setLog last gave, once each, and has no count", () => {
  const { root, journal } = fakeDoc(false);
  const pane = root.find('journal-log');
  const rows = [{ day: 1, time: '12:00', text: '…OK. Bot, get up.', glyph: null }] as const;
  journal.setLog(rows);
  expect(pane.innerHTML).toBe(''); // closed: nothing drawn yet
  journal.open('log');
  render(journal, [], []);
  expect(pane.innerHTML).toBe(logHtml(rows));
  pane.innerHTML = 'x';
  render(journal, [], []);
  expect(pane.innerHTML).toBe('x'); // the same rows are not drawn again
  journal.setLog([]);
  expect(pane.innerHTML).toBe(logHtml([]));
  expect(counts(root).log.hidden).toBe(true);
});

/** Every ending found: the book at its fullest. */
const FULL_BOOK = Object.fromEntries(ENDING_IDS.map((id, i) => [id, { firstDay: i + 2, times: 1 }]));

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

/** Four open cards (ready pinned) and one left off: the Missions tab's view for the tests of its marks and its scroll. */
const FIVE_CARDS = (pinned: MissionsTabView['pinned'] = 'ready'): MissionsTabView =>
  tab([card('rest', 'warning'), card('ready'), card('memrook', 'memory'), card('story.juno', 'story')], [card('code'), card('bowl.any', 'daily')], pinned);

/**
 * The Missions pane measured as a real one is: `client` px tall, its content `full` px tall at full size and less in
 * step with --missions-fit, each card `cardH` px tall under a 40 px top line. Returns the pane, a wheel on the document
 * (which says whether the journal took it; `at` is the event's time in ms) and a key press.
 */
function missionsPane(full: number, client = 600, cardH = 150) {
  const { doc, root, journal } = fakeDoc(false);
  const pane = root.find('journal-missions') as El & { scrollTop: number; querySelector: (sel: string) => unknown; getBoundingClientRect: () => object };
  const fit = (): number => Number([...pane.props].reverse().find(([k]) => k === '--missions-fit')?.[1] ?? 1);
  Object.defineProperty(pane, 'clientHeight', { value: client });
  Object.defineProperty(pane, 'scrollHeight', { get: () => full * fit() });
  pane.scrollTop = 0;
  /** The cards as drawn, in order: each one's id (from its title) and whether it is marked. */
  const cards = (): { id: string; marked: boolean }[] =>
    pane.innerHTML.split('<div class="journal-mission ').slice(1)
      .filter((c) => c.startsWith('open'))
      .map((c) => ({ id: /journal-mission-title">(?:<span[^>]*>[^<]*<\/span> )?([^<]+)</.exec(c)![1], marked: /^[^"]*\bcurrent\b/.test(c) }));
  const marked = (): string | null => cards().find((c) => c.marked)?.id ?? null;
  // The marked card's box, as the browser would give it: the cards stand one under the other below the top line.
  pane.getBoundingClientRect = () => ({ top: 0, bottom: client });
  pane.querySelector = (sel: string) => {
    const i = cards().findIndex((c) => c.marked);
    if (sel !== '.journal-mission.current' || i < 0) return null;
    return { getBoundingClientRect: () => ({ top: 40 + i * cardH - pane.scrollTop, bottom: 40 + (i + 1) * cardH - pane.scrollTop }) };
  };
  let now = 1000;
  /** A wheel event `gap` ms after the last one: a gap of 200 ms or more starts a new gesture. */
  const wheel = (deltaY: number, gap = 500, target: unknown = null): boolean => {
    let taken = false;
    now += gap;
    doc.fire('wheel', { deltaY, deltaMode: 0, target, timeStamp: now, preventDefault: () => void (taken = true) });
    return taken;
  };
  const key = (code: string, more: object = {}): void => doc.fire('keydown', { code, repeat: false, ...more });
  return { doc, root, journal, pane, fit, wheel, key, marked, cards };
}

test('the Missions tab shrinks to fit while its text stays readable, and marks its first card (UI-2)', () => {
  const { journal, pane, fit, marked } = missionsPane(700);
  journal.open('missions');
  render(journal, [], [], FIVE_CARDS());
  expect(fit()).toBe(0.85); // 700 px of cards in a 600 px pane
  expect(pane.classList.contains('scrolls')).toBe(false);
  expect(pane.innerHTML).toContain('Scroll for more'); // there, and shown only while the pane scrolls (CSS)
  expect(pane.innerHTML).toContain('Wheel or ↑ ↓  next card  ·  T  pin it');
  expect(marked()).toBe('ready'); // the first card a pin can go on: the warning has no mark
});

test('a Missions tab too full to fit goes back to full size and scrolls: the wheel moves the mark a card a gesture, the pane follows it, and past the last card it scrolls on to Done and the hidden missions (UI-2)', () => {
  const { doc, journal, pane, fit, wheel, marked } = missionsPane(2000);
  journal.open('missions');
  render(journal, [], [], FIVE_CARDS());
  expect(fit()).toBe(1); // not left small and cut off
  expect(pane.classList.contains('scrolls')).toBe(true);
  (doc as { pointerLockElement: unknown }).pointerLockElement = {}; // no cursor: the wheel reaches no element of the journal
  expect(marked()).toBe('ready');
  // One gesture, one card, whatever its size; the rest of the gesture moves nothing more.
  expect(wheel(120)).toBe(true);
  expect(marked()).toBe('memrook');
  expect(wheel(120, 30)).toBe(true);
  expect(wheel(40, 30)).toBe(true);
  expect(marked()).toBe('memrook');
  expect(pane.scrollTop).toBe(0); // the warning, ready and memrook end 490 px down: all on the page
  expect(wheel(3)).toBe(true); // a trackpad's small first step counts as a gesture too
  expect(marked()).toBe('story.juno');
  expect(pane.scrollTop).toBe(40 + 4 * 150 - 600); // scrolled just far enough to show the card whole
  // The cards left off the board follow the board's.
  expect(wheel(120)).toBe(true);
  expect(marked()).toBe('code');
  expect(pane.scrollTop).toBe(40 + 5 * 150 - 600);
  expect(wheel(120)).toBe(true);
  expect(marked()).toBe('bowl.any');
  expect(pane.scrollTop).toBe(40 + 6 * 150 - 600);
  // Past the last card the wheel scrolls the pane, a whole gesture long: Done and the hidden missions are below.
  expect(wheel(120)).toBe(true);
  expect(wheel(120, 30)).toBe(true);
  expect(marked()).toBe('bowl.any');
  expect(pane.scrollTop).toBe(340 + 240);
  expect(wheel(10000)).toBe(true);
  expect(pane.scrollTop).toBe(2000 - 600); // the foot of the hidden missions
  // Back up: the pane scrolls while the marked card is off the page, and the mark moves once it is back on it.
  expect(wheel(-100)).toBe(true);
  expect(wheel(-600)).toBe(true);
  expect(marked()).toBe('bowl.any');
  expect(pane.scrollTop).toBe(700); // the bowl's card, 790 to 940 px down, is on the page again
  expect(wheel(-100)).toBe(true);
  expect(marked()).toBe('code');
  expect(pane.scrollTop).toBe(640); // and the pane goes up to show code's card whole
  for (let i = 0; i < 3; i++) expect(wheel(-100)).toBe(true);
  expect(marked()).toBe('ready');
  expect(pane.scrollTop).toBe(0); // the first card brings the top of the page with it: the keys and the warning
  // Above the first card there is no card to move to and nothing more to scroll.
  wheel(-100);
  expect([marked(), pane.scrollTop]).toEqual(['ready', 0]);
  // On another tab, or with the journal shut, the wheel is not this pane's.
  journal.open('people');
  expect(wheel(120)).toBe(false);
  journal.open('missions');
  journal.close();
  expect(wheel(120)).toBe(false);
  expect(marked()).toBe('ready');
});

test('T pins the marked card under pointer lock, where no button can be clicked (UI-2)', () => {
  const { doc, journal, pane, wheel, key, marked } = missionsPane(700);
  const pinned: string[] = [];
  journal.onPin = (id) => void pinned.push(id);
  journal.open('missions');
  render(journal, [], [], FIVE_CARDS());
  (doc as { pointerLockElement: unknown }).pointerLockElement = {};
  // The marked card is the pinned one already: nothing to do.
  key('KeyT');
  expect(pinned).toEqual([]);
  // The wheel moves the mark though everything fits, and T pins a memory, a person's card and a mission left off alike.
  wheel(120);
  key('KeyT');
  wheel(120);
  key('KeyT');
  wheel(120);
  key('KeyT');
  expect(pinned).toEqual(['memrook', 'story.juno', 'code']);
  // The game says what is pinned at its next render: the card reads Pinned, and the mark stays where it was.
  render(journal, [], [], FIVE_CARDS('code'));
  expect(marked()).toBe('code');
  expect(pane.innerHTML).toContain('<div class="journal-mission open pinned current">');
  key('KeyT');
  // A held key, a debug chord, another tab and a shut journal pin nothing.
  wheel(120);
  key('KeyT', { repeat: true });
  key('KeyT', { altKey: true });
  journal.open('people');
  key('KeyT');
  journal.open('missions');
  journal.close();
  key('KeyT');
  expect(pinned).toEqual(['memrook', 'story.juno', 'code']);
});

test('the mark keeps to its card while the card is open, and goes to the first card when it is gone (UI-2)', () => {
  const { journal, wheel, marked } = missionsPane(700);
  journal.open('missions');
  render(journal, [], [], FIVE_CARDS());
  wheel(120);
  wheel(120);
  expect(marked()).toBe('story.juno');
  // A card comes ahead of it: the mark stays on Juno's.
  render(journal, [], [], tab([card('ready'), card('meettove', 'request'), card('memrook', 'memory'), card('story.juno', 'story')], [card('code')], 'ready'));
  expect(marked()).toBe('story.juno');
  // Her step is heard and the card goes: the mark goes back to the first card.
  render(journal, [], [], tab([card('ready'), card('meettove', 'request'), card('memrook', 'memory')], [card('code')], 'ready'));
  expect(marked()).toBe('ready');
  // Nothing to mark: no mark, and the wheel and T do nothing.
  render(journal, [], [], tab([card('rest', 'warning')]));
  expect(marked()).toBeNull();
  expect(wheel(120)).toBe(false);
});

test('in touch mode the Missions tab keeps its full size, scrolls by finger, and has its Pin buttons and no mark (UI-2)', () => {
  const { journal, pane, fit, wheel, key, marked } = missionsPane(700);
  const pinned: string[] = [];
  journal.onPin = (id) => void pinned.push(id);
  journal.setTouch(true);
  journal.open('missions');
  render(journal, [], [], FIVE_CARDS());
  expect(fit()).toBe(1);
  expect(pane.classList.contains('scrolls')).toBe(true);
  expect(marked()).toBeNull();
  expect(pane.innerHTML).toContain('data-pin="memrook"');
  // The pane takes the finger, and a mouse's wheel over it, itself: the journal does not scroll it twice.
  pane.contains = () => true;
  expect(wheel(120, 500, pane)).toBe(false);
  // A wheel elsewhere scrolls it, and marks nothing; a keyboard's T has no mark to pin.
  pane.contains = () => false;
  expect(wheel(120)).toBe(true);
  expect(pane.scrollTop).toBe(100); // 700 px in a 600 px pane
  expect(marked()).toBeNull();
  key('KeyT');
  expect(pinned).toEqual([]);
  // Back with a mouse, the pane is fitted again and the mark is back.
  journal.setTouch(false);
  expect(fit()).toBe(0.85);
  expect(marked()).toBe('ready');
});

/** A key press on the document that says whether the journal took it (it stops the page's own answer to the key). */
const pressOn = (doc: { fire: (type: string, e: object) => void }) => (code: string, more: object = {}): boolean => {
  let taken = false;
  doc.fire('keydown', { code, repeat: false, preventDefault: () => void (taken = true), ...more });
  return taken;
};

test('with no wheel, ↑ and ↓ do the wheel\'s work on the Missions tab (NF-10): a press moves the mark a card, the pane follows it, and past the last card it scrolls on to Done and the hidden missions', () => {
  const { doc, journal, pane, marked } = missionsPane(2000);
  const press = pressOn(doc);
  journal.open('missions');
  render(journal, [], [], FIVE_CARDS());
  (doc as { pointerLockElement: unknown }).pointerLockElement = {}; // no cursor, and no wheel
  expect(marked()).toBe('ready');
  expect(press('ArrowDown')).toBe(true);
  expect(marked()).toBe('memrook');
  expect(pane.scrollTop).toBe(0);
  expect(press('ArrowDown')).toBe(true);
  expect(marked()).toBe('story.juno');
  expect(pane.scrollTop).toBe(40 + 4 * 150 - 600); // scrolled just far enough to show the card whole
  // A held key repeats: a card each time.
  expect(press('ArrowDown', { repeat: true })).toBe(true);
  expect(marked()).toBe('code');
  expect(press('ArrowDown', { repeat: true })).toBe(true);
  expect(marked()).toBe('bowl.any');
  expect(pane.scrollTop).toBe(340);
  // Past the last card each press scrolls the pane a step: Done and the hidden missions are below.
  expect(press('ArrowDown')).toBe(true);
  expect(press('ArrowDown', { repeat: true })).toBe(true);
  expect([marked(), pane.scrollTop]).toEqual(['bowl.any', 340 + 2 * 40]);
  for (let i = 0; i < 60; i++) press('ArrowDown', { repeat: true });
  expect(pane.scrollTop).toBe(2000 - 600); // the foot of the hidden missions, and no further
  // Back up: the pane scrolls while the marked card is off the page, and the mark moves once it is back on it.
  for (let i = 0; i < 12; i++) expect(press('ArrowUp', { repeat: i > 0 })).toBe(true);
  expect([marked(), pane.scrollTop]).toEqual(['bowl.any', 920]); // the bowl's card, 790 to 940 px down, shows again
  expect(press('ArrowUp')).toBe(true);
  expect([marked(), pane.scrollTop]).toEqual(['code', 640]); // and the pane goes up to show code's card whole
  for (let i = 0; i < 3; i++) press('ArrowUp');
  expect([marked(), pane.scrollTop]).toEqual(['ready', 0]); // the first card brings the top of the page with it
  // Above the first card there is no card to move to and nothing more to scroll.
  press('ArrowUp');
  expect([marked(), pane.scrollTop]).toEqual(['ready', 0]);
  // With Alt, Ctrl or the command key held, the arrows are the browser's.
  for (const held of ['altKey', 'ctrlKey', 'metaKey']) expect(press('ArrowDown', { [held]: true }), held).toBe(false);
  expect(marked()).toBe('ready');
  // On a tab with nothing to step or scroll, or with the journal shut, the arrows are not the journal's.
  journal.open('people');
  expect(press('ArrowDown')).toBe(false);
  journal.open('missions');
  journal.close();
  expect(press('ArrowDown')).toBe(false);
  expect(marked()).toBe('ready');
});

test('↑ and ↓ move the mark on a Missions tab that fits too, and in touch mode, with no mark, they scroll (NF-10)', () => {
  const fits = missionsPane(700);
  fits.journal.open('missions');
  render(fits.journal, [], [], FIVE_CARDS());
  expect(fits.pane.classList.contains('scrolls')).toBe(false);
  const press = pressOn(fits.doc);
  expect(press('ArrowDown')).toBe(true);
  expect(fits.marked()).toBe('memrook');
  expect(press('ArrowUp')).toBe(true);
  expect(fits.marked()).toBe('ready');
  // With the pointer free, an arrow pressed in another layer of the UI (a menu's slider) is that layer's.
  const slider = {};
  fits.root.contains = (t?: unknown) => t === slider;
  expect(press('ArrowDown', { target: slider })).toBe(false);
  expect(fits.marked()).toBe('ready');
  expect(press('ArrowDown', { target: {} })).toBe(true); // on the page itself, or one of the journal's own buttons
  expect(press('ArrowUp', { target: {} })).toBe(true);
  expect(fits.marked()).toBe('ready');
  // No card above the first, and nothing to scroll: the key is left alone.
  expect(press('ArrowUp')).toBe(false);
  // T still pins the card the arrows marked.
  const pinned: string[] = [];
  fits.journal.onPin = (id) => void pinned.push(id);
  press('ArrowDown');
  fits.key('KeyT');
  expect(pinned).toEqual(['memrook']);
  // Touch mode: no mark to move, so the arrows scroll the lists.
  const touch = missionsPane(700);
  touch.journal.setTouch(true);
  touch.journal.open('missions');
  render(touch.journal, [], [], FIVE_CARDS());
  expect(pressOn(touch.doc)('ArrowDown')).toBe(true);
  expect([touch.marked(), touch.pane.scrollTop]).toEqual([null, 40]);
  expect(pressOn(touch.doc)('ArrowUp')).toBe(true);
  expect(touch.pane.scrollTop).toBe(0);
});

test('with no wheel, ↑ and ↓ scroll the endings book a step a press (NF-10)', () => {
  const { doc, journal, pane } = endingsPane(1500);
  const press = pressOn(doc);
  journal.setEndings(FULL_BOOK);
  journal.open('endings');
  render(journal, [], []);
  expect(pane.classList.contains('scrolls')).toBe(true);
  (doc as { pointerLockElement: unknown }).pointerLockElement = {};
  expect(press('ArrowDown')).toBe(true);
  expect(pane.scrollTop).toBe(40);
  expect(press('ArrowDown', { repeat: true })).toBe(true); // a held key goes on scrolling
  expect(pane.scrollTop).toBe(80);
  expect(press('ArrowUp')).toBe(true);
  expect(pane.scrollTop).toBe(40);
  for (let i = 0; i < 5; i++) press('ArrowUp');
  expect(pane.scrollTop).toBe(0);
  for (let i = 0; i < 40; i++) press('ArrowDown', { repeat: true });
  expect(pane.scrollTop).toBe(1500 - 600); // the foot of the book, and no further
  // The other keys of the journal are as they were: Q turns the tab once, a held Q no more.
  press('KeyQ', { repeat: true });
  expect(pane.scrollTop).toBe(900);
  // A book that fits has nothing to scroll: the key is left alone.
  const fits = endingsPane(500);
  fits.journal.setEndings(FULL_BOOK);
  fits.journal.open('endings');
  render(fits.journal, [], []);
  expect(pressOn(fits.doc)('ArrowDown')).toBe(false);
  expect(fits.pane.scrollTop).toBe(0);
});

test("the People tab shows what a Husk held as soon as the book says it was shot, with no row changed (SP-3)", () => {
  const { root, journal } = fakeDoc(false);
  const pane = root.find('journal-people');
  journal.open('people');
  render(journal, [], [person('Bram')]);
  expect(pane.all('journal-person')).toHaveLength(1);
  expect(pane.all('journal-person-held')).toEqual([]);
  journal.setEndings({ freed: ['bram'] });
  render(journal, [], [person('Bram')]);
  expect(pane.all('journal-person-held').map((e) => e.textContent)).toEqual([heldLine('bram')]);
  journal.setEndings({ ship: { firstDay: 40, times: 1 }, freed: ['you', 'bram'] });
  render(journal, [], [person('Bram')]);
  expect(pane.all('journal-person-held').map((e) => e.textContent)).toEqual([heldLine('bram'), heldLine('you')]);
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
    [card('ready'), card('memrook', 'memory'), card('story.juno', 'story'), card('bowl.any', 'daily')], [card('code'), card('story.bram', 'story')], 'ready'));
  for (const id of ['memrook', 'story.juno', 'bowl.any', 'code', 'story.bram']) expect(pane.innerHTML, id).toContain(`data-pin="${id}"`);
  // The count is the open missions: ready, Rook's memory and code. A person's card is not a mission.
  expect(c.missions.textContent).toBe('3');
  const press = (id: string): void => {
    const button = Object.assign(new El('button'), { blur: () => {} });
    pane.fire('click', { target: { closest: (sel: string) => (sel === '[data-pin]' ? Object.assign(button, { getAttribute: () => id }) : null) } });
  };
  press('story.juno');
  press('bowl.any');
  press('story.nobody');
  press('rest');
  expect(pinned).toEqual(['story.juno', 'bowl.any']);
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

test("the map's key explains each mark, once", () => {
  const { journal, root } = fakeDoc(false);
  const chart = { zones: [], marks: [{ id: 'v0', cell: 0, symbol: '1', detail: '', zone: -1, label: 'v0', x: 0, z: 0 }], pin: null, sealed: false, vaults: [] };
  journal.setStage(1);
  journal.setChart(chart);
  journal.setChart(chart);
  const words = root.all('journal-key-text').map((e) => e.textContent);
  expect(words).toEqual(MAP_KEY.map(([, text]) => text));
});

test('map destinations can be browsed, pinned and cleared under pointer lock. Named pins follow a moving target', () => {
  const { journal, doc } = fakeDoc(false);
  const marks = ['v0', 'v1'].map((id, cell) => ({ id, cell, symbol: '!', detail: '', zone: -1, label: id, x: 0, z: 0 }));
  const chart = { zones: [], marks, pin: null, sealed: false, vaults: [] };
  journal.setStage(1);
  journal.setChart(chart);
  journal.open('map');
  doc.fire('keydown', { code: 'ArrowRight', preventDefault() {} });
  doc.fire('keydown', { code: 'KeyT' });
  expect(journal.mapPin?.id).toBe('v1');
  journal.setChart({ ...chart, marks: [{ ...marks[1]!, cell: 77 }] });
  expect(journal.mapPin?.cell).toBe(77);
  doc.fire('keydown', { code: 'Backspace' });
  expect(journal.mapPin).toBeNull();
});

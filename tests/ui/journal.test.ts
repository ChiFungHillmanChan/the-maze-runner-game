import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { MapMemory } from '../../src/core/mapMemory';
import { newRun } from '../../src/core/rules';
import type { World } from '../../src/core/world';
import type { PlayerState } from '../../src/game/player';
import type { MissionRow } from '../../src/story/missions';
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
  fire(type: string): void {
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn();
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
  readonly clientWidth = 0;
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
const person = (name: string): PeopleRow => ({ id: 'bram', name, duty: 'Farmer', trust: 'Wary', bar: 1, special: null });
const mission = (title: string, done: boolean): MissionRow => ({ id: 'fire' as MissionRow['id'], title, objective: 'Go.', done });

function render(j: Journal, held: number[], people: PeopleRow[], missions: MissionRow[]): void {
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
  render(journal, [0, 2, 3], [person('Bram'), person('Fen')], [mission('A', false), mission('B', true), mission('C', false)]);
  expect(c.pages.textContent).toBe(`3/${CONFIG.PAGES}`);
  expect(c.people.textContent).toBe('2');
  expect(c.missions.textContent).toBe('2'); // the open ones only
  expect(c.endings.textContent).toBe('0/20'); // no book given yet
  for (const t of ['pages', 'people', 'missions', 'endings'] as const) expect(c[t].hidden).toBe(false);
  for (const t of ['map', 'schedule', 'code'] as const) expect([c[t].textContent, c[t].hidden]).toEqual(['', true]);

  // The same again writes nothing; a count gone hides.
  const writes = c.pages.writes;
  render(journal, [0, 2, 3], [person('Bram'), person('Fen')], [mission('A', false), mission('B', true), mission('C', false)]);
  expect(c.pages.writes).toBe(writes);
  render(journal, [], [], [mission('B', true)]);
  expect([c.pages.textContent, c.pages.hidden]).toEqual([`0/${CONFIG.PAGES}`, false]);
  expect([c.people.textContent, c.people.hidden]).toEqual(['', true]);
  expect([c.missions.textContent, c.missions.hidden]).toEqual(['', true]);

  // A closed journal still keeps its counts true for the next open.
  journal.close();
  render(journal, [1], [person('Bram')], []);
  expect([c.pages.textContent, c.people.textContent]).toEqual([`1/${CONFIG.PAGES}`, '1']);
});

test('the Endings tab draws the book setEndings last gave, and counts it', () => {
  const { root, journal } = fakeDoc(false);
  const c = counts(root);
  const pane = root.find('journal-endings');
  journal.setEndings({ 10: { firstDay: 3, times: 2 }, 9: { firstDay: 5, times: 1 } });
  journal.open('endings');
  render(journal, [], [], []);
  expect(c.endings.textContent).toBe('2/20');
  expect(pane.innerHTML).toContain('2 / 20 found');
  expect(pane.innerHTML).toContain('Died in the Maze');
  expect(pane.props.some(([k]) => k === '--endings-fit')).toBe(true);
  journal.setEndings({});
  expect(pane.innerHTML).toContain('0 / 20 found');
});

test('journal refits once fonts finish loading', () => {
  const { root, fonts, journal } = fakeDoc(true);
  expect(fonts.count('loadingdone')).toBe(1);
  const people = root.find('journal-people');
  const pages = root.find('journal-pages');
  const fits = (pane: El, prop: string): number => pane.props.filter(([k]) => k === prop).length;

  journal.open('people');
  render(journal, [0], [person('Bram')], []);
  expect(fits(people, '--people-fit')).toBe(1);
  journal.render(world, new MapMemory(), newRun(), player, 0, [person('Bram')], tp); // nothing changed: no refit
  expect(fits(people, '--people-fit')).toBe(1);

  // The web font lands: the open pane is fitted once more, at once.
  fonts.fire('loadingdone');
  expect(fits(people, '--people-fit')).toBe(2);

  // The Pages tab was fitted in the old font too: it is fitted again when next shown, and only once.
  journal.open('pages');
  render(journal, [0], [person('Bram')], []);
  const pagesFits = fits(pages, '--hint-size');
  expect(pagesFits).toBeGreaterThan(0);
  fonts.fire('loadingdone');
  expect(fits(pages, '--hint-size')).toBe(pagesFits + 1);
  render(journal, [0], [person('Bram')], []);
  expect(fits(pages, '--hint-size')).toBe(pagesFits + 1);

  // A closed journal fits nothing; dispose lets go of the font set.
  journal.close();
  fonts.fire('loadingdone');
  expect(fits(pages, '--hint-size')).toBe(pagesFits + 1);
  journal.dispose();
  expect(fonts.count('loadingdone')).toBe(0);
});

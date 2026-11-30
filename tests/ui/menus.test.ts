import { expect, test } from 'vitest';
import { PANEL_CONTROLS, PEN_CONTROLS, TOUCH_CONTROLS, TOUCH_PANEL_CONTROLS, TOUCH_PEN_CONTROLS, groupOf } from '../../src/ui/controls';
import { CONFIG } from '../../src/config';
import { CELL_COUNT } from '../../src/core/grid';
import { ENDINGS_KEY, EXPORT_KIND, slotKey, slotSummaries, type KV, type SlotState, type SlotSummary } from '../../src/core/save';
import {
  ConfirmGate, EndScreen, IMPORT_NOT_STORED, IMPORT_REFUSED, LEGACY_NOTE, OVERWRITE_PROMPT, QUIT_CONFIRM, TapAgain, TitleScreen, keyGroups,
  endStats, endTitle, exportFileName, firstEmptySlot, overwriteNeedsConfirm, recentSlot, resumable, rollCall, sensitivityLabel,
  SETTINGS_TABS, slotLabel,
} from '../../src/ui/menus';
import { STYLES, cssDepth, enclosingBlock, ruleHeads } from './css';

const summary = { won: true, day: 4, pages: 6, nightsOutside: 2, caught: 1, seed: 7 };

test('the end screen: "Escaped on day N" or "The maze kept you.", then the run in three lines', () => {
  expect(endTitle(summary)).toBe('Escaped on day 4');
  expect(endTitle({ ...summary, won: false })).toBe('The maze kept you.');
  expect(endTitle({ won: true, day: 41, endingNo: 1 })).toBe('Ending 1 · All Together');
  expect(endStats({ ...summary, won: false, pages: 3 })).toEqual([
    ['Pages found', '3 / 6'],
    ['Nights survived outside', '2'],
    ['Times caught', '1'],
  ]);
});

test('the roll call lists out, stayed and lost, leaving empty ones out', () => {
  expect(rollCall({ out: ['rook', 'mara', 'ivo'], stayed: ['fen', 'sol'], lost: ['kit'] })).toEqual([
    'Went out: Rook, Mara and Ivo.',
    'Stayed: Fen and Sol.',
    'Lost: Kit.',
  ]);
  expect(rollCall({ out: ['rook'], stayed: [], lost: [] })).toEqual(['Went out: Rook.']);
  expect(rollCall({ out: [], stayed: ['fen'], lost: ['kit', 'oren'] })).toEqual(['Stayed: Fen.', 'Lost: Kit and Oren.']);
  expect(rollCall({ out: [], stayed: [], lost: [] })).toEqual([]);
});

test('the roll call shows each person by their cast name, and a name already written is left as it is', () => {
  expect(rollCall({ out: ['tamsin', 'Ash'], stayed: [], lost: [] })).toEqual(['Went out: Tamsin and Ash.']);
});

test('M8: the wording of the in-page confirms: Quit asks, a New Game over a save wants a second tap', () => {
  expect(QUIT_CONFIRM).toBe('Quit to title? Progress since dawn is lost.');
  expect(OVERWRITE_PROMPT).toBe('Tap again to overwrite');
});

test('slot row labels', () => {
  expect(slotLabel({ slot: 2, day: 14, seed: 7 }, 2)).toBe('Slot 2 · Day 14');
  expect(slotLabel(null, 3)).toBe('Slot 3 · Empty');
  expect(slotLabel({ slot: 1, day: 1, seed: 7 }, 1)).toBe('Slot 1 · Day 1');
});

test('a dusk save says "evening"; a dawn save, or evening absent, does not', () => {
  expect(slotLabel({ slot: 2, day: 14, seed: 7, evening: true }, 2)).toBe('Slot 2 · Day 14 · evening');
  expect(slotLabel({ slot: 2, day: 14, seed: 7, evening: false }, 2)).toBe('Slot 2 · Day 14');
});

test('M4: a slot that can\'t be read says so, offers no Continue, and New Game or Import over it want the second tap', () => {
  const unreadable = { slot: 2, unreadable: true } as const;
  const saved = { slot: 1, day: 14, seed: 7 };
  expect(slotLabel(unreadable, 2)).toBe("Slot 2 · Can't be read");
  expect(resumable(unreadable)).toBe(false);
  expect(resumable(saved)).toBe(true);
  expect(resumable(null)).toBe(false);
  // The second-tap confirm of New Game and Import (R9): over a saved run and over an unreadable slot, not an empty one.
  expect(overwriteNeedsConfirm(unreadable)).toBe(true);
  expect(overwriteNeedsConfirm(saved)).toBe(true);
  expect(overwriteNeedsConfirm(null)).toBe(false);
  // Enter in the seed field never starts over it.
  expect(firstEmptySlot([saved, unreadable, null])).toBe(3);
  expect(firstEmptySlot([unreadable, unreadable, saved])).toBeNull();
});

test('the title\'s other lines: an old save, and an import that was refused or not stored', () => {
  expect(LEGACY_NOTE).toBe("A save from an older version of the game can't be continued.");
  expect(IMPORT_REFUSED).toBe("That file isn't a save from The Maze of Forgotten Names.");
  expect(IMPORT_NOT_STORED).toBe("The save couldn't be stored in this browser.");
});

test('an export is named for its slot and day', () => {
  expect(exportFileName({ slot: 2, day: 14, seed: 7 })).toBe('forgotten-names-slot2-day14.json');
});

test('Enter in the seed field starts in the first empty slot, or nowhere when every slot is full', () => {
  const s = (slot: number) => ({ slot, day: 3, seed: 1 });
  expect(firstEmptySlot([null, null, null])).toBe(1);
  expect(firstEmptySlot([s(1), null, s(3)])).toBe(2);
  expect(firstEmptySlot([s(1), s(2), null])).toBe(3);
  expect(firstEmptySlot([s(1), s(2), s(3)])).toBeNull();
});

test('overwriting a slot: the first tap arms, a second within the window goes, a late one arms again', () => {
  const w = CONFIG.SAVES.overwriteWindowMs;
  expect(w).toBe(3000);
  const t = new TapAgain();
  expect(t.armed(0)).toBe(false);
  expect(t.tap(1000)).toBe(false); // arms
  expect(t.armed(1000 + w - 1)).toBe(true);
  expect(t.tap(1000 + w - 1)).toBe(true); // the second tap, in time
  expect(t.armed(1000 + w)).toBe(false); // spent
  expect(t.tap(10_000)).toBe(false);
  expect(t.armed(10_000 + w)).toBe(false); // the window ran out
  expect(t.tap(10_000 + w)).toBe(false); // so this tap only arms again
  expect(t.tap(10_000 + w + 10)).toBe(true);
  t.tap(20_000);
  t.reset();
  expect(t.armed(20_001)).toBe(false);
  expect(t.tap(20_002)).toBe(false);
});

test('New Game and Import share the overwrite rule (R9): one tap on an empty slot, a second in time on a filled one', () => {
  const w = CONFIG.SAVES.overwriteWindowMs;
  // Empty slot (nothing to overwrite): every tap goes at once and nothing is armed.
  const empty = new TapAgain();
  expect(empty.tap(0, false)).toBe(true);
  expect(empty.tap(1, false)).toBe(true);
  expect(empty.armed(2)).toBe(false);
  // Filled slot: the first tap only arms; the second within the window goes; a late second tap only arms again.
  const filled = new TapAgain();
  expect(filled.tap(100, true)).toBe(false);
  expect(filled.tap(100 + w - 1, true)).toBe(true);
  expect(filled.tap(5000, true)).toBe(false);
  expect(filled.tap(5000 + w, true)).toBe(false);
  // Each button keeps its own: New Game armed does not let a first Import tap through.
  const newGame = new TapAgain();
  const importFile = new TapAgain();
  expect(newGame.tap(0, true)).toBe(false);
  expect(importFile.tap(10, true)).toBe(false);
  expect(importFile.tap(20, true)).toBe(true);
});

test('M8: a confirm holds the action until Yes, drops it on Cancel, and lets it straight through when not needed', () => {
  const shown: boolean[] = [];
  const gate = new ConfirmGate((asking) => shown.push(asking));
  let ran = 0;
  gate.ask(() => ran++);
  expect([ran, gate.asking, shown]).toEqual([0, true, [true]]);
  gate.yes();
  expect([ran, gate.asking, shown]).toEqual([1, false, [true, false]]);
  gate.yes(); // nothing pending any more
  expect(ran).toBe(1);
  gate.ask(() => ran++);
  gate.no();
  expect([ran, gate.asking]).toEqual([1, false]);
  gate.ask(() => ran++, false); // nothing would be lost
  expect([ran, gate.asking]).toEqual([2, false]);
  gate.ask(() => ran++);
  gate.no(); // a layer hidden mid-question forgets it
  gate.no();
  expect(shown.at(-1)).toBe(false);
  expect(ran).toBe(2);
});

test('the tabs', () => expect(SETTINGS_TABS.map(([, t]) => t)).toEqual(['Game', 'Controls', 'Graphics', 'Sound']));

test('Settings on a desktop: "Mouse sensitivity" and the key tables', () => {
  expect(sensitivityLabel(false)).toBe('Mouse sensitivity');
  expect(keyGroups(false, false)).toEqual(keyGroups(false));
  expect(keyGroups(true, false)).toEqual(keyGroups(true));
});

test('Settings in touch mode: "Look sensitivity", and the thumbs and buttons instead of the keys', () => {
  expect(sensitivityLabel(true)).toBe('Look sensitivity');
  const touch = keyGroups(false, true);
  expect(touch.map((g) => g.title)).toEqual([
    'Moving', 'Talking', 'Working', 'Journal and map', 'Missions', 'At night', 'Game', 'Map pen', 'At the exit panel',
    'In the truck', "At the box's keypad", 'With the gun',
  ]);
  const thumbs = TOUCH_CONTROLS;
  expect(thumbs.map((c) => c.keys)).toEqual(
    ['Left thumb', 'Right thumb', 'Crouch', 'Use', 'Use (hold)', 'Use (cookhouse)', 'Use (to the beat)', 'Tap a reply', '× (Leave)', 'Use (hidden)',
      'Lantern', 'Journal', 'Tap the mini map', 'Pinch, drag', 'Pause', 'Skip (hold)']);
  const left = thumbs[0].action;
  expect(left).toMatch(/^Move/);
  expect(left).toMatch(/edge of the ring to sprint/);
  expect(thumbs[1].action).toMatch(/^Look around/);
  const pen = TOUCH_PEN_CONTROLS, panel = TOUCH_PANEL_CONTROLS;
  expect(pen.map((c) => c.keys)).toEqual(['Draw', 'Pen', 'Eraser', 'Undo', 'Clear (tap twice)', 'Done']);
  expect(pen.slice(1, 5)).toEqual(PEN_CONTROLS.slice(0, 4)); // the pen tools themselves read the same
  expect(panel.map((c) => c.keys)).toEqual(['Tap a glyph', 'Clear', 'Close']);
  expect(panel[1]).toBe(PANEL_CONTROLS[1]);
  expect(touch.find((g) => g.title === 'Map pen')).toEqual(groupOf('Map pen', pen));
  expect(touch.find((g) => g.title === 'At the exit panel')).toEqual(groupOf('At the exit panel', panel));
  for (const list of [thumbs, pen, panel]) {
    for (const c of list) {
      expect(c.action.length).toBeGreaterThan(8);
      expect(`${c.keys}: ${c.action}`).not.toMatch(/\b(Esc|Tab|Shift|WASD|Click|click|Mouse|mouse|key|keys)\b|\b[EFMQ]\b/);
    }
  }
  // Nor do the touch tables name a key, anywhere: not in a cap, a how, a title or a detail.
  for (const g of touch) {
    for (const r of g.rows) {
      expect(`${r.caps.join(' ')} ${r.how ?? ''} ${r.title} ${r.detail ?? ''}`).not.toMatch(/\b(Esc|Tab|Shift|WASD|Click|click|Mouse|mouse|key|keys)\b|\b[EFMQ]\b/);
    }
  }
  // The debug keys are keys on any device: they stay with ?debug=1.
  expect(keyGroups(true, true).map((g) => g.title).at(-1)).toBe('Debug keys (?debug=1)');
});

test('a migrated v2 slot reads as a normal slot', () => {
  const m = new Map<string, string>();
  const kv: KV = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
  // A v2 build's save at the dawn of cycle 39, `seen` run-length encoded, with no people block.
  const v2 = { v: 2, seed: 9, cycle: 39, pages: new Array<boolean>(CONFIG.PAGES).fill(false), caught: 0, nightsOutside: 0, seen: [-1, CELL_COUNT], coreDoorOpen: false };
  kv.setItem(slotKey(1), JSON.stringify(v2));
  const [one] = slotSummaries(kv);
  expect(one).toEqual({ slot: 1, day: 40, seed: 9 });
  expect(slotLabel(one, 1)).toBe('Slot 1 · Day 40');
  expect(resumable(one)).toBe(true);
  expect(exportFileName(one as SlotSummary)).toBe('forgotten-names-slot1-day40.json');
});

test('recentSlot picks the furthest run, evening after the same day\'s dawn, ties to the lower slot', () => {
  expect(recentSlot([{ slot: 1, day: 14, seed: 7 }, { slot: 2, day: 14, seed: 8, evening: true }, null])).toBe(2);
  expect(recentSlot([{ slot: 1, day: 3, seed: 7 }, { slot: 2, unreadable: true }, { slot: 3, day: 3, seed: 9 }])).toBe(1);
  expect(recentSlot([null, null, null])).toBeNull();
  // Neither an unreadable slot nor an empty one is ever the recent row.
  expect(recentSlot([{ slot: 1, unreadable: true }, null, null])).toBeNull();
  expect(recentSlot([null, { slot: 2, day: 2, seed: 1 }, { slot: 3, day: 9, seed: 1 }])).toBe(3);
});

// The title on just enough of a DOM to build it and drive its form (Node has none).

class El {
  className = '';
  textContent = '';
  hidden = false;
  type = '';
  value = '';
  open = false;
  kids: El[] = [];
  parent: El | null = null;
  readonly attrs: Record<string, string> = {};
  private readonly listeners = new Map<string, ((e: { preventDefault(): void; stopPropagation(): void }) => void)[]>();
  constructor(readonly ownerDocument: unknown, readonly tag = 'div') {}
  readonly classList = {
    add: (c: string) => void (this.className = [...new Set([...this.className.split(' ').filter(Boolean), c])].join(' ')),
    remove: (c: string) => void (this.className = this.className.split(' ').filter((k) => k && k !== c).join(' ')),
    toggle: (c: string, on: boolean) => (on ? this.classList.add(c) : this.classList.remove(c)),
  };
  setAttribute(k: string, v: string): void {
    this.attrs[k] = v;
  }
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
  addEventListener(type: string, fn: (e: { preventDefault(): void; stopPropagation(): void }) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  /** Fires `type` here, then up the tree. */
  fire(type: string): void {
    const e = { preventDefault() {}, stopPropagation() {} };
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
}

/** The input types whose Enter submits their form in a browser when they are its only such field (HTML's implicit submission). */
const BLOCKS_IMPLICIT = new Set(['text', 'search', 'url', 'tel', 'email', 'password', 'date', 'month', 'week', 'time', 'datetime-local', 'number']);

/**
 * Enter in `field`, as a browser does it: its form submits when that form has no submit button (a button with no type is
 * one) and `field` is its only field that blocks implicit submission. True when the form submitted.
 */
function pressEnter(field: El): boolean {
  let form = field.parent;
  while (form && form.tag !== 'form') form = form.parent;
  if (!form) return false;
  const inside = form.all();
  if (inside.some((e) => (e.tag === 'button' && (e.type === '' || e.type === 'submit')) || (e.tag === 'input' && e.type === 'submit'))) return false;
  const blocking = inside.filter((e) => e.tag === 'input' && BLOCKS_IMPLICIT.has(e.type));
  if (blocking.length !== 1 || blocking[0] !== field) return false;
  form.fire('submit');
  return true;
}

function title(slots: SlotState[]) {
  const doc: El & { createElement(tag: string): El } = Object.assign(new El(null, 'document'), {
    createElement: (tag: string): El => new El(doc, tag),
  });
  const ui = doc.appendChild(new El(doc));
  const started: [number, string][] = [];
  const continued: number[] = [];
  const endings: number[] = [];
  const notices: number[] = [];
  const screen = new TitleScreen(ui as unknown as HTMLElement, {
    newGame: (slot, seedText) => void started.push([slot, seedText]),
    continueGame: (slot) => void continued.push(slot),
    importFile: () => null,
    slots: () => slots,
    settings: () => {},
    endings: () => void endings.push(1),
    notice: () => void notices.push(1),
  });
  screen.show(false);
  const root = ui.kids[0];
  const rows = root.find((e) => e.has('menu-slots')).kids;
  const button = (row: El, text: string): El => row.find((e) => e.tag === 'button' && e.textContent === text);
  return { root, rows, button, started, continued, endings, notices, seed: root.find((e) => e.tag === 'input' && e.type === 'text'), options: root.find((e) => e.tag === 'details') };
}

test("the title screen's logo is the game's name", () => {
  const t = title([null, null, null]);
  const logo = t.root.find((e) => e.tag === 'h1' && e.has('menu-logo'));
  expect(logo.textContent).toBe('THE MAZE OF FORGOTTEN NAMES');
});

test('the rename leaves the storage keys and the export kind as they were, so old saves still load', () => {
  expect(slotKey(1)).toBe('shiftwall.save.v2.slot1');
  expect(ENDINGS_KEY).toBe('shiftwall.endings.v1');
  expect(EXPORT_KIND).toBe('shiftwall-save');
});

test("the title's Endings button opens the endings book", () => {
  const t = title([null, null, null]);
  const b = t.button(t.root, 'Endings');
  expect(b.has('menu-primary')).toBe(false);
  b.click();
  expect(t.endings).toEqual([1]);
});

test("the title's foot: Settings, Endings, then Content notice, which shows the notice again", () => {
  const t = title([null, null, null]);
  const foot = t.root.find((e) => e.has('menu-foot'));
  expect(foot.kids.filter((e) => e.tag === 'button').map((e) => e.textContent)).toEqual(['Settings', 'Endings', 'Content notice']);
  const b = t.button(foot, 'Content notice');
  expect(b.has('menu-ghost')).toBe(true);
  b.click();
  expect(t.notices).toEqual([1]);
  expect(t.endings).toEqual([]);
});

test("the recent slot's Continue is the primary button, and its row is listed first", () => {
  const t = title([{ slot: 1, day: 3, seed: 1 }, { slot: 2, day: 14, seed: 2, evening: true }, null]);
  expect(t.rows.map((r) => r.className)).toEqual(['menu-slot recent', 'menu-slot', 'menu-slot empty']);
  expect(t.rows.map((r) => r.find((e) => e.has('menu-slot-label')).textContent)).toEqual(['Slot 2 · Day 14 · evening', 'Slot 1 · Day 3', 'Slot 3 · Empty']);
  const [recent, older, empty] = t.rows;
  const button = t.button;
  expect(button(recent, 'Continue').has('menu-primary')).toBe(true);
  // The one primary button on the title: not the older run's Continue, nor an empty slot's New Game.
  expect(button(older, 'Continue').has('menu-primary')).toBe(false);
  expect(button(empty, 'New Game').has('menu-primary')).toBe(false);
  expect(t.root.all().filter((e) => e.has('menu-primary')).length).toBe(1);
  button(recent, 'Continue').click();
  expect(t.continued).toEqual([2]);
});

test('with no run to continue there is no recent row, and an empty slot\'s New Game stays primary', () => {
  const t = title([null, { slot: 2, unreadable: true }, null]);
  expect(t.rows.map((r) => r.className)).toEqual(['menu-slot empty', 'menu-slot', 'menu-slot empty']);
  expect(t.button(t.rows[0], 'New Game').has('menu-primary')).toBe(true);
  expect(t.button(t.rows[1], 'New Game').has('menu-primary')).toBe(false); // it can't be read: a second tap, never the primary
});

test('the seed waits under "New game options", closed at first', () => {
  const t = title([null, null, null]);
  expect(t.options.has('menu-seed')).toBe(true);
  expect(t.options.open).toBe(false);
  expect(t.options.kids[0].tag).toBe('summary');
  expect(t.options.kids[0].textContent).toBe('New game options');
  const label = t.options.find((e) => e.tag === 'label');
  expect([label.has('menu-seed-row'), label.contains(t.seed)]).toEqual([true, true]);
  expect(t.seed).toMatchObject({ type: 'text', placeholder: 'random', autocomplete: 'off', spellcheck: false });
});

test('Enter in the seed field still starts a New Game in the first empty slot, with the disclosure closed or open', () => {
  const t = title([{ slot: 1, day: 5, seed: 1 }, null, null]);
  t.seed.value = '1234';
  expect(pressEnter(t.seed)).toBe(true);
  t.options.open = true;
  t.seed.value = 'pine';
  expect(pressEnter(t.seed)).toBe(true);
  expect(t.started).toEqual([[2, '1234'], [2, 'pine']]);
  // Every slot full: Enter starts nothing.
  const full = title([{ slot: 1, day: 5, seed: 1 }, { slot: 2, day: 5, seed: 1 }, { slot: 3, day: 5, seed: 1 }]);
  expect(pressEnter(full.seed)).toBe(true);
  expect(full.started).toEqual([]);
});

/** The declarations of the top-level rules with exactly this selector, joined. */
function topRule(selector: string): string {
  const { depth } = cssDepth(STYLES);
  return ruleHeads(STYLES, selector)
    .filter((at) => enclosingBlock(STYLES, depth, at) === null)
    .map((at) => STYLES.slice(at, STYLES.indexOf('}', at)))
    .join('\n');
}

test('long strings stay inside their boxes: the slot label shrinks and ellipsises', () => {
  const label = topRule('.menu-slot-label');
  for (const d of ['min-width: 0;', 'overflow: hidden;', 'text-overflow: ellipsis;', 'white-space: nowrap;']) expect(label).toContain(d);
  expect(topRule('.menu-slot')).toMatch(/grid-template-columns: minmax\(0, 1fr\) auto;/);
});

test('menu buttons and the disclosure draw a focus ring in the accent', () => {
  expect(STYLES).toMatch(/^\.menu-button:focus-visible,\n\.menu-seed > summary:focus-visible \{\s*outline: 2px solid var\(--c-accent\);/m);
});

test('reduced motion stops the pause fade and the card fade', () => {
  const m = /@media \(prefers-reduced-motion: reduce\) \{\s*\.menu-pause,\s*\.menu-card \{\s*animation: none;/.exec(STYLES);
  expect(m).not.toBeNull();
});

function endScreen() {
  const doc: El & { createElement(tag: string): El } = Object.assign(new El(null, 'document'), {
    createElement: (tag: string): El => new El(doc, tag),
  });
  const ui = doc.appendChild(new El(doc));
  const calls: string[] = [];
  const screen = new EndScreen(ui as unknown as HTMLElement, {
    newGame: () => void calls.push('newGame'),
    title: () => void calls.push('title'),
    retry: () => void calls.push('retry'),
  });
  const root = ui.kids[0];
  const primary = (): El => root.find((e) => e.has('menu-primary'));
  const lines = (): string[] => root.all().filter((e) => e.tag === 'p' && !e.hidden && e.textContent).map((e) => e.textContent);
  return { screen, root, primary, lines, calls };
}

test('the end screen after an exit ending: its title, and the primary button tries the exit again', () => {
  const e = endScreen();
  e.screen.show({ ...summary, day: 41, endingNo: 1, first: false, retry: true });
  expect(e.root.find((x) => x.has('menu-end-title')).textContent).toBe('Ending 1 · All Together');
  expect(e.primary().textContent).toBe('Try the exit again');
  e.primary().click();
  expect(e.calls).toEqual(['retry']);
  expect(e.lines()).not.toContain('Revealed: what lies outside the maze.'); // not the first time
});

test('the end screen without a retry offers a New Game, and the first time says what the ending reveals', () => {
  const e = endScreen();
  e.screen.show({ ...summary, endingNo: 1, first: true, retry: false });
  expect(e.primary().textContent).toBe('New Game');
  expect(e.lines()).toContain('Hard');
  expect(e.lines()).toContain('Revealed: what lies outside the maze.');
  e.primary().click();
  expect(e.calls).toEqual(['newGame']);
  // An end with no ending number keeps the old title and no ending lines.
  e.screen.show({ ...summary, won: false });
  expect(e.root.find((x) => x.has('menu-end-title')).textContent).toBe('The maze kept you.');
  expect(e.lines()).toEqual(['Seed 7']);
});

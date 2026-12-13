import { expect, test, vi } from 'vitest';
import { PANEL_CONTROLS, PEN_CONTROLS, TOUCH_CONTROLS, TOUCH_PANEL_CONTROLS, TOUCH_PEN_CONTROLS, groupOf } from '../../src/ui/controls';
import { replay } from '../../src/game/replay';
import { CONFIG } from '../../src/config';
import { CELL_COUNT } from '../../src/core/grid';
import { ENDINGS_KEY, EXPORT_KIND, LEGACY_SAVE_KEY, SETTINGS_KEY, slotKey, slotMarksKey, slotSummaries, type KV, type SlotState, type SlotSummary } from '../../src/core/save';
import {
  ConfirmGate, GAME_NAME, IMPORT_NOT_STORED, IMPORT_REFUSED, LEGACY_NOTE, LOGO_LEAD, LOGO_NAME, OVERWRITE_PROMPT, QUIT_CONFIRM, START_HERE, TITLE_TAG, TapAgain, TitleScreen, keyGroups,
  buildLine, exportFileName, firstEmptySlot, overwriteNeedsConfirm, recentSlot, resumable, sensitivityLabel,
  SETTINGS_TABS, slotLabel, titleEntries,
} from '../../src/ui/menus';
import { TitleReel } from '../../src/ui/titleReel';
import { STYLES, cssDepth, enclosingBlock, ruleHeads } from './css';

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
  expect(IMPORT_REFUSED).toBe("That file isn't a save from UNSUPERVISED.");
  expect(IMPORT_NOT_STORED).toBe("The save couldn't be stored in this browser.");
});

test('an export is named for its slot and day', () => {
  expect(exportFileName({ slot: 2, day: 14, seed: 7 })).toBe('unsupervised-slot2-day14.json');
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
    'Moving', 'Talking', 'Working', 'Journal and map', 'Missions', 'At night', 'The delete tool', 'Game', 'Map pen', 'At the exit panel',
    'In the truck', "At the box's keypad", 'With the gun',
  ]);
  const thumbs = TOUCH_CONTROLS;
  expect(thumbs.map((c) => c.keys)).toEqual(
    ['Left thumb', 'Right thumb', 'Jump', 'Crouch', 'Use', 'Use (hold)', 'Use (cookhouse)', 'Use (to the beat)', 'Tap a reply', '× (Leave)', 'Use (hidden)',
      'Lantern', 'Journal', 'Tap the mini map', 'Pinch, drag', 'Pause', 'Skip (hold)', 'Raise / Lower', 'Delete']);
  const left = thumbs[0].action;
  expect(left).toMatch(/^Move/);
  expect(left).toMatch(/hold.*forward past the ring.*1\.5 s to sprint/i);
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
  expect(exportFileName(one as SlotSummary)).toBe('unsupervised-slot1-day40.json');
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
  private readonly listeners = new Map<string, ((e: { target: El; preventDefault(): void; stopPropagation(): void }) => void)[]>();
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
  addEventListener(type: string, fn: (e: { target: El; preventDefault(): void; stopPropagation(): void }) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  /** Fires `type` here, then up the tree, with this element as its target. */
  fire(type: string): void {
    const e = { target: this as El, preventDefault() {}, stopPropagation() {} };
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
  /** The keyboard's focus lands here: the fake document remembers the last one. */
  focus(): void {
    (this.ownerDocument as { focused?: El } | null ?? {}).focused = this;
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

function title(slots: SlotState[], plus = false) {
  const doc: El & { createElement(tag: string): El; focused?: El } = Object.assign(new El(null, 'document'), {
    createElement: (tag: string): El => new El(doc, tag),
  });
  const ui = doc.appendChild(new El(doc));
  const started: [number, string][] = [];
  const continued: number[] = [];
  const opened: string[] = [];
  const screen = new TitleScreen(ui as unknown as HTMLElement, {
    newGame: (slot, seedText) => void started.push([slot, seedText]),
    replayAvailable: () => plus,
    continueGame: (slot) => void continued.push(slot),
    importFile: () => null,
    slots: () => slots,
    settings: () => void opened.push('settings'),
    endings: () => void opened.push('endings'),
    notice: () => void opened.push('notice'),
    report: () => void opened.push('report'),
  });
  screen.show(false);
  const root = ui.kids[0];
  const pane = (cls: string): El => root.find((e) => e.has(cls));
  const button = (within: El, text: string): El => within.find((e) => e.tag === 'button' && e.textContent === text);
  const rows = (cls: string): El[] => pane(cls).find((e) => e.has('menu-slots')).kids;
  return {
    doc, screen, root, pane, button, rows, started, continued, opened,
    menu: pane('title-menu'),
    seed: root.find((e) => e.tag === 'input' && e.type === 'text'),
    /** Which of the three panes is up: exactly one is not hidden. */
    showing: (): string[] => ['title-menu', 'title-new', 'title-load'].filter((cls) => !pane(cls).hidden),
  };
}

test('a click on the title\'s picture, where nothing else is, pauses or plays the reel; one on the menu, a tile or the foot does not', () => {
  const toggle = vi.spyOn(TitleReel.prototype, 'toggle');
  const t = title([null, null, null]);
  t.root.click(); // the layer's own ground, where the reel shows through
  expect(toggle).toHaveBeenCalledTimes(1);
  t.button(t.menu, 'Settings').click();
  t.root.find((e) => e.has('title-tile')).click();
  t.root.find((e) => e.has('title-foot')).click();
  t.root.find((e) => e.has('menu-logo')).click();
  expect(toggle).toHaveBeenCalledTimes(1);
  toggle.mockRestore();
});

test("the line under the title's name is the beta's: the owner's line from the trailer, not the old story's six pages", () => {
  expect(TITLE_TAG).toBe('Once it finds the way, the maze changes it.');
  const t = title([null, null, null]);
  const tags = t.root.all().filter((e) => e.has('menu-tag'));
  expect(tags.map((e) => e.textContent)).toEqual([TITLE_TAG]);
});

test("the title's name is the game's, in two lines: TEST #001 over UNSUPERVISED, and read aloud as the name", () => {
  expect(GAME_NAME).toBe('UNSUPERVISED');
  expect(LOGO_NAME).toBe(GAME_NAME);
  expect(LOGO_LEAD).toBe('TEST #001');
  const t = title([null, null, null]);
  const logo = t.root.find((e) => e.tag === 'h1' && e.has('menu-logo'));
  // The name's two lines, then the two marks an ending can leave on it (beta stage 13), hidden until one does.
  expect(logo.kids.map((k) => [k.tag, k.className, k.textContent])).toEqual([
    ['span', 'menu-logo-lead', 'TEST #001'], ['span', 'menu-logo-name', 'UNSUPERVISED'], ['span', 'title-folder', ''], ['span', 'title-sticker', 'v1.0'],
  ]);
  expect(logo.kids.slice(2).every((k) => k.hidden)).toBe(true);
  expect(logo.attrs['aria-label']).toBe('UNSUPERVISED');
  expect(t.root.all().filter((e) => e.tag === 'h1').length).toBe(1);
});

test("after an ending the title is marked until the next (beta stage 13): the look's mark, the test's number, no people after Nobody Left", () => {
  const t = title([null, null, null]);
  const has = (cls: string): El => t.root.find((e) => e.has(cls));
  const people = t.root.all().filter((e) => e.has('title-tile'))[1];
  t.screen.setLook('v1', 4);
  expect([has('title-sticker').hidden, has('title-folder').hidden, has('title-test').hidden, has('title-test').textContent]).toEqual([false, true, false, 'Test #004']);
  expect(has('title-reel').kids.some((k) => k.has('title-grass'))).toBe(true);
  t.screen.setLook('empty', 4);
  expect([has('title-sticker').hidden, people.hidden]).toEqual([true, true]);
  t.screen.setLook(null, 0);
  expect([people.hidden, has('title-test').hidden]).toEqual([false, true]);
});

test('the rename leaves the storage keys and the export kind as they were, so a save made under the old name still loads; the endings book alone moved, to v2, for the beta\'s new endings (beta stage 01)', () => {
  expect(slotKey(1)).toBe('shiftwall.save.v2.slot1');
  expect(slotMarksKey(1)).toBe('shiftwall.marks.v2.slot1');
  expect(ENDINGS_KEY).toBe('shiftwall.endings.v2');
  expect(SETTINGS_KEY).toBe('shiftwall.settings.v1');
  expect(LEGACY_SAVE_KEY).toBe('shiftwall.save.v1');
  expect(EXPORT_KIND).toBe('shiftwall-save');
});

test('the name is set to the column\'s width, the small line over the large one', () => {
  const logo = topRule('.menu-title .menu-logo');
  expect(logo).toMatch(/display: flex;\s*flex-direction: column;/);
  // A size in plain units first, for a browser that does not know container units; then the column's width.
  expect(logo).toMatch(/font-size: clamp\([^;]+\);\s*font-size: min\(100cqi \/ [\d.]+, 60px\);/);
  expect(logo).toMatch(/white-space: nowrap;/);
  expect(topRule('.menu-title .title-column')).toMatch(/container-type: inline-size;/);
  expect(topRule('.menu-logo-lead')).toMatch(/font-size: max\(0\.36em, 10px\);/);
});

test('the main menu: Continue only with a run to continue, then New Game, Load Game, Settings, Endings, Content notice and Report a Problem', () => {
  expect(titleEntries(2)).toEqual(['Continue', 'New Game', 'Load Game', 'Settings', 'Endings', 'Content notice', 'Report a Problem']);
  expect(titleEntries(null)).toEqual(['New Game', 'Load Game', 'Settings', 'Endings', 'Content notice', 'Report a Problem']);
  const t = title([{ slot: 1, day: 3, seed: 1 }, { slot: 2, day: 14, seed: 2, evening: true }, null]);
  expect(t.menu.kids.map((b) => [b.tag, b.textContent])).toEqual(titleEntries(2).map((text) => ['button', text]));
  expect(t.showing()).toEqual(['title-menu']);
  // A button with no type would submit the form, and Enter in the seed field would stop starting a run.
  expect(t.root.all().filter((e) => e.tag === 'button').every((b) => b.type === 'button')).toBe(true);
});

test("the title's Endings entry opens the endings book, and Content notice shows the notice again; neither is the primary entry", () => {
  const t = title([null, null, null]);
  const endings = t.button(t.menu, 'Endings'), notice = t.button(t.menu, 'Content notice');
  expect([endings.has('title-primary'), notice.has('title-primary')]).toEqual([false, false]);
  endings.click();
  expect(t.opened).toEqual(['endings']);
  notice.click();
  expect(t.opened).toEqual(['endings', 'notice']);
});

test("Continue is the menu's primary entry: it names the furthest run and goes back to it", () => {
  const t = title([{ slot: 1, day: 3, seed: 1 }, { slot: 2, day: 14, seed: 2, evening: true }, null]);
  const go = t.button(t.menu, 'Continue');
  expect(go.has('title-primary')).toBe(true);
  expect(go.find((e) => e.has('title-item-note')).textContent).toBe('Slot 2 · Day 14 · evening');
  expect(t.menu.all().filter((e) => e.has('title-primary')).length).toBe(1);
  go.click();
  expect(t.continued).toEqual([2]);
});

test('with no run to continue there is no Continue, and New Game is the primary entry', () => {
  const t = title([null, { slot: 2, unreadable: true }, null]);
  expect(t.menu.kids.map((b) => b.textContent)).toEqual(['New Game', 'Load Game', 'Settings', 'Endings', 'Content notice', 'Report a Problem']);
  expect(t.button(t.menu, 'New Game').has('title-primary')).toBe(true);
  expect(t.menu.all().filter((e) => e.has('title-primary')).length).toBe(1);
});

test('Settings and Report a Problem go to their panels, and the menu stays up under them', () => {
  const t = title([null, null, null]);
  t.button(t.menu, 'Settings').click();
  t.button(t.menu, 'Report a Problem').click();
  expect(t.opened).toEqual(['settings', 'report']);
  expect(t.showing()).toEqual(['title-menu']);
});

test('New Game opens its pane: a row per slot in slot order, Start here on each, and Back to the menu', () => {
  const t = title([{ slot: 1, day: 3, seed: 1 }, null, null]);
  t.button(t.menu, 'New Game').click();
  expect(t.showing()).toEqual(['title-new']);
  const rows = t.rows('title-new');
  expect(rows.map((r) => r.className)).toEqual(['menu-slot', 'menu-slot empty', 'menu-slot empty']);
  expect(rows.map((r) => r.find((e) => e.has('menu-slot-label')).textContent)).toEqual(['Slot 1 · Day 3', 'Slot 2 · Empty', 'Slot 3 · Empty']);
  // The first empty slot's Start here is the pane's one primary button, and where the keyboard lands.
  expect(rows.map((r) => t.button(r, START_HERE).has('menu-primary'))).toEqual([false, true, false]);
  expect(t.doc.focused).toBe(t.button(rows[1], START_HERE));
  t.seed.value = 'pine';
  t.button(rows[2], START_HERE).click();
  expect(t.started).toEqual([[3, 'pine']]);
  t.button(t.pane('title-new'), 'Back').click();
  expect(t.showing()).toEqual(['title-menu']);
  expect(t.doc.focused).toBe(t.button(t.menu, 'New Game'));
});

test('Start here over a slot that is not empty wants a second tap, and leaving the pane takes the first back', () => {
  const t = title([{ slot: 1, day: 3, seed: 1 }, { slot: 2, unreadable: true }, null]);
  t.button(t.menu, 'New Game').click();
  const [run, unreadable] = t.rows('title-new');
  const start = t.button(run, START_HERE);
  start.click();
  expect([start.textContent, start.has('armed'), t.started]).toEqual([OVERWRITE_PROMPT, true, []]);
  start.click();
  expect(t.started).toEqual([[1, '']]);
  expect(start.textContent).toBe(START_HERE);
  // A save that can't be read is not empty either (M4): one tap never replaces it.
  const over = t.button(unreadable, START_HERE);
  over.click();
  expect(over.has('armed')).toBe(true);
  t.button(t.pane('title-new'), 'Back').click();
  expect([over.textContent, over.has('armed')]).toEqual([START_HERE, false]);
  expect(t.started).toEqual([[1, '']]);
});

test('with every slot full, no Start here is primary: each would overwrite a run', () => {
  const t = title([{ slot: 1, day: 5, seed: 1 }, { slot: 2, day: 5, seed: 1 }, { slot: 3, day: 5, seed: 1 }]);
  t.button(t.menu, 'New Game').click();
  expect(t.pane('title-new').all().filter((e) => e.has('menu-primary')).length).toBe(0);
});

test("Load Game opens its pane: the recent run's row first with the primary Continue, and Import on every slot", () => {
  const t = title([{ slot: 1, day: 3, seed: 1 }, { slot: 2, day: 14, seed: 2, evening: true }, null]);
  t.button(t.menu, 'Load Game').click();
  expect(t.showing()).toEqual(['title-load']);
  const rows = t.rows('title-load');
  expect(rows.map((r) => r.className)).toEqual(['menu-slot recent', 'menu-slot', 'menu-slot empty']);
  expect(rows.map((r) => r.find((e) => e.has('menu-slot-label')).textContent)).toEqual(['Slot 2 · Day 14 · evening', 'Slot 1 · Day 3', 'Slot 3 · Empty']);
  const [recent, older, empty] = rows;
  expect(t.button(recent, 'Continue').has('menu-primary')).toBe(true);
  expect(t.button(older, 'Continue').has('menu-primary')).toBe(false);
  expect(t.pane('title-load').all().filter((e) => e.has('menu-primary')).length).toBe(1);
  expect(empty.all().filter((e) => e.tag === 'button').map((b) => b.textContent)).toEqual(['Import']);
  expect(t.doc.focused).toBe(t.button(recent, 'Continue'));
  t.button(older, 'Continue').click();
  expect(t.continued).toEqual([1]);
  // Import over a run arms first, as Start here does (R9).
  const load = t.button(recent, 'Import');
  load.click();
  expect([load.textContent, load.has('armed')]).toEqual([OVERWRITE_PROMPT, true]);
  t.button(t.pane('title-load'), 'Back').click();
  expect(t.doc.focused).toBe(t.button(t.menu, 'Load Game'));
});

test("a slot that can't be read offers no Continue in Load Game, only Import", () => {
  const t = title([null, { slot: 2, unreadable: true }, null]);
  t.button(t.menu, 'Load Game').click();
  const rows = t.rows('title-load');
  expect(rows.map((r) => r.className)).toEqual(['menu-slot empty', 'menu-slot', 'menu-slot empty']);
  expect(rows[1].all().filter((e) => e.tag === 'button').map((b) => b.textContent)).toEqual(['Import']);
});

test('the title comes back on the main menu, whichever pane it was left on', () => {
  const t = title([null, null, null]);
  t.button(t.menu, 'Load Game').click();
  expect(t.showing()).toEqual(['title-load']);
  t.screen.show(false); // as main.ts's toTitle does after a run
  expect(t.showing()).toEqual(['title-menu']);
});

test('the seed is in the New Game pane, under its rows', () => {
  const t = title([null, null, null]);
  const label = t.pane('title-new').find((e) => e.tag === 'label');
  expect([label.has('menu-seed-row'), label.contains(t.seed)]).toEqual([true, true]);
  expect(t.seed).toMatchObject({ type: 'text', placeholder: 'random', autocomplete: 'off', spellcheck: false });
});

test('Enter in the seed field starts a New Game in the first empty slot', () => {
  const t = title([{ slot: 1, day: 5, seed: 1 }, null, null]);
  t.button(t.menu, 'New Game').click();
  t.seed.value = '1234';
  expect(pressEnter(t.seed)).toBe(true);
  t.seed.value = 'pine';
  expect(pressEnter(t.seed)).toBe(true);
  expect(t.started).toEqual([[2, '1234'], [2, 'pine']]);
  // Every slot full: Enter starts nothing.
  const full = title([{ slot: 1, day: 5, seed: 1 }, { slot: 2, day: 5, seed: 1 }, { slot: 3, day: 5, seed: 1 }]);
  expect(pressEnter(full.seed)).toBe(true);
  expect(full.started).toEqual([]);
});

test('the build line names the commit', () => {
  expect(buildLine('a1b2c3d')).toBe('Build a1b2c3d');
  const t = title([null, null, null]);
  expect(t.root.find((e) => e.has('title-build')).textContent).toMatch(/^Build \S+$/);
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

test('menu buttons, the main menu\'s entries and the scene tiles draw a focus ring in the accent', () => {
  expect(STYLES).toMatch(/^\.menu-button:focus-visible \{\s*outline: 2px solid var\(--c-accent\);/m);
  expect(STYLES).toMatch(/^\.title-item:focus-visible,\n\.title-tile:focus-visible \{\s*outline: 2px solid var\(--c-accent\);/m);
});

test('the title stands over an opaque colour of its own, and its blocks are lifted over the reel', () => {
  // The graphics test draws on the page's one canvas under the title: nothing of it may show through.
  expect(topRule('.menu-title')).toMatch(/background: var\(--c-title-bg\);/);
  expect(topRule('.title-reel')).toMatch(/z-index: 0;/);
  for (const block of ['.menu-title .title-column', '.title-scenes', '.title-foot']) expect(topRule(block), block).toMatch(/position: relative;\s*z-index: 1;/);
  // No blur on the title: a backdrop blur costs a weak graphics chip every frame.
  expect(STYLES).not.toMatch(/backdrop-filter/);
});

test('reduced motion: the title comes up at once and the video does not fade', () => {
  const m = /@media \(prefers-reduced-motion: reduce\) \{\s*\.menu-title \.title-column,\s*\.title-scenes \{\s*animation: none;\s*\}\s*\.title-video \{\s*transition: none;/.exec(STYLES);
  expect(m).not.toBeNull();
});

test('reduced motion stops the pause fade and the card fade', () => {
  const m = /@media \(prefers-reduced-motion: reduce\) \{\s*\.menu-pause,\s*\.menu-card \{\s*animation: none;/.exec(STYLES);
  expect(m).not.toBeNull();
});



test('New Game+ keeps the seed and route optional and honours slot overwrite confirmation', () => {
  replay.load(null);
  replay.reached(0, 'idle');
  const t = title([{ slot: 1, day: 3, seed: 9 }, null, null], true);
  replay.toggle('all'); // a pin on the title's book after rendering
  t.button(t.menu, 'New Game+').click();
  const pane = t.pane('title-new');
  expect(t.button(pane, 'Rescue everyone').attrs['aria-pressed']).toBe('true');
  t.button(pane, 'Previous seed').click();
  expect(t.seed.value).toBe('0');
  t.button(pane, 'New seed').click();
  expect(t.seed.value).toBe('');
  t.button(pane, 'Previous seed').click();
  t.button(pane, 'Outer wall').click();
  const start = t.button(t.rows('title-new')[0], START_HERE);
  start.click();
  expect(t.started).toEqual([]);
  expect(replay.pin).toBe('all');
  start.click();
  expect(t.started).toEqual([[1, '0']]);
  expect(replay.pin).toBe('out');
  t.button(pane, 'Free exploration').click();
  expect(pressEnter(t.seed)).toBe(true);
  expect(replay.pin).toBeNull();
  replay.load(null);
});

import { expect, test } from 'vitest';
import { PANEL_CONTROLS, PEN_CONTROLS } from '../../src/ui/controls';
import { CONFIG } from '../../src/config';
import { CELL_COUNT } from '../../src/core/grid';
import { slotKey, slotSummaries, type KV, type SlotSummary } from '../../src/core/save';
import {
  ConfirmGate, IMPORT_NOT_STORED, IMPORT_REFUSED, LEGACY_NOTE, OVERWRITE_PROMPT, QUIT_CONFIRM, TapAgain, controlSections, endStats,
  endTitle, exportFileName, firstEmptySlot, overwriteNeedsConfirm, resumable, rollCall, sensitivityLabel, SETTINGS_TABS, slotLabel,
} from '../../src/ui/menus';

const summary = { won: true, day: 4, pages: 6, nightsOutside: 2, caught: 1, seed: 7 };

test('the end screen: "Escaped on day N" or "The maze kept you.", then the run in three lines', () => {
  expect(endTitle(summary)).toBe('Escaped on day 4');
  expect(endTitle({ ...summary, won: false })).toBe('The maze kept you.');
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
  expect(LEGACY_NOTE).toBe("A save from an older version of Shiftwall can't be continued.");
  expect(IMPORT_REFUSED).toBe("That file isn't a Shiftwall save.");
  expect(IMPORT_NOT_STORED).toBe("The save couldn't be stored in this browser.");
});

test('an export is named for its slot and day', () => {
  expect(exportFileName({ slot: 2, day: 14, seed: 7 })).toBe('shiftwall-slot2-day14.json');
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

test('Settings on a desktop: "Mouse sensitivity" and the key lists, as before', () => {
  expect(sensitivityLabel(false)).toBe('Mouse sensitivity');
  expect(controlSections(false, false)).toEqual(controlSections(false));
  expect(controlSections(true, false)).toEqual(controlSections(true));
});

test('Settings in touch mode: "Look sensitivity", and the thumbs and buttons instead of the keys', () => {
  expect(sensitivityLabel(true)).toBe('Look sensitivity');
  const touch = controlSections(false, true);
  expect(touch.map(([h]) => h)).toEqual(['Touch controls', 'Map pen', 'At the exit panel']);
  const [thumbs, pen, panel] = touch.map(([, list]) => list);
  expect(thumbs.map((c) => c.keys)).toEqual(
    ['Left thumb', 'Right thumb', 'Crouch', 'Use', 'Use (hold)', 'Use (cookhouse)', 'Use (to the beat)', 'Tap a reply', '× (Leave)', 'Use (hidden)',
      'Lantern', 'Journal', 'Tap the mini map', 'Pinch, drag', 'Pause', 'Skip (hold)']);
  const left = thumbs[0].action;
  expect(left).toMatch(/^Move/);
  expect(left).toMatch(/edge of the ring to sprint/);
  expect(thumbs[1].action).toMatch(/^Look around/);
  expect(pen.map((c) => c.keys)).toEqual(['Draw', 'Pen', 'Eraser', 'Undo', 'Clear (tap twice)', 'Done']);
  expect(pen.slice(1, 5)).toEqual(PEN_CONTROLS.slice(0, 4)); // the pen tools themselves read the same
  expect(panel.map((c) => c.keys)).toEqual(['Tap a glyph', 'Clear', 'Close']);
  expect(panel[1]).toBe(PANEL_CONTROLS[1]);
  for (const list of [thumbs, pen, panel]) {
    for (const c of list) {
      expect(c.action.length).toBeGreaterThan(8);
      expect(`${c.keys}: ${c.action}`).not.toMatch(/\b(Esc|Tab|Shift|WASD|Click|click|Mouse|mouse|key|keys)\b|\b[EFMQ]\b/);
    }
  }
  // The debug keys are keys on any device: they stay with ?debug=1.
  expect(controlSections(true, true).map(([h]) => h)).toEqual(['Touch controls', 'Map pen', 'At the exit panel', 'Debug keys (?debug=1)']);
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
  expect(exportFileName(one as SlotSummary)).toBe('shiftwall-slot1-day40.json');
});

import { expect, test } from 'vitest';
import { PANEL_CONTROLS, PEN_CONTROLS } from '../../src/ui/controls';
import { ConfirmGate, GRAPHICS_CHOICES, GRAPHICS_NOTE, NEW_GAME_CONFIRM, QUIT_CONFIRM, controlSections, endStats, endTitle, sensitivityLabel } from '../../src/ui/menus';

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

test('M8: the wording of the two in-page confirms', () => {
  expect(QUIT_CONFIRM).toBe('Quit to title? Progress since dawn is lost.');
  expect(NEW_GAME_CONFIRM).toBe('Start over? Your saved run will be replaced.');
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
  gate.ask(() => ran++, false); // e.g. New Game with no save to lose
  expect([ran, gate.asking]).toEqual([2, false]);
  gate.ask(() => ran++);
  gate.no(); // a layer hidden mid-question forgets it
  gate.no();
  expect(shown.at(-1)).toBe(false);
  expect(ran).toBe(2);
});

test('the Graphics row: Auto, High and Low, with the note under it', () => {
  expect(GRAPHICS_CHOICES).toEqual([['auto', 'Auto'], ['high', 'High'], ['low', 'Low']]);
  expect(GRAPHICS_NOTE).toBe('Auto picks by device. Smoothing changes on reload.');
});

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
  expect(thumbs.map((c) => c.keys)).toEqual(['Left thumb', 'Right thumb', 'Use', 'Use (hidden)', 'Lantern', 'Journal', 'Pause']);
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

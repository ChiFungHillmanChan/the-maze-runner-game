import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { controlsShown } from '../../src/game/touch';
import { nextSpeed } from '../../src/game/truckDrive';
import { BACK, KEYPAD_LENGTH, KEY_IT, STEP_AWAY, keypadKey } from '../../src/ui/boxKeypad';
import {
  CONTROLS_LINE, DEBUG_CONTROLS, GAME_CONTROLS, GUN_CONTROLS, KEYPAD_CONTROLS, KEY_GROUPS, PANEL_CONTROLS, PEN_CONTROLS, TOUCH_CONTROLS, TOUCH_GROUPS,
  TOUCH_GUN_CONTROLS, TOUCH_KEYPAD_CONTROLS, TOUCH_TRUCK_CONTROLS, TRUCK_CONTROLS, capKind, debugRequested, groupOf,
  type KeyGroup,
} from '../../src/ui/controls';
import { FIRE_HINT } from '../../src/ui/gunHud';
import { skipLabel } from '../../src/ui/cutscene';
import { TABS, TAB_NAMES } from '../../src/ui/journal';
import { keyGroups } from '../../src/ui/menus';

test('the one-line reminder under the menus is built from the full list and reads as before', () => {
  expect(CONTROLS_LINE).toBe('WASD move · Shift sprint · E use · F lantern · Tab journal · M map pen · Esc pause');
});

test('the full list covers every key a player can press, each with a plain description', () => {
  const keys = GAME_CONTROLS.map((c) => c.keys);
  for (const k of ['Click', 'Mouse', 'W A S D', 'Shift (hold)', 'C', 'E', 'E (hold)', '1–4 or click', 'F', 'Tab', 'J', 'Q', 'M', 'Wheel', 'R', 'E (hidden)', 'Esc']) {
    expect(keys).toContain(k);
  }
  expect(keys).not.toContain('Space (hold)');
  for (const c of [...GAME_CONTROLS, ...PANEL_CONTROLS, ...PEN_CONTROLS]) expect(c.action.length).toBeGreaterThan(8);
  expect(new Set(keys).size).toBe(keys.length);
});

test('M draws on the map, and the Map pen section lists every pen tool and the ways out', () => {
  expect(GAME_CONTROLS).toContainEqual({ keys: 'M', action: 'Draw on the map. Time stands still while you draw', short: 'map pen' });
  expect(PEN_CONTROLS.map((c) => c.keys)).toEqual(['Pen', 'Eraser', 'Undo', 'Clear (tap twice)', 'Done / M / Esc']);
  expect(keyGroups(false).find((g) => g.title === 'Map pen')).toEqual(groupOf('Map pen', PEN_CONTROLS));
});

test('the E rows say sleep waits for the scream and give the air and breathing seconds', () => {
  const action = (keys: string) => GAME_CONTROLS.find((c) => c.keys === keys)!.action;
  expect(action('E')).toBe(
    'Use what you face: talk to someone, read the duty board, work at your duty, read the Chart House board, take a page, hide in vines or step out, sleep on the bedroll once the Husks have screamed, or use the exit panel. Also carry and set things down, and swing what you hold');
  expect(action('E (hidden)')).toBe(
    'Step out of the vines. Hidden, you hold your breath for 12 s, then step out to breathe for 1.5 s and slip back in. Move to stay out');
});

test('the E line says E carries and swings, as vaguely as the README does: Settings is open from day 1, so it spoils no later act', () => {
  const row = (list: readonly { keys: string; action: string }[], keys: string) => list.find((c) => c.keys === keys)!.action;
  for (const use of [row(GAME_CONTROLS, 'E'), row(TOUCH_CONTROLS, 'Use')]) {
    expect(use).toMatch(/carry and set things down, and swing what you hold/);
    // Act 3's fire, its trap, the Husk's core and the sealed door's socket are the story's to show.
    expect(use).not.toMatch(/fire|brand|trap|core|socket|sealed|light it/i);
    expect(use).not.toMatch(/open the sealed door/); // Phase 1's six-pages opener is gone (C20)
  }
  // At the panel, a wrong code costs the dial's time (C24).
  expect(row(PANEL_CONTROLS, 'Click a glyph')).toMatch(/A wrong code locks the dial for 3 s/);
});

test('a duty step held down has its own row, E (hold) and Use (hold), in the order the keys come', () => {
  const row = (list: readonly { keys: string; action: string }[], keys: string) => list.find((c) => c.keys === keys);
  expect(row(GAME_CONTROLS, 'E (hold)')!.action).toMatch(/^Hold .*duty/);
  expect(row(TOUCH_CONTROLS, 'Use (hold)')!.action).toBe(row(GAME_CONTROLS, 'E (hold)')!.action);
  const keys = GAME_CONTROLS.map((c) => c.keys), touch = TOUCH_CONTROLS.map((c) => c.keys);
  expect(keys.indexOf('E (hold)')).toBe(keys.indexOf('E') + 1);
  expect(touch.indexOf('Use (hold)')).toBe(touch.indexOf('Use') + 1);
  expect(row(TOUCH_CONTROLS, 'Use')!.action).toMatch(/read the duty board, work at your duty/);
});

test('the cookhouse has its own row after the holds: eat at a meal for a longer sprint tomorrow, or take a bowl to give', () => {
  const row = (list: readonly { keys: string; action: string }[], keys: string) => list.find((c) => c.keys === keys);
  const keys = GAME_CONTROLS.map((c) => c.keys), touch = TOUCH_CONTROLS.map((c) => c.keys);
  expect(keys.indexOf('E (cookhouse)')).toBe(keys.indexOf('E (hold)') + 1);
  expect(touch.indexOf('Use (cookhouse)')).toBe(touch.indexOf('Use (hold)') + 1);
  const action = row(GAME_CONTROLS, 'E (cookhouse)')!.action;
  expect(action).toMatch(/breakfast or supper/);
  expect(action).toMatch(/once a day/);
  expect(action).toMatch(/half as long again/);
  expect(action).toMatch(/take a bowl/i);
  expect(row(TOUCH_CONTROLS, 'Use (cookhouse)')!.action).toBe(action);
});

test('a duty step to the beat has its own row after the cookhouse: press as the task panel\'s dot lights, a miss counts nothing', () => {
  const row = (list: readonly { keys: string; action: string }[], keys: string) => list.find((c) => c.keys === keys);
  const keys = GAME_CONTROLS.map((c) => c.keys), touch = TOUCH_CONTROLS.map((c) => c.keys);
  expect(keys.indexOf('E (to the beat)')).toBe(keys.indexOf('E (cookhouse)') + 1);
  expect(touch.indexOf('Use (to the beat)')).toBe(touch.indexOf('Use (cookhouse)') + 1);
  const action = row(GAME_CONTROLS, 'E (to the beat)')!.action;
  expect(action).toMatch(/duty step/);
  expect(action).toMatch(/dot/);
  expect(action).toMatch(/counts nothing/);
  expect(row(TOUCH_CONTROLS, 'Use (to the beat)')!.action).toBe(action);
});

test("the delete tool's rows (beta stage 10): X and a click, Raise / Lower and Delete, in S18's words, on no debug key", () => {
  const row = (list: readonly { keys: string; action: string }[], keys: string) => list.find((c) => c.keys === keys);
  const keys = KEY_GROUPS.find((g) => g.title === 'The delete tool')!.rows, touch = TOUCH_GROUPS.find((g) => g.title === 'The delete tool')!.rows;
  expect(keys.map((r) => [r.caps, r.title])).toEqual([[['X'], 'Raise or lower the delete tool'], [['Click'], 'Delete what the ring is on']]);
  expect(touch.map((r) => [r.caps, r.title])).toEqual([[['Raise', 'Lower'], 'Raise or lower the delete tool'], [['Delete'], 'Delete what the ring is on']]);
  expect(row(GAME_CONTROLS, 'X')!.action).toMatch(/^Raise or lower the delete tool\. You get it from the box by the Chart House door/);
  expect(row(TOUCH_CONTROLS, 'Delete')!.action).toMatch(/^Delete what the ring is on, /);
  expect(Object.keys(DEBUG_CONTROLS)).not.toContain('X'); // G is the debug god mode: the tool keeps clear of it
});

test('settings shows the debug keys only with ?debug=1', () => {
  const titles = [
    'Moving', 'Talking', 'Working', 'Journal and map', 'Missions', 'At night', 'The delete tool', 'Game', 'Map pen', 'At the exit panel',
    'In the truck', "At the box's keypad", 'With the gun',
  ];
  expect(keyGroups(false).map((g) => g.title)).toEqual(titles);
  expect(keyGroups(true).map((g) => g.title)).toEqual([...titles, 'Debug keys (?debug=1)']);
  expect(keyGroups(true).at(-1)!.rows).toHaveLength(Object.keys(DEBUG_CONTROLS).length);
  expect(debugRequested('?debug=1')).toBe(true);
  expect(debugRequested('?debug=0')).toBe(false);
  expect(debugRequested('')).toBe(false);
});

test('every debug key the game registers is in the list the settings show, and nothing else is', () => {
  // Game registers them through addDebugKeys (debugKeys.ts); a key added in Game itself counts too.
  const game = ['Game.ts', 'debugKeys.ts'].map((f) => readFileSync(new URL(`../../src/game/${f}`, import.meta.url), 'utf8')).join('\n');
  const registered = [...game.matchAll(/debug\.addKey\('([^']+)', DEBUG_CONTROLS\['([^']+)'\]/g)];
  expect(registered.length).toBeGreaterThan(0);
  for (const [, key, label] of registered) expect(key).toBe(label);
  expect(registered.map((m) => m[1]).sort()).toEqual(Object.keys(DEBUG_CONTROLS).sort());
  expect(game).not.toMatch(/debug\.addKey\('[^']+', '/); // no label written outside the list
  // The runners' debug keys (Phase 3): registered, and listed with these words.
  expect(registered.map((m) => m[1])).toEqual(expect.arrayContaining(['Alt+T', 'Alt+Y', 'Alt+L']));
  expect(DEBUG_CONTROLS).toMatchObject({ 'Alt+T': 'pass the wayfinder trial', 'Alt+Y': 'the full forecast', 'Alt+L': 'lose Ivo for good' });
});

test('the right mouse (hold) row is listed and drawn as a gesture', () => {
  expect(GAME_CONTROLS).toContainEqual({
    keys: 'Right mouse (hold)', action: 'In third person, stop and look round at yourself. Let go and the camera comes back behind you',
  });
  const keys = GAME_CONTROLS.map((c) => c.keys);
  expect(keys.indexOf('Right mouse (hold)')).toBe(keys.indexOf('Mouse') + 1); // beside the look, which it is a kind of
  const moving = KEY_GROUPS.find((g) => g.title === 'Moving')!.rows;
  const row = moving.find((r) => r.of?.includes('Right mouse (hold)'));
  expect(row).toMatchObject({ caps: ['Right mouse'], how: 'hold' });
  expect(row!.detail).toMatch(/third person/i);
  expect(capKind('Right mouse')).toBe('gesture');
  // A desktop's alone: touch has no right button, and the one-line reminder stays as it was.
  expect(TOUCH_CONTROLS.map((c) => c.keys).join(' ')).not.toMatch(/right mouse/i);
  expect(CONTROLS_LINE).not.toMatch(/right/i);
});

test('the journal map zooms with the wheel and R centres it, and the wheel scrolls the endings book', () => {
  expect(GAME_CONTROLS).toContainEqual({ keys: 'Wheel', action: 'Zoom the map. On the Endings tab, scroll the book' });
  const journal = keyGroups(false).find((g) => g.title === 'Journal and map')!;
  expect(journal.rows).toContainEqual({ caps: ['Wheel'], title: 'Zoom the map', detail: 'On the Endings tab, the wheel scrolls the book instead.', of: ['Wheel'] });
  expect(GAME_CONTROLS).toContainEqual({ keys: 'R', action: 'Centre the map' });
});

test("the Missions tab's Pin key is listed, in one row that names the wheel too: T pins the marked card (UI-2)", () => {
  expect(GAME_CONTROLS).toContainEqual({
    keys: 'T', action: 'On the Missions tab, pin the marked card: it stays on screen while you play, with an arrow to its place. The wheel moves the mark from card to card',
  });
  const missions = keyGroups(false).find((g) => g.title === 'Missions')!;
  expect(missions.rows).toContainEqual({
    caps: ['T'], how: 'on the Missions tab', title: 'Pin the marked card',
    detail: 'It stays on screen while you play, with an arrow to its place. The wheel moves the mark from card to card.', of: ['T'],
  });
  // One row for the tab's own key in each list, and one for the arrows (NF-10), so the lists' other rows are left as they were.
  expect(GAME_CONTROLS.filter((c) => /Missions tab/.test(c.action)).map((c) => c.keys)).toEqual(['T', '↑ or ↓']);
  expect(GAME_CONTROLS.map((c) => c.keys)).not.toContain('Wheel (missions)');
  // T and not P: P is the debug overlay's, and no plain debug key takes a letter the game uses (ruling R12).
  expect(GAME_CONTROLS.filter((c) => c.keys.split(/[ /]+/).includes('T'))).toHaveLength(1);
  expect(Object.keys(DEBUG_CONTROLS)).not.toContain('T');
  expect(Object.keys(DEBUG_CONTROLS)).toContain('P');
});

test('the arrows are listed for a player with no wheel, in one row after T: the mark on the Missions tab, the book on the Endings tab (NF-10)', () => {
  const row = {
    keys: '↑ or ↓',
    action: 'With the journal open, do what the wheel does there: on the Missions tab, move the mark from card to card and scroll on past the last; on the Endings tab, scroll the book',
  };
  expect(GAME_CONTROLS).toContainEqual(row);
  const keys = GAME_CONTROLS.map((c) => c.keys);
  expect(keys.indexOf('↑ or ↓')).toBe(keys.indexOf('T') + 1);
  expect(keys.slice(keys.indexOf('Q'), keys.indexOf('R') + 1)).toEqual(['Q', 'M', 'Wheel', 'T', '↑ or ↓', 'R']);
  const journal = keyGroups(false).find((g) => g.title === 'Journal and map')!;
  expect(journal.rows.map((r) => r.title)).toEqual(['Open or close the journal', 'Next journal tab', 'Draw on the map', 'Zoom the map', 'Move the mark, or scroll', 'Centre the map', 'Move the map']);
  expect(journal.rows).toContainEqual({
    caps: ['↑', '↓'], join: 'or', how: 'in the journal', title: 'Move the mark, or scroll',
    detail: 'They do what the wheel does: on the Missions tab they move the mark from card to card, then scroll on past the last; on the Endings tab they scroll the book.',
    of: ['↑ or ↓'],
  });
  // Drawn as keys, and free: the game moves on W A S D, and no debug key is an arrow.
  for (const cap of ['↑', '↓']) expect(capKind(cap)).toBe('key');
  expect(Object.keys(DEBUG_CONTROLS).filter((k) => /[↑↓]|Arrow/.test(k))).toEqual([]);
  // The touch lists have no such row: a finger drags the lists.
  expect(TOUCH_CONTROLS.filter((c) => /[↑↓]/.test(c.keys))).toEqual([]);
  const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
  expect(readme).toContain('| ↑ or ↓ (with the journal open) | Drag the list | What the wheel does, for a player with no wheel: on the Missions tab, move the mark from card to card and scroll on past the last; on the Endings tab, scroll the book |');
  expect(readme.indexOf('| ↑ or ↓ (with the journal open)')).toBeGreaterThan(readme.indexOf('| T (on the Missions tab)'));
  expect(readme.indexOf('| ↑ or ↓ (with the journal open)')).toBeLessThan(readme.indexOf('| R | Centre on the map'));
});

test('no plain debug key takes a letter the game uses: the debug reveal is Alt+R, so R centres the map (ruling R12)', () => {
  const letters = GAME_CONTROLS.flatMap((c) => c.keys.split(/[ /]+/)).filter((k) => /^[A-Z]$/.test(k));
  expect(letters).toEqual(expect.arrayContaining(['W', 'E', 'F', 'Q', 'M', 'R']));
  const plain = Object.keys(DEBUG_CONTROLS).filter((k) => !k.startsWith('Alt+'));
  expect(plain.filter((k) => letters.includes(k))).toEqual([]);
  expect(DEBUG_CONTROLS).toHaveProperty('Alt+R', 'reveal pages, exit, vaults');
});

test('digits are free for replies: the debug time keys are Alt+1..3', () => {
  // Review Focus 3: 1-4 pick a reply, so no plain digit is a debug key (ruling C6).
  expect(Object.keys(DEBUG_CONTROLS).filter((k) => /^[0-9]$/.test(k))).toEqual([]);
  expect(DEBUG_CONTROLS).toMatchObject({ 'Alt+1': 'time x1', 'Alt+2': 'time x10', 'Alt+3': 'time x60' });
  const row = (keys: string) => GAME_CONTROLS.find((c) => c.keys === keys);
  expect(row('J')!.action).toMatch(/journal/i);
  expect(row('1–4 or click')!.action).toMatch(/reply/i);
  expect(row('E')!.action).toMatch(/talk to someone/);
  expect(row('Q')!.action).toBe('Next journal tab: Map, then Schedule, then Pages, then Code, then People, then Missions, then Log, then Endings');
  expect(TOUCH_CONTROLS.find((c) => c.keys === 'Tap a reply')!.action).toMatch(/reply/i);
  expect(TOUCH_CONTROLS.find((c) => c.keys === 'Use')!.action).toMatch(/talk to someone/);
});

test('C crouches, and the touch list has its Crouch button and the talk panel\'s × (Leave)', () => {
  const row = (list: readonly { keys: string; action: string }[], keys: string) => list.find((c) => c.keys === keys)!.action;
  expect(row(GAME_CONTROLS, 'C')).toMatch(/^Crouch or stand up\./);
  expect(row(GAME_CONTROLS, 'C')).toMatch(/Shift stands you up/);
  // Cover hides you from the people in the base, never from a Husk: the Husk's clause is its close sense alone.
  for (const list of [GAME_CONTROLS, TOUCH_CONTROLS]) {
    expect(row(list, list === GAME_CONTROLS ? 'C' : 'Crouch')).toMatch(/crops, fences and the trees hide you from people in the base/);
  }
  expect(row(TOUCH_CONTROLS, 'Crouch')).toMatch(/^Crouch or stand up\./);
  expect(row(TOUCH_CONTROLS, 'Crouch')).toMatch(/only a tap on it gets you up/); // the Stand button (ruling P2-R20)
  expect(row(TOUCH_CONTROLS, 'Crouch')).toMatch(/out past the ring creeps on/);
  expect(row(TOUCH_CONTROLS, '× (Leave)')).toMatch(/walk away/i);
  // C is no debug key, and the one-line reminder stays as it was.
  expect(Object.keys(DEBUG_CONTROLS)).not.toContain('C');
  expect(CONTROLS_LINE).not.toMatch(/crouch/i);
  const keys = TOUCH_CONTROLS.map((c) => c.keys);
  expect(keys.indexOf('× (Leave)')).toBe(keys.indexOf('Tap a reply') + 1);
});

test('Settings lists the Chart House board, the mini map and Esc closing the board, and no wayfinder trial', () => {
  const row = (list: readonly { keys: string; action: string }[], keys: string) => list.find((c) => c.keys === keys)!.action;
  for (const list of [GAME_CONTROLS, TOUCH_CONTROLS]) {
    const use = row(list, list === GAME_CONTROLS ? 'E' : 'Use');
    expect(use).toMatch(/Chart House board/);
    expect(use).not.toMatch(/wayfinder/); // the beta has no wayfinders (play-test 2026-12-02)
  }
  // The mini map's tap is a touch row, between the Journal row and the map's pinch.
  const keys = TOUCH_CONTROLS.map((c) => c.keys);
  expect(keys.indexOf('Tap the mini map')).toBe(keys.indexOf('Journal') + 1);
  expect(row(TOUCH_CONTROLS, 'Tap the mini map')).toMatch(/^Open the journal on the map/);
  expect(row(GAME_CONTROLS, 'Esc')).toMatch(/Also closes the exit panel and the Chart House board/);
});

test('the Moving table explains the sprint restart mark and the release gesture for this input', () => {
  for (const [touch, key, release] of [[false, 'Shift', /release Shift/i], [true, 'Left thumb', /inside the ring/i]] as const) {
    const row = keyGroups(false, touch).find((g) => g.title === 'Moving')!.rows.find((r) => r.caps.includes(key));
    expect(row?.detail).toMatch(/15% mark/);
    expect(row?.detail).toMatch(release);
  }
});

test('a jump is a tap in Moving, separate from holding to skip a movie', () => {
  for (const [touch, key, controls] of [[false, 'Space', GAME_CONTROLS], [true, 'Jump', TOUCH_CONTROLS]] as const) {
    const groups = keyGroups(false, touch);
    const jump = groups.find((g) => g.title === 'Moving')!.rows.find((r) => r.caps.includes(key));
    expect(jump).toMatchObject({ caps: [key], title: 'Jump', how: 'tap' });
    expect(jump!.detail).toMatch(/wall top.*2 cells.*walk.*3.*sprint.*stamina/);
    expect(controls.find((c) => c.keys === key)?.action).toContain(jump!.detail);
    expect(groups.find((g) => g.title === 'Game')!.rows).toContainEqual(expect.objectContaining({
      caps: touch ? ['Skip'] : ['Space', 'Esc'], how: 'hold', title: 'Skip a short movie',
    }));
  }
});

test('every Skip control is listed in both tables', () => {
  const row = (list: readonly { keys: string; action: string }[], keys: string) => list.find((c) => c.keys === keys);
  expect(row(GAME_CONTROLS, 'Space or Esc (hold)')).toEqual({ keys: 'Space or Esc (hold)', action: 'Skip a short movie' });
  expect(row(TOUCH_CONTROLS, 'Skip (hold)')).toEqual({ keys: 'Skip (hold)', action: 'Skip a short movie' });
  // The hint over a scene names what the tables list: Space on a keyboard, the Skip button on touch.
  expect(skipLabel(false)).toMatch(/\bSpace\b/);
  expect(skipLabel(true)).toMatch(/\bSkip\b/);
  // Not in the one-line reminder, which stays as it was; a desktop key list never names the touch button, nor the reverse.
  expect(CONTROLS_LINE).not.toMatch(/skip/i);
  expect(row(GAME_CONTROLS, 'Skip (hold)')).toBeUndefined();
  expect(row(TOUCH_CONTROLS, 'Space or Esc (hold)')).toBeUndefined();
});

test('the story\'s debug keys: Alt+C plays the next scene and Alt+X steps the missions, and Phase 3\'s stay as they were', () => {
  expect(DEBUG_CONTROLS).toMatchObject({ 'Alt+C': 'play the next scene', 'Alt+X': 'complete the next mission' });
  expect(DEBUG_CONTROLS).toMatchObject({ 'Alt+T': 'pass the wayfinder trial', 'Alt+Y': 'the full forecast', 'Alt+L': 'lose Ivo for good' });
});

describe('the Settings tables', () => {
  const ofs = (groups: readonly KeyGroup[]) => groups.flatMap((g) => g.rows.flatMap((r) => r.of ?? []));
  const rowsOf = (groups: readonly KeyGroup[]) => groups.flatMap((g) => g.rows);

  test('every control of the flat lists is in a table, and every table row names only controls that are there', () => {
    expect(new Set(ofs(KEY_GROUPS))).toEqual(new Set(GAME_CONTROLS.map((c) => c.keys)));
    expect(new Set(ofs(TOUCH_GROUPS))).toEqual(new Set(TOUCH_CONTROLS.map((c) => c.keys)));
  });

  test('the groups a player looks for, in order, the same on a keyboard and on touch', () => {
    const titles = ['Moving', 'Talking', 'Working', 'Journal and map', 'Missions', 'At night', 'The delete tool', 'Game']; // beta stage 10: the tool
    expect(KEY_GROUPS.map((g) => g.title)).toEqual(titles);
    expect(TOUCH_GROUPS.map((g) => g.title)).toEqual(titles);
    for (const g of [...KEY_GROUPS, ...TOUCH_GROUPS]) expect(g.rows.length).toBeGreaterThan(1);
  });

  test('each row reads at a glance: a short title, its caps, and a full sentence for the rest', () => {
    for (const r of [...rowsOf(KEY_GROUPS), ...rowsOf(TOUCH_GROUPS), ...rowsOf(keyGroups(true)), ...rowsOf(keyGroups(true, true))]) {
      expect(r.caps.length).toBeGreaterThan(0);
      expect(r.title.length).toBeLessThanOrEqual(44);
      expect(r.title).toMatch(/^[A-Z0-9]/);
      if (r.detail !== undefined) expect(r.detail).toMatch(/^[A-Z0-9+].*[.!?]$/);
      if (r.caps.length > 1 && r.join === undefined) expect(r.caps).toEqual(['W', 'A', 'S', 'D']); // only WASD is a set
    }
  });

  test('walking comes first, and talking says a name shows once you have talked', () => {
    expect(KEY_GROUPS[0].rows[0]).toMatchObject({ caps: ['W', 'A', 'S', 'D'], title: 'Walk' });
    expect(TOUCH_GROUPS[0].rows[0]).toMatchObject({ caps: ['Left thumb'], title: 'Move' });
    for (const groups of [KEY_GROUPS, TOUCH_GROUPS]) {
      const talk = groups.find((g) => g.title === 'Talking')!.rows[0];
      expect(talk.title).toBe('Talk');
      expect(talk.detail).toMatch(/Once you have talked with someone, their name shows over their head/);
    }
  });

  test('the tables spoil no later act, as the E line does not', () => {
    for (const r of [...rowsOf(KEY_GROUPS), ...rowsOf(TOUCH_GROUPS)]) {
      expect(`${r.how ?? ''} ${r.title} ${r.detail ?? ''}`).not.toMatch(/fire|brand|trap|core|socket|sealed|light it/i);
    }
  });

  test('a flat list becomes a table: keys split into caps, a bracketed word is how, the words cut into title and rest', () => {
    expect(groupOf('Map pen', PEN_CONTROLS).rows).toEqual([
      { caps: ['Pen'], title: 'Draw in blue ink', detail: 'Route notes, dead ends, arrows. Marks stay put when the walls move.', of: ['Pen'] },
      { caps: ['Eraser'], title: 'Rub out each whole mark it touches', of: ['Eraser'] },
      { caps: ['Undo'], title: 'Take back the last mark', of: ['Undo'] },
      { caps: ['Clear'], how: 'tap twice', title: 'Wipe every mark', detail: 'Tap once, then again within 3 s.', of: ['Clear (tap twice)'] },
      { caps: ['Done', 'M', 'Esc'], join: 'or', title: 'Stop drawing', detail: 'Done or M takes you straight back to the maze; Esc pauses the game.', of: ['Done / M / Esc'] },
    ]);
    expect(groupOf('At the exit panel', PANEL_CONTROLS).rows[2]).toMatchObject({ caps: ['Close', 'E', 'Esc'], join: 'or', title: 'Leave the panel' });
    expect(groupOf('Debug', [{ keys: 'Alt+T', action: 'pass the wayfinder trial' }]).rows[0]).toEqual(
      { caps: ['Alt', 'T'], join: '+', title: 'Pass the wayfinder trial', of: ['Alt+T'] });
  });

  test('a cap is drawn as a key, a button on the glass, or a hand\'s movement', () => {
    for (const k of ['W', 'E', 'Esc', 'Tab', 'Shift', 'Space', '1–4', 'Alt', 'F1']) expect(capKind(k)).toBe('key');
    for (const g of ['Mouse', 'Wheel', 'Click', 'Right-drag', 'Left thumb', 'Right thumb', 'Pinch', 'drag', 'Tap a reply', 'Mini map']) expect(capKind(g)).toBe('gesture');
    for (const b of ['Use', 'Crouch', 'Journal', 'Lantern', 'Pause', 'Skip', 'Pen', 'Done', '×']) expect(capKind(b)).toBe('button');
    // The late tables' caps (W-1): the keypad's keys, a drag and a tap, and the buttons a panel or the glass shows.
    for (const k of ['A–Z', 'Enter', 'Backspace']) expect(capKind(k)).toBe('key');
    for (const g of ['Drag', 'Tap a letter']) expect(capKind(g)).toBe('gesture');
    for (const b of ['Fire', 'Pin', BACK, KEY_IT, STEP_AWAY]) expect(capKind(b)).toBe('button');
  });
});

test("the Q rows name all eight tabs in the journal's own order, and the missions' help names their tab (SP-10)", () => {
  const names = TABS.map((t) => TAB_NAMES[t]);
  expect(names).toHaveLength(8);
  expect(GAME_CONTROLS.find((c) => c.keys === 'Q')!.action).toBe(`Next journal tab: ${names.join(', then ')}`);
  const rows = [...KEY_GROUPS, ...TOUCH_GROUPS].flatMap((g) => g.rows);
  const q = rows.find((r) => r.title === 'Next journal tab')!;
  expect(q.detail).toBe(`${names[0]}, then ${names.slice(1, -1).join(', ')} and ${names[names.length - 1]}.`);
  // W-2: the touch tab strip's rows name the same eight, in the same order, and so does the README's Q row.
  const strip = `Tap a tab to turn to it: ${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}.`;
  expect(TOUCH_CONTROLS.find((c) => c.keys === 'Journal')!.action).toBe(`Open or close the journal. ${strip} The game keeps running while it is open`);
  expect(rows.find((r) => r.caps[0] === 'Journal' && r.title === 'Open or close the journal')!.detail).toBe(`${strip} The game keeps running while it is open.`);
  const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
  expect(readme).toContain(`| Q | Tap a tab | Next journal tab: ${names[0]}, then ${names.slice(1, -1).join(', ')} and ${names[names.length - 1]}, then round to ${names[0]} again |`);
  // Endings is the last tab now, so "the last tab" would send a player to the wrong one.
  const missions = rows.filter((r) => r.title === 'See your missions');
  expect(missions).toHaveLength(2);
  for (const r of missions) {
    expect(r.detail).toMatch(/^Your missions are on the journal's Missions tab\./);
    expect(r.detail).not.toMatch(/last tab/);
  }
});

describe('the controls a player meets late: the gun, the truck, the box keypad and the mission board (W-1)', () => {
  const src = (path: string) => readFileSync(new URL(`../../src/${path}`, import.meta.url), 'utf8');
  const action = (list: readonly { keys: string; action: string }[], keys: string) => list.find((c) => c.keys === keys)!.action;
  const table = (touch: boolean, title: string) => keyGroups(false, touch).find((g) => g.title === title);

  test('Settings has a table for each of the three, on a keyboard and on touch, after the exit panel and before the debug keys', () => {
    const late = ['In the truck', "At the box's keypad", 'With the gun'];
    expect(keyGroups(false).map((g) => g.title).slice(-3)).toEqual(late);
    expect(keyGroups(false, true).map((g) => g.title).slice(-3)).toEqual(late);
    expect(keyGroups(true).map((g) => g.title).slice(-4, -1)).toEqual(late);
    expect(table(false, 'In the truck')).toEqual(groupOf('In the truck', TRUCK_CONTROLS));
    expect(table(true, 'In the truck')).toEqual(groupOf('In the truck', TOUCH_TRUCK_CONTROLS));
    expect(table(false, "At the box's keypad")).toEqual(groupOf("At the box's keypad", KEYPAD_CONTROLS));
    expect(table(true, "At the box's keypad")).toEqual(groupOf("At the box's keypad", TOUCH_KEYPAD_CONTROLS));
    expect(table(false, 'With the gun')).toEqual(groupOf('With the gun', GUN_CONTROLS));
    expect(table(true, 'With the gun')).toEqual(groupOf('With the gun', TOUCH_GUN_CONTROLS));
    for (const list of [TRUCK_CONTROLS, TOUCH_TRUCK_CONTROLS, KEYPAD_CONTROLS, TOUCH_KEYPAD_CONTROLS, GUN_CONTROLS, TOUCH_GUN_CONTROLS]) {
      expect(new Set(list.map((c) => c.keys)).size).toBe(list.length);
      for (const c of list) expect(c.action.length).toBeGreaterThan(8);
    }
  });

  test('the gun: the mouse aims and a click fires one bullet; on touch a drag aims and the Fire button fires', () => {
    expect(GUN_CONTROLS.map((c) => c.keys)).toEqual(['Mouse', 'Click']);
    expect(TOUCH_GUN_CONTROLS.map((c) => c.keys)).toEqual(['Drag', 'Fire']);
    for (const aim of [action(GUN_CONTROLS, 'Mouse'), action(TOUCH_GUN_CONTROLS, 'Drag')]) {
      expect(aim).toMatch(/^Aim\. /);
      expect(aim).toMatch(/The ring in the middle of the screen marks where the shot goes, and the screen names who it is on, or whose Husk it is/);
      expect(aim).toMatch(/You stand still while you hold the gun$/); // the armed step turns the look and walks nobody
    }
    for (const fire of [action(GUN_CONTROLS, 'Click'), action(TOUCH_GUN_CONTROLS, 'Fire')]) expect(fire).toMatch(/^Fire one bullet\. The screen counts the bullets left/);
    // The click is the gun HUD's own hint; the button is the one the glass shows, with the three that stay up beside it.
    expect(FIRE_HINT).toBe('Click to fire');
    expect(src('ui/touchControls.ts')).toContain("button('touch-fire', 'Fire', 'fire')");
    expect(controlsShown(true, null, false, true)).toBe('aim');
    expect(action(TOUCH_GUN_CONTROLS, 'Drag')).toMatch(/Drag anywhere off a button/);
    expect(action(TOUCH_GUN_CONTROLS, 'Fire')).toMatch(/Only Fire, Use, Journal and Pause are up while you hold the gun$/);
  });

  test('the truck: E gets you in and out, W drives, S brakes and then backs up, A and D steer, and Lio goes where you look', () => {
    expect(TRUCK_CONTROLS.map((c) => c.keys)).toEqual(['E (at the truck)', 'W', 'S', 'A or D', 'W or S (as Lio drives)', 'E (in the seat)']);
    expect(TOUCH_TRUCK_CONTROLS.map((c) => c.keys)).toEqual(['Use (at the truck)', 'Left thumb', 'Left thumb (as Lio drives)', 'Use (in the seat)']);
    // The drive's own rule: forward goes; back brakes a truck that rolls, to a stop, and from a stop it backs up.
    expect(nextSpeed(0, 1, 1)).toBeGreaterThan(0);
    expect(nextSpeed(5, -1, 0.1)).toBeLessThan(5);
    expect(nextSpeed(5, -1, 10)).toBe(0);
    expect(nextSpeed(0, -1, 1)).toBeLessThan(0);
    expect(action(TRUCK_CONTROLS, 'W')).toBe('Drive forward');
    expect(action(TRUCK_CONTROLS, 'S')).toBe('Brake. Keep holding it after the truck stops to back up');
    expect(action(TRUCK_CONTROLS, 'A or D')).toBe('Steer left or right');
    expect(action(TOUCH_TRUCK_CONTROLS, 'Left thumb')).toBe('Drive. Push forward to go, and to the left or right to steer. Pull back to brake, and keep it back to back up');
    // Getting in is the truck's own use, and until the lesson is passed it is Lio who drives, by day and near her.
    for (const list of [TRUCK_CONTROLS, TOUCH_TRUCK_CONTROLS]) {
      const [into, out] = [list[0].action, list[list.length - 1].action];
      expect(into).toMatch(/^Get in\. Before Lio has taught you to drive, only he drives it: ask by day, while he is near the truck$/);
      expect(out).toMatch(/^Get out\. /);
      // Lio drives while you push forward, backs up while you pull back, and steers by your view.
      expect(list[list.length - 2].action).toMatch(/^Tell Lio to go, or to back up.*He steers the way you look/);
    }
    for (const prompt of ['Get out', 'Ask Lio to drive', 'Ask Lio for a driving lesson', 'Drive the truck']) expect(src('game/truck.ts')).toContain(`prompt: '${prompt}'`);
    expect(src('game/truck.ts')).toContain('fwd > LIO_STICK');
    // The Crouch button is put away in the seat, and the Use button says Get out.
    expect(action(TOUCH_TRUCK_CONTROLS, 'Use (in the seat)')).toMatch(/The button says Get out, and Crouch is put away while you sit in the truck$/);
  });

  test("the box's keypad: the letters, Backspace, Enter and Esc, each beside the pad's own button", () => {
    expect(KEYPAD_LENGTH).toBe(4); // beta stage 10: LICO
    expect(KEYPAD_CONTROLS.map((c) => c.keys)).toEqual(['A–Z', `Backspace or ${BACK}`, `Enter or ${KEY_IT}`, `Esc or ${STEP_AWAY}`]);
    expect(TOUCH_KEYPAD_CONTROLS.map((c) => c.keys)).toEqual(['Tap a letter', BACK, KEY_IT, STEP_AWAY]);
    // What each key does on the open pad (keypadKey), and the row that says so.
    expect(keypadKey('a', 'AB')).toMatchObject({ code: 'ABA', submit: null, cancel: false });
    expect(action(KEYPAD_CONTROLS, 'A–Z')).toBe('Type a letter, four in all. You can click the letters on the pad instead');
    expect(keypadKey('Backspace', 'AB').code).toBe('A');
    expect(keypadKey('Enter', 'ABCD').submit).toBe('ABCD');
    expect(keypadKey('Enter', 'ABC').submit).toBeNull();
    expect(keypadKey('Escape', 'AB').cancel).toBe(true);
    const rows: [string, string, string][] = [
      [`Backspace or ${BACK}`, BACK, 'Take the last letter back'],
      [`Enter or ${KEY_IT}`, KEY_IT, 'Try the four letters. Nothing happens until all four are in'],
      [`Esc or ${STEP_AWAY}`, STEP_AWAY, 'Leave the box as it is'],
    ];
    for (const [keys, tap, says] of rows) {
      expect(action(KEYPAD_CONTROLS, keys)).toBe(says);
      expect(action(TOUCH_KEYPAD_CONTROLS, tap)).toBe(says);
    }
    expect(action(TOUCH_KEYPAD_CONTROLS, 'Tap a letter')).toBe('Put it in the next cell, four in all');
  });

  test('the mission board leads the Missions table: read at the duty board, a card pinned, and put away', () => {
    const missions = (groups: readonly KeyGroup[]) => groups.find((g) => g.title === 'Missions')!.rows;
    const pin = { caps: ['Pin'], how: 'on a card', title: 'Pin a mission', detail: 'It stays on screen while you play, with an arrow to its place.' };
    expect(missions(KEY_GROUPS).slice(0, 2)).toEqual([
      { caps: ['E'], how: 'at the duty board', title: 'Read the duty board', detail: 'The clock stops while you read. E, Esc or its Close button puts it away.' },
      pin,
    ]);
    expect(missions(TOUCH_GROUPS).slice(0, 2)).toEqual([
      { caps: ['Use'], how: 'at the duty board', title: 'Read the duty board', detail: 'The clock stops while you read. Its Close button puts it away.' },
      pin,
    ]);
    // The board's Close (the duty board's, in the mission board's shell: beta stage 04) and the Missions tab's Pin; and in
    // touch mode the board holds the run as a menu does, with no button of the glass up.
    expect(src('ui/dutyBoard.ts')).toContain("'mission-board-close', 'Close'");
    expect(src('ui/missionsTab.ts')).toContain('class="journal-pin"'); // the Pin row is the Missions tab's now
    expect(controlsShown(true, 'menu', false)).toBe('none');
  });
});

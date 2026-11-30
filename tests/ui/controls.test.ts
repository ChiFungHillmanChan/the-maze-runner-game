import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  CONTROLS_LINE, DEBUG_CONTROLS, GAME_CONTROLS, KEY_GROUPS, PANEL_CONTROLS, PEN_CONTROLS, TOUCH_CONTROLS, TOUCH_GROUPS, capKind, debugRequested, groupOf,
  type KeyGroup,
} from '../../src/ui/controls';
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
    'Use what you face: talk to someone, read the duty board, work at your duty, read the Chart House board, start the wayfinder trial at its post, take a page, hide in vines or step out, sleep on the bedroll once the Husks have screamed, or use the exit panel. Also carry and set things down, and swing what you hold');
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

test('settings shows the debug keys only with ?debug=1', () => {
  const titles = ['Moving', 'Talking', 'Working', 'Journal and map', 'Missions', 'At night', 'Game', 'Map pen', 'At the exit panel'];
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

test('the journal map zooms with the wheel and R centres it, and the wheel scrolls the endings book', () => {
  expect(GAME_CONTROLS).toContainEqual({ keys: 'Wheel', action: 'Zoom the map. On the Endings tab, scroll the book' });
  const journal = keyGroups(false).find((g) => g.title === 'Journal and map')!;
  expect(journal.rows).toContainEqual({ caps: ['Wheel'], title: 'Zoom the map', detail: 'On the Endings tab it scrolls the book.', of: ['Wheel'] });
  expect(GAME_CONTROLS).toContainEqual({ keys: 'R', action: 'Centre the map' });
});

test("the Missions tab's keys are listed: the wheel moves the mark from card to card, and T pins the marked card (UI-2)", () => {
  expect(GAME_CONTROLS).toContainEqual({
    keys: 'Wheel (missions)', action: 'On the Missions tab, move the mark from card to card. Past the last card it scrolls on, to the done and the hidden missions',
  });
  expect(GAME_CONTROLS).toContainEqual({ keys: 'T', action: 'On the Missions tab, pin the marked card: it stays on screen while you play, with an arrow to its place' });
  const missions = keyGroups(false).find((g) => g.title === 'Missions')!;
  expect(missions.rows).toContainEqual({
    caps: ['Wheel'], how: 'on the Missions tab', title: 'Move the mark from card to card',
    detail: 'Past the last card it scrolls on, to the done and the hidden missions.', of: ['Wheel (missions)'],
  });
  expect(missions.rows).toContainEqual({
    caps: ['T'], how: 'on the Missions tab', title: 'Pin the marked card', detail: 'It stays on screen while you play, with an arrow to its place.', of: ['T'],
  });
  // T and not P: P is the debug overlay's, and no plain debug key takes a letter the game uses (ruling R12).
  expect(GAME_CONTROLS.filter((c) => c.keys.split(/[ /]+/).includes('T'))).toHaveLength(1);
  expect(Object.keys(DEBUG_CONTROLS)).not.toContain('T');
  expect(Object.keys(DEBUG_CONTROLS)).toContain('P');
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
  expect(row('Q')!.action).toBe('Next journal tab: Map, then Schedule, then Pages, then Code, then People, then Missions, then Endings');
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
  expect(row(TOUCH_CONTROLS, 'Crouch')).toMatch(/edge of the ring creeps on/);
  expect(row(TOUCH_CONTROLS, '× (Leave)')).toMatch(/walk away/i);
  // C is no debug key, and the one-line reminder stays as it was.
  expect(Object.keys(DEBUG_CONTROLS)).not.toContain('C');
  expect(CONTROLS_LINE).not.toMatch(/crouch/i);
  const keys = TOUCH_CONTROLS.map((c) => c.keys);
  expect(keys.indexOf('× (Leave)')).toBe(keys.indexOf('Tap a reply') + 1);
});

test('Settings lists the Chart House board, the runner test, the mini map and Esc closing the board', () => {
  const row = (list: readonly { keys: string; action: string }[], keys: string) => list.find((c) => c.keys === keys)!.action;
  for (const list of [GAME_CONTROLS, TOUCH_CONTROLS]) {
    const use = row(list, list === GAME_CONTROLS ? 'E' : 'Use');
    expect(use).toMatch(/Chart House board/);
    expect(use).toMatch(/wayfinder trial/);
  }
  // The mini map's tap is a touch row, between the Journal row and the map's pinch.
  const keys = TOUCH_CONTROLS.map((c) => c.keys);
  expect(keys.indexOf('Tap the mini map')).toBe(keys.indexOf('Journal') + 1);
  expect(row(TOUCH_CONTROLS, 'Tap the mini map')).toMatch(/^Open the journal on the map/);
  expect(row(GAME_CONTROLS, 'Esc')).toMatch(/Also closes the exit panel and the Chart House board/);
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
    const titles = ['Moving', 'Talking', 'Working', 'Journal and map', 'Missions', 'At night', 'Game'];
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
      { caps: ['Done', 'M', 'Esc'], join: 'or', title: 'Stop drawing', detail: 'Done or M goes straight back to the maze; Esc pauses.', of: ['Done / M / Esc'] },
    ]);
    expect(groupOf('At the exit panel', PANEL_CONTROLS).rows[2]).toMatchObject({ caps: ['Close', 'E', 'Esc'], join: 'or', title: 'Leave the panel' });
    expect(groupOf('Debug', [{ keys: 'Alt+T', action: 'pass the wayfinder trial' }]).rows[0]).toEqual(
      { caps: ['Alt', 'T'], join: '+', title: 'Pass the wayfinder trial', of: ['Alt+T'] });
  });

  test('a cap is drawn as a key, a button on the glass, or a hand\'s movement', () => {
    for (const k of ['W', 'E', 'Esc', 'Tab', 'Shift', 'Space', '1–4', 'Alt', 'F1']) expect(capKind(k)).toBe('key');
    for (const g of ['Mouse', 'Wheel', 'Click', 'Right-drag', 'Left thumb', 'Right thumb', 'Pinch', 'drag', 'Tap a reply', 'Mini map']) expect(capKind(g)).toBe('gesture');
    for (const b of ['Use', 'Crouch', 'Journal', 'Lantern', 'Pause', 'Skip', 'Pen', 'Done', '×']) expect(capKind(b)).toBe('button');
  });
});

test("the Q rows name all seven tabs in the journal's own order, and the missions' help names their tab (SP-10)", () => {
  const names = TABS.map((t) => TAB_NAMES[t]);
  expect(names).toHaveLength(7);
  expect(GAME_CONTROLS.find((c) => c.keys === 'Q')!.action).toBe(`Next journal tab: ${names.join(', then ')}`);
  const rows = [...KEY_GROUPS, ...TOUCH_GROUPS].flatMap((g) => g.rows);
  const q = rows.find((r) => r.title === 'Next journal tab')!;
  expect(q.detail).toBe(`${names[0]}, then ${names.slice(1, -1).join(', ')} and ${names[names.length - 1]}.`);
  // Endings is the last tab now, so "the last tab" would send a player to the wrong one.
  const missions = rows.filter((r) => r.title === 'See your missions');
  expect(missions).toHaveLength(2);
  for (const r of missions) {
    expect(r.detail).toMatch(/^Your missions are on the journal's Missions tab\./);
    expect(r.detail).not.toMatch(/last tab/);
  }
});

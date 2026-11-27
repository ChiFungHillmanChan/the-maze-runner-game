import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { CONTROLS_LINE, DEBUG_CONTROLS, GAME_CONTROLS, PANEL_CONTROLS, PEN_CONTROLS, TOUCH_CONTROLS, debugRequested } from '../../src/ui/controls';
import { skipLabel } from '../../src/ui/cutscene';
import { controlSections } from '../../src/ui/menus';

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
  expect(controlSections(false).find(([h]) => h === 'Map pen')![1]).toBe(PEN_CONTROLS);
});

test('the E rows say sleep waits for the scream and give the air and breathing seconds', () => {
  const action = (keys: string) => GAME_CONTROLS.find((c) => c.keys === keys)!.action;
  expect(action('E')).toBe(
    'Use what you face: talk to someone, read the duty board, work at your duty, read the Chart House board, start the runner test at its post, take a page, hide in vines or step out, sleep on the bedroll once the Husks have screamed, or use the exit panel. Also carry and set things down, and swing what you hold');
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
  expect(controlSections(false).map(([h]) => h)).toEqual(['Controls', 'Map pen', 'At the exit panel']);
  expect(controlSections(true).map(([h]) => h)).toEqual(['Controls', 'Map pen', 'At the exit panel', 'Debug keys (?debug=1)']);
  expect(controlSections(true)[3][1]).toHaveLength(Object.keys(DEBUG_CONTROLS).length);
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
  expect(DEBUG_CONTROLS).toMatchObject({ 'Alt+T': 'pass the runner test', 'Alt+Y': 'the full forecast', 'Alt+L': 'lose Ivo for good' });
});

test('the journal map zooms with the wheel and R centres it', () => {
  expect(GAME_CONTROLS).toContainEqual({ keys: 'Wheel', action: 'Zoom the map' });
  expect(GAME_CONTROLS).toContainEqual({ keys: 'R', action: 'Centre the map' });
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
  expect(row('Q')!.action).toBe('Next journal tab: Map, then Schedule, then Pages, then Code, then People, then Missions');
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
    expect(use).toMatch(/runner test/);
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
  expect(DEBUG_CONTROLS).toMatchObject({ 'Alt+T': 'pass the runner test', 'Alt+Y': 'the full forecast', 'Alt+L': 'lose Ivo for good' });
});

import { expect, test } from 'vitest';
import { PauseWatch, pauseReason, soundHeld } from '../../src/game/pause';

test('pauseReason (Review Focus 5)', () => {
  const base = { locked: true, tabHidden: false, menuOpen: false, status: 'playing' as const };
  expect(pauseReason(base)).toBeNull(); expect(pauseReason({ ...base, locked: false })).toBe('focus');
  expect(pauseReason({ ...base, tabHidden: true })).toBe('focus'); expect(pauseReason({ ...base, menuOpen: true })).toBe('menu');
  expect(pauseReason({ ...base, status: 'won' })).toBe('ended');
});

test('an open menu is never "focus", even unlocked; a finished run is "ended" whatever else holds', () => {
  const base = { locked: true, tabHidden: false, menuOpen: false, status: 'playing' as const };
  expect(pauseReason({ ...base, locked: false, menuOpen: true })).toBe('menu');
  expect(pauseReason({ ...base, status: 'lost' })).toBe('ended');
  expect(pauseReason({ locked: false, tabHidden: true, menuOpen: true, status: 'lost' })).toBe('ended');
});

test('sound holds while paused, except at the exit panel in a visible tab; a finished run is silenced instead', () => {
  expect(soundHeld(null, { exitPanelOpen: false, tabHidden: false })).toBe(false);
  expect(soundHeld('focus', { exitPanelOpen: false, tabHidden: false })).toBe(true);
  expect(soundHeld('focus', { exitPanelOpen: false, tabHidden: true })).toBe(true);
  expect(soundHeld('menu', { exitPanelOpen: false, tabHidden: false })).toBe(true); // settings
  expect(soundHeld('menu', { exitPanelOpen: true, tabHidden: false })).toBe(false); // its buzz and the door are heard
  expect(soundHeld('menu', { exitPanelOpen: true, tabHidden: true })).toBe(true);
  expect(soundHeld('ended', { exitPanelOpen: false, tabHidden: false })).toBe(false);
});

test('PauseWatch reports each change once: Esc mid-night, Settings from the pause menu, back, then a click', () => {
  const w = new PauseWatch();
  const playing = { locked: true, tabHidden: false, menuOpen: false, status: 'playing' as const, exitPanelOpen: false };
  expect(w.update(playing)).toEqual({ reason: false, sound: false });
  expect(w.update({ ...playing, locked: false })).toEqual({ reason: true, sound: true }); // Esc: "Click to resume"
  expect([w.reason, w.soundOff]).toEqual(['focus', true]);
  expect(w.update({ ...playing, locked: false })).toEqual({ reason: false, sound: false }); // no repeat every frame
  expect(w.update({ ...playing, locked: false, menuOpen: true })).toEqual({ reason: true, sound: false }); // Settings
  expect(w.reason).toBe('menu');
  expect(w.update({ ...playing, locked: false })).toEqual({ reason: true, sound: false }); // Back to the pause menu
  expect(w.update(playing)).toEqual({ reason: true, sound: true }); // the click took the lock
  expect([w.reason, w.soundOff]).toEqual([null, false]);
  // The exit panel freezes the run but keeps its sound; a win ends the run without suspending anything.
  expect(w.update({ ...playing, locked: false, menuOpen: true, exitPanelOpen: true })).toEqual({ reason: true, sound: false });
  expect(w.update({ ...playing, status: 'won' })).toEqual({ reason: true, sound: false });
  expect(w.reason).toBe('ended');
});

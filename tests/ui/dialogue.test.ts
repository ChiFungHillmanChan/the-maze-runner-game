import { expect, test } from 'vitest';
import { replyKey, replyLabel } from '../../src/ui/dialogue';

// The talk panel's labels and keys: which key picks which reply on screen, and which keys it leaves alone.

const key = (code: string, more: Partial<Parameters<typeof replyKey>[0]> = {}): Parameters<typeof replyKey>[0] => ({
  code, repeat: false, altKey: false, ctrlKey: false, metaKey: false, ...more,
});

test('a reply reads its key and two spaces, then its text; touch mode has no key, so no digit', () => {
  expect(replyLabel(0, 'Where am I?', false)).toBe('1  Where am I?');
  expect(replyLabel(3, 'Who made them?', false)).toBe('4  Who made them?');
  expect(replyLabel(0, 'Where am I?', true)).toBe('Where am I?');
});

test('1 to 4 pick a reply on screen and Esc walks away; a held key or one with Alt, Ctrl or Cmd does nothing', () => {
  expect(replyKey(key('Digit1'), 3)).toBe(0);
  expect(replyKey(key('Numpad3'), 3)).toBe(2);
  expect(replyKey(key('Digit4'), 3)).toBeNull(); // only three on screen
  expect(replyKey(key('Digit5'), 4)).toBeNull();
  expect(replyKey(key('KeyE'), 3)).toBeNull();
  expect(replyKey(key('Escape'), 2)).toBe('close');
  // A key held through one node never picks on the next.
  expect(replyKey(key('Digit2', { repeat: true }), 3)).toBeNull();
  // Alt+1..3 are the debug time keys; Ctrl and Cmd belong to the browser.
  expect(replyKey(key('Digit1', { altKey: true }), 3)).toBeNull();
  expect(replyKey(key('Digit1', { ctrlKey: true }), 3)).toBeNull();
  expect(replyKey(key('Digit1', { metaKey: true }), 3)).toBeNull();
});

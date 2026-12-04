import { expect, test } from 'vitest';
import { KeypadPrompt, type KeypadPad } from '../../src/game/keypadPrompt';

// The keypad as the story opens it: the pad is built on first use, and the run's input is freed as it opens and taken
// back as it closes, before the story hears the code.

function build() {
  const log: string[] = [];
  let built = 0;
  let close: ((code: string | null) => void) | null = null;
  const pad: KeypadPad = {
    get isOpen() {
      return close !== null;
    },
    open(onDone) {
      log.push('pad.open');
      close = onDone;
    },
    dispose: () => void log.push('pad.dispose'),
  };
  const prompt = new KeypadPrompt(() => (built++, pad), { release: () => void log.push('release'), relock: () => void log.push('relock') });
  const key = (code: string | null): void => {
    const done = close!;
    close = null;
    done(code);
  };
  return { log, prompt, key, built: () => built };
}

test('before any open it is shut, nothing is built, and dispose does nothing', () => {
  const k = build();
  expect(k.prompt.isOpen).toBe(false);
  k.prompt.dispose();
  expect([k.built(), k.log]).toEqual([0, []]);
});

test('open frees the input, then opens the pad; its close takes the input back, then hands the code over', () => {
  const k = build();
  k.prompt.open((code) => void k.log.push(`onDone(${code})`));
  expect(k.log).toEqual(['release', 'pad.open']);
  expect(k.prompt.isOpen).toBe(true);
  k.key('SLICO');
  expect(k.log).toEqual(['release', 'pad.open', 'relock', 'onDone(SLICO)']);
  expect(k.prompt.isOpen).toBe(false);
});

test('two opens build the pad once, and stepping away hands null over', () => {
  const k = build();
  k.prompt.open(() => {});
  k.key('ABCDE');
  k.log.length = 0;
  k.prompt.open((code) => void k.log.push(`onDone(${code})`));
  k.key(null);
  expect(k.built()).toBe(1);
  expect(k.log).toEqual(['release', 'pad.open', 'relock', 'onDone(null)']);
});

test('dispose after a build disposes the pad', () => {
  const k = build();
  k.prompt.open(() => {});
  k.prompt.dispose();
  expect(k.log).toEqual(['release', 'pad.open', 'pad.dispose']);
});

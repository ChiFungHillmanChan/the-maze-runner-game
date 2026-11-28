import { expect, test } from 'vitest';
import { OneStage } from '../../src/dev/lookSky';

// The engine has one live kit per renderer: createScene binds the renderer's Finish to its scene and dispose unbinds it. So
// the look pages keep one exhibit's stage at a time: the next is made only once the one before is disposed.

function world(): { log: string[]; live: () => number; make: (name: string) => () => { name: string; dispose(): void } } {
  const log: string[] = [];
  let live = 0, most = 0;
  return {
    log,
    live: () => most,
    make: (name) => () => {
      log.push(`make ${name}`);
      most = Math.max(most, ++live);
      return { name, dispose: () => { log.push(`dispose ${name}`); live--; } };
    },
  };
}

test('the stage of exhibit B is made only after exhibit A\'s is disposed, and no two are ever live', () => {
  const w = world(), stages = new OneStage<{ name: string; dispose(): void }>();
  for (const name of ['a', 'a', 'a', 'a', 'b', 'b', 'c']) stages.switchTo(name, w.make(name));
  expect(w.log).toEqual(['make a', 'dispose a', 'make b', 'dispose b', 'make c']);
  expect(w.live()).toBe(1);
});

test('asking again for the live exhibit gives the same stage; going back makes a new one', () => {
  const w = world(), stages = new OneStage<{ name: string; dispose(): void }>();
  const a = stages.switchTo('a', w.make('a'));
  expect(stages.switchTo('a', w.make('a'))).toBe(a);
  stages.switchTo('b', w.make('b'));
  expect(stages.switchTo('a', w.make('a'))).not.toBe(a);
  expect(w.live()).toBe(1);
});

test('a stage whose making throws leaves none live', () => {
  const w = world(), stages = new OneStage<{ name: string; dispose(): void }>();
  stages.switchTo('a', w.make('a'));
  expect(() => stages.switchTo('b', () => { throw new Error('no'); })).toThrow('no');
  expect(stages.current).toBeNull();
  expect(w.log).toEqual(['make a', 'dispose a']);
});

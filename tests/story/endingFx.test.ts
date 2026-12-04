import { describe, expect, test } from 'vitest';
import {
  BIN_SPAN, BIN_SQUARE, ENDING_FX, FX_STATES, NO_SCREENS, binCount, binDress, devSpan, fxProgress, fxScreens, isEndingFx, scriptTexts,
} from '../../src/story/endingFx';
import { planLine } from '../../src/story/typer';
import { checkScene, type Scene } from '../../src/story/scene';

// Beta stage 11: the endings' effects and special screens as data (story/endingFx).

describe('the effects', () => {
  test('each has its states, off among them; nothing else is an effect', () => {
    for (const fx of ENDING_FX) {
      expect(isEndingFx(fx)).toBe(true);
      expect(FX_STATES[fx], fx).toContain('off');
    }
    expect(isEndingFx('fog')).toBe(false);
  });

  test("a scene's checks: a dev line too long for the caption, an effect the game has not, a cue past the end", () => {
    const s: Scene = {
      id: 'end.white', length: 5, letterbox: true, cast: [], marks: [], lines: [], camera: [{ t: 0, eye: { ref: 'player' }, look: { ref: 'player', fwd: 4 } }],
      cues: [
        { t: 1, kind: 'dev', id: 'x', text: 'a'.repeat(113) }, { t: 1, kind: 'fx', fx: 'white', state: 'blue' },
        { t: 6, kind: 'fx', fx: 'white', state: 'on' }, { t: 4, kind: 'fade', to: 1, over: 1 },
      ],
    };
    expect(checkScene(s, [])).toEqual([
      'end.white: a dev line over 112 characters: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa...',
      'end.white: an effect the game has not: white blue',
      'end.white: a fx cue falls after the scene ends',
    ]);
  });
});

describe('the screens', () => {
  test("S5.2's texts as the screens print them: the parts in backticks", () => {
    expect(scriptTexts('bin.bar')).toEqual(['Emptying _cut/ ({n} items)']);
    expect(scriptTexts('out.log')).toEqual(['Bot disconnected. Test ran a lot faster.']);
    expect(scriptTexts('double.notes')).toEqual(['REMOVED  Protagonist.', 'ADDED    Protagonist (v0.2 restored).']);
    expect(() => scriptTexts('nope')).toThrow();
  });

  test('none up: no screen; each up shows its own, at its time', () => {
    expect(fxScreens({}, 3, { items: 11 })).toEqual(NO_SCREENS);
    const on = (state: string, at = 0, over = 0) => ({ state, at, over });
    const s = fxScreens({
      crash: on('on'), camera: on('on'), monitor: on('on'), slip: on('double'), bar: on('on', 2, 10), credits: on('on', 1, 4), white: on('on', 1, 2),
    }, 4, { items: 11 });
    expect(s.crash).toBe('Level_01 is not responding.');
    expect([s.camera, s.monitor]).toEqual([true, true]);
    expect(s.slip).toEqual(['REMOVED  Protagonist.', 'ADDED    Protagonist (v0.2 restored).']);
    expect(s.bar).toEqual({ label: 'Emptying _cut/ (11 items)', value: 0.2 });
    expect(s.credits).toEqual({ lines: ['MAZE!!', 'Made by mzkid99', 'Thanks for playing!', '(c) 2009'], shown: 4 });
    expect(s.white).toBe(1);
    // An effect taken down shows nothing; a slip's state picks its text.
    expect(fxScreens({ crash: on('off'), slip: on('out') }, 4, { items: 1 })).toEqual({ ...NO_SCREENS, slip: ['Bot disconnected. Test ran a lot faster.'] });
    // The credits come up a line at a time.
    expect(fxScreens({ credits: on('on', 1, 4) }, 1, { items: 1 }).credits!.shown).toBe(1);
    expect(fxScreens({ credits: on('on', 1, 4) }, 2.5, { items: 1 }).credits!.shown).toBe(2);
  });

  test("a change's progress: at once with no time, else from its start over its seconds", () => {
    expect(fxProgress({ state: 'on', at: 2, over: 0 }, 1)).toBe(0);
    expect(fxProgress({ state: 'on', at: 2, over: 0 }, 2)).toBe(1);
    expect(fxProgress({ state: 'on', at: 2, over: 4 }, 3)).toBe(0.25);
    expect(fxProgress({ state: 'on', at: 2, over: 4 }, 9)).toBe(1);
  });

  test("the dev's time over a line: typed, held (2.5 to 6 s), and the gap", () => {
    const text = 'Huh. Why is there one more item?';
    expect(devSpan(text)).toBeCloseTo(planLine(text).length / 1000 + 2.5 + 0.35, 9);
    const long = 'x'.repeat(112);
    expect(devSpan(long)).toBeCloseTo(planLine(long).length / 1000 + 6 + 0.35, 9);
  });
});

describe("Recycle Bin's beds", () => {
  const bed = (key: string, x: number) => ({ id: 'bed', key, state: 'made', x, z: 0, yaw: 0 });
  const sleeper = (key: string, x: number) => ({ id: 'sleeper', key, state: 'asleep', x, z: 0, yaw: 0 });
  const PROPS: { id: string; key?: string; state: string; x: number; z: number; yaw: number }[] = [
    bed('NPC_01', 2), sleeper('NPC_01', 2), bed('NPC_02', 10), sleeper('NPC_02', 10), { id: 'sign', state: 'x', x: 0, z: 0, yaw: 0 },
  ];
  const states = (p: number) => binDress(PROPS, p, { x: 0, z: 0 }).map((q) => `${q.id}:${q.key ?? ''}:${q.state}`);

  test('one by one, the furthest first, a grey square and then gone, each sleeper with its bed; the rest stand', () => {
    expect(states(0)).toEqual(['bed:NPC_01:made', 'sleeper:NPC_01:asleep', 'bed:NPC_02:square', 'sleeper:NPC_02:square', 'sign::x']);
    expect(states(BIN_SQUARE)).toEqual(['bed:NPC_01:made', 'sleeper:NPC_01:asleep', 'bed:NPC_02:gone', 'sleeper:NPC_02:gone', 'sign::x']);
    expect(states(BIN_SPAN / 2)).toEqual(['bed:NPC_01:square', 'sleeper:NPC_01:square', 'bed:NPC_02:gone', 'sleeper:NPC_02:gone', 'sign::x']);
    expect(states(1)).toEqual(['bed:NPC_01:gone', 'sleeper:NPC_01:gone', 'bed:NPC_02:gone', 'sleeper:NPC_02:gone', 'sign::x']);
    expect(binDress([], 0.5, { x: 0, z: 0 })).toEqual([]);
  });

  test('the count: every sleeper, and you, the one more item (11 with all ten asleep)', () => {
    expect(binCount(10)).toBe(11);
    expect(binCount(0)).toBe(1);
  });
});

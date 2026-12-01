import { readFileSync } from 'node:fs';
import { describe, expect, test, vi } from 'vitest';
import { NAMES_KEY, loadNames } from '../../src/core/keep';
import type { KV } from '../../src/core/save';
import { HuskSystem, type HuskParts } from '../../src/game/huskSystem';
import type { NightFlow } from '../../src/game/nightFlow';
import { runCue, type StoryParts } from '../../src/game/storyHost';
import { HUSK_LOOKS } from '../../src/people/husks';
import { newPeople, setFlag } from '../../src/people/state';
import { newStory } from '../../src/story/state';

const mem = (): KV => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};

/** A Husk system on a fake night (a look hook and nothing else), a store and a log. */
export const huskRig = (over: Partial<HuskParts> = {}) => {
  const kv = mem(), notify = vi.fn(), logEvent = vi.fn();
  const night = { lookOf: () => HUSK_LOOKS.you } as unknown as NightFlow;
  const parts: HuskParts = {
    seed: 3, kv, story: newStory(), people: newPeople(), night, timePoint: () => ({ day: 4, phase: 'day', t: 10 }), notify, log: { logEvent }, ...over,
  };
  return { sys: new HuskSystem(parts), parts, kv, notify, logEvent, night };
};

describe('HuskSystem: the run\'s Husks', () => {
  test('built, it rolls in the people already cut and dresses the night\'s Husks by the run\'s list', () => {
    const people = newPeople();
    setFlag(people, 'dropped.pell', 3);
    const r = huskRig({ people });
    expect(r.parts.story.husks.extra).toEqual(['pell']);
    expect(r.sys.ownerOf(10)).toBe('pell');
    expect(r.night.lookOf(10)).toBe(HUSK_LOOKS.pell);
    setFlag(people, 'dropped.kit', 4);
    r.sys.step!();
    expect(r.parts.story.husks.extra).toEqual(['pell', 'kit']);
  });

  test('learn: the run\'s flag, the names book written through, and the toast once a run', () => {
    const r = huskRig();
    expect(r.sys.learn('cass.statue')).toBe(true);
    expect(r.parts.people.story.flags['learned.cass']).toBe(4);
    expect(loadNames(r.kv).learned).toEqual(['cass']);
    expect(r.notify).toHaveBeenLastCalledWith('A name, remembered: Cass');
    expect(r.sys.learn('cass.note')).toBe(false); // the same name from its other place
    expect(r.notify).toHaveBeenCalledTimes(1);
    expect(r.sys.learn('remy.standin')).toBe(true);
    expect(loadNames(r.kv).learned).toEqual(['cass', 'remy']);
    expect(r.notify).toHaveBeenLastCalledWith('A name, remembered: Remy');
    expect(r.sys.learn('nowhere' as never)).toBe(false);
    expect(r.sys.ring()).toEqual(['cass', 'you']);
  });

  test('the book survives the run: a new run starts with it, its ring too, and its flags clear', () => {
    const kv = mem();
    kv.setItem(NAMES_KEY, JSON.stringify({ learned: ['oren', 'remy'] }));
    const r = huskRig({ kv });
    expect(r.sys.learned).toEqual(['oren', 'remy']);
    expect(r.sys.ring()).toEqual(['oren', 'you']);
    expect(r.parts.people.story.flags['learned.oren']).toBeUndefined();
    expect(r.sys.learn('oren.fountain')).toBe(true); // the run's own first time: said again
    expect(loadNames(kv).learned).toEqual(['oren', 'remy']);
  });
});

test("the story's learn cue reaches the Husk system through the host (Game: learn → HuskSystem.learn)", () => {
  const learn = vi.fn();
  runCue({ learn } as unknown as StoryParts, { kind: 'learn', source: 'bram.sheet' });
  expect(learn).toHaveBeenCalledWith('bram.sheet');
  const game = readFileSync(new URL('../../src/game/Game.ts', import.meta.url), 'utf8');
  expect(game).toContain('learn: (source) => void this.husks.learn(source),');
});

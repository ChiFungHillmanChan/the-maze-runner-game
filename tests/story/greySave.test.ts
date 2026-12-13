import { expect, test } from 'vitest';
import { DAY1_CARRY, rollbackSave } from '../../src/game/carry';
import { startSave } from '../../src/game/runFlow';
import { copyGrey, newGrey, readGrey } from '../../src/story/greySave';
import { copyStory, newStory, readStory } from '../../src/story/state';

test('a new run has seen nothing out there, and sat with nobody', () => {
  expect(newGrey()).toEqual({ seen: [], sat: false });
  expect(newStory().grey).toEqual(newGrey());
});

test('the reader is lenient: a damaged field takes its blank, unknown and repeated ids are dropped', () => {
  expect(readGrey(undefined)).toEqual(newGrey());
  expect(readGrey('x')).toEqual(newGrey());
  expect(readGrey([1, 2])).toEqual(newGrey());
  expect(readGrey({ seen: ['pal', 'maze', 'pal', 7, 'jump', 'nope'], sat: 'yes' })).toEqual({ seen: ['pal', 'jump'], sat: false });
  expect(readGrey({ seen: 'pal', sat: true })).toEqual({ seen: [], sat: true });
});

test('an old save with no grey block reads as a new one; a save keeps it through the story\'s reader', () => {
  const old = JSON.parse(JSON.stringify(newStory())) as Record<string, unknown>;
  delete old.grey;
  expect(readStory(old).grey).toEqual(newGrey());
  const s = newStory();
  s.grey = { seen: ['jump', 'signal'], sat: false };
  expect(readStory(JSON.parse(JSON.stringify(s))).grey).toEqual({ seen: ['jump', 'signal'], sat: false });
});

test('a copy shares nothing with the run\'s live block', () => {
  const g = { seen: ['jump' as const], sat: false };
  const c = copyGrey(g);
  c.seen.push('pal');
  expect(g.seen).toEqual(['jump']);
  const s = newStory();
  const cs = copyStory(s);
  cs.grey.seen.push('rally');
  expect(s.grey.seen).toEqual([]);
});

test('a rollback carries what you saw out there (DAY1_CARRY)', () => {
  expect(DAY1_CARRY).toContain('grey');
  const last = startSave(7), live = startSave(7);
  live.story!.grey = { seen: ['jump', 'rally', 'pal'], sat: false };
  expect(rollbackSave(last, live, 'out').story!.grey).toEqual({ seen: ['jump', 'rally', 'pal'], sat: false });
});

test('optional memories survive a rollback, deep copy and damaged save without buying visits', () => {
  const save = readGrey({ seen: ['jump'], memories: ['jump', 'jump', 'maze', 42, 'bad'] });
  expect(save).toEqual({ seen: ['jump'], sat: false, memories: ['jump'] });
  const other = copyGrey(save);
  other.memories!.push('rally');
  expect(save.memories).toEqual(['jump']);
  const last = startSave(7), live = startSave(7);
  live.story!.grey = save;
  expect(rollbackSave(last, live, 'out').story!.grey).toEqual(save);
});

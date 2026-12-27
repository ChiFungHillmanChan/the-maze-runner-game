import { expect, test } from 'vitest';
import { newRoster } from '../../src/people/roster';
import { appendEntry, newDev, type DevSave, type LogKind } from '../../src/story/devlog';
import { goneFrom, releaseClean, variantFacts, variantHolds, type VariantFacts } from '../../src/story/endingVariants';
import { TODO_DAYS, dayTodos } from '../../src/story/todos';

// The tags a scene's dev line may carry (beta stage 12): Release's clean / not clean / knowing, The First Game seen,
// "Let me go." pinned.

const F: VariantFacts = { knows: false, passedFour: false, todosAll: true, cutObeyed: true, firstSeen: false, letGo: false };

test("Release is clean only with every TODO, Humanity never past 4 and the day-6 cut made; knowing is never clean", () => {
  expect(releaseClean(F)).toBe(true);
  for (const k of ['passedFour', 'knows'] as const) expect(releaseClean({ ...F, [k]: true }), k).toBe(false);
  for (const k of ['todosAll', 'cutObeyed'] as const) expect(releaseClean({ ...F, [k]: false }), k).toBe(false);
  expect(['clean', 'notclean', 'bot', 'knows'].map((t) => variantHolds(t, F))).toEqual([true, false, true, false]);
  expect(['clean', 'notclean', 'bot', 'knows'].map((t) => variantHolds(t, { ...F, todosAll: false }))).toEqual([false, true, true, false]);
  expect(['clean', 'notclean', 'bot', 'knows'].map((t) => variantHolds(t, { ...F, knows: true }))).toEqual([false, false, false, true]);
  expect([variantHolds('first', { ...F, firstSeen: true }), variantHolds('letgo', { ...F, letGo: true }), variantHolds('nope', F)]).toEqual([true, true, false]);
});

const log = (d: DevSave, day: number, kind: LogKind, subject?: string, n = 1): void => {
  appendEntry(d, { day, tp: 100, kind, subject, n, p: d.pass });
};

test('the facts of a run: all lines of all seven days, the board cut on day 6, the book, Humanity reached', () => {
  const d = newDev(), r = newRoster();
  for (let day = 1; day < TODO_DAYS; day++) log(d, day, 'todo', dayTodos(day)[0]);
  r.cuts.push({ id: 'pell', day: 6, how: 'board' });
  expect(variantFacts(d, r, {}, false).todosAll).toBe(false);
  log(d, 7, 'todo', 'todo.7.a');
  expect(variantFacts(d, r, {}, false).todosAll).toBe(false);
  log(d, 1, 'todo', 'todo.1.b');
  expect(variantFacts(d, r, {}, false).todosAll).toBe(false);
  log(d, 2, 'todo', 'todo.3.a');
  expect(variantFacts(d, r, {}, false)).toEqual(F);
  expect(variantFacts(d, r, { first: { count: 1, firstTest: 1, lastTest: 1 } } as never, true)).toMatchObject({ firstSeen: true, letGo: true });
  expect(variantFacts(d, { cuts: [{ id: 'pell', day: 5, how: 'rule' }] }, null, false).cutObeyed).toBe(false);
  // A save from before 2026-12-26: the centre test on night 2, the chase on night 3.
  const old = newDev();
  for (const [day, id] of [[1, '1.a'], [1, '1.b'], [2, '2.a'], [2, '2.b'], [3, '3.a'], [4, '4.a'], [5, '5.a'], [6, '6.a'], [7, '7.a']] as const) log(old, day, 'todo', `todo.${id}`);
  expect(variantFacts(old, r, null, false).todosAll).toBe(true);
  const lazy = newDev();
  log(lazy, 1, 'todo', 'todo.1.a');
  expect(variantFacts(lazy, r, null, false).todosAll).toBe(false);
  const warm = newDev(5);
  expect(variantFacts(warm, r, null, false).passedFour).toBe(true);
});

test('goneFrom: the cut not back and the deleted', () => {
  const r = newRoster();
  r.cuts.push({ id: 'pell', day: 6, how: 'board' }, { id: 'kit', day: 3, how: 'rule' });
  r.deleted.push('sol');
  r.reserves.push('kit');
  r.slots = r.slots.map((s) => (s.who === 'pell' || s.who === 'sol' ? { ...s, who: null } : s));
  expect(goneFrom(r).sort()).toEqual(['pell', 'sol']);
});

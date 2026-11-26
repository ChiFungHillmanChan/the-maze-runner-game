import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { historyOf } from '../../src/people/history';
import { keepOut, killNpc } from '../../src/people/lives';
import type { RunnerHistory } from '../../src/people/rota';
import { becomeRunner, newRunner, readRunner } from '../../src/people/runner';
import { NPC_RUNNERS } from '../../src/people/runnerTypes';
import { MAX_FLAGS, newPeople, readPeople } from '../../src/people/state';

const T = CONFIG.RUNNER_TEST;

describe('historyOf (people/history)', () => {
  test("the history reads the runner block and the flags: the player's status by day, alive by day, home at dusk", () => {
    const r = newRunner(), people = newPeople();
    const h = historyOf(r, people);
    const days = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(days.map((d) => h.player(d))).toEqual(days.map(() => 'none'));
    for (const id of NPC_RUNNERS) {
      for (const d of days) {
        expect(h.aliveOn(id, d), `${id} ${d}`).toBe(true);
        expect(h.homeAtDusk(id, d), `${id} ${d}`).toBe(true);
      }
    }

    // The history reads the blocks as they are now: a pass after it was made shows, day by day.
    const pass = T.day + 2;
    becomeRunner(r, pass, T.limit - 1);
    expect([pass - 1, pass, pass + 1, pass + 2, pass + 30].map((d) => h.player(d))).toEqual(['none', 'none', 'first', 'runs', 'runs']);

    // Ivo dies on day 9: he ran that day and never came home; from day 10 he runs no more.
    killNpc(people, 'ivo', 9);
    expect([8, 9, 10, 11].map((d) => h.aliveOn('ivo', d))).toEqual([true, true, false, false]);
    expect([8, 9, 10].map((d) => h.homeAtDusk('ivo', d))).toEqual([true, false, false]);

    // Cass is kept out at dusk on day 12: not home that dusk, resting the day after, and running again the day after that.
    keepOut(people, 'cass', 12);
    expect([11, 12, 13, 14].map((d) => h.homeAtDusk('cass', d))).toEqual([true, false, true, true]);
    expect([12, 13, 14].map((d) => h.aliveOn('cass', d))).toEqual([true, false, true]);

    // Nobody else is touched.
    for (const id of NPC_RUNNERS.filter((n) => n !== 'ivo' && n !== 'cass')) {
      for (const d of days) expect(h.aliveOn(id, d) && h.homeAtDusk(id, d), `${id} ${d}`).toBe(true);
    }
  });

  test('the history reads the same after a save round trip: JSON, then readRunner and readPeople', () => {
    const r = newRunner(), people = newPeople();
    becomeRunner(r, T.day, T.limit - 1);
    killNpc(people, 'ivo', 9);
    keepOut(people, 'cass', 12);
    keepOut(people, 'oren', 20);
    const read = (h: RunnerHistory) => Array.from({ length: 40 }, (_, i) => i + 1).map((d) => [
      h.player(d), ...NPC_RUNNERS.flatMap((id) => [h.aliveOn(id, d), h.homeAtDusk(id, d)]),
    ]);
    const saved = JSON.stringify({ runner: r, people });
    const { runner, people: block } = JSON.parse(saved) as { runner: unknown; people: unknown };
    const back = historyOf(readRunner(runner), readPeople(block));
    expect(read(back)).toEqual(read(historyOf(r, people)));
    // And it is a history worth the trip: the pass, the death and both keep-outs are in it.
    expect(read(back)).not.toEqual(read(historyOf(newRunner(), newPeople())));
  });

  test('a save at the flag cap keeps the keep-outs the history reads back', () => {
    // A keep-out as far back as the chart looks, behind more flags than the cap keeps (only a damaged save has them).
    const many = Object.fromEntries(Array.from({ length: MAX_FLAGS + 50 }, (_, i) => [`seen.${i}`, 3]));
    const night = CONFIG.RUNNERS.lookBack;
    const people = readPeople({ ...newPeople(), story: { act: 1, flags: { ...many, [`out.oren.${night}`]: night } } });
    const h = historyOf(newRunner(), people);
    expect(h.homeAtDusk('oren', night)).toBe(false);
    expect(h.aliveOn('oren', night + 1)).toBe(false);
  });
});

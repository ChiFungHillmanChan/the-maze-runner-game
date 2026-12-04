import { describe, expect, test } from 'vitest';
import { LUNCH_START, appendEntry, buildTime, duskReactions, entryAt, lunchReactions, newDev, sleptMost, type DevSave } from '../../src/story/devlog';
import { humanityOf } from '../../src/story/humanity';
import { PatchRegistry, runBuild } from '../../src/story/patches';
import { extraTodos } from '../../src/story/todos';

// Beta 15d: a day's sleep (game/daySleep) logged a second at a time as `sleep` in the base, merged by part of the day,
// is what P7, lunch.sleep and dusk.sleep read; the night's "Stay awake all night" is untouched by it.

/** `id` asleep in the base each game second from cycle second `from` to `to` of `day`, as DaySleep logs it. */
function sleepDay(d: DevSave, day: number, from: number, to: number): void {
  for (let ct = from; ct < to; ct++) appendEntry(d, entryAt(d, { day, phase: 'day', t: ct }, 'sleep', undefined, 'base', 1));
}

describe('a day asleep', () => {
  test('merged into one entry per part of the day', () => {
    const d = newDev();
    sleepDay(d, 2, 0, 520);
    expect(d.log.map((e) => [e.tp, e.n])).toEqual([[0, LUNCH_START], [LUNCH_START, 520 - LUNCH_START]]);
  });

  test('P7 at 21:00: 60% of the cycle asleep in the base puts "Get up." on the next days', () => {
    const d = newDev();
    sleepDay(d, 2, 0, 520);
    expect(sleptMost(d.log)).toBe(true);
    const { note } = runBuild(d, { seed: 1, day: 2, build: 1, registry: new PatchRegistry() });
    expect(note.lines.map((l) => l.id)).toContain('patch.getup');
    d.notes.push(note);
    expect(extraTodos(d, 3)).toContain('todo.getup');
    const short = newDev();
    sleepDay(short, 2, 0, 400);
    expect(runBuild(short, { seed: 1, day: 2, build: 1, registry: new PatchRegistry() }).note.lines.map((l) => l.id)).not.toContain('patch.getup');
  });

  test('lunch.sleep from half the morning asleep; dusk.sleep from most of the day', () => {
    const d = newDev();
    sleepDay(d, 2, 0, 170);
    expect(lunchReactions(d, 2).map((r) => r.id)).toContain('sleep');
    sleepDay(d, 2, 170, 560);
    expect(duskReactions(d, buildTime(1, 1), buildTime(2, 1)).map((r) => r.id)).toContain('sleep');
  });

  test('awake all night still pays: a day sleep is no night sleep', () => {
    const d = newDev();
    sleepDay(d, 2, 0, 520);
    appendEntry(d, entryAt(d, { day: 2, phase: 'dawn', t: 0 }, 'awake'));
    expect(humanityOf(d).n).toBe(1);
  });
});

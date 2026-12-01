import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { TASKS, TaskRun } from '../../src/people/tasks';
import { Hud } from '../../src/ui/hud';
import { TaskHud, taskPanel } from '../../src/ui/taskHud';

const D = CONFIG.DUTIES;

test('the task panel names the task and the step, says what it asks now, counts it, and keeps the beat', () => {
  const till = new TaskRun(TASKS['farm.till'], 2, 1, 0);
  const n = TASKS['farm.till'].steps[0].count;
  expect(taskPanel(till, 3 * D.beat)).toEqual({
    title: 'Tilling a field', step: null, prompt: 'Dig the rows to the beat', count: `0 / ${n}`, fill: 0, beat: 1, inBeat: true, flash: null,
  });
  // Between the beats the pulse fades and a press would miss; within the window either side of one it would count.
  expect(taskPanel(till, 3 * D.beat + D.beat / 2)).toMatchObject({ beat: 0, inBeat: false });
  expect(taskPanel(till, 3 * D.beat + D.beatWindow - 0.01).inBeat).toBe(true);
  expect(taskPanel(till, 3 * D.beat - D.beatWindow + 0.01).inBeat).toBe(true);
  expect(taskPanel(till, 3 * D.beat, 'miss').flash).toBe('miss');

  // A carry: fetch, then carry it to where it goes; the count is trips.
  const water = new TaskRun(TASKS['farm.water'], 1, 1, 0);
  const trips = TASKS['farm.water'].steps[0].count;
  expect(taskPanel(water, 1)).toMatchObject({
    title: 'Watering a field', step: 'Step 1 of 2', prompt: 'Carry water from the trough', count: `0 / ${trips}`, beat: null,
  });
  expect(water.step({ now: 1, dt: 0.1, held: false, pressed: true, at: 'trough' })).toBe('beat');
  expect(taskPanel(water, 1.1)).toMatchObject({ prompt: 'Carry it to the field', count: `0 / ${trips}` });
  expect(water.step({ now: 5, dt: 0.1, held: false, pressed: true, at: 'bed1' })).toBe('beat');
  expect(taskPanel(water, 5.1)).toMatchObject({ prompt: 'Carry water from the trough', count: `1 / ${trips}`, fill: 1 / trips });

  // A hold fills as it is held, toward its next count.
  const pick = new TaskRun(TASKS['farm.harvest'], 1, 1, 0);
  pick.step({ now: 1, dt: 0.1, held: false, pressed: false, at: 'bed1' });
  pick.step({ now: 1.4, dt: D.hold / 2, held: true, pressed: false, at: 'bed1' });
  const holds = TASKS['farm.harvest'].steps[0].count;
  expect(taskPanel(pick, 1.4)).toMatchObject({ title: 'Harvesting a field', prompt: 'Hold to pick the crop', count: `0 / ${holds}` });
  expect(taskPanel(pick, 1.4).fill).toBeCloseTo(0.5 / holds, 9);
  // Held on past the count, the hold rests before it fills again: the bar shows the count, never less.
  pick.step({ now: 1.8, dt: D.hold / 2, held: true, pressed: false, at: 'bed1' });
  expect(taskPanel(pick, 1.8)).toMatchObject({ count: `1 / ${holds}` });
  expect(taskPanel(pick, 1.8).fill).toBeCloseTo(1 / holds, 9);
  pick.step({ now: 1.9, dt: D.holdRest / 2, held: true, pressed: false, at: 'bed1' });
  expect(taskPanel(pick, 1.9).fill).toBeCloseTo(1 / holds, 9);
  pick.step({ now: 2.4, dt: D.holdRest / 2 + D.hold / 2, held: true, pressed: false, at: 'bed1' });
  expect(taskPanel(pick, 2.4).fill).toBeCloseTo(1.5 / holds, 9);
});

/**
 * Just enough of an element for TaskHud, and the HUD it mounts into (Node has no DOM): its class, text, hidden, style,
 * attributes and children, and the one query TaskHud makes (`:scope > .x`, a child by class).
 */
class El {
  className = '';
  textContent = '';
  hidden = false;
  readonly style: Record<string, string> = {};
  readonly kids: El[] = [];
  readonly classes = new Set<string>();
  readonly classList = { toggle: (c: string, on: boolean) => (on ? this.classes.add(c) : this.classes.delete(c)) };
  constructor(readonly ownerDocument: unknown) {}
  appendChild(c: El): El {
    this.kids.push(c);
    return c;
  }
  append(...cs: El[]): void {
    this.kids.push(...cs);
  }
  setAttribute(): void {}
  querySelector(selector: string): El | null {
    const child = /^:scope > \.([\w-]+)$/.exec(selector);
    if (!child) throw new Error(`the stand-in answers only ':scope > .class', not ${selector}`);
    return this.kids.find((k) => k.className.split(' ').includes(child[1])) ?? null;
  }
  find(className: string): El | undefined {
    return this.className.split(' ').includes(className) ? this : this.kids.map((k) => k.find(className)).find((k) => k);
  }
}

const fakeDoc = (): { createElement(): El; createElementNS(): El } => {
  const doc = { createElement: () => new El(doc), createElementNS: () => new El(doc) };
  return doc;
};

test('the task panel mounts in the top-left stack when the HUD exists, and in the root without one', () => {
  const root = new El(fakeDoc());
  new Hud(root as unknown as HTMLElement);
  new TaskHud(root as unknown as HTMLElement);
  const stack = root.find('hud-stack-tl')!;
  expect(stack.kids.at(-1)!.className).toBe('task-hud hud-chip'); // under the clock, the objective and the duty line
  expect(root.kids.some((k) => k.className.includes('task-hud'))).toBe(false);

  const bare = new El(fakeDoc());
  new TaskHud(bare as unknown as HTMLElement);
  expect(bare.kids.map((k) => k.className)).toEqual(['task-hud hud-chip']);
});

test('the beat dot shows only for a rhythm step, from the first task shown', () => {
  const doc = { createElement: () => new El(doc) };
  const root = new El(doc);
  const hud = new TaskHud(root as unknown as HTMLElement);
  const beat = root.find('task-hud-beat')!;
  // A hold first: no beat to keep, so no dot, though nothing about the beat has changed yet.
  hud.show(taskPanel(new TaskRun(TASKS['farm.harvest'], 1, 1, 0), 1));
  expect(root.find('task-hud')!.hidden).toBe(false);
  expect(beat.hidden).toBe(true);
  hud.show(taskPanel(new TaskRun(TASKS['farm.till'], 1, 1, 0), 3 * D.beat));
  expect(beat.hidden).toBe(false);
  expect(beat.classes.has('on')).toBe(true);
  hud.show(taskPanel(new TaskRun(TASKS['farm.water'], 1, 1, 0), 1));
  expect(beat.hidden).toBe(true);
  hud.show(null);
  expect(root.find('task-hud')!.hidden).toBe(true);
});

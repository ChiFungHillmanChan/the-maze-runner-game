import { expect, test } from 'vitest';
import { heldByPerson, heldByPlayer } from '../../src/people/held';
import type { PlaceId } from '../../src/people/places';
import { PLACE_IDS } from '../../src/people/places';
import type { Activity, NpcPose } from '../../src/people/routine';
import { TASKS, type TaskId } from '../../src/people/tasks';
import type { Task } from '../../src/people/work';
import { PROP_IDS } from '../../src/render/propsFile';

// What a hand holds (spec part 4, lines 244-260): people by the task their hands are at and where, the player by the
// step of the task worked. A hand holds the tool of the job while working, and is empty otherwise.

type Pose = Pick<NpcPose, 'task' | 'place' | 'activity' | 'gait'>;
const at = (task: Task, place: PlaceId, over: Partial<Pose> = {}): Pose => ({ task, place, activity: 'work', gait: 'still', ...over });

test('every row of the table', () => {
  expect(heldByPerson(at('tend', 'fields'))).toBe('hoe');
  expect(heldByPerson(at('tend', 'forestEdge'))).toBe('axe');
  expect(heldByPerson(at('pound', 'workshop'))).toBe('hammer');
  expect(heldByPerson(at('pound', 'pen'))).toBe('hammer');
  expect(heldByPerson(at('bench', 'workshop'))).toBe('hammer');
  expect(heldByPerson(at('bench', 'cookhouse'))).toBe('ladle');
  expect(heldByPerson(at('bench', 'healer'))).toBe('mortar');
  expect(heldByPerson(at('bench', 'pen'))).toBe('bucket');
  // Everything else: none.
  const rows = new Set(['tend@fields', 'tend@forestEdge', 'pound@workshop', 'pound@pen', 'bench@workshop', 'bench@cookhouse', 'bench@healer', 'bench@pen']);
  const tasks: Task[] = ['tend', 'gather', 'bench', 'pound', 'scan', 'ring', 'chart', 'rest'];
  for (const task of tasks) {
    for (const place of PLACE_IDS) {
      if (rows.has(`${task}@${place}`)) continue;
      expect(heldByPerson(at(task, place)), `${task} @ ${place}`).toBeNull();
    }
  }
  expect(heldByPerson({ place: 'fields', activity: 'work', gait: 'still' })).toBeNull(); // at no step of the job
});

test('nothing is held walking, at rest, asleep, or away', () => {
  for (const gait of ['walk', 'jog'] as const) expect(heldByPerson(at('tend', 'fields', { gait })), gait).toBeNull();
  expect(heldByPerson(at('rest', 'workshop'))).toBeNull();
  const others: Activity[] = ['eat', 'meet', 'fire', 'sleep', 'away', 'idle', 'watch', 'ring', 'hurt', 'cage'];
  for (const activity of others) {
    expect(heldByPerson(at('tend', 'fields', { activity })), activity).toBeNull();
    expect(heldByPerson(at('bench', 'healer', { activity })), activity).toBeNull();
  }
});

test("the player's steps: each listed step holds its tool (R7)", () => {
  expect(heldByPlayer('farm.till', 0, 'tend')).toBe('hoe');
  expect(heldByPlayer('farm.plant', 1, 'tend')).toBe('seedBag');
  expect(heldByPlayer('farm.water', 1, 'tend')).toBe('wateringCan');
  expect(heldByPlayer('farm.harvest', 0, 'tend')).toBe('sickle');
  expect(heldByPlayer('wood.fell', 0, 'pound')).toBe('axe');
  expect(heldByPlayer('wood.fell', 2, 'pound')).toBe('axe');
  expect(heldByPlayer('wood.resin', 0, 'bench')).toBe('knife');
  expect(heldByPlayer('cook.meal', 1, 'bench')).toBe('knife');
  expect(heldByPlayer('cook.meal', 3, 'bench')).toBe('ladle');
  expect(heldByPlayer('heal.bandage', 0, 'bench')).toBe('mortar');
  expect(heldByPlayer('build.repair', 3, 'pound')).toBe('hammer');
  expect(heldByPlayer('herd.feed', 1, 'bench')).toBe('bucket');
  expect(heldByPlayer('herd.mend', 2, 'pound')).toBe('hammer');
});

test('every other step of every TaskId is null, and so is every carry, and walking (no work)', () => {
  const listed = new Set([
    'farm.till 0', 'farm.plant 1', 'farm.water 1', 'farm.harvest 0', 'wood.fell 0', 'wood.fell 2', 'wood.resin 0', 'cook.meal 1',
    'cook.meal 3', 'heal.bandage 0', 'build.repair 3', 'herd.feed 1', 'herd.mend 2',
  ]);
  let held = 0;
  for (const task of Object.keys(TASKS) as TaskId[]) {
    const steps = TASKS[task].steps;
    for (let step = 0; step < steps.length; step++) {
      // Walking: no work, nothing in hand, on every step.
      expect(heldByPlayer(task, step, null), `${task} ${step} walking`).toBeNull();
      for (const work of ['tend', 'gather', 'bench', 'pound'] as const) {
        const got = heldByPlayer(task, step, work);
        if (steps[step].gesture === 'carry') expect(got, `${task} ${step} is a carry`).toBeNull();
        if (listed.has(`${task} ${step}`)) {
          expect(got, `${task} ${step}`).not.toBeNull();
          held++;
        } else {
          expect(got, `${task} ${step}`).toBeNull();
        }
      }
    }
    // Past the last step: nothing.
    expect(heldByPlayer(task, steps.length, 'tend'), `${task} past its steps`).toBeNull();
  }
  expect(held).toBe(listed.size * 4);
  expect(heldByPlayer(null, 0, 'tend')).toBeNull(); // no task running
});

test("every answer is one of the props file's ids", () => {
  const ids = new Set<string>(PROP_IDS);
  for (const place of PLACE_IDS) {
    for (const task of ['tend', 'bench', 'pound'] as const) {
      const got = heldByPerson(at(task, place));
      if (got !== null) expect(ids.has(got), got).toBe(true);
    }
  }
  for (const task of Object.keys(TASKS) as TaskId[]) {
    for (let step = 0; step < TASKS[task].steps.length; step++) {
      const got = heldByPlayer(task, step, 'bench');
      if (got !== null) expect(ids.has(got), got).toBe(true);
    }
  }
});

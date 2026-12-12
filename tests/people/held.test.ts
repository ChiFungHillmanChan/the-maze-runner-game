import { expect, test } from 'vitest';
import { carriedByPlayer, heldByPerson, heldByPlayer } from '../../src/people/held';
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

test('named stations override the generic task prop and only during the work', () => {
  expect(heldByPerson({ ...at('bench', 'cookhouse'), action: 'stir' })).toBe('ladle');
  expect(heldByPerson({ ...at('bench', 'cookhouse'), action: 'serve' })).toBe('bowl');
  expect(heldByPerson({ ...at('pound', 'workshop'), action: 'saw' })).toBeNull();
  expect(heldByPerson({ ...at('bench', 'workshop'), action: 'wheel' })).toBeNull();
  expect(heldByPerson({ ...at('bench', 'cookhouse'), action: 'stir', gait: 'walk' })).toBeNull();
});

test('every row of the table', () => {
  expect(heldByPerson(at('tend', 'fields'))).toBe('hoe');
  expect(heldByPerson(at('tend', 'forestEdge'))).toBe('axe');
  expect(heldByPerson(at('pound', 'workshop'))).toBe('hammer');
  expect(heldByPerson(at('pound', 'pen'))).toBe('hammer');
  expect(heldByPerson(at('pound', 'cookhouse'))).toBe('knife'); // part 6b: the cook chops at her board inside
  expect(heldByPerson(at('bench', 'workshop'))).toBe('hammer');
  expect(heldByPerson(at('bench', 'cookhouse'))).toBe('ladle');
  expect(heldByPerson(at('bench', 'healer'))).toBe('mortar');
  expect(heldByPerson(at('bench', 'pen'))).toBe('bucket');
  // Everything else: none.
  const rows = new Set(['tend@fields', 'tend@forestEdge', 'pound@workshop', 'pound@pen', 'pound@cookhouse', 'bench@workshop', 'bench@cookhouse', 'bench@healer', 'bench@pen']);
  const tasks: Task[] = ['tend', 'gather', 'bench', 'pound', 'scan', 'ring', 'chart', 'rest'];
  for (const task of tasks) {
    for (const place of PLACE_IDS) {
      if (rows.has(`${task}@${place}`)) continue;
      expect(heldByPerson(at(task, place)), `${task} @ ${place}`).toBeNull();
    }
  }
  expect(heldByPerson({ place: 'fields', activity: 'work', gait: 'still' })).toBeNull(); // at no step of the job
});

test('eating, standing, a bowl in hand; walking to or from the meal, none (part 6b)', () => {
  expect(heldByPerson({ place: 'cookhouse', activity: 'eat', gait: 'still' })).toBe('bowl');
  expect(heldByPerson({ place: 'campfire', activity: 'eat', gait: 'still' })).toBe('bowl');
  expect(heldByPerson({ place: 'cookhouse', activity: 'eat', gait: 'walk' })).toBeNull();
});

test('nothing is held walking, at rest, asleep, or away', () => {
  for (const gait of ['walk', 'jog'] as const) expect(heldByPerson(at('tend', 'fields', { gait })), gait).toBeNull();
  expect(heldByPerson(at('rest', 'workshop'))).toBeNull();
  const others: Activity[] = ['meet', 'fire', 'sleep', 'away', 'idle', 'watch', 'ring', 'hurt'];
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

// What you carry (R8): the thing a carry's step has you take up at its source, from the press at `from` to the press at
// `at` (TaskRun.carrying), or the bowl while your hands hold a meal. It takes the tool's place in the right fist.

test("what you carry follows the step's source", () => {
  // The store: the seed for sowing, the crops for the pot, the goats' feed.
  expect(carriedByPlayer('farm.plant', 0, true, null)).toBe('seedBag');
  expect(carriedByPlayer('cook.meal', 0, true, null)).toBe('basket');
  expect(carriedByPlayer('herd.feed', 0, true, null)).toBe('bucket');
  // The trough: water for the field in the can, for the pot in a bucket.
  expect(carriedByPlayer('farm.plant', 2, true, null)).toBe('wateringCan');
  expect(carriedByPlayer('farm.water', 0, true, null)).toBe('wateringCan');
  expect(carriedByPlayer('cook.meal', 2, true, null)).toBe('bucket');
  // A bed's crop and the herb bed's herbs in a basket.
  expect(carriedByPlayer('farm.harvest', 1, true, null)).toBe('basket');
  expect(carriedByPlayer('heal.herbs', 1, true, null)).toBe('basket');
  // Wood: from the felled tree, the woodpile or the workbench, a log.
  expect(carriedByPlayer('wood.fell', 1, true, null)).toBe('log');
  expect(carriedByPlayer('build.repair', 0, true, null)).toBe('log');
  expect(carriedByPlayer('herd.mend', 0, true, null)).toBe('log');
  expect(carriedByPlayer('build.repair', 2, true, null)).toBe('log');
  // The resin tapped, in its pot.
  expect(carriedByPlayer('wood.resin', 1, true, null)).toBe('resinPot');
  // Every carry of every task carries something, and only while carrying; no other step carries anything.
  const ids = new Set<string>(PROP_IDS);
  for (const task of Object.keys(TASKS) as TaskId[]) {
    TASKS[task].steps.forEach((s, step) => {
      const got = carriedByPlayer(task, step, true, null);
      if (s.gesture === 'carry') expect(got !== null && ids.has(got), `${task} ${step}`).toBe(true);
      else expect(got, `${task} ${step}`).toBeNull();
      expect(carriedByPlayer(task, step, false, null), `${task} ${step} not yet taken up`).toBeNull();
    });
    expect(carriedByPlayer(task, TASKS[task].steps.length, true, null), `${task} past its steps`).toBeNull();
  }
  expect(carriedByPlayer(null, 0, false, null)).toBeNull(); // no task, empty hands
});

test('the bowl while hands hold a meal', () => {
  expect(carriedByPlayer(null, 0, false, 'meal')).toBe('bowl');
  // The meal is what is in hand whatever the task is at.
  expect(carriedByPlayer('farm.till', 0, false, 'meal')).toBe('bowl');
  expect(carriedByPlayer('wood.fell', 1, true, 'meal')).toBe('bowl');
});

import { expect, test } from 'vitest';
import { createWorld } from '../../src/core/world';
import { ROOM_WAKE } from '../../src/core/baseLayout';
import { cellCenter } from '../../src/core/grid';
import { livePeople, newPeople, setFlag } from '../../src/people/state';
import { npcDef } from '../../src/people/cast';
import { poseAt } from '../../src/people/routine';
import { newDev } from '../../src/story/devlog';
import { worldSpots } from '../../src/story/worldSpots';
import { newStory } from '../../src/story/state';
import { CHAIN_AT, newLiftRun } from '../../src/story/lift';
import { todoCard } from '../../src/story/todos';
import { wheelSpot } from '../../src/story/northGate';
import { guideFor, NO_CARD, trailLeads, type Guide } from '../../src/game/guide';
import { GuideCoach, type CoachFrame } from '../../src/game/guideCoach';
import type { TimePoint } from '../../src/core/clock';

const world = createWorld(875);
function start() {
  const i: CoachFrame = { world, player: ROOM_WAKE, dev: newDev(), people: livePeople(newPeople()), story: newStory(), poses: [],
    lift: newLiftRun(), learned: [], pages: [true, true, false, false, false, false], journal: false, clue: null,
    idle: 0, replay: false, touch: false, below: false };
  const coach = new GuideCoach();
  const show = (day: number, phase: TimePoint['phase'] = 'day', special?: Guide) => {
    const tp = { day, phase, t: 5 };
    const checklist = todoCard(i.dev, day, 0, 0);
    const g = special ?? guideFor({ tp, story: null, held: false, duties: null, player: i.player, runLine: null,
      touch: i.touch, flags: i.people.story.flags, pin: null, beta: { checklist, todo: checklist.lines[0].text } });
    return coach.run(g, tp, i, checklist);
  };
  return { i, show };
}

test('the first route advances from live actions and hands off to the timed checklist', () => {
  const { i, show } = start();
  expect(show(1).how).toBe('W A S D');
  i.idle = 91;
  expect(show(1).lead).toContain('restart');
  i.idle = 0;
  i.player = { x: -10, z: 0 };
  i.poses = [{ ...poseAt(npcDef('rook'), { day: 1, phase: 'day', t: 10 }, 875), x: -2, z: 1, onStage: true }];
  expect(show(1).target?.label).toBe('Rook');
  setFlag(i.people, 'met.rook', 1);
  expect(show(1).steps[0].text).toBe('Read the duty board');
  setFlag(i.people, 'board.read', 1);
  expect(show(1).how).toBe('J');
  i.journal = true;
  expect(show(1).target?.label).toBe('Lift');
  i.journal = false;
  i.player = CHAIN_AT;
  const gate = show(1).target!;
  expect(gate.label).toMatch(/north gate/i);
  i.player = gate;
  expect(show(1).source).toBe('todo');
  expect(show(1).tip).toContain('H');
});
test('the wheel, carried keepsake and outer vault each have a real destination', () => {
  const { i, show } = start();
  i.touch = true;
  const { x, z } = wheelSpot(world);
  expect(show(2)).toMatchObject({ target: { x, z }, how: 'Use', tip: 'Journal · Endings' });
  i.hud = { objective: null, items: null, meter: null, mementoTarget: { x: 100, z: 120, returning: true } };
  expect(show(4).target).toEqual({ x: 100, z: 120, label: 'Put the memento back' });
  expect(show(5).target?.label).toBe('Outer vault');
  expect(show(6).target?.label).toContain('board');
});
test('map pins yield to work and the dusk warning, and can guide back into the yard', () => {
  const { i, show } = start();
  i.player = cellCenter(world.vaults[0].cell);
  i.pin = { x: 0, z: 0, label: 'Lift' };
  expect(show(4).target).toEqual(i.pin);
  expect(trailLeads(show(4), true)).toBe(true);
  expect(show(4, 'dusk').target).not.toEqual(i.pin);
  const work: Guide = { ...NO_CARD, source: 'task' };
  expect(show(4, 'day', work)).toBe(work);
});
test('an ending pin and a below-ground follower both stay legible without covering the wake meter', () => {
  const { i, show } = start();
  i.clue = 'Find the last empty bed.';
  expect(show(3).mystery).toBe(i.clue);
  i.below = true;
  i.lift.followers.push('you');
  const card: Guide = { ...NO_CARD, source: 'story' };
  expect(show(4, 'day', card).lead).toContain('Ride up');
  i.hud = { meter: { label: 'Stirring', value: .3 }, items: null, objective: null };
  expect(show(4, 'day', card)).toBe(card);
});
test('on night seven the sealed zone remains the live objective out in the maze', () => {
  const { i, show } = start();
  i.player = cellCenter(world.vaults[0].cell);
  expect(show(7, 'night').target).toMatchObject(cellCenter(world.base.sealed.outside));
  setFlag(i.people, 'n6.white', 6);
  expect(show(6, 'night').target).toMatchObject(worldSpots(world).todo.at);
  const coop = start();
  setFlag(coop.i.people, 'n6.coop', 6);
  expect(coop.show(7, 'night').target?.label).toBe('Your room');
});

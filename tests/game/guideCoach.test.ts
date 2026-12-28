import { expect, test } from 'vitest';
import { createWorld } from '../../src/core/world';
import { ROOM_WAKE } from '../../src/core/baseLayout';
import { cellCenter } from '../../src/core/grid';
import { livePeople, newPeople, setFlag } from '../../src/people/state';
import { npcDef } from '../../src/people/cast';
import { rosterOf, rosterPeople } from '../../src/people/roster';
import { BACK_TOLD } from '../../src/story/beats/lostName';
import { huskName } from '../../src/story/huskNames';
import { firstLost } from '../../src/story/lostName';
import { poseAt } from '../../src/people/routine';
import { appendEntry, entryAt, newDev } from '../../src/story/devlog';
import { pieceSites } from '../../src/story/setPieces';
import { worldSpots } from '../../src/story/worldSpots';
import { newStory } from '../../src/story/state';
import { CHAIN_AT, newLiftRun } from '../../src/story/lift';
import { todoCard } from '../../src/story/todos';
import { routeFoot } from '../../src/story/climbRoute';
import { SITE_REACH } from '../../src/story/deepSites';
import { wheelSpot } from '../../src/story/northGate';
import { guideFor, NO_CARD, OR_PASS_TIME, PASS_TIME, trailLeads, whereText, type Guide } from '../../src/game/guide';
import { CONFIG } from '../../src/config';
import { GuideCoach, type CoachFrame } from '../../src/game/guideCoach';
import { inRoom } from '../../src/game/todoWatch';
import type { TimePoint } from '../../src/core/clock';
import { newRun } from '../../src/core/rules';
import { findInteraction, storyAnchors } from '../../src/game/interact';
import { newPlayer } from '../../src/game/player';
import type { StoryCtx } from '../../src/story/beat';
import { ANY_GATE_OPEN, GATES_UNTIL, northGateBeat } from '../../src/story/beats/loop';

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
  expect(show(1).source).toBe('todo'); // the list first, whichever of the three is nearest
  setFlag(i.people, 'day1.button', 1);
  expect(show(1)).toMatchObject({ title: 'First steps', target: { label: 'Button' } });
  i.player = cellCenter(pieceSites(world).find((s) => s.id === 'button')!.cell);
  expect(show(1).target?.label).toBe('Button'); // out in the maze too, until it is pressed
  appendEntry(i.dev, entryAt(i.dev, { day: 1, phase: 'day', t: 20 }, 'setpiece', 'button', 'press'));
  expect(show(1).source).toBe('todo');
  i.player = { x: -10, z: 0 };
  appendEntry(i.dev, entryAt(i.dev, { day: 1, phase: 'day', t: 30 }, 'todo', 'todo.1.a'));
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
});
test('day 1 says one thing, what to do now: no riddle, no tip, no lead, wherever they stand; day 2 has them all', () => {
  const { i, show } = start();
  i.zone = { total: 0, of: 4 };
  i.learned = ['fen'];
  const gate = { x: wheelSpot(world).x, z: wheelSpot(world).z }, maze = cellCenter(world.vaults[0].cell);
  const bare = (g: Guide): void => {
    expect(g.steps.filter((s) => s.state === 'now')).toHaveLength(1);
    expect([g.lead, g.tip, g.mystery]).toEqual([undefined, undefined, undefined]);
  };
  // Every first step, then the checklist: in the room, by the gate, out in the maze, and at dusk.
  for (const read of [false, true]) {
    if (read) for (const f of ['met.rook', 'board.read']) setFlag(i.people, f, 1);
    for (const p of [ROOM_WAKE, { x: -10, z: 0 }, CHAIN_AT, gate, maze]) {
      i.player = p;
      bare(show(1));
      bare(show(1, 'dusk'));
    }
  }
  const day2 = show(2);
  expect(day2.lead).toBeDefined();
  expect(day2.tip).toBe('H · Endings'); // what H opens: it says nothing of the task in hand
  expect(day2.mystery).toMatch(/^[A-Z][a-z]+( [A-Z][a-z]+)? · 0 of 4 found$/);
  // What the player pinned themselves stays, on day 1 too.
  i.clue = 'Find the last empty bed.';
  expect(show(1).mystery).toBe(i.clue);
});
test('a later day whose clock waits for the player says so at once; day 1 gives them half a minute', () => {
  const { i, show } = start();
  i.idle = 4;
  expect([show(1).lead, show(2, 'dawn').lead]).toEqual([undefined, 'Waiting for input…']);
  i.idle = 31;
  expect(show(1).lead).toBe('Waiting for input…');
});
test("at the gate wheel the card's `here` and the wheel's Use begin at the same step", () => {
  const { i, show } = start();
  const wheel = wheelSpot(world), tp: TimePoint = { day: 2, phase: 'day', t: 5 };
  const anchors = storyAnchors(northGateBeat().uses!({ world, tp } as unknown as StoryCtx));
  let here = 0;
  // In from the Yard, straight at it and from either side.
  for (const side of [-0.7, 0, 0.7]) for (let d = 5; d > 0.4; d -= 0.1) {
    const p = { ...newPlayer(0), x: wheel.x + Math.sin(side) * d, z: wheel.z + Math.cos(side) * d, yaw: -side };
    i.player = p;
    const says = whereText(show(2).target!, p, p.yaw).endsWith('· here');
    expect(findInteraction(p, world, newRun(), tp, anchors) !== null, `${d.toFixed(1)} m`).toBe(says);
    if (says) here++;
  }
  expect(here).toBeGreaterThan(30);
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
test("the chase: out in the maze the card says how the lantern is lit; once seen, the footprints lead home round the corners", () => {
  const { i, show } = start();
  i.player = cellCenter(world.vaults[0].cell);
  const chase = (progress: string): Guide => {
    const checklist = todoCard(i.dev, 2, 0, 0), l = checklist.lines.find((x) => x.id === 'todo.3.a')!;
    for (const x of checklist.lines) x.done = x.id !== 'todo.3.a';
    l.progress = progress;
    const tp: TimePoint = { day: 2, phase: 'night', t: GATES_UNTIL - 10 };
    return new GuideCoach().run(guideFor({ tp, story: null, held: false, duties: null, player: i.player, runLine: null,
      touch: i.touch, flags: i.people.story.flags, pin: null, beta: { checklist, todo: l.text } }), tp, i, checklist);
  };
  expect(chase('1 / 3')).toMatchObject({ target: null, lead: 'F lights your lantern. A Husk sees it from far away.' });
  const home = chase('2 / 3');
  expect(home.target?.label).toContain('gate');
  expect(trailLeads(home, true)).toBe(true);
  expect(home.lead).toBe('Hold Shift to run.');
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

test("a pin takes the arrow, not the day's words: two of them stay under it, but none to lie down and wait", () => {
  const { i, show } = start();
  i.player = cellCenter(world.vaults[0].cell);
  i.pin = { x: 0, z: 0, label: 'Lift' };
  const day: Guide = { ...NO_CARD, title: 'Day 4', label: 'Today', source: 'todo', steps: [
    { text: 'one', state: 'done' }, { text: PASS_TIME, state: 'now' }, { text: 'two', state: 'now' }, { text: 'three', state: 'todo' }, { text: 'four', state: 'todo' }] };
  const card = show(4, 'day', day);
  expect(card.steps).toEqual([{ text: 'Map pin', state: 'now' }, { text: 'two', state: 'todo' }, { text: 'three', state: 'todo' }]);
  expect([card.target, card.mapPin]).toEqual([i.pin, true]);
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
test('a free night names both choices, bed or staying up, with the way to your room; the last nights keep their own card', () => {
  // Blind play, 2026-12-26 and 27: an empty card after 21:00 was where three of eight players gave up or stood lost.
  const { show } = start();
  expect(show(1, 'night', NO_CARD)).toMatchObject({ steps: [{ text: 'Sleep in your room, or stay up.', state: 'now' }], target: { label: 'Your room' } });
  expect(show(3, 'night', NO_CARD).steps[0].text).toBe('Sleep in your room, or stay up.');
  expect(show(7, 'night', NO_CARD).steps[0].text).toBe('Stay above ground until dawn.');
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

test("a later day with only the evening's test left: the button nobody pressed comes before a day of chores, the test under it", () => {
  const { i, show } = start();
  i.player = { x: -10, z: 0 };
  appendEntry(i.dev, entryAt(i.dev, { day: 2, phase: 'day', t: 30 }, 'todo', 'todo.2.a'));
  // The board read, and no work of the day's duty to be had: the evening's test waits, and lying down passes the time.
  const waiting = () => {
    const checklist = todoCard(i.dev, 2, 0, 0);
    return guideFor({ tp: { day: 2, phase: 'day', t: 60 }, story: null, held: false, player: i.player, runLine: null, touch: false, flags: {}, pin: null,
      duties: { duty: null, label: null, known: true, done: false, runDay: false, task: null, start: null, board: { x: 0, z: 0 } }, beta: { checklist, todo: checklist.lines[1].text } });
  };
  const card = show(2, 'day', waiting());
  expect(card).toMatchObject({ title: 'Free time', source: 'todo', lead: OR_PASS_TIME, target: { label: 'Button' } });
  expect(card.steps.map((s) => s.state)).toEqual(['now', 'todo']);
  expect(card.steps[0].text).toBe('Find the button.');
  appendEntry(i.dev, entryAt(i.dev, { day: 2, phase: 'day', t: 40 }, 'setpiece', 'button', 'press'));
  // Then the wall, for whoever has not tried it: E answers there from the step the card says `here`.
  const wall = show(2, 'day', waiting());
  expect(wall).toMatchObject({ title: 'Free time', source: 'todo', how: 'E', lead: OR_PASS_TIME, target: { x: routeFoot().x, z: routeFoot().z, reach: SITE_REACH } });
  expect(wall.steps.map((s) => s.text)[0]).toBe("Climb the wall by Kit's marks.");
  expect(wall.mystery).toBeUndefined(); // not "Who drew those chalk marks?" beside it
  // Out in the maze it is the same step (guide wayIn leads back to the gate): the card had changed to a day's chore and
  // back each time a player crossed the gate line (blind play, round 6).
  const inside = i.player;
  i.player = { x: routeFoot().x, z: routeFoot().z - 6 };
  expect(show(2, 'day', waiting()).steps[0].text).toBe("Climb the wall by Kit's marks.");
  i.player = inside;
  appendEntry(i.dev, entryAt(i.dev, { day: 2, phase: 'day', t: 60 }, 'wall', 'kit'));
  // Begun, it stays the step while they are on it, and is not offered again to someone who has walked away.
  const { player } = i;
  i.player = { x: routeFoot().x, z: routeFoot().z + 3 };
  expect(show(2, 'day', waiting()).steps[0].text).toBe("Climb the wall by Kit's marks.");
  i.player = player;
  expect(show(2, 'day', waiting()).steps[0].text).toBe(PASS_TIME);
  // Behind the wall, out in the maze, the same few metres are stone: the card went from the wall to the herbs and back six
  // times, with an arrow into it (blind play, round 5). On the wall's own top it is still the step.
  i.player = { x: routeFoot().x, z: routeFoot().z - 6 };
  expect(show(2, 'day', waiting()).steps[0].text).toBe(PASS_TIME);
  i.wall = 'top';
  expect(show(2, 'day', waiting()).steps[0]).toMatchObject({ text: "Climb the wall by Kit's marks.", state: 'done' });
  // Down again it is done: the card asked a player at once to climb it a second time (blind play, round 7).
  i.wall = null;
  i.player = { x: routeFoot().x, z: routeFoot().z + 3 };
  expect(show(2, 'day', waiting()).steps[0].text).toBe(PASS_TIME);
});

test('whom the dev cuts tonight comes before how to pass the time: said on the way into the maze alone, it was gone at home (blind play, round 7)', () => {
  const { i } = start();
  for (const id of rosterPeople(rosterOf(i.people))) if (id !== 'tamsin') appendEntry(i.dev, entryAt(i.dev, { day: 2, phase: 'day', t: 100 }, 'talk', id));
  appendEntry(i.dev, entryAt(i.dev, { day: 2, phase: 'day', t: 40 }, 'setpiece', 'button', 'press'));
  appendEntry(i.dev, entryAt(i.dev, { day: 2, phase: 'day', t: 60 }, 'wall', 'kit'));
  for (const id of rosterPeople(rosterOf(i.people))) if (id !== 'tamsin') appendEntry(i.dev, entryAt(i.dev, { day: 3, phase: 'day', t: 50 }, 'talk', id));
  i.player = { x: -10, z: 0 };
  const g: Guide = { source: 'todo', title: 'Today', label: 'Today', steps: [{ text: PASS_TIME, state: 'now' }], target: null, how: null, mission: null, lead: OR_PASS_TIME };
  const card = new GuideCoach().run(g, { day: 3, phase: 'day', t: 60 }, i, null);
  expect(card.lead).toBe('Talk to Tamsin by 18:00, or the dev cuts them tonight.');
});

test('on a wall the card says what the hands do, and up on its top how to get down; no arrow leads off it', () => {
  const { i, show } = start();
  i.player = { x: routeFoot().x, z: routeFoot().z };
  for (const day of [1, 2]) {
    i.wall = 'face';
    i.touch = false;
    expect(show(day)).toMatchObject({ lead: 'Look up or down, then press E.', target: null, how: null });
    i.touch = true;
    expect(show(day).lead).toBe('Look up or down, then tap the button.');
    i.wall = 'top';
    expect(show(day).lead).toBe('Look down over the edge to climb down.');
    i.wall = null;
    expect(show(day).lead).not.toBe('Look down over the edge to climb down.');
  }
});

test("at the bell's hour `here` is inside your room, where the bell counts it, and not beside it", () => {
  const { i } = start();
  const tp: TimePoint = { day: 1, phase: 'day', t: CONFIG.DAY - 20 }, checklist = todoCard(i.dev, 1, 0, 0);
  const g = guideFor({ tp, story: null, held: false, duties: null, player: i.player, runLine: null, touch: false, flags: {}, pin: null, beta: { checklist, todo: checklist.lines[0].text } });
  expect(g.target?.label).toBe('Your room');
  let inside = 0, beside = 0;
  for (let x = ROOM_WAKE.x - 6; x <= ROOM_WAKE.x + 6; x += 0.25) for (let z = ROOM_WAKE.z - 6; z <= ROOM_WAKE.z + 6; z += 0.25) {
    const here = whereText(g.target!, { x, z }, 0).endsWith('· here');
    if (here) expect(inRoom(x, z), `${x}, ${z}`).toBe(true);
    if (here) inside++;
    else if (!inRoom(x, z)) beside++;
  }
  expect([inside > 50, beside > 50]).toEqual([true, true]);
});

test("nobody asks who drew the marks of someone who has climbed by them", () => {
  const { i, show } = start();
  const { x, z } = wheelSpot(world);
  i.player = { x, z };
  expect(show(2).mystery).toBe('Who drew those chalk marks by the north gate?');
  appendEntry(i.dev, entryAt(i.dev, { day: 2, phase: 'night', t: 60 }, 'wall', 'kit'));
  expect(show(2).mystery).not.toBe('Who drew those chalk marks by the north gate?');
});

test('whom the dev cuts tonight: what it costs by day, over the roster\'s own question; at dusk, that it is too late (blind play, round 7)', () => {
  const { i, show } = start();
  i.player = { x: -10, z: 0 };
  for (const day of [2, 3]) for (const id of rosterPeople(rosterOf(i.people))) if (id !== 'tamsin') appendEntry(i.dev, entryAt(i.dev, { day, phase: 'day', t: 100 }, 'talk', id));
  expect(show(3).lead).toBe('Talk to Tamsin by 18:00, or the dev cuts them tonight.');
  rosterOf(i.people).waiting = 'fen';
  expect(show(3).lead).toBe('Talk to Tamsin by 18:00, or the dev cuts them tonight.');
  expect(show(3, 'dusk', NO_CARD).lead).toBe('Too late for Tamsin. The dev decided at 18:00.');
  appendEntry(i.dev, entryAt(i.dev, { day: 3, phase: 'day', t: 200 }, 'talk', 'tamsin'));
  expect(show(3).lead).toBe('Roster full. The duty board has a question.');
});

test('all whom the dev may cut tonight are named at once; at dusk that it is too late comes before the open gates (blind play, round 7)', () => {
  const { i } = start();
  i.player = { x: -10, z: 0 };
  for (const day of [2, 3]) for (const id of rosterPeople(rosterOf(i.people))) if (id !== 'tamsin' && id !== 'lio') appendEntry(i.dev, entryAt(i.dev, { day, phase: 'day', t: 100 }, 'talk', id));
  const g: Guide = { source: 'todo', title: 'Today', label: 'Today', steps: [{ text: 'Stand still', state: 'now' }], target: null, how: null, mission: null };
  const run = (phase: 'day' | 'dusk', t: number, lead?: string): string | undefined => new GuideCoach().run({ ...g, lead }, { day: 3, phase, t }, i, null).lead;
  const both = run('day', 60)!;
  expect(both).toMatch(/^Talk to (Lio, Tamsin|Tamsin, Lio) by 18:00, or the dev cuts one of them tonight\.$/);
  expect(run('dusk', 5, ANY_GATE_OPEN)).toMatch(/^Too late for (Lio|Tamsin)\. The dev decided at 18:00\.$/);
  expect(run('dusk', CONFIG.DUSK - 5, ANY_GATE_OPEN)).toBe(ANY_GATE_OPEN);
});

test('the one brought home is the step to do, with the way to them, and the day comes under it', () => {
  const { i } = start();
  const { owner } = firstLost(world);
  if (owner === 'you') throw new Error('the first lost is somebody');
  i.player = { x: -10, z: 0 };
  setFlag(i.people, BACK_TOLD, 4);
  const at = { x: 3, z: 4 };
  i.poses = [{ ...poseAt(npcDef('rook'), { day: 4, phase: 'day', t: 60 }, 875), id: owner, onStage: true, ...at }];
  const g: Guide = { source: 'todo', title: 'Today', label: 'Today', steps: [{ text: 'Put five back', state: 'now' }], target: { x: 50, z: 50, label: 'far' }, how: null, mission: null, lead: 'Look southeast of the landmark.' };
  const card = new GuideCoach().run(g, { day: 4, phase: 'day', t: 60 }, i, null);
  expect(card.steps.map((s) => `${s.state}:${s.text}`)).toEqual([`now:${huskName(owner)} is back. Say hello.`, 'todo:Put five back']);
  expect([card.target?.x, card.target?.z, card.how]).toEqual([at.x, at.z, 'E']);
});

test('the morning the first of them is home, the card says to go and say hello, until you have', () => {
  const { i, show } = start();
  i.player = { x: -10, z: 0 };
  const { owner } = firstLost(world), hello = `${huskName(owner)} is back. Say hello.`;
  const has = (day: number): boolean => show(day).steps.some((s) => s.text === hello);
  expect(has(4)).toBe(false);
  setFlag(i.people, BACK_TOLD, 4);
  expect(has(4)).toBe(true);
  expect(has(5)).toBe(false);
  setFlag(i.people, `met.${owner}`, 4);
  expect(has(4)).toBe(false);
});

test("the woodpile's riddle goes once its axe is in hand", () => {
  const { i, show } = start();
  i.player = { x: -10, z: 0 };
  expect(show(5).mystery).toBe('The woodpile holds a clue to the chain.');
  i.learned = ['bram'];
  expect(show(5).mystery).toBeUndefined();
});

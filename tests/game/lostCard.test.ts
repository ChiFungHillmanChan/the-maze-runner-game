import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { MID, cellCenter, cellIdx } from '../../src/core/grid';
import { ROOM_WAKE } from '../../src/core/baseLayout';
import { ANY_GATE_OPEN, GATES_UNTIL } from '../../src/story/beats/loop';
import type { LostHud } from '../../src/story/beat';
import { NO_CARD, OR_PASS_TIME, PASS_TIME, type Guide } from '../../src/game/guide';
import { withLost } from '../../src/game/lostCard';
import { CHAIN_AT, LIFT } from '../../src/story/lift';

// The first name on the Today card (game/lostCard): offered, never ordered, until the night it can be called.

const YARD = { x: 0, z: 0 }, MAZE = cellCenter(cellIdx(MID, 50));
const at = (day: number, phase: TimePoint['phase'], t: number): TimePoint => ({ day, phase, t });
const seek = (onChalk = false): LostHud => ({
  stage: 'seek', title: 'NPC_01', text: 'had a name', follow: 'follow', gate: { x: 0, z: 40, label: 'south gate' }, onChalk, chalk: null,
});
const call: LostHud = { stage: 'call', title: 'NPC_01', text: 'call him', gate: { x: 0, z: 40, label: 'the south gate' }, chalk: null };
const base = { label: 'Today', how: null, target: null, mission: null } as const;
const room = { x: ROOM_WAKE.x, z: ROOM_WAKE.z, label: 'Your room' };
const waiting: Guide = { ...base, title: 'Free time', source: 'free', target: room, steps: [{ text: PASS_TIME, state: 'now' }, { text: 'Stand in the centre', state: 'todo' }] };
const duty: Guide = { ...base, title: 'Farming', source: 'duty', target: { x: 9, z: 9, label: 'field' }, steps: [{ text: 'Start work', state: 'now' }] };
const texts = (g: Guide): string[] => g.steps.map((s) => `${s.state}:${s.text}`);

describe('by day, its name not known', () => {
  const day = at(3, 'day', 100);

  test('it takes the place of lying down until the evening, which stays on offer under it with the test', () => {
    for (const g of [waiting, { ...duty, lead: OR_PASS_TIME, steps: [...duty.steps, { text: 'Stand in the centre', state: 'todo' as const }] }]) {
      const c = withLost(g, seek(), day, YARD);
      expect(texts(c)).toEqual(['now:had a name', 'todo:Stand in the centre', `todo:${OR_PASS_TIME}`]);
      expect([c.title, c.label, c.lead, c.target?.label]).toEqual(['NPC_01', 'Today', 'follow', 'south gate']);
    }
  });

  test('work in hand, and any other test, come first: it stands under them', () => {
    const c = withLost(duty, seek(), day, YARD);
    expect([c.title, c.target]).toEqual([duty.title, duty.target]);
    expect(texts(c)).toEqual(['now:Start work', 'todo:had a name']);
  });

  test('out in the maze the card is the chalk: no arrow beside it, and off it the footprints back to the gate', () => {
    const on = withLost(waiting, seek(true), day, MAZE), off = withLost(waiting, seek(false), day, MAZE);
    expect(texts(on)).toEqual(['now:follow']);
    expect(on.target).toBe(null);
    expect([off.target?.label, off.viaGate]).toEqual(['south gate', true]);
    // Not over a test that is out there itself, nor over the call to get home.
    const mementos: Guide = { ...base, title: 'Day 4', source: 'todo', target: { ...MAZE, label: 'Take the memento' }, steps: [{ text: 'Put five back', state: 'now' }] };
    expect(texts(withLost(mementos, seek(true), day, MAZE))).toEqual(['now:Put five back', 'todo:had a name']);
    expect(withLost(waiting, seek(true), at(3, 'day', CONFIG.DAY - 30), MAZE)).toBe(waiting);
  });

  test('not in the evening, and nothing with nothing to do', () => {
    expect(withLost(waiting, seek(), at(3, 'dusk', 5), YARD)).toBe(waiting);
    expect(withLost(waiting, undefined, day, YARD)).toBe(waiting);
  });
});

describe('its name known', () => {
  const centre: Guide = { ...base, title: 'Day 3', source: 'todo', steps: [{ text: 'Stand still', state: 'now' }] };

  test('the find is the card all the way home, with the footprints; not over a test out there', () => {
    const c = withLost(duty, call, at(3, 'day', 200), MAZE);
    expect([c.title, c.label, texts(c), c.target?.label.endsWith('gate'), c.viaGate]).toEqual(['NPC_01', 'Today', ['now:call him'], true, true]);
    const mementos: Guide = { ...base, title: 'Day 4', source: 'todo', target: { ...MAZE, label: 'Take the memento' }, steps: [{ text: 'Put five back', state: 'now' }] };
    expect(texts(withLost(mementos, call, at(4, 'day', 200), MAZE))).toEqual(['now:Put five back', 'todo:call him']);
    const back: Guide = { ...base, label: 'Now', title: 'Get back inside', source: 'home', steps: [{ text: 'Reach a gate', state: 'now' }] };
    expect(texts(withLost(back, call, at(3, 'day', CONFIG.DAY - 30), MAZE))).toEqual(['now:Reach a gate', 'todo:call him']);
  });

  test('by day and at dusk it is the second line, whatever else there is; at dusk the card says how long the gate is open', () => {
    expect(texts(withLost(waiting, call, at(3, 'day', 300), YARD))).toEqual([`now:${PASS_TIME}`, 'todo:call him', 'todo:Stand in the centre']);
    const dusk = withLost(centre, call, at(3, 'dusk', 20), YARD);
    expect([texts(dusk).at(-1), dusk.lead]).toEqual(['todo:call him', ANY_GATE_OPEN]);
  });

  test("at night it is the card, after the centre's eight seconds, until the gates shut", () => {
    expect(texts(withLost(centre, call, at(3, 'night', 4), YARD))).toEqual(['now:Stand still', 'todo:call him']);
    // All are open, and it is the one they know, wherever they stand: the nearest changed in mid-walk (blind play, round 7).
    for (const from of [{ x: 50, z: 5 }, { x: 0, z: -40 }, YARD]) {
      const c = withLost(NO_CARD, call, at(3, 'night', 12), from);
      expect([texts(c), c.label, c.target?.label]).toEqual([['now:call him'], 'Now', 'south gate']);
    }
    expect(withLost(NO_CARD, call, at(3, 'night', 30), MAZE).target).toBe(null);
    expect(withLost(NO_CARD, call, at(3, 'night', GATES_UNTIL), YARD)).toBe(NO_CARD);
    // Shut out after 01:00: the name can still be called, over the night's own card (blind play, round 7).
    const hide: Guide = { ...base, label: 'Now', title: 'Get back inside', source: 'home', steps: [{ text: 'Hide', state: 'now' }] };
    expect(texts(withLost(hide, call, at(3, 'night', GATES_UNTIL), MAZE))).toEqual(['now:call him', 'todo:Hide']);
  });

  test('with them behind you: home, then what the lift needs, then the lift', () => {
    const home = (door: Extract<LostHud, { stage: 'home' }>['door']): LostHud => ({ stage: 'home', title: 'Ivo', text: 'take him', opens: 'they open', door });
    const out = withLost(NO_CARD, home([]), at(3, 'night', 60), MAZE);
    expect([out.source, texts(out), out.target?.label.endsWith('gate')]).toEqual(['home', ['now:take him'], true]);
    expect([out.lead, withLost(NO_CARD, home([]), at(3, 'night', GATES_UNTIL), MAZE).lead]).toEqual([undefined, 'they open']);
    const chained = withLost(duty, home([{ text: 'Take the axe', target: { x: 5, z: 6, label: 'the woodpile' } }, { text: 'Cut the chain', target: { x: 1, z: 1, label: 'Lift' } }]), at(4, 'day', 60), YARD);
    expect(texts(chained)).toEqual(['now:Take the axe', 'todo:Cut the chain', 'todo:take him']);
    expect(chained.target).toEqual({ x: 5, z: 6, label: 'woodpile' });
    const open = withLost(duty, home([]), at(4, 'day', 60), YARD);
    expect(open.target).toEqual({ ...CHAIN_AT, label: 'Lift', reach: LIFT.chainReach });
  });

  test("never over the story's own urgent card", () => {
    const s: Guide = { ...base, title: '', source: 'story', steps: [{ text: 'Now', state: 'now' }] };
    expect(withLost(s, call, at(3, 'night', 30), YARD)).toBe(s);
  });
});

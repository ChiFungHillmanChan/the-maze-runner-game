import { expect, test, vi } from 'vitest';
import { LiftActions } from '../../src/game/liftActions';
import { AXE_SPOT, CASE_SPOT } from '../../src/story/beats/lift';
import { CHAIN_AT, LIFT_CONTACT, LIFT_DURATION } from '../../src/story/lift';

function rig(reduced = false) {
  const props = { holdLift: vi.fn(), liftImpact: vi.fn(), updateLift: vi.fn() };
  const tool = vi.fn();
  const actions = new LiftActions(props, { tool }, () => reduced);
  return { props, tool, actions };
}

test('a paused wind-up holds the old chain, then sound and motion land together just once', () => {
  const { actions, props, tool } = rig();
  actions.start({ action: 'release', thick: true });
  expect(actions.target).toBe(CHAIN_AT);
  expect(props.holdLift).toHaveBeenCalledWith('release', true);
  actions.update(.14);
  actions.update(0);
  expect(tool).not.toHaveBeenCalled();
  expect(props.liftImpact).not.toHaveBeenCalled();
  actions.update(.09);
  expect(props.liftImpact).toHaveBeenCalledWith('release', true, false);
  expect(tool).toHaveBeenCalledWith('release', CHAIN_AT);
  actions.update(LIFT_DURATION);
  expect(props.liftImpact).toHaveBeenCalledTimes(1);
  expect(tool).toHaveBeenCalledTimes(1);
  expect(actions.event).toBeNull();
  expect(actions.target).toBeNull();
});

test('quick successive inputs preserve the glass impact, with no duplicate on the next frame', () => {
  const { actions, props, tool } = rig(true);
  actions.start({ action: 'glass' });
  expect(props.holdLift).toHaveBeenCalledWith('glass', false);
  actions.update(.05);
  actions.start({ action: 'take', item: 'cass' });
  expect(props.liftImpact).toHaveBeenCalledWith('glass', false, true);
  actions.update(LIFT_CONTACT);
  expect(tool.mock.calls).toEqual([['glass', CASE_SPOT], ['take', CASE_SPOT]]);
  expect(props.liftImpact).toHaveBeenCalledTimes(1);
  actions.start({ action: 'take', item: 'bram' });
  expect(actions.target).toBe(AXE_SPOT);
  actions.update(.3);
  expect(tool).toHaveBeenLastCalledWith('take', AXE_SPOT);
  actions.start({ action: 'work' });
  actions.update(LIFT_DURATION);
  expect(tool).toHaveBeenCalledTimes(3);
});

test('fast repeat uses still deliver each valid reaction, including the last one', () => {
  const { actions, props, tool } = rig();
  for (const action of ['blocked', 'chain', 'chain', 'chain', 'chain', 'release'] as const) {
    actions.start({ action, thick: true });
    actions.update(.1);
  }
  actions.update(.16);
  expect(props.liftImpact.mock.calls.map(([name]) => name)).toEqual(['blocked', 'chain', 'chain', 'chain', 'chain', 'release']);
  expect(tool).toHaveBeenCalledTimes(6);
  expect(props.holdLift).toHaveBeenCalledTimes(1);
});

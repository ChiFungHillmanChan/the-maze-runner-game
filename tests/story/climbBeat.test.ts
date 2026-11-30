import { expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';
import type { StoryCtx, StoryCue, StoryInput, StoryUse } from '../../src/story/beat';
import { CLIMB, KIT_CHALK, climbBeat } from '../../src/story/beats/climb';
import { GARDEN_SPOT } from '../../src/story/deep';
import { climbSite } from '../../src/story/deepSites';
import { F, mission } from '../../src/story/ids';

// Kit's route (stage 10, ending 14): one toast once Kit remembers, then a climb by day at her spot by the north gate.

const site = climbSite();
const climb: StoryInput = { kind: 'use', use: 'climbWall' };

function rig(flags: Record<string, number> = { [mission('memkit')]: 5 }) {
  const people: PeopleState = livePeople(newPeople());
  for (const [k, v] of Object.entries(flags)) setFlag(people, k, v);
  const beat = climbBeat();
  const r = {
    people,
    at: { x: site.x, z: site.z },
    talking: null as StoryCtx['talking'],
    step(phase: TimePoint['phase'] = 'day', inputs: StoryInput[] = []): { cues: StoryCue[]; uses: readonly StoryUse[] } {
      const c = {
        tp: { day: 6, phase, t: 30 }, dt: 1, people, talking: r.talking,
        player: { x: r.at.x, z: r.at.z, yaw: 0, cell: 0, crouched: false, sprinting: false, hidden: false, inBase: true },
      } as unknown as StoryCtx;
      const cues: StoryCue[] = [];
      beat.step(c, inputs, cues);
      return { cues, uses: beat.uses!(c) };
    },
  };
  return r;
}

test('once Kit remembers, one toast names her route, and kit.chalk is set', () => {
  const r = rig();
  expect(r.step().cues).toEqual([{ kind: 'toast', text: KIT_CHALK }]);
  expect(r.people.story.flags[F.kitChalk]).toBe(6);
  expect(r.step().cues).toEqual([]);
  expect(r.step('night').cues).toEqual([]);
});

test('by day the climb is offered at her spot; at dusk, in a talk, or without Kit, it is not', () => {
  const r = rig();
  expect(r.step().uses).toEqual([{ use: 'climbWall', x: site.x, z: site.z, reach: 1.6, priority: 2, prompt: CLIMB.prompt, verb: CLIMB.verb }]);
  expect(r.step('dusk').uses).toEqual([]);
  expect(r.step('night').uses).toEqual([]);
  r.talking = 'kit';
  expect(r.step().uses).toEqual([]);
  const none = rig({});
  expect(none.step('day', [climb])).toEqual({ cues: [], uses: [] });
  expect(none.people.story.flags[F.kitChalk]).toBeUndefined();
});

test('the climb is ending 14, filmed at her spot and at the garden off the grid, once a step', () => {
  const r = rig();
  r.step();
  expect(r.step('day', [climb, climb]).cues).toEqual([{ kind: 'ending', n: 14, site: { site: climbSite(), garden: GARDEN_SPOT } }]);
  // Not at dusk, and not from across the yard.
  expect(r.step('dusk', [climb]).cues).toEqual([]);
  r.at = { x: site.x + 5, z: site.z };
  expect(r.step('day', [climb]).cues).toEqual([]);
});

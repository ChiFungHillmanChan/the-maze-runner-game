import { expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';
import type { PropView, StoryCtx, StoryCue, StoryInput, StoryUse } from '../../src/story/beat';
import { DRINK, SAP_TASTE, SOL_NOTE, TASTE, sapBeat } from '../../src/story/beats/sap';
import { SAP_ARMED, sapSite } from '../../src/story/deepSites';
import { F, mission } from '../../src/story/ids';

// Sol's sap root (stage 10, ending 16): shown once Sol remembers; a taste arms the drink for 15 s, and the drink is the ending.

const site = sapSite();
const taste: StoryInput = { kind: 'use', use: 'tasteSap' };
const drink: StoryInput = { kind: 'use', use: 'drinkSap' };

function rig(flags: Record<string, number> = { [mission('memsol')]: 5 }) {
  const people: PeopleState = livePeople(newPeople());
  for (const [k, v] of Object.entries(flags)) setFlag(people, k, v);
  const beat = sapBeat();
  const r = {
    people,
    phase: 'day' as TimePoint['phase'],
    step(inputs: StoryInput[] = [], dt = 1): { cues: StoryCue[]; uses: readonly StoryUse[]; props: readonly PropView[] } {
      const c = {
        tp: { day: 6, phase: r.phase, t: 30 }, dt, people, talking: null,
        player: { x: site.x, z: site.z, yaw: 0, cell: 0, crouched: false, sprinting: false, hidden: false, inBase: true },
      } as unknown as StoryCtx;
      const cues: StoryCue[] = [];
      beat.step(c, inputs, cues);
      return { cues, uses: beat.uses!(c), props: beat.props!(c) };
    },
  };
  return r;
}

const useOf = (uses: readonly StoryUse[]) => uses.map((u) => u.use);
const tasteUse: StoryUse = { use: 'tasteSap', x: site.x, z: site.z, reach: 1.6, priority: 1, prompt: TASTE.prompt, verb: TASTE.verb };
const drinkUse: StoryUse = { use: 'drinkSap', x: site.x, z: site.z, reach: 1.6, priority: 2, prompt: DRINK.prompt, verb: DRINK.verb };

test('without Sol there is no root, no use and no note', () => {
  const r = rig({});
  expect(r.step([taste, drink])).toEqual({ cues: [], uses: [], props: [] });
  expect(r.people.story.flags[F.solNote]).toBeUndefined();
});

test("once Sol remembers the root weeps at the forest's edge, and his note is toasted once", () => {
  const r = rig();
  const first = r.step();
  expect(first.cues).toEqual([{ kind: 'toast', text: SOL_NOTE }]);
  expect(first.props).toEqual([{ id: 'sap', state: 'weeping', x: site.x, z: site.z, yaw: site.yaw }]);
  expect(first.uses).toEqual([tasteUse]);
  expect(r.people.story.flags[F.solNote]).toBe(6);
  expect(r.step().cues).toEqual([]);
  // By night the root is still there, with nothing to do at it.
  r.phase = 'night';
  const night = r.step();
  expect([night.uses, night.props.length]).toEqual([[], 1]);
  r.phase = 'dusk';
  expect(r.step().uses).toEqual([tasteUse]);
});

test('a taste gives its line and arms the drink, and the drink is ending 16', () => {
  const r = rig();
  r.step();
  const tasted = r.step([taste]);
  expect(tasted.cues).toEqual([{ kind: 'say', who: null, text: SAP_TASTE }]);
  expect(tasted.uses).toEqual([drinkUse]);
  const drunk = r.step([drink]);
  expect(drunk.cues).toEqual([{ kind: 'ending', n: 16 }]);
  expect(useOf(drunk.uses)).toEqual(['tasteSap']);
});

test('15 s after a taste with no drink, the root is only tasted again', () => {
  const r = rig();
  r.step();
  r.step([taste]);
  for (let t = 1; t < SAP_ARMED; t++) expect(useOf(r.step().uses), `${t} s`).toEqual(['drinkSap']);
  expect(useOf(r.step().uses)).toEqual(['tasteSap']);
  expect(r.step([drink]).cues).toEqual([]);
});

test('a drink with nothing armed does nothing', () => {
  const r = rig();
  r.step();
  expect(r.step([drink]).cues).toEqual([]);
});

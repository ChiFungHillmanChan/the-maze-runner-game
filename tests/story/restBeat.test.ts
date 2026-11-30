import { expect, test } from 'vitest';
import { cellCenter } from '../../src/core/grid';
import type { StoryCtx, StoryCue, StoryInput } from '../../src/story/beat';
import { makeBeats } from '../../src/story/beats';
import { REST_ROW, restBeat } from '../../src/story/beats/rest';
import { newStory } from '../../src/story/state';
import { StoryRig } from './harness';

// Three nights out (stage 10, ending 18): the third dawn in a row greeted outside the base, as the feats count them.

const dawn: StoryInput = { kind: 'dawn', cycle: 7 };

function step(outRow: number, inBase: boolean, inputs: StoryInput[] = [dawn]): StoryCue[] {
  const c = { tp: { day: 8, phase: 'dawn', t: 0 }, dt: 0, story: { ...newStory(), outRow }, player: { inBase } } as unknown as StoryCtx;
  const cues: StoryCue[] = [];
  restBeat().step(c, inputs, cues);
  return cues;
}

test('a dawn greeted outside with three in a row is ending 18', () => {
  expect(REST_ROW).toBe(3);
  expect(step(3, false)).toEqual([{ kind: 'ending', n: 18 }]);
});

test('two or four in a row, a dawn in the base, or no dawn at all, is nothing', () => {
  expect(step(2, false)).toEqual([]);
  expect(step(4, false)).toEqual([]);
  expect(step(3, true)).toEqual([]);
  expect(step(3, false, [])).toEqual([]);
});

test("the rest beat steps after the feats, so it reads the dawn's own count", () => {
  const ids = makeBeats().map((b) => b.id);
  expect(ids.indexOf('deep.rest')).toBeGreaterThan(ids.indexOf('feats'));
});

test('three dawns greeted outside in a row give ending 18 on the third, and only then', () => {
  const r = new StoryRig(1);
  // A corner of the maze, far from every gate's line.
  const out = cellCenter(0);
  const endings: number[][] = [];
  for (let night = 1; night <= 4; night++) {
    r.at(out.x, out.z);
    // Each night's dawn in turn: the dawn phase ends its own day's cycle.
    const cues = r.jump({ day: night, phase: 'dawn', t: 0 }).cues;
    endings.push(cues.flatMap((c) => (c.kind === 'ending' ? [c.n] : [])));
    expect(r.story.outRow, `night ${night}`).toBe(night);
  }
  expect(endings).toEqual([[], [], [18], []]);
});

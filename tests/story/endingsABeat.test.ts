import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { cellCenter } from '../../src/core/grid';
import { rescuedFlag } from '../../src/people/husks';
import { livePeople, newPeople, setFlag } from '../../src/people/state';
import type { StoryCtx, StoryCue } from '../../src/story/beat';
import { CRASH_NEXT_ID, ENOUGH_AT, crashNextDue, endingsABeat } from '../../src/story/beats/endingsA';
import { appendEntry, entryAt, newDev, type DevSave } from '../../src/story/devlog';
import { S5 } from '../../src/story/script/s5';
import { S9_CLIMB } from '../../src/story/script/s9climb';
import { newStory } from '../../src/story/state';

// Beta stage 11: the Up endings' lines after their scenes: Not Responding's second at the next dusk, Bram's at the pile.

/** A dev whose last pass ended in the crash, now in the pass after it. */
function crashed(): DevSave {
  const dev = newDev();
  appendEntry(dev, entryAt(dev, { day: 2, phase: 'day', t: 300 }, 'crash', undefined, 'base', 50));
  dev.pass = 1;
  return dev;
}
const PILE = 200;

function ctx(o: { dev?: DevSave; phase?: TimePoint['phase']; bram?: boolean; pile?: number; near?: boolean } = {}): StoryCtx {
  const people = livePeople(newPeople()), story = newStory(), at = cellCenter(PILE);
  if (o.bram) setFlag(people, rescuedFlag('bram'), 1);
  if (o.pile) story.climb.stacks.push({ cell: PILE, n: o.pile });
  const off = o.near === false ? 30 : 2;
  return {
    dev: o.dev ?? newDev(), tp: { day: 1, phase: o.phase ?? 'day', t: 100 }, people, story,
    player: { x: at.x + off, z: at.z, yaw: 0 }, poses: [{ id: 'bram', x: at.x - 2, z: at.z, yaw: 0, onStage: true }],
  } as unknown as StoryCtx;
}
const run = (c: StoryCtx, beat = endingsABeat()): StoryCue[] => {
  const out: StoryCue[] = [];
  beat.step(c, [], out);
  return out;
};

describe("Not Responding's second line", () => {
  test('due in the pass after a crash, until this pass has said it', () => {
    expect(crashNextDue(crashed())).toBe(true);
    expect(crashNextDue(newDev())).toBe(false);
    const dev = crashed();
    appendEntry(dev, entryAt(dev, { day: 1, phase: 'dusk', t: 610 }, 'said', CRASH_NEXT_ID, 'b', 1));
    expect(crashNextDue(dev)).toBe(false);
    const later = crashed();
    later.pass = 2; // two passes on: no longer the crash's
    expect(crashNextDue(later)).toBe(false);
  });

  test('the dev says it at the next dusk, once, typed as the script has it', () => {
    const beat = endingsABeat(), dev = crashed();
    expect(run(ctx({ dev, phase: 'day' }), beat)).toEqual([]);
    expect(run(ctx({ dev, phase: 'dusk' }), beat)).toEqual([{ kind: 'say', who: 'dev', id: 'end.crash.1', text: S5.crash.lines[1]!.text }]);
    expect(S5.crash.lines[1]!.text).toBe('Oh, it was you. Why stack so much wood?');
    expect(run(ctx({ dev, phase: 'dusk' }), beat)).toEqual([]);
  });
});

describe("Bram's line at the pile", () => {
  test('rescued, both of you near a pile ten short of the crash or more: "…That\'s enough.", once', () => {
    const beat = endingsABeat();
    expect(run(ctx({ bram: true, pile: ENOUGH_AT - 1 }), beat)).toEqual([]);
    expect(run(ctx({ bram: false, pile: ENOUGH_AT }), beat)).toEqual([]);
    expect(run(ctx({ bram: true, pile: ENOUGH_AT, near: false }), beat)).toEqual([]);
    expect(run(ctx({ bram: true, pile: ENOUGH_AT }), beat)).toEqual([{ kind: 'say', who: 'bram', text: S9_CLIMB['bram.enough'] }]);
    expect(run(ctx({ bram: true, pile: ENOUGH_AT + 5 }), beat)).toEqual([]);
  });
});

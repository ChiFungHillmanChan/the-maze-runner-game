import { beforeEach, describe, expect, test } from 'vitest';
import { newRun } from '../../src/core/rules';
import { newPeople, setFlag, type PeopleSave } from '../../src/people/state';
import type { Beat, StoryCtx, StoryCue, StoryInput } from '../../src/story/beat';
import { makeFeatBeats, featToast, MEND_WORD } from '../../src/story/beats/feats';
import { F, mission } from '../../src/story/ids';
import { newStory } from '../../src/story/state';

interface Rig {
  ctx: StoryCtx;
  people: PeopleSave;
  beats: Beat[];
  /** One step with the given inputs; the cues it made. */
  step(inputs?: StoryInput[]): StoryCue[];
}

/** A context for the feat beat alone, on `day`, the player in the base. */
function rig(day = 10, setup: (p: PeopleSave) => void = () => undefined): Rig {
  const people = newPeople();
  setup(people);
  const ctx = {
    seed: 1, tp: { day, phase: 'day', t: 10 }, dt: 1, people, run: newRun(), story: newStory(),
    player: { x: 0, z: 0, yaw: 0, cell: 0, crouched: false, sprinting: false, hidden: false, inBase: true },
    seenBy: () => false,
  } as unknown as StoryCtx;
  const beats = makeFeatBeats();
  return {
    ctx, people, beats,
    step(inputs = []) {
      const cues: StoryCue[] = [];
      for (const b of beats) b.step(ctx, inputs, cues);
      return cues;
    },
  };
}

const toasts = (cues: StoryCue[]) => cues.filter((c) => c.kind === 'toast').map((c) => (c as { text: string }).text);
const says = (cues: StoryCue[]) => cues.filter((c) => c.kind === 'say');
const flags = (r: Rig) => r.people.story.flags;
const dawn: StoryInput = { kind: 'dawn', cycle: 10 };

test('in a beta run (the dev\'s log there) no feat is toasted and Rook keeps his old word (beta 15a)', () => {
  const r = rig(10, (p) => setFlag(p, F.pageDace, 1));
  (r.ctx as { dev?: unknown }).dev = { pass: 0, log: [], notes: [] };
  r.ctx.player.inBase = false;
  r.step();
  for (const id of Object.keys(r.people.trust)) r.people.trust[id as keyof typeof r.people.trust] = 0;
  setFlag(r.people, F.pageWren, 1);
  const cues = [...r.step([dawn]), ...r.step([{ kind: 'test', e: { kind: 'pass', seconds: 10 } }])];
  expect(toasts(cues)).toEqual([]);
  expect(says(cues)).toEqual([]);
  expect(flags(r)[mission('allnight')]).toBeUndefined();
});

test('featToast names the hidden mission', () => {
  expect(featToast('Quick feet')).toBe('Hidden mission: Quick feet');
});

describe('the nights out and Out all night', () => {
  let r: Rig;
  beforeEach(() => { r = rig(); r.step(); });

  test('a dawn outside counts one, does the mission on that day, and toasts it once', () => {
    r.ctx.player.inBase = false;
    const first = r.step([dawn]);
    expect(r.ctx.story.outRow).toBe(1);
    expect(flags(r)[mission('allnight')]).toBe(10);
    expect(first).toContainEqual({ kind: 'toast', text: 'Hidden mission: Out all night' });
    r.ctx.tp.day = 11;
    const second = r.step([dawn]);
    expect(r.ctx.story.outRow).toBe(2);
    expect(toasts(second)).toEqual([]);
    expect(flags(r)[mission('allnight')]).toBe(10);
  });

  test('a dawn in the base clears the count', () => {
    r.ctx.player.inBase = false;
    r.step([dawn]);
    r.step([dawn]);
    r.ctx.player.inBase = true;
    r.step([dawn]);
    expect(r.ctx.story.outRow).toBe(0);
  });

  test('the count moves only on a dawn', () => {
    r.ctx.player.inBase = false;
    r.step();
    r.step();
    expect(r.ctx.story.outRow).toBe(0);
  });

  test('the count stops at the cap', () => {
    r.ctx.player.inBase = false;
    r.ctx.story.outRow = 99;
    r.step([dawn]);
    expect(r.ctx.story.outRow).toBe(99);
  });
});

describe('Quick feet', () => {
  test('a pass at 20 seconds does it', () => {
    const r = rig();
    const cues = r.step([{ kind: 'test', e: { kind: 'pass', seconds: 20 } }]);
    expect(flags(r)[mission('quickfeet')]).toBe(10);
    expect(toasts(cues)).toEqual(['Hidden mission: Quick feet']);
  });

  test('a pass at 25 seconds does not', () => {
    const r = rig();
    r.step([{ kind: 'test', e: { kind: 'pass', seconds: 25 } }]);
    expect(flags(r)).not.toHaveProperty(mission('quickfeet'));
  });
});

describe('Never seen', () => {
  test('pages already held on the first step earn nothing', () => {
    const r = rig(20, (p) => { setFlag(p, F.pageDace, 15); setFlag(p, F.pageWren, 16); });
    r.step();
    r.step();
    expect(flags(r)).not.toHaveProperty(mission('unseen'));
  });

  test('the second page taken between two steps does it', () => {
    const r = rig(20, (p) => { setFlag(p, F.pageDace, 15); });
    r.step();
    setFlag(r.people, F.pageWren, 20);
    const cues = r.step();
    expect(flags(r)[mission('unseen')]).toBe(20);
    expect(toasts(cues)).toEqual(['Hidden mission: Never seen']);
  });

  test('a page held by confronting counts', () => {
    const r = rig(20, (p) => { setFlag(p, F.confrontDace, 15); });
    r.step();
    setFlag(r.people, F.confrontWren, 20);
    r.step();
    expect(flags(r)[mission('unseen')]).toBe(20);
  });

  test('once caught listening, never', () => {
    const r = rig(20, (p) => { setFlag(p, F.pageDace, 15); setFlag(p, 'spied.wren', 12); });
    r.step();
    setFlag(r.people, F.pageWren, 20);
    r.step();
    expect(flags(r)).not.toHaveProperty(mission('unseen'));
  });
});

describe('Early out', () => {
  test('the exit door reached on day 30 does it', () => {
    const r = rig(30);
    r.step();
    setFlag(r.people, mission('exit'), 30);
    const cues = r.step();
    expect(flags(r)[mission('earlyout')]).toBe(30);
    expect(toasts(cues)).toEqual(['Hidden mission: Early out']);
  });

  test('on day 31 it does not', () => {
    const r = rig(31);
    r.step();
    setFlag(r.people, mission('exit'), 31);
    r.step();
    expect(flags(r)).not.toHaveProperty(mission('earlyout'));
  });

  test('a run that starts with the door reached earns nothing', () => {
    const r = rig(12, (p) => { setFlag(p, mission('exit'), 12); });
    r.step();
    r.step();
    expect(flags(r)).not.toHaveProperty(mission('earlyout'));
  });
});

describe("Rook's word", () => {
  const meet = (p: PeopleSave) => {
    for (const id of ['rook', 'bram', 'kit'] as const) setFlag(p, `met.${id}`, 1);
  };

  test('said once the step trust turns low, and again after it recovers and falls', () => {
    const r = rig(10, meet);
    r.step();
    r.people.trust.rook = r.people.trust.bram = r.people.trust.kit = 5;
    expect(says(r.step())).toEqual([{ kind: 'say', who: 'rook', text: MEND_WORD }]);
    expect(says(r.step())).toEqual([]);
    r.people.trust.rook = r.people.trust.bram = r.people.trust.kit = 20;
    expect(says(r.step())).toEqual([]);
    r.people.trust.rook = r.people.trust.bram = r.people.trust.kit = 5;
    expect(says(r.step())).toEqual([{ kind: 'say', who: 'rook', text: MEND_WORD }]);
  });

  test('trust already low on the first step says nothing', () => {
    const r = rig(10, (p) => { meet(p); p.trust.rook = p.trust.bram = p.trust.kit = 5; });
    expect(says(r.step())).toEqual([]);
    expect(says(r.step())).toEqual([]);
  });

  test('the word never says runner, cage or keeper', () => {
    expect(MEND_WORD).not.toMatch(/runner|cage|keeper/i);
  });
});

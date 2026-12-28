import { describe, expect, test } from 'vitest';
import type { NpcId } from '../../src/people/cast';
import { SCRIPTS } from '../../src/people/lines';
import { HOME, homeScript } from '../../src/people/lines/home';
import { newPeople } from '../../src/people/state';
import { checkScript, chooseReply, openTalk, type Script, type TalkCtx, type TalkView } from '../../src/people/talk';
import { S10 } from '../../src/story/script/s10';

// The first talk with somebody called by name and brought home (blind play, round 7: Fen met her rescuer as a stranger).

const FOUR = ['ivo', 'cass', 'oren', 'fen'] as const satisfies readonly NpcId[];
const ctx = (npc: NpcId, o: Partial<TalkCtx> = {}): TalkCtx => ({
  npc, trust: 0, day: 4, act: 1, phase: 'day', flags: { [`rescued.${npc}`]: 3 }, carrying: null, meeting: false, dutyToday: false,
  name: null, rescue: 'none', stores: newPeople().stores, ...o,
});
const open = (s: Script, o: Partial<TalkCtx> = {}): TalkView => {
  const t = openTalk(s, ctx(s.npc, o));
  if (t?.kind !== 'talk') throw new Error(`${s.npc}: no talk`);
  return t.view;
};

describe('somebody brought home by the lift', () => {
  for (const id of FOUR) {
    const s = HOME[id]!;
    test(`${id}: a sound script`, { timeout: 15_000 }, () => {
      expect(checkScript(s)).toEqual([]);
    });

    test(`${id}: remembers your voice first, on any day, and either answer ends in the first meeting's own`, () => {
      expect(homeScript(id, {})).toBeNull();
      expect(homeScript(id, { [`rescued.${id}`]: 3 })).toBe(s);
      for (const day of [3, 4, 5, 6]) expect(open(s, { day }).node).toBe('home');
      const first = open(s);
      expect(first.lines).toHaveLength(2);
      expect(first.replies).toHaveLength(2);
      for (const r of first.replies) {
        const { view, effects } = chooseReply(s, first, r.index, ctx(id));
        expect(effects).toEqual([]);
        expect(view!.lines).toHaveLength(3);
        expect(view!.replies.map((x) => x.text)).toEqual(SCRIPTS[id].nodes.intro.replies.map((x) => x.text));
        for (const x of view!.replies) expect(chooseReply(s, view!, x.index, ctx(id)).effects).toContainEqual({ flag: `met.${id}` });
      }
    });

    test(`${id}: once met, the script is the one everybody has`, () => {
      const met = { flags: { [`rescued.${id}`]: 3, [`met.${id}`]: 4 }, day: 5 };
      expect(open(s, met)).toEqual(open(SCRIPTS[id], met));
    });

    test(`${id}: what you say it was is what their Husk says`, () => {
      expect(s.nodes.home.replies[0].text).toContain(S10[id].old[0].replace('…', ''));
    });
  }

  test('nobody else has one: they were here all along, or are not among those the first name can be', () => {
    expect(homeScript('rook', { 'rescued.rook': 3 })).toBeNull();
    expect(Object.keys(HOME).sort()).toEqual([...FOUR].sort());
  });
});

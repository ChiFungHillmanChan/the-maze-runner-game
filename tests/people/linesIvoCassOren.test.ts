import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { NpcId } from '../../src/people/cast';
import { SCRIPTS } from '../../src/people/lines';
import { newPeople } from '../../src/people/state';
import { LATE_MEETING_DAY, TALK_LIMITS, checkScript, holds, offers, openTalk, type Script, type TalkCtx } from '../../src/people/talk';
import { TALK_SETS } from '../../src/story/ids';

// Task 28: the writing for Ivo, Cass and Oren: their story's later steps, the greeting by name, the rescue and what each
// of them makes of it, and their evenings in the later acts.

const THREE = ['ivo', 'cass', 'oren'] as const satisfies readonly NpcId[];
const ctx = (npc: NpcId, o: Partial<TalkCtx> = {}): TalkCtx => ({
  npc, trust: 60, day: 20, act: 2, phase: 'day', flags: { [`met.${npc}`]: 1 }, carrying: null, meeting: false, dutyToday: false,
  name: null, rescue: 'none', stores: newPeople().stores, ...o,
});
/** Flags set `ago` days before day 20, on top of having met the person. */
const flagsOf = (npc: NpcId, set: Record<string, number>): Record<string, number> => ({ [`met.${npc}`]: 1, ...Object.fromEntries(Object.entries(set).map(([f, ago]) => [f, 20 - ago])) });
const node = (s: Script, o: Partial<TalkCtx>): string => {
  const t = openTalk(s, ctx(s.npc, o));
  if (t?.kind !== 'talk') throw new Error(`${s.npc}: no talk`);
  return t.view.node;
};
const lines = (s: Script, o: Partial<TalkCtx>): string[] => {
  const t = openTalk(s, ctx(s.npc, o));
  if (t?.kind !== 'talk') throw new Error(`${s.npc}: no talk`);
  return t.view.lines;
};
/** Everything a script can say. */
const said = (s: Script): string[] => [
  ...Object.values(s.nodes).flatMap((n) => [...n.lines, ...n.replies.map((r) => r.text)]),
  ...s.everyday.map((l) => l.text),
];

describe('every script passes checkScript', () => {
  for (const id of THREE) {
    test(id, { timeout: 15_000 }, () => {
      expect(checkScript(SCRIPTS[id])).toEqual([]);
    });
  }
});

describe('each TALK_SETS entry is offered under its beat context', () => {
  test("Ivo's help and leave come once he is found and not yet helped", () => {
    const ivo = SCRIPTS.ivo;
    const sets = TALK_SETS.ivo ?? [];
    expect(sets.map(String)).toEqual(['ivo.help', 'ivo.leave']);
    for (const phase of ['day', 'dusk'] as const) {
      for (const trust of [10, 60, 90]) {
        for (const set of sets) {
          const want = typeof set === 'string' ? { flag: set } : set;
          expect(offers(ivo, ctx('ivo', { trust, phase, flags: flagsOf('ivo', { 'rescue.found': 0 }) }), want), `${phase} ${trust} ${String(set)}`).not.toBeNull();
        }
      }
    }
  });

  test('having chosen to leave, he can still be helped; once helped, the choice is gone', () => {
    const ivo = SCRIPTS.ivo;
    const found = { 'rescue.found': 0 };
    expect(offers(ivo, ctx('ivo', { flags: flagsOf('ivo', { ...found, 'ivo.leave': 0 }) }), { flag: 'ivo.help' })).not.toBeNull();
    expect(offers(ivo, ctx('ivo', { flags: flagsOf('ivo', { ...found, 'ivo.help': 0 }) }), { flag: 'ivo.leave' })).toBeNull();
    // Before he is found, nothing in his talk is a choice.
    expect(offers(ivo, ctx('ivo'), { flag: 'ivo.help' })).toBeNull();
    expect(offers(ivo, ctx('ivo'), { flag: 'ivo.leave' })).toBeNull();
  });

  test('nothing but the rescue sets the rescue flags', () => {
    for (const id of ['cass', 'oren'] as const) {
      for (const f of ['ivo.help', 'ivo.leave', 'rescue.found']) {
        expect(offers(SCRIPTS[id], ctx(id, { flags: flagsOf(id, { 'rescue.found': 0 }) }), { flag: f })).toBeNull();
      }
    }
  });
});

describe('no line over TALK_LIMITS.line', () => {
  test('every line, said with the longest name, and every reply', () => {
    const name = 'N'.repeat(CONFIG.NAME.max);
    for (const id of THREE) {
      const s = SCRIPTS[id];
      for (const n of Object.values(s.nodes)) {
        for (const l of n.lines) expect(l.replaceAll('{name}', name).length, `${id}: ${l}`).toBeLessThanOrEqual(TALK_LIMITS.line);
        for (const r of n.replies) expect(r.text.replaceAll('{name}', name).length, `${id}: ${r.text}`).toBeLessThanOrEqual(TALK_LIMITS.reply);
      }
      for (const l of s.everyday) expect(l.text.length, `${id}: ${l.text}`).toBeLessThanOrEqual(TALK_LIMITS.line);
    }
  });
});

describe('the story runs three or four steps', () => {
  /** Where each later step is offered, by the flags it follows. */
  const rig: Record<(typeof THREE)[number], { trust: number; extra: Record<string, number>; act?: number }[]> = {
    ivo: [{ trust: 60, extra: {} }, { trust: 60, extra: {} }, { trust: 60, extra: { 'rescue.home': 5 } }],
    cass: [{ trust: 60, extra: {} }, { trust: 60, extra: {}, act: 2 }, { trust: 60, extra: {} }],
    oren: [{ trust: 60, extra: {} }, { trust: 90, extra: {} }, { trust: 90, extra: {} }],
  };

  for (const id of THREE) {
    test(`${id}: steps 2, 3 and 4 each follow the one before, and each reply marks the step and its trust`, () => {
      const s = SCRIPTS[id];
      expect(s.storyTopics.map((t) => t.step)).toEqual([2, 3, 4]);
      for (const step of [2, 3, 4]) {
        const flag = `story.${id}.${step}`;
        const r = rig[id][step - 2];
        const prior = Object.fromEntries(Array.from({ length: step - 1 }, (_, i) => [`story.${id}.${i + 1}`, 3]));
        const c = ctx(id, { trust: r.trust, act: r.act ?? 2, flags: flagsOf(id, { ...prior, ...r.extra }) });
        const path = offers(s, c, { flag });
        expect(path, `${id} step ${step}`).not.toBeNull();
        // The last reply of the path is the step's own, and it carries the trust; its sibling does too.
        let at = node(s, { trust: r.trust, act: r.act ?? 2, flags: c.flags });
        let n = s.nodes[at];
        for (const i of path!.slice(0, -1)) {
          at = n.replies[i].next;
          n = s.nodes[at];
        }
        const marks = n.replies.filter((x) => x.effects?.some((e) => 'flag' in e && e.flag === flag));
        expect(marks, `${id} step ${step}`).toHaveLength(2);
        for (const m of marks) expect(m.effects).toContainEqual({ trust: 'storyStep' });
        expect(n.lines.length, `${id} step ${step}`).toBeGreaterThanOrEqual(2);
        // Not before him warm enough to tell it.
        expect(offers(s, { ...c, trust: 10 }, { flag }), `${id} step ${step} at trust 10`).toBeNull();
      }
    });
  }

  test("Cass teaches the rhythm only once you run, and Oren's race waits for his trust unless you were fast", () => {
    const cass = SCRIPTS.cass;
    const prior = { 'story.cass.1': 4, 'story.cass.2': 3 };
    expect(offers(cass, ctx('cass', { act: 1, flags: flagsOf('cass', prior) }), { flag: 'story.cass.3' })).toBeNull();
    expect(offers(cass, ctx('cass', { act: 2, flags: flagsOf('cass', prior) }), { flag: 'story.cass.3' })).not.toBeNull();
    const oren = SCRIPTS.oren;
    const two = { 'story.oren.1': 4, 'story.oren.2': 3 };
    expect(offers(oren, ctx('oren', { trust: 60, flags: flagsOf('oren', two) }), { flag: 'story.oren.3' })).toBeNull();
    expect(offers(oren, ctx('oren', { trust: 60, flags: flagsOf('oren', { ...two, 'test.fast': 10 }) }), { flag: 'story.oren.3' })).not.toBeNull();
  });

  test("Ivo's last step is told by what the rescue was", () => {
    const ivo = SCRIPTS.ivo;
    const done = { 'story.ivo.1': 5, 'story.ivo.2': 4, 'story.ivo.3': 3, 'rescue.home': 3 };
    expect(node(ivo, { flags: flagsOf('ivo', done) })).toBe('askPlace');
    expect(node(ivo, { flags: flagsOf('ivo', { ...done, 'rescue.alone': 3 }) })).toBe('askPlaceAlone');
    // No step 4 before the rescue.
    expect(offers(ivo, ctx('ivo', { flags: flagsOf('ivo', { 'story.ivo.1': 5, 'story.ivo.2': 4, 'story.ivo.3': 3 }) }), { flag: 'story.ivo.4' })).toBeNull();
  });
});

describe('the greeting by name', () => {
  const marked: Record<(typeof THREE)[number], string> = { ivo: 'story.ivo.0', cass: 'story.cass.0', oren: 'story.oren.0' };

  for (const id of THREE) {
    test(`${id} greets you once, by name, in the days after you give it`, () => {
      const s = SCRIPTS[id];
      const named = flagsOf(id, { name: 1 });
      const t = openTalk(s, ctx(id, { name: 'Robin', trust: 30, flags: named }));
      expect(t?.kind === 'talk' && t.view.lines.join(' ')).toContain('Robin');
      // Said once: marked, it does not come back.
      expect(node(s, { name: 'Robin', trust: 30, flags: { ...named, [marked[id]]: 19 } })).not.toMatch(/^greet/);
      // And not once the greeting days are over.
      expect(node(s, { name: 'Robin', trust: 30, flags: flagsOf(id, { name: CONFIG.STORY.greetDays + 1 }) })).not.toMatch(/^greet/);
      // Without a name it never comes.
      expect(node(s, { trust: 30 })).not.toMatch(/^greet/);
    });
  }
});

describe('Ivo and the rescue', () => {
  const ivo = SCRIPTS.ivo;
  const pinned = { 'rescue.found': 0 };

  test('found, he puts the choice and does not ask you to leave him a second time', () => {
    expect(node(ivo, { flags: flagsOf('ivo', pinned) })).toBe('pinned');
    expect(node(ivo, { flags: flagsOf('ivo', { ...pinned, 'ivo.leave': 0 }) })).toBe('stillPinned');
    expect(node(ivo, { flags: flagsOf('ivo', { ...pinned, 'ivo.help': 0 }) })).toBe('onTheWay');
  });

  test('home, he thanks you, tells the schedule secret, and a day later goes back to his usual talk', () => {
    const homeToday = flagsOf('ivo', { ...pinned, 'ivo.help': 0, 'rescue.home': 0 });
    expect(node(ivo, { flags: homeToday })).toBe('homeSecret');
    expect(lines(ivo, { flags: homeToday }).join(' ')).toMatch(/rota/i);
    const later = flagsOf('ivo', { ...pinned, 'ivo.help': 4, 'rescue.home': 4 });
    expect(node(ivo, { flags: later })).not.toBe('homeSecret');
  });

  test('home alone (two dawns in the cache), he is warm about the cache and says nothing of a rota', () => {
    const alone = flagsOf('ivo', { ...pinned, 'ivo.help': 0, 'rescue.home': 0, 'rescue.alone': 0 });
    expect(node(ivo, { flags: alone })).toBe('cameAlone');
    const text = lines(ivo, { flags: alone }).join(' ');
    expect(text).not.toMatch(/rota|you brought me|brought me home/i);
    expect(text).toMatch(/cache/i);
  });

  test('found before you ever met him, the first talk is under the stone: the same choice, and it meets him', () => {
    const { 'met.ivo': _met, ...unmet } = flagsOf('ivo', pinned);
    expect(node(ivo, { flags: unmet })).toBe('underStone');
    expect(lines(ivo, { flags: unmet }).join(' ')).toMatch(/never did get round to saying hello/);
    for (const set of TALK_SETS.ivo ?? []) {
      const want = typeof set === 'string' ? { flag: set } : set;
      expect(offers(ivo, ctx('ivo', { flags: unmet }), want), String(set)).not.toBeNull();
    }
    for (const r of ivo.nodes.underStone.replies) {
      expect(r.effects, r.text).toEqual(expect.arrayContaining([{ flag: 'met.ivo' }, { trust: 'intro' }]));
    }
    // Met there, he is pinned as for anyone: the choice put again, or once more after a choice to leave.
    expect(node(ivo, { flags: { ...unmet, 'met.ivo': 20 } })).toBe('pinned');
    expect(node(ivo, { flags: { ...unmet, 'met.ivo': 20, 'ivo.leave': 20 } })).toBe('stillPinned');
    // Helped, it no longer holds (`noFlags`), and before he is found it never does.
    expect(node(ivo, { flags: { ...unmet, 'ivo.help': 20 } })).not.toBe('underStone');
    expect(node(ivo, { flags: {} })).toBe('lateIntro');
    expect(node(ivo, { flags: {}, day: LATE_MEETING_DAY - 1, act: 1 })).toBe('intro');
  });

  test('`noFlags` holds while none of its flags is set', () => {
    const at = (flags: Record<string, number>) => ctx('ivo', { flags });
    expect(holds({ noFlags: ['a', 'b'] }, at({}))).toBe(true);
    expect(holds({ noFlags: ['a', 'b'] }, at({ c: 1 }))).toBe(true);
    expect(holds({ noFlags: ['a', 'b'] }, at({ b: 1 }))).toBe(false);
    expect(holds({ noFlags: [] }, at({ b: 1 }))).toBe(true);
  });

  test("before anyone is missing, nothing he says is about the cache, a stone or a rota", () => {
    for (const phase of ['day', 'dusk'] as const) {
      for (const act of [1, 2, 3, 4]) {
        for (const trust of [0, 30, 60, 90]) {
          const l = lines(ivo, { phase, act, trust, flags: flagsOf('ivo', { 'story.ivo.1': 5 }) }).join(' ');
          expect(l, `${phase} ${act} ${trust}`).not.toMatch(/cache|slab|stone|rota|missing|rescue/i);
        }
      }
    }
  });
});

describe('Cass and Oren and the rescue', () => {
  test('Cass is warm for an Ivo brought in, quieter for one who came back alone, and cold for one left', () => {
    const cass = SCRIPTS.cass;
    expect(node(cass, { flags: flagsOf('cass', { 'rescue.home': 0 }) })).toBe('brought');
    expect(node(cass, { flags: flagsOf('cass', { 'rescue.home': 0, 'rescue.alone': 0 }) })).toBe('cameAlone');
    expect(node(cass, { flags: flagsOf('cass', { 'rescue.left': 0 }) })).toBe('left');
    // It fades: a few days on, she is back to her own talk.
    expect(node(cass, { flags: flagsOf('cass', { 'rescue.left': 4 }) })).not.toBe('left');
    expect(node(cass, { flags: flagsOf('cass', { 'rescue.home': 3 }) })).not.toBe('brought');
    expect(lines(cass, { flags: flagsOf('cass', { 'rescue.home': 0, 'rescue.alone': 0 }) }).join(' ')).not.toMatch(/you went back for him/i);
  });

  test('Oren has a hard word for the player who left Ivo, and only for a few days', () => {
    const oren = SCRIPTS.oren;
    expect(node(oren, { flags: flagsOf('oren', { 'rescue.left': 0 }) })).toBe('left');
    expect(node(oren, { flags: flagsOf('oren', { 'rescue.left': 5 }) })).not.toBe('left');
  });

  test('Oren comes round after a fast pass, and is as sore as before without one', () => {
    const oren = SCRIPTS.oren;
    const base = { trust: 10, day: 20 };
    const sore = lines(oren, { ...base, flags: flagsOf('oren', {}) });
    const round = lines(oren, { ...base, flags: flagsOf('oren', { 'test.fast': 9 }) });
    expect(round).not.toEqual(sore);
    expect(round.join(' ')).toMatch(/time/i);
    expect(node(oren, { ...base, flags: flagsOf('oren', { 'test.fast': 9 }) })).toBe('soreFast');
    // The days of his greeting for your name, and the pass is how you got it: he says so there.
    expect(node(oren, { ...base, name: 'Robin', flags: flagsOf('oren', { 'test.fast': 1, name: 1 }) })).toBe('greetFast');
    expect(node(oren, { ...base, name: 'Robin', flags: flagsOf('oren', { name: 1 }) })).toBe('greet');
  });
});

describe("Oren's first answer about being fast", () => {
  test('the intro reply still leads to his times, and the time-of-yours talk is only for a fast pass', () => {
    const oren = SCRIPTS.oren;
    const intro = oren.nodes[oren.openers.find((o) => JSON.stringify(o.when) === JSON.stringify({ notFlag: 'met.oren' }))!.node];
    const reply = intro.replies.find((r) => r.text === 'What makes you one of the fast ones?')!;
    expect(oren.nodes[reply.next].lines).toEqual(["My times. I keep them. Nobody here's beaten them, and nobody's going to."]);
    // His words about your time are reached only once `test.fast` is set (soreFast and greetFast), by any path.
    const mentionsPass = (text: string): boolean => /\byour time\b|time of yours/i.test(text);
    const reachable = (flags: Record<string, number>, extra: Partial<TalkCtx> = {}): string[] => {
      const t = openTalk(oren, ctx('oren', { trust: 10, ...extra, flags }));
      return t?.kind === 'talk' ? t.view.lines : [];
    };
    expect(reachable({}).some(mentionsPass)).toBe(false);
    expect(reachable({ 'met.oren': 1 }).some(mentionsPass)).toBe(false);
    expect(reachable({ 'met.oren': 1, 'test.fast': 12 }).some(mentionsPass)).toBe(true);
    for (const [id, n] of Object.entries(oren.nodes)) {
      if (id === 'soreFast' || id === 'greetFast') continue;
      expect(n.lines.some(mentionsPass), id).toBe(false);
    }
  });
});

describe('the acts', () => {
  test('each has its own evening at the fire, and the first act keeps the old one', () => {
    for (const id of THREE) {
      const s = SCRIPTS[id];
      const evenings = [1, 2, 3, 4].map((act) => node(s, { act, phase: 'dusk', day: 30 }));
      expect(new Set(evenings).size, id).toBe(4);
      expect(evenings[0], id).toBe('evening');
    }
  });

  test('by day, each act after the first leads with two lines of its own, and the first act hears the day bands', () => {
    const lead = (s: Script, act: number, day: number): string => lines(s, { act, day, trust: 10 })[0];
    for (const id of THREE) {
      const s = SCRIPTS[id];
      const heard = (act: number) => new Set(Array.from({ length: 6 }, (_, i) => lead(s, act, 30 + i)));
      const own = (act: number) => s.everyday.filter((l) => JSON.stringify(l.when) === JSON.stringify({ act: [act] })).map((l) => l.text);
      for (const act of [2, 3, 4]) {
        expect(own(act), `${id}: act ${act}`).toHaveLength(2);
        expect([...heard(act)].sort(), `${id}: act ${act}`).toEqual([...own(act)].sort());
      }
      const bands = s.everyday.filter((l) => Object.keys(l.when ?? {}).length === 1 && l.when?.days).map((l) => l.text);
      expect([...heard(1)].every((l) => bands.includes(l)), `${id}: act 1`).toBe(true);
    }
  });
});

describe('the copy', () => {
  test('no ivy, no film names, nothing about the whisperers, the pages or the sealed zone', () => {
    for (const id of THREE) {
      for (const text of said(SCRIPTS[id])) {
        expect(text, `${id}: ${text}`).not.toMatch(/\bivy\b|\bvines?\b|\bglades?\b|\bgrievers?\b|\bwhisper|\bpages?\b|\bsealed\b|\bgrief\b/i);
      }
    }
  });
});

describe('the follow-up lane (Task 27-31b)', () => {
  const ivo = SCRIPTS.ivo, cass = SCRIPTS.cass;
  const whenOf = (s: Script, node: string) => s.openers.find((o) => o.node === node)!.when;

  test("Ivo's steps 2 and 3 speak of running, so they wait for you to be a runner", () => {
    const steps: [Record<string, number>, string][] = [
      [{ 'story.ivo.0': 9, 'story.ivo.1': 9 }, 'askFirst'],
      [{ 'story.ivo.0': 9, 'story.ivo.1': 9, 'story.ivo.2': 5 }, 'askNamed'],
    ];
    for (const [told, ask] of steps) {
      const flags = flagsOf('ivo', told);
      expect(node(ivo, { act: 1, trust: 90, flags }), `${ask} in act 1`).not.toBe(ask);
      for (const act of [2, 3, 4]) expect(node(ivo, { act, trust: 90, phase: 'day', flags }), `${ask} in act ${act}`).toBe(ask);
    }
  });

  test('the warm lines for an Ivo brought in hold off one who came back alone by their own gate, not by order', () => {
    const alone = ctx('ivo', { flags: flagsOf('ivo', { 'rescue.found': 0, 'ivo.help': 0, 'rescue.home': 0, 'rescue.alone': 0, 'story.ivo.3': 6 }) });
    expect(holds(whenOf(ivo, 'homeSecret'), alone)).toBe(false);
    expect(holds(whenOf(ivo, 'askPlace'), alone)).toBe(false);
    expect(holds(whenOf(cass, 'brought'), { ...alone, npc: 'cass', flags: { ...alone.flags, 'met.cass': 1 } })).toBe(false);
    const home = { ...alone, flags: Object.fromEntries(Object.entries(alone.flags).filter(([f]) => f !== 'rescue.alone')) };
    expect(holds(whenOf(ivo, 'homeSecret'), home)).toBe(true);
    expect(holds(whenOf(cass, 'brought'), { ...home, npc: 'cass' })).toBe(true);
  });

  test('Cass has a word for an Ivo lost in the night: that he was found, for two days, and nothing she cannot know', () => {
    for (const ago of [0, 1, 2]) expect(node(cass, { flags: flagsOf('cass', { 'rescue.found': ago + 1, 'rescue.lost': ago }) }), `${ago}`).toBe('lost');
    expect(node(cass, { flags: flagsOf('cass', { 'rescue.found': 4, 'rescue.lost': 3 }) })).not.toBe('lost');
    // Lost from the cache, he may have died with you asleep at home: nothing about where you were that night.
    expect(lines(cass, { flags: flagsOf('cass', { 'rescue.lost': 0 }) }).join(' ')).not.toMatch(/stayed out|all night|came in|carried/i);
    expect(lines(cass, { flags: flagsOf('cass', { 'rescue.lost': 0 }) }).join(' ')).toMatch(/found him/);
  });

  test('the secret is told once: either reply has heard it, and the same day he is on to his usual talk', () => {
    const homeToday = flagsOf('ivo', { 'rescue.found': 0, 'ivo.help': 0, 'rescue.home': 0 });
    const t = openTalk(ivo, ctx('ivo', { flags: homeToday }));
    if (t?.kind !== 'talk') throw new Error('no talk');
    expect(t.view.node).toBe('homeSecret');
    for (const r of ivo.nodes.homeSecret.replies) expect(r.effects, r.text).toContainEqual({ flag: 'ivo.secret' });
    expect(node(ivo, { flags: { ...homeToday, 'ivo.secret': 20 } })).not.toBe('homeSecret');
  });

  test("Oren's Act 2 word after a pass never says it wasn't fast: a fast pass hears him say it was", () => {
    const oren = SCRIPTS.oren;
    for (const day of [10, 11, 12, 13]) {
      const said = lines(oren, { act: 2, day, trust: 0, flags: flagsOf('oren', { 'test.fast': 4 }) }).join(' ');
      expect(said, `day ${day}`).not.toMatch(/isn't fast|not fast/i);
    }
  });
});

describe('the final review (lane W): the rescue, true on every path (B1 Important 1 to 6)', () => {
  const cass = SCRIPTS.cass, ivo = SCRIPTS.ivo;
  /** Every reply on show at the talk `o` opens, each with the lines of the node it leads to. */
  const repliesOf = (s: Script, o: Partial<TalkCtx>) => {
    const t = openTalk(s, ctx(s.npc, o));
    if (t?.kind !== 'talk') throw new Error(`${s.npc}: no talk`);
    return t.view.replies.map((r) => {
      const next = s.nodes[t.view.node].replies[r.index].next;
      return { text: r.text, next, lines: next === 'end' ? [] : s.nodes[next].lines };
    });
  };

  test("Ivo's word for Cass can be passed on: when he asked you to tell her, her talk after a left or a lost Ivo lets you", () => {
    // He asks it only as you go: the reply that leaves him.
    expect(ivo.nodes.leaving.lines.join(' ')).toMatch(/Tell Cass I took the Grumbler too wide/);
    for (const [outcome, set] of [['left', { 'rescue.found': 0, 'ivo.leave': 0, 'rescue.left': 0 }], ['lost', { 'rescue.found': 1, 'ivo.leave': 1, 'rescue.lost': 0 }]] as const) {
      const told = repliesOf(cass, { flags: flagsOf('cass', set) }).filter((r) => r.lines.join(' ').match(/Grumbler/));
      expect(told, outcome).toHaveLength(1);
      expect(told[0].text, outcome).toMatch(/Ivo/);
      // Without his asking, nothing to pass on.
      const { 'ivo.leave': _asked, ...unasked } = set;
      expect(repliesOf(cass, { flags: flagsOf('cass', unasked) }).some((r) => /Grumbler/.test(r.lines.join(' '))), `${outcome}, never asked`).toBe(false);
    }
  });
});

describe('the final review (lane W): the minor lines (B1 Minor 1 to 9)', () => {
  const cass = SCRIPTS.cass, ivo = SCRIPTS.ivo, oren = SCRIPTS.oren;
  test('Act 4 is true on both sides of the council: Oren waits for Rook to ask only until he has, and nobody says nothing is decided', () => {
    const dusk = (flags: Record<string, number>) => lines(oren, { act: 4, phase: 'dusk', day: 41, flags: flagsOf('oren', flags) }).join(' ');
    expect(dusk({})).toMatch(/about to ask/);
    expect(dusk({ 'rook.council': 0 })).not.toMatch(/about to ask/);
    const act4 = [...ivo.everyday, ...cass.everyday].filter((l) => l.when?.act?.includes(4)).map((l) => l.text);
    expect(act4.join('\n')).not.toMatch(/nobody will tell me|Whatever's decided/i);
    expect([...cass.nodes.duskFour.lines, ...ivo.nodes.duskFour.lines].join(' ')).not.toMatch(/Whatever Rook decides/i);
  });

  test("Oren's grudge at his lowest trust is true for a newcomer who never took Rook's walk round", () => {
    expect(oren.nodes.wary.lines.join(' ')).not.toMatch(/\btour\b|walk(ed)? you round/i);
  });
});

describe("the final review (lane W): the rescue's hint", () => {
  const cass = SCRIPTS.cass;
  test("Cass, in Act 2, tells a runner that staying out late on their own run finds what the day missed, and names nobody", () => {
    const act2 = cass.everyday.filter((l) => JSON.stringify(l.when) === JSON.stringify({ act: [2] })).map((l) => l.text);
    const hint = act2.filter((l) => /\blate\b/i.test(l) && /\bown run\b/i.test(l));
    expect(hint).toHaveLength(1);
    expect(hint[0]).not.toMatch(/\b(Ivo|Mara|Oren|missing|lost|doesn't come back|won't come back|didn't come back)\b/i);
  });
});

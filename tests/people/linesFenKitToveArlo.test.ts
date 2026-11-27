import { describe, expect, test } from 'vitest';
import type { NpcId } from '../../src/people/cast';
import { SCRIPTS } from '../../src/people/lines';
import { newPeople } from '../../src/people/state';
import { checkScript, offers, openTalk, TALK_LIMITS, type Cond, type Script, type TalkCtx } from '../../src/people/talk';
import { CONFIG } from '../../src/config';
import { F, TALK_SETS } from '../../src/story/ids';
import { actFor } from '../../src/story/missions';
import { npcDef } from '../../src/people/cast';

// The writing for Fen, Kit, Tove and Arlo (Phase 4, Task 31): their personal stories, the act lines, the greeting by
// name, the reactions to the rescue and what the story's beats ask their talks to offer.

const GROUP: readonly NpcId[] = ['fen', 'kit', 'tove', 'arlo'];
const ctx = (npc: NpcId, o: Partial<TalkCtx> = {}): TalkCtx => ({
  npc, trust: 90, day: 40, act: 3, phase: 'day', flags: {}, carrying: null, meeting: false, dutyToday: false,
  name: null, rescue: 'none', stores: newPeople().stores, ...o,
});
const met = (id: NpcId, day = 1): Record<string, number> => ({ [`met.${id}`]: day });
const talkOf = (s: Script, o: Partial<TalkCtx>) => {
  const t = openTalk(s, ctx(s.npc, o));
  if (t?.kind !== 'talk') throw new Error(`${s.npc}: no talk at ${JSON.stringify(o)}`);
  return t.view;
};
/** Every text a script says: its nodes' lines and replies, its everyday lines. */
const said = (s: Script): string[] => [
  ...Object.values(s.nodes).flatMap((n) => [...n.lines, ...n.replies.map((r) => r.text)]),
  ...s.everyday.map((l) => l.text),
];
const WHISPERERS = /\b(Dace|Lio|Wren|whisperers?)\b/;

describe('every script passes checkScript', () => {
  for (const id of GROUP) test(id, () => expect(checkScript(SCRIPTS[id]), id).toEqual([]));
});

describe('each TALK_SETS entry is offered under its beat\'s context', () => {
  test("Kit's tip is offered in Act 3 and 4, at every trust, phase and hour, with Ivo alive or not", () => {
    expect(TALK_SETS.kit).toEqual([F.tip]);
    for (const act of [3, 4]) {
      for (const trust of [0, 30, 60, 90]) {
        for (const phase of ['day', 'dusk'] as const) {
          for (const flags of [{}, { 'dead.ivo': 10 }, { name: 6, 'kit.greeted': 6 }] as Record<string, number>[]) {
            const c = ctx('kit', { act, trust, phase, day: 24, flags: { ...met('kit'), ...flags } });
            expect(offers(SCRIPTS.kit, c, { flag: F.tip }), `act ${act}, trust ${trust}, ${phase}, ${JSON.stringify(flags)}`).not.toBeNull();
          }
        }
      }
    }
  });

  test("the tip is Act 3's: not before it, and said once", () => {
    const kit = SCRIPTS.kit;
    for (const act of [1, 2]) {
      for (const trust of [0, 30, 90]) {
        const c = ctx('kit', { act, trust, day: 24, flags: met('kit') });
        expect(offers(kit, c, { flag: F.tip }), `act ${act}, trust ${trust}`).toBeNull();
      }
    }
    const after = ctx('kit', { act: 3, day: 24, flags: { ...met('kit'), [F.tip]: 24 } });
    expect(offers(kit, after, { flag: F.tip })).toBeNull();
    // The first talk of Act 3 is the tip, ahead of the dusk lines and the trust lines.
    expect(talkOf(kit, { act: 3, trust: 10, phase: 'dusk', flags: met('kit') }).node).toBe(talkOf(kit, { act: 4, trust: 60, flags: met('kit') }).node);
  });

  test('every set the group is asked to offer is offered', () => {
    for (const id of GROUP) {
      for (const want of TALK_SETS[id] ?? []) {
        const wanted = typeof want === 'string' ? { flag: want } : want;
        expect(offers(SCRIPTS[id], ctx(id, { act: 3, day: 24, flags: met(id) }), wanted), `${id}: ${JSON.stringify(want)}`).not.toBeNull();
      }
    }
  });
});

describe('no line over TALK_LIMITS.line', () => {
  for (const id of GROUP) {
    test(id, () => {
      const s = SCRIPTS[id];
      for (const n of Object.values(s.nodes)) {
        for (const l of n.lines) expect(l.replaceAll('{name}', 'N'.repeat(CONFIG.NAME.max)).length, l).toBeLessThanOrEqual(TALK_LIMITS.line);
        for (const r of n.replies) expect(r.text.length, r.text).toBeLessThanOrEqual(TALK_LIMITS.reply);
      }
      for (const l of s.everyday) expect(l.text.length, l.text).toBeLessThanOrEqual(TALK_LIMITS.line);
    });
  }
});

describe('the story runs three or four steps', () => {
  /** Step `n`'s flag, and the flags of the steps before it, each set three days back. */
  const before = (id: NpcId, n: number): Record<string, number> =>
    Object.fromEntries(Array.from({ length: n - 1 }, (_, i) => [`story.${id}.${i + 1}`, 37]));
  const base = (id: NpcId, n: number, o: Partial<TalkCtx> = {}) =>
    ctx(id, { day: 40, act: 3, trust: 90, rescue: 'home', flags: { ...met(id, 1), ...(id === 'kit' ? { [F.tip]: 30 } : {}), ...before(id, n) }, ...o });

  for (const id of GROUP) {
    test(`${id}: steps 1 to 4, each offered in turn`, () => {
      const s = SCRIPTS[id];
      expect(s.storyTopics.map((t) => t.step)).toEqual([2, 3, 4]);
      const setting = Object.values(s.nodes).flatMap((n) => n.replies.flatMap((r) => r.effects ?? [])).flatMap((e) => ('flag' in e && /^story\./.test(e.flag) ? [e.flag] : []));
      expect([...new Set(setting)].sort()).toEqual([1, 2, 3, 4].map((n) => `story.${id}.${n}`));
      for (const n of [1, 2, 3, 4]) {
        const flag = `story.${id}.${n}`;
        expect(offers(s, base(id, n), { flag }), `${id}: step ${n}`).not.toBeNull();
        // Never out of order: with the step before it unsaid, a later step is not on offer.
        if (n > 1) expect(offers(s, base(id, n - 1), { flag }), `${id}: step ${n} before step ${n - 1}`).toBeNull();
      }
    });

    test(`${id}: each step marks itself and its trust, and waits a day on the one before`, () => {
      const s = SCRIPTS[id];
      for (const n of [2, 3, 4]) {
        const flag = `story.${id}.${n}`;
        const path = offers(s, base(id, n), { flag })!;
        const c = base(id, n);
        const t = openTalk(s, c);
        if (t?.kind !== 'talk') throw new Error('no talk');
        const node = s.nodes[t.view.node];
        expect(node.lines.length, `${id}: step ${n} lines`).toBeGreaterThanOrEqual(3);
        expect(node.lines.length, `${id}: step ${n} lines`).toBeLessThanOrEqual(5);
        expect(node.replies.length, `${id}: step ${n} replies`).toBeGreaterThanOrEqual(2);
        expect(path.length, `${id}: step ${n} is the opener's own reply`).toBe(1);
        for (const r of node.replies) {
          expect(r.next).toBe('end');
          expect(r.effects, `${id}: ${r.text}`).toEqual(expect.arrayContaining([{ flag }, { trust: 'storyStep' }]));
        }
        // Said the day after the one before it, never the same day.
        const sameDay = base(id, n, { day: 37, flags: { ...base(id, n).flags } });
        expect(offers(s, sameDay, { flag }), `${id}: step ${n} on the day of step ${n - 1}`).toBeNull();
      }
    });
  }

  test("Fen's last step plays her scene; nobody else's step plays one", () => {
    const fen = SCRIPTS.fen;
    const last = openTalk(fen, base('fen', 4));
    if (last?.kind !== 'talk') throw new Error('no talk');
    for (const r of fen.nodes[last.view.node].replies) expect(r.effects).toContainEqual({ scene: 'storyFen' });
    for (const id of ['kit', 'tove', 'arlo'] as const) {
      for (const n of Object.values(SCRIPTS[id].nodes)) for (const r of n.replies) expect(r.effects?.some((e) => 'scene' in e), id).toBeFalsy();
    }
  });

  test("Kit's last step waits for the rescue, whichever way it went", () => {
    const kit = SCRIPTS.kit;
    expect(offers(kit, base('kit', 4, { rescue: 'none' }), { flag: 'story.kit.4' })).toBeNull();
    for (const rescue of ['home', 'lost', 'left'] as const) expect(offers(kit, base('kit', 4, { rescue }), { flag: 'story.kit.4' }), rescue).not.toBeNull();
  });

  test("Tove's steps build on the small hours, never the scream; Arlo's on his pebbles, with nothing written and no days", () => {
    const tove = SCRIPTS.tove;
    const toveSteps = ['sleep', ...[2, 3, 4].map((n) => (openTalk(tove, ctx('tove', { day: 40, trust: 90, flags: { ...met('tove'), ...Object.fromEntries(Array.from({ length: n - 1 }, (_, i) => [`story.tove.${i + 1}`, 37])) } })) as { view: { node: string } }).view.node)];
    const text = toveSteps.slice(1).flatMap((n) => tove.nodes[n].lines).join(' ');
    expect(text).not.toMatch(/scream/i);
    expect(text).toMatch(/small hours/i);
    // Arlo's own steps, and the lines this task wrote for him: pebbles, nothing written, no tally of days.
    const arlo = SCRIPTS.arlo;
    const mine = [...['storyFirst', 'storyForgot', 'storyStay', 'greet'].flatMap((n) => [...arlo.nodes[n].lines, ...arlo.nodes[n].replies.map((r) => r.text)]), ...arlo.everyday.filter((l) => l.when?.act).map((l) => l.text)].join('\n');
    expect(mine).toMatch(/stone/i);
    expect(mine).not.toMatch(/\barm\b|charcoal|\bwrote\b|\bwrit\w*|\bink\b|\bmark|\bwhat day\b|\btally|\bcount/i);
    expect(SCRIPTS.arlo.storyTopics.find((t) => t.step === 2)!.topic).toBe('the first name he lost');
  });
});

describe('the greeting by name', () => {
  const greeted = (id: NpcId) => `${id}.greeted`;
  for (const id of GROUP) {
    test(`${id} says the name once, in the days after it comes back`, () => {
      const s = SCRIPTS[id];
      const day = 8;
      const nameFlags = { ...met(id, 1), name: day };
      const flagsOn = (more: Record<string, number> = {}) => ({ ...nameFlags, ...more });
      const first = talkOf(s, { day, act: 1, trust: 40, flags: flagsOn() });
      // The name the player gave is said; with none yet it reads "newcomer".
      expect(first.lines.join(' '), `${id}: says the name`).toContain('newcomer');
      const named = openTalk(s, ctx(id, { day, act: 1, trust: 40, name: 'Ash', flags: flagsOn() }));
      if (named?.kind !== 'talk') throw new Error('no talk');
      expect(named.view.lines.join(' ')).toContain('Ash');
      // Once: every reply marks it said, and it is not said again.
      for (const r of s.nodes[first.node].replies) expect(r.effects, `${id}: ${r.text}`).toContainEqual({ flag: greeted(id) });
      expect(talkOf(s, { day, act: 1, trust: 40, flags: flagsOn({ [greeted(id)]: day }) }).node).not.toBe(first.node);
      // Never before the name: the first talk of someone who has no name is not a greeting.
      expect(talkOf(s, { day, act: 1, trust: 40, flags: met(id) }).node).not.toBe(first.node);
    });
  }

  test('Fen and Kit greet only in the days after the name (STORY.greetDays); the arrivals greet whenever it is there', () => {
    const days = CONFIG.STORY.greetDays;
    for (const id of ['fen', 'kit'] as const) {
      const s = SCRIPTS[id];
      const named = (d: number) => talkOf(s, { day: 8 + d, act: 1, trust: 40, flags: { ...met(id), name: 8 } }).node;
      const greet = named(0);
      for (let d = 0; d <= days; d++) expect(named(d), `${id}: ${d} days after`).toBe(greet);
      expect(named(days + 1), `${id}: ${days + 1} days after`).not.toBe(greet);
    }
    for (const id of ['tove', 'arlo'] as const) {
      const s = SCRIPTS[id];
      const named = (d: number) => talkOf(s, { day: 40 + d, act: 3, trust: 40, flags: { ...met(id, 36), name: 8 } }).node;
      expect(named(0)).toBe(named(20));
    }
  });
});

describe('act lines and the rescue', () => {
  /** The line a talk leads with at a trust node, on `day`, in `act`, after `rescue`. */
  const lead = (id: NpcId, act: number, rescue: TalkCtx['rescue'], day = 41, more: Record<string, number> = {}): string =>
    talkOf(SCRIPTS[id], { day, act, rescue, trust: 40, flags: { ...met(id, 1), ...(id === 'kit' ? { [F.tip]: 30 } : {}), ...more } }).lines[0];

  for (const id of GROUP) {
    test(`${id} has lines for acts 2, 3 and 4 that are not each other's`, () => {
      const day = 41;
      const seen = (act: number, rescue: TalkCtx['rescue'] = 'none') => new Set([day, day + 1].map((d) => lead(id, act, rescue, d)));
      const two = seen(2), three = seen(3), four = seen(4);
      for (const [a, b] of [[two, three], [three, four], [two, four]] as const) for (const l of a) expect(b.has(l), `${id}: ${l}`).toBe(false);
    });

    test(`${id}: the act lines are those the scripts' own bands do not say`, () => {
      const s = SCRIPTS[id];
      for (const l of s.everyday.filter((x) => x.when?.act)) {
        expect(l.when!.act!.every((a) => a >= 2), `${id}: ${l.text}`).toBe(true);
        expect(l.text.length, l.text).toBeLessThanOrEqual(TALK_LIMITS.line);
      }
    });
  }

  test('Fen, Kit and Tove answer the rescue, differently for each ending', () => {
    for (const id of ['fen', 'kit', 'tove'] as const) {
      const home = lead(id, 2, 'home'), lost = lead(id, 2, 'lost'), left = lead(id, 2, 'left'), none = lead(id, 2, 'none');
      expect(new Set([home, lost, left, none]).size, `${id}: four endings, four lines`).toBe(4);
    }
  });

  test('each of the four can be heard reacting to the rescue, on a day they are present, in the act the story is really in', () => {
    // The outcome sets m.rescue, and the whisper mission opens from day 20: Act 2 lasts only until then.
    for (const id of GROUP) {
      const s = SCRIPTS[id];
      const arrives = npcDef(id).arrivesOn ?? 1;
      for (const outcome of ['home', 'lost', 'left'] as const) {
        const reactions = new Set(s.everyday.filter((l) => l.when?.rescue?.includes(outcome)).map((l) => l.text));
        let heard = false;
        for (let rescueDay = Math.max(15, arrives); rescueDay <= 45 && !heard; rescueDay++) {
          for (let day = rescueDay; day <= 60 && !heard; day++) {
            const act = actFor({ 'm.rescue': rescueDay }, day, true);
            const flags = { ...met(id, arrives), ...(id === 'kit' ? { [F.tip]: 20 } : {}) };
            heard = reactions.has(talkOf(s, { day, act, rescue: outcome, trust: 40, flags }).lines[0]);
          }
        }
        expect(heard, `${id}: a reaction after the rescue ends ${outcome}`).toBe(true);
      }
    }
  });

  test('Arlo, who comes up on day 34, has no rescue reaction gated on Act 2, and every reaction holds in Act 3', () => {
    for (const l of SCRIPTS.arlo.everyday.filter((x) => x.when?.rescue)) expect(l.when!.act, l.text).toEqual([3]);
    for (const id of ['fen', 'kit', 'tove'] as const) {
      for (const l of SCRIPTS[id].everyday.filter((x) => x.when?.rescue)) expect(l.when!.act, `${id}: ${l.text}`).toEqual([2, 3]);
    }
  });

  test("the tip sends the player to the whisperers' real hour: by day, never after dark", () => {
    const tip = SCRIPTS.kit.nodes.tip.lines.join(' ');
    expect(tip).not.toMatch(/after dark|at night|by night/i);
    expect(tip).toMatch(/middle of the day/i);
  });

  test('nobody who is dead is spoken of as alive, and nobody who is home as gone', () => {
    for (const id of ['fen', 'kit', 'tove', 'arlo'] as const) {
      const s = SCRIPTS[id];
      for (const l of s.everyday) {
        const r = l.when?.rescue;
        if (!r) continue;
        if (r.every((o) => o === 'lost' || o === 'left')) expect(l.text, `${id}: ${l.text}`).not.toMatch(/\bhe(?:'s| is) (back|home|safe)\b|came (home|in) (with|safe)\b/i);
        if (r.every((o) => o === 'home')) expect(l.text, `${id}: ${l.text}`).not.toMatch(/\bis gone\b|\bwe lost\b|\bdied\b|\bdead\b/i);
      }
    }
  });

  test('Kit stops telling of Ivo at dusk once he is dead, and the rescue lines never name a death before it', () => {
    const kit = SCRIPTS.kit;
    for (const l of kit.everyday.filter((x) => x.when?.rescue && x.when.rescue.some((o) => o !== 'none'))) {
      expect(l.when!.act, 'a reaction waits for the rescue and the act after').toBeDefined();
    }
    expect(talkOf(kit, { phase: 'dusk', act: 2, flags: { ...met('kit'), 'dead.ivo': 20 } }).lines.join(' ')).not.toMatch(/\bIvo\b/);
  });

  test('the whisperers are named by Kit alone, and only from the tip on', () => {
    for (const id of ['fen', 'tove', 'arlo'] as const) for (const t of said(SCRIPTS[id])) expect(t, `${id}: ${t}`).not.toMatch(WHISPERERS);
    const kit = SCRIPTS.kit;
    const tipChain = new Set<string>();
    const queue = [kit.openers.find((o) => o.when.notFlag === F.tip)!.node];
    while (queue.length > 0) {
      const id = queue.pop()!;
      if (tipChain.has(id)) continue;
      tipChain.add(id);
      for (const r of kit.nodes[id].replies) if (r.next !== 'end') queue.push(r.next);
    }
    expect(tipChain.size).toBeGreaterThan(1);
    for (const [id, n] of Object.entries(kit.nodes)) {
      if (tipChain.has(id)) continue;
      for (const t of [...n.lines, ...n.replies.map((r) => r.text)]) expect(t, `kit ${id}: ${t}`).not.toMatch(WHISPERERS);
    }
    for (const l of kit.everyday) {
      const late = l.when?.act !== undefined && l.when.act.every((a) => a >= 3);
      if (!late) expect(l.text, l.text).not.toMatch(WHISPERERS);
    }
    // The tip itself names all three, and tells how to listen: low, and unseen.
    const tip = kit.nodes[kit.openers.find((o) => o.when.notFlag === F.tip)!.node].lines.join(' ');
    for (const who of ['Dace', 'Lio', 'Wren']) expect(tip).toContain(who);
    expect(tip).toMatch(/crouch/i);
    expect(tip).toMatch(/seen|sight/i);
  });

  test('a first meeting is never tied to the cage or to day one', () => {
    for (const id of ['fen', 'kit'] as const) {
      const s = SCRIPTS[id];
      const intro = s.nodes[s.openers.find((o) => same(o.when, { notFlag: `met.${id}` }))!.node];
      expect(intro.lines.join(' '), `${id}: a late first meeting`).not.toMatch(/smell of the cage|just (come|arrived)|this morning|yesterday|last night/i);
    }
  });
});

const same = (a: Cond | undefined, b: Cond): boolean => JSON.stringify(a) === JSON.stringify(b);

describe('the follow-up lane (Task 27-31b)', () => {
  test("Kit's lines are true wherever she is standing: nothing is said to be up here", () => {
    for (const text of said(SCRIPTS.kit)) expect(text, text).not.toMatch(/\bup here\b|\bI can see you looking\b/i);
  });

  test('Fen and Kit speak of a lost Ivo as found, not of a night you spent out there (he can be lost with you home)', () => {
    for (const id of ['fen', 'kit'] as const) {
      const lost = SCRIPTS[id].everyday.filter((l) => l.when?.rescue?.includes('lost')).map((l) => l.text);
      expect(lost.length, id).toBeGreaterThan(0);
      for (const text of lost) expect(text, `${id}: ${text}`).not.toMatch(/stayed out|all night for him|the dark where you were/i);
    }
  });

  test("Arlo's first lost name is true however late you first met him", () => {
    const first = SCRIPTS.arlo.nodes.storyFirst.lines.join(' ');
    expect(first).not.toMatch(/you told me|you were there when I came up/i);
    expect(first).toMatch(/It was yours/);
  });
});

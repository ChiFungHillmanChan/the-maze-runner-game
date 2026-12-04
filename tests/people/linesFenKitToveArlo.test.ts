import { describe, expect, test } from 'vitest';
import type { NpcId } from '../../src/people/cast';
import { SCRIPTS } from '../../src/people/lines';
import { newPeople } from '../../src/people/state';
import { checkScript, offers, openTalk, TALK_LIMITS, type Cond, type Script, type TalkCtx } from '../../src/people/talk';
import { CONFIG } from '../../src/config';
import { F, MISSION_IDS, TALK_SETS, mission, type MissionId } from '../../src/story/ids';
import { actFor } from '../../src/story/missions';
import { npcDef } from '../../src/people/cast';
import type { PlaceId } from '../../src/people/places';
import { plannedStops, stopsFor } from '../../src/people/routine';

// The writing for Fen, Kit, Tove and Arlo (Phase 4, Task 31): their personal stories, the act lines, the greeting by
// name, the reactions to the rescue and what the story's beats ask their talks to offer.

const GROUP: readonly NpcId[] = ['fen', 'kit', 'tove', 'arlo'];
const ctx = (npc: NpcId, o: Partial<TalkCtx> = {}): TalkCtx => ({
  npc, trust: 90, day: 40, act: 3, phase: 'day', flags: {}, carrying: null, meeting: false, dutyToday: false,
  name: null, rescue: 'none', stores: newPeople().stores, ...o,
});
const met = (id: NpcId, day = 1): Record<string, number> => ({ [`met.${id}`]: day });
/** A newcomer's coming (`came.<id>`) on `day`, which their everyday lines wait on; nothing for anyone else. */
const came = (id: NpcId, day = 1): Record<string, number> => (npcDef(id).arrivesOn === undefined ? {} : { [`came.${id}`]: day });
/** The missions done up to and including `id`, each on `day`. */
const doneTo = (id: MissionId, day: number): Record<string, number> =>
  Object.fromEntries(MISSION_IDS.slice(0, MISSION_IDS.indexOf(id) + 1).map((m) => [mission(m), day]));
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
  test("Kit's tip is offered in Act 3 and 4, at every trust, phase and hour, with Ivo hurt or not", () => {
    expect(TALK_SETS.kit).toEqual([F.tip]);
    for (const act of [3, 4]) {
      for (const trust of [0, 30, 60, 90]) {
        for (const phase of ['day', 'dusk'] as const) {
          for (const flags of [{}, { 'ivo.hurt': 10 }, { name: 6, 'kit.greeted': 6 }] as Record<string, number>[]) {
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
  // Fen's last step waits for her to be at the pen (its scene is filmed there), so her talks are had at the pen.
  const base = (id: NpcId, n: number, o: Partial<TalkCtx> = {}) =>
    ctx(id, {
      day: 40, act: 3, trust: 90, rescue: 'home', ...(id === 'fen' ? { at: 'pen' as const } : {}),
      flags: { ...met(id, 1), ...(id === 'kit' ? { [F.tip]: 30 } : {}), ...before(id, n) }, ...o,
    });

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
    talkOf(SCRIPTS[id], { day, act, rescue, trust: 40, flags: { ...met(id, 1), ...came(id, 1), ...(id === 'kit' ? { [F.tip]: 30 } : {}), ...more } }).lines[0];

  /**
   * A game in each act after the first, on day 41, as actFor reads it: the rescue not yet done (Act 2), the rescue
   * ended `outcome` on day 20 (Act 3), and the way out found and the box opened (Act 4). Never Act 3 without an outcome: no game has one.
   */
  const actState = (act: 2 | 3 | 4, outcome: 'home' | 'lost' | 'left'): { flags: Record<string, number>; rescue: TalkCtx['rescue'] } => {
    const flags = act === 2 ? doneTo('firstrun', 7) : { ...doneTo('firstrun', 7), ...doneTo(act === 3 ? 'rescue' : 'box', 20) };
    expect(actFor(flags, 41, true), `act ${act}`).toBe(act);
    return { flags, rescue: act === 2 ? 'none' : outcome };
  };

  for (const id of GROUP) {
    test(`${id} has lines for acts 2, 3 and 4 that are not each other's, after each ending of the rescue`, () => {
      const day = 41;
      for (const outcome of ['home', 'lost', 'left'] as const) {
        const seen = (act: 2 | 3 | 4) => {
          const { flags, rescue } = actState(act, outcome);
          return new Set([day, day + 1].map((d) => lead(id, act, rescue, d, flags)));
        };
        const two = seen(2), three = seen(3), four = seen(4);
        for (const [a, b] of [[two, three], [three, four], [two, four]] as const) for (const l of a) expect(b.has(l), `${id}, ${outcome}: ${l}`).toBe(false);
        // Each is the act's own: a line written for that act.
        for (const [act, heard] of [[2, two], [3, three], [4, four]] as const) {
          const own = SCRIPTS[id].everyday.filter((l) => l.when?.act?.includes(act) && !l.when.rescue).map((l) => l.text);
          for (const l of heard) expect(own, `${id}, ${outcome}, act ${act}: ${l}`).toContain(l);
        }
      }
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
    // The rescue ended yesterday (its mission's day), or, for `none`, has not ended.
    const ended = { [mission('rescue')]: 40 };
    for (const id of ['fen', 'kit', 'tove'] as const) {
      const home = lead(id, 2, 'home', 41, ended), lost = lead(id, 2, 'lost', 41, ended), left = lead(id, 2, 'left', 41, ended), none = lead(id, 2, 'none');
      expect(new Set([home, lost, left, none]).size, `${id}: four endings, four lines`).toBe(4);
    }
  });

  /**
   * One person's game, day by day from the day after the pass (or the day they come up) to day 60: the rescue ends
   * `outcome` on `rescueDay`, and the act is actFor's on each day. The lead line of each day's talk at trust level 1.
   */
  const playthrough = (id: NpcId, outcome: 'home' | 'lost' | 'left', rescueDay: number): { day: number; act: number; line: string }[] => {
    const arrives = npcDef(id).arrivesOn ?? 1;
    const out: { day: number; act: number; line: string }[] = [];
    for (let day = Math.max(7, arrives); day <= 60; day++) {
      const ended = day >= rescueDay;
      const story = { ...doneTo('firstrun', 7), ...(ended ? { [mission('rescue')]: rescueDay } : {}) };
      const act = actFor(story, day, true);
      const flags = { ...met(id, arrives), ...came(id, arrives), ...story, ...(id === 'kit' && act >= 3 ? { [F.tip]: Math.max(20, rescueDay) } : {}) };
      out.push({ day, act, line: talkOf(SCRIPTS[id], { day, act, rescue: ended ? outcome : 'none', trust: 40, flags }).lines[0] });
    }
    return out;
  };
  /** The days a rescue can end on in these games: early in its window, just before the whisperers' act, mid Act 3, after Arlo comes up. */
  const RESCUE_DAYS = [15, 19, 25, 36];
  /** A line for the one day Ivo lies at Juno's (UI-7): the day after the rescue's mission day, and no other. */
  const isBedDay = (w: Cond | undefined): boolean =>
    w?.since?.flag === mission('rescue') && w.since.days === 1 && w.within?.flag === mission('rescue') && w.within.days === 1;

  test('the reactions to the rescue are heard in the days after it ends, in whatever act that is, and then give way', () => {
    for (const id of GROUP) {
      const arrives = npcDef(id).arrivesOn ?? 1;
      for (const outcome of ['home', 'lost', 'left'] as const) {
        const all = SCRIPTS[id].everyday.filter((l) => l.when?.rescue?.includes(outcome));
        const reactions = all.map((l) => l.text);
        expect(reactions.length, `${id}: ${outcome}`).toBeGreaterThan(0);
        for (const rescueDay of RESCUE_DAYS) {
          const days = playthrough(id, outcome, rescueDay);
          // Every reaction is heard, in the days after the end, or after the person comes up if that is later.
          const from = Math.max(rescueDay, arrives);
          for (const l of all) {
            const heardOn = days.filter((d) => d.line === l.text).map((d) => d.day);
            // A line that has Ivo in bed at Juno's is the day's on the one day he lies there, if the person has come by then (UI-7).
            if (isBedDay(l.when)) expect(heardOn, `${id}, ${outcome} on day ${rescueDay}: ${l.text}`).toEqual(arrives <= rescueDay + 1 ? [rescueDay + 1] : []);
            else expect(heardOn.some((d) => d >= rescueDay), `${id}, ${outcome} on day ${rescueDay}: ${l.text}`).toBe(true);
          }
          // And only then: none is heard more than five days on.
          for (const d of days) if (reactions.includes(d.line)) expect(d.day - from, `${id}, ${outcome} on day ${rescueDay}: day ${d.day}`).toBeLessThanOrEqual(5);
        }
      }
    }
  });

  test('every act line is heard, in its act, whichever way the rescue ends: the reactions never hold Act 3 for good', () => {
    for (const id of GROUP) {
      const acts = SCRIPTS[id].everyday.filter((l) => l.when?.act && !l.when.rescue && l.when.act.every((a) => a <= 3));
      expect(acts.length, id).toBeGreaterThan(0);
      for (const outcome of ['home', 'lost', 'left'] as const) {
        const days = RESCUE_DAYS.flatMap((rescueDay) => playthrough(id, outcome, rescueDay));
        for (const l of acts) {
          expect(days.some((d) => d.line === l.text && l.when!.act!.includes(d.act)), `${id}, ${outcome}: ${l.text}`).toBe(true);
        }
        // Act 3's own lines are heard after every one of the rescue's days, not only in some game.
        for (const rescueDay of RESCUE_DAYS) {
          const heard = new Set(playthrough(id, outcome, rescueDay).filter((d) => d.act === 3).map((d) => d.line));
          for (const l of acts.filter((x) => x.when!.act!.includes(3))) expect(heard.has(l.text), `${id}, ${outcome} on day ${rescueDay}: ${l.text}`).toBe(true);
        }
      }
    }
  });

  test('each of the four can be heard reacting to the rescue, on a day they are present, in the act the story is really in', () => {
    // The outcome sets m.rescue, and the whisper mission opens from day 20: Act 2 lasts only until then. (The flags here
    // once left m.rescue out, a state no game reaches; the reactions now read its day.)
    for (const id of GROUP) {
      const s = SCRIPTS[id];
      const arrives = npcDef(id).arrivesOn ?? 1;
      for (const outcome of ['home', 'lost', 'left'] as const) {
        const reactions = new Set(s.everyday.filter((l) => l.when?.rescue?.includes(outcome)).map((l) => l.text));
        let heard = false;
        for (let rescueDay = Math.max(15, arrives); rescueDay <= 45 && !heard; rescueDay++) {
          for (let day = rescueDay; day <= 60 && !heard; day++) {
            const act = actFor({ 'm.rescue': rescueDay }, day, true);
            const flags = { ...met(id, arrives), ...came(id, arrives), [mission('rescue')]: rescueDay, ...(id === 'kit' ? { [F.tip]: 20 } : {}) };
            heard = reactions.has(talkOf(s, { day, act, rescue: outcome, trust: 40, flags }).lines[0]);
          }
        }
        expect(heard, `${id}: a reaction after the rescue ends ${outcome}`).toBe(true);
      }
    }
  });

  test('each reaction is gated by the days since the rescue ended, or by the days since a newcomer came: never by the act alone', () => {
    for (const id of GROUP) {
      const arrives = npcDef(id).arrivesOn;
      for (const l of SCRIPTS[id].everyday.filter((x) => x.when?.rescue)) {
        const w = l.when!;
        expect(w.act, `${id}: ${l.text}`).toBeUndefined();
        expect(w.days, `${id}: ${l.text}`).toBeUndefined();
        const bySince = (w.within?.flag === mission('rescue') && w.within.days === 5) || isBedDay(w);
        const byArrival = arrives !== undefined && w.flag === `came.${id}` && w.within?.flag === `came.${id}` && w.within.days <= 5;
        expect(bySince || byArrival, `${id}: ${l.text}`).toBe(true);
      }
    }
  });

  test("the tip sends the player to the whisperers' real hour: by day, never after dark", () => {
    const tip = SCRIPTS.kit.nodes.tip.lines.join(' ');
    expect(tip).not.toMatch(/after dark|at night|by night/i);
    expect(tip).toMatch(/middle of the day/i);
  });

  test('nobody hurt is spoken of as dead (spec 7.1), and nobody who is home as gone', () => {
    for (const id of ['fen', 'kit', 'tove', 'arlo'] as const) {
      const s = SCRIPTS[id];
      for (const l of s.everyday) {
        const r = l.when?.rescue;
        if (!r) continue;
        if (r.every((o) => o === 'lost' || o === 'left')) {
          expect(l.text, `${id}: ${l.text}`).not.toMatch(/\b(dead|died|dies|death|buried|grave|killed|mourn\w*)\b|\b(he's|he is|ivo's|ivo is) gone\b/i);
          expect(l.text, `${id}: ${l.text}`).not.toMatch(/\bhe(?:'s| is) (back|safe)\b|came (home|in) (with|safe)\b/i);
        }
        if (r.every((o) => o === 'home')) expect(l.text, `${id}: ${l.text}`).not.toMatch(/\bis gone\b|\bwe lost\b|\bdied\b|\bdead\b/i);
      }
    }
  });

  test('Kit stops telling of Ivo early at his gate once he is hurt, and the rescue lines wait for the rescue to end', () => {
    const kit = SCRIPTS.kit;
    for (const l of kit.everyday.filter((x) => x.when?.rescue && x.when.rescue.some((o) => o !== 'none'))) {
      // A reaction waits for the rescue's end: its mission's day, a few days back at most (it once waited on the act).
      expect(l.when!.within, 'a reaction waits for the rescue to end').toEqual({ flag: mission('rescue'), days: isBedDay(l.when) ? 1 : 5 });
    }
    expect(talkOf(kit, { phase: 'dusk', act: 2, flags: { ...met('kit'), 'ivo.hurt': 20 } }).lines.join(' ')).not.toMatch(/\bIvo\b/);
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

describe('the final review (lane W): the rescue, true on every path (B1 Important 1 to 6)', () => {
  /** Kit's talk at dusk, at trust level 1, on `day` (16 by default) in Act 2. */
  const dusk = (o: Partial<TalkCtx> = {}) =>
    talkOf(SCRIPTS.kit, { phase: 'dusk', trust: 40, day: 16, act: 2, ...o, flags: { ...met('kit'), ...o.flags } }).lines.join(' ');
  /** Ivo counted in: early at his gate, or everyone where they ought to be. */
  const IVO_IN = /Ivo again|Back at the east gate|every one of you where you ought to be/i;

  test("Kit's dusk never counts Ivo in at his gate on an evening he is out there, and counts him at Juno's once he is found hurt", () => {
    // Before anyone is missing, she looks first at the east gate for the one who came in early, and cannot say who
    // (beta §7.6: the cut are a gap, never a name).
    expect(dusk()).toMatch(/east gate looks wrong without them/);
    expect(dusk()).not.toMatch(/\bIvo\b/);
    // Found, and the rescue not over (pinned, in the cache, or waiting there free): he is out at dusk, and she counts one short.
    for (const day of [16, 17, 18]) {
      const said = dusk({ day, flags: { [F.found]: 16 } });
      expect(said, `day ${day}`).not.toMatch(IVO_IN);
      expect(said, `day ${day}`).toMatch(/one short/i);
    }
    // The evening he was left: one short as well, since he is out there till dawn.
    const left = { [F.found]: 16, [F.left]: 16, [mission('rescue')]: 16, [F.hurt]: 16 };
    expect(dusk({ day: 16, rescue: 'left', flags: left })).not.toMatch(IVO_IN);
    expect(dusk({ day: 16, rescue: 'left', flags: left })).toMatch(/one short/i);
    // Found hurt at his gate at dawn (spec 7.1): the evening after he was left, and the evening of a loss in the night and
    // the one after, he is at Juno's, and she counts him in at her door. Never at his gate, never one short.
    const lost = { [F.found]: 15, [F.helped]: 16, [F.lost]: 16, [mission('rescue')]: 16, [F.hurt]: 15 };
    for (const [rescue, flags, day] of [['left', left, 17], ['lost', lost, 16], ['lost', lost, 17]] as const) {
      const said = dusk({ day, rescue, flags });
      expect(said, `${rescue}, day ${day}`).not.toMatch(IVO_IN);
      expect(said, `${rescue}, day ${day}`).not.toMatch(/one short/i);
      expect(said, `${rescue}, day ${day}`).toMatch(/Juno/);
    }
    // Then the ordinary evening, which names nobody.
    for (const [rescue, flags] of [['left', left], ['lost', lost]] as const) expect(dusk({ day: 19, rescue, flags }), rescue).not.toMatch(/\bIvo\b/);
    // Home: on the evening he came in hurt she names nobody; from the next, he is early at his gate again.
    const home = { [F.found]: 16, [F.help]: 16, [F.helped]: 17, [F.home]: 17, [mission('rescue')]: 17 };
    expect(dusk({ day: 17, rescue: 'home', flags: home })).not.toMatch(/\bIvo\b/);
    // From the next (the 20-person line's; no beta run gets here), the dusk is the beta's again, which names nobody.
    for (const day of [18, 25]) {
      expect(dusk({ day, rescue: 'home', flags: home }), `day ${day}`).toMatch(/east gate/);
      expect(dusk({ day, rescue: 'home', flags: home }), `day ${day}`).not.toMatch(/\bIvo\b/);
    }
    // Her step 3 is true before the rescue and after it: the breath at dusk is not said never to have caught.
    expect(SCRIPTS.kit.nodes.storyWatch.lines.join(' ')).not.toMatch(/never caught/i);
  });

  test('the reactions say only what is true for someone who came after it, or whichever way Ivo came home', () => {
    const said = (id: NpcId, outcome: 'home' | 'lost' | 'left') =>
      SCRIPTS[id].everyday.filter((l) => l.when?.rescue?.includes(outcome)).map((l) => l.text).join('\n');
    // Kit counts him in at dusk: not as one who came in with the rest, since alone he came at first light.
    expect(said('kit', 'home')).not.toMatch(/counted him in with the rest/i);
    // Tove may have come after it ended: what she says of that day is what she was told.
    expect(said('tove', 'home')).not.toMatch(/Everyone smiled at once/i);
    expect(said('tove', 'lost')).not.toMatch(/That is how I know|I never heard him/i);
    expect(said('tove', 'lost')).toMatch(/they say/i);
    // Arlo may have come before a late rescue: he does not say he never met Ivo, nor that it was in the dark.
    expect(said('arlo', 'lost')).not.toMatch(/I never met him/i);
    expect(said('arlo', 'home')).not.toMatch(/in the dark/i);
  });
});

describe('the final review (lane W): the minor lines (B1 Minor 1 to 9)', () => {
  test("Fen speaks of the kid in Act 4 only once it is born (her step 4), and five people no longer open Act 4 alike", () => {
    // The way out found on day 30: the rescue's days are long past by Act 4.
    const flags = { ...met('fen'), ...doneTo('box', 30) };
    const act4 = (more: Record<string, number> = {}) =>
      [41, 42, 43, 44].map((day) => talkOf(SCRIPTS.fen, { day, act: 4, rescue: 'home', trust: 40, flags: { ...flags, ...more } }).lines[0]);
    expect(actFor(flags, 41, true)).toBe(4);
    expect(act4().join(' ')).not.toMatch(/\bkid\b/i);
    expect(act4({ 'story.fen.1': 20, 'story.fen.2': 22, 'story.fen.3': 24, 'story.fen.4': 27 }).join(' ')).toMatch(/\bkid\b/i);
    // Nobody's Act 4 line opens "Whatever's coming" or "Whatever comes".
    for (const [id, s] of Object.entries(SCRIPTS)) {
      for (const l of s.everyday.filter((x) => x.when?.act?.includes(4))) expect(l.text, `${id}: ${l.text}`).not.toMatch(/^Whatever(?:'s)? com/);
    }
  });
});

describe('the final review (lane W): the story scenes play where they are set (B2-I5)', () => {
  test("Fen's last step, and her scene in the straw, wait until she is at the pen, where she works every day", () => {
    const fen = SCRIPTS.fen;
    const c = (at?: PlaceId) =>
      ctx('fen', { day: 40, trust: 90, act: 3, rescue: 'home', at, flags: { ...met('fen'), 'story.fen.1': 30, 'story.fen.2': 32, 'story.fen.3': 34 } });
    expect(offers(fen, c('pen'), { flag: 'story.fen.4' })).not.toBeNull();
    for (const at of [undefined, 'cookhouse', 'campfire', 'fields', 'healer'] as const) {
      expect(offers(fen, c(at), { flag: 'story.fen.4' }), String(at)).toBeNull();
    }
    // She is at the pen some part of every day as planned, and a day hurt at the healer's is never followed by
    // another, so the gate never strands the step for more than a day.
    for (const seed of [1, 2, 3]) {
      const atPen = (day: number, stops: typeof plannedStops) => stops(npcDef('fen'), day, seed).some((s) => s.place === 'pen');
      for (let day = 1; day <= 60; day++) {
        expect(atPen(day, plannedStops), `seed ${seed}, day ${day}`).toBe(true);
        if (!atPen(day, stopsFor)) expect(atPen(day + 1, stopsFor), `seed ${seed}, days ${day} and ${day + 1}`).toBe(true);
      }
    }
  });
});

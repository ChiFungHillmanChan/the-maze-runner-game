import { describe, expect, test } from 'vitest';
import { CAST, type NpcId } from '../../src/people/cast';
import { SCRIPTS } from '../../src/people/lines';
import { newPeople } from '../../src/people/state';
import {
  checkScript, chooseReply, holds, offers, openTalk, LATE_MEETING_DAY, TALK_LIMITS, type Cond, type Effect, type Script, type TalkCtx,
} from '../../src/people/talk';
import { CONFIG } from '../../src/config';
import { F, MISSION_IDS, TALK_SETS, mission, type MissionId } from '../../src/story/ids';
import { actFor } from '../../src/story/missions';
import { NAME_SUGGESTIONS, withName } from '../../src/story/names';

// Task 27: the writing for Rook, Mara and Pell. Their scripts keep Phase 2's shape (scripts.test.ts holds it) and add the
// story: the tour, the test, the first run, the board, the council and its choice, the greeting by name, the reactions
// to the rescue, and steps 2 to 4 of each personal story.

const ROOK = SCRIPTS.rook!, MARA = SCRIPTS.mara!, PELL = SCRIPTS.pell!;
const THREE: [NpcId, Script][] = [['rook', ROOK], ['mara', MARA], ['pell', PELL]];

const ctx = (npc: NpcId, o: Partial<TalkCtx> = {}): TalkCtx => ({
  npc, trust: 30, day: 1, act: 1, phase: 'day', flags: {}, carrying: null, meeting: false, dutyToday: false,
  name: null, rescue: 'none', stores: newPeople().stores, ...o,
});
/** A day band: an everyday line whose only condition is its days. */
const isBand = (when: Cond | undefined): boolean => !!when && Object.keys(when).length === 1 && !!when.days;
const view = (s: Script, o: Partial<TalkCtx>) => {
  const t = openTalk(s, ctx(s.npc, o));
  if (t?.kind !== 'talk') throw new Error(`${s.npc}: no talk at ${JSON.stringify(o)}`);
  return t.view;
};
const met = (id: NpcId, day = 1, more: Record<string, number> = {}) => ({ [`met.${id}`]: day, ...more });
/** The missions done up to and including `id`, each on day 1. */
const done = (id: MissionId): Record<string, number> =>
  Object.fromEntries(MISSION_IDS.slice(0, MISSION_IDS.indexOf(id) + 1).map((m) => [mission(m), 1]));

/**
 * The effects of the reply that sets `want`, found by `offers` and followed with chooseReply, so a path that offers is a
 * path that can be walked. Null when nothing offers it.
 */
function reach(s: Script, c: TalkCtx, want: { flag: string } | { signal: 'makeBrand' | 'firstRun' | 'board' }): Effect[] | null {
  const path = offers(s, c, want);
  if (!path) return null;
  const o = openTalk(s, c);
  if (o?.kind !== 'talk') throw new Error('offers found a path where nothing opens');
  let v = o.view;
  let cur = c;
  let last: Effect[] = [];
  for (const index of path) {
    const r = chooseReply(s, v, index, cur);
    last = r.effects;
    cur = { ...cur, flags: { ...cur.flags, ...Object.fromEntries(r.effects.flatMap((e) => ('flag' in e && !(e.flag in cur.flags) ? [[e.flag, cur.day]] : []))) } };
    if (r.view) v = r.view;
  }
  return last;
}

/** Every text a talk can say under `c`, following every reply on show to the end, with each reply's flags set as it goes. */
function textsOf(s: Script, c: TalkCtx): string[] {
  const out: string[] = [];
  const first = openTalk(s, c);
  if (!first) return out;
  if (first.kind === 'silent') return [first.line];
  const seen = new Set<string>();
  const queue = [{ v: first.view, c }];
  while (queue.length > 0) {
    const { v, c: at } = queue.pop()!;
    const key = `${v.node}|${Object.keys(at.flags).sort().join(' ')}|${at.carrying}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(...v.lines, ...v.replies.map((r) => r.text));
    for (const r of v.replies) {
      const step = chooseReply(s, v, r.index, at);
      if (!step.view) continue;
      const flags = { ...at.flags };
      for (const e of step.effects) if ('flag' in e && !(e.flag in flags)) flags[e.flag] = at.day;
      queue.push({ v: step.view, c: { ...at, flags } });
    }
  }
  return out;
}

/** Contexts that sweep a script's gates: every trust level, phase and act, a handful of days, the rescue's outcomes. */
function sweep(id: NpcId, flags: Record<string, number>, acts: number[]): TalkCtx[] {
  const out: TalkCtx[] = [];
  for (const trust of [0, 25, 50, 75]) {
    for (const phase of ['day', 'dusk', 'night', 'dawn'] as const) {
      for (const act of acts) {
        for (const day of [3, 12, 25]) {
          for (const rescue of ['none', 'home', 'lost', 'left'] as const) out.push(ctx(id, { trust, phase, act, day, rescue, flags: { ...met(id), ...flags } }));
        }
      }
    }
  }
  return out;
}

describe.each(THREE)('%s', (id, script) => {
  test('every script passes checkScript', () => {
    expect(checkScript(script)).toEqual([]);
  });

  test('no line over TALK_LIMITS.line, no reply over TALK_LIMITS.reply, a name or not', () => {
    const lines = [
      ...Object.values(script.nodes).flatMap((n) => n.lines), ...script.everyday.map((l) => l.text),
      ...(script.silent?.lines ?? []), ...(script.caught ?? []),
    ];
    const replies = Object.values(script.nodes).flatMap((n) => n.replies.map((r) => r.text));
    for (const text of lines) expect(withName(text, 'N'.repeat(16)).length, text).toBeLessThanOrEqual(TALK_LIMITS.line);
    for (const text of replies) expect(withName(text, 'N'.repeat(16)).length, text).toBeLessThanOrEqual(TALK_LIMITS.reply);
  });

  test('the story runs three or four steps: each offered in turn, each a trust step with the next flag', () => {
    expect(script.storyTopics.map((t) => t.step)).toEqual([2, 3, 4]);
    // Everything the story's later gates read: the missions up to the whisperers, the rescue home, a high trust, act 3.
    const base = { ...met(id, 1), ...done('whisper'), 'rescue.home': 1, [F.rules]: 1, [F.test]: 1, 'mara.asked': 1 };
    const at = (flags: Record<string, number>) => ctx(id, { trust: 90, day: 30, act: 3, rescue: 'home', flags: { ...base, ...flags } });
    for (const step of [1, 2, 3, 4]) {
      const before = Object.fromEntries(Array.from({ length: step - 1 }, (_, i) => [`story.${id}.${i + 1}`, 5]));
      const effects = reach(script, at(before), { flag: `story.${id}.${step}` });
      expect(effects, `${id}: step ${step}`).not.toBeNull();
      expect(effects, `${id}: step ${step}`).toContainEqual({ trust: 'storyStep' });
      // Never out of turn: step N+1 is not on offer until step N is told.
      if (step < 4) expect(reach(script, at(before), { flag: `story.${id}.${step + 1}` }), `${id}: step ${step + 1} early`).toBeNull();
    }
    // Not at once, and never to someone who barely knows them.
    expect(reach(script, ctx(id, { trust: 0, day: 30, act: 3, flags: { ...base, [`story.${id}.1`]: 5 } }), { flag: `story.${id}.2` })).toBeNull();
  });
});

/** Rook's old 'Tonight.' reply: stage 6 takes it out of TALK_SETS and his script. */
const TONIGHT = 'council.tonight';

describe('Rook', () => {
  // Act 4 is exactly when the council's mission opens: the code, the exit and the box done, and the day 40 or later (actFor).
  // The council is called at the evening fire (the card's words), so the offer's own context stands at dusk.
  const council: TalkCtx = ctx('rook', { day: 40, act: 4, phase: 'dusk', flags: { ...met('rook'), [F.rules]: 1, ...done('box') } });

  test('the tour is offered after the rules, by day, and by day only', () => {
    expect(TALK_SETS.rook).toEqual(expect.arrayContaining([F.rules, F.tour, F.council, F.tomorrow]));
    expect(reach(ROOK, ctx('rook', { phase: 'day', flags: met('rook') }), { flag: F.rules })).not.toBeNull();
    // With the rules, a walk round is on offer in the daytime, never at dusk or in the dark.
    const fresh = (phase: TalkCtx['phase']) => ctx('rook', { phase, flags: met('rook') });
    expect(reach(ROOK, fresh('day'), { flag: F.tour })).toContainEqual({ flag: F.tour });
    for (const phase of ['dusk', 'night', 'dawn'] as const) expect(offers(ROOK, fresh(phase), { flag: F.tour }), phase).toBeNull();
    // Once the rules are given, the tour is no longer on offer (the talk after them opens on his trust's node).
    expect(offers(ROOK, ctx('rook', { day: 2, flags: met('rook', 1, { [F.rules]: 1 }) }), { flag: F.tour })).toBeNull();
  });

  test('the tour stays on offer by day from every path the count talk can take, until it starts', () => {
    const start = (phase: TalkCtx['phase']) => ctx('rook', { phase, flags: met('rook') });
    const sets = (n: string, i: number, tourOf: Script = ROOK) => tourOf.nodes[n].replies[i].effects?.some((e) => 'flag' in e && e.flag === F.tour) ?? false;
    /** Every view reachable from the count talk by replies that go on (no end), each with whether a reply on show starts the tour. */
    const views = (phase: TalkCtx['phase']): { node: string; tour: boolean }[] => {
      const o = openTalk(ROOK, start(phase));
      if (o?.kind !== 'talk') throw new Error('no count talk');
      const out: { node: string; tour: boolean }[] = [];
      const seen = new Set<string>();
      const queue = [{ v: o.view, c: start(phase) }];
      while (queue.length > 0) {
        const { v, c } = queue.pop()!;
        if (seen.has(v.node)) continue;
        seen.add(v.node);
        out.push({ node: v.node, tour: v.replies.some((r) => sets(v.node, r.index)) });
        for (const r of v.replies) {
          const step = chooseReply(ROOK, v, r.index, c);
          if (step.view) queue.push({ v: step.view, c });
        }
      }
      return out;
    };
    const day = views('day');
    // The count node and the two nodes its questions lead to: every one of them offers the walk by day.
    expect(day.map((v) => v.node).sort()).toEqual(['rules', 'whoStarted', 'whyCount']);
    for (const v of day) expect(v.tour, `${v.node} by day`).toBe(true);
    for (const phase of ['dusk', 'night', 'dawn'] as const) for (const v of views(phase)) expect(v.tour, `${v.node} at ${phase}`).toBe(false);
  });

  test('the council is offered in Act 4, from the morning after the code, the exit and the box are done, and not before', () => {
    expect(actFor(council.flags, 40, true)).toBe(4);
    expect(reach(ROOK, council, { flag: F.council })).toContainEqual({ flag: F.council });
    // Not in the acts before it: the day the exit was done and a missing code or exit are Act 3 by actFor, and Act 3 has no council.
    for (const act of [1, 2, 3]) expect(offers(ROOK, { ...council, act }, { flag: F.council }), `act ${act}`).toBeNull();
    expect(actFor(council.flags, 1, true)).toBe(3);
    expect(actFor({ ...met('rook'), ...done('kill') }, 40, true)).toBe(3);
    // Asked once: after it, the choice, never the offer again.
    expect(offers(ROOK, { ...council, flags: { ...council.flags, [F.council]: 40 } }, { flag: F.council })).toBeNull();
    // SE-2: offered at the evening fire only, at dusk and into the night, when the four wayfinders are home.
    for (const phase of ['dusk', 'night'] as const) expect(offers(ROOK, { ...council, phase }, { flag: F.council }), phase).not.toBeNull();
    for (const phase of ['day', 'dawn'] as const) expect(offers(ROOK, { ...council, phase }, { flag: F.council }), phase).toBeNull();
  });

  test('SE-2: before the evening fire he says to come to it at dusk, and calls nothing: the pin to him is no dead end', () => {
    for (const phase of ['day', 'dawn'] as const) {
      const v = view(ROOK, { ...council, phase });
      expect(v.node, phase).toBe('councilLater');
      expect(ROOK.nodes.councilLater.lines.join(' ')).toMatch(/at the fire/);
      expect(ROOK.nodes.councilLater.lines.join(' ')).toMatch(/at dusk/);
      for (const r of v.replies) {
        const step = chooseReply(ROOK, v, r.index, { ...council, phase });
        expect(step.effects, r.text).toEqual([]);
        expect(step.view, r.text).toBeNull();
      }
    }
    // Once the council has been called, the choice stands at any hour, and this word is never said again.
    expect(view(ROOK, { ...council, phase: 'day', flags: { ...council.flags, [F.council]: 40 } }).node).toBe('choice');
  });

  test("the council's offer says the door is found and the box is open, and that it is all of them or nobody", () => {
    const o = openTalk(ROOK, council);
    if (o?.kind !== 'talk') throw new Error('no council offer');
    expect(o.view.node).toBe('councilOffer');
    expect(ROOK.nodes.councilOffer.lines).toEqual([
      'You found the door, {name}. And the box is open.',
      'Then we decide it here, all of us, at the fire.',
      'Twenty bullets, and twenty of us. It has to be all of us, or it is not leaving.',
    ]);
  });

  test('the choice is tomorrow night or not yet, at any hour; no Tonight; Not yet asks again (stage 6)', () => {
    const asked = (phase: TalkCtx['phase']): TalkCtx => ({ ...council, phase, flags: { ...council.flags, [F.council]: 40 } });
    for (const phase of ['day', 'dusk', 'night', 'dawn'] as const) {
      expect(offers(ROOK, asked(phase), { flag: TONIGHT }), `tonight at ${phase}`).toBeNull();
      expect(reach(ROOK, asked(phase), { flag: F.tomorrow }), `tomorrow at ${phase}`).toContainEqual({ flag: F.tomorrow });
      expect(view(ROOK, asked(phase)).replies.map((r) => r.text), phase).toEqual(['Tomorrow night.', 'Not yet.']);
    }
    const day = view(ROOK, asked('day'));
    const notYet = day.replies.find((r) => /not yet/i.test(r.text))!;
    const step = chooseReply(ROOK, day, notYet.index, asked('day'));
    expect(step.effects.filter((e) => 'flag' in e)).toEqual([]);
    expect(step.view).toBeNull();
    expect(view(ROOK, asked('day')).node).toBe(day.node); // asked again at the next talk
    // Tomorrow night goes on to his settled word, in the same talk.
    const tomorrow = day.replies.find((r) => r.text === 'Tomorrow night.')!;
    const chosen = chooseReply(ROOK, day, tomorrow.index, asked('day'));
    expect(chosen.effects).toContainEqual({ flag: F.tomorrow });
    expect(chosen.view?.node).toBe('settled');
    expect(ROOK.nodes.settled.lines).toEqual(['Tomorrow night, then. At dusk we walk to the door together.', 'Sleep tonight. Nobody sleeps tomorrow.']);
    // Chosen: the settled word at his next talk, the same a day later, and never the question again.
    for (const d of [40, 41]) {
      const after = { ...asked('day'), day: d, flags: { ...asked('day').flags, [F.tomorrow]: 40 } };
      expect(view(ROOK, after).node).toBe('settled');
    }
    // An old save's Tonight opens nothing of its own: the choice is put again.
    expect(view(ROOK, { ...asked('day'), flags: { ...asked('day').flags, [TONIGHT]: 40 } }).node).toBe(day.node);
  });

  test('before Act 4 he does not offer the council, at any trust, hour or day', () => {
    for (const c of sweep('rook', { [F.rules]: 1 }, [1, 2, 3])) expect(offers(ROOK, c, { flag: F.council })).toBeNull();
  });

  test('his lines on the rescue follow how it ended, and name nobody who is not in it', () => {
    const talk = (rescue: TalkCtx['rescue']) => textsOf(ROOK, ctx('rook', { act: 2, trust: 60, rescue, flags: { ...met('rook'), [F.rules]: 1, ...done('rescue') } })).join(' ');
    const home = talk('home'), lost = talk('lost'), left = talk('left');
    expect(home).toMatch(/\bIvo\b/);
    expect(lost).toMatch(/\bIvo\b/);
    expect(left).toMatch(/\bIvo\b/);
    expect(home).not.toBe(lost);
    expect(lost).not.toBe(left);
    // Home: he is back. Lost and left: he is not, and the leader does not say otherwise.
    expect(home).not.toMatch(/\b(we lost|never came back|is gone)\b/i);
    expect(lost + left).not.toMatch(/\bglad (he|Ivo) is (back|home)\b|brought him in/i);
  });
});

describe('Mara', () => {
  const T = CONFIG.RUNNER_TEST.day;
  const ready = ctx('mara', { day: T, flags: { ...met('mara'), 'mara.asked': 1, ...done('place') } });

  test('the test is hers to set from RUNNER_TEST.day (day 2), once you have a place, and not before or again', () => {
    expect(T).toBe(2);
    expect(TALK_SETS.mara).toEqual(expect.arrayContaining([F.test, { signal: 'firstRun' }]));
    expect(reach(MARA, ready, { flag: F.test })).toContainEqual({ flag: F.test });
    expect(offers(MARA, { ...ready, day: T - 1 }, { flag: F.test })).toBeNull();
    expect(offers(MARA, { ...ready, flags: { ...met('mara'), 'mara.asked': 1 } }, { flag: F.test })).toBeNull();
    expect(offers(MARA, { ...ready, flags: { ...ready.flags, [F.test]: T } }, { flag: F.test })).toBeNull();
    for (const day of [T, T + 1, 12, 30]) expect(offers(MARA, { ...ready, day }, { flag: F.test }), `day ${day}`).not.toBeNull();
  });

  test('the test is offered from its day whenever she was first met: day 1, or on its day', () => {
    for (const first of [1, T]) {
      const at = (day: number) => ctx('mara', { day, flags: { ...ready.flags, 'met.mara': first } });
      expect(reach(MARA, at(T), { flag: F.test }), `met on day ${first}`).toContainEqual({ flag: F.test });
    }
    const dayOne = ctx('mara', { day: T - 1, flags: { ...ready.flags, 'met.mara': 1 } });
    expect(offers(MARA, dayOne, { flag: F.test }), 'met on day 1, the day before').toBeNull();
  });

  test('the first run is offered the day after the pass, while it is not done, and that day only', () => {
    const passed = (day: number, more: Record<string, number> = {}): TalkCtx =>
      ctx('mara', { day, flags: { ...met('mara'), 'mara.asked': 1, [F.test]: 6, ...done('test'), ...more } });
    const pass = { [mission('test')]: 8 };
    expect(reach(MARA, passed(9, pass), { signal: 'firstRun' })).toContainEqual({ signal: 'firstRun' });
    expect(offers(MARA, passed(8, pass), { signal: 'firstRun' }), 'the day of the pass').toBeNull();
    expect(offers(MARA, passed(10, pass), { signal: 'firstRun' }), 'two days on').toBeNull();
    expect(offers(MARA, passed(9, { ...pass, [mission('firstrun')]: 9 }), { signal: 'firstRun' }), 'once it is done').toBeNull();
    // Never offered without the pass, whatever the day.
    for (const day of [1, 6, 9, 20]) expect(offers(MARA, ctx('mara', { day, flags: { ...met('mara'), 'mara.asked': 1 } }), { signal: 'firstRun' }), `day ${day}`).toBeNull();
    // By day only: at dusk the beat would turn the run down, so she does not offer it, and her evening node stands.
    for (const phase of ['dusk', 'night', 'dawn'] as const) {
      expect(offers(MARA, { ...passed(9, pass), phase }, { signal: 'firstRun' }), phase).toBeNull();
    }
    expect(view(MARA, { ...passed(9, pass), phase: 'dusk' }).lines.join(' ')).not.toMatch(/today you run/i);
    // On the day: she leads with it, and does not ask how fast you are again.
    expect(view(MARA, passed(9, pass)).lines.join(' ')).not.toMatch(/how fast are you/i);
  });

  test("her clinic's word and her 'no' are for those who are not yet runners (runner status, not act)", () => {
    const old = (flags: Record<string, number>, trust: number, act = 1) => textsOf(MARA, ctx('mara', { trust, act, day: 12, flags: { ...met('mara'), 'mara.asked': 1, ...flags } })).join(' ');
    // Before the test: both are there, and both are the clinic's (beta §7.8), never the 20-person runner's "your mouth".
    expect(old({}, 0)).toMatch(/if it's a cut/i);
    expect(old({}, 0)).toMatch(/the clinic is never empty/i);
    expect(old({}, 0)).not.toMatch(/the answer is no|mouth/i);
    // A runner (never in the beta), in any act, trust 0 as can be: neither.
    for (const act of [1, 2, 3, 4]) {
      const runner = old({ ...done('test') }, 0, act);
      expect(runner, `act ${act}`).not.toMatch(/if it's a cut/i);
      expect(runner, `act ${act}`).not.toMatch(/the clinic is never empty/i);
    }
  });

  test('she greets you by name once, in the three days after you give it, and not before', () => {
    const named = (day: number, more: Record<string, number> = {}) =>
      ctx('mara', { day, name: 'Ash', flags: { ...met('mara'), 'mara.asked': 1, name: 6, ...more } });
    const first = view(MARA, named(7));
    expect(first.lines.join(' ')).toContain('Ash');
    // Said once: its reply marks it, and the next talk is not the greeting.
    const effects = first.replies.flatMap((r) => chooseReply(MARA, first, r.index, named(7)).effects);
    const marks = effects.flatMap((e) => ('flag' in e ? [e.flag] : []));
    expect(marks.length).toBeGreaterThan(0);
    const after = view(MARA, named(7, Object.fromEntries(marks.map((m) => [m, 7]))));
    expect(after.node).not.toBe(first.node);
    // Not before a name, and not past the three days.
    expect(view(MARA, ctx('mara', { day: 7, flags: { ...met('mara'), 'mara.asked': 1 } })).lines.join(' ')).not.toContain('Ash');
    expect(view(MARA, named(11)).node).not.toBe(first.node);
  });

  test("her lines follow the rescue: Ivo home, Ivo gone, nothing yet", () => {
    // The rescue ended yesterday: her words on a hurt Ivo are for the days just after (UI-7), not for all of Act 2.
    const lead = (rescue: TalkCtx['rescue'], day = 18) =>
      view(MARA, { act: 2, rescue, day, trust: 30, flags: { ...met('mara'), 'mara.asked': 1, [F.test]: 1, ...done('rescue'), [mission('rescue')]: 17 } }).lines[0];
    expect(lead('home')).toMatch(/Ivo/);
    expect(lead('lost')).toMatch(/Ivo/);
    expect(lead('left')).toMatch(/Ivo/);
    expect(new Set([lead('home'), lead('lost'), lead('left'), lead('none')]).size).toBe(4);
    // The lines that need Ivo gone do not say it before there is an outcome.
    expect(lead('none')).not.toMatch(/Ivo/);
    // A fortnight on, still in Act 2, he is long on his feet, and she no longer speaks of his leg.
    for (const rescue of ['lost', 'left'] as const) expect(lead(rescue, 31), rescue).not.toMatch(/Ivo/);
  });

  test('her act lines never name a thing the story keeps for later', () => {
    // The test is Phase 3's; nothing she says in Acts 1 and 2 names the whisperers, the sealed zone or the socket.
    for (const c of sweep('mara', { 'mara.asked': 1, ...done('rescue') }, [1, 2])) {
      for (const text of textsOf(MARA, c)) expect(text, text).not.toMatch(/whisper|\bpages?\b|sealed|socket|glyph/i);
    }
  });
});

describe('Pell', () => {
  test("Pell's word on the map holds in Act 1 and leaves every day band its turn", () => {
    const pell = SCRIPTS.pell!;
    const extra = pell.everyday.filter((l) => !isBand(l.when));
    expect(extra).toHaveLength(1);
    expect(pell.everyday[0]).toBe(extra[0]); // ahead of the bands
    expect(extra[0].when?.act).toEqual([1]);
    // Her chart, never finished; the beta has no wayfinders to wait for (beta §7.8).
    expect(extra[0].text).toMatch(/chart/i);
    expect(extra[0].text).not.toMatch(/wayfinder/i);
    // Met on day 1 and talked to every day after: the word comes, never on the day she is met, and every band is heard.
    const leads = Array.from({ length: 12 }, (_, i) => view(pell, { day: i + 1, flags: met('pell') }).lines[0]);
    expect(leads[0]).not.toBe(extra[0].text);
    for (const l of pell.everyday) expect(leads, l.text).toContain(l.text);
    // Never past Act 1: a runner has the map.
    for (let day = 1; day <= 12; day++) expect(view(pell, { day, act: 2, flags: met('pell') }).lines[0]).not.toBe(extra[0].text);
  });

  test('her word that the map waits is for those who are not yet runners, in whatever act the story is in', () => {
    const extra = PELL.everyday[0];
    const lead = (flags: Record<string, number>, day: number) => view(PELL, { day, act: 1, flags: { ...met('pell'), ...flags } }).lines[0];
    expect(Array.from({ length: 6 }, (_, i) => lead({}, i + 1))).toContain(extra.text);
    expect(Array.from({ length: 6 }, (_, i) => lead({ ...done('test') }, i + 1))).not.toContain(extra.text);
  });

  test('the board is on offer after the first run, in the daytime, and a reply sends the signal', () => {
    expect(TALK_SETS.pell).toEqual([{ signal: 'board' }]);
    const after = (phase: TalkCtx['phase'], trust = 30) => ctx('pell', { phase, trust, day: 12, act: 2, flags: { ...met('pell'), ...done('firstrun') } });
    for (const trust of [0, 25, 50, 75]) expect(reach(PELL, after('day', trust), { signal: 'board' }), `trust ${trust}`).toContainEqual({ signal: 'board' });
    // Not before the first run, whatever the trust, and not in the dark: the board opens by day.
    for (const trust of [0, 25, 50, 75]) {
      expect(offers(PELL, ctx('pell', { trust, day: 12, flags: { ...met('pell'), ...done('test') } }), { signal: 'board' }), `trust ${trust}`).toBeNull();
    }
    for (const phase of ['night', 'dawn'] as const) expect(offers(PELL, after(phase), { signal: 'board' }), phase).toBeNull();
    // The board is a reply, not a forecast: nothing she says offers a forecast reply of her own.
    for (const text of Object.values(PELL.nodes).flatMap((n) => n.replies.map((r) => r.text))) expect(text, text).not.toMatch(/forecast/i);
  });

  test('a story offer left pending never shuts out the board, by day', () => {
    // The hand-over waits for the rescue to be over, from the morning after (it once came on day 12, before either).
    const pending: [string, Record<string, number>, number, number][] = [
      ['markOffer', { 'story.pell.1': 5 }, 60, 12],
      ['checkOffer', { 'story.pell.1': 5, 'story.pell.2': 6 }, 60, 12],
      ['handOffer', { 'story.pell.1': 5, 'story.pell.2': 6, 'story.pell.3': 7, ...done('rescue'), [F.lost]: 1 }, 90, 2],
    ];
    for (const [node, story, trust, day] of pending) {
      const c = ctx('pell', { trust, day, act: 3, rescue: F.lost in story ? 'lost' : 'none', flags: { ...met('pell'), ...done('firstrun'), ...story } });
      expect(view(PELL, c).node, node).toBe(node); // the offer is at the door
      expect(reach(PELL, c, { signal: 'board' }), node).toContainEqual({ signal: 'board' });
      expect(offers(PELL, { ...c, phase: 'night' }, { signal: 'board' }), `${node} at night`).toBeNull();
    }
  });

  test('"when you\'re out there" is not said to a runner back from a run, and the board does not shut out her ordinary talk', () => {
    const texts = (flags: Record<string, number>, trust: number) => textsOf(PELL, ctx('pell', { trust, day: 12, act: 2, flags: { ...met('pell'), ...flags } })).join(' ');
    expect(texts({}, 90)).toMatch(/when you're out there/i);
    expect(texts({}, 90)).not.toMatch(/wayfinder/i);
    expect(texts({ ...done('firstrun') }, 90)).not.toMatch(/when you're out there|when you're a wayfinder|until you're a wayfinder/i);
    // After the first run her ordinary talk is still reached: the board's node leads on to her words at every trust.
    for (const trust of [0, 25, 50, 75]) {
      const c = ctx('pell', { trust, day: 12, act: 2, flags: { ...met('pell'), ...done('firstrun') } });
      expect(textsOf(PELL, c).join(' '), `trust ${trust}`).toMatch(/count|chart|turn|sorry/i);
    }
  });

  test('she greets you by name once, in the three days after you give it', () => {
    const named = (day: number, more: Record<string, number> = {}) => ctx('pell', { day, name: 'Ash', flags: { ...met('pell'), name: 6, ...more } });
    const first = view(PELL, named(6));
    expect(first.lines.join(' ')).toContain('Ash');
    const marks = first.replies.flatMap((r) => chooseReply(PELL, first, r.index, named(6)).effects).flatMap((e) => ('flag' in e ? [e.flag] : []));
    expect(marks.length).toBeGreaterThan(0);
    expect(view(PELL, named(6, Object.fromEntries(marks.map((m) => [m, 6])))).node).not.toBe(first.node);
    expect(view(PELL, ctx('pell', { day: 6, flags: met('pell') })).lines.join(' ')).not.toContain('Ash');
    expect(view(PELL, named(10)).node).not.toBe(first.node);
  });

  test('her lines on the rescue follow how it ended, and never turn the chart into a code', () => {
    const talk = (rescue: TalkCtx['rescue']) => textsOf(PELL, ctx('pell', { act: 2, trust: 60, rescue, day: 18, flags: { ...met('pell'), ...done('rescue') } })).join(' ');
    expect(talk('home')).not.toBe(talk('lost'));
    for (const c of sweep('pell', { ...done('whisper') }, [1, 2, 3, 4])) {
      for (const text of textsOf(PELL, c)) expect(text, text).not.toMatch(/\bcode\b|stack(ed)? (of )?maps|glyph|overlay/i);
    }
  });

  test('her act lines never name a thing the story keeps for later', () => {
    for (const c of sweep('pell', { ...done('rescue') }, [1, 2])) {
      for (const text of textsOf(PELL, c)) expect(text, text).not.toMatch(/whisper|\bpages?\b|sealed|socket|glyph/i);
    }
  });
});

describe('the three together', () => {
  test('no Maze Runner names, nobody carved and crossed out, and no film staging', () => {
    for (const [id, s] of THREE) {
      const all = [
        ...Object.values(s.nodes).flatMap((n) => [...n.lines, ...n.replies.map((r) => r.text)]), ...s.everyday.map((l) => l.text),
        ...s.storyTopics.map((t) => t.topic),
      ].join('\n');
      expect(all, id).not.toMatch(/\bcarv\w*|cross\w* (out|off)|struck (out|through)/i);
      expect(all, id).not.toMatch(/\b(lab|laborator\w*|organi[sz]ation|experiment\w*|subjects?)\b/i);
    }
  });

  test('each keeps to at most 8 flags in all, the chains counting once (checkScript is the guard)', () => {
    for (const [, s] of THREE) expect(checkScript(s).filter((f) => /flags, more than/.test(f))).toEqual([]);
  });
});

describe('the follow-up lane (Task 27-31b)', () => {
  test("Rook's word on the nights in Act 3 is said once, whatever you answer, and then his own talk comes back", () => {
    const act3 = (more: Record<string, number> = {}) =>
      ctx('rook', { trust: 30, day: 25, act: 3, carrying: 'meal', flags: { ...met('rook'), [F.rules]: 1, [F.tour]: 1, ...done('rescue'), ...more } });
    const v = view(ROOK, act3());
    expect(v.node).toBe('watch');
    for (const r of v.replies) expect(chooseReply(ROOK, v, r.index, act3()).effects, r.text).toContainEqual({ flag: 'rook.watch' });
    for (const day of [26, 30, 39]) expect(view(ROOK, { ...act3({ 'rook.watch': 25 }), day }).node, `day ${day}`).not.toBe('watch');
    expect(view(ROOK, act3({ 'rook.watch': 25 })).node).toBe('known');
  });

  test('Mara speaks of an Ivo home as true whether you brought him in or he walked back alone', () => {
    const home = MARA.everyday.filter((l) => l.when?.rescue?.includes('home')).map((l) => l.text).join(' ');
    expect(home).not.toMatch(/you're the reason|you brought|carried/i);
  });

  /** Each script's someone from before. It once had two Bryns, Fen's and Mara's. */
  const FROM_BEFORE: readonly [NpcId, string][] = [['rook', 'Hester'], ['mara', 'Ansel'], ['pell', 'Garnet'], ['fen', 'Bryn']];
  /** Everything a script can say. */
  const textOf = (s: Script): string =>
    [...Object.values(s.nodes).flatMap((n) => [...n.lines, ...n.replies.map((r) => r.text)]), ...s.everyday.map((l) => l.text)].join(' ');
  const word = (name: string) => new RegExp(`\\b${name}\\b`);

  test('the people Rook, Mara, Pell and Fen speak of from before are nobody in the cast, nobody the player is sent to find, and nobody else\'s', () => {
    // Each is said in its own script and in no other: no two people's someone from before share a name.
    for (const [id, name] of FROM_BEFORE) {
      expect(textOf(SCRIPTS[id]!), `${id}: ${name}`).toMatch(word(name));
      for (const [other, s] of Object.entries(SCRIPTS)) if (other !== id) expect(textOf(s!), `${other} says ${name}`).not.toMatch(word(name));
      expect(CAST.map((d) => d.name), name).not.toContain(name);
      expect(textOf(SCRIPTS[id]!)).not.toMatch(new RegExp(`(look in on|go and see|find|visit) ${name}`, 'i'));
    }
    expect(new Set(FROM_BEFORE.map(([, name]) => name)).size).toBe(FROM_BEFORE.length);
    expect(textOf(ROOK) + textOf(MARA)).not.toMatch(/\bHale\b|\bWick\b/);
    expect(textOf(MARA)).not.toMatch(/\bBryn\b/);
  });

  test('and none of them is a name the entry may suggest, or a letter away from a cast name, a suggestion or each other', () => {
    // It once had a Nell, which the entry can suggest as the player's own name, and a Marl, a letter from Mara.
    const near = (a: string, b: string): boolean => {
      // Levenshtein distance at most 1, case-blind.
      const x = a.toLowerCase(), y = b.toLowerCase();
      const row = Array.from({ length: y.length + 1 }, (_, j) => j);
      for (let i = 1; i <= x.length; i++) {
        let prev = row[0];
        row[0] = i;
        for (let j = 1; j <= y.length; j++) {
          const keep = row[j];
          row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (x[i - 1] === y[j - 1] ? 0 : 1));
          prev = keep;
        }
      }
      return row[y.length] <= 1;
    };
    const others = [...CAST.map((d) => d.name), ...NAME_SUGGESTIONS];
    for (const [id, name] of FROM_BEFORE) {
      for (const o of others) expect(near(name, o), `${name} and ${o}`).toBe(false);
      for (const [otherId, o] of FROM_BEFORE) if (otherId !== id) expect(near(name, o), `${name} and ${o}`).toBe(false);
    }
    for (const s of Object.values(SCRIPTS)) expect(textOf(s!), s!.npc).not.toMatch(/\bNell\b|\bMarl\b/);
  });

  test("Rook's word on how the rescue ended is said once, whichever way it ended, and then his own talk comes back", () => {
    const act2 = (rescue: TalkCtx['rescue'], more: Record<string, number> = {}) =>
      ctx('rook', { trust: 30, day: 17, act: 2, rescue, carrying: 'meal', flags: { ...met('rook'), [F.rules]: 1, [F.tour]: 1, ...done('rescue'), ...more } });
    for (const [rescue, hub] of [['home', 'ivoBack'], ['lost', 'ivoLost'], ['left', 'ivoLeft']] as const) {
      const v = view(ROOK, act2(rescue));
      expect(v.node, rescue).toBe(hub);
      for (const r of v.replies) expect(chooseReply(ROOK, v, r.index, act2(rescue)).effects, `${rescue}: ${r.text}`).toContainEqual({ flag: 'rook.ivo' });
      expect(view(ROOK, act2(rescue, { 'rook.ivo': 17 })).node, rescue).toBe('known');
    }
  });
});

describe('the final review (lane W): the rescue, true on every path (B1 Important 1 to 6)', () => {
  const story = { 'story.pell.1': 5, 'story.pell.2': 6, 'story.pell.3': 7 };
  const want = { flag: 'story.pell.4' };
  /** Each way the rescue ends, by its flags, all set on day 16. */
  const ENDS: [string, TalkCtx['rescue'], Record<string, number>][] = [
    ['brought home', 'home', { [F.found]: 16, [F.help]: 16, [F.helped]: 16, [F.home]: 16 }],
    ['home alone', 'home', { [F.found]: 15, [F.help]: 15, [F.helped]: 16, [F.home]: 16, 'rescue.alone': 16 }],
    ['lost', 'lost', { [F.found]: 16, [F.helped]: 16, [F.lost]: 16 }],
    ['left', 'left', { [F.found]: 16, [F.leave]: 16, [F.left]: 16 }],
  ];
  /** Pell at her close level, her story at step 3, on `day`, the act as actFor reads it. */
  const pell = (day: number, rescue: TalkCtx['rescue'], more: Record<string, number> = {}) => {
    const flags = { ...met('pell'), ...done('firstrun'), ...story, ...more };
    return ctx('pell', { trust: 90, day, act: actFor(flags, day, true), rescue, flags });
  };
  /** What she says once you take up her offer. */
  const handover = (c: TalkCtx): string => {
    const v = view(PELL, c);
    const go = PELL.nodes[v.node].replies.find((r) => r.text === 'Go on.');
    if (!go || go.next === 'end') throw new Error(`no hand-over at ${v.node}`);
    return PELL.nodes[go.next].lines.join(' ');
  };

  test("Pell's last step waits until her sheet can exist: from the morning after the rescue ended", () => {
    // Before the rescue ends, however long the wait and whatever her trust.
    for (const day of [12, 22, 30]) expect(offers(PELL, pell(day, 'none'), want), `day ${day}`).toBeNull();
    for (const [how, rescue, flags] of ENDS) {
      const ended = { ...flags, [mission('rescue')]: 16 };
      // Over, but on the rescue's own day.
      expect(offers(PELL, pell(16, rescue, ended), want), `${how}, the same day`).toBeNull();
      // From the morning after, whichever way it ended.
      for (const day of [17, 30]) expect(reach(PELL, pell(day, rescue, ended), want), `${how}, day ${day}`).not.toBeNull();
    }
  });

  test('the hand-over is paced by the rescue, not by the calendar: the rescue done on day 9, offered from day 10', () => {
    const ended = { [F.found]: 9, [F.helped]: 9, [F.lost]: 9, [mission('rescue')]: 9 };
    expect(offers(PELL, pell(9, 'lost', ended), want), 'day 9').toBeNull();
    expect(reach(PELL, pell(10, 'lost', ended), want), 'day 10').not.toBeNull();
  });

  test('on a brought-home Ivo, whose forecast the board already holds, her sheet is one to check it by; on the rest, it is the forecast itself', () => {
    for (const [how, rescue, flags] of ENDS) {
      const said = handover(pell(17, rescue, { ...flags, [mission('rescue')]: 16 }));
      if (how === 'brought home') {
        expect(said, how).toMatch(/already/);
        expect(said, how).not.toMatch(/as soon as it's drawn/);
      } else {
        expect(said, how).toMatch(/the sheet itself/);
        expect(said, how).not.toMatch(/already/);
      }
    }
  });
});

describe('the final review (lane W): the minor lines (B1 Minor 1 to 9)', () => {
  test("anyone met late who asks to see the chart is not told no: it is never finished, and nobody is a wayfinder", () => {
    for (const [who, flags, runner] of [['a runner', done('firstrun'), true], ['a newcomer', {}, false]] as const) {
      const c = ctx('pell', { day: LATE_MEETING_DAY + 6, act: runner ? 2 : 1, trust: 30, flags });
      const v = view(PELL, c);
      expect(v.node, who).toBe('lateIntro');
      const ask = PELL.nodes[v.node].replies.find((r) => r.text === 'Can I see the chart?')!;
      const answer = PELL.nodes[ask.next];
      const said = answer.lines.join(' ');
      expect(said, who).toMatch(/never finished/);
      expect(said, who).not.toMatch(/wayfinder/i);
      expect(said, who).not.toMatch(/\bNo\b|Not yet/);
      const after = { ...c, flags: { ...flags, 'met.pell': c.day } };
      const board = answer.replies.filter((r) => holds(r.when, after) && (r.effects ?? []).some((e) => 'signal' in e && e.signal === 'board'));
      expect(board.length, who).toBe(runner ? 1 : 0);
    }
  });

  test("Rook's word once the night is settled sends nobody to Ewan for brands: the final brings its own", () => {
    expect(ROOK.nodes.settled.lines.join(' ')).not.toMatch(/Ewan|firebrand|brand/i);
  });

  test("Mara's Act 2 lines before the rescue are true after a first run on your own, without her", () => {
    const before = MARA.everyday.filter((l) => l.when?.act?.includes(2) && l.when.rescue?.includes('none')).map((l) => l.text);
    expect(before.length).toBeGreaterThanOrEqual(2);
    for (const l of before) expect(l, l).not.toMatch(/with me|I showed you|I taught you/i);
  });
});

describe("the final review (lane W): the rescue's hint", () => {
  test("Mara, before the rescue, tells a runner to stay out late in their own zone now and then, and names nobody", () => {
    const before = MARA.everyday.filter((l) => JSON.stringify(l.when) === JSON.stringify({ act: [2], rescue: ['none'] })).map((l) => l.text);
    const hint = before.filter((l) => /\blate\b/i.test(l) && /\bown zone\b/i.test(l));
    expect(hint).toHaveLength(1);
    expect(hint[0]).not.toMatch(/\b(Ivo|Cass|Oren|missing|lost|doesn't come back|won't come back|didn't come back)\b/i);
    // Heard in Act 2 before the rescue, in turn with her other lines there.
    const heard = new Set([8, 9, 10, 11, 12, 13].map((day) => view(MARA, { act: 2, day, trust: 30, flags: { ...met('mara'), 'mara.asked': 1, [F.test]: 1, ...done('firstrun') } }).lines[0]));
    expect(heard.has(hint[0])).toBe(true);
  });
});

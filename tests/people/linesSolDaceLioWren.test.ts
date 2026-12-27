import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { NpcId } from '../../src/people/cast';
import { SCRIPTS } from '../../src/people/lines';
import { newPeople } from '../../src/people/state';
import { TALK_LIMITS, checkScript, chooseReply, offers, openTalk, type Cond, type Script, type TalkCtx } from '../../src/people/talk';
import { FRAGMENTS } from '../../src/story/fragments';
import { F, TALK_SETS, heard, mission } from '../../src/story/ids';

// Task 29: the writing for Sol and the three whisperers (Dace, Lio, Wren), and the six overheard fragments.

const GROUP = ['sol', 'dace', 'lio', 'wren'] as const satisfies readonly NpcId[];
const WHISPERERS = ['dace', 'lio', 'wren'] as const satisfies readonly NpcId[];
const NAMES = { dace: 'Dace', lio: 'Lio', wren: 'Wren' } as const;

const ctx = (npc: NpcId, o: Partial<TalkCtx> = {}): TalkCtx => ({
  npc, trust: 30, day: 1, act: 1, phase: 'day', flags: {}, carrying: null, meeting: false, dutyToday: false,
  name: null, rescue: 'none', stores: newPeople().stores, ...o,
});
/** Flags all set on `day`. */
const set = (day: number, ...names: string[]): Record<string, number> => Object.fromEntries(names.map((n) => [n, day]));
const script = (id: NpcId): Script => SCRIPTS[id]!;

/** The spoken text of a script: its nodes' lines and replies, its everyday, silent and caught lines. */
const said = (s: Script): string[] => [
  ...Object.values(s.nodes).flatMap((n) => [...n.lines, ...n.replies.map((r) => r.text)]),
  ...s.everyday.map((l) => l.text),
  ...(s.silent?.lines ?? []),
  ...(s.caught ?? []),
];

/** Whether a condition keeps what it gates until the player has overheard something: a heard fragment, or the missions. */
const heardGate = (c: Cond | undefined): boolean => {
  if (!c) return false;
  const names = [c.flag, c.since?.flag, c.within?.flag, ...(c.allFlags ?? [])];
  return names.some((f) => f !== undefined && /^heard\./.test(f));
};

/** Every text a script can say with no fragment heard: nothing behind a heard.* gate on any way to it. */
const saidBeforeHearing = (s: Script): string[] => {
  const out: string[] = [];
  const reached = new Set<string>();
  const queue: string[] = s.openers.filter((o) => !heardGate(o.when)).map((o) => o.node);
  while (queue.length > 0) {
    const id = queue.pop()!;
    if (reached.has(id) || !s.nodes[id]) continue;
    reached.add(id);
    out.push(...s.nodes[id].lines);
    for (const r of s.nodes[id].replies) {
      if (heardGate(r.when)) continue;
      out.push(r.text);
      if (r.next !== 'end') queue.push(r.next);
    }
  }
  for (const l of s.everyday) if (!heardGate(l.when)) out.push(l.text);
  if (s.silent && !heardGate(s.silent.when)) out.push(...s.silent.lines);
  return [...out, ...(s.caught ?? [])];
};

test('every script passes checkScript', () => {
  for (const id of GROUP) expect(checkScript(script(id)), id).toEqual([]);
});

test('no line over TALK_LIMITS.line, and no reply over TALK_LIMITS.reply', () => {
  for (const id of GROUP) {
    const s = script(id);
    const lines = [
      ...Object.values(s.nodes).flatMap((n) => n.lines), ...s.everyday.map((l) => l.text), ...(s.silent?.lines ?? []), ...(s.caught ?? []),
    ];
    for (const l of lines) expect(l.replaceAll('{name}', 'N'.repeat(CONFIG.NAME.max)).length, `${id}: ${l}`).toBeLessThanOrEqual(TALK_LIMITS.line);
    for (const r of Object.values(s.nodes).flatMap((n) => n.replies)) {
      expect(r.text.replaceAll('{name}', 'N'.repeat(CONFIG.NAME.max)).length, `${id}: ${r.text}`).toBeLessThanOrEqual(TALK_LIMITS.reply);
    }
  }
});

describe('Sol', () => {
  test('Sol says nothing before the rescue', () => {
    const sol = SCRIPTS.sol!;
    // No common set: no intro, no day lines, nothing to choose.
    expect(sol.everyday).toEqual([]);
    expect(sol.silent?.lines).toHaveLength(3);
    for (const trust of [0, 30, 60, 90]) {
      for (const phase of ['day', 'dusk'] as const) {
        expect(openTalk(sol, ctx('sol', { trust, phase, carrying: 'meal' }))?.kind).toBe('silent');
      }
    }
    // His three lines in turn, day by day.
    const lines = [1, 2, 3, 4].map((day) => openTalk(sol, ctx('sol', { day })));
    expect(lines).toEqual([...sol.silent!.lines, sol.silent!.lines[0]].map((line) => ({ kind: 'silent', line })));
    // After the rescue, a conversation (Phase 4 writes it: the placeholder of 2 lines and 2 replies is gone).
    const after = openTalk(sol, ctx('sol', { day: 15, flags: { rescue: 15 } }));
    expect(after?.kind).toBe('talk');
    if (after?.kind !== 'talk') return;
    expect(after.view.lines.length).toBeGreaterThanOrEqual(2);
    expect(after.view.replies.length).toBeGreaterThanOrEqual(2);
    expect(sol.storyTopics.map((t) => t.step)).toEqual([2, 3, 4]);
  });

  test('he stays silent whenever Ivo was left (no rescue flag), however far the story has run', () => {
    const sol = script('sol');
    const flags = set(30, F.left, F.tip, heard(1), heard(4), 'story.sol.2');
    for (const act of [2, 3, 4]) expect(openTalk(sol, ctx('sol', { day: 30, act, flags }))?.kind, `act ${act}`).toBe('silent');
  });

  test('the first words differ when Ivo was lost and when he was brought home', () => {
    const sol = script('sol');
    const home = openTalk(sol, ctx('sol', { day: 16, act: 2, name: 'Robin', flags: set(15, F.helped, F.home) }));
    const lost = openTalk(sol, ctx('sol', { day: 16, act: 2, name: 'Robin', flags: set(15, F.helped, F.lost) }));
    if (home?.kind !== 'talk' || lost?.kind !== 'talk') throw new Error('Sol should talk after either rescue that keeps you out there');
    expect(home.view.lines).not.toEqual(lost.view.lines);
    expect(home.view.lines.join(' ')).toContain('Robin');
    expect(lost.view.lines.join(' ')).toContain('Robin');
    // Neither says a thing that is false of the other branch.
    expect(lost.view.lines.join(' ')).not.toMatch(/home safe|brought him back/i);
  });

  test('his story runs three steps, one a day, the last behind a heard fragment and Act 3', () => {
    const sol = script('sol');
    const step = (n: number): string => `story.sol.${n}`;
    const base = { rescue: 15 };
    // Step 2 straight after the rescue; step 3 the day after step 2; step 4 the day after step 3, Act 3, one fragment heard.
    expect(offers(sol, ctx('sol', { day: 15, act: 2, flags: base }), { flag: step(2) })).not.toBeNull();
    const two = { ...base, [step(2)]: 15 };
    expect(offers(sol, ctx('sol', { day: 15, act: 2, flags: two }), { flag: step(3) }), 'not the same day').toBeNull();
    expect(offers(sol, ctx('sol', { day: 16, act: 2, flags: two }), { flag: step(3) })).not.toBeNull();
    const three = { ...two, [step(3)]: 16 };
    expect(offers(sol, ctx('sol', { day: 17, act: 3, flags: three }), { flag: step(4) }), 'no fragment heard').toBeNull();
    expect(offers(sol, ctx('sol', { day: 17, act: 2, flags: { ...three, [heard(1)]: 17 } }), { flag: step(4) }), 'not Act 3').toBeNull();
    expect(offers(sol, ctx('sol', { day: 16, act: 3, flags: { ...three, [heard(1)]: 16 } }), { flag: step(4) }), 'the same day').toBeNull();
    expect(offers(sol, ctx('sol', { day: 17, act: 3, flags: { ...three, [heard(1)]: 17 } }), { flag: step(4) })).not.toBeNull();
    // Each step is a story step for Sol's trust.
    for (const n of [2, 3, 4]) {
      const replies = Object.values(sol.nodes).flatMap((nd) => nd.replies).filter((r) => r.effects?.some((e) => 'flag' in e && e.flag === step(n)));
      expect(replies.length, `step ${n}`).toBeGreaterThan(0);
      for (const r of replies) expect(r.effects, `step ${n}: ${r.text}`).toContainEqual({ trust: 'storyStep' });
    }
  });

  test('the last step tells what he knows, sets sol.told and plays storySol', () => {
    const sol = script('sol');
    const replies = Object.values(sol.nodes).flatMap((nd) => nd.replies).filter((r) => r.effects?.some((e) => 'flag' in e && e.flag === F.told));
    expect(replies.length).toBeGreaterThan(0);
    for (const r of replies) {
      expect(r.effects).toContainEqual({ scene: 'storySol' });
      expect(r.effects).toContainEqual({ flag: 'story.sol.4' });
    }
    const flags = set(17, F.helped, F.home, 'story.sol.2', 'story.sol.3', heard(1));
    expect(offers(sol, ctx('sol', { day: 18, act: 3, flags }), { flag: F.told })).not.toBeNull();
  });

  test('he names the three only once a fragment is heard', () => {
    const sol = script('sol');
    const early = saidBeforeHearing(sol).join('\n');
    for (const n of Object.values(NAMES)) expect(early, n).not.toContain(n);
    // The step that tells where the pages went does name them.
    expect(said(sol).join('\n')).toMatch(/Dace/);
    expect(said(sol).join('\n')).toMatch(/Lio/);
    expect(said(sol).join('\n')).toMatch(/Wren/);
  });

  test('nothing before Act 3 mentions pages or a sealed zone, and he is never idle for lack of an opener', () => {
    const sol = script('sol');
    for (const act of [1, 2]) {
      for (const flags of [set(15, F.helped), set(15, F.helped, 'story.sol.2'), set(15, F.helped, 'story.sol.2', 'story.sol.3')]) {
        const t = openTalk(sol, ctx('sol', { day: 18, act, flags }));
        if (t?.kind !== 'talk') throw new Error('no talk');
        expect(t.view.lines.join(' '), `act ${act}`).not.toMatch(/\bpages?\b|\bsealed\b/i);
      }
    }
    // After the rescue, every act has something to say once the story is told.
    for (const act of [2, 3, 4]) {
      const flags = set(20, F.helped, 'story.sol.2', 'story.sol.3', 'story.sol.4', F.told, heard(1));
      expect(openTalk(sol, ctx('sol', { day: 25, act, flags }))?.kind, `act ${act}`).toBe('talk');
    }
  });
});

describe('the whisperers', () => {
  test('Dace and Wren give their page for trust (level 2, Act 3), and Lio holds none', () => {
    for (const [id, flag] of [['dace', F.pageDace], ['wren', F.pageWren]] as const) {
      const s = script(id);
      const met = set(1, `met.${id}`);
      const asked = (o: Partial<TalkCtx>): number[] | null => offers(s, ctx(id, { day: 25, act: 3, flags: met, ...o }), { flag });
      for (const trust of [50, 60, 90]) expect(asked({ trust }), `${id}: trust ${trust}`).not.toBeNull();
      expect(asked({ trust: 49 }), `${id}: level 1`).toBeNull();
      expect(asked({ trust: 60, act: 2 }), `${id}: Act 2`).toBeNull();
      expect(asked({ trust: 60, flags: { ...met, [flag]: 24 } }), `${id}: already given`).toBeNull();
    }
    const lio = script('lio');
    const names = JSON.stringify(lio);
    expect(names).not.toMatch(/page\.|confront\./);
    expect(TALK_SETS.lio).toBeUndefined();
  });

  test('the page opens on a talk, with no reply needed to start it, and says "page" only in Act 3 and later', () => {
    for (const id of ['dace', 'wren'] as const) {
      const s = script(id);
      const early = openTalk(s, ctx(id, { day: 12, act: 2, trust: 60, flags: set(1, `met.${id}`) }));
      if (early?.kind !== 'talk') throw new Error(`${id}: no talk`);
      expect(early.view.lines.join(' '), id).not.toMatch(/\bpages?\b/i);
      const late = openTalk(s, ctx(id, { day: 25, act: 3, trust: 60, flags: set(1, `met.${id}`) }));
      if (late?.kind !== 'talk') throw new Error(`${id}: no talk`);
      expect(late.view.lines.join(' '), id).toMatch(/\bpage\b/i);
    }
  });

  test('confronting: four fragments and what Sol told you, or all six, at any trust; each costs confront trust', () => {
    for (const [id, flag] of [['dace', F.confrontDace], ['wren', F.confrontWren]] as const) {
      const s = script(id);
      const met = set(1, `met.${id}`);
      const base = (flags: Record<string, number>, trust = 30) => offers(s, ctx(id, { day: 28, act: 3, trust, flags: { ...met, ...flags } }), { flag });
      for (const trust of [0, 25]) {
        expect(base(set(27, heard(1), heard(2), heard(3), heard(4), F.told), trust), `${id}: 4 + Sol at ${trust}`).not.toBeNull();
        expect(base(set(27, ...[1, 2, 3, 4, 5, 6].map(heard)), trust), `${id}: all six at ${trust}`).not.toBeNull();
      }
      // From trust level 2 in Act 3 the page is simply handed over the next time you come, so nobody needs to confront.
      expect(base(set(27, ...[1, 2, 3, 4, 5, 6].map(heard)), 55), `${id}: level 2`).toBeNull();
      expect(base(set(27, heard(1), heard(2), heard(3), heard(4))), `${id}: four, and Sol silent`).toBeNull();
      expect(base(set(27, heard(1), heard(2), heard(3), F.told)), `${id}: three and Sol`).toBeNull();
      expect(base(set(27, ...[1, 2, 3, 4, 5].map(heard))), `${id}: five`).toBeNull();
      expect(base({}), `${id}: nothing`).toBeNull();
      // Once the page is handed over, it cannot be had twice.
      // `page.<id>` marks it handed over, whether it was asked for or taken; the confrontation sets both flags.
      expect(base(set(27, ...[1, 2, 3, 4, 5, 6].map(heard), flag, `page.${id}`)), `${id}: once`).toBeNull();
      expect(base(set(27, ...[1, 2, 3, 4, 5, 6].map(heard), `page.${id}`)), `${id}: already given for trust`).toBeNull();
      // The reply itself costs trust and hands the page over.
      const flags = { ...met, ...set(27, ...[1, 2, 3, 4, 5, 6].map(heard)) };
      const c = ctx(id, { day: 28, act: 3, flags });
      const path = offers(s, c, { flag })!;
      const opened = openTalk(s, c);
      if (opened?.kind !== 'talk') throw new Error(`${id}: no talk`);
      let effects: unknown[] = [];
      let at = opened.view;
      for (const i of path) {
        const r = chooseReply(s, at, i, c);
        effects = r.effects;
        if (r.view === null) break;
        at = r.view;
      }
      expect(effects, id).toContainEqual({ trust: 'confront' });
      expect(effects, id).toContainEqual({ flag });
      expect(effects, id).toContainEqual({ flag: `page.${id}` });
    }
  });

  test('the story runs three or four steps, each a story step, each after the one before', () => {
    for (const id of WHISPERERS) {
      const s = script(id);
      const step = (n: number): string => `story.${id}.${n}`;
      const met = `met.${id}`;
      // The page, where they hold one, is handed over on the first talk at level 2 in Act 3, ahead of the steps.
      const flagsAfter = (n: number, day: number): Record<string, number> => ({
        [met]: 1, [`page.${id}`]: 1, ...Object.fromEntries(Array.from({ length: n }, (_, i) => [step(i + 1), day - 1])),
      });
      const asked = (n: number, o: Partial<TalkCtx>) => offers(s, ctx(id, { trust: 60, ...o }), { flag: step(n) });
      // Step 1 is Phase 2's, offered by a reply the player picks; steps 2 to 4 follow in order, one a day, in Act 3.
      expect(asked(1, { day: 12, act: 2, flags: flagsAfter(0, 12) }), `${id}: step 1`).not.toBeNull();
      for (const n of [2, 3, 4]) {
        expect(asked(n, { day: 25, act: 3, flags: flagsAfter(n - 1, 25) }), `${id}: step ${n}`).not.toBeNull();
        expect(asked(n, { day: 25, act: 3, flags: flagsAfter(n - 2, 25) }), `${id}: step ${n} out of order`).toBeNull();
        expect(asked(n, { day: 25, act: 2, flags: flagsAfter(n - 1, 25) }), `${id}: step ${n} before Act 3`).toBeNull();
        expect(asked(n, { day: 25, act: 3, flags: { ...flagsAfter(n - 1, 25), [step(n - 1)]: 25 } }), `${id}: step ${n} the same day`).toBeNull();
      }
      // Each step's replies mark it and its trust.
      for (const n of [1, 2, 3, 4]) {
        const replies = Object.values(s.nodes).flatMap((nd) => nd.replies).filter((r) => r.effects?.some((e) => 'flag' in e && e.flag === step(n)));
        expect(replies.length, `${id}: step ${n}`).toBeGreaterThan(0);
        for (const r of replies) expect(r.effects, `${id}: step ${n}: ${r.text}`).toContainEqual({ trust: 'storyStep' });
      }
      expect(s.storyTopics.map((t) => t.step)).toEqual([2, 3, 4]);
    }
  });

  test('the steps need trust: level 1 for the second, level 2 for the others', () => {
    for (const id of WHISPERERS) {
      const s = script(id);
      const flags = (n: number) => ({ [`met.${id}`]: 1, [`page.${id}`]: 1, ...Object.fromEntries(Array.from({ length: n }, (_, i) => [`story.${id}.${i + 1}`, 23])) });
      const asked = (n: number, trust: number) => offers(s, ctx(id, { day: 25, act: 3, trust, flags: flags(n - 1) }), { flag: `story.${id}.${n}` });
      expect(asked(2, 10), `${id}: step 2 at level 0`).toBeNull();
      expect(asked(2, 30), `${id}: step 2 at level 1`).not.toBeNull();
      for (const n of [3, 4]) {
        expect(asked(n, 30), `${id}: step ${n} at level 1`).toBeNull();
        expect(asked(n, 55), `${id}: step ${n} at level 2`).not.toBeNull();
      }
    }
  });

  test('Lio greets you by name, once, in the days after you are named', () => {
    const lio = script('lio');
    const days = CONFIG.STORY.greetDays;
    const met = set(1, 'met.lio');
    const greeting = (o: Partial<TalkCtx>) => {
      const t = openTalk(lio, ctx('lio', { name: 'Robin', ...o }));
      if (t?.kind !== 'talk') throw new Error('no talk');
      return t.view;
    };
    const named = { ...met, name: 6 };
    const hello = greeting({ day: 6, flags: named });
    expect(hello.lines.join(' ')).toContain('Robin');
    expect(greeting({ day: 6 + days, flags: named }).lines).toEqual(hello.lines);
    expect(greeting({ day: 6 + days + 1, flags: named }).lines).not.toEqual(hello.lines);
    expect(greeting({ day: 6, flags: met }).lines).not.toEqual(hello.lines); // not named yet
    // Said once: a reply marks it.
    const r = chooseReply(lio, hello, hello.replies[0].index, ctx('lio', { day: 6, flags: named }));
    const marks = r.effects.filter((e) => 'flag' in e);
    expect(marks).toHaveLength(1);
    const after = greeting({ day: 7, flags: { ...named, ...Object.fromEntries(marks.map((e) => [(e as { flag: string }).flag, 6])) } });
    expect(after.lines).not.toEqual(hello.lines);
  });

  test('they react to how the rescue ended, in Act 2, each in their own way', () => {
    for (const id of WHISPERERS) {
      const s = script(id);
      const lead = (rescue: TalkCtx['rescue']): string => {
        // The rescue ended yesterday (its mission's day): Wren's words on a hurt Ivo are for the days just after (UI-7).
        const flags = { ...set(1, `met.${id}`), ...(rescue === 'none' ? {} : { [mission('rescue')]: 16 }) };
        const t = openTalk(s, ctx(id, { day: 17, act: 2, trust: 30, rescue, flags }));
        if (t?.kind !== 'talk') throw new Error(`${id}: no talk`);
        return t.view.lines[0];
      };
      const home = lead('home'), lost = lead('lost'), left = lead('left'), none = lead('none');
      expect(home, id).not.toBe(none);
      expect(lost, id).not.toBe(none);
      expect(home, id).not.toBe(lost);
      expect(lost, id).toBe(left); // Ivo is dead either way: one reaction
      // No reaction after Act 2: the story has moved on.
      const later = openTalk(s, ctx(id, { day: 30, act: 3, trust: 30, rescue: 'home', flags: set(1, `met.${id}`) }));
      if (later?.kind !== 'talk') throw new Error(`${id}: no talk`);
      expect(later.view.lines[0], id).not.toBe(home);
    }
  });

  test('each has lines of their own for Acts 2, 3 and 4', () => {
    for (const id of WHISPERERS) {
      const s = script(id);
      const leads = [2, 3, 4].map((act) => {
        const t = openTalk(s, ctx(id, { day: 30, act, trust: 30, flags: set(1, `met.${id}`) }));
        if (t?.kind !== 'talk') throw new Error(`${id}: no talk`);
        return t.view.lines[0];
      });
      expect(new Set(leads).size, id).toBe(3);
    }
  });

  test('no whisperer names another before a fragment is heard, and none of the three tells of a lab, an organisation or a test', () => {
    for (const id of WHISPERERS) {
      const text = saidBeforeHearing(script(id)).join('\n');
      for (const other of WHISPERERS) if (other !== id) expect(text, `${id} names ${other}`).not.toContain(NAMES[other]);
    }
    for (const id of GROUP) {
      for (const t of said(script(id))) {
        expect(t, `${id}: ${t}`).not.toMatch(/\b(labs?|laborator\w+|organi[sz]ations?|experiments?|subjects?|scientists?)\b|it was (all )?(just )?a test/i);
      }
    }
  });

  test("Wren's jar is buttons, never names carved or crossed out", () => {
    const wren = script('wren');
    const all = said(wren).join('\n');
    expect(all).toMatch(/button/i);
    expect(all).not.toMatch(/carv|cross(ed)? (them |it |him |her )?(out|off)|scratch|engrav|etch|\bscor(e|ed|ing)\b|struck (out|through)|\bnames\b/i);
  });

  test('the cold and curt behaviour of Phase 2 is untouched: they walk off when caught', () => {
    for (const id of WHISPERERS) {
      const s = script(id);
      expect(s.caught, id).toHaveLength(2);
      expect(s.openers.some((o) => o.when.meeting !== undefined), id).toBe(false);
    }
  });
});

describe('the six overheard fragments', () => {
  test('there are exactly CONFIG.OVERHEAR.fragments of them, each plain and at most 200 characters', () => {
    expect(FRAGMENTS).toHaveLength(CONFIG.OVERHEAR.fragments);
    for (const f of FRAGMENTS) {
      expect(f.trim(), f).toBe(f);
      expect(f.length, f).toBeGreaterThan(30);
      expect(f.length, f).toBeLessThanOrEqual(200);
    }
    expect(new Set(FRAGMENTS).size).toBe(FRAGMENTS.length);
  });

  test('they carry your pages, the grown-over door, the root that burns, and which wall (stage 6)', () => {
    const all = FRAGMENTS.join('\n');
    // The first four carry all of it, so a player who stops there has it (the confrontation still needs four and Sol).
    const four = FRAGMENTS.slice(0, CONFIG.OVERHEAR.needed).join('\n');
    for (const text of [all, four]) {
      expect(text).toMatch(/\bsealed\b/i);
      expect(text).toMatch(/\broot\b/i);
      expect(text).toMatch(/\bburn/i);
      expect(text).toMatch(/wrote it on the way in/);
    }
    expect(FRAGMENTS[2]).toContain('only one of them is over that door');
    for (const f of FRAGMENTS) expect(f, f).not.toMatch(/socket|kill one|sheets that morning/i);
  });

  test('they name nobody, and give away no lab, organisation or test', () => {
    for (const f of FRAGMENTS) {
      expect(f, f).not.toMatch(/\b(Dace|Lio|Wren|Sol|Rook|Kit|Ewan|Ivo|Mara)\b/);
      expect(f, f).not.toMatch(/\b(labs?|laborator\w+|organi[sz]ations?|experiments?|subjects?|scientists?)\b|it was (all )?(just )?a test/i);
    }
  });
});

describe('your own pages (stage 6, spec 5.4)', () => {
  test('the old story is gone: no hut, no boards, no writer before Mara, no socket', () => {
    for (const id of GROUP) expect(JSON.stringify(script(id)), id).not.toMatch(/that hut|under (the|those) boards|before Mara's time|socket/i);
  });

  test('Dace and Wren hand back a page of yours, kept since the base carried you in', () => {
    const dace = script('dace'), wren = script('wren');
    expect(dace.nodes.handOver.lines).toEqual([
      'Sit a minute. I have decided something.',
      'When we carried you in, there was a page in your coat. Torn at the edge, in your own hand.',
      "I've kept it since. I think it's time it went back to you. Don't show it round.",
    ]);
    expect(dace.nodes.found.lines[2]).toBe("Here. It was yours before it was mine. The other half isn't mine to give.");
    expect(said(dace)).toContain('Sol told me what you took out of my coat. I have heard the rest.');
    expect(wren.nodes.handOver.lines[1]).toBe("I've held a page of yours since the day they carried you in. It's in your hand, not mine, and I'd sooner it were in your pocket than in mine.");
    expect(wren.nodes.found.lines[2]).toBe("Here. It was yours all along. Don't make me sorry.");
    expect(wren.nodes.sheets.lines[0]).toBe("I'll tell you what was in your coat the day they carried you in. Not all of it. Enough.");
  });

  test('Lio fetched your coat, and Sol saw what came out of it', () => {
    expect(script('lio').nodes.boards.lines[0]).toBe("The night they carried you in, I was sent back for your coat. It was lying in the corridor where you woke. Sorry. I wish I'd left it.");
    const sol = script('sol');
    expect(sol.nodes.saw.lines[0]).toBe('The day they carried you in, I was by the fire. I saw what came out of your coat while you slept.');
    expect(sol.nodes.saw.lines.join(' ')).not.toMatch(/\b(Dace|Lio|Wren)\b/);
    expect(sol.nodes.told.lines[1]).toBe('The morning after they carried you in, three people went through your coat: Dace, Lio and Wren. They came away with their pockets heavy and their faces shut.');
    expect(sol.nodes.waiting.lines[0]).toBe("There's more I could tell you about your coat. I haven't forgotten it.");
  });
});

// He names tonight's zone at dusk, ahead of his own first words (S9 dace.build): what he says of it must hold by day and then.
test('Dace says what he listens to without putting it off: two blind players heard "Ask me at dusk" at dusk', () => {
  expect(said(script('dace')).join(' ')).not.toMatch(/ask me at dusk/i);
  expect(script('dace').nodes.trees.lines).toEqual(['The walls. They make a sound before they move. At dusk I can tell you which.']);
});

describe('the follow-up lane (Task 27-31b)', () => {
  const sol = script('sol');
  const talk = (o: Partial<TalkCtx>) => {
    const t = openTalk(sol, ctx('sol', o));
    if (t?.kind !== 'talk') throw new Error('Sol: no talk');
    return t.view;
  };

  test("in Acts 3 and 4, Sol waits to be asked only once Kit has set you listening; before it he sits with you", () => {
    const after = set(15, 'rescue', 'story.sol.2', 'story.sol.3');
    for (const act of [3, 4]) {
      const before = talk({ day: 25, act, flags: after });
      expect(before.node, `act ${act}`).toBe('sitting');
      expect(talk({ day: 25, act, flags: { ...after, ...set(21, F.tip) } }).node, `act ${act}`).toBe('waiting');
    }
    // What he says while waiting promises nothing he never said.
    expect(sol.nodes.waiting.lines.join(' ')).not.toMatch(/said I would/);
  });

  test('"What do I do with it?" gets an answer', () => {
    const r = sol.nodes.told.replies.find((x) => x.text === 'What do I do with it?')!;
    expect(r.next).not.toBe('end');
    expect(sol.nodes[r.next].lines.length).toBeGreaterThan(0);
    expect(r.effects).toContainEqual({ flag: F.told });
  });

  test('a lost Ivo is spoken of as found and gone, never as a night you spent out there', () => {
    expect(sol.nodes.firstLost.lines.join(' ')).not.toMatch(/all night|stayed out|came in/i);
  });

  test("Wren keeps her sheet, as the page she holds says; Lio's second step is in his own jumpy voice", () => {
    expect(script('wren').nodes.sheets.lines.join(' ')).not.toMatch(/put the sheet back/);
    const boards = script('lio').nodes.boards.lines.join(' ');
    expect(boards).toMatch(/\bI'm\b/);
    expect(boards).toMatch(/\bSorry\b/);
    expect(boards).not.toMatch(/\bI am the one\b|\bI had not\b/);
  });

  test('Sol speaks of your coat while waiting only once he has told you of it (his step 3)', () => {
    // The day he tells step 2, before step 3 can come (a day later).
    const tipped = { ...set(15, 'rescue'), ...set(21, F.tip), ...set(25, 'story.sol.2') };
    expect(talk({ day: 25, act: 3, flags: tipped }).node).toBe('sitting');
    expect(talk({ day: 25, act: 3, flags: { ...tipped, ...set(16, 'story.sol.3') } }).node).toBe('waiting');
  });
});

describe('the final review (lane W): the rescue, true on every path (B1 Important 1 to 6)', () => {
  test("Sol's first words are true on every way Ivo came home: brought in, or alone after a night in the cache you left him in", () => {
    const sol = script('sol');
    const first = (flags: Record<string, number>) => {
      const t = openTalk(sol, ctx('sol', { day: 18, act: 2, rescue: 'home', name: 'Ash', flags: { ...flags, [`m.rescue`]: 18 } }));
      if (t?.kind !== 'talk') throw new Error('Sol should talk once Ivo is home');
      return t.view;
    };
    const brought = first(set(17, F.found, F.help, F.helped, F.home));
    const alone = first({ ...set(16, F.found, F.help), ...set(18, F.helped, F.home, 'rescue.alone') });
    expect(alone.node).toBe(brought.node);
    for (const v of [brought, alone]) {
      // His first words: to someone who did not leave Ivo where he lay, not someone who kept watch out there all night.
      expect(v.lines.join(' ')).toContain('Ash');
      expect(v.lines.join(' '), v.node).not.toMatch(/stayed out|all night|kept watch|by the cache/i);
    }
  });
});

describe('the final review (lane W): the minor lines (B1 Minor 1 to 9)', () => {
  test("Lio says it is tonight or tomorrow only once Rook has called the council", () => {
    const lio = script('lio');
    const TONIGHT = /tonight or tomorrow/i;
    const heardIn = (flags: Record<string, number>) =>
      [40, 41, 42, 43].map((day) => openTalk(lio, ctx('lio', { day, act: 4, trust: 30, flags: { 'met.lio': 1, ...flags } }))).flatMap((t) => (t?.kind === 'talk' ? [t.view.lines[0]] : []));
    expect(heardIn({}).join(' ')).not.toMatch(TONIGHT);
    expect(heardIn({ [F.council]: 40 }).join(' ')).toMatch(TONIGHT);
  });

  test('Dace and Wren do not open Act 4 alike', () => {
    const act4 = (id: 'dace' | 'wren') => script(id).everyday.filter((l) => l.when?.act?.includes(4)).map((l) => l.text);
    for (const d of act4('dace')) for (const w of act4('wren')) expect(d.slice(0, 20), `${d} | ${w}`).not.toBe(w.slice(0, 20));
    expect([...act4('dace'), ...act4('wren')].filter((l) => /I'll walk it/.test(l)).length).toBeLessThanOrEqual(1);
  });
});

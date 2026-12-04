import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { npcDef, type NpcId } from '../../src/people/cast';
import { plannedStops, stopsFor } from '../../src/people/routine';
import { SCRIPTS } from '../../src/people/lines';
import { newPeople } from '../../src/people/state';
import { TALK_LIMITS, checkScript, chooseReply, offers, openTalk, type Cond, type Script, type TalkCtx } from '../../src/people/talk';
import { canMakeBrand } from '../../src/story/beats/fire';
import { F, MISSION_IDS, TALK_SETS, mission, type MissionId } from '../../src/story/ids';

// Task 30: Juno, Bram, Tamsin and Ewan, with their personal stories, the greeting by name, their lines for the acts,
// the rescue's word from Juno, Bram's resin and Ewan's build.

const MINE: readonly NpcId[] = ['juno', 'bram', 'tamsin', 'ewan'];
const DAY = 30;
const LONGEST_NAME = 'N'.repeat(CONFIG.NAME.max);

const ctx = (npc: NpcId, o: Partial<TalkCtx> = {}): TalkCtx => ({
  npc, trust: 30, day: DAY, act: 1, phase: 'day', flags: {}, carrying: null, meeting: false, dutyToday: false,
  name: null, rescue: 'none', stores: newPeople().stores, ...o,
});
/** The missions up to and including `id`, done a few days ago. */
const through = (id: MissionId, day = DAY - 5): Record<string, number> =>
  Object.fromEntries(MISSION_IDS.slice(0, MISSION_IDS.indexOf(id) + 1).map((m) => [mission(m), day]));
/** What the talk has already been through to be at its ordinary state: met, and what their duty gives. */
const known = (npc: NpcId): Record<string, number> => ({
  [`met.${npc}`]: 1,
  ...(npc === 'juno' ? { 'duty.juno': 2, 'juno.warm': 2 } : {}),
  ...(npc === 'ewan' ? { 'ewan.tools': 2 } : {}),
});
const story = (npc: NpcId, upTo: number, day = DAY - 3): Record<string, number> =>
  Object.fromEntries(Array.from({ length: upTo }, (_, i) => [`story.${npc}.${i + 1}`, day]));
/** `ctx`, with Ewan at his workshop (where his last step waits for him). */
const atWork = (npc: NpcId, o: Partial<TalkCtx> = {}): TalkCtx => ctx(npc, { ...(npc === 'ewan' ? { at: 'workshop' as const } : {}), ...o });
const script = (npc: NpcId): Script => SCRIPTS[npc]!;
const nodeOf = (npc: NpcId, c: TalkCtx) => {
  const t = openTalk(script(npc), c);
  if (t?.kind !== 'talk') throw new Error(`${npc}: no talk`);
  return t.view;
};

/** Every text a script can say, with a longest name where `{name}` is. */
const lines = (s: Script): string[] => [...Object.values(s.nodes).flatMap((n) => n.lines), ...s.everyday.map((l) => l.text)];
const replies = (s: Script): string[] => Object.values(s.nodes).flatMap((n) => n.replies.map((r) => r.text));

describe('the scripts', () => {
  test('every script passes checkScript', () => {
    for (const npc of MINE) expect(checkScript(script(npc)), npc).toEqual([]);
  });

  test('checkScript takes at most 0.5 s on each (the walk grows with every flag a script names)', () => {
    for (const npc of MINE) {
      const t0 = performance.now();
      checkScript(script(npc));
      expect((performance.now() - t0) / 1000, npc).toBeLessThan(0.5);
    }
  }, 15_000);

  test('no line over TALK_LIMITS.line, no reply over the reply limit, with the longest name in place', () => {
    for (const npc of MINE) {
      const s = script(npc);
      for (const text of [...lines(s), ...(s.caught ?? [])]) expect(text.replaceAll('{name}', LONGEST_NAME).length, `${npc}: ${text}`).toBeLessThanOrEqual(TALK_LIMITS.line);
      for (const text of replies(s)) expect(text.replaceAll('{name}', LONGEST_NAME).length, `${npc}: ${text}`).toBeLessThanOrEqual(TALK_LIMITS.reply);
    }
  });

  test("Ewan says little: every line he says is 60 characters at most, even with a longest name", () => {
    for (const text of lines(script('ewan'))) expect(text.replaceAll('{name}', LONGEST_NAME).length, text).toBeLessThanOrEqual(60);
  });
});

describe('the personal stories run three or four steps', () => {
  for (const npc of MINE) {
    test(`${npc}: steps 2 to 4 come in order, each at its trust level, each a story step`, () => {
      const s = script(npc);
      expect(s.storyTopics.map((t) => t.step)).toEqual([2, 3, 4]);
      // The step 1 reply is already there (Phase 2): a story of at least four steps.
      const first = offers(s, ctx(npc, { trust: 30, flags: known(npc) }), { flag: `story.${npc}.1` });
      expect(first, 'step 1').not.toBeNull();
      for (const step of [2, 3, 4]) {
        const want = { flag: `story.${npc}.${step}` };
        // Level 1 for step 2, level 2 for step 3, level 3 for step 4.
        const trust = [0, 0, 30, 60, 80][step];
        const below = [0, 0, 5, 30, 60][step];
        const flags = { ...known(npc), ...story(npc, step - 1) };
        // Ewan's last step is filmed at his bench, so it waits for him to be at the workshop: his talks here are had there.
        const ctx = (npc: NpcId, o: Partial<TalkCtx> = {}): TalkCtx => atWork(npc, o);
        const path = offers(s, ctx(npc, { trust, flags }), want);
        expect(path, `step ${step} is told at trust ${trust}`).not.toBeNull();
        // Not before the step before it, not too soon after it, not without the trust, and only the once.
        expect(offers(s, ctx(npc, { trust, flags: { ...known(npc), ...story(npc, step - 2) } }), want), `step ${step} before step ${step - 1}`).toBeNull();
        expect(offers(s, ctx(npc, { trust: below, flags }), want), `step ${step} without the trust`).toBeNull();
        expect(offers(s, ctx(npc, { trust, flags: { ...flags, [want.flag]: DAY - 1 } }), want), `step ${step} told again`).toBeNull();
        // Every way of ending that node is a story step: the flag and the trust it earns.
        const view = nodeOf(npc, ctx(npc, { trust, flags }));
        for (const r of view.replies) {
          const effects = chooseReply(s, view, r.index, ctx(npc, { trust, flags })).effects;
          if (effects.some((e) => 'flag' in e && e.flag === want.flag)) expect(effects, `step ${step}: ${r.text}`).toContainEqual({ trust: 'storyStep' });
        }
      }
    });
  }

  test("Ewan's story before the scene never says chair or child, and nothing in it is carried", () => {
    const s = script('ewan');
    const pre = ['cloth', 'whatItIs', 'whoFor', 'finished'].flatMap((id) => [...s.nodes[id].lines, ...s.nodes[id].replies.map((r) => r.text)]);
    expect(pre.length).toBeGreaterThan(10);
    for (const text of pre) {
      expect(text, text).not.toMatch(/\bchairs?\b|\bchild|\bbench|\bfire\b|\bcarry|\bcarried|where it goes/i);
    }
    expect(s.nodes.finished.lines.join(' ')).toMatch(/Last joint left\. Hold the leg/);
  });

  test("Ewan's last step plays his scene, whichever way it ends", () => {
    const flags = { ...known('ewan'), ...story('ewan', 3) };
    const c = ctx('ewan', { trust: 80, flags, at: 'workshop' });
    const view = nodeOf('ewan', c);
    const ending = view.replies.map((r) => chooseReply(script('ewan'), view, r.index, c).effects).filter((e) => e.some((x) => 'flag' in x && x.flag === 'story.ewan.4'));
    expect(ending.length).toBeGreaterThanOrEqual(2);
    for (const effects of ending) expect(effects).toContainEqual({ scene: 'storyEwan' });
  });
});

const FIRE = CONFIG.FIRE;

describe('each TALK_SETS entry is offered under its beat context', () => {
  const stocked = { ...newPeople().stores, resin: FIRE.resin, logs: FIRE.logs };
  const short = { ...newPeople().stores, resin: FIRE.resin - 1, logs: FIRE.logs };
  /** The fire's beat: the whispers heard (m.whisper), Act 3, and a talk with Ewan. */
  const fire = (o: Partial<TalkCtx> = {}): TalkCtx => ctx('ewan', { act: 3, flags: { ...known('ewan'), ...through('whisper') }, stores: stocked, ...o });

  test('Ewan: the fire, and the build', () => {
    const entries = TALK_SETS.ewan!;
    expect(entries).toEqual([F.fire, { signal: 'makeBrand' }]);
    for (const trust of [0, 30, 60, 90]) {
      for (const phase of ['day', 'dusk'] as const) {
        for (const want of entries) {
          const wanted = typeof want === 'string' ? { flag: want } : want;
          expect(offers(script('ewan'), fire({ trust, phase }), wanted), `${JSON.stringify(wanted)} at trust ${trust}, ${phase}`).not.toBeNull();
        }
      }
    }
  });

  test('Ewan: the build waits on the stores, and asking is never shut', () => {
    const s = script('ewan');
    expect(offers(s, fire({ stores: short }), { flag: F.fire })).not.toBeNull();
    expect(offers(s, fire({ stores: short }), { signal: 'makeBrand' })).toBeNull();
    expect(offers(s, fire({ stores: newPeople().stores }), { signal: 'makeBrand' })).toBeNull();
    // More than the cost is still enough.
    expect(offers(s, fire({ stores: { ...stocked, resin: FIRE.resin + 5, logs: FIRE.logs + 5 } }), { signal: 'makeBrand' })).not.toBeNull();
  });

  test('Ewan: before the whispers are done he has nothing to build, and a talk goes the ordinary way', () => {
    const s = script('ewan');
    const early = ctx('ewan', { act: 2, flags: { ...known('ewan'), ...through('rescue') }, stores: stocked });
    expect(offers(s, early, { flag: F.fire })).toBeNull();
    expect(offers(s, early, { signal: 'makeBrand' })).toBeNull();
  });

  test('Ewan: once told, he offers to build whenever the stores hold it, in every phase, and not otherwise', () => {
    const s = script('ewan');
    const told = fire({ flags: { ...known('ewan'), ...through('whisper'), [F.fire]: DAY - 4 } });
    for (const phase of ['day', 'dusk', 'night', 'dawn'] as const) {
      expect(offers(s, { ...told, phase }, { signal: 'makeBrand' }), `stocked, ${phase}`).not.toBeNull();
      expect(offers(s, { ...told, phase, stores: short }, { signal: 'makeBrand' }), `short, ${phase}`).toBeNull();
    }
    // The same cost again and again: it does not depend on a first build.
    expect(offers(s, { ...told, flags: { ...told.flags, [F.built]: DAY - 3 } }, { signal: 'makeBrand' })).not.toBeNull();
    // Exactly the beat's condition, resin and logs each short in turn.
    for (let r = 0; r <= FIRE.resin + 1; r++) {
      for (let l = 0; l <= FIRE.logs + 1; l++) {
        const stores = { ...newPeople().stores, resin: r, logs: l };
        const can = canMakeBrand(stores);
        expect(offers(s, { ...told, stores }, { signal: 'makeBrand' }) !== null, `told, ${r} resin ${l} logs`).toBe(can);
        expect(offers(s, { ...fire(), stores }, { signal: 'makeBrand' }) !== null, `first telling, ${r} resin ${l} logs`).toBe(can);
      }
    }
  });

  test('Ewan: a stocked Ewan still gives his one-shot talks first, and takes a meal', () => {
    const s = script('ewan');
    const told: Record<string, number> = { ...known('ewan'), ...through('whisper'), [F.fire]: DAY - 4 };
    const node = (o: Partial<TalkCtx>) => nodeOf('ewan', fire({ flags: told, ...o })).node;
    // His sharpening (level 2, tools not yet), the greeting by name, and a story step come before the offer.
    const { 'ewan.tools': _done, ...untooled } = told;
    expect(node({ trust: 60, flags: untooled })).not.toBe(node({ trust: 60 }));
    expect(node({ trust: 60, flags: untooled })).toBe(s.openers.find((o) => o.when.notFlag === 'ewan.tools')!.node);
    expect(node({ name: 'Robin', flags: { ...told, name: DAY - 1 } })).not.toBe(node({}));
    expect(node({ trust: 30, flags: { ...told, ...story('ewan', 1) } })).not.toBe(node({ trust: 30 }));
    // With nothing pending, the offer is what opens, and it takes a meal by day, at dusk and at night.
    for (const phase of ['day', 'dusk', 'night'] as const) {
      const c = fire({ flags: told, phase, carrying: 'meal' });
      const view = nodeOf('ewan', c);
      expect(view.replies.map((r) => r.text), phase).toContain('I brought you something to eat.');
      expect(offers(s, c, { signal: 'makeBrand' }), phase).not.toBeNull();
    }
    // The first telling takes a meal too.
    const first = fire({ carrying: 'meal' });
    expect(nodeOf('ewan', first).replies.map((r) => r.text)).toContain('I brought you something to eat.');
  });

  test('Ewan: told about the fire once, then it is not told again', () => {
    const first = nodeOf('ewan', fire()).node;
    const after = nodeOf('ewan', fire({ stores: newPeople().stores, flags: { ...known('ewan'), ...through('whisper'), [F.fire]: DAY } })).node;
    expect(after).not.toBe(first);
  });

  test("Ewan (stage 6): he makes a brand for the root wall, and nothing of his speaks of a trap, a core or a socket", () => {
    const s = script('ewan');
    expect(checkScript(s)).toEqual([]);
    for (const text of [...lines(s), ...replies(s)]) expect(text, text).not.toMatch(/\btraps?\b|\bcores?\b|\bsocket/i);
    expect(s.nodes.fire.lines).toEqual([
      'Root burns. Hotter than any wood I have.', 'The sealed door is grown over with it, Dace says.', 'A brand will light it.',
      `${FIRE.resin} resin. ${FIRE.logs} logs. Then I make you one.`,
    ]);
    expect(s.nodes.ready.lines).toEqual(["You've got what it takes.", 'Want a brand?']);
    expect(s.nodes.built.lines).toEqual(['Done. One brand.', `${FIRE.brandSwings} swings in it. Crouch at the wall and hold it to the root.`]);
    expect(s.nodes.works.lines).toEqual([
      'Hold it to the root, low down, and it takes.', 'Swing it at a Husk and it backs off. It will not burn one.', `${FIRE.brandSwings} swings.`,
    ]);
    expect(s.nodes.core).toBeUndefined();
  });

  test('every script that has a TALK_SETS entry here is covered above', () => {
    expect(MINE.filter((npc) => TALK_SETS[npc] !== undefined)).toEqual(['ewan']);
  });
});

describe('the greeting by name, once', () => {
  for (const npc of MINE) {
    test(`${npc}: the first talk within STORY.greetDays of the name says it, and only that once`, () => {
      const s = script(npc);
      const greeted = `${npc}.greeted`;
      const flags = { ...known(npc), name: DAY - 1 };
      const o = ctx(npc, { name: 'Robin', flags });
      const view = nodeOf(npc, o);
      expect(view.lines.join(' '), 'by name').toContain('Robin');
      for (const r of view.replies) {
        const effects = chooseReply(s, view, r.index, o).effects;
        expect(effects, r.text).toContainEqual({ flag: greeted });
      }
      // Said once: the flag turns it off. Then it lapses after the days it has.
      expect(nodeOf(npc, { ...o, flags: { ...flags, [greeted]: DAY } }).lines.join(' ')).not.toContain('Robin');
      const lapsed = { ...o, day: DAY - 1 + CONFIG.STORY.greetDays + 1 };
      expect(nodeOf(npc, lapsed).lines.join(' ')).not.toContain('Robin');
      const last = { ...o, day: DAY - 1 + CONFIG.STORY.greetDays };
      expect(nodeOf(npc, last).lines.join(' ')).toContain('Robin');
      // Before a name there is nothing to greet.
      expect(nodeOf(npc, ctx(npc, { flags: known(npc) })).lines.join(' ')).not.toContain('newcomer');
      // The first meeting comes first.
      expect(nodeOf(npc, ctx(npc, { name: 'Robin', flags: { name: DAY - 1 } })).node).toBe(s.openers[0].node);
    });
  }
});

describe("the people's own lines", () => {
  test("Juno speaks of Ivo's wound after he is home, and the same days leave the other outcomes alone", () => {
    const s = script('juno');
    const done = { ...known('juno'), ...through('rescue', DAY - 1) };
    const rescued = { ...done, [F.helped]: DAY - 1, [F.home]: DAY - 1 };
    /** What she opens on, over the days of the window. */
    const heard = (o: Partial<TalkCtx>): string[] => [0, 1, 2, 3].map((d) => nodeOf('juno', ctx('juno', { act: 2, day: DAY + d, ...o })).lines[0]);
    const home = heard({ rescue: 'home', flags: rescued });
    for (const text of home) expect(text).toMatch(/Ivo/);
    expect(home.join(' ')).toMatch(/leg|wound|bound|stone/i);
    // The same wound is told whoever brought him in: nothing in it says who did (P4-X19).
    expect(s.everyday.filter((l) => l.when?.rescue?.includes('home')).map((l) => l.text).join(' ')).not.toMatch(/\byou (brought|carried|got)\b/i);
    // Gone from the day-by-day talk after a few days.
    for (const text of heard({ rescue: 'home', day: DAY + 6, flags: rescued })) expect(home).not.toContain(text);
    // Left or lost: a different thing, still about him.
    for (const rescue of ['left', 'lost'] as const) {
      const sad = heard({ rescue, flags: done });
      for (const text of sad) {
        expect(home, rescue).not.toContain(text);
        expect(text, rescue).toMatch(/Ivo/);
      }
    }
  });

  test('Bram points at the daily resin before Act 3, and says nothing of what it is for', () => {
    const s = script('bram');
    const trusted = ctx('bram', { trust: 60, flags: { 'met.bram': 1 } });
    const view = nodeOf('bram', trusted);
    const ask = view.replies.find((r) => /resin/i.test(r.text));
    expect(ask, 'a reply about resin at level 2').toBeDefined();
    const said: string[] = [];
    let next = chooseReply(s, view, ask!.index, trusted);
    while (next.view) {
      said.push(...next.view.lines);
      next = chooseReply(s, next.view, next.view.replies[0].index, trusted);
    }
    expect(said.join(' ')).toMatch(/each day|every day|a day|today/i);
    expect(said.join(' ')).toMatch(/workbench/i);
    expect(said.join(' ')).not.toMatch(/trap|firebrand|husk|core|socket/i);
  });

  test("Bram's resin talk in Act 3 waits on the whispers being heard, then asks for it", () => {
    const heard = (flags: Record<string, number>) => [0, 1].map((d) => nodeOf('bram', ctx('bram', { act: 3, day: DAY + d, flags: { 'met.bram': 1, ...flags } })).lines[0]);
    for (const text of heard({ ...through('rescue') })) expect(text).not.toMatch(/Ewan/);
    const asked = heard({ ...through('whisper') });
    for (const text of asked) expect(text).toMatch(/Ewan/);
    expect(asked.join(' ')).toMatch(/resin/i);
  });

  test("Tamsin's gossip in Act 3 is about who meets whom, and names nobody who may be gone", () => {
    const s = script('tamsin');
    const gossip = s.everyday.filter((l) => l.when?.flag === 'special.tamsin' && l.when.act?.includes(3));
    expect(gossip.length).toBeGreaterThanOrEqual(3);
    for (const l of gossip) {
      expect(l.when, l.text).toMatchObject({ within: { flag: 'duty.tamsin', days: 0 }, trust: [1, 3] });
      expect(l.text, l.text).not.toMatch(/\bIvo\b|\bDace\b|\bLio\b|\bWren\b|\bSol\b/);
      expect(l.text, l.text).toMatch(/talk|sit|meet|together|heads|with/i);
    }
    // On a day cooked beside her in Act 3 it leads; in Act 1 the old gossip does.
    const cooked = { 'met.tamsin': 1, 'special.tamsin': 1, 'duty.tamsin': DAY };
    const lead = (act: number) => nodeOf('tamsin', ctx('tamsin', { act, trust: 30, dutyToday: true, flags: cooked })).lines[0];
    expect(gossip.map((l) => l.text)).toContain(lead(3));
    expect(gossip.map((l) => l.text)).not.toContain(lead(1));
  });

  test('every act has its lines: runner days, the whisperers, and after the council', () => {
    const lead = (npc: NpcId, o: Partial<TalkCtx>) => nodeOf(npc, ctx(npc, { trust: 30, ...o, flags: { ...known(npc), ...o.flags } })).lines[0];
    for (const npc of MINE) {
      const bands = new Set(script(npc).everyday.filter((l) => l.when?.days !== undefined && Object.keys(l.when).length === 1).map((l) => l.text));
      // Ewan has been told of the fire, and has nothing to build with: his talk is the ordinary one.
      const told: Record<string, number> = npc === 'ewan' ? { [F.fire]: DAY - 4 } : {};
      const two = lead(npc, { act: 2, flags: through('rescue') });
      const three = lead(npc, { act: 3, flags: { ...through('whisper'), ...told } });
      const council = lead(npc, { act: 4, flags: { ...through('council'), ...told } });
      for (const text of [two, three, council]) expect(bands.has(text), `${npc}: ${text}`).toBe(false);
      expect(new Set([two, three, council]).size, `${npc}: three groups`).toBe(3);
      expect(lead(npc, { act: 1, flags: {} })).not.toBe(two);
    }
  });

  test("no one gives away the later acts before them: nothing about the fire, the core or the sealed zone in Act 1 and 2", () => {
    const LATE = /\btrap\b|\bfirebrand|\bbrand\b|\bcore\b|\bsocket\b|\bsealed\b|\bwhisper|\bglyph|\bexit\b|\bpages?\b/i;
    /** A condition that keeps what it gates for Act 3 on: the act, or the missions, the fire and the tip. */
    const late = (c: Cond | undefined): boolean => {
      if (!c) return false;
      if (c.act && c.act.every((a) => a >= 3)) return true;
      return [c.flag, c.since?.flag, c.within?.flag].some((f) => f !== undefined && /^(m\.(whisper|ready|kill|code|exit|council|final|end)|ewan\.(fire|built)|kit\.tip|page\.|heard\.)/.test(f));
    };
    for (const npc of MINE) {
      const s = script(npc);
      const said: string[] = [];
      const reached = new Set<string>();
      const queue = s.openers.filter((o) => !late(o.when)).map((o) => o.node);
      while (queue.length > 0) {
        const id = queue.pop()!;
        if (reached.has(id)) continue;
        reached.add(id);
        said.push(...s.nodes[id].lines);
        for (const r of s.nodes[id].replies) {
          if (late(r.when)) continue;
          said.push(r.text);
          if (r.next !== 'end') queue.push(r.next);
        }
      }
      for (const l of s.everyday) if (!late(l.when)) said.push(l.text);
      for (const text of said) expect(text, `${npc}: ${text}`).not.toMatch(LATE);
    }
  });

  test('the tally motif is thinned: no one but Juno keeps a count, and she keeps one only on her wrist', () => {
    const COUNT = /\bcount(s|ing)?\b|\btally\b|by my count/i;
    for (const npc of ['bram', 'tamsin', 'ewan'] as const) for (const text of [...lines(script(npc)), ...replies(script(npc))]) expect(text, `${npc}: ${text}`).not.toMatch(COUNT);
    const juno = script('juno');
    for (const [id, n] of Object.entries(juno.nodes)) {
      if (id === 'wrist') continue;
      for (const text of [...n.lines, ...n.replies.map((r) => r.text)]) expect(text, `juno ${id}: ${text}`).not.toMatch(COUNT);
    }
    for (const l of juno.everyday) expect(l.text, l.text).not.toMatch(COUNT);
  });

  test("Juno's 'bearings' line is no longer Cass's", () => {
    for (const text of lines(script('juno'))) expect(text, text).not.toMatch(/bearings/i);
  });
});

describe('the final review (lane W): the rescue, true on every path (B1 Important 1 to 6)', () => {
  /** Juno's talk at dusk, at trust level 1, a duty with her done. */
  const dusk = (o: Partial<TalkCtx> = {}) =>
    nodeOf('juno', ctx('juno', { phase: 'dusk', act: 2, day: 16, ...o, flags: { ...known('juno'), ...o.flags } })).lines.join(' ');
  const ALL_IN = /Everyone is in|good day/i;

  test('Juno does not call it a good day, with everyone in, on an evening Ivo is out there, or the evening he was left or lost', () => {
    expect(dusk()).toMatch(ALL_IN);
    // Found, and not yet home: out in the maze at dusk.
    for (const day of [16, 17, 18]) expect(dusk({ day, flags: { [F.found]: 16 } }), `day ${day}`).not.toMatch(ALL_IN);
    for (const rescue of ['left', 'lost'] as const) {
      for (const ago of [0, 1]) {
        const flags = { [F.found]: 16, [rescue === 'left' ? F.left : F.lost]: 16, [mission('rescue')]: 16 };
        expect(dusk({ day: 16 + ago, rescue, flags }), `${rescue}, ${ago} days on`).not.toMatch(ALL_IN);
      }
      // Two days on, the evening is the ordinary one again: everyone who is left is in.
      expect(dusk({ day: 18, rescue, flags: { [F.found]: 16, [mission('rescue')]: 16 } })).toMatch(ALL_IN);
    }
    // Home: everyone is in.
    expect(dusk({ day: 17, rescue: 'home', flags: { [F.found]: 16, [F.home]: 17, [mission('rescue')]: 17 } })).toMatch(ALL_IN);
  });
});

describe("the final review (lane W): the deferred lines (Juno's head, Bram on Ewan's plan)", () => {
  test("Juno's greeting by name asks after your head without saying you hit a wall: the name can come back without one", () => {
    const named = script('juno').nodes.named.lines.join(' ');
    expect(named).toMatch(/head/i);
    expect(named).not.toMatch(/\bwall\b|\byou hit\b|\byou fell\b|\bwent down\b/i);
  });

  test("Bram stops saying Ewan will tell you his plan once Ewan has told you", () => {
    const heard = (flags: Record<string, number>) =>
      [0, 1, 2, 3].map((d) => nodeOf('bram', ctx('bram', { act: 3, day: DAY + d, flags: { 'met.bram': 1, ...through('whisper'), ...flags } })).lines[0]).join(' ');
    expect(heard({})).toMatch(/He'll tell you/);
    const told = heard({ [F.fire]: DAY - 2 });
    expect(told).not.toMatch(/He'll tell you|when he's ready/);
    expect(told).toMatch(/resin/i);
  });
});

describe('the final review (lane W): the story scenes play where they are set (B2-I5)', () => {
  test("Ewan's last step, and his scene at the bench, wait until he is at the workshop, where he works every day", () => {
    const flags = { ...known('ewan'), ...story('ewan', 3) };
    const want = { flag: 'story.ewan.4' };
    expect(offers(script('ewan'), ctx('ewan', { trust: 80, flags, at: 'workshop' }), want)).not.toBeNull();
    for (const at of [undefined, 'campfire', 'fields', 'cookhouse', 'cage'] as const) {
      expect(offers(script('ewan'), ctx('ewan', { trust: 80, flags, at }), want), String(at)).toBeNull();
    }
    // He is at the workshop some part of every day as planned, a supplies day at the cage included, and a day hurt at
    // the healer's is never followed by another, so the gate never strands the step for more than a day.
    for (const seed of [1, 2, 3]) {
      const atBench = (day: number, stops: typeof plannedStops) => stops(npcDef('ewan'), day, seed).some((s) => s.place === 'workshop');
      for (let day = 1; day <= 60; day++) {
        expect(atBench(day, plannedStops), `seed ${seed}, day ${day}`).toBe(true);
        if (!atBench(day, stopsFor)) expect(atBench(day + 1, stopsFor), `seed ${seed}, days ${day} and ${day + 1}`).toBe(true);
      }
    }
  });
});

describe("stage 8: Ewan on what he mended", () => {
  const MENDED = "Mended another one last night. I don't ask who broke it.";
  const lead = (day: number, flags: Record<string, number>) => nodeOf('ewan', ctx('ewan', { day, flags: { ...known('ewan'), ...flags } })).lines[0];

  test('the day after a mend, his talk opens on it; the day after that, it does not', () => {
    expect(script('ewan').everyday[0]).toEqual({ text: MENDED, when: { within: { flag: 'ewan.mended', days: 1 } } });
    expect(lead(7, { 'ewan.mended': 6 })).toBe(MENDED);
    expect(lead(8, { 'ewan.mended': 6 })).not.toBe(MENDED);
  });

  test('with nothing mended, it never shows', () => {
    for (let day = 1; day <= 60; day++) {
      for (const dutyToday of [false, true]) {
        const t = openTalk(script('ewan'), ctx('ewan', { day, dutyToday, flags: known('ewan') }));
        if (t?.kind === 'talk') expect(t.view.lines, `day ${day}`).not.toContain(MENDED);
      }
    }
  });

  test("his script stays sound with the new flag", () => {
    expect(checkScript(script('ewan'))).toEqual([]);
  });
});

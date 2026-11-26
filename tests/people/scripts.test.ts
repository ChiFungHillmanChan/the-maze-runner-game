import { describe, expect, test } from 'vitest';
import { npcDef, type NpcId } from '../../src/people/cast';
import { SCRIPTS, fallbackScript, scriptFor } from '../../src/people/lines';
import { checkScript, chooseReply, openTalk, type Cond, type Script, type TalkCtx, type TalkNode } from '../../src/people/talk';

// The written conversations (spec §6.4): every script in SCRIPTS, as Tasks 13a and 13b add them, checked for dead ends
// and for the common set (Task 6's table); then Rook's and Sol's own lines.

const scripts = (): [NpcId, Script][] => Object.entries(SCRIPTS) as [NpcId, Script][];
const ctx = (npc: NpcId, o: Partial<TalkCtx> = {}): TalkCtx => ({
  npc, trust: 30, day: 1, act: 1, phase: 'day', flags: {}, carrying: null, meeting: false, dutyToday: false, ...o,
});
const same = (a: Cond | undefined, b: Cond): boolean => JSON.stringify(a) === JSON.stringify(b);
const opener = (s: Script, when: Cond) => s.openers.findIndex((o) => same(o.when, when));
/** A day band: an everyday line whose only condition is its days. */
const isBand = (when: Cond | undefined): boolean => !!when && Object.keys(when).length === 1 && !!when.days;
const BANDS: [number, number][] = [[1, 3], [4, 8], [9, Infinity]];
/** The people whose duty puts a duty line ahead of their bands. */
const DUTY_LINE: readonly NpcId[] = ['bram', 'tamsin', 'juno', 'ewan', 'fen'];

test('SCRIPTS has Rook and Sol, each keyed by its own npc', () => {
  expect(SCRIPTS.rook).toBeDefined();
  expect(SCRIPTS.sol).toBeDefined();
  for (const [id, s] of scripts()) expect(s.npc).toBe(id);
});

test('every script has no dead ends', () => {
  for (const [id, s] of scripts()) expect(checkScript(s), id).toEqual([]);
});

test('each script has the common set', () => {
  for (const [id, s] of scripts()) {
    if (id === 'sol') continue;
    const def = npcDef(id);
    const node = (name: string): TalkNode => {
      expect(s.nodes[name], `${id}: node ${name}`).toBeDefined();
      return s.nodes[name];
    };
    const met = `met.${id}`, story = `story.${id}.1`;
    // The intro: 2–4 lines, 3 replies, each meeting them and their trust's intro gain.
    const introAt = opener(s, { notFlag: met });
    expect(introAt, `${id}: intro`).toBeGreaterThanOrEqual(0);
    const intro = node(s.openers[introAt].node);
    expect(intro.lines.length, `${id}: intro lines`).toBeGreaterThanOrEqual(2);
    expect(intro.lines.length, `${id}: intro lines`).toBeLessThanOrEqual(4);
    expect(intro.replies, `${id}: intro replies`).toHaveLength(3);
    for (const r of intro.replies) expect(r.effects, `${id}: ${r.text}`).toEqual(expect.arrayContaining([{ flag: met }, { trust: 'intro' }]));
    // The evening, at the fire: 1 line (Kit, the lookout, has 2: who cut it close coming home), 2 replies of its own,
    // and the meal reply, so a bowl taken at supper can be handed over there (ruling P2-R12).
    const eveningAt = opener(s, { phase: ['dusk'] });
    expect(eveningAt, `${id}: evening`).toBeGreaterThanOrEqual(0);
    const evening = node(s.openers[eveningAt].node);
    expect(evening.lines, `${id}: evening`).toHaveLength(id === 'kit' ? 2 : 1);
    const eveningMeal = evening.replies.filter((r) => same(r.when, { carrying: 'meal' }));
    expect(evening.replies.length - eveningMeal.length, `${id}: the evening's own replies`).toBe(2);
    expect(eveningMeal, `${id}: evening meal reply`).toHaveLength(1);
    expect(eveningMeal[0].effects).toEqual([{ giveMeal: true }]);
    expect(node(eveningMeal[0].next).lines, `${id}: the thanks`).toHaveLength(1);
    // The four trust openers come last, one per level in order, each leading in with the day's line.
    const levels = ([0, 1, 2, 3] as const).map((l) => opener(s, { trust: [l, l] }));
    const n = s.openers.length;
    expect(levels, `${id}: trust openers`).toEqual([n - 4, n - 3, n - 2, n - 1]);
    // In order: the meeting (whisperers only), the intro, the extras, the evening, the trust openers.
    expect(introAt, `${id}: order`).toBe(def.whisperer ? 1 : 0);
    if (def.whisperer) expect(s.openers[0].when, `${id}: meeting`).toEqual({ meeting: true });
    expect(eveningAt, `${id}: order`).toBe(n - 5);
    const storyNodes = new Set<string>();
    for (const [level, at] of levels.entries()) {
      const o = s.openers[at];
      expect(o.everyday, `${id}: level ${level}`).toBe(true);
      const t = node(o.node);
      expect(t.lines.length, `${id}: level ${level} lines`).toBeGreaterThanOrEqual(1);
      expect(t.lines.length, `${id}: level ${level} lines`).toBeLessThanOrEqual(2);
      const meal = t.replies.filter((r) => same(r.when, { carrying: 'meal' }));
      const told = t.replies.filter((r) => same(r.when, { notFlag: story }));
      // Two of their own on show at once. A pair of twins gated on dutyToday counts once: one shows on a day of the
      // duty with them, the other on any other day (Tamsin's, on her gossip).
      const own = t.replies.filter((r) => !meal.includes(r) && !told.includes(r));
      for (const r of own) if (r.when) expect(Object.keys(r.when), `${id}: level ${level}: ${r.text}`).toEqual(['dutyToday']);
      for (const dutyToday of [false, true]) {
        const shown = own.filter((r) => r.when?.dutyToday === undefined || r.when.dutyToday === dutyToday);
        expect(shown, `${id}: level ${level}'s own replies${dutyToday ? ' on a duty day' : ''}`).toHaveLength(2);
      }
      expect(meal, `${id}: level ${level} meal reply`).toHaveLength(1);
      expect(meal[0].effects).toEqual([{ giveMeal: true }]);
      expect(meal[0].next).not.toBe('end');
      expect(node(meal[0].next).lines, `${id}: the thanks`).toHaveLength(1);
      expect(told, `${id}: level ${level} story reply`).toHaveLength(level >= 1 ? 1 : 0);
      for (const r of told) storyNodes.add(r.next);
    }
    // Story step 1: one node, 3–5 lines, 2 replies, each marking the step and its trust.
    expect([...storyNodes], `${id}: story step 1`).toHaveLength(1);
    const step1 = node([...storyNodes][0]);
    expect(step1.lines.length, `${id}: step 1 lines`).toBeGreaterThanOrEqual(3);
    expect(step1.lines.length, `${id}: step 1 lines`).toBeLessThanOrEqual(5);
    expect(step1.replies, `${id}: step 1 replies`).toHaveLength(2);
    for (const r of step1.replies) expect(r.effects, `${id}: ${r.text}`).toEqual(expect.arrayContaining([{ flag: story }, { trust: 'storyStep' }]));
    expect(s.storyTopics.map((t) => t.step).sort(), `${id}: storyTopics`).toEqual([2, 3, 4]);
    for (const t of s.storyTopics) expect(t.topic.length, `${id}: topic`).toBeGreaterThan(3);
    // The day bands, last of the everyday lines (every extra stands ahead of them), each 90 characters at most.
    const bands = s.everyday.filter((l) => isBand(l.when));
    const firstBand = s.everyday.findIndex((l) => isBand(l.when));
    expect(s.everyday.slice(firstBand).every((l) => isBand(l.when)), `${id}: extras ahead of the bands`).toBe(true);
    for (const l of bands) expect(l.text.length, `${id}: ${l.text}`).toBeLessThanOrEqual(90);
    if (def.arrivesOn) {
      expect(bands, `${id}: bands`).toHaveLength(4);
      expect(Math.min(...bands.map((l) => l.when!.days![0])), `${id}: bands start on arrival`).toBe(def.arrivesOn);
    } else {
      expect(bands, `${id}: bands`).toHaveLength(6);
      for (const days of BANDS) expect(bands.filter((l) => same(l.when, { days })), `${id}: days ${days}`).toHaveLength(2);
    }
    // The duty line, ahead of the bands, for the people whose duty you work beside them.
    if (DUTY_LINE.includes(id)) expect(s.everyday.some((l) => l.when?.dutyToday === true), `${id}: duty line`).toBe(true);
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
    // After the rescue, a conversation: a placeholder of 2 lines and 2 replies until Phase 4 writes it.
    const after = openTalk(sol, ctx('sol', { day: 15, flags: { rescue: 15 } }));
    expect(after?.kind).toBe('talk');
    if (after?.kind !== 'talk') return;
    expect(after.view.lines).toHaveLength(2);
    expect(after.view.replies).toHaveLength(2);
    expect(sol.storyTopics.map((t) => t.step)).toEqual([2, 3, 4]);
  });
});

describe('Rook', () => {
  const rook = SCRIPTS.rook!;
  const RULES = ['Be friendly to each other.', 'Everyone has a duty. Be part of the team and work.', 'Never go out into the maze.'];

  test('Rook\'s lines keep clear of the films\' framing (ruling P2-R14)', () => {
    const all = [
      ...Object.values(rook.nodes).flatMap((n) => [...n.lines, ...n.replies.map((r) => r.text)]),
      ...rook.everyday.map((l) => l.text),
    ];
    for (const text of all) {
      expect(text, text).not.toMatch(/only three/i);
      expect(text, text).not.toMatch(/nobody stays out there/i);
      expect(text, text).not.toMatch(/\b(survived?|survives) (a|the) night\b/i);
    }
    // The spec's point stays: anyone caught outside when the gates shut dies.
    expect(rook.everyday[0].text).toMatch(/dies/);
  });

  test('Rook states the three rules', () => {
    const at = opener(rook, { notFlag: 'rook.rules' });
    expect(at).toBeGreaterThan(opener(rook, { notFlag: 'met.rook' })); // an extra: after the intro
    const rules = rook.nodes[rook.openers[at].node];
    const where = RULES.map((r) => rules.lines.indexOf(r));
    expect(where.every((i) => i >= 0)).toBe(true);
    expect(where).toEqual([...where].sort((a, b) => a - b)); // in order
    expect(rules.replies.length).toBeGreaterThanOrEqual(2);
    for (const r of rules.replies) expect(r.effects).toContainEqual({ flag: 'rook.rules' });
    // Meeting him leads straight on to them.
    const intro = rook.nodes[rook.openers[opener(rook, { notFlag: 'met.rook' })].node];
    for (const r of intro.replies) expect(r.next).toBe(rook.openers[at].node);
    // The day after the first rules, a talk opens on his trust's node, not the rules again.
    const next = openTalk(rook, ctx('rook', { day: 2, flags: { 'met.rook': 1, 'rook.rules': 1 } }));
    expect(next?.kind).toBe('talk');
    expect(next?.kind === 'talk' && next.view.lines.some((l) => RULES.includes(l))).toBe(false);
  });

  test('Rook\'s word on the maze comes after the rules, never on day 1, and leaves every day band its turn', () => {
    const extra = rook.everyday.filter((l) => !isBand(l.when));
    expect(extra).toHaveLength(1);
    const maze = extra[0].text;
    expect(rook.everyday[0].text).toBe(maze); // ahead of the bands
    // Ruling P2-R11: the second and third days after he gave the rules.
    expect(extra[0].when).toEqual({ since: { flag: 'rook.rules', days: 2 }, within: { flag: 'rook.rules', days: 3 } });
    // A run where he gives the rules on day 1 and the newcomer talks to him every day after.
    const flags = { 'met.rook': 1, 'rook.rules': 1 };
    const leads = Array.from({ length: 12 }, (_, i) => {
      const o = openTalk(rook, ctx('rook', { day: i + 1, flags }));
      if (o?.kind !== 'talk') throw new Error(`day ${i + 1}: no talk`);
      return o.view.lines[0];
    });
    expect(leads[0]).not.toBe(maze);
    expect(leads).toContain(maze);
    for (const l of rook.everyday) expect(leads, l.text).toContain(l.text);
    // Heard the rules late: the word still comes, and never on the day itself.
    const late = Array.from({ length: 6 }, (_, i) => openTalk(rook, ctx('rook', { day: 5 + i, flags: { 'met.rook': 5, 'rook.rules': 5 } })));
    expect(late.map((o) => o?.kind)).toEqual(Array(6).fill('talk'));
    const lateLeads = late.map((o) => (o?.kind === 'talk' ? o.view.lines[0] : null));
    expect(lateLeads).toContain(maze);
    expect(lateLeads[0]).not.toBe(maze);
  });
});

describe('the eight of the duties and the watch', () => {
  const EIGHT: readonly NpcId[] = ['mara', 'pell', 'juno', 'bram', 'tamsin', 'ewan', 'fen', 'kit'];
  /** Two conditions alike whatever order their keys were written in. */
  const alike = (a: Cond | undefined, b: Cond): boolean =>
    JSON.stringify(Object.entries(a ?? {}).sort()) === JSON.stringify(Object.entries(b).sort());
  const group = (s: Script, when: Cond): string[] => s.everyday.filter((l) => alike(l.when, when)).map((l) => l.text);
  const at = (s: Script, when: Cond): number => s.openers.findIndex((o) => alike(o.when, when));
  /** The talk a script opens at `o`, which must be a talk. */
  const view = (s: Script, o: Partial<TalkCtx>) => {
    const t = openTalk(s, ctx(s.npc, o));
    if (t?.kind !== 'talk') throw new Error(`${s.npc}: no talk at ${JSON.stringify(o)}`);
    return t.view;
  };
  const met = (id: NpcId, day = 1, more: Record<string, number> = {}) => ({ [`met.${id}`]: day, ...more });
  /** Every word a person says: their nodes' lines and their everyday lines. */
  const said = (s: Script): string[] => [...Object.values(s.nodes).flatMap((n) => n.lines), ...s.everyday.map((l) => l.text)];

  test('the eight have their own lines and extras', () => {
    for (const id of EIGHT) {
      expect(SCRIPTS[id], id).toBeDefined();
      expect(SCRIPTS[id]!.npc).toBe(id);
    }

    // Bram talks while he works: three lines of his own on a duty day with him, in turn, in place of the duty line.
    const bram = SCRIPTS.bram!;
    const chatter = group(bram, { dutyToday: true });
    expect(chatter).toHaveLength(3);
    expect(bram.everyday.filter((l) => l.when?.dutyToday !== undefined)).toHaveLength(3);
    expect([1, 2, 3].map((day) => view(bram, { day, flags: met('bram'), dutyToday: true }).lines[0])).toEqual(chatter);

    // Tamsin trades gossip for help in the kitchen: four lines, from level 1, only on a day she has you cooking.
    const tamsin = SCRIPTS.tamsin!;
    const gossip = group(tamsin, { trust: [1, 3], dutyToday: true });
    expect(gossip).toHaveLength(4);
    const tamsinLead = (trust: number, dutyToday: boolean, day = 1) => view(tamsin, { trust, day, flags: met('tamsin'), dutyToday }).lines[0];
    expect([1, 2, 3, 4].map((day) => tamsinLead(25, true, day))).toEqual(gossip);
    expect(gossip).not.toContain(tamsinLead(17, true)); // met, but no help yet: level 0
    expect(gossip).not.toContain(tamsinLead(24, true));
    expect(gossip).not.toContain(tamsinLead(25, false)); // level 1, but not a day in her kitchen
    expect(tamsinLead(17, true)).toBe(group(tamsin, { dutyToday: true })[0]); // the duty line, at level 0
    // Who eats with whom: three always eat apart, and she never says why.
    expect(gossip.some((l) => /Dace/.test(l) && /Lio/.test(l) && /Wren/.test(l))).toBe(true);
    for (const l of gossip) expect(l, l).not.toMatch(/\bbecause\b/i);

    // Juno helps those who help her first: until a duty with her she asks for it, and after one she is warmer.
    const juno = SCRIPTS.juno!;
    const helpFirst = group(juno, { trust: [0, 0], notFlag: 'duty.juno' });
    expect(helpFirst).toHaveLength(2);
    const cold = view(juno, { trust: 20, day: 1, flags: met('juno') });
    const warm = view(juno, { trust: 20, day: 1, flags: met('juno', 1, { 'duty.juno': 1 }) });
    expect(warm).not.toEqual(cold);
    expect(helpFirst).toContain(cold.lines[0]);
    for (const l of warm.lines) expect(helpFirst).not.toContain(l);
    const warmAt = juno.openers.findIndex((o) => o.when.flag === 'duty.juno');
    expect(warmAt).toBeGreaterThan(at(juno, { notFlag: 'met.juno' }));
    expect(juno.openers[warmAt].node).toBe(warm.node);

    // Ewan says little: every line 60 characters at most.
    for (const l of said(SCRIPTS.ewan!)) expect(l.length, l).toBeLessThanOrEqual(60);

    // A one-time talk's replies, and only they, mark it said.
    const ONCE: [NpcId, string, Cond][] = [
      ['mara', 'mara.asked', { notFlag: 'mara.asked' }],
      ['ewan', 'ewan.tools', { trust: [2, 3], notFlag: 'ewan.tools' }],
      ['kit', 'kit.whisperers', { trust: [1, 3], notFlag: 'kit.whisperers' }],
    ];
    for (const [id, flag, when] of ONCE) {
      const s = SCRIPTS[id]!;
      const i = at(s, when);
      expect(i, `${id}: the ${flag} opener`).toBeGreaterThan(at(s, { notFlag: `met.${id}` }));
      expect(i, `${id}: the ${flag} opener`).toBeLessThan(at(s, { phase: ['dusk'] }));
      const node = s.openers[i].node;
      for (const r of s.nodes[node].replies) expect(r.effects, `${id}: ${r.text}`).toContainEqual({ flag });
      const setters = Object.entries(s.nodes).filter(([, n]) => n.replies.some((r) => r.effects?.some((e) => 'flag' in e && e.flag === flag)));
      expect(setters.map(([name]) => name), `${id}: who sets ${flag}`).toEqual([node]);
    }
    // Ewan has sharpened your tools from level 2, Kit tells of the three who meet from level 1, and Mara asks at once.
    expect(view(SCRIPTS.ewan!, { trust: 49, flags: met('ewan') }).node).not.toBe(SCRIPTS.ewan!.openers[at(SCRIPTS.ewan!, ONCE[1][2])].node);
    expect(view(SCRIPTS.ewan!, { trust: 50, flags: met('ewan') }).node).toBe(SCRIPTS.ewan!.openers[at(SCRIPTS.ewan!, ONCE[1][2])].node);
    expect(view(SCRIPTS.kit!, { trust: 24, flags: met('kit') }).node).not.toBe(SCRIPTS.kit!.openers[at(SCRIPTS.kit!, ONCE[2][2])].node);
    expect(view(SCRIPTS.kit!, { trust: 25, flags: met('kit') }).node).toBe(SCRIPTS.kit!.openers[at(SCRIPTS.kit!, ONCE[2][2])].node);
    expect(view(SCRIPTS.mara!, { trust: 20, flags: met('mara') }).node).toBe(SCRIPTS.mara!.openers[at(SCRIPTS.mara!, ONCE[0][2])].node);
  });

  test("Tamsin never sends you back to her kitchen on a day you're in it, and her gossip places nobody", () => {
    const tamsin = SCRIPTS.tamsin!;
    /** The text of every line said in every talk that opens at `o`, following every reply on show to its end. */
    const heard = (o: Partial<TalkCtx>): string[] => {
      const c = ctx('tamsin', o);
      const out: string[] = [];
      const seen = new Set<string>();
      const go = (v: ReturnType<typeof view>): void => {
        if (seen.has(v.node)) return;
        seen.add(v.node);
        out.push(...v.lines);
        for (const r of v.replies) {
          const next = chooseReply(tamsin, v, r.index, c).view;
          if (next) go(next);
        }
      };
      go(view(tamsin, o));
      return out;
    };
    const backToKitchen = /a day you're in my kitchen/;
    for (const trust of [25, 50, 75]) {
      for (const day of [1, 2, 3, 4, 9]) {
        // A day in her kitchen: her gossip leads, and nothing she says sends you to her kitchen.
        const kitchen = heard({ trust, day, flags: met('tamsin'), dutyToday: true });
        expect(group(tamsin, { trust: [1, 3], dutyToday: true })).toContain(kitchen[0]);
        for (const l of kitchen) expect(l, `trust ${trust}, day ${day}`).not.toMatch(backToKitchen);
      }
    }
    // Any other day at level 1, asking for news still gets the nudge to come and cook.
    const known = view(tamsin, { trust: 25, flags: met('tamsin') });
    const ask = known.replies.find((r) => r.text === 'Heard anything good?')!;
    expect(chooseReply(tamsin, known, ask.index, ctx('tamsin', { trust: 25, flags: met('tamsin') })).view!.lines[0]).toMatch(backToKitchen);
    // On a kitchen day the twin shows instead.
    const cooking = view(tamsin, { trust: 25, flags: met('tamsin'), dutyToday: true });
    expect(cooking.replies.map((r) => r.text)).not.toContain('Heard anything good?');
    expect(cooking.replies.map((r) => r.text)).toContain('Anything else going round?');
    // Everyone eats in their own cast slot, so gossip says what people do at a meal, never where they are: no word of
    // place or position, including those the earlier lines used (far end, as far from, apart from everyone, stands).
    const PLACE = new RegExp(`\\b(${[
      'middle', 'among', 'amongst', 'next to', 'beside', 'behind', 'front', 'back row', 'rows?', 'corner', 'far', 'near',
      'nearby', 'nearest', 'end of', 'ends?', 'edge', 'sides?', 'between', 'across', 'opposite', 'around', 'close to',
      'close by', 'apart', 'away from', 'stands?', 'standing', 'stood', 'sits?', 'sitting', 'sat', 'seats?', 'seated',
      'left', 'right', 'outer', 'inner',
    ].join('|')})\\b`, 'i');
    for (const l of group(tamsin, { trust: [1, 3], dutyToday: true })) expect(l, l).not.toMatch(PLACE);
  });

  test('Fen is curt until you help with the animals, then thaws once', () => {
    const fen = SCRIPTS.fen!;
    const curt = group(fen, { trust: [0, 0], notFlag: 'duty.fen' });
    expect(curt).toHaveLength(2);
    expect([1, 2].map((day) => view(fen, { trust: 5, day, flags: met('fen') }).lines[0])).toEqual(curt);
    const thawAt = fen.openers.findIndex((o) => o.when.flag === 'duty.fen');
    expect(thawAt).toBeGreaterThan(at(fen, { notFlag: 'met.fen' }));
    expect(thawAt).toBeLessThan(at(fen, { phase: ['dusk'] }));
    const thaw = view(fen, { trust: 13, day: 3, flags: met('fen', 1, { 'duty.fen': 3 }) });
    expect(thaw.node).toBe(fen.openers[thawAt].node);
    for (const l of thaw.lines) expect(curt).not.toContain(l);
    // Once thawed, she is back on her trust's node, and the curt lines are gone.
    const thawFlag = fen.nodes[thaw.node].replies[0].effects!.find((e) => 'flag' in e) as { flag: string };
    for (const r of fen.nodes[thaw.node].replies) expect(r.effects).toContainEqual(thawFlag);
    const later = view(fen, { trust: 14, day: 4, flags: met('fen', 1, { 'duty.fen': 3, [thawFlag.flag]: 3 }) });
    expect(later.node).toBe(fen.openers[at(fen, { trust: [0, 0] })].node);
    expect(curt).not.toContain(later.lines[0]);
  });

  test("Pell's word on the map holds in Act 1 and leaves every day band its turn", () => {
    const pell = SCRIPTS.pell!;
    const extra = pell.everyday.filter((l) => !isBand(l.when));
    expect(extra).toHaveLength(1);
    expect(pell.everyday[0]).toBe(extra[0]); // ahead of the bands
    expect(extra[0].when?.act).toEqual([1]);
    expect(extra[0].text).toMatch(/map/i);
    expect(extra[0].text).toMatch(/runner/i);
    // Met on day 1 and talked to every day after: the word comes, never on the day she is met, and every band is heard.
    const leads = Array.from({ length: 12 }, (_, i) => view(pell, { day: i + 1, flags: met('pell') }).lines[0]);
    expect(leads[0]).not.toBe(extra[0].text);
    for (const l of pell.everyday) expect(leads, l.text).toContain(l.text);
    // Never past Act 1: a runner has the map.
    for (let day = 1; day <= 12; day++) expect(view(pell, { day, act: 2, flags: met('pell') }).lines[0]).not.toBe(extra[0].text);
  });

  test('Kit tells who cut it close at dusk, and nobody says a franchise word', () => {
    const kit = SCRIPTS.kit!;
    expect(view(kit, { phase: 'dusk', flags: met('kit', 1, { 'kit.whisperers': 1 }) }).lines).toEqual(kit.nodes[kit.openers[at(kit, { phase: ['dusk'] })].node].lines);
    const bad = /\b(glade|gladers?|grievers?|wicked|wckd|greenie|greenbean|shuck|klunk|slinthead|shanks?|med-?jacks?|homestead|keepers?|cranks?|bloodhouse|sloppers?|baggers?|track-?hoes?|beetle ?blades?|thomas|minho|newt|alby|gally|chuck|teresa|frypan|winston|zart|ben|clint|jeff)\b/i;
    for (const id of EIGHT) {
      const s = SCRIPTS[id]!;
      for (const l of [...said(s), ...Object.values(s.nodes).flatMap((n) => n.replies.map((r) => r.text))]) {
        expect(l, `${id}: ${l}`).not.toMatch(bad);
        expect(l, `${id}: ${l}`).not.toMatch(/the Box|the Changing|Map Room|the Scorch/);
        expect(l, `${id}: ${l}`).not.toMatch(/\b(survived?|survives) (a|the) night\b/i);
      }
    }
  });
});

test('scriptFor gives the written script, or a fallback until Task 13b writes every one', () => {
  expect(scriptFor('rook')).toBe(SCRIPTS.rook);
  expect(scriptFor('sol')).toBe(SCRIPTS.sol);
  expect(scriptFor('mara')).toBe(SCRIPTS.mara);
  const f = scriptFor('ivo');
  expect(f).toEqual(fallbackScript('ivo'));
  expect(f.npc).toBe('ivo');
  expect(f.everyday.map((l) => l.text)).toEqual(['They nod and go back to their work.']);
  const o = openTalk(f, ctx('ivo', { day: 7, trust: 80, phase: 'dusk', carrying: 'meal' }));
  expect(o).toEqual({
    kind: 'talk',
    view: { npc: 'ivo', node: expect.any(String), lines: ['They nod and go back to their work.'], replies: [{ text: 'Later.', index: 0 }, { text: 'Sorry, carry on.', index: 1 }] },
  });
});

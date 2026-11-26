import { describe, expect, test } from 'vitest';
import { CAST, npcDef, type NpcId } from '../../src/people/cast';
import { SCRIPTS, fallbackScript, scriptFor } from '../../src/people/lines';
import { applyTrust, livePeople, newPeople, trustLevel } from '../../src/people/state';
import { caughtLine, checkScript, openTalk, type Cond, type Script, type TalkCtx, type TalkNode } from '../../src/people/talk';

// The written conversations (spec §6.4): every script in SCRIPTS, as Tasks 13a and 13b add them, checked for dead ends
// and for the common set (Task 6's table); then each person's own lines.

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

/** Everyone whose lines are written in this tree: Rook and Sol (Task 6), the runners, the whisperers and the arrivals. */
const WRITTEN: readonly NpcId[] = ['rook', 'sol', 'ivo', 'cass', 'oren', 'dace', 'lio', 'wren', 'tove', 'arlo'];

test('every person has their own lines', () => {
  for (const id of WRITTEN) {
    expect(SCRIPTS[id], id).toBeDefined();
    expect(scriptFor(id), id).toBe(SCRIPTS[id]);
  }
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
    // In order: the intro, the extras, the evening, the trust openers. No opener waits on a meeting, the whisperers'
    // included: walking up to one, they see you and break up first (ruling P2-R19).
    expect(introAt, `${id}: order`).toBe(0);
    expect(s.openers.filter((o) => o.when.meeting !== undefined), `${id}: no meeting opener`).toEqual([]);
    expect(eveningAt, `${id}: order`).toBe(n - 5);
    const storyNodes = new Set<string>();
    for (const [level, at] of levels.entries()) {
      const o = s.openers[at];
      expect(o.everyday, `${id}: level ${level}`).toBe(true);
      const t = node(o.node);
      expect(t.lines.length, `${id}: level ${level} lines`).toBeGreaterThanOrEqual(1);
      expect(t.lines.length, `${id}: level ${level} lines`).toBeLessThanOrEqual(2);
      const meal = t.replies.filter((r) => same(r.when, { carrying: 'meal' }));
      // The story reply waits on the story flag. An arrival's also waits two days after you meet them, so their story
      // never tells of nights they have not had here (ruling P2-R34); everyone else's is exactly { notFlag }.
      const storyWhen: Cond = def.arrivesOn ? { notFlag: story, since: { flag: met, days: 2 } } : { notFlag: story };
      const told = t.replies.filter((r) => same(r.when, storyWhen));
      expect(t.replies.length - meal.length - told.length, `${id}: level ${level}'s own replies`).toBe(2);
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

/** The spoken text of a script: its nodes' lines and replies, its everyday, silent and caught lines. */
const said = (s: Script): string[] => [
  ...Object.values(s.nodes).flatMap((n) => [...n.lines, ...n.replies.map((r) => r.text)]),
  ...s.everyday.map((l) => l.text),
  ...(s.silent?.lines ?? []),
  ...(s.caught ?? []),
];
/** The first line of the talk that opens under `o`: the day's everyday line where one leads in. Null when none opens. */
const leadOn = (s: Script, o: Partial<TalkCtx>): string | null => {
  const t = openTalk(s, ctx(s.npc, o));
  return t?.kind === 'talk' ? (t.view.lines[0] ?? null) : null;
};

describe('the runners', () => {
  test('Ivo jokes his way through every day band, once about the cookhouse', () => {
    const ivo = SCRIPTS.ivo!;
    expect(ivo.everyday.every((l) => isBand(l.when)), 'no extras ahead of the bands').toBe(true);
    expect(ivo.everyday.filter((l) => /cookhouse/i.test(l.text)).length).toBeGreaterThanOrEqual(1);
  });

  test("Cass's word on the walls comes once she trusts you a little, and leaves every day band its turn", () => {
    const cass = SCRIPTS.cass!;
    const extra = cass.everyday.filter((l) => !isBand(l.when));
    expect(extra).toHaveLength(1);
    const walls = extra[0].text;
    expect(cass.everyday[0].text).toBe(walls); // ahead of the bands
    expect(extra[0].when?.trust).toEqual([1, 3]); // level 1 and up
    expect(walls).toMatch(/wall/i);
    // Met on day 1 and talked to every day after, at level 1: the word comes, though not on the day you meet, and
    // every band line is heard too.
    const flags = { 'met.cass': 1 };
    const leads = Array.from({ length: 12 }, (_, i) => leadOn(cass, { day: i + 1, trust: 30, flags }));
    expect(leads[0]).not.toBe(walls);
    expect(leads).toContain(walls);
    for (const l of cass.everyday) expect(leads, l.text).toContain(l.text);
    // At level 0 she keeps it to herself.
    const cold = Array.from({ length: 12 }, (_, i) => leadOn(cass, { day: i + 1, trust: 10, flags }));
    expect(cold).not.toContain(walls);
  });

  test('Oren is sore about the newcomer while he trusts you least, and only then', () => {
    const oren = SCRIPTS.oren!;
    // Ruling P2-R35: the soreness is his level-0 node's own two lines, after the day's line, not an everyday group
    // that would hide his day lines while his trust is low.
    expect(oren.everyday.every((l) => isBand(l.when)), 'no extras ahead of the bands').toBe(true);
    const sore = oren.nodes[oren.openers[opener(oren, { trust: [0, 0] })].node].lines;
    expect(sore).toHaveLength(2);
    const flags = { 'met.oren': 1 };
    const days13 = oren.everyday.filter((l) => same(l.when, { days: [1, 3] })).map((l) => l.text);
    for (const day of [1, 2, 3]) {
      const t = openTalk(oren, ctx('oren', { day, trust: 10, flags }));
      expect(t?.kind === 'talk' && t.view.lines, `day ${day}`).toEqual([days13[(day - 1) % 2], ...sore]);
    }
    for (const day of [1, 2, 4, 9]) {
      const t = openTalk(oren, ctx('oren', { day, trust: 30, flags }));
      expect(t?.kind === 'talk' && t.view.lines.some((l) => sore.includes(l)), `day ${day} at level 1`).toBe(false);
    }
  });

  test("Oren's first days are heard at his real trust, fed every day or never (ruling P2-R35)", () => {
    const oren = SCRIPTS.oren!;
    const band = (days: [number, number]): string[] => oren.everyday.filter((l) => same(l.when, { days })).map((l) => l.text);
    for (const fed of [true, false]) {
      const st = livePeople(newPeople());
      expect(st.trust.oren).toBe(npcDef('oren').trustStart);
      // Day 1: you meet him, and that talk counts. Then a talk every day, and a bowl every day if fed: the most a player
      // can do for him, since he has no duty to work beside. Each talk opens before its talk point (game/people.ts).
      applyTrust(st, 'oren', 'intro', 1);
      applyTrust(st, 'oren', 'talk', 1);
      const leads: string[] = [];
      const levels: number[] = [];
      for (let day = 1; day <= 8; day++) {
        levels.push(trustLevel(st.trust.oren));
        const t = openTalk(oren, ctx('oren', { day, trust: st.trust.oren, flags: { 'met.oren': 1 } }));
        if (t?.kind !== 'talk') throw new Error(`day ${day}: no talk`);
        leads.push(t.view.lines[0]);
        applyTrust(st, 'oren', 'talk', day);
        if (fed) applyTrust(st, 'oren', 'meal', day);
      }
      expect(levels.slice(0, 3), `fed ${fed}: still level 0 on days 1-3`).toEqual([0, 0, 0]);
      for (const l of band([1, 3])) expect(leads.slice(0, 3), `fed ${fed}: ${l}`).toContain(l);
      for (const l of band([4, 8])) expect(leads.slice(3), `fed ${fed}: ${l}`).toContain(l);
    }
  });
});

test('the whisperers are curt when caught', () => {
  const whisperers = CAST.filter((d) => d.whisperer).map((d) => d.id);
  expect(whisperers).toEqual(['dace', 'lio', 'wren']);
  for (const id of whisperers) {
    const s = SCRIPTS[id]!;
    expect(s, id).toBeDefined();
    // Two curt lines as a meeting breaks up, toasted in turn by day (Task 9).
    expect(s.caught, `${id}: caught`).toHaveLength(2);
    for (const l of s.caught!) expect(l.length, `${id}: ${l}`).toBeLessThanOrEqual(60);
    expect([1, 2, 3].map((day) => caughtLine(s, day))).toEqual([s.caught![0], s.caught![1], s.caught![0]]);
    // Ruling P2-R19: caught at a meeting they walk off, so nothing opens on one and no reply breaks one up.
    expect(s.openers.some((o) => o.when.meeting !== undefined), `${id}: meeting opener`).toBe(false);
    const replies = Object.values(s.nodes).flatMap((n) => n.replies);
    expect(replies.some((r) => r.effects?.some((e) => 'breakMeeting' in e)), `${id}: breakMeeting`).toBe(false);
    // Cold for two days after catching you creeping up: one opener straight after the intro, so ahead of the evening
    // and every trust level, with no small talk.
    const spied = `spied.${id}`;
    const coldAt = opener(s, { within: { flag: spied, days: 2 } });
    expect(coldAt, `${id}: cold opener`).toBe(1);
    expect(s.openers[coldAt].everyday, `${id}: cold small talk`).toBeFalsy();
    const cold = s.openers[coldAt].node;
    const met = { [`met.${id}`]: 1 };
    for (const phase of ['day', 'dusk'] as const) {
      for (const trust of [10, 60, 90]) {
        for (const ago of [0, 1, 2]) {
          const o = openTalk(s, ctx(id, { day: 6, trust, phase, flags: { ...met, [spied]: 6 - ago } }));
          expect(o?.kind === 'talk' && o.view.node, `${id}: ${ago} days after, ${phase}, trust ${trust}`).toBe(cold);
        }
        const later = openTalk(s, ctx(id, { day: 6, trust, phase, flags: { ...met, [spied]: 3 } }));
        expect(later?.kind === 'talk' && later.view.node, `${id}: 3 days after`).not.toBe(cold);
      }
    }
    // Never caught: never cold.
    expect(openTalk(s, ctx(id, { day: 6, flags: met }))).not.toMatchObject({ view: { node: cold } });
  }
});

/**
 * Each arrival's line for the day they come up (ruling P2-R34): in turn by day it is the one their arrival day lands
 * on, and it assumes no night spent here yet.
 */
const FIRST_DAY: Readonly<Record<string, string>> = {
  tove: "Tamsin has me on the pots. She never stops talking. I can't keep anyone's name straight.",
  arlo: "What day is it? Don't tell me. I wrote it down. Somewhere. Here. Good.",
};

test('the arrivals speak only from their day', () => {
  const arrivals = CAST.filter((d) => d.arrivesOn !== undefined);
  expect(arrivals.map((d) => [d.id, d.arrivesOn])).toEqual([['tove', 18], ['arlo', 34]]);
  for (const { id, arrivesOn } of arrivals) {
    const s = SCRIPTS[id]!;
    expect(s, id).toBeDefined();
    const day = arrivesOn!;
    // Every everyday line is dated from the day they come up or later.
    for (const l of s.everyday) expect(l.when?.days?.[0] ?? 0, `${id}: ${l.text}`).toBeGreaterThanOrEqual(day);
    const everyday = new Set(s.everyday.map((l) => l.text));
    const flags = { [`met.${id}`]: 1 };
    for (const trust of [20, 30, 60, 90]) {
      for (let d = 1; d < day; d++) {
        const t = openTalk(s, ctx(id, { day: d, trust, flags }));
        expect(t?.kind === 'talk' && t.view.lines.filter((l) => everyday.has(l)), `${id}: day ${d}`).toEqual([]);
      }
      expect(everyday.has(leadOn(s, { day, trust, flags: { [`met.${id}`]: day } }) ?? ''), `${id}: day ${day}`).toBe(true);
    }
    // On the day they come up, the lead-in is their first-day line.
    for (const trust of [20, 30]) expect(leadOn(s, { day, trust, flags: { [`met.${id}`]: day } }), `${id}: day ${day}`).toBe(FIRST_DAY[id]);
    // Their story waits two days after you meet them: never on the day they come up, nor the next.
    const met = `met.${id}`;
    const storyWhen: Cond = { notFlag: `story.${id}.1`, since: { flag: met, days: 2 } };
    for (const [d, shown] of [[day, false], [day + 1, false], [day + 2, true], [day + 9, true]] as const) {
      const t = openTalk(s, ctx(id, { day: d, trust: 30, flags: { [met]: day } }));
      if (t?.kind !== 'talk') throw new Error(`${id}: day ${d}: no talk`);
      const at = s.nodes[t.view.node].replies.findIndex((r) => same(r.when, storyWhen));
      expect(at, `${id}: story reply on ${t.view.node}`).toBeGreaterThanOrEqual(0);
      expect(t.view.replies.some((r) => r.index === at), `${id}: story on day ${d}`).toBe(shown);
    }
    // You greet them now: their intro notes you were new not long ago yourself.
    const intro = s.nodes[s.openers[opener(s, { notFlag: `met.${id}` })].node];
    expect(intro.lines.join(' '), `${id}: intro`).toMatch(/not long ago/i);
  }
});

test("Task 13b's people keep Phase 4's secrets: no pages, nothing sealed", () => {
  for (const id of ['ivo', 'cass', 'oren', 'dace', 'lio', 'wren', 'tove', 'arlo'] as const) {
    for (const text of said(SCRIPTS[id]!)) expect(text, `${id}: ${text}`).not.toMatch(/\bpages?\b|\bsealed\b/i);
  }
});

test('Ruling P2-R33: no keepsake to hand over, and nothing brought up in the cage', () => {
  const topics = (s: Script): string[] => s.storyTopics.map((t) => t.topic);
  // Ivo: no carved figure, nothing he gives you to keep or to carry for him; he is still the joker of the cookhouse line.
  const ivo = SCRIPTS.ivo!;
  for (const text of [...said(ivo), ...topics(ivo)]) {
    expect(text, `ivo: ${text}`).not.toMatch(/carv|whittl|keepsake|figur|deliver|\bkeep (this|it|one)\b|give (this|it) to/i);
  }
  expect(topics(ivo).find((t) => /after the rescue/.test(t)), 'ivo: step 4 follows the rescue').toBeDefined();
  // Tove, and Arlo with her: no note, word, message or thing carried up in the cage, and no "last one".
  for (const id of ['tove', 'arlo'] as const) {
    const s = SCRIPTS[id]!;
    for (const text of [...said(s), ...topics(s)]) {
      expect(text, `${id}: ${text}`).not.toMatch(/\b(note|message|letter|holding|clutch\w*|last one)\b/i);
    }
  }
  const tove = SCRIPTS.tove!;
  const toveStoryWhen: Cond = { notFlag: 'story.tove.1', since: { flag: 'met.tove', days: 2 } };
  const toveStory = [...tove.nodes[tove.openers[opener(tove, { trust: [1, 1] })].node].replies.filter((r) => same(r.when, toveStoryWhen))
    .flatMap((r) => [r.text, ...tove.nodes[r.next].lines]), ...topics(tove)];
  for (const text of toveStory) expect(text, `tove: ${text}`).not.toMatch(/\bwords?\b/i);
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

test('scriptFor gives the written script, or a fallback until Task 13b writes every one', () => {
  expect(scriptFor('rook')).toBe(SCRIPTS.rook);
  expect(scriptFor('sol')).toBe(SCRIPTS.sol);
  const f = scriptFor('mara');
  expect(f).toEqual(fallbackScript('mara'));
  expect(f.npc).toBe('mara');
  expect(f.everyday.map((l) => l.text)).toEqual(['They nod and go back to their work.']);
  const o = openTalk(f, ctx('mara', { day: 7, trust: 80, phase: 'dusk', carrying: 'meal' }));
  expect(o).toEqual({
    kind: 'talk',
    view: { npc: 'mara', node: expect.any(String), lines: ['They nod and go back to their work.'], replies: [{ text: 'Later.', index: 0 }, { text: 'Sorry, carry on.', index: 1 }] },
  });
});

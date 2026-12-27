import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { CAST, npcDef, type NpcId } from '../../src/people/cast';
import * as lines from '../../src/people/lines';
import { SCRIPTS, scriptFor } from '../../src/people/lines';
import { absentAt } from '../../src/people/lives';
import { applyTrust, livePeople, newPeople, trustLevel } from '../../src/people/state';
import {
  caughtLine, checkScript, chooseReply, holds, LATE_MEETING_DAY, metLate, offers, openTalk, type Cond, type Script, type TalkCtx,
  type TalkNode, type TalkView,
} from '../../src/people/talk';
import { F, MISSION_IDS, TALK_SETS, heard, mission, type MissionId, type StorySignal } from '../../src/story/ids';
import { actFor } from '../../src/story/missions';
import { SEED_FAULT, SEED_KINDS, seeded, seededRow, type SeededRow } from './seeded';

// The written conversations (spec §6.4): every script in SCRIPTS, as Tasks 13a and 13b add them, checked for dead ends
// and for the common set (Task 6's table); then each person's own lines.

const scripts = (): [NpcId, Script][] => Object.entries(SCRIPTS) as [NpcId, Script][];
const ctx = (npc: NpcId, o: Partial<TalkCtx> = {}): TalkCtx => ({
  npc, trust: 30, day: 1, act: 1, phase: 'day', flags: {}, carrying: null, meeting: false, dutyToday: false,
  name: null, rescue: 'none', stores: newPeople().stores, ...o,
});
const same = (a: Cond | undefined, b: Cond): boolean => JSON.stringify(a) === JSON.stringify(b);
const opener = (s: Script, when: Cond) => s.openers.findIndex((o) => same(o.when, when));
/** A day band: an everyday line whose only condition is its days. */
const isBand = (when: Cond | undefined): boolean => !!when && Object.keys(when).length === 1 && !!when.days;
/**
 * A newcomer's band: an everyday line whose only conditions are the days since they came (`came.<id>`): `flag`,
 * `within` or `since`, each on that flag.
 */
const isCameBand = (when: Cond | undefined): boolean => {
  if (!when || Object.keys(when).length === 0) return false;
  const names = Object.entries(when).map(([k, v]) => (k === 'flag' ? v : k === 'within' || k === 'since' ? (v as { flag: string }).flag : null));
  return names.every((n) => typeof n === 'string' && /^came\.[a-z]+$/.test(n));
};
/** An act line: an everyday line whose only condition is an act after the first, so Act 1 hears the bands as before. */
const isActLine = (when: Cond | undefined): boolean => !!when && Object.keys(when).length === 1 && !!when.act && !when.act.includes(1);
const BANDS: [number, number][] = [[1, 3], [4, 8], [9, Infinity]];
/** The people whose duty puts a duty line ahead of their bands. */
const DUTY_LINE: readonly NpcId[] = ['bram', 'tamsin', 'juno', 'ewan', 'fen'];

test('every person has their own lines', () => {
  // All nineteen: every CAST id has its own script, scriptFor gives exactly that, and SCRIPTS holds nobody else.
  const ids = CAST.map((d) => d.id);
  expect(ids).toHaveLength(19);
  for (const id of ids) {
    expect(SCRIPTS[id], id).toBeDefined();
    expect(scriptFor(id), id).toBe(SCRIPTS[id]);
  }
  expect(Object.keys(SCRIPTS).sort()).toEqual([...ids].sort());
  for (const [id, s] of scripts()) expect(s.npc).toBe(id);
  // The stand-in is gone: nobody is left to nod and go back to their work.
  expect('fallbackScript' in lines).toBe(false);
  for (const id of ids) expect(scriptFor(id).everyday.map((l) => l.text), id).not.toContain('They nod and go back to their work.');
});

test('every script has no dead ends', () => {
  for (const [id, s] of scripts()) expect(checkScript(s), id).toEqual([]);
});

test('checkScript over all 19 scripts takes at most 3 s (median of 3 runs)', () => {
  const runs = [0, 1, 2].map(() => {
    const t0 = performance.now();
    for (const [, s] of scripts()) checkScript(s);
    return (performance.now() - t0) / 1000;
  }).sort((a, b) => a - b);
  expect(runs[1]).toBeLessThanOrEqual(3);
}, 15_000);

/**
 * Each script's seeded faults (tests/people/seeded.ts), each kind as checkScript found them without its memo: how many,
 * and their digest. A script's edit changes its row: `node scripts/seeded-reference.mjs --write` re-derives them from
 * the walk before the memo (talk.ts at 4f02c83, taught `noFlags` and today's flag cap), and writes nothing unless
 * today's walk finds the very same faults on every script and every kind.
 */
const SEEDED: Record<NpcId, SeededRow> = {
  rook: { few: [37, '9669c0bf'], many: [37, 'f8fe3e07'], end: [37, 'f91d26d8'], none: [1, '858a3cb3'] },
  mara: { few: [23, '44a1a8d1'], many: [23, '4033c771'], end: [23, '4feb5a10'], none: [1, '858a3cb3'] },
  ivo: { few: [38, '93f20803'], many: [38, 'a45e9493'], end: [38, '486efa61'], none: [1, '858a3cb3'] },
  cass: { few: [38, 'fe43e5b2'], many: [38, '565f48d2'], end: [38, '00c0a46c'], none: [1, '858a3cb3'] },
  oren: { few: [36, '44d4cfce'], many: [36, 'd1ee3dde'], end: [36, '3b295b50'], none: [1, '858a3cb3'] },
  pell: { few: [53, '7ba50e5c'], many: [53, '52734cd8'], end: [53, '9c666f7b'], none: [1, '858a3cb3'] },
  juno: { few: [30, '1aac1742'], many: [30, 'd57fa432'], end: [30, '58569884'], none: [1, '858a3cb3'] },
  bram: { few: [19, '0ae97a70'], many: [19, 'fa917dd0'], end: [19, '4e2237af'], none: [1, '858a3cb3'] },
  tamsin: { few: [21, 'b84acedf'], many: [21, 'caa3a0d7'], end: [21, '6c9f99c8'], none: [1, '858a3cb3'] },
  ewan: { few: [24, 'c07a4988'], many: [24, '4d99698c'], end: [24, 'a5e04f48'], none: [1, '858a3cb3'] },
  fen: { few: [20, 'b8fa9c0b'], many: [20, 'dc952677'], end: [20, '56c2d6a5'], none: [1, '858a3cb3'] },
  kit: { few: [27, '882949c4'], many: [27, 'dce97b84'], end: [27, '4cc06637'], none: [1, '858a3cb3'] },
  sol: { few: [9, '08a0440f'], many: [9, 'ac890673'], end: [9, 'e8e30a58'], none: [1, '858a3cb3'] },
  dace: { few: [27, '301474de'], many: [27, '8aab03e2'], end: [27, 'c9b57fdb'], none: [1, '858a3cb3'] },
  lio: { few: [19, '94d9b22c'], many: [19, 'e736dbac'], end: [19, '3170a183'], none: [1, '858a3cb3'] },
  wren: { few: [28, 'd8045497'], many: [28, '58e90cab'], end: [28, '6e3f0fef'], none: [1, '858a3cb3'] },
  tove: { few: [18, '37cf1872'], many: [18, '4ddd0e2e'], end: [18, 'd5a8ce84'], none: [1, '858a3cb3'] },
  arlo: { few: [18, '83290784'], many: [18, '252183dc'], end: [18, '90c322c2'], none: [1, '858a3cb3'] },
  hollis: { few: [15, 'c5d30859'], many: [15, '59bf667d'], end: [15, 'a2746c92'], none: [1, '858a3cb3'] },
};

test('a cheaper walk checks no less: every seeded fault is found, at the combination it was found at before', () => {
  expect(Object.fromEntries(scripts().map(([id, s]) => [id, seededRow(checkScript, s)]))).toEqual(SEEDED);
  // The seeding is real: on a script with no fault of its own, the seeded faults are the only ones.
  const s = SCRIPTS.sol!;
  expect(checkScript(s)).toEqual([]);
  for (const kind of SEED_KINDS) {
    const faults = checkScript(seeded(s, kind));
    expect(faults.length, kind).toBeGreaterThan(0);
    for (const f of faults) expect(f, kind).toMatch(SEED_FAULT[kind]);
  }
}, 60_000);

test('each script has the common set', () => {
  for (const [id, s] of scripts()) {
    if (id === 'sol') continue;
    const def = npcDef(id);
    const node = (name: string): TalkNode => {
      expect(s.nodes[name], `${id}: node ${name}`).toBeDefined();
      return s.nodes[name];
    };
    const met = `met.${id}`, story = `story.${id}.1`;
    // The intro: 2–4 lines, 3 replies, each meeting them and their trust's intro gain. So is every intro for a first
    // meeting that comes later (a late day, or at the rescue), which may stand ahead of it (a new game's first talk is
    // the intro all the same: see the test below).
    const introAt = opener(s, { notFlag: met });
    expect(introAt, `${id}: intro`).toBeGreaterThanOrEqual(0);
    for (const o of s.openers.slice(0, introAt + 1).filter((o) => o.when.notFlag === met)) {
      const intro = node(o.node);
      expect(intro.lines.length, `${id}: ${o.node} lines`).toBeGreaterThanOrEqual(2);
      expect(intro.lines.length, `${id}: ${o.node} lines`).toBeLessThanOrEqual(4);
      expect(intro.replies, `${id}: ${o.node} replies`).toHaveLength(3);
      for (const r of intro.replies) expect(r.effects, `${id}: ${r.text}`).toEqual(expect.arrayContaining([{ flag: met }, { trust: 'intro' }]));
    }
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
    // In order: the intro (after any for a later first meeting), the extras, the evening, the trust openers. No opener
    // waits on a meeting, the whisperers' included: walking up to one, they see you and break up first (ruling P2-R19).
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
      // Two of their own on show at once. A pair of twins gated on dutyToday counts once: one shows on a day of the
      // duty with them, the other on any other day (Tamsin's, on her gossip).
      const own = t.replies.filter((r) => !meal.includes(r) && !told.includes(r));
      // Juno's twins turn on her duty flag instead: until a duty with her, "Can I help?" stands in for a way to leave.
      for (const r of own) {
        if (!r.when) continue;
        const keys = Object.keys(r.when);
        const dutyFlag = id === 'juno' && keys.length === 1 && (r.when.flag === 'duty.juno' || r.when.notFlag === 'duty.juno');
        if (!dutyFlag) expect(keys, `${id}: level ${level}: ${r.text}`).toEqual(['dutyToday']);
      }
      for (const dutyToday of [false, true]) {
        for (const duty of [false, true]) {
          const c = ctx(id, { dutyToday, flags: duty ? { [`duty.${id}`]: 1 } : {} });
          const shown = own.filter((r) => holds(r.when, c));
          expect(shown, `${id}: level ${level}'s own replies${dutyToday ? ' on a duty day' : ''}${duty ? ' after a duty' : ''}`).toHaveLength(2);
        }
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
    // The day bands, last of the everyday lines (every extra stands ahead of them), each 90 characters at most. A
    // newcomer's are by the days since they came (`came.<id>`), not the calendar.
    const banded = def.arrivesOn ? isCameBand : isBand;
    const bands = s.everyday.filter((l) => banded(l.when));
    const firstBand = s.everyday.findIndex((l) => banded(l.when));
    expect(s.everyday.slice(firstBand).every((l) => banded(l.when)), `${id}: extras ahead of the bands`).toBe(true);
    for (const l of bands) expect(l.text.length, `${id}: ${l.text}`).toBeLessThanOrEqual(90);
    if (def.arrivesOn) {
      // Four lines, and the day they come leads with one of them (the one that needs no night here) on its own.
      expect(new Set(bands.map((l) => l.text)).size, `${id}: bands`).toBe(4);
      expect(bands[0].when, `${id}: the day they come`).toEqual({ flag: `came.${id}`, within: { flag: `came.${id}`, days: 0 } });
      for (const l of bands) expect(isBand(l.when), `${id}: ${l.text}`).toBe(false);
    } else {
      expect(bands, `${id}: bands`).toHaveLength(6);
      for (const days of BANDS) expect(bands.filter((l) => same(l.when, { days })), `${id}: days ${days}`).toHaveLength(2);
    }
    // The duty line, ahead of the bands, for the people whose duty you work beside them.
    if (DUTY_LINE.includes(id)) expect(s.everyday.some((l) => l.when?.dutyToday === true), `${id}: duty line`).toBe(true);
  }
});

/** What a new game may have set by the first days, whoever is met first: Act 1's start, a name, everyone else met. */
const EARLY_FLAGS: Record<string, number> = {
  ...Object.fromEntries(CAST.map((d) => [`met.${d.id}`, 1])),
  'm.trailer': 1, 'm.arrival': 1, 'm.night1': 1, 'm.place': 1, 'rook.rules': 1, 'rook.tour': 1, name: 1,
};

/**
 * A game in each act, from the first day that act can come: what the story has done by then, as actFor reads it. Act 2
 * the day after the test; Act 3 once the rescue is done and the whisperers' window open; Act 4 once the way out is found.
 */
const actStates = (): { act: 1 | 2 | 3 | 4; from: number; flags: Record<string, number>; rescue: TalkCtx['rescue'] }[] => {
  const pass = CONFIG.RUNNER_TEST.day, home = { [F.test]: pass, [F.help]: W.rescue, [F.helped]: W.rescue, [F.home]: W.rescue };
  return [
    { act: 1, from: 1, flags: EARLY_FLAGS, rescue: 'none' },
    { act: 2, from: pass + 1, flags: { ...EARLY_FLAGS, ...doneTo('test', pass), [F.test]: pass }, rescue: 'none' },
    { act: 3, from: W.whisper, flags: { ...EARLY_FLAGS, ...doneTo('rescue', W.rescue), ...home }, rescue: 'home' },
    { act: 4, from: W.council, flags: { ...EARLY_FLAGS, ...doneTo('box', W.council - 1), ...home }, rescue: 'home' },
  ];
};

test("a new game's first talk with anyone is their intro, in whatever act it comes; a later one may be greeted as one", () => {
  for (const [id, s] of scripts()) {
    if (id === 'sol') continue; // silent until the rescue: no intro
    const met = `met.${id}`;
    const intro = s.openers[opener(s, { notFlag: met })];
    // Ahead of the intro, only another first meeting (so an intro: the common set checks its shape), and one a story
    // flag, an act after the first or a later day gates.
    for (const o of s.openers.slice(0, s.openers.indexOf(intro))) {
      expect(o.when.notFlag, `${id}: ${o.node} ahead of the intro`).toBe(met);
      const late = !!o.when.flag || !!o.when.allFlags?.length || (!!o.when.act && !o.when.act.includes(1)) || (o.when.days?.[0] ?? 0) >= LATE_MEETING_DAY;
      expect(late, `${id}: ${o.node} ahead of the intro`).toBe(true);
    }
    // The first days (an arrival's from the day they come up, in any act that can be on then), whatever has happened
    // by then: the intro.
    const first = npcDef(id).arrivesOn;
    for (const day of first === undefined ? [1, 2, 3] : [first, first + 1, first + 2]) {
      const states = actStates().filter((st) => day >= st.from && actFor(st.flags, day, Object.hasOwn(st.flags, mission('test'))) === st.act);
      expect(states.length, `${id}: day ${day}`).toBeGreaterThan(0);
      for (const st of states) {
        const { [met]: _self, ...flags } = st.flags;
        for (const start of st.act === 1 ? [{}, flags] : [flags]) {
          for (const phase of ['day', 'dusk', 'night', 'dawn'] as const) {
            for (const trust of [0, 30, 60, 90]) {
              const t = openTalk(s, ctx(id, { day, act: st.act, phase, trust, flags: start, rescue: st.rescue }));
              expect(t?.kind === 'talk' && t.view.node, `${id}: day ${day}, act ${st.act}, ${phase}, trust ${trust}`).toBe(intro.node);
            }
          }
        }
      }
    }
  }
  // The arrivals come in the later acts: Tove in the first (day 2, the beta's roster), Arlo in any of the first three.
  const acts = (id: NpcId) => actStates().filter((st) => npcDef(id).arrivesOn! >= st.from).map((st) => st.act);
  expect(acts('tove')).toEqual([1]);
  expect(acts('arlo')).toEqual([1, 2, 3]);
});

test("from the fourth day, nobody greets a first meeting as the newcomer's: their late intro does not", () => {
  const NEW = /\bnew one\b|\bnewcomer\b|\byou're new\b/i;
  const late: NpcId[] = [];
  for (const [id, s] of scripts()) {
    if (id === 'sol' || npcDef(id).arrivesOn) continue; // an arrival is met from the day they come up
    const met = `met.${id}`;
    const intro = s.openers[opener(s, { notFlag: met })].node;
    const lateAt = opener(s, metLate(id));
    if (lateAt < 0) {
      // Without a late intro, the one intro must be true on any day.
      expect(s.nodes[intro].lines.join(' '), `${id}: intro`).not.toMatch(NEW);
      continue;
    }
    late.push(id);
    const lateNode = s.openers[lateAt].node;
    expect(s.nodes[lateNode].lines.join(' '), `${id}: late intro`).not.toMatch(NEW);
    expect(s.nodes[lateNode].replies, `${id}: the same replies as the intro`).toEqual(s.nodes[intro].replies);
    for (const day of [1, LATE_MEETING_DAY - 1]) expect(openTalk(s, ctx(id, { day }))).toMatchObject({ view: { node: intro } });
    for (const day of [LATE_MEETING_DAY, 20, 40]) expect(openTalk(s, ctx(id, { day }))).toMatchObject({ view: { node: lateNode } });
  }
  expect(late.sort()).toEqual(['bram', 'cass', 'fen', 'hollis', 'ivo', 'oren', 'pell', 'tamsin', 'wren']);
});

type Want = { flag: string } | { signal: StorySignal };
/** The days these tests play the rescue, the whisper and the council on. */
const W = { rescue: 15, whisper: 20, council: 40 } as const;
/** The missions done up to and including `id`, each on `day`. */
const doneTo = (id: MissionId, day: number): Record<string, number> =>
  Object.fromEntries(MISSION_IDS.slice(0, MISSION_IDS.indexOf(id) + 1).map((m) => [mission(m), day]));
/** Everyone met on day 1, and Rook's rules and walk round given: what a game past its first day has. */
const MET: Record<string, number> = { ...Object.fromEntries(CAST.map((d) => [`met.${d.id}`, 1])), [F.rules]: 1, [F.tour]: 1 };
/** Act 3's first day, with Ivo brought home. */
const ACT3: Record<string, number> = { ...MET, ...doneTo('rescue', 16), name: 6, [F.help]: 15, [F.helped]: 16, [F.home]: 16 };
/** Then the whisperers' talk under way: Kit's tip, Sol's story to its third step, four fragments heard. */
const LISTENING: Record<string, number> = {
  ...ACT3, [F.tip]: 20, 'story.sol.2': 17, 'story.sol.3': 18, ...Object.fromEntries([1, 2, 3, 4].map((n) => [heard(n), 20 + n])),
};

/**
 * When each beat waits on a talk set (story/beats): the day, the act it falls in, the flags and stores the story has by
 * then, and the sets that end the wait (any one of them). Every TALK_SETS entry is here, and the test below says so.
 */
const WAITS: { why: string; npc: NpcId; wants: Want[]; act: 1 | 2 | 3 | 4; day: number; flags: Record<string, number>; rescue?: 'home'; stores?: Partial<TalkCtx['stores']>; phases?: TalkCtx['phase'][] }[] = [
  { why: 'the arrival: the rules', npc: 'rook', wants: [{ flag: F.rules }], act: 1, day: 1, flags: doneTo('trailer', 1) },
  { why: 'the arrival: the walk round, by day', npc: 'rook', wants: [{ flag: F.tour }], act: 1, day: 1, flags: doneTo('trailer', 1), phases: ['day'] },
  { why: 'the test, once a place is earned', npc: 'mara', wants: [{ flag: F.test }], act: 1, day: CONFIG.RUNNER_TEST.day, flags: { ...MET, ...doneTo('place', 1) } },
  { why: 'the first run, the day after the pass', npc: 'mara', wants: [{ signal: 'firstRun' }], act: 2, day: 9, flags: { ...MET, ...doneTo('test', 8), [F.test]: 6, name: 8 }, phases: ['day'] },
  { why: 'the board, once out and back', npc: 'pell', wants: [{ signal: 'board' }], act: 2, day: 10, flags: { ...MET, ...doneTo('firstrun', 9), name: 8 }, phases: ['day'] },
  { why: 'the rescue: help him', npc: 'ivo', wants: [{ flag: F.help }], act: 2, day: W.rescue, flags: { ...MET, ...doneTo('firstrun', 9), name: 8, [F.found]: W.rescue } },
  { why: 'the rescue: leave him', npc: 'ivo', wants: [{ flag: F.leave }], act: 2, day: W.rescue, flags: { ...MET, ...doneTo('firstrun', 9), name: 8, [F.found]: W.rescue } },
  { why: 'the rescue, never met: help him', npc: 'ivo', wants: [{ flag: F.help }], act: 2, day: W.rescue, flags: { ...doneTo('firstrun', 9), name: 8, [F.found]: W.rescue } },
  { why: 'the rescue, never met: leave him', npc: 'ivo', wants: [{ flag: F.leave }], act: 2, day: W.rescue, flags: { ...doneTo('firstrun', 9), name: 8, [F.found]: W.rescue } },
  { why: 'the whisperers: the tip', npc: 'kit', wants: [{ flag: F.tip }], act: 3, day: W.whisper, flags: ACT3, rescue: 'home' },
  { why: 'the whisperers: what Sol saw', npc: 'sol', wants: [{ flag: F.told }], act: 3, day: 25, flags: LISTENING, rescue: 'home' },
  { why: "the pages: Dace's", npc: 'dace', wants: [{ flag: F.pageDace }, { flag: F.confrontDace }], act: 3, day: 26, flags: { ...LISTENING, [F.told]: 25 }, rescue: 'home' },
  { why: "the pages: Wren's", npc: 'wren', wants: [{ flag: F.pageWren }, { flag: F.confrontWren }], act: 3, day: 26, flags: { ...LISTENING, [F.told]: 25 }, rescue: 'home' },
  { why: 'the fire: what Ewan needs', npc: 'ewan', wants: [{ flag: F.fire }], act: 3, day: 28, flags: { ...LISTENING, ...doneTo('whisper', 27) }, rescue: 'home' },
  {
    why: 'the fire: the trap built', npc: 'ewan', wants: [{ signal: 'makeBrand' }], act: 3, day: 28, flags: { ...LISTENING, ...doneTo('whisper', 27), [F.fire]: 28 },
    rescue: 'home', stores: { resin: CONFIG.FIRE.resin, logs: CONFIG.FIRE.logs },
  },
  { why: 'the council: called', npc: 'rook', wants: [{ flag: F.council }], act: 4, day: W.council, flags: { ...LISTENING, ...doneTo('box', 39) }, rescue: 'home' },
  { why: 'the council: tomorrow', npc: 'rook', wants: [{ flag: F.tomorrow }], act: 4, day: W.council, flags: { ...LISTENING, ...doneTo('box', 39), [F.council]: W.council }, rescue: 'home' },
];

/**
 * Whether one of `wants` is on offer within a few talks in a row under `c`: a talk that offers none is talked through by
 * its first reply each time, as a player who keeps coming back would, and its flags kept for the next.
 */
function reachable(s: Script, c: TalkCtx, wants: Want[]): boolean {
  let cur = c;
  for (let talk = 0; talk < 3; talk++) {
    if (wants.some((w) => offers(s, cur, w) !== null)) return true;
    const t = openTalk(s, cur);
    if (t?.kind !== 'talk') return false;
    for (let v: TalkView | null = t.view; v && v.replies.length > 0;) {
      const r = chooseReply(s, v, v.replies[0].index, cur);
      const set = r.effects.flatMap((e) => ('flag' in e ? [[e.flag, cur.day] as const] : []));
      cur = { ...cur, flags: { ...cur.flags, ...Object.fromEntries(set) } };
      v = r.view;
    }
  }
  return false;
}

test('every talk set a beat waits on can be reached while it waits: in its act, with the person there, at any trust', () => {
  // Every set in TALK_SETS has its wait.
  for (const [npc, sets] of Object.entries(TALK_SETS) as [NpcId, readonly (string | { signal: StorySignal })[]][]) {
    for (const set of sets) {
      const want = typeof set === 'string' ? { flag: set } : set;
      expect(WAITS.some((w) => w.npc === npc && w.wants.some((x) => same(x as Cond, want as Cond))), `${npc}: ${JSON.stringify(set)}`).toBe(true);
    }
  }
  for (const w of WAITS) {
    const flags = w.flags;
    const act = actFor(flags, w.day, Object.hasOwn(flags, mission('test')));
    expect(act, `${w.why}: the act`).toBe(w.act);
    expect(absentAt({ ...newPeople(), story: { act, flags } }, w.npc, w.day, 200), `${w.why}: ${w.npc} there`).toBe(false);
    const stores = { ...newPeople().stores, ...w.stores };
    for (const trust of [0, 30, 60, 90]) {
      const ok = (w.phases ?? ['day', 'dusk']).some((phase) =>
        reachable(SCRIPTS[w.npc], ctx(w.npc, { day: w.day, act, phase, trust, flags, rescue: w.rescue ?? 'none', stores }), w.wants));
      expect(ok, `${w.why}: trust ${trust}`).toBe(true);
    }
  }
});

/** The spoken text of a script: its nodes' lines and replies, its everyday, silent and caught lines. */
const said = (s: Script): string[] => [
  ...Object.values(s.nodes).flatMap((n) => [...n.lines, ...n.replies.flatMap((r) => (r.last === undefined ? [r.text] : [r.text, r.last]))]),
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
    // Ahead of the bands, only his lines for the later acts, so Act 1 hears every band.
    expect(ivo.everyday.every((l) => isBand(l.when) || isActLine(l.when)), 'no other extras ahead of the bands').toBe(true);
    const leads = Array.from({ length: 12 }, (_, i) => leadOn(ivo, { day: i + 1, flags: { 'met.ivo': 1 } }));
    for (const l of ivo.everyday.filter((x) => isBand(x.when))) expect(leads, l.text).toContain(l.text);
    expect(ivo.everyday.filter((l) => /cookhouse/i.test(l.text)).length).toBeGreaterThanOrEqual(1);
  });

  test("Cass's word on the walls comes once she trusts you a little, and leaves every day band its turn", () => {
    const cass = SCRIPTS.cass!;
    const extra = cass.everyday.filter((l) => !isBand(l.when) && !isActLine(l.when));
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
    for (const l of cass.everyday.filter((x) => !isActLine(x.when))) expect(leads, l.text).toContain(l.text);
    // At level 0 she keeps it to herself.
    const cold = Array.from({ length: 12 }, (_, i) => leadOn(cass, { day: i + 1, trust: 10, flags }));
    expect(cold).not.toContain(walls);
  });

  test('Oren is sore about the newcomer while he trusts you least, and only then', () => {
    const oren = SCRIPTS.oren!;
    // Ruling P2-R35: the soreness is his level-0 node's own two lines, after the day's line, not an everyday group
    // that would hide his day lines while his trust is low. Ahead of the bands are only his lines for the later acts.
    expect(oren.everyday.every((l) => isBand(l.when) || isActLine(l.when)), 'no other extras ahead of the bands').toBe(true);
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
    expect(coldAt, `${id}: cold opener`).toBe(opener(s, { notFlag: `met.${id}` }) + 1);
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

/** Each newcomer's line for the day they come (ruling P2-R34): it assumes no night spent here yet. */
const FIRST_DAY: Readonly<Record<string, string>> = {
  tove: "Tamsin has me on the pots. She never stops talking. I can't keep anyone's name straight.",
  arlo: "What day is it? Don't tell me. I had it a moment ago. It's in one of my pockets.",
};

test('the newcomers speak only once they have come', () => {
  const arrivals = CAST.filter((d) => d.arrivesOn !== undefined);
  expect(arrivals.map((d) => d.id)).toEqual(['tove', 'arlo']);
  for (const { id } of arrivals) {
    const s = SCRIPTS[id]!;
    expect(s, id).toBeDefined();
    const came = `came.${id}`;
    // Every everyday line waits on their coming, never on the calendar.
    for (const l of s.everyday) {
      expect(l.when?.days, `${id}: ${l.text}`).toBeUndefined();
      expect(l.when?.flag === came || l.when?.since?.flag === came, `${id}: ${l.text}`).toBe(true);
    }
    const everyday = new Set(s.everyday.map((l) => l.text));
    // Not come: no everyday line on any day, at any trust, whatever the story has done.
    for (const trust of [20, 30, 60, 90]) {
      for (let d = 1; d <= 60; d++) {
        for (const rescue of ['none', 'home', 'lost', 'left'] as const) {
          const flags = { [`met.${id}`]: 1, ...(rescue === 'none' ? {} : { [mission('rescue')]: Math.max(1, d - 1) }) };
          const t = openTalk(s, ctx(id, { day: d, trust, rescue, act: d > 20 ? 3 : 2, flags }));
          expect(t?.kind === 'talk' && t.view.lines.filter((l) => everyday.has(l)), `${id}: day ${d}, ${rescue}`).toEqual([]);
        }
      }
    }
    // Come on day 12 (or any day, odd or even): the lead-in that day is their first-day line, then the bands go on.
    const day = 12;
    for (const d of [day, day + 1]) {
      for (const trust of [20, 30]) {
        expect(leadOn(s, { day: d, trust, flags: { [`met.${id}`]: d, [came]: d } }), `${id}: came on day ${d}`).toBe(FIRST_DAY[id]);
      }
    }
    expect(everyday.has(leadOn(s, { day: day + 3, trust: 30, flags: { [`met.${id}`]: day, [came]: day } }) ?? ''), `${id}: later`).toBe(true);
    // Their story waits two days after you meet them: never on the day they come, nor the next.
    const met = `met.${id}`;
    const storyWhen: Cond = { notFlag: `story.${id}.1`, since: { flag: met, days: 2 } };
    for (const [d, shown] of [[day, false], [day + 1, false], [day + 2, true], [day + 9, true]] as const) {
      const t = openTalk(s, ctx(id, { day: d, trust: 30, flags: { [met]: day, [came]: day } }));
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

test('checkScript stays fast on a script that reads rescue, stores, place and six flags (under 0.5 s)', () => {
  const end = (text: string, when?: Cond) => ({ text, next: 'end' as const, ...(when ? { when } : {}) });
  const s: Script = {
    npc: 'bram',
    openers: [
      { when: { flag: 'f.2', notFlag: 'f.3' }, node: 'm' },
      { when: { since: { flag: 'f.4', days: 3 } }, node: 'm' },
      { when: { within: { flag: 'f.5', days: 2 } }, node: 'm' },
      { when: {}, node: 'n', everyday: true },
    ],
    nodes: {
      m: { lines: ['Hm.'], replies: [end('A.'), end('B.')] },
      n: {
        lines: ['Well?'],
        replies: [
          end('A.'), end('B.'),
          end('Build.', { flag: 'f.0', stores: { resin: 3, logs: 4 } }),
          end('Home.', { allFlags: ['f.0', 'f.1'], rescue: ['home'], at: ['fields'] }),
        ],
      },
    },
    everyday: [
      { text: 'Fields.', when: { at: ['fields'], rescue: ['home', 'lost'] } },
      { text: 'Stocked.', when: { stores: { meals: 2 } } },
      { text: 'Plain.' },
    ],
    storyTopics: [{ step: 2, topic: 'a' }, { step: 3, topic: 'b' }, { step: 4, topic: 'c' }],
  };
  const t0 = performance.now();
  expect(checkScript(s)).toEqual([]);
  expect((performance.now() - t0) / 1000).toBeLessThan(0.5);
});

/** Whether a condition keeps what it gates for the story's later acts: Act 3 or 4 only, or a page, a heard fragment or a mission. */
const lateGate = (c: Cond | undefined): boolean => {
  if (!c) return false;
  if (c.act && c.act.length > 0 && c.act.every((a) => a >= 3)) return true;
  const names = [c.flag, c.since?.flag, c.within?.flag, ...(c.allFlags ?? [])];
  return names.some((f) => f !== undefined && /^(page|heard|m)\./.test(f));
};

/** Every text a script can say before Act 3: not behind a late gate (lateGate) on any way to it. */
const saidBeforeAct3 = (s: Script): string[] => {
  const out: string[] = [];
  const reached = new Set<string>();
  const queue: string[] = s.openers.filter((o) => !lateGate(o.when)).map((o) => o.node);
  while (queue.length > 0) {
    const id = queue.pop()!;
    if (reached.has(id) || !s.nodes[id]) continue;
    reached.add(id);
    out.push(...s.nodes[id].lines);
    for (const r of s.nodes[id].replies) {
      if (lateGate(r.when)) continue;
      out.push(r.text);
      if (r.next !== 'end') queue.push(r.next);
    }
  }
  for (const l of s.everyday) if (!lateGate(l.when)) out.push(l.text);
  if (s.silent && !lateGate(s.silent.when)) out.push(...s.silent.lines);
  return [...out, ...(s.caught ?? [])];
};

test("nobody's lines give away Phase 4's secrets before Act 3: no pages, nothing sealed", () => {
  for (const [id, s] of scripts()) {
    for (const text of saidBeforeAct3(s)) expect(text, `${id}: ${text}`).not.toMatch(/\bpages?\b|\bsealed\b/i);
  }
  // The gate is real: a line behind page.*, heard.*, m.* or Act 3 and later may name them.
  const gated: Script = {
    npc: 'dace', storyTopics: [], everyday: [{ text: 'The page.', when: { flag: 'page.dace' } }, { text: 'Sealed.', when: { act: [3, 4] } }, { text: 'Plain.' }],
    openers: [{ when: {}, node: 'a' }, { when: { flag: 'm.whisper' }, node: 'b' }],
    nodes: {
      a: { lines: ['Hi.'], replies: [{ text: 'A page?', when: { flag: 'heard.1' }, next: 'b' }, { text: 'Bye.', next: 'end' }] },
      b: { lines: ['The sealed zone.'], replies: [{ text: 'Bye.', next: 'end' }] },
    },
  };
  expect(saidBeforeAct3(gated)).toEqual(['Hi.', 'Bye.', 'Plain.']);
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

describe('Rook', () => {
  const rook = SCRIPTS.rook!;
  /** The dusk count (spec 5.3), exactly, in order. */
  const COUNT = [
    "I'll answer what I can. First, the one thing we ask of everyone here.",
    'At dusk, when the bell goes, come to the fire. We count heads, every one of us, every night.',
    "If a name is missing, we say it aloud, once. Then we keep a place for them.",
    "That's all. If there's light left, I'll walk you round the place: cookhouse, fields, the healer, the Chart House, the fire.",
  ];

  test('Rook\'s lines keep clear of the films\' framing (ruling P2-R14)', () => {
    const all = [
      ...Object.values(rook.nodes).flatMap((n) => [...n.lines, ...n.replies.flatMap((r) => (r.last === undefined ? [r.text] : [r.text, r.last]))]),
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

  test('Rook tells of the dusk count', () => {
    const at = opener(rook, { notFlag: 'rook.rules' });
    expect(at).toBeGreaterThan(opener(rook, { notFlag: 'met.rook' })); // an extra: after the intro
    const count = rook.nodes[rook.openers[at].node];
    expect(count.lines).toEqual(COUNT);
    expect(count.replies.map((r) => r.text)).toEqual(["I'll be there.", 'Why count?', 'Who started it?', 'Yes. Show me round.']);
    for (const r of count.replies) expect(r.effects).toContainEqual({ flag: 'rook.rules' });
    expect(count.replies.find((r) => r.text === 'Yes. Show me round.')!.effects).toContainEqual({ flag: 'rook.tour' });
    // Meeting him leads straight on to it.
    const intro = rook.nodes[rook.openers[opener(rook, { notFlag: 'met.rook' })].node];
    for (const r of intro.replies) expect(r.next).toBe(rook.openers[at].node);
    // The day after, a talk opens on his trust's node, not the count again.
    const next = openTalk(rook, ctx('rook', { day: 2, flags: { 'met.rook': 1, 'rook.rules': 1 } }));
    expect(next?.kind).toBe('talk');
    expect(next?.kind === 'talk' && next.view.lines.some((l) => COUNT.includes(l))).toBe(false);
  });

  test('no line of Rook\'s speaks of rules', () => {
    const all = [
      ...Object.values(rook.nodes).flatMap((n) => [...n.lines, ...n.replies.flatMap((r) => (r.last === undefined ? [r.text] : [r.text, r.last]))]),
      ...rook.everyday.map((l) => l.text), ...rook.storyTopics.map((t) => t.topic),
    ];
    for (const text of all) expect(text, text).not.toMatch(/\brules?\b/i);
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
  /** Tamsin's gossip group (ruling P2-R43): her special, and a pot cooked beside her today. */
  const GOSSIP: Cond = { trust: [1, 3], flag: 'special.tamsin', within: { flag: 'duty.tamsin', days: 0 } };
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

    // Tamsin trades gossip for help in the kitchen (ruling P2-R43): four lines, from level 1, once her special has
    // unlocked, and only on a day the player has cooked beside her (duty.tamsin, which keeps its latest day, is today's).
    const tamsin = SCRIPTS.tamsin!;
    const gossip = group(tamsin, GOSSIP);
    expect(gossip).toHaveLength(4);
    // `cooked`: the duty flag is today's; `special`: her special has unlocked.
    const tamsinLead = (trust: number, cooked: boolean, day = 1, special = true) => view(tamsin, {
      trust, day, dutyToday: cooked,
      flags: met('tamsin', 1, { ...(special ? { 'special.tamsin': 1 } : {}), ...(cooked ? { 'duty.tamsin': day } : {}) }),
    }).lines[0];
    expect([1, 2, 3, 4].map((day) => tamsinLead(25, true, day))).toEqual(gossip);
    expect(gossip).not.toContain(tamsinLead(17, true)); // met, but no help yet: level 0
    expect(gossip).not.toContain(tamsinLead(24, true));
    expect(gossip).not.toContain(tamsinLead(25, false)); // her special has unlocked, but nobody cooked beside her today
    expect(gossip).not.toContain(tamsinLead(25, true, 1, false)); // a cook day, but no special yet
    // Cooked yesterday is not cooked today: the board's day may be the same, the pot is not.
    const yesterday = view(tamsin, { trust: 25, day: 5, dutyToday: false, flags: met('tamsin', 1, { 'special.tamsin': 1, 'duty.tamsin': 4 }) });
    expect(gossip).not.toContain(yesterday.lines[0]);
    expect(tamsinLead(17, true)).toBe(group(tamsin, { dutyToday: true })[0]); // the duty line, at level 0
    // Nothing in her gossip goes stale if Ivo dies (a group cannot be gated line by line): he is not named in it.
    for (const l of gossip) expect(l, l).not.toMatch(/\bIvo\b/);
    // Who eats with whom: Dace and Lio always eat apart, and she never says why. Wren is cut in the beta (beta §7.6), so
    // she is a gap at the table, never a name.
    expect(gossip.some((l) => /Dace/.test(l) && /Lio/.test(l))).toBe(true);
    for (const l of gossip) expect(l, l).not.toMatch(/\bWren\b/);
    for (const l of gossip) expect(l, l).not.toMatch(/\bbecause\b/i);

    // Juno helps those who help her first: until a duty with her she asks for it, and after one she is warmer.
    const juno = SCRIPTS.juno!;
    const helpFirst = group(juno, { notFlag: 'duty.juno' });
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
      // Kit's tip about the three who meet waits for Act 3 since Phase 4 (P4-PF13), whatever her trust.
      ['kit', 'kit.tip', { act: [3, 4], notFlag: 'kit.tip' }],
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
    // Ewan has sharpened your tools from level 2, Kit tells of the three who meet from Act 3 at any trust, and Mara asks at once.
    expect(view(SCRIPTS.ewan!, { trust: 49, flags: met('ewan') }).node).not.toBe(SCRIPTS.ewan!.openers[at(SCRIPTS.ewan!, ONCE[1][2])].node);
    expect(view(SCRIPTS.ewan!, { trust: 50, flags: met('ewan') }).node).toBe(SCRIPTS.ewan!.openers[at(SCRIPTS.ewan!, ONCE[1][2])].node);
    const tip = SCRIPTS.kit!.openers[at(SCRIPTS.kit!, ONCE[2][2])].node;
    expect(view(SCRIPTS.kit!, { act: 2, trust: 90, flags: met('kit') }).node).not.toBe(tip);
    expect(view(SCRIPTS.kit!, { act: 3, trust: 0, flags: met('kit') }).node).toBe(tip);
    expect(view(SCRIPTS.kit!, { act: 3, trust: 0, flags: met('kit', 1, { 'kit.tip': 1 }) }).node).not.toBe(tip);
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
        const kitchen = heard({ trust, day, flags: met('tamsin', 1, { 'special.tamsin': 1, 'duty.tamsin': day }), dutyToday: true });
        expect(group(tamsin, GOSSIP)).toContain(kitchen[0]);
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
    for (const l of group(tamsin, GOSSIP)) expect(l, l).not.toMatch(PLACE);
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

  test('Kit tells who cut it close at dusk, and nobody uses the films\' places', () => {
    const kit = SCRIPTS.kit!;
    // Before the rescue she tells of someone early at the east gate, whom she cannot name (beta §7.6); once Ivo is hurt
    // (spec 7.1), past his days at Juno's, the dusk talk is the evening one. Neither names him.
    const dusk = (more: Record<string, number> = {}) => view(kit, { phase: 'dusk', flags: met('kit', 1, { ...more }) }).lines;
    expect(dusk().join(' ')).toMatch(/east gate/);
    expect(dusk().join(' ')).not.toMatch(/\bIvo\b/);
    expect(dusk({ 'ivo.hurt': 1 })).toEqual(kit.nodes[kit.openers[at(kit, { phase: ['dusk'] })].node].lines);
    expect(dusk({ 'ivo.hurt': 1 }).join(' ')).not.toMatch(/\bIvo\b/);
    for (const id of EIGHT) {
      const s = SCRIPTS[id]!;
      for (const l of [...said(s), ...Object.values(s.nodes).flatMap((n) => n.replies.map((r) => r.text))]) {
        expect(l, `${id}: ${l}`).not.toMatch(/the Box|the Changing|Map Room|the Scorch/);
        expect(l, `${id}: ${l}`).not.toMatch(/\b(survived?|survives) (a|the) night\b/i);
      }
    }
  });
});

describe("Juno asks for help first, and the remedy is earned (ruling P2-R43)", () => {
  const juno = SCRIPTS.juno!;
  const helpFirst = juno.everyday.filter((l) => same(l.when, { notFlag: 'duty.juno' })).map((l) => l.text);
  const lines = (o: Partial<TalkCtx>): string[] => {
    const t = openTalk(juno, ctx('juno', o));
    if (t?.kind !== 'talk') throw new Error(`no talk at ${JSON.stringify(o)}`);
    return t.view.lines;
  };

  test('until a duty with her, she asks at every level of trust, and offers no remedy', () => {
    expect(helpFirst).toHaveLength(2);
    for (const trust of [10, 30, 60, 90]) {
      for (let day = 1; day <= 12; day++) {
        const heard = lines({ trust, day, flags: { 'met.juno': 1 } });
        expect(helpFirst, `trust ${trust}, day ${day}`).toContain(heard[0]);
        expect(heard.join(' '), `trust ${trust}, day ${day}`).not.toMatch(/remedy/i);
      }
    }
  });

  test('after a duty with her and her special, the remedy line leads', () => {
    const flags = { 'met.juno': 1, 'duty.juno': 3, 'juno.warm': 3, 'special.juno': 3 };
    const heard = lines({ trust: 30, day: 3, flags });
    expect(heard[0]).toMatch(/remedy/i);
    // Without the special flag, the same trust and duty give none.
    const { 'special.juno': _unlocked, ...without } = flags;
    for (const day of [3, 4, 5]) expect(lines({ trust: 30, day, flags: without }).join(' '), `day ${day}`).not.toMatch(/remedy/i);
    // Her duty flag alone does not hold the help-first lines either: they are done with.
    for (const day of [3, 4, 5]) expect(helpFirst).not.toContain(lines({ trust: 30, day, flags: without })[0]);
  });

  test('the herbs are picked, as the task says, not dug', () => {
    for (const text of said(juno)) expect(text, text).not.toMatch(/\bdig|digging/i);
  });
});

describe('the second review round on the writing (ruling P2-R47)', () => {
  const all = (id: NpcId): string => said(SCRIPTS[id]!).join('\n');

  test("Tove's step 1 is anchored after bed, not on the scream she sits up for at the fire (ruling P2-R46)", () => {
    const tove = SCRIPTS.tove!;
    const sleep = tove.nodes.sleep.lines;
    // The scream is at night t 11, with everyone awake at the fire: no sentence of hers sleeps through it.
    for (const sentence of sleep.join(' ').split(/(?<=[.!?])\s+/)) {
      expect(sentence, sentence).not.toSatisfy((t: string) => /scream/i.test(t) && /\bslee?p|slept/i.test(t));
    }
    // What she sleeps through is the walls grinding again in the small hours, which only waves 2 and 3 do.
    expect(sleep.join(' ')).toMatch(/small hours/i);
    expect(tove.storyTopics.find((t) => t.step === 3)!.topic).toMatch(/small hours/i);
    expect(tove.storyTopics.map((t) => t.topic).join(' ')).not.toMatch(/screaming wakes/i);
    // Nobody here arrives unconscious (the books' newcomer).
    expect(sleep.join(' ')).not.toMatch(/unconscious|passed out|blacked out/i);
  });

  test("Arlo keeps a pocketful of pebbles, writes nothing on his skin, and no longer counts days (ruling P2-R45)", () => {
    const arlo = all('arlo');
    expect(arlo).not.toMatch(/\barm\b|charcoal|\bwrote\b|\bwrite\b|\bwritten\b|\bink\b|\bmark/i);
    expect(arlo).toMatch(/pebble/i);
    const story = SCRIPTS.arlo!;
    expect(story.storyTopics.map((t) => t.topic).join(' ')).not.toMatch(/days/i);
    expect(story.nodes.pebbles.lines.join(' ')).not.toMatch(/\bcount|\btally|what day/i);
  });

  test('no two people share a catchphrase word for word', () => {
    // Each phrase is in at most one script. The counting and tally motif is left for Phase 4.
    const PHRASES: [string, RegExp][] = [
      ["Lio's \"I'm fine\"", /I'm fine\. I'm always fine/],
      ['"in the middle of something"', /in the middle of something/],
      ['"Don\'t push it"', /Don't push it/],
      ['"Don\'t make a thing of it"', /Don't make a thing of it/],
      ['"Sit, if you\'re sitting"', /Sit,? if you're sitting/i],
      ['"You again"', /You again/],
      ['"Keep it to yourself"', /Keep it to yourself/],
      ['the first days\' headache', /head ache|head aches|Everyone's does, the first days/i],
      ['"colour in your face"', /colou?r in your face/i],
    ];
    for (const [name, re] of PHRASES) {
      const who = scripts().filter(([, s]) => said(s).some((t) => re.test(t))).map(([id]) => id);
      expect(who.length, `${name}: ${who.join(', ')}`).toBeLessThanOrEqual(1);
    }
  });

  test('nobody claims what the routine never shows', () => {
    const claims: [NpcId, RegExp, string][] = [
      ['kit', /Last one in|came in last/i, 'all runners come home together'],
      ['kit', /before the walls move/i, 'the walls move after the gates'],
      ['cass', /before the walls move/i, 'the walls move at nightfall, after the gates'],
      ['pell', /Every evening I draw/i, 'she draws by day, until supper'],
      ['dace', /\bHe decides who swings an axe/i, 'the duty board does'],
      ['ivo', /beat \w+ home/i, 'runners come home together'],
      ['rook', /woke up by the fire/i, 'the sick lie at the healer\'s'],
      ['lio', /sit by the fire after it's gone out/i, 'everyone sleeps in their hut'],
      ['ewan', /at night\. A bit/i, 'everyone sleeps in their hut'],
      ['juno', /The runners\. Turned ankles/i, 'nobody out through the gates is ever hurt'],
    ];
    for (const [id, re, why] of claims) expect(all(id), `${id}: ${why}`).not.toMatch(re);
  });

  test('Ivo is no bean joke, and not the forty of Mara\'s secret', () => {
    const ivo = all('ivo');
    expect(ivo).not.toMatch(/bean/i);
    expect(ivo).not.toMatch(/\bforty\b/i);
  });
});

describe('the polish round on the writing', () => {
  const heard = (id: NpcId, o: Partial<TalkCtx>) => {
    const t = openTalk(SCRIPTS[id]!, ctx(id, o));
    if (t?.kind !== 'talk') throw new Error(`${id}: no talk`);
    return t.view;
  };

  test('Juno offers help at every level until a duty with her, and no node line contradicts her ask', () => {
    const juno = SCRIPTS.juno!;
    for (const trust of [10, 30, 60, 90]) {
      const v = heard('juno', { trust, day: 1, flags: { 'met.juno': 1 } });
      expect(v.replies.map((r) => r.text), `trust ${trust}`).toContain('Can I help?');
      expect(v.replies.length, `trust ${trust}`).toBeLessThanOrEqual(4);
      const after = heard('juno', { trust, day: 1, flags: { 'met.juno': 1, 'duty.juno': 1, 'juno.warm': 1 } });
      // (Level 0's own "Can I help?" is ungated: the wary node has always offered it.)
      if (trust >= 30) expect(after.replies.map((r) => r.text), `trust ${trust} after a duty`).not.toContain('Can I help?');
      // "Can I help?" leads on to the herbs.
      const at = v.replies.find((r) => r.text === 'Can I help?')!;
      expect(juno.nodes[v.node].replies[at.index].next).toBe('help');
    }
    expect(said(juno).join('\n')).not.toMatch(/You're one of them now/);
  });

  test("Kit's dusk lines keep to the clock and agree with each other", () => {
    const kit = SCRIPTS.kit!;
    // The bell is at 600 and the gates close from 645: nothing at dusk says they are already shut.
    for (const n of ['evening', 'late']) expect(kit.nodes[n].lines.join(' '), n).not.toMatch(/gates shut|rung, gates/i);
    // Early, so never "cut it too close" beside "hours before the bell".
    const late = kit.nodes.late.lines.join(' ');
    expect(late).toMatch(/before the bell/);
    expect(late).not.toMatch(/too close/);
  });

  test("Lio's sleepless night is not both noisy and quiet", () => {
    const fire = SCRIPTS.lio!.nodes.fire.lines.join(' ');
    expect(fire).toMatch(/snores/);
    expect(fire).not.toMatch(/It's quiet then/);
  });
});

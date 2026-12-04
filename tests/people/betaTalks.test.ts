import { describe, expect, test } from 'vitest';
import { BETA_DAYS, BETA_NEVER_MISSIONS, betaLines, betaReach, holdsInBeta, neverInBeta } from './betaReach';
import { npcDef, type NpcId } from '../../src/people/cast';
import { SCRIPTS } from '../../src/people/lines';
import { dropFromRoster, fillUnnamed, newRoster, rosterOf, ROSTER_START, UNNAMED_ACTORS, type RosterSave } from '../../src/people/roster';
import { newPeople } from '../../src/people/state';
import { chooseReply, flagsNamed, openTalk, type Effect, type TalkCtx, type TalkView } from '../../src/people/talk';
import { askOption } from '../../src/story/askLines';
import { leadLine, nameOption, strikeAnswer } from '../../src/story/castLines';
import { LUNCH_START, appendEntry, entryAt, newDev, type DevSave, type LogKind } from '../../src/story/devlog';
import { MISSION_IDS, mission } from '../../src/story/ids';
import { actFor } from '../../src/story/missions';
import { withName } from '../../src/story/names';
import { P4_LINES } from '../../src/story/patchEffects';
import { S9 } from '../../src/story/script/s9';
import type { Phase } from '../../src/core/clock';

// The ten's talks in the beta (beta spec §7.8, §8.5, S9): every line a beta run can reach of the ten's written talks
// (tests/people/betaReach), and the beta's own lines a talk with them adds (story/castLines, askLines), say none of the cut
// names, and give nobody a job §7.8 does not. The cut are gaps nobody can name: a name is learned in two places (§8.5),
// and only a talk §8.5 names as one of them may say it.

const TEN: readonly NpcId[] = ROSTER_START;
/** The nine cut before the test (the unnamed character's actors), and NPC_10, Remy: every Husk's name. */
const CUT_NAMES: readonly string[] = [...UNNAMED_ACTORS.map((id) => npcDef(id).name), 'Remy'];
const CUT = new RegExp(`\\b(${CUT_NAMES.join('|')})\\b`);

/**
 * Jobs §7.8 does not give, as a line would say them: the wayfinders as people who go out now (they are a gap), a
 * woodcutting or herding duty (they lost their people), Mara out with them or leading anyone (she has the clinic), Lio as
 * the mender's hand (he drives the truck; Hollis mends), and Dace at the trees (he listens).
 */
const JOBS: readonly { who: NpcId | 'all'; what: string; re: RegExp }[] = [
  { who: 'all', what: 'the wayfinders', re: /\bwayfinders?\b/i },
  {
    who: 'all', what: 'a woodcutting or herding duty',
    re: /\b(woodcut\w*|wood ?cutters?|herd(s|ing|ers?)?|goatherd\w*|swings? an axe|fell(s|ing)? (a |the )?trees?|chop(s|ping)? wood|works? the trees)\b/i,
  },
  {
    who: 'mara', what: 'Mara going out, or leading anyone',
    re: /\b(I lead|lead the|we go out|run beside|on a run|since the gates opened|past the gates|out there with me|at a junction|turn back|how long you've been gone|could still run|about the maze, the answer is no|all you've run)\b/i,
  },
  { who: 'lio', what: "Lio as the mender's hand", re: /\b(in the workshop|I help (him|out|in)|hold(ing)? things while|hinges?|I mend(ed)?)\b/i },
  { who: 'dace', what: 'Dace at the trees', re: /\b(axes?|fell(s|ing)?|timber|the trees with)\b/i },
];

/** What the 20-person scripts said that the patterns are for (the play-test of 2026-12-02 found the first four). */
const OLD: readonly [NpcId, string][] = [
  ['lio', "Oh! Hello. Sorry, you made me jump. I'm Lio. I help Ewan in the workshop."],
  ['lio', "Mostly I hold things while he hits them. I'm very good at holding things."],
  ['dace', 'Dace. I work the trees with Bram.'],
  ['dace', 'Ask the board. It decides who swings an axe.'],
  ['mara', "You're the one Cass and I found outside the south gate. I'm Mara. I lead the wayfinders."],
  ['mara', 'We go out when the gates open. We find out what the walls did in the night, and we get back in before they shut.'],
  ['mara', 'Every day. Nobody else here goes past the gates. Nobody.'],
  ['mara', "To keep time. One tap, one breath. Out there you have to know how long you've been gone, near enough to the minute."],
  ['mara', 'One morning, at a junction, Ansel stopped. Left or right, either would have done. Stood there until I came back for them.'],
  ['mara', "You again. If it's about the maze, the answer is no. If it isn't, be quick."],
  ['pell', "Only the wayfinders see it. It isn't me being difficult, it's just how it's done. If you run, come and find me by day."],
  ['kit', 'Ivo again. Back at the east gate hours before the bell, grinning, like he had beaten the walls at their own game.'],
  ['tamsin', "Dace, Lio and Wren keep to themselves at every meal. Not a word for anyone else, and only a low one for each other. Don't ask me why."],
];

const faultsOf = (id: NpcId, lines: readonly { where: string; text: string }[]): string[] => lines.flatMap(({ where, text }) => [
  ...(CUT.test(text) ? [`${where}: a cut name: ${text}`] : []),
  ...JOBS.filter((j) => (j.who === 'all' || j.who === id) && j.re.test(text)).map((j) => `${where}: ${j.what}: ${text}`),
]);

const ctx = (npc: NpcId, o: Partial<TalkCtx> = {}): TalkCtx => ({
  npc, trust: 30, day: 1, act: 1, phase: 'day', flags: {}, carrying: null, meeting: false, dutyToday: false,
  name: null, rescue: 'none', stores: newPeople().stores, ...o,
});

describe('what a beta run reaches', () => {
  test('the cut names are the nine cut before the test, and Remy', () => {
    expect([...CUT_NAMES].sort()).toEqual(['Arlo', 'Bram', 'Cass', 'Ewan', 'Fen', 'Ivo', 'Juno', 'Oren', 'Remy', 'Wren']);
  });

  test('the act stays 1: every mission a beta run can complete done, on any day of it, and no runner', () => {
    expect(BETA_DAYS).toEqual([1, 7]);
    for (const id of ['place', 'test', 'firstrun', 'rescue', 'whisper', 'code', 'box', 'council'] as const) expect(BETA_NEVER_MISSIONS.has(id), id).toBe(true);
    const done = Object.fromEntries(MISSION_IDS.filter((id) => !BETA_NEVER_MISSIONS.has(id)).map((id) => [mission(id), 1]));
    for (let day = BETA_DAYS[0]; day <= BETA_DAYS[1]; day++) expect(actFor(done, day, false), `day ${day}`).toBe(1);
  });

  test('a condition holds in the beta unless an act, a day, a rescue or a flag it cannot have rules it out', () => {
    expect(holdsInBeta(undefined)).toBe(true);
    expect(holdsInBeta({ trust: [3, 3], phase: ['dusk'], carrying: 'meal' })).toBe(true);
    expect(holdsInBeta({ act: [2] })).toBe(false);
    expect(holdsInBeta({ act: [1, 2] })).toBe(true);
    expect(holdsInBeta({ days: [9, Infinity] })).toBe(false);
    expect(holdsInBeta({ days: [4, 8] })).toBe(true);
    expect(holdsInBeta({ rescue: ['home'] })).toBe(false);
    expect(holdsInBeta({ flag: 'm.firstrun' })).toBe(false);
    expect(holdsInBeta({ notFlag: 'm.firstrun' })).toBe(true);
    expect(holdsInBeta({ noFlags: ['rescue.found', 'ivo.hurt'] })).toBe(true);
    expect(holdsInBeta({ since: { flag: 'came.tove', days: 7 } })).toBe(false);
    expect(holdsInBeta({ since: { flag: 'met.pell', days: 2 }, within: { flag: 'met.pell', days: 3 } })).toBe(true);
    expect(neverInBeta('m.rescue.hurt')).toBe(true);
    expect(neverInBeta('name')).toBe(false);
  });

  test('no reply a beta run reaches sets a flag the reach says it never has', () => {
    for (const id of TEN) {
      const s = SCRIPTS[id];
      for (const r of betaReach(s).replies) {
        const set = (s.nodes[r.node].replies[r.index].effects ?? []).flatMap((e: Effect) => ('flag' in e ? [e.flag] : []));
        expect(set.filter(neverInBeta), `${id}.${r.node} reply ${r.index}`).toEqual([]);
      }
    }
  });

  test('the talk engine, in a beta run, opens and leads to nothing outside the reach', () => {
    let seed = 7;
    const rand = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
    const PHASES: readonly Phase[] = ['day', 'dusk', 'night', 'dawn'];
    for (const id of TEN) {
      const s = SCRIPTS[id], reach = betaReach(s);
      const free = flagsNamed(s).filter((f) => !neverInBeta(f));
      const nodeLines = (node: string): string[] => s.nodes[node].lines.map((l) => withName(l, null));
      const everyday = new Set(reach.everyday.map((l) => withName(l, null)));
      const replies = new Set(reach.replies.map((r) => `${r.node}|${r.index}`));
      const check = (view: TalkView, c: TalkCtx, depth: number): void => {
        expect(reach.nodes, `${id}: node ${view.node}`).toContain(view.node);
        const own = nodeLines(view.node);
        for (const l of view.lines) if (!own.includes(l)) expect(everyday.has(l), `${id}.${view.node}: ${l}`).toBe(true);
        for (const r of view.replies) {
          expect(replies.has(`${view.node}|${r.index}`), `${id}.${view.node} reply ${r.index}`).toBe(true);
          const next = chooseReply(s, view, r.index, c);
          if (next.view && depth < 6) check(next.view, c, depth + 1);
        }
      };
      for (let k = 0; k < 600; k++) {
        const day = BETA_DAYS[0] + (k % BETA_DAYS[1]);
        const flags: Record<string, number> = {};
        for (const f of free) if (rand() < 0.4) flags[f] = 1 + Math.floor(rand() * day);
        const c = ctx(id, {
          day, flags, trust: pick([0, 25, 50, 75, 100]), phase: pick(PHASES), carrying: pick([null, 'meal'] as const),
          meeting: rand() < 0.2, dutyToday: rand() < 0.3,
        });
        const o = openTalk(s, c);
        if (o?.kind === 'silent') expect(reach.silent.map((l) => withName(l, null)), id).toContain(o.line);
        if (o?.kind === 'talk') check(o.view, c, 0);
      }
    }
  });
});

describe("the ten's talks in the beta", () => {
  test('the checks catch what the 20-person scripts said, and leave the beta lines that say what they may', () => {
    for (const [id, text] of OLD) expect(faultsOf(id, [{ where: id, text }]), text).not.toEqual([]);
    // Pell sending you to Mara as the wayfinders' lead names nobody cut and no job word: it is the reply before it
    // ("Who decides who's a wayfinder?") that the checks catch.
    expect(faultsOf('pell', [{ where: 'pell', text: "Who decides who's a wayfinder?" }])).not.toEqual([]);
    for (const [id, text] of [
      ['lio', 'Can I help?'], ['lio', "If you need anything mended, ask Hollis, not me. I'd only make it worse."],
      ['mara', 'How fast are you? Over a long way, I mean. Not a dash to the cookhouse.'], ['dace', "Fire's for sitting. Not for talking."],
      ['tamsin', 'Sol eats without a word, and nobody tries to get one out of him any more. Nobody was ever told not to. They just stopped.'],
    ] as const) expect(faultsOf(id, [{ where: id, text }]), text).toEqual([]);
  });

  test('every line a beta run reaches names no cut person and gives nobody a job §7.8 does not', () => {
    const faults = TEN.flatMap((id) => faultsOf(id, betaLines(SCRIPTS[id])));
    expect(faults).toEqual([]);
  });

  test("the beta's own lines in a talk with the ten name a cut person only where §8.5 learns that name", () => {
    const log = (d: DevSave, day: number, kind: LogKind, subject?: string): DevSave => {
      appendEntry(d, entryAt(d, { day, phase: 'day', t: 50 }, kind, subject));
      return d;
    };
    const p = newPeople();
    dropFromRoster(p, 'kit', 3, 'rule', 1);
    fillUnnamed(rosterOf(p), 4);
    const rosters: RosterSave[] = [newRoster(), rosterOf(p)];
    const devs = [newDev(), log(newDev(), 1, 'caught', 'arlo'), log(log(log(newDev(), 1, 'wall'), 1, 'breakdoor'), 2, 'sunset'), log(newDev(), 1, 'cutdown')];
    const said = new Map<string, string>();
    const say = (where: string, text: string | null | undefined): void => {
      if (text) said.set(text, where);
    };
    for (const id of TEN) {
      for (let day = BETA_DAYS[0]; day <= BETA_DAYS[1]; day++) {
        for (const phase of ['day', 'dusk', 'night', 'dawn'] as const) {
          for (const ct of [30, LUNCH_START + 1]) {
            for (const trust of [10, 50, 80]) {
              for (const flags of [{}, { 'met.tove': 2 }] as Record<string, number>[]) {
                for (const dev of devs) {
                  for (const roster of rosters) {
                    for (const zone of [null, 'zone C']) say(`${id} lead`, leadLine({ id, day, ct, phase, trust, dev, roster, flags, idles: 0, zone }));
                  }
                }
              }
            }
          }
        }
      }
      say(`${id} strike`, strikeAnswer(id));
      const ask = askOption(id, 100, {});
      say(`${id} ask`, ask?.text);
      say(`${id} answer`, ask?.answer);
      for (const line of P4_LINES[id] ?? []) say(`${id} P4`, line);
    }
    say('strike', S9['any.strike_opt']);
    say('strike end', S9['any.strike_end']);
    const faults = [...said].flatMap(([text, where]) => (CUT.test(text) ? [`${where}: ${text}`] : []));
    // A name option teaches its own name, and that name alone (§8.5: Fen's line said to Tamsin, Dace's tape).
    for (const id of TEN) {
      for (const dev of devs) {
        const o = nameOption(id, {}, dev);
        if (o === null) continue;
        const own = npcDef(o.source.split('.')[0] as NpcId).name;
        for (const text of [o.text, o.answer]) {
          const names = text.match(new RegExp(CUT.source, 'g')) ?? [];
          expect(names.filter((n) => n !== own), `${id} name option ${o.source}: ${text}`).toEqual([]);
        }
      }
    }
    expect(faults).toEqual([]);
  });

  test('Tove introduces herself once: the lead line the lift brings her with, then her own first words', () => {
    const lead = leadLine({ id: 'tove', day: 2, ct: 30, phase: 'day', trust: 20, dev: newDev(), roster: newRoster(), flags: {}, idles: 0, zone: null });
    expect(lead).toBe(S9['tove.arrive']);
    const t = openTalk(SCRIPTS.tove, ctx('tove', { day: 2, flags: { 'came.tove': 2 } }));
    if (t?.kind !== 'talk') throw new Error('Tove should talk on the day she comes');
    expect(t.view.node).toBe('intro');
    const all = [lead!, ...t.view.lines].join(' ');
    expect(all.match(/\b(I'm|I am|call me) Tove\b/g)).toHaveLength(1);
  });

  test('nobody of the ten says their own name twice as a first talk opens', () => {
    for (const id of TEN) {
      const name = npcDef(id).name;
      const flags: Record<string, number> = id === 'tove' ? {} : { 'met.tove': 2 };
      const lead = leadLine({ id, day: 2, ct: 30, phase: 'day', trust: 20, dev: newDev(), roster: newRoster(), flags, idles: 0, zone: null });
      const t = openTalk(SCRIPTS[id], ctx(id, { day: 2, flags: { 'came.tove': 2 } }));
      const lines = [lead ?? '', ...(t?.kind === 'talk' ? t.view.lines : [])].join(' ');
      expect((lines.match(new RegExp(`\\b(I'm|I am) ${name}\\b`, 'g')) ?? []).length, id).toBeLessThanOrEqual(1);
    }
  });
});

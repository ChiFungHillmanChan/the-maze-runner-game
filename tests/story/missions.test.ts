import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { newPeople, setFlag } from '../../src/people/state';
import type { EndingsBook } from '../../src/story/book';
import { ENDING_NOS, isEndingNo } from '../../src/story/endings';
import { F, isMissionId, MEMORY_IDS, MISSION_IDS, mission, outcomeFlag, type MissionId, type Need } from '../../src/story/ids';
import { cluesFound, FALSE_NAME_DEF } from '../../src/story/falseName';
import { GIVE_BACK_DEF } from '../../src/story/giveBack';
import { MEMORIES, memoryWhere } from '../../src/story/memories';
import {
  actFor, completeMission, GRAPH, MISSIONS, missionGraph, missionOutcome, missionStatus, needFlag, needMet, OBJECTIVES,
  openMissions, rescueOutcome, type MissionDef,
} from '../../src/story/missions';

const def = (id: MissionId): MissionDef => GRAPH.def(id);

/** Flags with every mission in `ids` done on `day`. */
const done = (day: number, ...ids: MissionId[]): Record<string, number> => Object.fromEntries(ids.map((id) => [mission(id), day]));

/** Every main mission before `id`, done on `day`. */
const before = (id: MissionId, day: number): Record<string, number> =>
  done(day, ...MISSIONS.slice(0, MISSIONS.findIndex((m) => m.id === id)).filter((m) => m.kind === 'main').map((m) => m.id));

describe('the table', () => {
  test('MISSIONS lists MISSION_IDS in order: seventeen main, four requests, 19 memories, the old camp, the truck\'s two, then five hidden; trailer and night1 are scenes', () => {
    expect(MISSIONS.map((m) => m.id)).toEqual([...MISSION_IDS]);
    expect(MISSION_IDS.length).toBe(48);
    expect(MISSIONS.slice(0, 17).every((m) => m.kind === 'main')).toBe(true);
    expect(MISSIONS.slice(17, 21).map((m) => m.kind)).toEqual(['request', 'request', 'request', 'request']);
    expect(MISSIONS.slice(21, 40).every((m) => m.kind === 'memory')).toBe(true);
    expect(MISSIONS.slice(40, 43).map((m) => m.kind)).toEqual(['request', 'request', 'request']);
    expect(MISSIONS.slice(43).map((m) => m.kind)).toEqual(['hidden', 'hidden', 'hidden', 'hidden', 'hidden']);
    expect(MISSION_IDS).not.toContain('forecast');
    expect(MISSIONS.filter((m) => m.scene).map((m) => m.id)).toEqual(['trailer', 'night1']);
    expect(isMissionId('rescue')).toBe(true);
    expect(isMissionId('nope')).toBe(false);
    expect(isMissionId(3)).toBe(false);
  });

  // id: chapter, stars, opens, where (kind, label, at), when
  type Row = [number, number, 'now' | 'morning', [string, string, string?], string | null];
  const ROWS: Record<MissionId, Row> = {
    ...Object.fromEntries(MEMORIES.map((m): [MissionId, Row] => [m.id, [m.npc === 'arlo' ? 3 : 2, m.stars, 'now', ['zone', memoryWhere(m)], null]])) as Record<(typeof MEMORY_IDS)[number], Row>,
    oldcamp: [3, 4, 'morning', ['zone', 'Zone F · against the outer wall'], null],
    truck: [2, 3, 'morning', ['zone', 'Zone E · the dead tree; zone C · the collapsed arch'], 'By day'],
    drivelesson: [2, 2, 'now', ['base', 'The truck, by the workshop', 'workshop'], 'By day'],
    everyname: [2, 5, 'now', ['anywhere', 'The maze'], null],
    trailer: [1, 1, 'now', ['base', 'The base'], null],
    arrival: [1, 1, 'now', ['base', 'Rook, in the base'], null],
    night1: [1, 1, 'now', ['base', 'The shelter', 'shelter'], 'Tonight'],
    place: [1, 1, 'now', ['base', 'The duty board', 'dutyBoard'], null],
    test: [1, 2, 'now', ['base', 'Mara\'s course, by the south wall'], 'By day'],
    firstrun: [2, 2, 'morning', ['zone', 'The first zone, with Mara'], 'By dusk'],
    rescue: [2, 3, 'morning', ['zone', 'Your zone'], 'Late on a day you run'],
    maptube: [2, 3, 'morning', ['zone', 'Where Ivo fell'], 'By day'],
    whisper: [3, 3, 'morning', ['anywhere', 'Where Kit saw them'], 'By day'],
    ready: [3, 3, 'morning', ['base', 'Ewan, at the workshop', 'workshop'], null],
    kill: [3, 4, 'now', ['zone', 'By the sealed zone'], null],
    code: [3, 3, 'now', ['zone', 'Pinned to walls in the maze'], null],
    exit: [3, 4, 'now', ['zone', 'The sealed zone'], null],
    box: [3, 3, 'morning', ['base', 'By the Chart House door', 'chartHouse'], 'By day'],
    council: [4, 4, 'morning', ['base', 'Rook, at the fire', 'campfire'], 'At the evening fire'],
    final: [4, 5, 'now', ['zone', 'The exit door'], 'At dusk'],
    end: [4, 5, 'now', ['zone', 'The exit door'], null],
    meettove: [2, 1, 'now', ['base', 'The south gate'], null],
    meetarlo: [3, 1, 'now', ['base', 'The west gate'], null],
    falsename: [2, 4, 'now', ['anywhere', 'The huts, and the maze by night'], null],
    giveback: [4, 5, 'now', ['anywhere', 'The way down, by the sealed zone'], null],
    allnight: [2, 3, 'now', ['zone', 'Out in the maze'], 'Until dawn'],
    unseen: [3, 3, 'now', ['anywhere', 'Anywhere'], null],
    quickfeet: [1, 2, 'now', ['base', 'Mara\'s course'], null],
    earlyout: [3, 4, 'now', ['zone', 'The sealed zone'], 'By day 30'],
  };

  // The chapter column is the old pacing's (gone with the chapters, beta stage 01); the rows keep it as written.
  test('stars, opens, where and when are the table\'s, row by row', () => {
    for (const m of MISSIONS) {
      const [, stars, opens, [kind, label, at], when] = ROWS[m.id];
      expect([m.stars, m.opens, m.when], m.id).toEqual([stars, opens, when]);
      expect(m.where, m.id).toEqual(at === undefined ? { kind, label } : { kind, label, at });
    }
    expect(def('test').notBefore).toBe(2);
  });

  test('the new rows: the map tube on hurt, and the two newcomer requests on their came flags', () => {
    expect(def('maptube').needs).toEqual(['rescue:hurt']);
    expect(def('meettove')).toMatchObject({ needs: ['flag:came.tove'], who: 'cass', reward: 'Trust' });
    expect(def('meetarlo')).toMatchObject({ needs: ['flag:came.arlo'], who: 'oren', reward: 'Trust' });
  });

  test('titles and objectives, exactly', () => {
    const TEXT: Partial<Record<MissionId, [string, string]>> = {
      trailer: ['Found', 'Wake in the maze, and let the base find you.'],
      arrival: ['Settle in', 'Talk to Rook and hear about the dusk count.'],
      test: ['The wayfinder trial', 'Finish Mara\'s sprint along the wall.'],
      rescue: ['Late from the maze', "Wayfinders don't all come back. On a day you run, stay out late in your zone, and look."],
      maptube: ["Ivo's map tube", 'Go back by day to where Ivo fell, bring his map tube home, and give it to Pell.'],
      meettove: ['The newcomer', 'Cass found someone at the south gate. Go and meet them.'],
      meetarlo: ['Another newcomer', 'Oren found someone at the west gate. Go and meet them.'],
    };
    for (const [id, text] of Object.entries(TEXT)) expect([def(id as MissionId).title, def(id as MissionId).objective], id).toEqual(text);
  });

  test('no two missions share a title: the Done list never reads as the same row twice (the browser pass)', () => {
    const titles = MISSIONS.map((m) => m.title);
    expect(titles.filter((t, i) => titles.indexOf(t) !== i)).toEqual([]);
  });

  test('the rescue\'s outcomes are home and hurt, the whisperers\' trust and confront; no other mission has any', () => {
    const OUTCOMES: Partial<Record<MissionId, string[]>> = { rescue: ['home', 'hurt'], whisper: ['trust', 'confront'] };
    for (const m of MISSIONS) expect(m.outcomes, m.id).toEqual(OUTCOMES[m.id] ?? []);
  });

  test('every need is sound: an earlier mission, one of its outcomes, an ending, or a flag', () => {
    MISSIONS.forEach((m, i) => {
      for (const need of m.needs) {
        if (need.startsWith('flag:')) {
          expect(need.length, `${m.id} needs ${need}`).toBeGreaterThan(5);
          continue;
        }
        if (need.startsWith('ending:')) {
          expect(isEndingNo(Number(need.slice(7))), `${m.id} needs ${need}`).toBe(true);
          continue;
        }
        const [id, outcome] = need.split(':') as [MissionId, string | undefined];
        const at = MISSIONS.findIndex((o) => o.id === id);
        expect(at, `${m.id} needs ${need}`).toBeGreaterThanOrEqual(0);
        expect(at, `${m.id} needs ${need}`).toBeLessThan(i);
        if (outcome !== undefined) expect(MISSIONS[at]!.outcomes, `${m.id} needs ${need}`).toContain(outcome);
      }
    });
  });

  test('the text: objectives come from the table, and each hidden mission has a hint', () => {
    expect(Object.keys(OBJECTIVES).sort()).toEqual([...MISSION_IDS].sort());
    for (const m of MISSIONS) {
      expect(OBJECTIVES[m.id], m.id).toBe(m.objective);
      expect(m.objective.length, m.id).toBeGreaterThan(8);
      if (m.kind === 'hidden') expect(m.hint?.length ?? 0, m.id).toBeGreaterThan(8);
    }
    expect(outcomeFlag('rescue', 'hurt')).toBe('m.rescue.hurt');
  });
});

describe('needMet', () => {
  test('a mission need, an outcome need and an ending need', () => {
    expect(needMet('rescue', { 'm.rescue': 16 }, {})).toBe(true);
    expect(needMet('rescue:hurt', { 'm.rescue': 16, 'm.rescue.home': 16 }, {})).toBe(false);
    expect(needMet('rescue:hurt', { 'm.rescue': 16, 'm.rescue.hurt': 16 }, {})).toBe(true);
    expect(needMet('ending:9', {}, {})).toBe(false);
    expect(needMet('ending:9', {}, { 9: { firstDay: 3, times: 1 } })).toBe(true);
  });

  test('a flag need reads its flag', () => {
    expect(needFlag('flag:x')).toBe('x');
    expect(needFlag('flag:came.tove')).toBe('came.tove');
    expect(needFlag('ending:9')).toBeNull();
    expect(needMet('flag:came.tove', { 'came.tove': 12 }, {})).toBe(true);
    expect(needMet('flag:came.tove', {}, {})).toBe(false);
  });

  test('a newcomer request opens on its came flag, from its day', () => {
    const flags = before('rescue', 3);
    expect(missionStatus('meettove', flags, 30)).toBe('locked');
    expect(missionStatus('meettove', { ...flags, 'came.tove': 12 }, 12)).toBe('open');
    expect(missionStatus('meetarlo', { ...flags, 'came.tove': 12 }, 40)).toBe('locked');
    expect(missionStatus('meetarlo', { ...flags, 'came.arlo': 30 }, 30)).toBe('open');
  });
});

describe('pacing', () => {
  test('morning: open from the dawn after its latest need', () => {
    const t2 = { ...before('test', 1), ...done(2, 'test') };
    expect(missionStatus('firstrun', t2, 2)).toBe('locked');
    expect(missionStatus('firstrun', t2, 3)).toBe('open');
    const t7 = { ...before('test', 1), ...done(7, 'test') };
    expect(missionStatus('firstrun', t7, 7)).toBe('locked');
    expect(missionStatus('firstrun', t7, 8)).toBe('open');

    // The rescue no longer waits for day 15.
    expect(missionStatus('rescue', { ...before('firstrun', 2), ...done(3, 'firstrun') }, 4)).toBe('open');

    const r9 = { ...before('rescue', 3), ...done(9, 'rescue'), [outcomeFlag('rescue', 'home')]: 9 };
    expect(missionStatus('whisper', r9, 9)).toBe('locked');
    expect(missionStatus('whisper', r9, 10)).toBe('open');

    const c = { ...before('code', 10), ...done(12, 'code'), ...done(14, 'exit') };
    expect(missionStatus('box', c, 14)).toBe('locked');
    expect(missionStatus('box', c, 15)).toBe('open');
    expect(missionStatus('council', c, 15)).toBe('locked');
    const b = { ...c, ...done(15, 'box') };
    expect(missionStatus('council', b, 15)).toBe('locked');
    expect(missionStatus('council', b, 16)).toBe('open');
  });

  test('now: open on the day its need was done', () => {
    expect(missionStatus('code', { ...before('whisper', 3), ...done(11, 'whisper') }, 11)).toBe('open');
    expect(missionStatus('kill', { ...before('ready', 3), ...done(12, 'ready') }, 12)).toBe('open');
  });

  test('the runner test waits for its own day', () => {
    const p1 = before('test', 1);
    expect(missionStatus('test', p1, 1)).toBe('locked');
    expect(missionStatus('test', p1, 2)).toBe('open');
    const p3 = { ...before('place', 1), ...done(3, 'place') };
    expect(missionStatus('test', p3, 3)).toBe('open');
  });

  test('a hidden mission is locked until done, and never open', () => {
    expect(missionStatus('allnight', {}, 1)).toBe('locked');
    expect(missionStatus('allnight', done(4, 'allnight'), 5)).toBe('done');
  });
});

describe('ending and outcome needs, on fixture graphs', () => {
  const withNeeds = (needs: readonly Need[]) => missionGraph([{ ...def('maptube'), needs, opens: 'now' }]);

  test('an ending need opens only with that ending in the book', () => {
    const g = withNeeds(['ending:9']);
    const book: EndingsBook = { 9: { firstDay: 3, times: 1 } };
    expect(g.status('maptube', {}, 5)).toBe('locked');
    expect(g.status('maptube', {}, 5, {})).toBe('locked');
    expect(g.status('maptube', {}, 5, book)).toBe('open');
    expect(g.open({}, 5, book)).toEqual(['maptube']);
  });

  test('an outcome need opens only with that outcome', () => {
    const g = withNeeds(['rescue:hurt']);
    expect(g.status('maptube', { 'm.rescue': 9, 'm.rescue.home': 9 }, 9)).toBe('locked');
    expect(g.status('maptube', { 'm.rescue': 9, 'm.rescue.hurt': 9 }, 9)).toBe('open');
    expect(() => g.def('rescue')).toThrow();
  });
});

describe('completeMission', () => {
  test('sets the flag on the day and says so, only once', () => {
    const st = newPeople();
    expect(completeMission(st, 'trailer', 1)).toBe(true);
    expect(st.story.flags[mission('trailer')]).toBe(1);
    expect(completeMission(st, 'trailer', 3)).toBe(false);
    expect(st.story.flags[mission('trailer')]).toBe(1);
  });

  test('the rescue completes only with one of its outcomes', () => {
    const st = newPeople();
    Object.assign(st.story.flags, before('rescue', 3));
    expect(completeMission(st, 'rescue', 9)).toBe(false);
    expect(completeMission(st, 'rescue', 9, 'gone')).toBe(false);
    expect(st.story.flags[mission('rescue')]).toBeUndefined();
    expect(Object.keys(st.story.flags).some((f) => f.startsWith('m.rescue'))).toBe(false);
    expect(completeMission(st, 'rescue', 9, 'hurt')).toBe(true);
    expect(st.story.flags[mission('rescue')]).toBe(9);
    expect(st.story.flags['m.rescue.hurt']).toBe(9);
    expect(missionOutcome(st.story.flags, 'rescue')).toBe('hurt');
    expect(missionOutcome({}, 'rescue')).toBeNull();
    expect(missionOutcome(st.story.flags, 'maptube')).toBeNull();
  });

  test('an outcome on a mission without outcomes is refused', () => {
    const st = newPeople();
    expect(completeMission(st, 'trailer', 1, 'home')).toBe(false);
    expect(Object.keys(st.story.flags)).toEqual([]);
  });

  test('a locked mission is refused', () => {
    const st = newPeople();
    expect(completeMission(st, 'arrival', 1)).toBe(false);
    expect(completeMission(st, 'council', 40)).toBe(false);
    expect(Object.keys(st.story.flags)).toEqual([]);
  });

  test('a hidden mission completes though it is locked, once', () => {
    const st = newPeople();
    expect(missionStatus('allnight', st.story.flags, 5)).toBe('locked');
    expect(completeMission(st, 'allnight', 5)).toBe(true);
    expect(st.story.flags[mission('allnight')]).toBe(5);
    expect(completeMission(st, 'allnight', 6)).toBe(false);
    expect(st.story.flags[mission('allnight')]).toBe(5);
  });
});

describe('the map tube, on both rescue outcomes (Review Focus 2)', () => {
  const rescued = (outcome: 'home' | 'hurt') => ({ ...before('rescue', 3), ...done(9, 'rescue'), [outcomeFlag('rescue', outcome)]: 9 });

  test('home: never open', () => {
    expect(missionStatus('maptube', rescued('home'), 10)).toBe('locked');
    expect(missionStatus('maptube', rescued('home'), 40)).toBe('locked');
  });

  test('hurt: open the morning after', () => {
    expect(missionStatus('maptube', rescued('hurt'), 9)).toBe('locked');
    expect(missionStatus('maptube', rescued('hurt'), 10)).toBe('open');
  });
});

describe('the fast walk', () => {
  for (const outcome of ['home', 'hurt'] as const) {
    test(`every need met, never a calendar wait: the council on day 8 (rescue ${outcome})`, () => {
      const st = newPeople();
      const flags = st.story.flags;
      const hidden = new Set(MISSIONS.filter((m) => m.kind === 'hidden').map((m) => m.id));
      for (let day = 1; day <= 20; day++) {
        const first = openMissions(flags, day);
        if (day >= 2 && day <= 7) expect(first.some((id) => !def(id).scene), `day ${day}`).toBe(true);
        for (let open = first; open.length > 0; open = openMissions(flags, day)) {
          for (const id of open) {
            expect(hidden.has(id), `${id} open on day ${day}`).toBe(false);
            for (const need of def(id).needs) expect(needMet(need, flags, {}), `${id} needs ${need}`).toBe(true);
            expect(completeMission(st, id, day, id === 'rescue' ? outcome : id === 'whisper' ? 'trust' : undefined), id).toBe(true);
          }
        }
      }
      // The box opens the morning after the door is found, and the council the morning after the box (stage 6).
      expect(flags[mission('box')]).toBe(7);
      expect(flags[mission('council')]).toBe(8);
      expect(flags[mission('end')]).toBe(8);
      expect(missionOutcome(flags, 'rescue')).toBe(outcome);
      expect(Object.hasOwn(flags, mission('maptube'))).toBe(outcome === 'hurt');
      for (const id of hidden) expect(missionStatus(id, flags, 20), id).toBe('locked');
    });
  }
});

describe('actFor', () => {
  test('the act follows the graph: whisper opens act 3, the council act 4', () => {
    const r9 = { ...before('rescue', 3), ...done(9, 'rescue'), 'm.rescue.home': 9 };
    expect(actFor(r9, 9, true)).toBe(2);
    expect(actFor(r9, 10, true)).toBe(3);
    const ce = { ...before('code', 10), ...done(14, 'code', 'exit'), ...done(15, 'box') };
    expect(actFor(ce, 15, true)).toBe(3);
    expect(actFor(ce, 16, true)).toBe(4);
    expect(actFor({}, 1, false)).toBe(1);
  });
});

describe('rescueOutcome', () => {
  test('none until one of the three is set; home outranks lost, lost outranks left', () => {
    expect(rescueOutcome({})).toBe('none');
    expect(rescueOutcome({ [F.left]: 16 })).toBe('left');
    expect(rescueOutcome({ [F.left]: 16, [F.lost]: 17 })).toBe('lost');
    expect(rescueOutcome({ [F.left]: 16, [F.lost]: 17, [F.home]: 18 })).toBe('home');
    expect(rescueOutcome({ [F.lost]: 17, [F.home]: 18 })).toBe('home');
  });

  test('works on a real save\'s flags', () => {
    const st = newPeople();
    setFlag(st, F.lost, 16);
    expect(rescueOutcome(st.story.flags)).toBe('lost');
  });
});

describe('pacing by progress: the config', () => {
  test("the story's day windows and Pell's day are gone, and the stage's numbers are in", () => {
    expect('windows' in CONFIG.STORY).toBe(false);
    expect('pellDay' in CONFIG.MAP).toBe(false);
    expect(CONFIG.STORY.earlyOut).toBe(30);
    expect(CONFIG.STORY.mendBelow).toBe(10);
    expect(CONFIG.STORY.mendMet).toBe(3);
    expect(OBJECTIVES.earlyout).toContain(`day ${CONFIG.STORY.earlyOut}`);
  });
});

describe('stage 6: the rows of chapters 3 and 4, and the box', () => {
  test('the main missions end whisper, ready, kill, code, exit, box, council, final, end', () => {
    const main = MISSIONS.filter((m) => m.kind === 'main').map((m) => m.id);
    expect(main.slice(-9)).toEqual(['whisper', 'ready', 'kill', 'code', 'exit', 'box', 'council', 'final', 'end']);
    expect(MISSION_IDS.indexOf('box')).toBe(MISSION_IDS.indexOf('exit') + 1);
  });

  test("the rows' titles, objectives and needs", () => {
    expect(def('kill').title).toBe('The root wall');
    expect(def('kill').objective).toBe('One of the root walls by the sealed zone grows over its door. Crouch at it with a firebrand and burn it.');
    expect(def('kill').bookHint).toEqual({ ending: 15, text: 'Wren knows every root: she says the right one grows over the sealed door itself.' });
    expect(def('whisper').objective).toBe('Kit has seen something out of the way, by day. Find out what, and get your pages back.');
    expect(def('ready').objective).toBe('Ask Ewan for a firebrand. Pell and Bram are working out which root wall seals the zone.');
    expect(def('code').objective).toBe('Find all six of your pages.');
    expect(def('box')).toMatchObject({
      kind: 'main', beat: 12, title: 'The box', objective: 'The door is found. Open the box with the other wayfinders.',
      outcomes: [], needs: ['exit'], opens: 'morning',
    });
    expect(def('council').objective).toBe('Tell Rook the way out is found, at the evening fire.');
    expect(def('council').needs).toEqual(['code', 'box']);
    expect([def('final').title, def('final').objective]).toEqual(['The exit', 'At dusk on the night chosen, lead everyone to the exit door and open it.']);
    expect([def('end').title, def('end').objective, def('end').when]).toEqual(['Twenty bullets', 'Twenty Husks, twenty bullets. Spend them.', null]);
  });

  test('the box opens the morning after the exit, and the council waits for it', () => {
    const e = { ...before('exit', 20), ...done(30, 'exit') };
    expect(missionStatus('box', e, 30)).toBe('locked');
    expect(missionStatus('box', e, 31)).toBe('open');
    expect(missionStatus('council', { ...e, ...done(30, 'code') }, 40)).toBe('locked');
  });

  test('the whisperers complete only with an outcome, which sets its flag', () => {
    const st = newPeople();
    for (const [f, day] of Object.entries(before('whisper', 20))) setFlag(st, f, day);
    setFlag(st, outcomeFlag('rescue', 'home'), 20);
    expect(completeMission(st, 'whisper', 22)).toBe(false);
    expect(completeMission(st, 'whisper', 22, 'trust')).toBe(true);
    expect(st.story.flags[outcomeFlag('whisper', 'trust')]).toBe(22);
    expect(missionOutcome(st.story.flags, 'whisper')).toBe('trust');
  });
});

describe('stage 7: who has the false name?', () => {
  test("the row is the false name's, right after the newcomers, a four-star request on the trial and ending 9", () => {
    expect(def('falsename')).toEqual(FALSE_NAME_DEF);
    expect(def('falsename')).toMatchObject({ kind: 'request', stars: 4, needs: ['test', 'ending:9'], opens: 'now' });
    expect(MISSION_IDS.indexOf('falsename')).toBe(MISSION_IDS.indexOf('meetarlo') + 1);
  });

  test('it opens only with ending 9 in the book and the trial passed (Review Focus 1)', () => {
    const book: EndingsBook = { 9: { firstDay: 8, times: 1 } };
    expect(missionStatus('falsename', { 'm.test': 6 }, 20, {})).not.toBe('open');
    expect(missionStatus('falsename', { 'm.test': 6 }, 20, book)).toBe('open');
    expect(missionStatus('falsename', {}, 20, book)).not.toBe('open');
  });

  test('cluesFound counts the three clue flags only', () => {
    expect(cluesFound({})).toBe(0);
    expect(cluesFound({ 'clue.husk': 9, 'clue.call': 10 })).toBe(2);
    expect(cluesFound({ 'clue.husk': 9, 'clue.jacket': 9, 'clue.call': 10, 'm.falsename': 10 })).toBe(3);
  });
});

describe('stage 10: giving it back', () => {
  /** A book holding endings 1 to `n`. */
  const bookTo = (n: number): EndingsBook => Object.fromEntries(ENDING_NOS.filter((e) => e <= n).map((e) => [e, { firstDay: 3, times: 1 }]));

  test("the row is the true ending's, right after the false name: a five-star request of Hollis's on the other nineteen endings", () => {
    expect(def('giveback')).toEqual(GIVE_BACK_DEF);
    expect(def('giveback')).toMatchObject({ kind: 'request', beat: 1, stars: 5, opens: 'now', who: 'hollis', reward: 'The whole truth' });
    expect(def('giveback').title).toBe('Giving it back');
    expect(def('giveback').objective).toBe('Ask Hollis to come with you. Go down into the roots, to the heart, and fire nothing.');
    expect(def('giveback').needs).toHaveLength(19);
    expect(def('giveback').needs).toEqual(ENDING_NOS.filter((n) => n !== 20).map((n) => `ending:${n}`));
    expect(MISSION_IDS.indexOf('giveback')).toBe(MISSION_IDS.indexOf('falsename') + 1);
  });

  test('it opens with nineteen endings in the book, whatever the flags, and not with eighteen', () => {
    expect(missionStatus('giveback', {}, 30, bookTo(19))).toBe('open');
    expect(missionStatus('giveback', {}, 30, bookTo(18))).not.toBe('open');
    expect(missionStatus('giveback', {}, 30, {})).toBe('locked');
    expect(openMissions({}, 30, bookTo(19))).toContain('giveback');
  });
});

import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { CAST } from '../../src/people/cast';
import { hasFlag, newPeople, setFlag } from '../../src/people/state';
import { F, MISSION_IDS, mission, type MissionId } from '../../src/story/ids';
import {
  actFor, completeMission, MISSIONS, missionFlag, missionRows, missionStatus, OBJECTIVES, openMissions, rescueOutcome,
} from '../../src/story/missions';

const W = CONFIG.STORY.windows;
const def = (id: MissionId) => MISSIONS.find((m) => m.id === id)!;

/** Flags with every mission in `ids` done on day 1. */
const done = (...ids: MissionId[]): Record<string, number> => Object.fromEntries(ids.map((id) => [mission(id), 1]));

/** The first day a mission is open, given the flags: the window's day, or the day after the test. */
const firstOpenDay = (id: MissionId, flags: Record<string, number>): number => {
  for (let day = 1; day <= 400; day++) if (missionStatus(id, flags, day) === 'open') return day;
  throw new Error(`${id} never opens`);
};

describe('the mission table', () => {
  test('MISSIONS lists every MissionId once, in the order of MISSION_IDS', () => {
    expect(MISSIONS.map((m) => m.id)).toEqual([...MISSION_IDS]);
    expect(Object.keys(OBJECTIVES).sort()).toEqual([...MISSION_IDS].sort());
    for (const m of MISSIONS) expect(OBJECTIVES[m.id].length, m.id).toBeGreaterThan(8);
  });

  test('every need exists and comes earlier in MISSIONS', () => {
    MISSIONS.forEach((m, i) => {
      for (const need of m.needs) {
        const at = MISSIONS.findIndex((o) => o.id === need);
        expect(at, `${m.id} needs ${need}`).toBeGreaterThanOrEqual(0);
        expect(at, `${m.id} needs ${need}`).toBeLessThan(i);
      }
    });
  });

  test('the windows are the spec\'s: the test is Phase 3\'s day, then the rescue, whisper and council windows', () => {
    expect(def('test').from).toBe(CONFIG.RUNNER_TEST.day);
    expect(def('firstrun').from).toBe('dayAfterTest');
    for (const id of ['rescue', 'forecast'] as const) expect(def(id).from).toBe(W.rescue);
    for (const id of ['whisper', 'ready', 'kill', 'code', 'exit'] as const) expect(def(id).from).toBe(W.whisper);
    for (const id of ['council', 'final', 'end'] as const) expect(def(id).from).toBe(W.council);
    for (const id of ['trailer', 'arrival', 'night1', 'place'] as const) expect(def(id).from).toBe(1);
  });

  test('beats follow the story, and only trailer and night1 are hidden', () => {
    expect(MISSIONS.map((m) => m.beat)).toEqual([1, 2, 3, 4, 5, 6, 8, 8, 9, 10, 11, 12, 12, 13, 14, 15]);
    expect(MISSIONS.filter((m) => m.hidden).map((m) => m.id)).toEqual(['trailer', 'night1']);
  });

  test('a mission flag is the ids\' m.<id>', () => {
    for (const id of MISSION_IDS) expect(missionFlag(id)).toBe(mission(id));
  });
});

describe('missionStatus', () => {
  test('a mission opens only when its day comes and its needs are done', () => {
    // Needs done, day too early: locked.
    expect(missionStatus('test', done('trailer', 'arrival', 'place'), CONFIG.RUNNER_TEST.day - 1)).toBe('locked');
    // Day come, a need missing: locked.
    expect(missionStatus('test', done('trailer', 'arrival'), CONFIG.RUNNER_TEST.day)).toBe('locked');
    // Both: open.
    expect(missionStatus('test', done('trailer', 'arrival', 'place'), CONFIG.RUNNER_TEST.day)).toBe('open');
    // Its flag set: done, whatever the day.
    expect(missionStatus('test', done('test'), 1)).toBe('done');
    // Day 1 opens the first two links of the chain.
    expect(missionStatus('trailer', {}, 1)).toBe('open');
    expect(missionStatus('arrival', {}, 1)).toBe('locked');
    expect(missionStatus('arrival', done('trailer'), 1)).toBe('open');
  });

  test('each mission opens on its own window, once its needs are done', () => {
    // Every mission before it done: it opens exactly on its window's day.
    for (const m of MISSIONS) {
      const before = MISSIONS.slice(0, MISSIONS.indexOf(m)).map((o) => o.id);
      const flags = done(...before);
      // The test, when it is among the earlier ones, was passed on its own day.
      if (before.includes('test')) flags[mission('test')] = CONFIG.RUNNER_TEST.day;
      const want = m.from === 'dayAfterTest' ? CONFIG.RUNNER_TEST.day + 1 : m.from;
      expect(firstOpenDay(m.id, flags), m.id).toBe(want);
    }
  });

  test('a later window never closes: open on day 20 is open on day 400', () => {
    const flags = done('trailer', 'arrival', 'place', 'test', 'firstrun', 'rescue');
    expect(missionStatus('whisper', flags, W.whisper)).toBe('open');
    for (const day of [W.whisper + 1, 100, 400]) expect(missionStatus('whisper', flags, day), `day ${day}`).toBe('open');
  });

  test('firstrun opens the day after m.test was set, not on it', () => {
    const test = CONFIG.RUNNER_TEST.day;
    const flags = done('trailer', 'arrival', 'place', 'test');
    flags[mission('test')] = test;
    expect(missionStatus('firstrun', flags, test)).toBe('locked');
    expect(missionStatus('firstrun', flags, test + 1)).toBe('open');
    // A late pass moves it: it follows the day the flag was set, not the test's window.
    flags[mission('test')] = test + 5;
    expect(missionStatus('firstrun', flags, test + 5)).toBe('locked');
    expect(missionStatus('firstrun', flags, test + 6)).toBe('open');
    // And without the test done it never opens.
    expect(missionStatus('firstrun', {}, 400)).toBe('locked');
  });

  test('the council needs both the code and the exit', () => {
    const base = done('trailer', 'arrival', 'place', 'test', 'firstrun', 'rescue', 'whisper', 'ready', 'kill');
    expect(missionStatus('council', { ...base, ...done('code') }, W.council)).toBe('locked');
    expect(missionStatus('council', { ...base, ...done('exit') }, W.council)).toBe('locked');
    expect(missionStatus('council', { ...base, ...done('code', 'exit') }, W.council)).toBe('open');
  });
});

describe('openMissions', () => {
  test('lists the open ones in story order', () => {
    expect(openMissions({}, 1)).toEqual(['trailer']);
    expect(openMissions(done('trailer'), 1)).toEqual(['arrival', 'night1']);
    expect(openMissions(done('trailer', 'arrival', 'night1', 'place'), CONFIG.RUNNER_TEST.day)).toEqual(['test']);
  });

  test('forecast and rescue open together; so do the Act 3 branches', () => {
    const flags = done('trailer', 'arrival', 'night1', 'place', 'test', 'firstrun');
    expect(openMissions(flags, W.rescue)).toEqual(['rescue']);
    const after = { ...flags, ...done('rescue') };
    expect(openMissions(after, W.rescue)).toEqual(['forecast']);
    expect(openMissions(after, W.whisper)).toEqual(['forecast', 'whisper']);
  });
});

describe('completeMission', () => {
  test('sets the flag on the day and says so, only once', () => {
    const st = newPeople();
    expect(completeMission(st, 'trailer', 1)).toBe(true);
    expect(hasFlag(st, mission('trailer'))).toBe(true);
    expect(st.story.flags[mission('trailer')]).toBe(1);
    // Already done: not open, so refused, and the day it was set stays.
    expect(completeMission(st, 'trailer', 3)).toBe(false);
    expect(st.story.flags[mission('trailer')]).toBe(1);
  });

  test('completeMission refuses a locked mission', () => {
    const st = newPeople();
    expect(completeMission(st, 'arrival', 1)).toBe(false);
    expect(completeMission(st, 'council', W.council)).toBe(false);
    expect(Object.keys(st.story.flags)).toEqual([]);
    // Right needs, wrong day.
    completeMission(st, 'trailer', 1);
    completeMission(st, 'arrival', 1);
    completeMission(st, 'place', 2);
    expect(completeMission(st, 'test', CONFIG.RUNNER_TEST.day - 1)).toBe(false);
    expect(hasFlag(st, mission('test'))).toBe(false);
    expect(completeMission(st, 'test', CONFIG.RUNNER_TEST.day)).toBe(true);
  });

  test('the whole story can be completed in order, each on its opening day', () => {
    const st = newPeople();
    let day = 1;
    for (const m of MISSIONS) {
      const from = m.from === 'dayAfterTest' ? st.story.flags[mission('test')]! + 1 : m.from;
      day = Math.max(day, from);
      expect(completeMission(st, m.id, day), m.id).toBe(true);
    }
    expect(openMissions(st.story.flags, 400)).toEqual([]);
  });
});

describe('actFor', () => {
  test('the act is 1, then 2 as a runner, 3 once whisper opens, 4 once council opens', () => {
    const early = done('trailer', 'arrival', 'place');
    expect(actFor({}, 1, false)).toBe(1);
    expect(actFor(early, CONFIG.RUNNER_TEST.day, false)).toBe(1);
    expect(actFor(early, CONFIG.RUNNER_TEST.day + 1, true)).toBe(2);
    const mid = { ...early, ...done('test', 'firstrun', 'rescue') };
    expect(actFor(mid, W.whisper - 1, true)).toBe(2);
    expect(actFor(mid, W.whisper, true)).toBe(3);
    const late = { ...mid, ...done('whisper', 'ready', 'kill', 'code', 'exit') };
    expect(actFor(late, W.council - 1, true)).toBe(3);
    expect(actFor(late, W.council, true)).toBe(4);
    // A finished mission keeps its act: done is not locked.
    expect(actFor({ ...late, ...done('council') }, W.council, true)).toBe(4);
  });

  test('whisper still locked behind the rescue keeps the act at 2', () => {
    const flags = done('trailer', 'arrival', 'place', 'test', 'firstrun');
    expect(actFor(flags, W.whisper + 5, true)).toBe(2);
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

describe('missionRows', () => {
  test('missionRows hides trailer and night1 and lists open before done', () => {
    const flags = done('trailer', 'arrival', 'night1', 'place');
    const rows = missionRows(flags, CONFIG.RUNNER_TEST.day);
    const ids = rows.map((r) => r.id);
    expect(ids).toEqual(['test', 'arrival', 'place']);
    expect(rows.map((r) => r.done)).toEqual([false, true, true]);
    expect(ids).not.toContain('trailer');
    expect(ids).not.toContain('night1');
  });

  test('a row carries the title and the objective; locked missions are left out', () => {
    const rows = missionRows(done('trailer'), 1);
    expect(rows).toEqual([
      { id: 'arrival', title: def('arrival').title, objective: OBJECTIVES.arrival, done: false },
    ]);
    expect(missionRows({}, 1)).toEqual([]);
  });

  test('open ones keep story order, and so do done ones', () => {
    const flags = { ...done('trailer', 'arrival', 'night1', 'place', 'test', 'firstrun', 'rescue') };
    const rows = missionRows(flags, W.whisper);
    expect(rows.map((r) => r.id)).toEqual(['forecast', 'whisper', 'arrival', 'place', 'test', 'firstrun', 'rescue']);
  });
});

describe('the copy', () => {
  test('titles and objectives are plain one-liners', () => {
    for (const m of MISSIONS) {
      expect(m.title.trim(), m.id).toBe(m.title);
      expect(m.title.length, m.id).toBeGreaterThan(0);
      expect(OBJECTIVES[m.id], m.id).toMatch(/^[A-Z].*[.]$/);
      expect(OBJECTIVES[m.id], m.id).not.toMatch(/\n/);
    }
    expect(OBJECTIVES.place).toBe('Work a duty with three different people.');
  });

  test("the rescue's objective sends the player out late on their own run, never to wait at the gates", () => {
    // It starts only out in the player's zone on a day they run, late in the day (the rescue beat's tryStart).
    expect(OBJECTIVES.rescue).toBe("Runners don't all come back. On a day you run, stay out late in your zone, and look.");
    expect(OBJECTIVES.rescue).not.toMatch(/watch|gate/i);
  });

  // Ruling P4-X5: the tab shows a mission from its window, so its words may name only the people the player already
  // knows in that role by then. Everyone else (the whisperers above all) waits for their own scene.
  const KNOWN: Partial<Record<MissionId, readonly string[]>> = {
    arrival: ['Rook'], test: ['Mara'], firstrun: ['Mara'], whisper: ['Kit'], ready: ['Ewan'], council: ['Rook'],
  };

  test('no title or objective names a person before the story has introduced them in that role', () => {
    for (const m of MISSIONS) {
      const allowed = KNOWN[m.id] ?? [];
      for (const text of [m.title, OBJECTIVES[m.id]]) {
        for (const npc of CAST) {
          if (allowed.includes(npc.name)) continue;
          expect(text, `${m.id} names ${npc.name}`).not.toMatch(new RegExp(`\\b${npc.name}\\b`, 'i'));
        }
      }
    }
  });

  test('the whisper mission names none of the whisperers, and the rescue neither Ivo nor them', () => {
    const whisperers = CAST.filter((n) => n.whisperer).map((n) => n.name);
    expect(whisperers.length).toBeGreaterThan(0);
    for (const name of [...whisperers, 'Ivo']) {
      expect(CAST.some((n) => n.name === name), `${name} is in the cast`).toBe(true);
      for (const id of ['whisper', 'rescue'] as const) expect(OBJECTIVES[id]).not.toContain(name);
    }
  });
});

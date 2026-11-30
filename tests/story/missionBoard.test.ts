import { describe, expect, test } from 'vitest';
import { BASE_PROPS } from '../../src/core/baseLayout';
import { newPeople } from '../../src/people/state';
import { mission, type MissionId } from '../../src/story/ids';
import {
  EMPTY_TAB, missionBoard, missionCard, missionsTab, pinLine, pinnedCard, pinTarget, REQUESTS_SHOWN, starsText,
  type BoardInput, type MissionBoardView, type WarningCardInput,
} from '../../src/story/missionBoard';
import {
  completeMission, GRAPH, missionGraph, MISSIONS, OBJECTIVES, openMissions, type Flags, type MissionDef,
} from '../../src/story/missions';

const def = (id: MissionId): MissionDef => GRAPH.def(id);

/** Flags with every mission in `ids` done on `day`. */
const done = (day: number, ...ids: MissionId[]): Record<string, number> => Object.fromEntries(ids.map((id) => [mission(id), day]));

/** Every main mission before `id`, done on `day`. */
const before = (id: MissionId, day: number): Record<string, number> =>
  done(day, ...MISSIONS.slice(0, MISSIONS.findIndex((m) => m.id === id)).filter((m) => m.kind === 'main').map((m) => m.id));

// As Task 4's warningCards will give them.
const REST: WarningCardInput = {
  id: 'rest', title: 'Rest', what: 'You spent last night outside. Sleep in the shelter tonight.', where: 'The shelter', at: 'shelter',
};
const MEND: WarningCardInput = {
  id: 'mend', title: 'Mend fences', what: 'Work beside people, bring them meals, help them remember.', where: 'The base', at: null,
};

const input = (flags: Flags, day: number, over: Partial<BoardInput> = {}): BoardInput => ({
  flags, day, book: {}, warnings: [], pin: null, today: null, tonight: null, ...over,
});

/** Done through the rescue on day 4, whisper on day 5: on day 6 ready and code are open. */
const W5: Flags = { ...before('whisper', 4), 'm.rescue.home': 4, ...done(5, 'whisper') };

const ids = (cards: readonly { id: string }[]): string[] => cards.map((c) => c.id);

describe('missionCard', () => {
  test('the rescue\'s card', () => {
    expect(missionCard(def('rescue'))).toEqual({
      id: 'rescue', kind: 'main', stars: 3, title: 'Late from the maze', what: OBJECTIVES.rescue, where: 'Your zone',
      when: 'Late on a day you run', who: null, reward: null, at: null,
    });
  });

  test('a card with a place carries its prop id', () => {
    expect(missionCard(def('ready')).at).toBe('workshop');
  });

  test("the root wall's card: its objective alone, and Wren's hint once ending 15 is in the book", () => {
    const HINT = ' Wren knows every root: she says the right one grows over the sealed door itself.';
    expect(missionCard(def('kill')).what).toBe(def('kill').objective);
    const book: BoardInput['book'] = { 15: { firstDay: 30, times: 1 } };
    expect(missionCard(def('kill'), book).what).toBe(def('kill').objective + HINT);
    expect(missionCard(def('kill'), book).what.endsWith(HINT)).toBe(true);
    // On the board, with kill open: the main card carries it.
    const open: Flags = { ...before('kill', 20), 'm.rescue.home': 20, 'm.whisper.trust': 20 };
    expect(missionBoard(input(open, 21)).main?.id).toBe('kill');
    expect(missionBoard(input(open, 21)).main?.what).toBe(def('kill').objective);
    expect(missionBoard(input(open, 21, { book })).main?.what).toBe(def('kill').objective + HINT);
  });
});

describe('missionBoard', () => {
  test('the board\'s order: warnings, then the main mission, then requests; today and tonight pass through', () => {
    const v = missionBoard(input(before('rescue', 3), 4, {
      warnings: [REST, MEND], today: 'Today: Farming with Bram.', tonight: 'Night 4 (tonight): zone C moves. No new locks.',
    }));
    expect(ids(v.warnings)).toEqual(['rest', 'mend']);
    for (const w of v.warnings) expect([w.kind, w.stars]).toEqual(['warning', 0]);
    expect(v.warnings[0]).toEqual({
      id: 'rest', kind: 'warning', stars: 0, title: 'Rest', what: REST.what, where: 'The shelter', when: null, who: null,
      reward: null, at: 'shelter',
    });
    expect(v.main?.id).toBe('rescue');
    expect(v.requests).toEqual([]);
    expect(v.today).toBe('Today: Farming with Bram.');
    expect(v.tonight).toBe('Night 4 (tonight): zone C moves. No new locks.');
  });

  test('one main mission: the first open one in graph order; the rest go to more', () => {
    const d5 = missionBoard(input(W5, 5));
    expect(d5.main?.id).toBe('code');
    expect(d5.more).toEqual([]);
    const d6 = missionBoard(input(W5, 6));
    expect(d6.main?.id).toBe('ready');
    expect(ids(d6.more)).toEqual(['code']);
  });

  test('requests, on a fixture graph: the first three open ones in graph order, with who and reward; the rest go to more', () => {
    const src: MissionId[] = ['arrival', 'place', 'test', 'firstrun', 'rescue'];
    const graph = missionGraph(src.map((id): MissionDef => {
      const { notBefore: _n, scene: _s, ...rest } = def(id);
      return { ...rest, kind: 'request', needs: [], opens: 'now', who: 'juno', reward: 'Trust' };
    }));
    const v = missionBoard(input({}, 1), graph);
    expect(REQUESTS_SHOWN).toBe(3);
    expect(ids(v.requests)).toEqual(['arrival', 'place', 'test']);
    for (const c of v.requests) expect([c.kind, c.who, c.reward]).toEqual(['request', 'Juno', 'Trust']);
    expect(v.main).toBeNull();
    expect(ids(v.more)).toEqual(['firstrun', 'rescue']);
    for (const c of v.more) expect([c.kind, c.who, c.reward]).toEqual(['request', 'Juno', 'Trust']);
  });

  test('a memory mission is a request too', () => {
    const graph = missionGraph([{ ...def('place'), kind: 'memory', needs: [] }]);
    expect(ids(missionBoard(input({}, 1), graph).requests)).toEqual(['place']);
  });

  test('memory cards are requests, in graph order, three at most (stage 5)', () => {
    const flags = { ...before('rescue', 3), 'ask.rook': 4, 'ask.mara': 4, 'ask.ivo': 4, 'ask.cass': 4 };
    const v = missionBoard(input(flags, 5));
    expect(ids(v.requests)).toEqual(['memrook', 'memmara', 'memivo']);
    expect(v.requests[0]).toMatchObject({ kind: 'memory', who: 'Rook', reward: "Rook can keep the peace when the base can't agree." });
  });

  test("stage 7: with the trial passed and ending 9 in the book, the false name leads the requests", () => {
    const v = missionBoard(input({ 'm.test': 6 }, 20, { book: { 9: { firstDay: 8, times: 1 } } }));
    expect(v.requests[0]?.id).toBe('falsename');
    expect(v.requests[0]).toMatchObject({ kind: 'request', stars: 4, reward: "The box's real password", at: null });
    expect(missionBoard(input({ 'm.test': 6 }, 20)).requests.map((c) => c.id)).not.toContain('falsename');
  });

  test('hidden missions are never on the board, done or not', () => {
    const hidden = new Set<string>(MISSIONS.filter((m) => m.kind === 'hidden').map((m) => m.id));
    const flags = { ...W5, ...done(5, 'allnight', 'quickfeet') };
    for (const day of [1, 5, 6, 20]) {
      const v = missionBoard(input(flags, day));
      for (const c of [...v.warnings, ...(v.main ? [v.main] : []), ...v.requests, ...v.more]) {
        expect(hidden.has(c.id), `${c.id} on day ${day}`).toBe(false);
      }
    }
  });
});

describe('the pin', () => {
  test('a pin on an open mission holds, and pinnedCard gives its card', () => {
    const v = missionBoard(input(W5, 6, { pin: 'code' }));
    expect(v.pinned).toBe('code');
    expect(pinnedCard(v)).toEqual(missionCard(def('code')));
  });

  test('a pin on a done scene, a locked or a hidden mission falls back to the main card', () => {
    for (const pin of ['trailer', 'end', 'allnight'] as const) {
      const v = missionBoard(input(W5, 6, { pin }));
      expect(v.pinned, pin).toBe('ready');
      expect(pinnedCard(v)?.id, pin).toBe('ready');
    }
  });

  test('no pin is the main card; no main and no pin is null', () => {
    expect(missionBoard(input(W5, 6)).pinned).toBe('ready');
    const none: MissionBoardView = missionBoard(input({}, 1, { warnings: [REST] }), missionGraph([]));
    expect(none.pinned).toBeNull();
    expect(pinnedCard(none)).toBeNull();
  });
});

describe('a request past the third (SP-1; spec 9.6 caps the cards, not the missions)', () => {
  const NINE: BoardInput['book'] = { 9: { firstDay: 8, times: 1 } };
  /** Ending 9 in the book, Lio's and Hollis's memories given back on day 9, and Rook's and Mara's cards carried. */
  const FIVE: Flags = {
    ...before('rescue', 3), 'ask.rook': 5, 'ask.mara': 5, 'ask.lio': 5, 'ask.hollis': 5, ...done(9, 'memlio', 'memhollis'),
  };

  test('five open requests: the board keeps three cards, and the old camp and the truck go to more', () => {
    const v = missionBoard(input(FIVE, 10, { book: NINE }));
    expect(ids(v.requests)).toEqual(['falsename', 'memrook', 'memmara']);
    expect(v.main?.id).toBe('rescue');
    expect(ids(v.more)).toEqual(['oldcamp', 'truck']);
    expect(v.more[1]).toEqual(missionCard(def('truck')));
    // Every open mission that is not a scene is on a card or in more, once.
    const shown = [...(v.main ? [v.main] : []), ...v.requests, ...v.more];
    expect(ids(shown).sort()).toEqual(openMissions(FIVE, 10, NINE).filter((id) => !def(id).scene).sort());
  });

  test('a pin on the truck holds, and pinnedCard gives its card', () => {
    const v = missionBoard(input(FIVE, 10, { book: NINE, pin: 'truck' }));
    expect(v.pinned).toBe('truck');
    expect(pinnedCard(v)).toEqual(missionCard(def('truck')));
    expect(missionBoard(input(FIVE, 10, { book: NINE, pin: 'oldcamp' })).pinned).toBe('oldcamp');
  });

  test('the Missions tab lists them after the main missions left off, and carries the pin', () => {
    // Day 6 with the whisperers done: ready is the main card, and code is the main mission left off.
    const flags: Flags = { ...W5, 'ask.rook': 5, 'ask.mara': 5, 'ask.lio': 5, 'ask.hollis': 5, ...done(5, 'memlio', 'memhollis') };
    const tab = missionsTab(missionBoard(input(flags, 6, { book: NINE, pin: 'truck' })), flags);
    expect(ids(tab.cards)).toEqual(['ready', 'falsename', 'memrook', 'memmara']);
    expect(ids(tab.more)).toEqual(['code', 'oldcamp', 'truck']);
    expect(tab.pinned).toBe('truck');
  });

  test('a third memory card pushed off by the false name keeps its pin', () => {
    const three: Flags = { ...before('rescue', 3), 'ask.rook': 5, 'ask.mara': 5, 'ask.ivo': 5 };
    expect(ids(missionBoard(input(three, 6, { pin: 'memivo' })).requests)).toEqual(['memrook', 'memmara', 'memivo']);
    const v = missionBoard(input(three, 6, { book: NINE, pin: 'memivo' }));
    expect(ids(v.requests)).toEqual(['falsename', 'memrook', 'memmara']);
    expect(ids(v.more)).toEqual(['memivo']);
    expect(v.pinned).toBe('memivo');
  });
});

describe('missionsTab', () => {
  test('cards are warnings, then main, then requests; more is the board\'s', () => {
    const v = missionBoard(input(W5, 6, { warnings: [REST, MEND] }));
    const tab = missionsTab(v, W5);
    expect(ids(tab.cards)).toEqual(['rest', 'mend', 'ready']);
    expect(tab.more).toBe(v.more);
    expect(tab.pinned).toBe('ready');
  });

  test('done rows: the title, with the outcome when there is one; scenes left out', () => {
    const flags = { ...before('rescue', 3), ...done(9, 'rescue'), 'm.rescue.hurt': 9 };
    const tab = missionsTab(missionBoard(input(flags, 10)), flags);
    expect(tab.done).toContainEqual({ id: 'rescue', line: 'Late from the maze: hurt' });
    expect(tab.done).toContainEqual({ id: 'arrival', line: 'Settle in' });
    expect(ids(tab.done)).toEqual(['arrival', 'place', 'test', 'firstrun', 'rescue']);
    expect(ids(tab.done)).not.toContain('trailer');
    expect(ids(tab.done)).not.toContain('night1');
  });

  test('hidden rows: none until one is done, then all five in graph order', () => {
    expect(missionsTab(missionBoard(input(W5, 6)), W5).hidden).toEqual([]);
    const flags = { ...W5, ...done(5, 'allnight') };
    const tab = missionsTab(missionBoard(input(flags, 6)), flags);
    expect(tab.hidden).toEqual([
      { id: 'allnight', title: 'Out all night', text: OBJECTIVES.allnight, done: true },
      { id: 'unseen', title: '???', text: def('unseen').hint, done: false },
      { id: 'quickfeet', title: '???', text: def('quickfeet').hint, done: false },
      { id: 'earlyout', title: '???', text: def('earlyout').hint, done: false },
      { id: 'everyname', title: '???', text: 'Everyone here lost something out there.', done: false },
    ]);
    expect(ids(tab.done)).not.toContain('allnight');
  });

  test('EMPTY_TAB is empty', () => {
    expect(EMPTY_TAB).toEqual({ cards: [], more: [], done: [], hidden: [], pinned: null });
  });
});

describe('pin text', () => {
  test('stars and the pin line', () => {
    expect(starsText(3)).toBe('★★★');
    expect(starsText(0)).toBe('');
    expect(pinLine(missionCard(def('rescue')))).toBe('★★★ Late from the maze');
  });
});

describe('pinTarget', () => {
  const ready = missionCard(def('ready'));
  const shelter = BASE_PROPS.find((p) => p.id === 'shelter')!;

  test('the story\'s target for this mission wins', () => {
    expect(pinTarget(ready, { x: 3, z: -4, label: 'Ewan', mission: 'ready' })).toEqual({ x: 3, z: -4, label: 'Ewan' });
  });

  test('else the card\'s base prop, labelled with its where', () => {
    const night1 = missionCard(def('night1'));
    expect(pinTarget(night1, { x: 3, z: -4, label: 'Ewan', mission: 'ready' }))
      .toEqual({ x: shelter.x, z: shelter.z, label: 'The shelter' });
    expect(pinTarget(night1, null)).toEqual({ x: shelter.x, z: shelter.z, label: 'The shelter' });
  });

  test('else null', () => {
    expect(pinTarget(missionCard(def('rescue')), undefined)).toBeNull();
    expect(pinTarget(null, { x: 3, z: -4, label: 'Ewan', mission: 'ready' })).toBeNull();
  });
});

describe('never waiting on the calendar (Review Focus 3)', () => {
  for (const outcome of ['home', 'hurt'] as const) {
    test(`on the fast walk the board has a main card every morning from day 2 to 8 (rescue ${outcome})`, () => {
      const st = newPeople();
      const flags = st.story.flags;
      for (let day = 1; day <= 20; day++) {
        if (day >= 2 && day <= 8) expect(missionBoard(input(flags, day)).main, `day ${day}`).not.toBeNull();
        for (let open = openMissions(flags, day); open.length > 0; open = openMissions(flags, day)) {
          for (const id of open) expect(completeMission(st, id, day, id === 'rescue' ? outcome : id === 'whisper' ? 'trust' : undefined), id).toBe(true);
        }
      }
      expect(flags[mission('end')]).toBe(8); // the box opens the morning after the exit, the council the morning after it
    });
  }
});

import { expect, test } from 'vitest';
import { mission, outcomeFlag } from '../../src/story/ids';
import { EMPTY_TAB, missionBoard, missionsTab, type MissionCard, type MissionsTabView } from '../../src/story/missionBoard';
import { GRAPH } from '../../src/story/missions';
import { lockedTabs, nextTab, scriptHint } from '../../src/ui/journal';
import { SCROLL_HINT } from '../../src/ui/endingsTab';
import { MISSIONS_KEYS, markableIds, missionsHtml, overheardHtml } from '../../src/ui/missionsTab';

test('the journal mirrors the test even when there are no story missions', () => {
  const html = missionsHtml(EMPTY_TAB, null, { day: 1, lines: [
    { id: 'todo.1.a', text: 'Talk <once>', done: true, ticked: false },
    { id: 'todo.1.b', text: 'Return', done: false, ticked: false, progress: '2:10' },
  ] });
  expect(html).toContain('TODO · day 1');
  expect(html).toContain('Talk &lt;once&gt;');
  expect(html).toContain('Done');
  expect(html).toContain('2:10');
  expect(html).not.toContain('Nothing to do yet');
});

test('six pages lead to the terminal and the printed page leads to the sealed zone', () => {
  expect(scriptHint(5, false)).not.toContain('panel');
  expect(scriptHint(6, false)).toContain('terminal');
  expect(scriptHint(6, true)).toContain('sealed zone');
});

const card = (id: string, over: Partial<MissionCard> = {}): MissionCard => ({
  id, kind: 'main', stars: 2, title: `Title ${id}`, what: `What ${id}`, where: `Where ${id}`, when: null, who: null, reward: null, at: null,
  ...over,
});

const warning = card('rest', { kind: 'warning', stars: 0, title: 'Rest', what: 'Sleep in the base.', where: 'The base' });

/** A tab of a warning, two mission cards (code pinned), one left off, a done row and the hidden missions. */
const VIEW: MissionsTabView = {
  cards: [warning, card('code', { stars: 3 }), card('ready', { who: 'Juno', reward: 'Trust' })],
  more: [card('whisper')],
  done: [{ id: 'rescue', line: 'Late from the maze: hurt' }],
  hidden: [{ id: 'allnight', title: 'Out all night', text: 'Stay out.', done: true }, { id: 'quickfeet', title: '???', text: 'Be quick.', done: false }],
  pinned: 'code',
};

test('the Missions tab lists the cards, then the ones left off, then Done, then Hidden missions', () => {
  const html = missionsHtml(VIEW);
  const at = (s: string): number => {
    const i = html.indexOf(s);
    expect(i, s).toBeGreaterThan(-1);
    return i;
  };
  const order = ['Rest', 'Title code', 'Title ready', 'Title whisper', '>Done<', 'Late from the maze: hurt', '>Hidden missions<', 'Out all night', '???'];
  const places = order.map(at);
  expect(places).toEqual([...places].sort((a, b) => a - b));
  // Each card shows its stars, title, what and where; who and reward when it has them.
  expect(html).toContain('★★★</span> Title code');
  expect(html).toContain('★★</span> Title ready');
  for (const id of ['code', 'ready', 'whisper']) for (const s of [`What ${id}`, `Where ${id}`]) expect(html).toContain(s);
  expect(html).toContain('Juno');
  expect(html).toContain('Trust');
  // An unknown hidden mission shows ??? and its hint.
  expect(html).toMatch(/\?\?\?<\/div><div class="journal-mission-objective">Be quick\./);
});

test('every mission card but the pinned one has a Pin button; the pinned one reads Pinned, and a warning has neither', () => {
  const html = missionsHtml(VIEW);
  expect(html).toContain('<button type="button" class="journal-pin" data-pin="ready">Pin</button>');
  expect(html).toContain('<button type="button" class="journal-pin" data-pin="whisper">Pin</button>');
  expect(html).not.toContain('data-pin="code"');
  expect(html).not.toContain('data-pin="rest"');
  expect(html.match(/data-pin=/g)).toHaveLength(2);
  expect(html.match(/>Pinned</g)).toHaveLength(1);
  // The Pinned mark sits on code's card, before ready's.
  expect(html.indexOf('>Pinned<')).toBeGreaterThan(html.indexOf('Title code'));
  expect(html.indexOf('>Pinned<')).toBeLessThan(html.indexOf('Title ready'));
});

test('the tab names its keys over the cards, marks the one card asked for, and holds the Scroll for more line (UI-2)', () => {
  // The cards a mark can stand on: every open card but a warning, in the order the tab lists them.
  expect(markableIds(VIEW)).toEqual(['code', 'ready', 'whisper']);
  expect(markableIds(EMPTY_TAB)).toEqual([]);
  const top = `<div class="journal-missions-top"><span class="journal-missions-keys">${MISSIONS_KEYS}</span>` +
    `<span class="journal-missions-more">${SCROLL_HINT}</span></div>`;
  expect(MISSIONS_KEYS).toBe('Wheel or ↑ ↓  next card  ·  T  pin it'); // the arrows for a player with no wheel (NF-10)
  const html = missionsHtml(VIEW, 'ready');
  expect(html.startsWith(top)).toBe(true);
  // One card carries the mark, and it is ready's: the pinned card and the warning are as they were.
  const cards = html.split('<div class="journal-mission ').slice(1);
  expect(cards.filter((c) => /^[^"]*\bcurrent\b/.test(c))).toHaveLength(1);
  expect(cards.find((c) => /^[^"]*\bcurrent\b/.test(c))).toContain('Title ready');
  expect(html).toContain('<div class="journal-mission open pinned">'); // code, pinned and not marked
  expect(missionsHtml(VIEW, 'code')).toContain('<div class="journal-mission open pinned current">');
  // No mark asked for (touch mode), a warning or a card that is not there: none is marked.
  for (const none of [missionsHtml(VIEW), missionsHtml(VIEW, null), missionsHtml(VIEW, 'rest'), missionsHtml(VIEW, 'nope')]) {
    expect(none).not.toMatch(/\bcurrent\b/);
    expect(none.startsWith(top)).toBe(true);
  }
  // With no card to pin there are no keys to name, and the Scroll for more line is still there for a long Done list.
  const done = missionsHtml({ ...EMPTY_TAB, done: [{ id: 'arrival', line: 'Settle in' }] });
  expect(done.startsWith(`<div class="journal-missions-top"><span class="journal-missions-more">${SCROLL_HINT}</span></div>`)).toBe(true);
  expect(done).not.toContain('journal-missions-keys');
});

test('the tab built from the graph shows a done rescue with its outcome', () => {
  const flags: Record<string, number> = {};
  for (const id of ['trailer', 'arrival', 'night1', 'place', 'test', 'firstrun', 'rescue'] as const) flags[mission(id)] = 3;
  flags[outcomeFlag('rescue', 'hurt')] = 6;
  const view = missionsTab(missionBoard({ flags, day: 7, book: {}, warnings: [], pin: null, today: null, tonight: null }), flags, GRAPH);
  const html = missionsHtml(view);
  expect(html).toContain('<s>Late from the maze: hurt</s>');
  expect(html).toContain('<s>Settle in</s>');
  expect(html).toContain('data-pin=');
});

test('an open request past the board\'s three is listed with its Pin button, and reads Pinned once pinned (SP-1)', () => {
  // Lio's and Hollis's memories back, Rook's, Mara's and Ivo's asked for: five requests open on day 10. (Ending 9's false
  // name was one of them; it is retired, beta stage 01, so Ivo's card stands in.)
  const flags: Record<string, number> = { 'ask.rook': 5, 'ask.mara': 5, 'ask.ivo': 5, 'ask.lio': 5, 'ask.hollis': 5 };
  for (const id of ['trailer', 'arrival', 'night1', 'place', 'test', 'firstrun'] as const) flags[mission(id)] = 3;
  for (const id of ['memlio', 'memhollis'] as const) flags[mission(id)] = 9;
  const book = { idle: { firstDay: 8, times: 1 } };
  const tab = (pin: 'truck' | null): string =>
    missionsHtml(missionsTab(missionBoard({ flags, day: 10, book, warnings: [], pin, today: null, tonight: null }), flags, GRAPH));
  const html = tab(null);
  for (const title of ['Hollis: the old camp', 'Lio: the old truck']) expect(html, title).toContain(title);
  expect(html).toContain('<button type="button" class="journal-pin" data-pin="oldcamp">Pin</button>');
  expect(html).toContain('<button type="button" class="journal-pin" data-pin="truck">Pin</button>');
  // The truck's card says where and by when, who asks and the reward.
  expect(html).toContain('Zone E · the dead tree; zone C · the collapsed arch · By day');
  expect(html).toContain('Lio · Reward: Lio drives the truck');
  const pinned = tab('truck');
  expect(pinned).not.toContain('data-pin="truck"');
  expect(pinned.indexOf('>Pinned<')).toBeGreaterThan(pinned.indexOf('Lio: the old truck'));
});

test("in the tab a mission with no time limit reads Any time after its place (SP-11)", () => {
  const flags: Record<string, number> = { 'ask.rook': 5 };
  for (const id of ['trailer', 'arrival', 'night1', 'place', 'test', 'firstrun', 'rescue', 'whisper'] as const) flags[mission(id)] = 4;
  const html = missionsHtml(missionsTab(missionBoard({ flags, day: 6, book: {}, warnings: [], pin: null, today: null, tonight: null }), flags, GRAPH));
  expect(html).toContain('<div class="journal-mission-where">Ewan, at the workshop · Any time</div>'); // ready, the main card
  expect(html).toContain('<div class="journal-mission-where">Pinned to walls in the maze · Any time</div>'); // code, left off the board
  expect(html).toMatch(/<div class="journal-mission-where">Zone [A-F] · the [^<]+ · Any time<\/div>/); // Rook's memory
  // Every open card's place line ends with a when.
  const places = html.split('<div class="journal-missions-head">')[0].match(/<div class="journal-mission-where">[^<]*<\/div>/g) ?? [];
  expect(places).toHaveLength(3);
  for (const p of places) expect(p).toMatch(/ · [^·<]+<\/div>$/);
});

test('the Missions tab says so when there is nothing to do', () => {
  expect(missionsHtml(EMPTY_TAB)).toContain('journal-empty');
  expect(missionsHtml(EMPTY_TAB)).not.toContain('Done');
  // Nothing open but something done: the line, then the Done list.
  const html = missionsHtml({ ...EMPTY_TAB, done: [{ id: 'arrival', line: 'Settle in' }] });
  expect(html.indexOf('journal-empty')).toBeLessThan(html.indexOf('Settle in'));
});

test('Overheard shows only once a fragment is heard', () => {
  expect(overheardHtml([])).toBe('');
  const html = overheardHtml(['"...not the east door."', '"...six, they said."']);
  expect(html).toContain('Overheard');
  expect(html.indexOf('not the east door')).toBeLessThan(html.indexOf('six, they said'));
  expect(overheardHtml(['<i>'])).toContain('&lt;i&gt;');
});

test('Q goes from People to Missions to the Log to Endings, and from Endings round to the first open tab', () => {
  const open = lockedTabs(1);
  expect(nextTab('people', open)).toBe('missions');
  expect(nextTab('missions', open)).toBe('log');
  expect(nextTab('log', open)).toBe('endings');
  expect(nextTab('endings', open)).toBe('map');
  // Before the map the first open tab is Pages; Missions is never locked.
  const locked = lockedTabs(0);
  expect(locked.has('missions')).toBe(false);
  expect(nextTab('people', locked)).toBe('missions');
  expect(nextTab('missions', locked)).toBe('log');
  expect(nextTab('endings', locked)).toBe('pages');
});

test('a hostile title, what, where, who, reward, done line, hint or overheard line comes out escaped', () => {
  const evil = '<img src=x onerror=alert(1)> & co';
  const view: MissionsTabView = {
    cards: [card('code', { title: evil, what: evil, where: evil, when: evil, who: evil, reward: evil })],
    more: [],
    done: [{ id: 'rescue', line: evil }],
    hidden: [{ id: 'quickfeet', title: evil, text: evil, done: false }],
    pinned: null,
  };
  const html = missionsHtml(view);
  expect(html).not.toContain('<img');
  expect(html.split('&lt;img src=x onerror=alert(1)&gt; &amp; co').length - 1).toBe(9);
  expect(overheardHtml([evil])).not.toContain('<img');
  expect(overheardHtml([evil])).toContain('&lt;img src=x onerror=alert(1)&gt; &amp; co');
});

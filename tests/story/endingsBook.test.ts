import { expect, test } from 'vitest';
import type { EndingsBook } from '../../src/story/book';
import { ENDING_IDS, endingLinks } from '../../src/story/endings';
import { MAP_SPOTS, MAP_VIEW, bookPages, gamesPage, labelLines, mapWeb, namePlates, pageIndex } from '../../src/story/endingsBook';

// Beta stage 13: the endings book's pages as data (§17.11): the map page's link web (§12.6), the pages of the endings
// found, the names book, the abandoned games and the secret page.

const at = (firstDay = 1) => ({ firstDay, times: 1 });

test('pages: the map, each found ending in the table\'s order, the names; abandoned games after Keep Them Company; the secret page after A Week Late', () => {
  expect(bookPages({})).toEqual([{ kind: 'map' }, { kind: 'names' }]);
  const book: EndingsBook = { stay: at(), crash: at(), late: at(8), idle: at() };
  expect(bookPages(book)).toEqual([
    { kind: 'map' }, { kind: 'ending', id: 'crash' }, { kind: 'ending', id: 'stay' }, { kind: 'ending', id: 'idle' },
    { kind: 'names' }, { kind: 'games' }, { kind: 'secret' },
  ]);
  const pages = bookPages(book);
  expect(pageIndex(pages, { kind: 'ending', id: 'stay' })).toBe(2);
  expect(pageIndex(pages, { kind: 'games' })).toBe(5);
  expect(pageIndex(pages, { kind: 'ending', id: 'swap' })).toBe(-1);
});

test('the web\'s spots: inside the frame, apart from each other, and every link runs left to right into Everyone at the right end', () => {
  const spots = Object.entries(MAP_SPOTS);
  expect(spots.map(([id]) => id).sort()).toEqual([...ENDING_IDS].sort());
  for (const [id, p] of spots) {
    expect(p.x, id).toBeGreaterThanOrEqual(40);
    expect(p.x, id).toBeLessThanOrEqual(MAP_VIEW.w - 40);
    expect(p.y, id).toBeGreaterThanOrEqual(30);
    expect(p.y, id).toBeLessThanOrEqual(MAP_VIEW.h - 30);
  }
  for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) {
    const [a, p] = spots[i], [b, q] = spots[j];
    expect(Math.hypot(p.x - q.x, p.y - q.y), `${a}–${b}`).toBeGreaterThanOrEqual(60);
  }
  for (const [from, to] of endingLinks()) expect(MAP_SPOTS[to].x, `${from}→${to}`).toBeGreaterThan(MAP_SPOTS[from].x);
  for (const id of ENDING_IDS) if (id !== 'all') expect(MAP_SPOTS.all.x, id).toBeGreaterThan(MAP_SPOTS[id].x);
});

test('an empty book: twenty ??? nodes and no link at all', () => {
  const web = mapWeb({});
  expect(web.nodes).toHaveLength(20);
  expect(web.nodes.every((n) => !n.found && n.label.join() === '???')).toBe(true);
  expect(web.links).toEqual([]);
  expect(web.nodes.filter((n) => n.end).map((n) => n.id)).toEqual(['all']);
});

test('found endings are lit with their names; a link shows lit between two found, dashed from a found one, and not at all from an unfound one', () => {
  const web = mapWeb({ crash: at(), nowall: at(), white: at() });
  const node = (id: string) => web.nodes.find((n) => n.id === id)!;
  expect(node('crash')).toMatchObject({ found: true, group: 'up', label: ['Not', 'Responding'] });
  expect(node('nowall')).toMatchObject({ found: true, label: ['No Walls'] });
  expect(node('out')).toMatchObject({ found: false, label: ['???'] });
  expect(web.links).toEqual([
    { from: 'nowall', to: 'out', state: 'hint' },
    { from: 'crash', to: 'nowall', state: 'lit' },
    { from: 'white', to: 'write', state: 'hint' },
  ]);
  // Every ending found: the nineteen links, all lit.
  const all = mapWeb(Object.fromEntries(ENDING_IDS.map((id) => [id, at()])));
  expect(all.links).toHaveLength(19);
  expect(all.links.every((l) => l.state === 'lit')).toBe(true);
});

test('labels: short names on one line, long ones broken at the space nearest the middle', () => {
  expect(labelLines('Sunset')).toEqual(['Sunset']);
  expect(labelLines('Keep Them Company')).toEqual(['Keep Them', 'Company']);
  expect(labelLines('The First Game')).toEqual(['The First', 'Game']);
  expect(labelLines('Co-Developer')).toEqual(['Co-Developer']);
});

test('the names book: the ten plates, learned names written in, a deleted one a blank cell even when learned', () => {
  const none = namePlates([]);
  expect(none.map((p) => p.plate)).toEqual(['NPC_01', 'NPC_02', 'NPC_03', 'NPC_04', 'NPC_05', 'NPC_06', 'NPC_07', 'NPC_08', 'NPC_09', 'NPC_10']);
  expect(none.every((p) => p.name === null && !p.deleted)).toBe(true);
  const some = namePlates(['juno', 'remy', 'fen'], ['fen']);
  expect(some[3]).toEqual({ owner: 'juno', plate: 'NPC_04', name: 'Juno', deleted: false });
  expect(some[9]).toEqual({ owner: 'you', plate: 'NPC_10', name: 'Remy', deleted: false });
  expect(some[6]).toEqual({ owner: 'fen', plate: 'NPC_07', name: null, deleted: true });
  expect(some[0].name).toBeNull();
});

test('the abandoned games: five names with their years and an empty slot, which The First Game fills with MAZE!!', () => {
  const rows = gamesPage({ stay: at() });
  expect(rows.map((r) => r.name)).toEqual(['Jump Bun', 'Night Rally', 'Pocket Pal', 'Last Signal', 'untitled_project_5', null]);
  expect(rows[0].modified).toBe('last modified 2014');
  expect(rows[5]).toEqual({ name: null, modified: null });
  expect(gamesPage({ stay: at(), first: at() })[5]).toEqual({ name: 'MAZE!!', modified: 'last modified 2009' });
});

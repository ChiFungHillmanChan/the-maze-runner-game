import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { YARD_CENTRE } from '../../src/core/grid';
import { bfsDistances } from '../../src/core/pathfind';
import { compassWord, placePages } from '../../src/core/pages';
import { isPermanentWall } from '../../src/core/placements';
import { inSealed } from '../../src/core/sealed';
import { nearestLandmark, sectorOfCell, SECTORS } from '../../src/core/sectors';
import { wallsAt } from '../../src/core/timeline';
import { createWorld, type World } from '../../src/core/world';
import { CAST } from '../../src/people/cast';
import { stopsFor } from '../../src/people/routine';
import { ENDINGS } from '../../src/story/endings';
import { TABS, TAB_NAMES } from '../../src/ui/journal';

const W7 = createWorld(7);
const hints = W7.pages.map((p) => p.hint);
const SEEDS = Array.from({ length: 10 }, (_, i) => i + 1);
const WORLDS = Array.from({ length: 30 }, (_, i) => createWorld(i + 1));

/** The words page hints use for a spot: zone, where it lies, and where it is from that zone's nearest landmark. */
const spotOf = (w: World, c: number) => {
  const s = SECTORS[sectorOfCell(c)];
  const near = nearestLandmark(w, c);
  const way = compassWord(near.cell, c);
  return `zone ${s.letter} (${s.name}), ${s.place}, ${way === 'right by' ? way : `${way} of`} the ${near.name}`;
};

/** Where a cell lies from the sealed door, as a hint says it: "north-east of" or "right by", before "the sealed door". */
const fromDoor = (w: World, c: number) => {
  const way = compassWord(w.base.sealed.inside, c);
  return way === 'right by' ? way : `${way} of`;
};

test('pages 1-2 are held, 3-4 in vaults, 5-6 in the sealed zone (seeds 1..10)', () => {
  for (const seed of SEEDS) {
    const w = createWorld(seed);
    expect(w.pages.map((p) => p.page)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(w.pages.map((p) => p.held)).toEqual([true, true, false, false, false, false]);
    for (const p of w.pages.slice(0, 2)) expect(p.cell).toBe(-1);
    expect(w.pages.slice(0, 2).map((p) => p.vault)).toEqual([-1, -1]);
    expect(w.pages[2].cell).toBe(w.vaults[0].cell);
    expect(w.pages[3].cell).toBe(w.vaults[0].cell); // both in the first vault (beta spec §3, S14), each on its own wall
    expect(w.pages[3].side).not.toBe(w.pages[2].side);
    expect(w.pages.slice(2, 4).map((p) => p.vault)).toEqual([0, 0]);
    for (const p of w.pages.slice(4)) {
      expect(inSealed(w.base.sealed, p.cell)).toBe(true);
      expect(p.vault).toBe(-1);
    }
    expect(w.pages[4].cell).not.toBe(w.pages[5].cell);
    for (const p of w.pages.slice(2)) {
      expect(isPermanentWall(w, p.cell, p.side)).toBe(true);
      expect(w.hideSpots.some((h) => h.cell === p.cell && h.side === p.side)).toBe(false);
      expect(p.cell === w.exit.cell && p.side === w.exit.side).toBe(false);
    }
  }
});

test('pages 5-6 lie in the sealed zone and are reachable once it opens, seeds 1..10', () => {
  const noon: TimePoint = { day: 3, phase: 'day', t: CONFIG.DAY / 2 };
  for (const seed of SEEDS) {
    const w = createWorld(seed);
    const shut = bfsDistances(wallsAt(w, noon, { coreDoorOpen: false }), [YARD_CENTRE]);
    const open = bfsDistances(wallsAt(w, noon, { coreDoorOpen: true }), [YARD_CENTRE]);
    for (const p of w.pages.slice(4)) {
      expect(inSealed(w.base.sealed, p.cell)).toBe(true);
      expect(shut[p.cell], `seed ${seed} page ${p.page} is behind the shut door`).toBe(-1);
      expect(open[p.cell], `seed ${seed} page ${p.page} is reachable once it opens`).toBeGreaterThan(0);
    }
  }
});

test('every hint but the last points to the next page', () => {
  const [a, b, c, d, e] = hints;
  const w = W7;
  expect(a).toMatch(/other half/);
  expect(b).toContain(spotOf(w, w.vaults[0].cell)); // page 3 lies in the first vault
  expect(c).toMatch(/another wall of this dead end/); // page 4 on another wall of the same vault
  expect(d).toContain(spotOf(w, w.base.sealed.outside)); // page 5 beyond the sealed door
  expect(d).toContain(`${fromDoor(w, w.pages[4].cell)} the sealed door`);
  expect(e).toContain(`${fromDoor(w, w.pages[5].cell)} the sealed door`); // page 6
  for (const world of WORLDS) {
    const hs = world.pages.map((p) => p.hint);
    expect(hs[0]).toMatch(/other half/);
    expect(hs[1]).toContain(spotOf(world, world.vaults[0].cell));
    expect(hs[2]).toMatch(/another wall of this dead end/);
    expect(hs[3]).toContain(spotOf(world, world.base.sealed.outside));
    expect(hs[3]).toContain(`${fromDoor(world, world.pages[4].cell)} the sealed door`);
    expect(hs[4]).toContain(`${fromDoor(world, world.pages[5].cell)} the sealed door`);
  }
});

test('the held pages send the player to the meetings at the hour they are held, the middle of the day, and name no one', () => {
  // The whisperers' routine: every meeting starts in the middle of the day and is over well before dusk (seeds 1..10).
  const whisperers = CAST.filter((d) => d.whisperer);
  expect(whisperers.length).toBeGreaterThan(0);
  for (const seed of SEEDS) for (let day = 2; day <= 40; day += 3) for (const d of whisperers) {
    const stops = stopsFor(d, day, seed);
    stops.forEach((s, i) => {
      if (s.activity !== 'meet') return;
      expect(s.from, `${d.id} on day ${day}`).toBeGreaterThan(CONFIG.DAY / 4);
      expect(s.from, `${d.id} on day ${day}`).toBeLessThan((3 * CONFIG.DAY) / 4);
      expect(stops[i + 1]?.from ?? Infinity, `${d.id} on day ${day}`).toBeLessThan(CONFIG.DAY);
    });
  }
  for (const w of WORLDS) {
    // So pages 1 and 2 say the day, never the dark, of the meetings (page 2's vault opens at night, which is another thing).
    const [one, two] = w.pages.map((p) => p.hint);
    expect(one).toMatch(/middle of the day/);
    expect(one).not.toMatch(/dark|night|lamps?|could not/i);
    // Page 2 opens on your coat, not the meeting (stage 6), and still says no dark of its own before the vault.
    const coat = two.slice(0, two.indexOf('passes a sealed dead end'));
    expect(coat).toMatch(/^They found me in a corridor and kept what was in my coat\./);
    expect(coat).not.toMatch(/dark|night|lamps?/i);
    for (const p of w.pages) expect(p.hint).not.toMatch(/\b(Dace|Wren|Lio|Rook|Sol|Pell|Kit|Ivo|Ewan|Bram)\b/);
  }
});

test('page 1 is your own hand, word for word (spec 5.4)', () => {
  expect(createWorld(7).pages[0].hint).toBe('This is my own hand. If you are reading it, you are me, and the maze has eaten the rest. I tore these notes in two on the road in. Whoever holds the other half talks in the middle of the day, quietly, where they think nobody listens. Listen first, then ask.');
});

test('page 2 says the first vault opens every second night, word for word', () => {
  expect(hints[1]).toBe(`They found me in a corridor and kept what was in my coat. The road I came in by passes a sealed dead end in ${spotOf(W7, W7.vaults[0].cell)}. Its door opens every second night, between the second and third waves of the dark, and closes again before dawn. I left a page inside as I went by.`);
});

test('page 4 says you came in past the sealed door, grown over with root that burns, never that anyone came back (seeds 1..30)', () => {
  for (const w of WORLDS) {
    const four = w.pages[3].hint;
    expect(four.startsWith('I came in past the sealed door in zone ')).toBe(true);
    expect(four.split(' the sealed door')).toHaveLength(3);
    expect(four).toMatch(/grey roots burn/i);
    expect(four).not.toMatch(/came back|beyond it/i);
    expect(w.pages[5].hint).toContain('The road in is the road out.');
  }
});

test('no hint keeps the old story: notes kept by others, a page never dared, a door that may never open (seeds 1..30)', () => {
  for (const w of WORLDS) for (const p of w.pages) expect(p.hint).not.toMatch(/notes in two\. The other half is kept|I never dared|if the door ever opens/);
});

test('the public README says of the pages and the doors only what is true, and nothing past Act 1', () => {
  const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
  const bullet = (head: string) => readme.split('\n').find((l) => l.startsWith(`- **${head}`))!;
  // Two of the pages are held by people, not hidden: the README says only that there are six, and what they spell.
  expect(readme).not.toMatch(/hidden in the maze/i);
  expect(readme).toMatch(/six pages/);
  // No page opens the sealed door (pages 5 and 6 lie behind it, and it opens another way), and the way out's place is the
  // story's: the README states no rule for either.
  const sealed = bullet('The sealed zone');
  expect(sealed).toMatch(/No wayfinder has ever been inside/);
  expect(sealed).not.toMatch(/pages?|way out|exit|answers|once you/i);
  const escape = bullet('Escape.');
  expect(escape).toMatch(/six pages/);
  expect(escape).not.toMatch(/sealed|all six pages|with all six|who comes/i);
  expect(readme).not.toMatch(/once you hold all six pages|all six pages/i);
  // Nothing that only a later act shows: overhearing, the Act 3 tools, the final run.
  expect(readme).not.toMatch(/overheard|firebrand|\btrap\b|final run|\bcolumn\b|Husk's core|\bsocket\b|\bcache\b|pinned/i);
});

test('the public README is the game as it is now: eight tabs (the Log since beta stage 03), the endings and their book, the notice, the gun and the truck (SP-10)', () => {
  const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
  // The journal's tabs, all of them, by the names the journal shows.
  const names = TABS.map((t) => TAB_NAMES[t]);
  expect(readme).toContain(`It has eight tabs: ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}.`);
  expect(readme).not.toMatch(/\(Map, Schedule, Pages, Code, People, Missions\)/);
  // What was false: Pell's day, a death with no ending, a run with no end, a slot emptied by any escape.
  expect(readme).not.toMatch(/day 22|You wake at your last dawn save|The days never end|Escaping empties the slot/);
  expect(readme).toMatch(/is a rollback, not an ending: play goes on from this morning's save/); // beta spec §7.1
  expect(readme).not.toMatch(/Auto, High or Low/);
  // What a reader looks for, each under a heading or a bullet of its own.
  for (const head of ['## Missions', '## Endings', '### The endings book', '## Content notice', '## Saving', '## Controls']) {
    expect(readme, head).toContain(`\n${head}\n`);
  }
  for (const bullet of ['The gun.', 'The truck.', 'Breaking things.', 'Memories.', 'The mission board.']) {
    expect(readme, bullet).toContain(`\n- **${bullet}**`);
  }
  expect(readme).toMatch(/twenty endings in five groups: eight normal, four hard, two hidden, five bad and one true ending/);
  expect(ENDINGS.filter((d) => !d.egg).map((d) => d.kind).sort().join()).toBe([...Array(5).fill('bad'), ...Array(4).fill('hard'), ...Array(2).fill('hidden'), ...Array(8).fill('normal'), 'true'].join());
  expect(readme).toMatch(/one book for each browser/);
  expect(readme).toMatch(/Export save writes the book into the file/);
  expect(readme).toMatch(/suicide, which is never shown on screen/);
  // The controls a player meets late: the gun, the box's keypad, the truck, and the touch set while the gun is held.
  const row = (start: string) => readme.split('\n').find((l) => l.startsWith(`| ${start}`));
  expect(row('Mouse, then click')).toMatch(/Fire.*only Fire, Use, Journal and Pause/);
  expect(row('Type the letters, then Enter')).toMatch(/Key it.*five letters/);
  expect(row('W and S, A and D (in the truck)')).toMatch(/Thumb on the left half.*Drive the truck/);
  expect(row('Wheel (on the Endings tab)')).toMatch(/Scroll the endings book/);
  // W-1: beside Lio the truck goes only while you push forward, and he steers by your view; the board says how it closes.
  expect(row('W or S, with the mouse (as Lio drives)')).toMatch(/Both thumbs.*Tell Lio to go, or to back up.*He steers the way you look/);
  expect(readme).not.toMatch(/\| Mouse \(as Lio drives\)/);
  expect(readme).toMatch(/ask him for a ride, then push forward and look where you want to go, and he takes you there/);
  expect(readme).toMatch(/The clock stops while you read it\. E or Esc puts it away, and so does its Close button\./);
  expect(readme).toMatch(/and a table each for the map pen, the exit panel, the truck, the box's keypad and the gun/);
});

test("the public README gives away none of the endings' cards or what their keepsakes teach, or the false name (SP-10)", () => {
  const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
  const sentences = (text: string) => text.split(/(?<=[.!?])\s+/).filter((t) => t.length > 0);
  for (const d of ENDINGS) {
    // A name of two words or more is the ending's own (one-word names like "Everyone" are ordinary words).
    if (d.name.includes(' ')) expect(readme, `${d.id}'s name`).not.toContain(d.name);
    expect(readme, `${d.id}'s card`).not.toContain(d.card);
    for (const line of sentences(d.keepsake?.hint ?? '')) expect(readme, `${d.id}'s hint`).not.toContain(line);
  }
  expect(readme).not.toMatch(/\bLena\b|false name/i);
  // The act the game never shows is not described here either.
  expect(readme).not.toMatch(/sh(?:oo|o)t(?:s|ing)? (?:your|him|her|them)sel(?:f|ves)|kill(?:s|ed|ing)? (?:your|him|her|them)sel(?:f|ves)/i);
});

test('page 3 says page 4 is on another wall of the same vault (beta spec §3, S14), and keeps the groove warning', () => {
  expect(hints[2]).toContain('I left another page in here, on another wall of this dead end. Take both before its door shuts.');
  expect(hints[2]).toMatch(/at night the walls move/i);
  expect(hints[2]).toMatch(/groove/i);
});

test('no hint speaks of a last night, a seventh night or gates that fail (seeds 1..30)', () => {
  for (const w of WORLDS) for (const p of w.pages) expect(p.hint).not.toMatch(/seventh|fail|nights? \d/);
});

test('the vault hints follow the vaults\' periods', () => {
  // Page 2 names the first vault's (pages 3 and 4 lie in it); the second vault holds no page (the door tool, beta spec §3).
  const at = (periods: number[]) => placePages({ ...W7, vaults: W7.vaults.map((v, i) => ({ ...v, period: periods[i] })) }, W7.exit, W7.hideSpots);
  expect(at([1, 4])[1].hint).toContain('Its door opens every night, between');
  expect(at([4, 1])[1].hint).toContain('Its door opens every fourth night, between');
});

test('page 4 names the sealed door by the maze cell outside it, and page 6 ends the chain at the way out (seeds 1..30)', () => {
  for (const w of WORLDS) {
    expect(w.pages[3].hint).toContain(`I came in past the sealed door in ${spotOf(w, w.base.sealed.outside)}.`);
    expect(w.pages[5].hint).toBe(
      `This is where I came in: a great carved door with a dial of six glyphs, set in the outermost wall, ${fromDoor(w, w.exit.cell)} the sealed door. The road in is the road out. All six glyphs, in order. Please get out.`,
    );
  }
});

test("a hint names the zone by letter and name, where it lies, and where the spot is from that zone's nearest landmark (seeds 1..30)", () => {
  for (const w of WORLDS) {
    expect(w.pages[1].hint).toContain(spotOf(w, w.vaults[0].cell)); // page 2: the vault with pages 3 and 4
    expect(w.pages[3].hint).toContain(spotOf(w, w.base.sealed.outside)); // page 4: the sealed door
  }
});

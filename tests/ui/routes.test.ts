import { afterEach, expect, test } from 'vitest';
import type { KV } from '../../src/core/save';
import { REPLAY_KEY, ReplayProfile, replay } from '../../src/game/replay';
import { newRoster } from '../../src/people/roster';
import { newDev } from '../../src/story/devlog';
import { ENDING_IDS } from '../../src/story/ids';
import { routeProgress, type RouteFacts } from '../../src/story/routeProgress';
import { ROUTES, TRACKER } from '../../src/story/script/routes';
import { newStory } from '../../src/story/state';
import { BookPager } from '../../src/ui/bookPager';
import { pinnedClue, trackerHtml } from '../../src/ui/routeTracker';

afterEach(() => replay.load(null));

test('all twenty routes disclose three clues individually and keep the secret and solutions out of the initial list', () => {
  const html = trackerHtml({ sunset: { firstDay: 7, times: 1 } }, 'sunset', false);
  expect(html.match(/data-route="/g)).toHaveLength(20);
  expect(html.match(/class="route-group/g)).toHaveLength(5);
  expect(html).toContain('Climbing · 1/3');
  expect(html).toContain('Sunset');
  expect(html).not.toContain('A Week Late');
  for (const id of ENDING_IDS) {
    const profile = new ReplayProfile();
    const clues = ROUTES[id];
    expect(html).not.toContain(clues[3]);
    const render = () => trackerHtml({}, id, false, undefined, profile);
    for (let level = 1; level <= 3; level++) {
      expect(render()).not.toContain(clues[level]);
      profile.cycle(id);
      expect(render()).toContain(clues[level]);
    }
    profile.cycle(id, true);
    expect(render()).not.toContain(clues[1]);
  }
});

test('keyboard works under pointer lock, pins update the HUD, and map links and won pages remain accessible', () => {
  const pane = { addEventListener() {}, innerHTML: '' } as unknown as HTMLElement;
  const pager = new BookPager(pane, () => false);
  const press = (code: string) => pager.keydown({ code, preventDefault() {} } as KeyboardEvent);
  pager.set({ book: { crash: { firstDay: 1, times: 1 } }, names: [], deleted: [] });
  pager.showTracker();
  press('ArrowDown');
  press('Enter');
  press('KeyT');
  expect(pinnedClue()).toBe(ROUTES.sunset[1]);
  press('Enter');
  expect(pinnedClue()).toBe(ROUTES.sunset[2]);
  press('Backspace');
  expect(pinnedClue()).toBe(ROUTES.sunset[0]);
  press('KeyT');
  expect(pinnedClue()).toBeNull();
  press('KeyV');
  expect(pane.innerHTML).toContain('book-link hint');
  press('ArrowRight');
  expect(pager.page).toEqual({ kind: 'ending', id: 'crash' });
  press('KeyV');
  expect(pane.innerHTML).toContain('route-tracker');
});

test('book preferences survive reload independently of the run, and damaged or blocked storage degrades locally', () => {
  let stored = '{"pin":"late","levels":{"all":8},"scenes":["madeup"],"pages":[0,1,7]}';
  const kv: KV = { getItem: () => stored, setItem: (key, value) => {
    expect(key).toBe(REPLAY_KEY);
    stored = value;
  }, removeItem() {} };
  replay.load(kv);
  expect(replay.pin).toBeNull();
  expect(replay.level('all')).toBe(0);
  expect(replay.pages).toEqual([1]);
  replay.rememberPages([true, true, false, true]);
  replay.watched('liftUp');
  replay.reached(12345, 'ship');
  replay.start({ pin: 'all', quick: true });
  replay.load(kv);
  expect(replay.previous).toBe(12345);
  expect(replay.pages).toEqual([1, 2, 4]);
  expect(replay.pin).toBe('all');
  expect(replay.skip('liftUp')).toBe(true);
  expect(replay.skip('liftDown')).toBe(false);
  replay.start({ pin: null, quick: false });
  expect(replay.skip('liftUp')).toBe(false);
  replay.load({ ...kv, getItem: () => { throw new Error(); }, setItem: () => { throw new Error(); } });
  replay.toggle('write');
  expect(replay.pin).toBe('write');
});

test('eligibility follows dusk streak, the developer’s knowledge, cuts, and the fixed night-six choice', () => {
  const f: RouteFacts = { tp: { day: 2, phase: 'day', t: 10 }, dev: newDev(), story: newStory(),
    flags: {}, roster: newRoster(), pages: [true, true], begun: true };
  expect(routeProgress(f).blocked).toMatchObject({ sunset: TRACKER.missed, idle: TRACKER.again });
  f.dev.log.push({ day: 1, p: 0, kind: 'sunset', place: 'top', subject: '0,0', n: 1, tp: 631 });
  expect(routeProgress(f).blocked.sunset).toBeUndefined();
  expect(routeProgress(f).counts).toMatchObject({ sunset: '1/7', write: '2/7' });
  f.dev.base = 15;
  f.roster.cuts.push({ day: 2, id: 'rook', how: 'rule' });
  f.tp.day = 7;
  f.flags = { 'n6.coop': 6 };
  const { blocked } = routeProgress(f);
  expect(blocked).toMatchObject({ swap: TRACKER.known, all: TRACKER.lost, bin: TRACKER.other, axed: TRACKER.again });
  expect(blocked.coop).toBeUndefined();
});

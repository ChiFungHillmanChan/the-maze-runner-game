import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { F, mission } from '../../src/story/ids';
import { missionRows, type MissionRow } from '../../src/story/missions';
import { lockedTabs, nextTab } from '../../src/ui/journal';
import { missionsHtml, overheardHtml } from '../../src/ui/missionsTab';

const row = (id: MissionRow['id'], title: string, objective: string, done: boolean): MissionRow => ({ id, title, objective, done });

test('the Missions tab lists open missions with their objective before done ones', () => {
  // Handed done rows first: the tab still puts the open one on top.
  const html = missionsHtml([row('arrival', 'Settle in', 'Talk to Rook.', true), row('place', 'Earn your place', 'Work three duties.', false)]);
  expect(html.indexOf('Earn your place')).toBeGreaterThan(-1);
  expect(html.indexOf('Earn your place')).toBeLessThan(html.indexOf('Settle in'));
  expect(html).toContain('Work three duties.');
  // A done mission is struck through, and an open one is not.
  expect(html).toMatch(/mission done[^]*<s>Settle in<\/s>/);
  expect(html).not.toMatch(/<s>Earn your place/);
});

test('the Missions tab shows a mission from the tracker as open with its objective', () => {
  // After a left rescue the forecast waits for Pell: open, with its objective, never blank.
  const day = CONFIG.STORY.windows.rescue;
  const flags: Record<string, number> = {};
  for (const id of ['arrival', 'place', 'test', 'firstrun', 'rescue'] as const) flags[mission(id)] = 1;
  flags[F.left] = day;
  const rows = missionRows(flags, day);
  const forecast = rows.find((r) => r.id === 'forecast')!;
  expect(forecast.done).toBe(false);
  expect(forecast.objective.length).toBeGreaterThan(0);
  expect(missionsHtml(rows)).toContain(forecast.objective);
});

test('the Missions tab escapes what it prints, and says so when there is nothing to do', () => {
  expect(missionsHtml([row('arrival', '<b>x</b>', 'a & b', false)])).toContain('&lt;b&gt;x&lt;/b&gt;');
  expect(missionsHtml([row('arrival', 'x', 'a & b', false)])).toContain('a &amp; b');
  expect(missionsHtml([])).toContain('journal-empty');
});

test('Overheard shows only once a fragment is heard', () => {
  expect(overheardHtml([])).toBe('');
  const html = overheardHtml(['"...not the east door."', '"...six, they said."']);
  expect(html).toContain('Overheard');
  expect(html.indexOf('not the east door')).toBeLessThan(html.indexOf('six, they said'));
  expect(overheardHtml(['<i>'])).toContain('&lt;i&gt;');
});

test('Q goes from People to Missions to Endings, and from Endings round to the first open tab', () => {
  const open = lockedTabs(1);
  expect(nextTab('people', open)).toBe('missions');
  expect(nextTab('missions', open)).toBe('endings');
  expect(nextTab('endings', open)).toBe('map');
  // Before the map the first open tab is Pages; Missions is never locked.
  const locked = lockedTabs(0);
  expect(locked.has('missions')).toBe(false);
  expect(nextTab('people', locked)).toBe('missions');
  expect(nextTab('missions', locked)).toBe('endings');
  expect(nextTab('endings', locked)).toBe('pages');
});

test('a hostile label, objective or overheard line comes out escaped', () => {
  const evil = '<img src=x onerror=alert(1)> & co';
  for (const html of [missionsHtml([row('place', evil, evil, false), row('arrival', evil, evil, true)]), overheardHtml([evil])]) {
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; &amp; co');
  }
});

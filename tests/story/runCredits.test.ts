import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { deathReload, startSave } from '../../src/game/runFlow';
import { credits } from '../../src/story/credits';
import { newDev } from '../../src/story/devlog';
import { ENDINGS } from '../../src/story/endings';
import { runCredits } from '../../src/story/runCredits';

// Beta stage 13: the special credits after every Reinstall ending (§14, S15), written from the run as it ended, and
// carried on the reload to roll before the ending's card.

test('after a Reinstall ending: the credits of the run as it ended; none after a rollback, Back to day 1 or the egg', () => {
  const save = startSave(7, undefined, 4);
  save.story!.name = 'Ada';
  const c = runCredits(save, 'sunset')!;
  expect(c.title).toBe('Test #4');
  expect(c.protagonist.name).toBe('Ada');
  expect(c.developed.names).toEqual(['the dev']);
  expect(c).toEqual(credits({ dev: save.dev ?? newDev(), roster: save.people.roster!, test: 4, name: 'Ada', maraTrust: save.people.trust.mara, pageOneRead: false, coDeveloper: false }));
  for (const e of ENDINGS) {
    const got = runCredits(save, e.id);
    expect(got === null, e.id).toBe(e.egg === true || e.after !== 'reinstall');
  }
});

test('after Co-Developer, the "Developed by" line carries your name too, or Protagonist (unnamed)', () => {
  const save = startSave(7, undefined, 2);
  expect(runCredits(save, 'coop')!.developed.names).toEqual(['the dev', 'Protagonist (unnamed)']);
  save.story!.name = 'Ada';
  expect(runCredits(save, 'coop')!.developed.names).toEqual(['the dev', 'Ada']);
});

test('page 1 read with Mara\'s trust high restores her v0.1 row', () => {
  const save = startSave(7, undefined, 1);
  save.pages[0] = true;
  save.people.trust.mara = 90;
  expect(runCredits(save, 'ship')!.roster.rows.find((r) => r.id === 'mara')).toMatchObject({ kind: 'person', text: expect.stringContaining('v0.1 restored') });
});

test('the reload carries the credits only when there are some, and main reads them from the run before the reinstall', () => {
  const c = runCredits(startSave(1, undefined, 1), 'ship')!;
  expect(deathReload(true, [], false, { id: 'ship', first: true }, c).credits).toBe(c);
  expect(deathReload(true, [], false, { id: 'ship', first: true })).not.toHaveProperty('credits');
  const main = readFileSync(new URL('../../src/main.ts', import.meta.url), 'utf8');
  const at = main.indexOf('onRestart: (after, live, marks, ending) => {');
  const body = main.slice(at, main.indexOf('\n      },', at));
  expect(body).toContain("const roll = after === 'reinstall' ? runCredits(live, id) : null;");
  expect(body.indexOf('runCredits(live, id)')).toBeLessThan(body.indexOf('reinstallSave('));
  expect(body).toContain('deathReload(stored, marks, game?.saveWarned ?? false, ending, roll)');
});

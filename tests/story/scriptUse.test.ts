import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { S9 } from '../../src/story/script/s9';
import { S17 } from '../../src/story/script/s17';

// Beta 15a (review-story, finding 23): the script ids nothing in `src` says. Each S9 person's line and S17 patch line
// is either said by the game (its id quoted outside the script's own files, or built from a known template) or on the
// list below, which says why. A new line nobody says shows up here, and so does a listed one that has come into use.

const SCRIPT_DIR = join('src', 'story', 'script');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return p === SCRIPT_DIR ? [] : sources(p);
    return p.endsWith('.ts') ? [readFileSync(p, 'utf8')] : [];
  });
}

const SRC = sources('src').join('\n');

/** Ids built from a template in `src`: P1's five steps and Tove's four copies. */
const TEMPLATED = [/^patch\.climb\.[1-5]$/, /^tove\.copy\.\w+$/];

const said = (id: string): boolean =>
  TEMPLATED.some((r) => r.test(id)) || [`'${id}'`, `"${id}"`, `\`${id}\``].some((q) => SRC.includes(q));

/** The lines no system says yet, and why (the plan doc's "Left"). */
const UNSAID: Readonly<Record<string, string>> = {
  'mara.lena': 'S9 question line: no talk asks it (people/talk scripts have no beta questions)',
  'pell.todo': 'S9 question line: no talk asks it',
  'hollis.camp': 'S9 question line: no talk asks it',
  'lio.drive': 'S9 question line: no talk asks it',
  'sol.leaves': 'S9 question line: no talk asks it',
};

test('every S9 and S17 line is said somewhere in src, or listed as unsaid with why', () => {
  const ids = [...Object.keys(S9), ...Object.keys(S17)];
  const unsaid = ids.filter((id) => !said(id));
  expect(unsaid.sort()).toEqual(Object.keys(UNSAID).sort());
});

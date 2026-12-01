import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { credits, developedBy } from '../../src/story/credits';
import { newDev } from '../../src/story/devlog';
import { newRoster } from '../../src/people/roster';
import { BOOK_UI } from '../../src/story/script/s18book';

// Beta stage 13: the book's, the room's, the close-up's and the title's strings quote the script (roadmap rule 1), and
// the "Developed by" line's two names after Co-Developer.

const SCRIPT = readFileSync('docs/superpowers/specs/2026-12-01-beta-build-script.md', 'utf8');
/** The script's table row for `id`: its text cell. */
const row = (id: string): string => {
  const m = SCRIPT.match(new RegExp(`^\\| ${id.replace(/\./g, '\\.')} \\| (.+) \\|$`, 'm'));
  if (!m) throw new Error(`no row ${id}`);
  return m[1];
};
const added = (cell: string): RegExp => new RegExp(`^${cell.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(.*added by book\\)$`);

test('S18 and S15: every string the book, the room, the close-up and the title show is the script\'s, added by book', () => {
  expect(row('book.map')).toMatch(added(`\`${BOOK_UI.map}\``));
  expect(row('book.names')).toMatch(added(`\`${BOOK_UI.names}\``));
  expect(row('book.games')).toMatch(added(`\`${BOOK_UI.games}\``));
  expect(row('book.secret')).toMatch(added(`\`${BOOK_UI.secret}\``));
  expect(row('book.page')).toMatch(added(`\`${BOOK_UI.page}\``));
  expect(row('book.turn')).toMatch(added(`\`${BOOK_UI.prev}\` · \`${BOOK_UI.next}\``));
  expect(row('book.keys')).toMatch(added(`\`${BOOK_UI.keys.hint}\` · touch \`${BOOK_UI.keys.touch}\``));
  expect(row('room.look')).toMatch(added(`\`${BOOK_UI.look.prompt}\` · verb \`${BOOK_UI.look.verb}\``));
  expect(row('room.place')).toMatch(added(`\`${BOOK_UI.place.prompt}\` · verb \`${BOOK_UI.place.verb}\``));
  expect(row('room.take')).toMatch(added(`\`${BOOK_UI.take.prompt}\` · verb \`${BOOK_UI.take.verb}\``));
  expect(row('closeup.back')).toMatch(added(`\`${BOOK_UI.back.button}\` · keys \`${BOOK_UI.back.keys}\``));
  expect(row('cr.next')).toMatch(added(`\`${BOOK_UI.creditsNext}\``));
  expect(row('title.v1')).toMatch(added(`\`${BOOK_UI.v1}\``));
  expect(row('title.reinstalled')).toMatch(added(`\`${BOOK_UI.reinstalled}\``));
  expect(row('title.test')).toMatch(added(`\`${BOOK_UI.test}\``));
});

test('developedBy: the dev alone, and after Co-Developer the player as well, by name or as the unnamed protagonist', () => {
  expect(developedBy('Ada', false)).toEqual(['the dev']);
  expect(developedBy('Ada', true)).toEqual(['the dev', 'Ada']);
  expect(developedBy(null, true)).toEqual(['the dev', 'Protagonist (unnamed)']);
  expect(credits({ dev: newDev(), roster: newRoster(), test: 1, name: null, coDeveloper: true }).developed.names).toEqual(['the dev', 'Protagonist (unnamed)']);
});

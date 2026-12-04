import { readFileSync } from 'node:fs';
import { afterEach, expect, test } from 'vitest';
import { logHtml } from '../../src/ui/logTab';
import { deletedNow, scrub, setDeleted } from '../../src/ui/scrub';

// Deleted names on screen (beta stage 10, S18 deleted.name): blank squares wherever a name is shown this run.

afterEach(() => setDeleted([]));

test('nothing is blanked until a name is deleted; then each, as a whole word, one square a letter', () => {
  expect(scrub('Kit and Mara.')).toBe('Kit and Mara.');
  setDeleted(['Kit', 'Mara', 'Lena']);
  expect(deletedNow()).toEqual(['Kit', 'Mara', 'Lena']);
  expect(scrub('Kit and Mara, in the kitchen.')).toBe('□□□ and □□□□, in the kitchen.');
  setDeleted([]);
  expect(scrub('Kit')).toBe('Kit');
});

test("the journal's Log tab: the dev's lines with the name blanked", () => {
  setDeleted(['Kit']);
  expect(logHtml([{ day: 2, time: '12:00', text: 'Kit stayed in the base.', glyph: null }] as never)).toContain('□□□ stayed in the base.');
});

test('every place that shows a name or a line runs it through scrub (one import each, so a later place can follow)', () => {
  const src = (p: string): string => readFileSync(new URL(`../../src/${p}`, import.meta.url), 'utf8');
  const sinks: Record<string, RegExp[]> = {
    'ui/dialogue.ts': [/scrub\(name\)/, /textContent: scrub\(text\)/, /replyLabel\(shown, scrub\(r\.text\)/],
    'ui/cutscene.ts': [/scrub\(line\.who/, /scrub\(line\.text\)/, /scrub\(f\.card\)/],
    'game/devVoice.ts': [/planLine\(scrub\(tr\(line\.text\)\), fills\)/],
    'ui/patchSlip.ts': [/const text = scrub\(/],
    'ui/hud.ts': [/toastEl\.textContent = scrub\(tr\(text\)\)/],
    'ui/nameTags.ts': [/name = scrub\(this\.nameOf\(p\.id\)\)/, /el\.textContent = scrub\(this\.nameOf\(id\)\)/],
    'ui/overlays.ts': [/scrub\(tr\(hint\)\)/],
    'ui/peopleTab.ts': [/const name = scrub\(r\.name\)/, /scrub\(tr\(r\.special\)\)/],
    'ui/logTab.ts': [/esc\(scrub\(r\.text\)\)/],
    'ui/dutyBoard.ts': [/scrub\(tr\(l\.text\)\)\)\);/, /scrub\(n\)/, /scrub\(c\.name\)/, /scrub\(tr\(p\.text\)\)/],
    'ui/bookPages.ts': [/esc\(scrub\(tr\(text\)\)\)/, /esc\(scrub\(p\.name\)\)/], // the endings book's pages (beta 13; was ui/endingsTab)
  };
  for (const [file, marks] of Object.entries(sinks)) {
    const s = src(file);
    expect(s, file).toMatch(/import \{ scrub \} from '(\.\/|\.\.\/ui\/)scrub';/);
    for (const m of marks) expect(s, `${file} ${m}`).toMatch(m);
  }
});

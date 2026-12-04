import { expect, test } from 'vitest';
import { S13 } from '../../src/story/script/s13';
import { consoleLines, TAKE_OVER } from '../../src/ui/devConsole';
import { countText, replyLines } from '../../src/ui/scriptTerminal';

// The terminal's and the console's words (beta stage 07, S13): what each reply prints, line by line, and whose.

test('the terminal: locked counts the pages; a refusal is one line; a rude name is the dev\'s sigh, then written', () => {
  expect(replyLines({ id: 'term.locked', found: 4 }).map((l) => l.text)).toEqual(['SCRIPT TERMINAL', 'Pages found: 4/6', 'Insert all pages to continue.']);
  expect(replyLines({ id: 'term.taken' })).toEqual([{ text: 'Name already in use.', dev: false }]);
  expect(replyLines({ id: 'term.cut' })).toEqual([{ text: 'That name belongs to _cut/.', dev: false }]);
  expect(replyLines({ id: 'term.ok', name: 'Ada', line: '' }).map((l) => l.text)).toEqual(S13['term.ok']);
  const rude = replyLines({ id: 'term.rude', name: 'Ada', line: '' });
  expect(rude[0]).toEqual({ text: S13['term.rude'][0], dev: true });
  expect(rude.slice(1).map((l) => l.text)).toEqual(S13['term.ok']);
  expect(countText(3, 16)).toBe('3/16');
});

test('the console: its lines for each view, Take over kept for the button', () => {
  expect(consoleLines('console.locked')).toEqual(['CONSOLE', 'INPUT: developer (except 03:00–05:00)']);
  expect(consoleLines('console.open')).toEqual(['CONSOLE', 'INPUT: (empty)', '……']);
  expect(TAKE_OVER).toBe('[ TAKE OVER ]');
  expect(consoleLines('console.knows')).toEqual(S13['console.knows']);
});

import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { newDev, type DevSave } from '../../src/story/devlog';
import { consoleView, cutNames, pagesFound, rude, takeOverOffered, terminalReply } from '../../src/story/terminal';

const ALL = [true, true, true, true, true, true, false];
const ctx = { pages: ALL, extra: [] as const };
const night = (day: number, t: number): TimePoint => ({ day, phase: 'night', t });
const THREE_AM = CONFIG.WAVE_TIMES[2];

/** A dev whose log has Humanity `n` (callright pays 2 a Husk) and whether it reached Knows. */
function devAt(n: number): DevSave {
  const d = newDev();
  d.base = n;
  return d;
}

describe('the terminal (§10.3, S13)', () => {
  test('locked without all six pages, counting only the six', () => {
    expect(terminalReply('Ada', 'x', { pages: [true, true, false, true, true, true, true], extra: [] })).toEqual({ id: 'term.locked', found: 5 });
    expect(pagesFound([true, true, true, true, true, true])).toBe(6);
  });

  test('an empty or bad name, one of the ten, and one of _cut/\'s', () => {
    expect(terminalReply('   ', 'x', ctx)).toEqual({ id: 'term.empty' });
    expect(terminalReply('4ever', 'x', ctx)).toEqual({ id: 'term.empty' });
    expect(terminalReply('rook', 'x', ctx)).toEqual({ id: 'term.taken' });
    expect(terminalReply('Tove', 'x', ctx)).toEqual({ id: 'term.taken' });
    expect(terminalReply('Juno', 'x', ctx)).toEqual({ id: 'term.cut' });
    expect(terminalReply('remy', 'x', ctx)).toEqual({ id: 'term.cut' });
    expect(terminalReply('Kit', 'x', { pages: ALL, extra: ['kit'] })).toEqual({ id: 'term.taken' });
    expect(cutNames(['pell']).has('pell')).toBe(true);
  });

  test('a good name and line are written, tidied and cut to 80; a rude one is written with the dev\'s sigh', () => {
    expect(terminalReply('  Ada  Lane ', '  Grew up  by the sea. ', ctx)).toEqual({ id: 'term.ok', name: 'Ada Lane', line: 'Grew up by the sea.' });
    expect((terminalReply('Ada', 'y'.repeat(200), ctx) as { line: string }).line).toHaveLength(80);
    expect(terminalReply('Shithead', 'x', ctx)).toMatchObject({ id: 'term.rude', name: 'Shithead' });
    expect(terminalReply('Ada', 'what the fuck', ctx)).toMatchObject({ id: 'term.rude' });
    expect(rude('Scunthorpe')).toBe(false);
  });
});

describe('the console (§10.4, S13)', () => {
  test('locked by day, open from 03:00 to 05:00, too late in that dawn, locked for good once the dev knows', () => {
    expect(consoleView({ day: 3, phase: 'day', t: 100 }, newDev())).toBe('console.locked');
    expect(consoleView(night(3, THREE_AM - 1), newDev())).toBe('console.locked');
    expect(consoleView(night(3, THREE_AM), newDev())).toBe('console.open');
    expect(consoleView({ day: 3, phase: 'dawn', t: 1 }, newDev())).toBe('console.toolate');
    const knows = devAt(15);
    expect(consoleView(night(3, THREE_AM), knows)).toBe('console.knows');
  });

  test('Take over from day 5 with Humanity 14 or less, only while it is open', () => {
    expect(takeOverOffered(night(5, THREE_AM), devAt(14))).toBe(true);
    expect(takeOverOffered(night(4, THREE_AM), devAt(0))).toBe(false);
    expect(takeOverOffered({ day: 5, phase: 'day', t: 0 }, devAt(0))).toBe(false);
    expect(takeOverOffered(night(6, THREE_AM), devAt(15))).toBe(false);
  });
});

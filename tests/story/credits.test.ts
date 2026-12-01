import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import type { NpcId } from '../../src/people/cast';
import { newRoster } from '../../src/people/roster';
import { credits } from '../../src/story/credits';
import { appendEntry, entryAt, newDev, type DevSave, type LogKind } from '../../src/story/devlog';

// Beta stage 04 (cast), task 10: the special credits' data (beta spec §14, S15).

const day = (d: number, t = 10): TimePoint => ({ day: d, phase: 'day', t });
const log = (d: DevSave, k: LogKind, subject?: string, n = 1, on = 1): void => void appendEntry(d, entryAt(d, day(on), k, subject, undefined, n));

describe('the credits', () => {
  test('the title, the protagonist unnamed, and who made it', () => {
    const c = credits({ dev: newDev(), roster: newRoster(), test: 3, name: null });
    expect(c.title).toBe('Test #3');
    expect(c.protagonist).toEqual({ head: 'Protagonist', name: 'Protagonist (unnamed)' });
    expect(c.developed).toEqual({ head: 'Developed by', names: ['the dev'] });
    expect(credits({ dev: newDev(), roster: newRoster(), test: 1, name: 'Ada', coDeveloper: true }).developed.names).toEqual(['the dev', 'Ada']);
  });

  test('the ten by interactions: the most your best friend, 20+ the v0.2 relation, 1–19 the job, none forgotten', () => {
    const d = newDev();
    log(d, 'talk', 'kit', 30);
    log(d, 'talk', 'mara', 21);
    log(d, 'talk', 'pell', 4);
    const rows = credits({ dev: d, roster: newRoster(), test: 1, name: 'Ada' }).roster.rows;
    const text = (id: NpcId) => (rows.find((r) => r.id === id) as { text: string }).text;
    expect(text('kit')).toBe('Kit: your best friend (30)');
    expect(text('mara')).toBe('Mara: your ex (21)');
    expect(text('pell')).toBe('Pell: drew maps with you (4)');
    expect(text('rook')).toBe('Rook: forgotten (0)');
    expect(rows.map((r) => r.id)).toEqual(['rook', 'mara', 'pell', 'kit', 'hollis', 'lio', 'tamsin', 'sol', 'dace', 'tove']);
  });

  test("Mara's v0.1 row with page 1 read and her trust at 70; the cut in grey; the deleted blank; who came back", () => {
    const d = newDev();
    log(d, 'talk', 'mara', 5);
    log(d, 'rescue', 'juno', 1, 5);
    const r = newRoster();
    r.cuts.push({ id: 'lio', day: 4, how: 'rule' });
    r.slots[5] = { who: 'unnamed', since: 5, cut: { id: 'lio', day: 4 } };
    r.deleted.push('sol');
    const c = credits({ dev: d, roster: r, test: 1, name: null, maraTrust: 70, pageOneRead: true });
    expect(c.roster.rows.find((x) => x.id === 'mara')).toEqual({ kind: 'person', id: 'mara', text: 'Mara: your sister (v0.1 restored) (5)' });
    expect(c.roster.rows.find((x) => x.id === 'lio')).toEqual({ kind: 'cut', id: 'lio', text: 'Lio: cut on day 4' });
    expect(c.roster.rows.find((x) => x.id === 'sol')).toEqual({ kind: 'deleted', id: 'sol' });
    expect(c.rescued).toEqual(['Juno: brought back on day 5']);
  });

  test('what you did, the blank row while something was never tried, and Humanity', () => {
    const d = newDev();
    log(d, 'wall', 'w1', 3);
    log(d, 'sunset', 's', 2);
    log(d, 'chain1');
    const c = credits({ dev: d, roster: newRoster(), test: 1, name: null });
    expect(c.did.head).toBe('You did');
    expect(c.did.row).toBe('climbed walls 3 · sunsets 2 · names called right 0 · chains cut 1 · people rescued 0');
    expect(c.did.blank).toBe('________: 0');
    expect(c.humanity).toMatch(/^Humanity \d+ · never found out$/);
    for (let i = 0; i < 8; i++) log(d, 'callright', `h${i}`, 1, 2);
    expect(credits({ dev: d, roster: newRoster(), test: 1, name: null }).humanity).toMatch(/^Humanity \d+ · found you human on day 2$/);
  });
});

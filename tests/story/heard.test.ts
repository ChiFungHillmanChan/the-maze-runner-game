import { expect, test } from 'vitest';
import { appendEntry, entryAt, newDev } from '../../src/story/devlog';
import { heardFromLog, lineTemplate, saidEntry } from '../../src/story/devLines';
import { Heard, lineKey, readHeard, type HeardSave } from '../../src/story/heard';
import { tpAt } from '../../src/core/hours';
import { S2 } from '../../src/story/script/s2';
import { FIX_LINES } from '../../src/story/script/s19live';

// The memory of what was heard (continuing-story design, Design 1).

test('a key is the words: pauses, pages, erases and spacing do not change it, words and fills do', () => {
  const plain = lineKey('No. Yes. I built it.');
  expect(lineKey('No.{p} Yes.{next}I built   it.')).toBe(plain);
  expect(lineKey('No.{p2} Yes.{del:3} I built it.')).toBe(plain);
  expect(lineKey('No. Yes. I built it')).not.toBe(plain);
  expect(lineKey('Back to {person}.')).not.toBe(lineKey('Back to Kit.'));
  expect(lineKey('Back to {person}.')).not.toBe(lineKey('Back to {husk}.'));
});

test('a line is written down the moment it is heard, once', () => {
  const written: HeardSave[] = [];
  const h = new Heard(null, (s) => written.push(s));
  expect(h.has('Again?')).toBe(false);
  h.add('Again?', 'Hello.');
  h.add('Again?');
  expect(h.has('Again?')).toBe(true);
  expect(written).toHaveLength(1);
  expect(written[0]!.keys).toHaveLength(2);
  h.again();
  expect(written.at(-1)).toMatchObject({ starts: 2 });
  const back = new Heard(readHeard(JSON.parse(JSON.stringify(h))));
  expect(back.starts).toBe(2);
  expect(back.has('Hello.')).toBe(true);
});

test('a damaged memory reads as none', () => {
  const good = new Heard().toJSON();
  expect(readHeard(good)).toEqual(good);
  for (const bad of [null, 'x', [], {}, { ...good, v: 2 }, { ...good, starts: 0 }, { ...good, starts: 1.5 }, { ...good, keys: 'a' }, { ...good, keys: [1] }, { ...good, keys: ['<b>'] },
    { ...good, keys: Array.from({ length: 6001 }, (_, i) => i.toString(36)) }]) expect(readHeard(bad), JSON.stringify(bad)?.slice(0, 40)).toBeNull();
});

test('a save from before the memory gets it from its log: each line said, whatever its stage and names', () => {
  const dev = newDev();
  const say = (id: string, text: string, fills: Record<string, string> = {}): void => {
    const e = saidEntry({ id, text, fills, stage: 'b' });
    appendEntry(dev, entryAt(dev, tpAt(1, '12:00'), 'said', e.subject, e.place));
  };
  say('open.wake', S2['open.wake']);
  say('fix.P21', FIX_LINES.P21!.b);
  say('live.talk.return', lineTemplate('live.talk.return', 'b')!, { person: 'Kit' });
  dev.pass = 2;
  const h = new Heard(heardFromLog(dev));
  expect(h.has(S2['open.wake'])).toBe(true);
  expect(h.has(FIX_LINES.P21!.b)).toBe(true);
  expect(h.has(lineTemplate('live.talk.return', 'b')!)).toBe(true);
  expect(h.has(S2['open.moved'])).toBe(false);
  expect(h.starts).toBe(3); // passes 0, 1 and 2
});

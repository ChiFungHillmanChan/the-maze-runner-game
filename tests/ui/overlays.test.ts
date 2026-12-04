import { expect, test } from 'vitest';
import { S14 } from '../../src/story/script/s14';
import { Blackout, PageOverlay, WAIT_MAX, WAIT_SHOWN } from '../../src/ui/overlays';

const veil = () => {
  const v = { level: 0, text: null as string | null, set(l: number) { v.level = l; }, caption(t: string | null) { v.text = t; } };
  return v;
};

test('a blackout fades out, runs its work once under the black, holds with its caption, then fades back in', () => {
  const v = veil();
  const b = new Blackout(v, 0.6, 1.2);
  let woke = 0;
  expect(b.start(1.5, () => woke++, 'Taken in the night.')).toBe(true);
  expect(b.active).toBe(true);
  expect(v.text).toBe('Taken in the night.');
  b.step(0.75);
  expect(v.level).toBeCloseTo(0.5);
  expect(v.text).toBe('Taken in the night.');
  expect(b.start(1, () => woke++)).toBe(false); // no re-entry while one runs
  b.step(0.75);
  expect(woke).toBe(1);
  expect(v.level).toBe(1);
  expect(v.text).toBe('Taken in the night.'); // the caption holds through the black (T12 carry)
  b.step(0.5); // still inside the 0.6 s hold
  expect(v.level).toBeCloseTo(1);
  expect(v.text).toBe('Taken in the night.');
  b.step(0.7);
  expect(v.level).toBeCloseTo(0.5);
  expect(v.text).toBeNull(); // and goes once the fade back in has begun
  b.step(0.61);
  expect(v.level).toBe(0);
  expect(b.active).toBe(false);
  expect(woke).toBe(1);
});

test("captioning: the caption's time, through the hold, even an empty caption's (the dev's typed opening line); none without", () => {
  const b = new Blackout(veil(), 0.6, 1.2);
  expect(b.captioning).toBe(false);
  b.start(0, () => {}, '', { then: { after: 2, work: () => {} } });
  expect(b.captioning).toBe(true);
  b.step(2.5);
  expect(b.captioning).toBe(true); // the second work's 2 s, then the hold
  b.step(0.2);
  expect([b.active, b.captioning]).toEqual([true, false]); // the fade back in has begun
  const plain = new Blackout(veil(), 0.6, 1.2);
  plain.start(1, () => {});
  expect([plain.active, plain.captioning]).toEqual([true, false]);
});

test("waitWhile: the opening's black waits for its typed line, then shows it WAIT_SHOWN s, and never past WAIT_MAX", () => {
  // The beta's play-test (2026-12-02): with frames slow the typing (drawn frames only) fell behind the black's own
  // seconds, and the black lifted on "Test #001 started" a character short.
  const b = new Blackout(veil(), 0.6, 1.2);
  let typing = true;
  b.start(0, () => {}, '', { then: { after: 2, work: () => {} }, waitWhile: () => typing });
  b.step(2.7);
  expect(b.captioning).toBe(true); // past the 2 s and the hold, still typing: still black, still captioned
  b.step(0.5);
  typing = false;
  b.step(0.1); // done at 3.3 s: WAIT_SHOWN s more, then the hold
  b.step(WAIT_SHOWN + 0.6 - 0.2);
  expect(b.captioning).toBe(true);
  b.step(0.2);
  expect([b.active, b.captioning]).toEqual([true, false]); // the fade back has begun
  // A line that never ends typing holds the black no longer than WAIT_MAX s and its hold.
  const stuck = new Blackout(veil(), 0.6, 1.2);
  stuck.start(0, () => {}, '', { then: { after: 2, work: () => {} }, waitWhile: () => true });
  for (let t = 0; t < WAIT_MAX + WAIT_SHOWN + 0.6 + 1.2 + 0.2; t += 0.1) stuck.step(0.1);
  expect(stuck.active).toBe(false);
});

test('one long step still runs the work once and lands on the right level', () => {
  const v = veil();
  const b = new Blackout(v, 0.6, 1.2);
  let woke = 0;
  b.start(1.2, () => woke++);
  b.step(2.4);
  expect(woke).toBe(1);
  expect(v.level).toBeCloseTo(0.5);
});

test('a reload wakes under the black (R10): no fade out starts black, holds the caption, then fades in at the wake\'s pace', () => {
  const v = veil();
  const b = new Blackout(v, 0.6, 1.2);
  let woke = 0;
  expect(b.start(0, () => woke++, 'The maze took you.')).toBe(true);
  expect(v.level).toBe(1); // black from the first frame, before any step: the reloaded scene never shows through
  expect(v.text).toBe('The maze took you.');
  b.step(0.3);
  expect(woke).toBe(1);
  expect(v.level).toBe(1); // the hold
  expect(v.text).toBe('The maze took you.');
  b.step(0.6); // 0.3 s into the 1.2 s fade back in
  expect(v.level).toBeCloseTo(0.75);
  expect(v.text).toBeNull();
  b.step(0.91);
  expect(v.level).toBe(0);
  expect(b.active).toBe(false);
  // The usual blackout still starts clear and fades out.
  const u = veil();
  u.level = 0.4;
  new Blackout(u, 0.6, 1.2).start(1.5, () => {});
  expect(u.level).toBe(0);
});

test("a cut that stays (stage 7, the last bullet): black at once, the work, the second work, and the black never lifts", () => {
  const v = veil();
  const b = new Blackout(v, 0.6, 1.2);
  let w1 = 0, w2 = 0;
  expect(b.start(1.5, () => w1++, null, { cut: true, stay: true, then: { after: 2.5, work: () => w2++ } })).toBe(true);
  expect(v.level).toBe(1); // black from the first frame, before any step
  expect(v.text).toBeNull();
  b.step(1.4);
  expect([w1, v.level]).toEqual([0, 1]);
  b.step(0.2);
  expect([w1, w2, v.level]).toEqual([1, 0, 1]);
  b.step(2.3);
  expect([w1, w2]).toEqual([1, 0]);
  b.step(0.2);
  expect([w1, w2]).toEqual([1, 1]);
  b.step(100);
  expect([v.level, b.active, w1, w2]).toEqual([1, true, 1, 1]);
  expect(b.start(0, () => w1++)).toBe(false); // nothing follows it
  expect(w1).toBe(1);
});

test('a second piece of work without stay: it runs `after` seconds on, then the hold and the fade back follow it', () => {
  const v = veil();
  const b = new Blackout(v, 0.6, 1.2);
  const ran: string[] = [];
  b.start(1, () => ran.push('first'), 'A caption.', { then: { after: 2, work: () => ran.push('second') } });
  expect(v.level).toBe(0); // no cut: it fades out as ever
  b.step(0.5);
  expect([v.level, ran]).toEqual([0.5, []]);
  b.step(0.6);
  expect([v.level, ran]).toEqual([1, ['first']]);
  b.step(1.8); // 2.9 s: still short of the second
  expect([v.level, ran]).toEqual([1, ['first']]);
  b.step(0.2); // 3.1 s
  expect(ran).toEqual(['first', 'second']);
  b.step(0.4); // 3.5 s: inside the 0.6 s hold after it
  expect([v.level, v.text, b.active]).toEqual([1, 'A caption.', true]);
  b.step(0.7); // 4.2 s: 0.6 s into the 1.2 s fade back
  expect(v.level).toBeCloseTo(0.5);
  expect(v.text).toBeNull();
  b.step(0.61);
  expect([v.level, b.active, ran]).toEqual([0, false, ['first', 'second']]);
  expect(b.start(1, () => {})).toBe(true); // and the next starts as usual: its options are its own
  b.step(2.9); // 1 s out, 0.6 s held, 1.2 s back: no second wait
  expect(b.active).toBe(false);
});

test('one long step runs both pieces of work, in order, once each', () => {
  const v = veil();
  const b = new Blackout(v, 0.6, 1.2);
  const ran: string[] = [];
  b.start(1, () => ran.push('first'), null, { cut: true, then: { after: 2, work: () => ran.push('second') } });
  expect(v.level).toBe(1);
  b.step(10);
  expect([ran, b.active, v.level]).toEqual([['first', 'second'], false, 0]);
});

test('stay without a cut fades out, then holds black for good', () => {
  const v = veil();
  const b = new Blackout(v, 0.6, 1.2);
  b.start(2, () => {}, null, { stay: true });
  b.step(1);
  expect(v.level).toBe(0.5);
  b.step(50);
  expect([v.level, b.active]).toEqual([1, true]);
});

test('stage 10: clear ends a black that stays, at once: the veil is gone, nothing more runs, and the next blackout starts as usual', () => {
  const v = veil();
  const b = new Blackout(v, 0.6, 1.2);
  const ran: string[] = [];
  b.start(1.5, () => ran.push('first'), 'A caption.', { cut: true, stay: true, then: { after: 2.5, work: () => ran.push('second') } });
  b.step(2); // past the first piece of work, short of the second
  expect([v.level, b.active, ran]).toEqual([1, true, ['first']]);
  b.clear();
  expect([v.level, v.text, b.active]).toEqual([0, null, false]);
  for (let i = 0; i < 10; i++) b.step(1); // the second piece of work never runs, and nothing fades
  expect([v.level, b.active, ran]).toEqual([0, false, ['first']]);
  // Its options went with it: the next one fades out, holds and fades back as any other.
  expect(b.start(1, () => ran.push('next'))).toBe(true);
  expect(v.level).toBe(0);
  b.step(0.5);
  expect(v.level).toBe(0.5);
  b.step(2.4); // 1 s out, 0.6 s held, 1.2 s back
  expect([v.level, b.active, ran]).toEqual([0, false, ['first', 'next']]);
});

test('stage 10: cleared from its own work (ending 6 hands its black to its movie), the step that ran the work leaves the veil clear', () => {
  for (const which of ['first', 'second'] as const) {
    const v = veil();
    const b = new Blackout(v, 0.6, 1.2);
    const ran: string[] = [];
    const work = (name: string) => (): void => {
      ran.push(name);
      if (name === which) b.clear();
    };
    b.start(1.5, work('first'), null, { cut: true, stay: true, then: { after: 2.5, work: work('second') } });
    expect(v.level).toBe(1);
    b.step(10); // one long step, past both
    expect([v.level, b.active], which).toEqual([0, false]);
    expect(ran, which).toEqual(which === 'first' ? ['first'] : ['first', 'second']); // cleared by the first, the second never runs
    b.step(1);
    expect([v.level, b.active], which).toEqual([0, false]);
  }
});

test('stage 10: a blackout started from the work that cleared the last one is its own: black at once, its work on the next step', () => {
  const v = veil();
  const b = new Blackout(v, 0.6, 1.2);
  const ran: string[] = [];
  b.start(0, () => {
    b.clear();
    b.start(0, () => ran.push('new'), 'Next.', { cut: true, stay: true, then: { after: 1, work: () => ran.push('later') } });
  }, null, { cut: true, stay: true });
  b.step(5);
  expect([v.level, v.text, b.active, ran]).toEqual([1, 'Next.', true, []]); // never clear for a step, and nothing of the new one run early
  b.step(0.5);
  expect(ran).toEqual(['new']);
  b.step(0.5);
  expect([v.level, b.active, ran]).toEqual([1, true, ['new', 'later']]);
});

test('stage 10: clear on an idle blackout does nothing', () => {
  const v = veil();
  const b = new Blackout(v, 0.6, 1.2);
  const set = { level: 0, caption: 0 };
  Object.assign(v, { set: () => void set.level++, caption: () => void set.caption++ });
  b.clear();
  expect([b.active, set]).toEqual([false, { level: 0, caption: 0 }]);
  expect(b.start(1, () => {})).toBe(true);
});

test('a page reads as your own: its second line says it is in your hand (stage 6)', () => {
  // A bare stand-in for the DOM: divs that keep their text and children (glyphCanvas draws nothing without a document).
  type Node = { className: string; textContent: string; hidden: boolean; kids: unknown[]; append(...k: unknown[]): void; replaceChildren(...k: unknown[]): void; appendChild(k: Node): Node; addEventListener(): void };
  const make = (): Node => {
    const n: Node = {
      className: '', textContent: '', hidden: true, kids: [],
      append: (...k) => void n.kids.push(...k), replaceChildren: (...k) => void (n.kids = [...k]),
      appendChild: (k) => (n.kids.push(k), k), addEventListener: () => {},
    };
    return n;
  };
  const root = make();
  Object.assign(root, { ownerDocument: { createElement: make } });
  const overlay = new PageOverlay(root as unknown as HTMLElement);
  overlay.open(4, 3, 'A hint.', 'E or move to put it away');
  const sheet = ((root.kids[0] as Node).kids[0]) as Node;
  const code = (sheet.kids as Node[]).find((k) => k.className === 'page-code')!;
  expect(code.textContent).toBe('In your own hand. Glyph 4 of 6 for the way out.');
  expect((sheet.kids as Node[]).some((k) => k.className === 'page-script')).toBe(false);
  // Beta stage 07: the build's words on the page (S14), under its number.
  overlay.open(4, 3, 'A hint.', 'E or move to put it away', S14[3]);
  const sheet2 = ((root.kids[0] as Node).kids[0]) as Node;
  const kids = sheet2.kids as Node[];
  expect(kids.map((k) => k.className).slice(0, 3)).toEqual(['page-title', 'page-script-title', 'page-script']);
  expect([kids[1].textContent, kids[2].textContent]).toEqual([`"${S14[3].title}"`, S14[3].text]);
});

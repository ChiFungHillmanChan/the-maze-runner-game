import { expect, test } from 'vitest';
import { Blackout, PageOverlay } from '../../src/ui/overlays';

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
});

import { expect, test } from 'vitest';
import { CAST } from '../../src/people/cast';
import { SPECIALS, livePeople, newPeople, setFlag } from '../../src/people/state';
import { peopleRows } from '../../src/ui/peopleTab';

// The People tab shows a special's label once its flag is set. Only a live special (one that acts) may read as a deed
// done; a hook's label is what the person has said they will do (ruling P2-R44), so the tab never claims more than the game does.

/** A promise or a wish: "says she'll ...", "wants to ...". */
const PROMISE = /\bsays (he|she)('ll| will)\b|\bwants to\b/;

test('the People tab labels are honest: a hook reads as a promise, a live special as a deed', () => {
  const hooks = CAST.flatMap((d) => (SPECIALS[d.id] && !SPECIALS[d.id]!.live ? [d.id] : []));
  expect(hooks.length).toBeGreaterThan(0);
  for (const id of hooks) expect(SPECIALS[id]!.label, id).toMatch(PROMISE);
  // A live special's label names a deed done, with two exceptions. Pell's forecast comes later than her trust does
  // (P4-X62), so hers is a promise too, and names neither the rescue, Ivo nor a day. Bram's deed is talk alone (his line
  // on the day's resin tree, P4-PF13): the toast comes before he has shown you anything, so his is a promise as well.
  const PROMISED_LIVE: readonly string[] = ['pell', 'bram'];
  for (const d of CAST) {
    const sp = SPECIALS[d.id];
    if (sp?.live && !PROMISED_LIVE.includes(d.id)) expect(sp.label, d.id).not.toMatch(PROMISE);
  }
  for (const id of PROMISED_LIVE) expect(SPECIALS[id as keyof typeof SPECIALS]!.label, id).toMatch(PROMISE);
  expect(SPECIALS.pell!.label).not.toMatch(/ivo|rescue|\bday\b|\d/i);
  expect(SPECIALS.bram!.label).toMatch(/resin/);
});

test('a special whose flag is not set shows nothing on the tab, whoever it belongs to', () => {
  const st = livePeople(newPeople());
  for (const d of CAST) setFlag(st, `met.${d.id}`, 30);
  for (const r of peopleRows(st, 30)) expect(r.special, r.id).toBeNull();
  for (const d of CAST) if (SPECIALS[d.id]) setFlag(st, `special.${d.id}`, 30);
  for (const r of peopleRows(st, 30)) expect(r.special, r.id).toBe(SPECIALS[r.id]?.label ?? null);
});

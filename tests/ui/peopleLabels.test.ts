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
  for (const d of CAST) {
    const sp = SPECIALS[d.id];
    if (sp?.live) expect(sp.label, d.id).not.toMatch(PROMISE);
  }
});

test('a special whose flag is not set shows nothing on the tab, whoever it belongs to', () => {
  const st = livePeople(newPeople());
  for (const d of CAST) setFlag(st, `met.${d.id}`, 30);
  for (const r of peopleRows(st, 30)) expect(r.special, r.id).toBeNull();
  for (const d of CAST) if (SPECIALS[d.id]) setFlag(st, `special.${d.id}`, 30);
  for (const r of peopleRows(st, 30)) expect(r.special, r.id).toBe(SPECIALS[r.id]?.label ?? null);
});

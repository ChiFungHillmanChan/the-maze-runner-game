import { describe, expect, test } from 'vitest';
import { LEAD_FAR, LEAD_NEAR, leadStep, newLead, type LeadHusk } from '../../src/story/lead';

// Beta 15d: §6's lead, as story/lead reads it.

const husk = (x: number, mode = 'chase', id = 1): LeadHusk => ({ id, x, z: 0, mode });
const MARA = { id: 'mara', x: 0, z: 0 };

describe('leading a chasing Husk away from a person', () => {
  test('near a person while chasing, then still chasing LEAD_FAR from them: one lead, the person its subject', () => {
    const s = newLead();
    expect(leadStep(s, [husk(LEAD_NEAR - 1)], [MARA])).toEqual([]);
    expect(leadStep(s, [husk(LEAD_FAR - 1)], [MARA])).toEqual([]);
    expect(leadStep(s, [husk(LEAD_FAR + 1)], [MARA])).toEqual(['mara']);
    expect(leadStep(s, [husk(LEAD_FAR + 2)], [MARA])).toEqual([]);
  });

  test('a Husk that stops chasing loses the lead; one never near nobody leads none', () => {
    const s = newLead();
    leadStep(s, [husk(2)], [MARA]);
    leadStep(s, [husk(10, 'search')], [MARA]);
    expect(leadStep(s, [husk(LEAD_FAR + 5)], [MARA])).toEqual([]);
    expect(leadStep(newLead(), [husk(LEAD_NEAR + 1)], [MARA])).toEqual([]);
  });

  test('each Husk pays once a night a person; another Husk, or another person, pays again', () => {
    const s = newLead();
    const there = (x: number, id = 1) => leadStep(s, [husk(x, 'chase', id)], [MARA, { id: 'pell', x: 60, z: 0 }]);
    there(1);
    expect(there(40)).toEqual(['mara']);
    there(1);
    expect(there(40)).toEqual([]);
    there(58); // on Pell now
    expect(there(20)).toEqual(['pell']);
    there(1, 2);
    expect(there(40, 2)).toEqual(['mara']);
  });
});

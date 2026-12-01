import { expect, test } from 'vitest';
import { createWorld } from '../../src/core/world';

// Page 3 lies in a vault whose door opens only at night, so it is read in the dark: its opening may not tell the reader to
// read it before dark (Task 16's review). The groove warning stays (P4-PF6), and the next page's hint is still given.

test('page 3 opens for a reader who found it in the dark, and keeps its groove warning (seeds 1..10)', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const hint = createWorld(seed).pages[2].hint;
    expect(hint, `seed ${seed}`).not.toMatch(/before dark/i);
    expect(hint, `seed ${seed}`).toMatch(/^You found this in the dark/);
    expect(hint, `seed ${seed}`).toMatch(/at night the walls move/i);
    expect(hint, `seed ${seed}`).toMatch(/groove/i);
    expect(hint, `seed ${seed}`).toMatch(/I left another page in here, on another wall of this dead end/); // page 4 shares its vault (beta spec §3)
  }
});

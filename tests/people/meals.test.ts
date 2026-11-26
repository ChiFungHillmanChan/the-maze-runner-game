import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import {
  MEAL_TIMES, canEat, canTakeBowl, eat, livePeople, newPeople, sprintScaleOn, takeBowl, type PeopleState,
} from '../../src/people/state';
import { applyEffects } from '../../src/people/talk';

// Meals (ruling C10): one eaten at breakfast or supper on day d gives MEALS.sprintBonus × sprintSeconds on day d + 1,
// once a day; a bowl taken from the cookhouse is a meal in the player's hands to give someone. Pure.

const fresh = (meals = 2): PeopleState => {
  const s = livePeople(newPeople());
  s.stores.meals = meals;
  return s;
};
const [BREAKFAST, SUPPER] = MEAL_TIMES;

describe('meals (ruling C10)', () => {
  test('eating gives the bonus the next day only, once a day', () => {
    expect(CONFIG.MEALS.sprintBonus).toBe(1.5);
    const s = fresh(3);
    expect(canEat(s, 4, BREAKFAST[0])).toBe(true);
    expect(canEat(s, 4, SUPPER[1])).toBe(true);
    // Only at breakfast (cycle seconds 0..100) or supper (520..610).
    for (const ct of [BREAKFAST[1] + 1, 300, SUPPER[0] - 1, SUPPER[1] + 1, 700]) expect(canEat(s, 4, ct), `at ${ct}`).toBe(false);
    eat(s, 4);
    expect(s.stores.meals).toBe(2); // one meal
    expect(s.fedFor).toBe(5);
    expect(sprintScaleOn(s, 4)).toBe(1);
    expect(sprintScaleOn(s, 5)).toBe(1.5);
    expect(sprintScaleOn(s, 6)).toBe(1);
    // Once a day: supper on the day of a breakfast is no second meal, and eating again changes nothing.
    expect(canEat(s, 4, BREAKFAST[0])).toBe(false);
    expect(canEat(s, 4, SUPPER[0])).toBe(false);
    eat(s, 4);
    expect(s.stores.meals).toBe(2);
    expect(s.fedFor).toBe(5);
    // The next day is a new one: supper on day 5 gives day 6 its bonus.
    expect(canEat(s, 5, SUPPER[0])).toBe(true);
    eat(s, 5);
    expect([s.stores.meals, s.fedFor, sprintScaleOn(s, 6)]).toEqual([1, 6, 1.5]);
    // With no meals there is nothing to eat.
    const none = fresh(0);
    expect(canEat(none, 4, BREAKFAST[0])).toBe(false);
    eat(none, 4);
    expect([none.stores.meals, none.fedFor]).toEqual([0, 0]);
  });

  test('a bowl needs a meal and free hands; giving it costs the bowl and gains trust once a day', () => {
    const s = fresh(3);
    expect(canTakeBowl(s)).toBe(true);
    takeBowl(s);
    expect(s.hands).toBe('meal');
    expect(s.stores.meals).toBe(2);
    expect(canTakeBowl(s)).toBe(false); // hands full
    takeBowl(s);
    expect(s.stores.meals).toBe(2);
    // Bram is given it: the bowl goes, and his trust rises by TRUST.meal.
    const start = s.trust.bram;
    const first = applyEffects(s, 'bram', [{ giveMeal: true }], 4);
    expect(s.hands).toBeNull();
    expect(s.trust.bram).toBe(start + CONFIG.TRUST.meal);
    expect(first.changes).toHaveLength(1);
    // A second bowl the same day: it is used, but the trust counts once a day.
    takeBowl(s);
    expect(s.stores.meals).toBe(1);
    const second = applyEffects(s, 'bram', [{ giveMeal: true }], 4);
    expect(s.hands).toBeNull();
    expect(second.changes).toEqual([]);
    expect(s.trust.bram).toBe(start + CONFIG.TRUST.meal);
    // Nothing in hand gives nothing; with the store empty there is no bowl to take.
    expect(applyEffects(s, 'bram', [{ giveMeal: true }], 5).changes).toEqual([]);
    const empty = fresh(0);
    expect(canTakeBowl(empty)).toBe(false);
    takeBowl(empty);
    expect([empty.hands, empty.stores.meals]).toEqual([null, 0]);
  });
});

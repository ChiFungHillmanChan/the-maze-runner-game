import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import {
  LAST_DAY, MEAL_TIMES, canEat, canTakeBowl, eat, livePeople, newPeople, readPeople, snapshotPeople, sprintScaleOn, takeBowl,
  type PeopleState,
} from '../../src/people/state';
import { applyEffects } from '../../src/people/talk';
import { BREAKFAST_FROM, BREAKFAST_TO, SUPPER_FROM, SUPPER_TO } from '../../src/people/mealTimes';
import { CAST } from '../../src/people/cast';
import { plannedStops } from '../../src/people/routine';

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

  test('eating on the bonus day keeps it: the meal before it still holds all that day, and this one gives the next', () => {
    const s = fresh(3);
    eat(s, 4);
    expect(sprintScaleOn(s, 5)).toBe(1.5);
    eat(s, 5); // breakfast on the bonus day
    expect(s.stores.meals).toBe(1);
    expect(sprintScaleOn(s, 5)).toBe(1.5); // today's bonus, earned yesterday, stays
    expect(sprintScaleOn(s, 6)).toBe(1.5); // and today's meal gives tomorrow's
    expect(sprintScaleOn(s, 7)).toBe(1);
    // A save and a reload in between keep both.
    const back = livePeople(readPeople(JSON.parse(JSON.stringify(snapshotPeople(s)))));
    expect([sprintScaleOn(back, 5), sprintScaleOn(back, 6), sprintScaleOn(back, 7)]).toEqual([1.5, 1.5, 1]);
    // A day with no meal before it has no bonus, a meal on it or not.
    const t = fresh(3);
    eat(t, 8);
    expect([sprintScaleOn(t, 8), sprintScaleOn(t, 9)]).toEqual([1, 1.5]);
  });

  test('an old save without the kept bonus loads, and its bonus reads as before', () => {
    const old: Record<string, unknown> = { ...newPeople(), fedFor: 5 };
    delete old.sprintOn;
    const s = livePeople(readPeople(JSON.parse(JSON.stringify(old))));
    expect([sprintScaleOn(s, 4), sprintScaleOn(s, 5), sprintScaleOn(s, 6)]).toEqual([1, 1.5, 1]);
    expect(s.fedFor).toBe(5);
    for (const sprintOn of [LAST_DAY + 1, -1, 2.5, '5', null]) expect(readPeople({ ...newPeople(), sprintOn }).sprintOn).toBe(0);
    expect(readPeople({ ...newPeople(), sprintOn: 9 }).sprintOn).toBe(9);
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

describe('the meal windows are the routine\'s', () => {
  test('MEAL_TIMES is the shared constants, and everyone in the base eats and moves on at them (within the jitter)', () => {
    expect(MEAL_TIMES).toEqual([[BREAKFAST_FROM, BREAKFAST_TO], [SUPPER_FROM, SUPPER_TO]]);
    const jitter = CONFIG.PEOPLE.jitter;
    // Not the runners, who eat out of sight, nor the lookout, whose supper is early. A newcomer's day is planned as
    // anyone's, before they come too (whether they are there is people/lives absentAt's).
    const eaters = CAST.filter((d) => d.gate === undefined && d.duty !== 'lookout');
    expect(eaters.map((d) => d.id)).toEqual(expect.arrayContaining(['tove', 'arlo']));
    expect(eaters.length).toBeGreaterThan(5);
    for (const def of eaters) {
      for (const day of [1, 2, 3]) {
        const stops = plannedStops(def, day, 4);
        const meals = stops.map((s, i) => ({ s, next: stops[i + 1] })).filter((x) => x.s.activity === 'eat');
        expect(meals.length, `${def.name} day ${day}`).toBe(2);
        meals.forEach(({ s, next }, k) => {
          expect(s.place).toBe('cookhouse');
          expect(Math.abs(s.from - MEAL_TIMES[k][0]), `${def.name} meal ${k} start`).toBeLessThanOrEqual(jitter);
          expect(Math.abs(next.from - MEAL_TIMES[k][1]), `${def.name} meal ${k} end`).toBeLessThanOrEqual(jitter);
        });
      }
    }
  });
});

describe('a place at the table for twenty', () => {
  test('Hollis, the last of the cast, eats at the cookhouse in its fourth row, and sits at the fire in his own seat', () => {
    const hollis = CAST[CAST.length - 1];
    expect(hollis.id).toBe('hollis');
    for (const day of [1, 2, 3]) {
      const stops = plannedStops(hollis, day, 4);
      const meals = stops.filter((s) => s.activity === 'eat');
      expect(meals.map((s) => [s.place, s.slot]), `day ${day}`).toEqual([['cookhouse', 18], ['cookhouse', 18]]);
      expect(stops.filter((s) => s.activity === 'fire').map((s) => [s.place, s.slot]), `day ${day}`).toEqual([['campfire', 18]]);
    }
  });
});

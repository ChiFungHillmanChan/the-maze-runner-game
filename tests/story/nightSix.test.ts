import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { npcDef } from '../../src/people/cast';
import { UNNAMED_ACTORS, newRoster } from '../../src/people/roster';
import { appendEntry, buildTime, entryAt, newDev, type DevSave } from '../../src/story/devlog';
import {
  N6_CHOICES, START_HUSKS, asksOn, cutStillHas, everyoneMet, everyoneReason, n6Flag, nightSixView, pickedChoice, questionUp,
} from '../../src/story/nightSix';

// Beta stage 04 (cast), task 9: night 6's question (beta spec §11.1, §17.5, S7.1–S7.2).

const facts = { nameOf: (id: Parameters<typeof npcDef>[0]) => npcDef(id).name };
const day = (d: number, t = 10): TimePoint => ({ day: d, phase: 'day', t });

/** A log where the dev knows on `knows`. */
function knowing(knows: number): DevSave {
  const d = newDev();
  for (let i = 0; i < 8; i++) appendEntry(d, entryAt(d, day(knows, 10 + i), 'callright', `husk${i}`));
  return d;
}

describe('when it is asked', () => {
  test('night 6 only, the dev knowing by then; up from 21:00 until one is pinned', () => {
    expect(asksOn(newDev(), 6)).toBe(false);
    expect(asksOn(knowing(4), 6)).toBe(true);
    expect(asksOn(knowing(4), 5)).toBe(false);
    expect(questionUp(knowing(4), 6, buildTime(6, 1) - 1, false)).toBe(false);
    expect(questionUp(knowing(4), 6, buildTime(6, 1), false)).toBe(true);
    expect(questionUp(knowing(4), 6, buildTime(6, 1) + 9, true)).toBe(false);
  });
});

describe('the card', () => {
  test("the script's words, four choices in order, the Pin button", () => {
    const v = nightSixView(newRoster(), facts);
    expect(v.intro).toBe("No build tonight.{p2} I know you're not a bot.");
    expect(v.ask).toBe('What do you want?');
    expect(v.choices.map((c) => c.text)).toEqual(['Everyone, together.', 'I want to help you finish it.', 'Let me go.', 'You decide.']);
    expect(v.choices.slice(1).every((c) => c.greyed === null)).toBe(true);
    expect(v.pin).toBe('Pin it');
  });

  test('"Everyone, together." greyed by the first reason that applies: a cut, a deletion, Husks still in _cut/', () => {
    const r = newRoster();
    expect(everyoneReason(r, facts)).toBe(`_cut/ still has ${START_HUSKS}.`);
    r.deleted.push('juno');
    expect(everyoneReason(r, facts)).toBe("You deleted Juno. I can't undo that.");
    r.cuts.push({ id: 'kit', day: 3, how: 'rule' });
    expect(everyoneReason(r, facts)).toBe("Kit got cut on day 3. The roster can't take everyone back.");
    expect(nightSixView(r, facts).choices[0].greyed).toBe("Kit got cut on day 3. The roster can't take everyone back.");
  });

  test('every Husk back (the nine on the roster or waiting as reserves, and NPC_10): met', () => {
    const r = newRoster();
    r.reserves.push(...UNNAMED_ACTORS);
    expect(cutStillHas(r)).toBe(1);
    expect(everyoneReason(r, { ...facts, remyBack: true })).toBeNull();
    expect(everyoneMet(r, true)).toBe(true);
  });

  test('the one waiting at the lift is not back yet: on the roster or in reserve only (§11.1; beta 15d)', () => {
    const r = newRoster();
    r.reserves.push(...UNNAMED_ACTORS.slice(1));
    r.waiting = UNNAMED_ACTORS[0]!;
    expect(cutStillHas(r, true)).toBe(1);
    expect(everyoneReason(r, { ...facts, remyBack: true })).toBe('_cut/ still has 1.');
    expect(everyoneMet(r, true)).toBe(false);
    r.reserves.push(r.waiting); // the board's Wait
    r.waiting = null;
    expect(everyoneMet(r, true)).toBe(true);
  });

  test('the pick is a flag', () => {
    expect(N6_CHOICES.map(n6Flag)).toEqual(['n6.all', 'n6.coop', 'n6.white', 'n6.ship']);
    expect(pickedChoice({})).toBeNull();
    expect(pickedChoice({ 'n6.white': 6 })).toBe('white');
  });

  test('Remy waiting for a full roster follows the same reserve rule as Arlo', () => {
    const r = newRoster();
    r.reserves.push(...UNNAMED_ACTORS);
    r.waiting = 'remy';
    expect(everyoneMet(r, true)).toBe(false);
    r.reserves.push(r.waiting);
    r.waiting = null;
    expect(everyoneMet(r, true)).toBe(true);
  });
});

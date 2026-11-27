import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { StoryHud } from '../../src/story/beat';
import {
  Hud, TOAST_MAX_MS, TOAST_MS, TOAST_MS_PER_CHAR, cycleFraction, dayLabel, headingDeg, hideMeterText, hudDay, toastMs, type HudState,
} from '../../src/ui/hud';

const CYCLE = CONFIG.DAY + CONFIG.DUSK + CONFIG.NIGHT + CONFIG.DAWN;

test('headingDeg: the compass bearing faced, clockwise from north, wrapped to [0, 360)', () => {
  expect(headingDeg(0)).toBeCloseTo(0);
  // Yaw π/2 faces +x, which is east: the strip centres on E.
  expect(headingDeg(Math.PI / 2)).toBeCloseTo(90);
  expect(headingDeg(Math.PI)).toBeCloseTo(180);
  // Yaw is never wrapped by the player code; the strip must cope with any number of turns either way.
  expect(headingDeg(4 * Math.PI + Math.PI / 4)).toBeCloseTo(45);
  expect(headingDeg(-Math.PI / 2)).toBeCloseTo(270);
  expect(headingDeg(-2 * Math.PI)).toBeCloseTo(0);
});

test('cycleFraction runs day, dusk, night, dawn around one dial', () => {
  expect(cycleFraction('day', 0)).toBe(0);
  expect(cycleFraction('day', 0.5)).toBeCloseTo(CONFIG.DAY / 2 / CYCLE);
  expect(cycleFraction('dusk', 0)).toBeCloseTo(CONFIG.DAY / CYCLE);
  expect(cycleFraction('night', 0)).toBeCloseTo((CONFIG.DAY + CONFIG.DUSK) / CYCLE);
  expect(cycleFraction('dawn', 1)).toBeCloseTo(1);
});

test('R15: dawn reads as the coming day, with no last day', () => {
  expect(hudDay({ day: 2, phase: 'day', t: 0 })).toBe(2);
  expect(hudDay({ day: 2, phase: 'night', t: 149 })).toBe(2);
  expect(hudDay({ day: 2, phase: 'dawn', t: 0 })).toBe(3);
  expect(hudDay({ day: 7, phase: 'dawn', t: 0 })).toBe(8);
  expect(hudDay({ day: 30, phase: 'night', t: 0 })).toBe(30);
});

test('dayLabel reads "Day N": no week to count towards', () => {
  expect(dayLabel(12)).toBe('Day 12');
  expect([1, 3, 7, 8, 60].map(dayLabel)).toEqual(['Day 1', 'Day 3', 'Day 7', 'Day 8', 'Day 60']);
});

test('hideMeterText: the air left in whole seconds while holding, "breathing" while out', () => {
  expect(hideMeterText({ breathing: false, fill: 1, seconds: 12 })).toBe('air 12s');
  expect(hideMeterText({ breathing: false, fill: 0.5, seconds: 6 })).toBe('air 6s');
  expect(hideMeterText({ breathing: true, fill: 0.3, seconds: 2 })).toBe('breathing');
});

test('toastMs: a short toast keeps its 2.5 s, a long one stays to be read, and none passes the cap', () => {
  expect(toastMs('Page 3 of 12')).toBe(TOAST_MS);
  expect(toastMs('')).toBe(TOAST_MS);
  expect(toastMs('x'.repeat(100))).toBe(100 * TOAST_MS_PER_CHAR);
  expect(toastMs('x'.repeat(100))).toBeGreaterThan(TOAST_MS);
  expect(toastMs('x'.repeat(200))).toBe(TOAST_MAX_MS); // 200 characters would be 13 s: the cap holds
  expect(toastMs('x'.repeat(10_000))).toBe(TOAST_MAX_MS);
  // Never shorter for a longer text.
  expect(toastMs('x'.repeat(120))).toBeGreaterThanOrEqual(toastMs('x'.repeat(60)));
});

/** A stand-in for the DOM the HUD builds into: it records class names, text, hidden and style, and nothing more. */
class El {
  className = '';
  textContent = '';
  hidden = false;
  readonly kids: El[] = [];
  readonly style: Record<string, string> = {};
  readonly attrs: Record<string, string> = {};
  readonly classList = { toggle: () => {}, add: () => {}, remove: () => {} };
  constructor(readonly ownerDocument: unknown) {}
  appendChild(c: El): El {
    this.kids.push(c);
    return c;
  }
  append(...cs: El[]): void {
    this.kids.push(...cs);
  }
  setAttribute(k: string, v: string): void {
    this.attrs[k] = v;
  }
  /** The first element below this one (or itself) with `cls` among its class names. */
  find(cls: string): El | undefined {
    if (this.className.split(' ').includes(cls)) return this;
    for (const k of this.kids) {
      const f = k.find(cls);
      if (f) return f;
    }
    return undefined;
  }
}

const state = (story: StoryHud | null): HudState => ({
  yaw: 0, stamina: 1, day: 1, phase: 'day', phaseProgress: 0, pages: 0, prompt: null, toast: null, crouched: false, fed: false, duty: null, story,
});

test('the HUD draws the objective, meter and items only when given', () => {
  const doc: { createElement(): El; createElementNS(): El } = { createElement: () => new El(doc), createElementNS: () => new El(doc) };
  const root = new El(doc);
  const hud = new Hud(root as unknown as HTMLElement);
  const objective = root.find('hud-objective')!;
  const meter = root.find('hud-story-meter')!;
  const items = root.find('hud-items')!;

  // Nothing given, as in every game before the story speaks: all three stay hidden.
  hud.update(state(null));
  expect([objective.hidden, meter.hidden, items.hidden]).toEqual([true, true, true]);
  hud.update(state({ objective: null, meter: null, items: null }));
  expect([objective.hidden, meter.hidden, items.hidden]).toEqual([true, true, true]);

  hud.update(state({ objective: 'Ask Ewan to build the fire.', meter: { label: 'Listening', value: 0.4 }, items: 'Core 1' }));
  expect([objective.hidden, meter.hidden, items.hidden]).toEqual([false, false, false]);
  expect(objective.textContent).toBe('Ask Ewan to build the fire.');
  expect(meter.find('hud-meter-label')!.textContent).toBe('Listening');
  expect(meter.find('hud-meter-fill')!.style.transform).toBe('scaleX(0.400)');
  expect(items.textContent).toBe('Core 1');

  // Only the objective: the meter and items hide again; a meter value past 1 is held at the bar's end.
  hud.update(state({ objective: 'Find the door.', meter: null, items: null }));
  expect([objective.hidden, meter.hidden, items.hidden]).toEqual([false, true, true]);
  hud.update(state({ objective: null, meter: { label: 'Listening', value: 7 }, items: null }));
  expect([objective.hidden, meter.hidden]).toEqual([true, false]);
  expect(meter.find('hud-meter-fill')!.style.transform).toBe('scaleX(1.000)');
});

test('the story meter writes only on change, and a label holding a bar is kept whole', () => {
  const doc: { createElement(): El; createElementNS(): El } = { createElement: () => new El(doc), createElementNS: () => new El(doc) };
  const root = new El(doc);
  const hud = new Hud(root as unknown as HTMLElement);
  const meter = root.find('hud-story-meter')!;
  const label = meter.find('hud-meter-label')!;
  const fill = meter.find('hud-meter-fill')!;
  let writes = 0;
  let transform = '';
  Object.defineProperty(fill.style, 'transform', { get: () => transform, set: (v: string) => ((transform = v), writes++) });

  const given = (value: number): HudState => state({ objective: null, meter: { label: 'Heard | seen', value }, items: null });
  hud.update(given(0.5));
  expect(label.textContent).toBe('Heard | seen');
  expect(transform).toBe('scaleX(0.500)');
  hud.update(given(0.5));
  hud.update(given(0.5));
  expect(writes).toBe(1);
  hud.update(given(0.75));
  expect([writes, transform]).toEqual([2, 'scaleX(0.750)']);
});

import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { ARROWS, whereText, type Guide } from '../../src/game/guide';
import { tpAt } from '../../src/core/hours';
import type { StoryHud } from '../../src/story/beat';
import { hudClock } from '../../src/story/hudClock';
import { missionCard, pinLine } from '../../src/story/missionBoard';
import { GRAPH, MISSIONS } from '../../src/story/missions';
import {
  Hud, TOAST_MAX_MS, TOAST_MS, TOAST_MS_PER_CHAR, WORDS_MS, cycleFraction, dayLabel, headingDeg, hideMeterText, hudDay, pinParts, promptParts, toastMs,
  type HudState,
} from '../../src/ui/hud';
import { GunHud } from '../../src/ui/gunHud';
import { MiniMap } from '../../src/ui/miniMap';
import { TaskHud } from '../../src/ui/taskHud';
import { filmedAway } from './css';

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

test('hideMeterText: how long you can hold your breath, in whole seconds, and that you are getting it back', () => {
  expect(hideMeterText({ breathing: false, fill: 1, seconds: 12 })).toBe('Holding your breath · 12 s');
  expect(hideMeterText({ breathing: false, fill: 0.5, seconds: 6 })).toBe('Holding your breath · 6 s');
  expect(hideMeterText({ breathing: true, fill: 0.3, seconds: 2 })).toBe('Catching your breath');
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

test("toastMs: a person's words stay WORDS_MS at least: three seconds was \"almost missed\" (blind round 4)", () => {
  expect(toastMs('Mara: You passed.', true)).toBe(WORDS_MS);
  expect(WORDS_MS).toBeGreaterThan(TOAST_MS);
  expect(toastMs('x'.repeat(100), true)).toBe(toastMs('x'.repeat(100)));
  expect(toastMs('x'.repeat(10_000), true)).toBe(TOAST_MAX_MS);
});

/**
 * A stand-in for the DOM the HUD builds into: it records class names, text, hidden, style and the classes toggled, and
 * answers the one query the task panel and the mini map make (`:scope > .x`, a child by class). The mini map's canvas
 * gets a context and listeners that do nothing.
 */
class El {
  className = '';
  textContent = '';
  hidden = false;
  readonly kids: El[] = [];
  readonly style: Record<string, string> = {};
  readonly attrs: Record<string, string> = {};
  readonly classes = new Set<string>();
  readonly classList = {
    toggle: (c: string, on?: boolean) => ((on ?? !this.classes.has(c)) ? this.classes.add(c) : this.classes.delete(c)),
    add: (c: string) => this.classes.add(c),
    remove: (c: string) => this.classes.delete(c),
  };
  constructor(readonly ownerDocument: unknown) {}
  getContext(): object {
    return {};
  }
  addEventListener(): void {}
  querySelector(selector: string): El | null {
    const child = /^:scope > \.([\w-]+)$/.exec(selector);
    if (!child) throw new Error(`the stand-in answers only ':scope > .class', not ${selector}`);
    return this.kids.find((k) => k.className.split(' ').includes(child[1])) ?? null;
  }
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

/** A HUD on the stand-in DOM, and its root. */
function built(): { hud: Hud; root: El } {
  const doc: { createElement(): El; createElementNS(): El } = { createElement: () => new El(doc), createElementNS: () => new El(doc) };
  const root = new El(doc);
  return { hud: new Hud(root as unknown as HTMLElement), root };
}

const classes = (e: El): string[] => e.kids.map((k) => k.className);

/** A guide of one step now, as the story's objective gives it. */
const nowGuide = (text: string, title = 'The rescue'): Guide =>
  ({ title, label: 'Now', steps: [{ text, state: 'now' }], how: null, target: null, source: 'story', mission: null });

/** The text of the card's step rows that show. */
const stepsShown = (root: El): string[] =>
  root.find('hud-guide-steps')!.kids.filter((k) => !k.hidden).map((k) => k.find('hud-guide-step-text')!.textContent);

test('the sprint restart mark stays fixed as the bar drains and fills, even on a fed day', () => {
  const { hud, root } = built();
  const bar = root.find('hud-stamina')!;
  const mark = bar.find('hud-stamina-tick');
  expect(mark?.style.left).toBe('15%');
  for (const stamina of [0.95, 0.1, 0, 0.3]) {
    hud.update({ ...state(null), stamina, fed: true });
    expect(bar.classes.has('fed')).toBe(true);
    expect(bar.find('hud-meter-fill')!.style.transform).toBe(`scaleX(${stamina.toFixed(3)})`);
    expect(mark!.style.left).toBe('15%');
  }
});

test('exhaustion explains how to release sprint on each input even when the bar has refilled', () => {
  const { hud, root } = built();
  hud.update({ ...state(null), winded: true, stamina: 0 });
  const hint = root.find('hud-movement');
  expect(hint?.textContent).toMatch(/winded.*release shift/i);
  expect(hint!.hidden).toBe(false);
  hud.update({ ...state(null), winded: true, touch: true, stamina: 1 });
  expect(hint!.textContent).toMatch(/winded.*ring/i);
  expect(hint!.textContent).not.toMatch(/shift/i);
  const bar = root.find('hud-stamina')!;
  expect(bar.classes.has('full')).toBe(false);
  expect(bar.find('hud-meter-fill')!.style.transform).toBe('scaleX(1.000)');
  hud.update({ ...state(null), winded: false });
  expect(hint!.hidden).toBe(true);
  expect(bar.classes.has('full')).toBe(true);
});

test('the jump range follows the available wall-top jump, clearing on take-off or a stop', () => {
  const { hud, root } = built();
  const hint = root.find('hud-movement');
  expect(hint?.hidden).toBe(true);
  hud.update({ ...state(null), jumpCells: 2 });
  expect(hint!.hidden).toBe(false);
  expect(hint!.textContent).toMatch(/jump.*2 cells/i);
  hud.update({ ...state(null), jumpCells: 3 });
  expect(hint!.textContent).toMatch(/jump.*3 cells/i);
  hud.update({ ...state(null), jumpCells: 0 });
  expect(hint!.hidden).toBe(true);
});

test("the HUD's corner stacks hold their parts in order, and the task panel and mini map mount into theirs", () => {
  const { root } = built();
  // As GameUi builds them: the HUD first, then the mini map and the task panel.
  new MiniMap(root as unknown as HTMLElement, () => {});
  new TaskHud(root as unknown as HTMLElement);
  expect(classes(root)).toEqual([
    'hud-compass hud-chip', 'hud-stack hud-stack-tl', 'hud-stack hud-stack-tr', 'hud-stack hud-prompt-group', 'hud-stack hud-bottom', 'toast',
  ]);
  const [, tl, tr, promptGroup, bottom] = root.kids;
  expect(classes(tl)).toEqual(['hud-day hud-chip', 'hud-objective hud-chip', 'hud-pin hud-chip', 'hud-glow hud-chip', 'hud-duty hud-chip', 'task-hud hud-chip']);
  expect(classes(tr)).toEqual(['hud-pages hud-chip', 'mini-map']);
  expect(classes(promptGroup)).toEqual(['hud-meter hud-story-meter', 'prompt']);
  expect(classes(bottom)).toEqual(['hud-meter hud-hide', 'hud-crouch hud-chip', 'hud-movement hud-chip', 'hud-meter hud-stamina', 'hud-items hud-chip']);
  // The clock chip: the dial, then the day over the countdown. The Today card (ui/guideCard): its label, title, steps,
  // the task's bar, and the foot with the key and the where line.
  expect(classes(root.find('hud-clock-text')!)).toEqual(['hud-day-text', 'hud-countdown', 'hud-build-bar']);
  expect(classes(root.find('hud-objective')!)).toEqual([
    'hud-field-tip', 'hud-objective-label', 'hud-objective-text', 'hud-guide-steps', 'hud-guide-bar', 'hud-guide-foot',
    'hud-field-lead', 'hud-field-mystery',
  ]);
  expect(classes(root.find('hud-guide-foot')!)).toEqual(['hud-guide-how', 'hud-guide-where']);
  expect(classes(root.find('prompt')!)).toEqual(['prompt-key', 'prompt-verb']);
});

test("BS-2, R24: every part of the HUD is one a filming scene puts away, in either view: the Oil meter, the clock, the compass, the pages, the map, the gun's chips, the prompt, the toast", () => {
  const { root } = built();
  // As GameUi builds them into the run's UI: the HUD, the mini map and the task panel into its stacks, then the gun's.
  new MiniMap(root as unknown as HTMLElement, () => {});
  new TaskHud(root as unknown as HTMLElement);
  new GunHud(root as unknown as HTMLElement);
  const away = filmedAway();
  // Each of the run UI's children these build is named by the rule, so none is left on the film.
  expect(root.kids).toHaveLength(7);
  for (const part of root.kids) expect(part.className.split(' ').some((c) => away.includes(c)), part.className).toBe(true);
  // And each piece sits in a part that goes: none is mounted on the run's UI by itself, where the rule would miss it.
  const inAway = (cls: string): boolean => root.kids.some((part) => part.className.split(' ').some((c) => away.includes(c)) && part.find(cls) !== undefined);
  for (const piece of [
    'hud-story-meter', 'hud-day', 'hud-objective', 'hud-pin', 'hud-glow', 'hud-duty', 'task-hud', 'hud-compass', 'hud-pages', 'mini-map',
    'gun-cross', 'gun-bullets', 'gun-aim', 'gun-hint', 'prompt', 'hud-hide', 'hud-crouch', 'hud-movement', 'hud-stamina', 'hud-items', 'toast',
  ]) expect(inAway(piece), piece).toBe(true);
  expect(away).toContain('crosshair'); // GameUi's own, the dot the gun's ring stands in for
});

test('the countdown writes only when its text changes, at most once a second, and warns at dusk', () => {
  const { hud, root } = built();
  const countdown = root.find('hud-countdown')!;
  let writes = 0;
  let text = '';
  Object.defineProperty(countdown, 'textContent', { get: () => text, set: (v: string) => ((text = v), writes++) });
  const at = (phase: HudState['phase'], seconds: number): HudState =>
    ({ ...state(null), phase, phaseProgress: seconds / ({ day: CONFIG.DAY, dusk: CONFIG.DUSK, night: CONFIG.NIGHT, dawn: CONFIG.DAWN })[phase] });

  hud.update(at('day', 410));
  expect([text, countdown.hidden, writes]).toEqual(['Dusk in 3:10', false, 1]);
  hud.update(at('day', 410.2)); // 0.2 s on, the same second
  hud.update(at('day', 410.9));
  expect(writes).toBe(1);
  hud.update(at('day', 411));
  expect([text, writes]).toEqual(['Dusk in 3:09', 2]);
  expect(countdown.classes.has('warn')).toBe(false);
  hud.update(at('dusk', 18));
  expect([text, countdown.classes.has('warn')]).toEqual(['Gates close in 0:27', true]);
  hud.update(at('night', 0));
  expect([text, countdown.classes.has('warn')]).toEqual(['Dawn in 2:30', false]);
});

test("the dev's clock (§17.2): the day and time over the line to the next build, the bar with its three ticks, written on change", () => {
  const { hud, root } = built();
  const head = root.find('hud-day-text')!, line = root.find('hud-countdown')!, bar = root.find('hud-build-bar')!;
  hud.update(state(null));
  expect([head.textContent, bar.hidden]).toEqual(['Day 1', true]); // no dev clock: the old chip
  hud.update({ ...state(null), clock: hudClock(tpAt(3, '18:00')) });
  expect([head.textContent, line.textContent, line.classes.has('warn'), bar.hidden]).toEqual(['DAY 3 · 18:00', 'next build 21:00 · 1:00', true, false]);
  const ticks = bar.kids.filter((k) => k.className.startsWith('hud-build-tick'));
  expect(ticks.map((k) => [k.className, k.style.left])).toEqual([['hud-build-tick', '62.50%'], ['hud-build-tick', '75.00%'], ['hud-build-tick pink', '87.50%']]);
  expect(bar.find('hud-build-fill')!.style.transform).toBe('scaleX(0.500)');
  let writes = 0;
  const fill = bar.find('hud-build-fill')!;
  const style = fill.style;
  let tf = style.transform!;
  Object.defineProperty(style, 'transform', { get: () => tf, set: (v: string) => ((tf = v), writes++) });
  hud.update({ ...state(null), clock: hudClock(tpAt(3, '18:00')) });
  expect(writes).toBe(0);
  hud.update({ ...state(null), clock: hudClock({ day: 7, phase: 'night', t: 2 }) });
  expect([line.textContent, bar.classes.has('building'), ticks[0]!.textContent, ticks[0]!.className]).toEqual(['building…', true, 'release', 'hud-build-tick labelled']);
  expect(head.textContent).toMatch(/^DAY 7 · 21:\d\d$/);
  hud.update({ ...state(null), clock: hudClock(tpAt(7, '23:00'), true) });
  expect([line.hidden, bar.classes.has('building')]).toEqual([true, false]);
});

test('the countdown hides while the story holds the night, and comes back when it lets go', () => {
  const { hud, root } = built();
  const countdown = root.find('hud-countdown')!;
  const night = (clockHeld?: boolean): HudState => ({ ...state(null), phase: 'night', phaseProgress: 148 / CONFIG.NIGHT, clockHeld });
  hud.update(night(true));
  expect(countdown.hidden).toBe(true);
  hud.update(night());
  expect([countdown.hidden, countdown.textContent]).toEqual([false, 'Dawn in 0:02']);
  hud.update(night(true));
  expect(countdown.hidden).toBe(true);
});

test('a prompt splits into keycap and verb; a touch prompt, and the dark panel, have no key', () => {
  expect(promptParts('E  Talk to Mara')).toEqual({ key: 'E', verb: 'Talk to Mara' });
  expect(promptParts('Talk to Mara')).toEqual({ key: null, verb: 'Talk to Mara' });
  expect(promptParts('The panel is dark (3/6 pages)')).toEqual({ key: null, verb: 'The panel is dark (3/6 pages)' });

  const { hud, root } = built();
  const prompt = root.find('prompt')!, key = root.find('prompt-key')!, verb = root.find('prompt-verb')!;
  expect(prompt.hidden).toBe(true);
  hud.update({ ...state(null), prompt: 'E  Take the page' });
  expect([prompt.hidden, key.hidden, key.textContent, verb.textContent]).toEqual([false, false, 'E', 'Take the page']);
  hud.update({ ...state(null), prompt: 'Take the page' });
  expect([prompt.hidden, key.hidden, verb.textContent]).toEqual([false, true, 'Take the page']);
  hud.update(state(null));
  expect(prompt.hidden).toBe(true);
});

test('no guide hides the whole card, label and all', () => {
  const { hud, root } = built();
  const card = root.find('hud-objective')!;
  hud.update({ ...state(null), guide: nowGuide('Find the door.') });
  expect([card.hidden, root.find('hud-objective-label')!.textContent, root.find('hud-objective-text')!.textContent, stepsShown(root)])
    .toEqual([false, 'Now', 'The rescue', ['Find the door.']]);
  hud.update({ ...state(null), guide: null });
  expect(card.hidden).toBe(true);
  hud.update(state(null)); // as before the guide: no card
  expect(card.hidden).toBe(true);
});

test('the HUD draws the card, meter and items only when given', () => {
  const { hud, root } = built();
  const objective = root.find('hud-objective')!;
  const meter = root.find('hud-story-meter')!;
  const items = root.find('hud-items')!;

  // Nothing given, as in every game before the story speaks: all three stay hidden.
  hud.update(state(null));
  expect([objective.hidden, meter.hidden, items.hidden]).toEqual([true, true, true]);
  hud.update(state({ objective: null, meter: null, items: null }));
  expect([objective.hidden, meter.hidden, items.hidden]).toEqual([true, true, true]);

  hud.update({ ...state({ objective: 'Ask Ewan to build the fire.', meter: { label: 'Listening', value: 0.4 }, items: 'Core 1' }), guide: nowGuide('Ask Ewan to build the fire.') });
  expect([objective.hidden, meter.hidden, items.hidden]).toEqual([false, false, false]);
  expect(stepsShown(root)).toEqual(['Ask Ewan to build the fire.']);
  expect(meter.find('hud-meter-label')!.textContent).toBe('Listening');
  expect(meter.find('hud-meter-fill')!.style.transform).toBe('scaleX(0.400)');
  expect(items.textContent).toBe('Core 1');

  // Only the card: the meter and items hide again; a meter value past 1 is held at the bar's end.
  hud.update({ ...state({ objective: 'Find the door.', meter: null, items: null }), guide: nowGuide('Find the door.') });
  expect([objective.hidden, meter.hidden, items.hidden]).toEqual([false, true, true]);
  hud.update(state({ objective: null, meter: { label: 'Listening', value: 7 }, items: null }));
  expect([objective.hidden, meter.hidden]).toEqual([true, false]);
  expect(meter.find('hud-meter-fill')!.style.transform).toBe('scaleX(1.000)');
});

test('the stirring meter includes the immediate response even when the guide is hidden', () => {
  const { hud, root } = built();
  const label = root.find('hud-story-meter')!.find('hud-meter-label')!;
  hud.update(state({ objective: null, meter: { label: 'Stirring', value: 0.02 }, items: null }));
  expect(label.textContent).toBe('Stirring · Stop. Lights off.');
  hud.update(state({ objective: null, meter: { label: 'Oil', value: 0.83 }, items: null }));
  expect(label.textContent).toBe('Oil');
});

test('the story meter writes only on change, and a label holding a bar is kept whole', () => {
  const { hud, root } = built();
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

test("BS-8: pinParts splits the pin's line into what may be cut and what never is: the stars, the title's first word, the marker and the distance stay", () => {
  expect(pinParts('★★★★★ Twenty bullets', null)).toEqual({ stars: 5, first: 'Twenty', rest: ' bullets', mark: '', place: '', sep: '', far: '' });
  expect(pinParts('★★ Lio: a driving lesson', '↗ The truck, by the workshop · 120 m')).toEqual({
    stars: 2, first: 'Lio:', rest: ' a driving lesson', mark: ' · ↗ ', place: 'The truck, by the workshop', sep: ' · ', far: '120 m',
  });
  // Under the where line's HERE there is no arrow: the dot alone leads to the place.
  expect(pinParts('★★★★ The council', 'Rook, at the fire · here')).toEqual({
    stars: 4, first: 'The', rest: ' council', mark: ' · ', place: 'Rook, at the fire', sep: ' · ', far: 'here',
  });
  // No stars, a title of one word, and a place with a dot of its own: the distance is what follows the last dot.
  expect(pinParts('Rest', '← Zone C · the collapsed arch · 300 m')).toEqual({
    stars: 0, first: 'Rest', rest: '', mark: ' · ← ', place: 'Zone C · the collapsed arch', sep: ' · ', far: '300 m',
  });
  // A where line with no distance is all place, with no dot after it.
  expect(pinParts('Rest', '← the shelter')).toMatchObject({ mark: ' · ← ', place: 'the shelter', sep: '', far: '' });
  // Every card's own line (pinLine) and the where line to its place (whereText), far in each direction and here: the
  // parts are the card's, and read one after another they are the line as it was written.
  const joined = (p: ReturnType<typeof pinParts>): string => `${'★'.repeat(p.stars)}${p.stars > 0 ? ' ' : ''}${p.first}${p.rest}${p.mark}${p.place}${p.sep}${p.far}`;
  const player = { x: 0, z: 0 };
  let seen = 0;
  for (const m of MISSIONS) {
    const card = missionCard(GRAPH.def(m.id)), text = pinLine(card);
    for (const [x, z] of [[0, -400], [300, 300], [-1015, 0], [0, 0.5]]) {
      const where = whereText({ x, z, label: card.where }, player, 0), p = pinParts(text, where);
      expect([p.stars, p.first + p.rest, p.place], text).toEqual([card.stars, card.title, card.where]);
      expect(p.first, text).not.toContain(' ');
      expect(joined(p)).toBe(`${text} · ${where}`);
      if (p.far !== 'here') expect(ARROWS.map((a) => ` · ${a} `), where).toContain(p.mark);
      else expect(p.mark).toBe(' · ');
      // The place's name and the dot after it are one piece, which a short screen leaves out whole (10-compact.css):
      // what is left still reads, ` · ↗ 120 m` or ` · here`, with one dot and no gap.
      expect(p.sep).toBe(' · ');
      expect(p.mark + p.far, where).toMatch(/^ · (?:[↑↗→↘↓↙←↖] \d+ m|here)$/);
      seen++;
    }
    expect(joined(pinParts(text, null))).toBe(text);
  }
  expect(seen).toBeGreaterThan(100);
});

test('the pinned mission shows on one line under the Today card, each part of it in its own box: the stars, the title in two, then the marker, the place with its dot, and how far (UI-9, BS-8)', () => {
  const { hud, root } = built();
  const pin = root.find('hud-pin')!;
  const parts = ['stars', 'first', 'rest', 'mark', 'place', 'sep', 'far'].map((c) => root.find(`hud-pin-${c}`)!);
  // The place's name and the dot after it share a box, and that box shares one with how far: a short screen leaves the
  // name out whole, with its dot, and how far closes up to the marker (10-compact.css). In the page's own order they
  // are still the line as it is read.
  const tail = root.find('hud-pin-tail')!, named = root.find('hud-pin-named')!;
  expect(pin.kids).toEqual([...parts.slice(0, 4), tail]);
  expect(tail.kids).toEqual([named, parts[6]]);
  expect(named.kids).toEqual([parts[4], parts[5]]);
  const texts = (): string[] => parts.map((e) => e.textContent);
  // No pin given: hidden.
  hud.update(state(null));
  expect(pin.hidden).toBe(true);
  hud.update({ ...state(null), pin: { text: '★★★ Late from the maze', where: "↗ Ivo's cache · 40 m" } });
  expect(pin.hidden).toBe(false);
  // Read together they are the one line, `★★★ Late from the maze · ↗ Ivo's cache · 40 m`; apart, so that the stylesheet
  // cuts only the title's end and then the place's, and the rest is always read (hudLayout.test.ts).
  expect(texts()).toEqual(['★★★ ', 'Late', ' from the maze', ' · ↗ ', "Ivo's cache", ' · ', '40 m']);
  expect(texts().join('')).toBe("★★★ Late from the maze · ↗ Ivo's cache · 40 m");
  // The stars as a number, for the short screen's chip to show in place of the row (10-compact.css).
  expect(pin.attrs['data-count']).toBe('3★ ');
  hud.update({ ...state(null), pin: { text: '★★★★★ Twenty bullets', where: null } });
  expect(texts()).toEqual(['★★★★★ ', 'Twenty', ' bullets', '', '', '', '']);
  expect(pin.attrs['data-count']).toBe('5★ ');
  expect(pin.hidden).toBe(false);
  // A line with no stars has no number either.
  hud.update({ ...state(null), pin: { text: 'Rest', where: 'the shelter · here' } });
  expect(texts()).toEqual(['', 'Rest', '', ' · ', 'the shelter', ' · ', 'here']);
  expect(pin.attrs['data-count']).toBe('');
  hud.update({ ...state(null), pin: null });
  expect(pin.hidden).toBe(true);
  hud.update({ ...state(null), pin: { text: '★ The six glyphs', where: null } });
  hud.update(state(null));
  expect(pin.hidden).toBe(true);
});

test('while the roots glow the HUD says so under the pin; false, or no glow given, hides the line (spec 7.2)', () => {
  const { hud, root } = built();
  const line = root.find('hud-glow')!;
  hud.update(state(null));
  expect(line.hidden).toBe(true);
  hud.update({ ...state(null), glow: true });
  expect(line.hidden).toBe(false);
  expect(line.textContent).toBe('The roots are glowing.');
  hud.update({ ...state(null), glow: false });
  expect(line.hidden).toBe(true);
  hud.update({ ...state(null), glow: true });
  hud.update(state(null));
  expect(line.hidden).toBe(true);
});

test('beta 15b: the pages chip counts out of pagesOf when given (page 7 printed), else the build six', () => {
  const { hud, root } = built();
  hud.update({ ...state(null), pages: 2 });
  expect(root.find('hud-pages')!.textContent).toBe('Pages 2 / 6');
  hud.update({ ...state(null), pages: 7, pagesOf: 7 });
  expect(root.find('hud-pages')!.textContent).toBe('Pages 7 / 7');
});

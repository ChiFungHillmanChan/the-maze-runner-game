import { expect, test } from 'vitest';
import type { Guide } from '../../src/game/guide';
import { CARD_STEPS, GuideCard, howParts, howShown } from '../../src/ui/guideCard';
import { Hud, type HudState } from '../../src/ui/hud';
import { TaskHud, type TaskPanelState } from '../../src/ui/taskHud';

// The HUD's Today card (ui/guideCard) on a stand-in DOM (Node has none, and the repo runs no jsdom): what it shows for a
// guide, that it writes only what changed, that no guide hides it, and that the task panel hides while it shows a task.

/** Every write to an element's text, hidden or class, across the whole stand-in DOM. */
let writes = 0;

/**
 * Just enough of an element for the card, the HUD and the task panel: its class, text and hidden (each write counted),
 * style, children, the classes toggled, and the one query the task panel makes (`:scope > .x`, a child by class).
 */
class El {
  private text = '';
  private hid = false;
  private cls = '';
  readonly style: Record<string, string> = {};
  readonly kids: El[] = [];
  readonly classes = new Set<string>();
  readonly classList = {
    toggle: (c: string, on?: boolean) => ((on ?? !this.classes.has(c)) ? this.classes.add(c) : this.classes.delete(c)),
    add: (c: string) => this.classes.add(c),
    remove: (c: string) => this.classes.delete(c),
  };
  constructor(readonly ownerDocument: unknown) {}
  get textContent(): string { return this.text; }
  set textContent(v: string) { this.text = v; writes++; }
  get hidden(): boolean { return this.hid; }
  set hidden(v: boolean) { this.hid = v; writes++; }
  get className(): string { return this.cls; }
  set className(v: string) { this.cls = v; writes++; }
  appendChild(c: El): El {
    this.kids.push(c);
    return c;
  }
  append(...cs: El[]): void {
    this.kids.push(...cs);
  }
  setAttribute(): void {}
  getContext(): object {
    return {};
  }
  addEventListener(): void {}
  querySelector(selector: string): El | null {
    const child = /^:scope > \.([\w-]+)$/.exec(selector);
    if (!child) throw new Error(`the stand-in answers only ':scope > .class', not ${selector}`);
    return this.kids.find((k) => k.className.split(' ').includes(child[1])) ?? null;
  }
  find(className: string): El | undefined {
    return this.className.split(' ').includes(className) ? this : this.kids.map((k) => k.find(className)).find((k) => k);
  }
  /** Whether this element and every one above it to `root` shows. */
  shows(root: El): boolean {
    const up = (e: El): El[] | null => {
      if (e === this) return [e];
      for (const k of e.kids) {
        const p = up(k);
        if (p) return [e, ...p];
      }
      return null;
    };
    return (up(root) ?? []).every((e) => !e.hidden);
  }
}

const fakeDoc = (): { createElement(): El; createElementNS(): El } => {
  const doc = { createElement: () => new El(doc), createElementNS: () => new El(doc) };
  return doc;
};

const FELL: Guide = {
  title: 'Woodcutting with Bram', label: 'Today', source: 'task', mission: null, how: 'E', target: { x: -12, z: 50, label: 'woodpile' },
  steps: [
    { text: 'Hold E to chop the trunk of the tree', state: 'done' },
    { text: 'Carry the logs from the tree to the woodpile', state: 'now', count: '1 / 2' },
    { text: 'Split the logs to the beat at the woodpile', state: 'todo' },
  ],
};
const PANEL: TaskPanelState = {
  title: 'Felling a tree', step: 'Step 2 of 3', prompt: 'Carry it to the woodpile', count: '1 / 2', fill: 0.5, beat: null, inBeat: false, flash: null,
};

function card(): { card: GuideCard; root: El } {
  const c = new GuideCard(fakeDoc() as unknown as Document);
  return { card: c, root: c.root as unknown as El };
}

/** What the card shows, as a reader sees it: the parts not hidden. */
function seen(root: El) {
  const rows = root.find('hud-guide-steps')!.kids.filter((k) => !k.hidden);
  return {
    label: root.find('hud-objective-label')!.textContent,
    title: root.find('hud-objective-text')!.textContent,
    steps: rows.map((r) => [r.className, r.find('hud-guide-step-text')!.textContent, r.find('hud-guide-step-count')!.hidden ? '' : r.find('hud-guide-step-count')!.textContent, !r.find('hud-guide-beat')!.hidden]),
    how: root.find('hud-guide-how')!.shows(root) ? root.find('hud-guide-key')!.textContent : null,
    where: root.find('hud-guide-where')!.shows(root) ? root.find('hud-guide-where')!.textContent : null,
    bar: root.find('hud-guide-bar')!.shows(root),
  };
}

test('the card shows the label, the title, each step as done, now or to come, the count, the key and the where line', () => {
  const { card: c, root } = card();
  expect(root.hidden).toBe(true); // nothing until a guide
  expect(root.className).toBe('hud-objective hud-chip'); // the objective card's classes: its layout and step-aside hold
  c.update(FELL, '↙ woodpile · 50 m', PANEL);
  expect(root.hidden).toBe(false);
  expect(seen(root)).toEqual({
    label: 'Today', title: 'Woodcutting with Bram',
    steps: [
      ['hud-guide-step done', 'Hold E to chop the trunk of the tree', '', false],
      ['hud-guide-step now', 'Carry the logs from the tree to the woodpile', '1 / 2', false],
      ['hud-guide-step todo', 'Split the logs to the beat at the woodpile', '', false],
    ],
    how: 'E', where: '↙ woodpile · 50 m', bar: true,
  });
  expect(root.find('hud-guide-fill')!.style.transform).toBe('scaleX(0.500)');
  // A rhythm step now: its beat dot shows, and pulses with the panel's beat.
  const split: Guide = { ...FELL, how: 'E to the beat', steps: [
    { ...FELL.steps[0] }, { text: FELL.steps[1].text, state: 'done' }, { text: FELL.steps[2].text, state: 'now', count: '3 / 20', beat: true },
  ] };
  c.update(split, '↓ woodpile · here', { ...PANEL, beat: 1, inBeat: true });
  expect(seen(root).steps[2]).toEqual(['hud-guide-step now', 'Split the logs to the beat at the woodpile', '3 / 20', true]);
  expect(root.find('hud-guide-how')!.kids.map((k) => [k.textContent, k.hidden])).toEqual([['', true], ['E', false], ['to the beat', false]]);
  const dot = root.find('hud-guide-steps')!.kids[2].find('hud-guide-beat')!;
  expect([dot.classes.has('on'), dot.style.opacity]).toEqual([true, '1.00']);
  // One step, no key, no place: the rest hides.
  c.update({ title: 'Free time', label: 'Today', source: 'free', mission: null, how: null, target: null, steps: [{ text: 'Talk to people, eat, or rest', state: 'now' }] }, null, PANEL);
  expect(seen(root)).toMatchObject({ title: 'Free time', steps: [['hud-guide-step now', 'Talk to people, eat, or rest', '', false]], how: null, where: null, bar: false });
  expect(root.find('hud-guide-foot')!.hidden).toBe(true);
  expect(root.find('hud-guide-steps')!.kids).toHaveLength(CARD_STEPS);
});

test('the card writes only what changed: the same guide again, or an equal one, writes nothing', () => {
  const { card: c, root } = card();
  c.update(FELL, '↙ woodpile · 50 m', PANEL);
  writes = 0;
  c.update(FELL, '↙ woodpile · 50 m', PANEL);
  c.update({ ...FELL, steps: FELL.steps.map((s) => ({ ...s })) }, '↙ woodpile · 50 m', { ...PANEL }); // worked out again, the same
  expect(writes).toBe(0);
  // A new where line: that line alone.
  c.update(FELL, '↙ woodpile · 45 m', PANEL);
  expect(writes).toBe(1);
  // The count moves on: that count alone.
  writes = 0;
  c.update({ ...FELL, steps: [FELL.steps[0], { ...FELL.steps[1], count: '2 / 2' }, FELL.steps[2]] }, '↙ woodpile · 45 m', PANEL);
  expect(writes).toBe(1);
  expect(seen(root).steps[1][2]).toBe('2 / 2');
});

test('no guide hides the whole card, and a guide brings it back as it was', () => {
  const { card: c, root } = card();
  c.update(FELL, '↙ woodpile · 50 m', PANEL);
  c.update(null, '↙ woodpile · 50 m', PANEL);
  expect(root.hidden).toBe(true);
  c.update(FELL, '↙ woodpile · 50 m', PANEL);
  expect(root.hidden).toBe(false);
  expect(seen(root).where).toBe('↙ woodpile · 50 m');
});

test('the plain Use key is on the card only while it would do something; a task keeps its own, and so does every other key', () => {
  // First-time players pressed E at people, boards and walls that did not answer yet, for the card said E (round 6).
  const { card: c, root } = card();
  const go: Guide = { ...FELL, source: 'todo', how: 'E' };
  c.update(go, 'Rook · here', null, false, false);
  expect(seen(root)).toMatchObject({ how: null, where: 'Rook · here' });
  c.update(go, 'Rook · here', null, false, true); // the same guide: only the prompt came up
  expect(seen(root).how).toBe('E');
  writes = 0;
  c.update(go, 'Rook · here', null, false, true);
  expect(writes).toBe(0);
  c.update(go, 'Rook · here', null, false, false);
  expect(seen(root).how).toBe(null);
  for (const how of ['Use', 'Read', 'Work']) expect(howShown({ ...go, how }, false), how).toBe(null);
  for (const how of ['W A S D', 'J', 'Journal', 'Hold E']) expect(howShown({ ...go, how }, false), how).toBe(how);
  expect(howShown(FELL, false)).toBe(FELL.how);
  expect(howShown(null, true)).toBe(null);
});

test('the key splits round a standalone E; a touch verb is the cap itself', () => {
  expect(howParts('E')).toEqual({ pre: '', key: 'E', post: '' });
  expect(howParts('Hold E')).toEqual({ pre: 'Hold', key: 'E', post: '' });
  expect(howParts('E to the beat')).toEqual({ pre: '', key: 'E', post: 'to the beat' });
  expect(howParts('Take logs')).toEqual({ pre: '', key: 'Take logs', post: '' });
  expect(howParts('Put down')).toEqual({ pre: '', key: 'Put down', post: '' });
});

const hudState = (over: Partial<HudState>): HudState => ({
  yaw: 0, stamina: 1, day: 1, phase: 'day', phaseProgress: 0, pages: 0, prompt: null, toast: null, crouched: false, fed: false, duty: null, story: null,
  ...over,
});

test('sprinting folds routine guidance while preserving the live task, urgent directions and overlays', () => {
  const root = new El(fakeDoc());
  const hud = new Hud(root as unknown as HTMLElement);
  const card = root.find('hud-objective')!;
  const guide: Guide = { ...FELL, source: 'duty' };
  const route = { guide, where: '↙ woodpile · 50 m' };
  hud.update(hudState({ ...route, compactGuide: true }));
  expect(card.classes.has('minimized')).toBe(true);
  expect(seen(card).where).toBe('↙ woodpile · 50 m');
  hud.update(hudState({ ...route, compactGuide: false }));
  expect(card.classes.has('minimized')).toBe(false);
  expect(seen(card).how).toBe(null); // no prompt up: E would do nothing yet
  hud.update(hudState({ ...route, prompt: 'E  Work', compactGuide: false }));
  expect(seen(card).how).toBe('E');
  hud.update(hudState({ guide: FELL, task: PANEL, compactGuide: true }));
  expect(card.classes.has('minimized')).toBe(false);
  expect(seen(card).bar).toBe(true);
  for (const source of ['story', 'home'] as const) {
    hud.update(hudState({ guide: { ...guide, label: 'Now', source }, compactGuide: true }));
    expect(card.classes.has('minimized')).toBe(false);
  }
  hud.update(hudState({ guide: null, compactGuide: true }));
  expect(card.hidden).toBe(true);
});

test('the task panel hides while the card shows the task, keeps what it is shown for the card, and comes back after', () => {
  const root = new El(fakeDoc());
  const hud = new Hud(root as unknown as HTMLElement);
  const panel = new TaskHud(root as unknown as HTMLElement);
  const panelEl = root.find('task-hud')!;
  panel.show(PANEL);
  expect(panelEl.hidden).toBe(false);
  panel.absorb(true);
  hud.update(hudState({ guide: FELL, where: '↙ woodpile · 50 m', task: panel.state }));
  expect([panelEl.hidden, root.find('hud-objective')!.hidden]).toEqual([true, false]);
  // The duty system shows the panel every drawn frame: it stays hidden, and what it is shown feeds the card.
  panel.show({ ...PANEL, fill: 0.75 });
  expect(panelEl.hidden).toBe(true);
  expect(panel.state?.fill).toBe(0.75);
  hud.update(hudState({ guide: FELL, where: '↙ woodpile · 50 m', task: panel.state }));
  expect(root.find('hud-guide-fill')!.style.transform).toBe('scaleX(0.750)');
  // The card lets go (a story objective comes first): the panel is back with what it was last shown.
  panel.absorb(false);
  expect(panelEl.hidden).toBe(false);
  expect(panelEl.find('task-hud-fill')!.style.transform).toBe('scaleX(0.750)');
  panel.show(null);
  panel.absorb(true);
  panel.absorb(false);
  expect(panelEl.hidden).toBe(true); // no task: nothing to come back
});

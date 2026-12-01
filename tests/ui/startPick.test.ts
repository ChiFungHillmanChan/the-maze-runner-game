import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { PlayerBody, SaveData, Settings } from '../../src/core/save';
import { menuStarts, type MenuStartDeps } from '../../src/ui/menuStarts';
import { PICK_COPY, StartPick, pickForNew, pickForSave, type PickDeps, type StartChoice } from '../../src/ui/startPick';
import { source } from '../dev/mainPages';

// The start pick on just enough of a DOM to build it and click it (Node has none).

class El {
  className = '';
  textContent = '';
  hidden = false;
  inert = false;
  disabled = false;
  type = '';
  readonly attrs: Record<string, string> = {};
  kids: El[] = [];
  parent: El | null = null;
  private readonly listeners = new Map<string, ((e: { stopPropagation(): void; key?: string }) => void)[]>();
  constructor(readonly ownerDocument: Doc, readonly tag = 'div') {}
  get children(): El[] {
    return this.kids;
  }
  setAttribute(k: string, v: string): void {
    this.attrs[k] = v;
  }
  appendChild(c: El): El {
    c.parent = this;
    this.kids.push(c);
    return c;
  }
  append(...cs: (El | string)[]): void {
    for (const c of cs) this.appendChild(typeof c === 'string' ? Object.assign(new El(this.ownerDocument, '#text'), { textContent: c }) : c);
  }
  addEventListener(type: string, fn: (e: { stopPropagation(): void; key?: string }) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  focus(): void {}
  /** A browser's click: nothing on a disabled button, and nothing on a hidden layer's. */
  click(): void {
    if (this.disabled) return;
    for (const fn of this.listeners.get('click') ?? []) fn({ stopPropagation() {} });
  }
  fire(type: string, key?: string): void {
    for (const fn of this.listeners.get(type) ?? []) fn({ stopPropagation() {}, key });
  }
  all(): El[] {
    return this.kids.flatMap((k) => [k, ...k.all()]);
  }
}
interface Doc {
  createElement(tag: string): El;
  activeElement: null;
  fire(type: string, key?: string): void;
}

beforeAll(() => vi.stubGlobal('HTMLElement', class {})); // Layer.hide asks `instanceof HTMLElement`
afterAll(() => vi.unstubAllGlobals());

let doc: Doc, ui: El, pick: StartPick, done: ReturnType<typeof vi.fn<(c: StartChoice) => void>>;
beforeEach(() => {
  const keys = new El(null as unknown as Doc, 'document');
  doc = { createElement: (tag: string) => new El(doc, tag), activeElement: null, fire: (t, k) => keys.fire(t, k) };
  ui = new El(doc);
  pick = new StartPick(ui as unknown as HTMLElement);
  done = vi.fn<(c: StartChoice) => void>();
});
const root = (): El => ui.kids[0];
const buttonOf = (text: string): El => {
  const hit = root().all().find((e) => e.tag === 'button' && e.textContent === text);
  if (!hit) throw new Error(`no button ${text}`);
  return hit;
};
const pressed = (text: string): string | undefined => buttonOf(text).attrs['aria-pressed'];
const click = (text: string): void => buttonOf(text).click();

test('the card asks man or woman and third or first, with the view pre-selected, no body, and Start waiting for one', () => {
  pick.show({ body: null, view: 'third' }, done);
  expect(root().className).toBe('menu menu-card start-pick');
  expect(pick.isOpen).toBe(true);
  expect(root().all().some((e) => e.textContent === PICK_COPY.title)).toBe(true);
  expect(root().all().some((e) => e.textContent === PICK_COPY.note)).toBe(true);
  expect(pressed(PICK_COPY.third)).toBe('true');
  expect(pressed(PICK_COPY.first)).toBe('false');
  expect([pressed(PICK_COPY.man), pressed(PICK_COPY.woman)]).toEqual(['false', 'false']);
  expect(buttonOf(PICK_COPY.start).disabled).toBe(true);
  expect(buttonOf(PICK_COPY.start).className).toContain('menu-primary');
});

test('the words are the ones the design gave', () => {
  expect(PICK_COPY).toEqual({
    title: 'Who comes up in the cage?', man: 'Man', woman: 'Woman', third: 'Third person', first: 'First person',
    note: 'You can switch the view any time in Settings → Game.', start: 'Start',
  });
});

test('Start hides the card and calls done once, inside its click, with the picked pair', () => {
  pick.show({ body: null, view: 'third' }, done);
  click(PICK_COPY.woman);
  click(PICK_COPY.first);
  expect(pressed(PICK_COPY.woman)).toBe('true');
  expect(pressed(PICK_COPY.man)).toBe('false');
  expect(pressed(PICK_COPY.first)).toBe('true');
  expect(pressed(PICK_COPY.third)).toBe('false');
  expect(buttonOf(PICK_COPY.start).disabled).toBe(false);
  expect(done).not.toHaveBeenCalled();
  click(PICK_COPY.start);
  expect(done).toHaveBeenCalledExactlyOnceWith({ body: 'woman', view: 'first' }); // synchronous: enterRun needs the click's activation
  expect(pick.isOpen).toBe(false);
  click(PICK_COPY.start);
  expect(done).toHaveBeenCalledOnce();
});

test('a click on Start with no body picked does nothing', () => {
  pick.show({ body: null, view: 'third' }, done);
  buttonOf(PICK_COPY.start).fire('click'); // past the disabled flag: the handler holds on its own
  expect(done).not.toHaveBeenCalled();
  expect(pick.isOpen).toBe(true);
});

test('a body given is shown pressed and Start is ready at once', () => {
  pick.show({ body: 'man', view: 'first' }, done);
  expect(pressed(PICK_COPY.man)).toBe('true');
  expect(pressed(PICK_COPY.woman)).toBe('false');
  expect(pressed(PICK_COPY.first)).toBe('true');
  expect(buttonOf(PICK_COPY.start).disabled).toBe(false);
  click(PICK_COPY.start);
  expect(done).toHaveBeenCalledExactlyOnceWith({ body: 'man', view: 'first' });
});

test('shown again, the card starts from the choice it is given, not from the last pick', () => {
  pick.show({ body: null, view: 'third' }, done);
  click(PICK_COPY.woman);
  click(PICK_COPY.first);
  pick.show({ body: null, view: 'third' }, done);
  expect([pressed(PICK_COPY.woman), pressed(PICK_COPY.third)]).toEqual(['false', 'true']);
  expect(buttonOf(PICK_COPY.start).disabled).toBe(true);
});

test('Esc does nothing: the pick has no way back', () => {
  pick.show({ body: null, view: 'third' }, done);
  doc.fire('keydown', 'Escape');
  root().fire('keydown', 'Escape');
  expect(pick.isOpen).toBe(true);
  expect(done).not.toHaveBeenCalled();
  expect(root().all().some((e) => e.tag === 'button' && /back|cancel/i.test(e.textContent))).toBe(false);
});

// The flow around it.

const SAVE = { seed: 7, day: 3 } as unknown as SaveData;

function deps(view: Settings['view'] = 'third') {
  const log: string[] = [];
  const settings = { view } as Settings;
  let picked: ((c: StartChoice) => void) | null = null;
  const show = vi.fn((choice: { body: unknown; view: string }, cb: (c: StartChoice) => void) => {
    log.push('show');
    picked = cb;
    void choice;
  });
  const d: PickDeps = {
    pick: { show },
    settings,
    keepSettings: () => void log.push('keep'),
    stopMeasuring: () => void log.push('stop'),
  };
  return { d, log, settings, show, choose: (c: StartChoice) => picked?.(c) };
}

test('pickForNew stops the measuring before it shows; Start writes the view, keeps the settings, then goes with the body', () => {
  const { d, log, settings, show, choose } = deps('third');
  pickForNew(d, (body) => void log.push(`go:${body}`));
  expect(log).toEqual(['stop', 'show']);
  expect(show).toHaveBeenCalledWith({ body: null, view: 'third' }, expect.any(Function));
  choose({ body: 'woman', view: 'first' });
  expect(log).toEqual(['stop', 'show', 'keep', 'go:woman']);
  expect(settings.view).toBe('first');
});

test('pickForNew pre-selects the view Settings holds', () => {
  const { d, show } = deps('first');
  pickForNew(d, () => {});
  expect(show).toHaveBeenCalledWith({ body: null, view: 'first' }, expect.any(Function));
});

test('pickForSave: a save with a body goes at once, with no pick and no extra stop (enterRun stops it, as today)', () => {
  const { d, show, log } = deps();
  const saved = { ...SAVE, body: 'man' } as SaveData;
  const keep = vi.fn();
  const go = vi.fn();
  pickForSave(d, saved, keep, go);
  expect(go).toHaveBeenCalledExactlyOnceWith(saved);
  expect(show).not.toHaveBeenCalled();
  expect(keep).not.toHaveBeenCalled();
  expect(log).toEqual([]);
});

test('pickForSave: a save without a body asks once, keeps the body, and goes with the kept save', () => {
  const { d, show, log, settings, choose } = deps('third');
  const kept = { ...SAVE, body: 'woman' } as SaveData;
  const keep = vi.fn(() => {
    log.push('keepBody');
    return kept;
  });
  const go = vi.fn(() => void log.push('go'));
  pickForSave(d, SAVE, keep, go);
  expect(show).toHaveBeenCalledWith({ body: null, view: 'third' }, expect.any(Function));
  expect(keep).not.toHaveBeenCalled();
  expect(go).not.toHaveBeenCalled();
  choose({ body: 'woman', view: 'first' });
  expect(keep).toHaveBeenCalledExactlyOnceWith('woman');
  expect(go).toHaveBeenCalledExactlyOnceWith(kept);
  expect(settings.view).toBe('first');
  expect(log).toEqual(['stop', 'show', 'keep', 'keepBody', 'go']);
});

// What is under the pick while it is up, and the pick once a run or the title takes over (M1).

test('while the pick is up, what is up under it (the title, the end screen) takes no focus; it is given back as the pick goes, by Start or by hide', () => {
  const title = ui.appendChild(new El(doc)); // up: the title the pick came over
  const shut = ui.appendChild(Object.assign(new El(doc), { hidden: true })); // the pause menu, down
  const held = ui.appendChild(Object.assign(new El(doc), { inert: true })); // inert already: another's to give back
  pick.show({ body: null, view: 'third' }, done);
  expect([title.inert, shut.inert, held.inert, root().inert]).toEqual([true, false, true, false]);
  click(PICK_COPY.man);
  click(PICK_COPY.start);
  expect(done).toHaveBeenCalledOnce();
  expect([title.inert, shut.inert, held.inert]).toEqual([false, false, true]);
  // Shown again, then hidden from outside (startRun, toTitle): the same, and a stale Start does nothing.
  pick.show({ body: 'woman', view: 'first' }, done);
  expect(title.inert).toBe(true);
  pick.hide();
  expect([pick.isOpen, title.inert, held.inert]).toEqual([false, false, true]);
  click(PICK_COPY.start);
  expect(done).toHaveBeenCalledOnce();
  pick.hide(); // down already: nothing changes
  expect(title.inert).toBe(false);
});

test('main.ts: startRun and toTitle put the pick down, so it is never left over a run or the title (M1)', () => {
  const main = source('main.ts');
  const body = (name: string): string => {
    const start = main.indexOf(`\nfunction ${name}(`);
    expect(start, name).toBeGreaterThan(-1);
    return main.slice(start, main.indexOf('\n}\n', start));
  };
  const run = body('startRun');
  expect(run).toContain('pick.hide();');
  expect(run.indexOf('pick.hide();')).toBeLessThan(run.indexOf('buildRun('));
  expect(body('toTitle')).toContain('pick.hide();');
  // The title's and the end screen's starts are menuStarts', with main.ts's own startRun and enterRun (I4).
  expect(main).toMatch(/const starts = menuStarts\(\{[^]*?\n {2}enterRun,\n {2}startRun,\n/);
  expect(main).toContain('newGame: (s, text) => starts.newGame(s, text),');
  expect(main).toContain('continueGame: (s) => starts.continueGame(s),');
  expect(main).toContain('newGame: () => starts.again(slot, title.seedText),');
  expect(main).not.toMatch(/pickFor(New|Save)\(/);
});

// The menus' starts (ui/menuStarts, I4): the body picked on the real card is the one startRun is given.

function starts(stored: SaveData | null, firstRunDone = true) {
  const log: string[] = [];
  const settings = { view: 'third' } as Settings;
  const runs: Parameters<MenuStartDeps['startRun']>[] = [];
  const kept: [number, PlayerBody][] = [];
  const d: MenuStartDeps = {
    pick: { pick, settings, keepSettings: () => void log.push('keepSettings'), stopMeasuring: () => void log.push('stop') },
    firstStart: (go) => {
      log.push('card');
      if (firstRunDone) go();
    },
    enterRun: (build) => {
      log.push('enter');
      build();
    },
    startRun: (...args) => void runs.push(args),
    seed: (text) => (text === '' ? 99 : Number(text)),
    load: () => stored,
    keepBody: (slot, save, body) => {
      kept.push([slot, body]);
      return { ...save, body };
    },
    lost: () => void log.push('lost'),
  };
  return { s: menuStarts(d), log, runs, kept, settings };
}

test('New Game: the card where due, the pick, then startRun in enterRun with the body and view picked', () => {
  const { s, log, runs, settings } = starts(null);
  s.newGame(2, '12');
  expect(pick.isOpen).toBe(true);
  expect(runs).toEqual([]);
  click(PICK_COPY.woman);
  click(PICK_COPY.first);
  click(PICK_COPY.start);
  expect(runs).toEqual([[2, 12, null, null, 'woman']]);
  expect(settings.view).toBe('first');
  expect(log).toEqual(['card', 'stop', 'keepSettings', 'enter']);
  // Not yet past the first-start card: nothing until its Play.
  const late = starts(null, false);
  late.s.newGame(1, '');
  expect([pick.isOpen, late.log]).toEqual([false, ['card']]);
});

test('Continue: a save with a body runs as saved with no pick; one without asks, keeps the body on the slot, and runs the kept save; a lost save goes back to the title', () => {
  const SAVED = { seed: 7, day: 3, body: 'woman' } as unknown as SaveData;
  const a = starts(SAVED);
  a.s.continueGame(1);
  expect(pick.isOpen).toBe(false);
  expect(a.runs).toEqual([[1, 7, SAVED]]);
  expect(a.runs[0][2]!.body).toBe('woman');
  const BARE = { seed: 8, day: 1 } as unknown as SaveData;
  const b = starts(BARE);
  b.s.continueGame(3);
  expect(pick.isOpen).toBe(true);
  click(PICK_COPY.man);
  click(PICK_COPY.start);
  expect(b.kept).toEqual([[3, 'man']]);
  expect(b.runs).toEqual([[3, 8, { ...BARE, body: 'man' }]]);
  const c = starts(null);
  c.s.continueGame(1);
  expect([pick.isOpen, c.runs, c.log]).toEqual([false, [], ['card', 'lost']]);
});

test("the end screen's New Game: the pick with no card before it, then startRun in the won run's slot with the body picked", () => {
  const { s, log, runs } = starts(null, false); // the card is never asked, done or not
  s.again(2, '');
  expect(pick.isOpen).toBe(true);
  click(PICK_COPY.man);
  click(PICK_COPY.start);
  expect(runs).toEqual([[2, 99, null, null, 'man']]);
  expect(log).toEqual(['stop', 'keepSettings', 'enter']);
});

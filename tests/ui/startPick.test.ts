import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { SaveData, Settings } from '../../src/core/save';
import { PICK_COPY, StartPick, pickForNew, pickForSave, type PickDeps, type StartChoice } from '../../src/ui/startPick';

// The start pick on just enough of a DOM to build it and click it (Node has none).

class El {
  className = '';
  textContent = '';
  hidden = false;
  disabled = false;
  type = '';
  readonly attrs: Record<string, string> = {};
  kids: El[] = [];
  parent: El | null = null;
  private readonly listeners = new Map<string, ((e: { stopPropagation(): void; key?: string }) => void)[]>();
  constructor(readonly ownerDocument: Doc, readonly tag = 'div') {}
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

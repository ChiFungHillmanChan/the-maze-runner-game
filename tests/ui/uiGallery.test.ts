import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { GALLERY_SCREENS, GALLERY_SLOTS, LONG_DEV_LINE, LONG_NAME, LONG_OBJECTIVE, TOASTS_JOINED, mountSettings } from '../../src/dev/uiGalleryFixtures';
import type { Settings } from '../../src/core/save';
import { slotLabel } from '../../src/ui/menus';
import { deletedNow as scrubNow } from '../../src/ui/scrub';
import { BOARD_LINES } from '../../src/story/script/s18';

// The UI gallery's screens (src/dev/uiGalleryFixtures.ts) mount their real classes without throwing, and never touch
// the browser's storage. This project has no DOM library, so the screens mount into a small DOM of the test's own below:
// elements with classes, attributes, children and text, listeners with click bubbling, simple selectors, and a canvas
// whose 2D context draws nothing. Layout reads give 0, as an unlaid page's do.

type Listener = (e: FakeEvent) => void;

class FakeEvent {
  defaultPrevented = false;
  stopped = false;
  target: FakeNode | null = null;
  readonly button = 0;
  readonly pointerId = 1;
  readonly clientX = 0;
  readonly clientY = 0;
  constructor(readonly type: string) {}
  preventDefault(): void {
    this.defaultPrevented = true;
  }
  stopPropagation(): void {
    this.stopped = true;
  }
}

class FakeTarget {
  private readonly listeners = new Map<string, Listener[]>();
  addEventListener(type: string, fn: Listener): void {
    const list = this.listeners.get(type) ?? [];
    if (!list.includes(fn)) list.push(fn);
    this.listeners.set(type, list);
  }
  removeEventListener(type: string, fn: Listener): void {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((f) => f !== fn));
  }
  /** Calls this target's own listeners for `e`. */
  fire(e: FakeEvent): void {
    for (const fn of [...(this.listeners.get(e.type) ?? [])]) fn(e);
  }
  dispatchEvent(e: FakeEvent): boolean {
    this.fire(e);
    return !e.defaultPrevented;
  }
}

class FakeNode extends FakeTarget {
  parentNode: FakeElement | null = null;
  constructor(readonly ownerDocument: FakeDocument) {
    super();
  }
  get textContent(): string {
    return '';
  }
  remove(): void {
    const p = this.parentNode;
    if (!p) return;
    p.childNodes.splice(p.childNodes.indexOf(this), 1);
    this.parentNode = null;
  }
}

class FakeText extends FakeNode {
  constructor(doc: FakeDocument, readonly data: string) {
    super(doc);
  }
  override get textContent(): string {
    return this.data;
  }
}

/** A 2D context that draws nothing: every method is a no-op, every property keeps what it is set to. */
function fakeContext(canvas: FakeElement): unknown {
  const props: Record<string | symbol, unknown> = { canvas };
  const noop = (): undefined => undefined;
  const special: Record<string, unknown> = {
    measureText: (t: string) => ({ width: String(t).length * 7, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }),
    getLineDash: () => [],
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
    createPattern: () => ({ setTransform: noop }),
    getImageData: (_x: number, _y: number, w = 1, h = 1) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
  };
  return new Proxy(props, {
    get: (t, k) => (k in t ? t[k] : typeof k === 'string' && k in special ? special[k] : noop),
    set: (t, k, v) => {
      t[k] = v;
      return true;
    },
  });
}

/** One compound selector: a tag, classes, and [attr] or [attr="value"] tests. */
interface Compound {
  tag: string | null;
  classes: string[];
  attrs: [string, string | null][];
}

function parseCompound(text: string): Compound {
  const c: Compound = { tag: null, classes: [], attrs: [] };
  for (const m of text.matchAll(/([.#]?[\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]/g)) {
    if (m[2]) c.attrs.push([m[2], m[3] ?? null]);
    else if (m[1].startsWith('.')) c.classes.push(m[1].slice(1));
    else if (m[1].startsWith('#')) c.attrs.push(['id', m[1].slice(1)]);
    else c.tag = m[1].toLowerCase();
  }
  return c;
}

class FakeClassList {
  constructor(private readonly el: FakeElement) {}
  private get list(): string[] {
    return this.el.className.split(/\s+/).filter(Boolean);
  }
  private set list(v: string[]) {
    this.el.className = v.join(' ');
  }
  contains(c: string): boolean {
    return this.list.includes(c);
  }
  add(...cs: string[]): void {
    this.list = [...new Set([...this.list, ...cs])];
  }
  remove(...cs: string[]): void {
    this.list = this.list.filter((c) => !cs.includes(c));
  }
  toggle(c: string, force?: boolean): boolean {
    const on = force ?? !this.contains(c);
    if (on) this.add(c);
    else this.remove(c);
    return on;
  }
}

class FakeStyle {
  [k: string]: unknown;
  private readonly custom = new Map<string, string>();
  setProperty(k: string, v: string): void {
    this.custom.set(k, v);
  }
  getPropertyValue(k: string): string {
    return this.custom.get(k) ?? '';
  }
  removeProperty(k: string): string {
    const v = this.getPropertyValue(k);
    this.custom.delete(k);
    return v;
  }
}

class FakeElement extends FakeNode {
  [k: string]: unknown;
  className = '';
  hidden = false;
  disabled = false;
  innerHTMLText = '';
  readonly tagName: string;
  readonly childNodes: FakeNode[] = [];
  readonly style = new FakeStyle();
  readonly dataset: Record<string, string> = {};
  readonly classList = new FakeClassList(this);
  readonly attrs = new Map<string, string>();
  width = 300;
  height = 150;
  clientWidth = 0;
  clientHeight = 0;
  offsetWidth = 0;
  offsetHeight = 0;
  scrollHeight = 0;
  scrollTop = 0;

  constructor(doc: FakeDocument, tag: string) {
    super(doc);
    this.tagName = tag.toUpperCase();
  }

  get children(): FakeElement[] {
    return this.childNodes.filter((n): n is FakeElement => n instanceof FakeElement);
  }
  get parentElement(): FakeElement | null {
    return this.parentNode;
  }
  override get textContent(): string {
    return this.childNodes.map((n) => n.textContent).join('');
  }
  set textContent(v: string | null) {
    for (const n of this.childNodes) n.parentNode = null;
    this.childNodes.length = 0;
    if (v !== null && v !== '') this.append(String(v));
  }
  get innerHTML(): string {
    return this.innerHTMLText;
  }
  set innerHTML(v: string) {
    this.textContent = '';
    this.innerHTMLText = v;
    // The markup is not parsed; one element stands for it, so the pane counts as filled.
    if (v) this.append(new FakeElement(this.ownerDocument, 'div'));
  }
  get id(): string {
    return this.attrs.get('id') ?? '';
  }
  set id(v: string) {
    this.attrs.set('id', v);
  }

  private adopt(nodes: (FakeNode | string)[]): FakeNode[] {
    return nodes.map((n) => {
      const node = n instanceof FakeNode ? n : new FakeText(this.ownerDocument, String(n));
      node.remove();
      node.parentNode = this;
      return node;
    });
  }
  append(...nodes: (FakeNode | string)[]): void {
    this.childNodes.push(...this.adopt(nodes));
  }
  prepend(...nodes: (FakeNode | string)[]): void {
    this.childNodes.unshift(...this.adopt(nodes));
  }
  appendChild<T extends FakeNode>(n: T): T {
    this.append(n);
    return n;
  }
  replaceChildren(...nodes: (FakeNode | string)[]): void {
    this.textContent = '';
    this.append(...nodes);
  }
  contains(n: FakeNode | null): boolean {
    for (let at: FakeNode | null = n; at; at = at.parentNode) if (at === this) return true;
    return false;
  }

  setAttribute(k: string, v: string): void {
    if (k === 'class') this.className = String(v);
    else this.attrs.set(k, String(v));
  }
  getAttribute(k: string): string | null {
    return k === 'class' ? this.className : (this.attrs.get(k) ?? null);
  }
  removeAttribute(k: string): void {
    this.attrs.delete(k);
  }
  hasAttribute(k: string): boolean {
    return this.getAttribute(k) !== null;
  }

  private matchesCompound(c: Compound): boolean {
    if (c.tag !== null && this.tagName.toLowerCase() !== c.tag) return false;
    if (!c.classes.every((k) => this.classList.contains(k))) return false;
    return c.attrs.every(([k, v]) => (v === null ? this.hasAttribute(k) : this.getAttribute(k) === v));
  }
  /** Whether this element matches `selector`: compounds joined by the descendant combinator. */
  matches(selector: string): boolean {
    const parts = selector.trim().split(/\s+/).map(parseCompound);
    if (!this.matchesCompound(parts[parts.length - 1])) return false;
    let i = parts.length - 2;
    for (let at = this.parentNode; at && i >= 0; at = at.parentNode) if (at.matchesCompound(parts[i])) i--;
    return i < 0;
  }
  private descendants(): FakeElement[] {
    return this.children.flatMap((c) => [c, ...c.descendants()]);
  }
  querySelectorAll(selector: string): FakeElement[] {
    const alternatives = selector.split(',');
    return this.descendants().filter((el) => alternatives.some((a) => el.matches(a)));
  }
  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  focus(): void {
    this.ownerDocument.activeElement = this;
  }
  blur(): void {
    if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body;
  }
  select(): void {}
  /** A click, bubbling up through the parents until a listener stops it. */
  click(): void {
    if (this.disabled) return;
    const e = new FakeEvent('click');
    e.target = this;
    for (let at: FakeElement | null = this; at && !e.stopped; at = at.parentNode) at.fire(e);
  }
  getContext(): unknown {
    return fakeContext(this);
  }
  getBoundingClientRect(): DOMRect {
    return { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) };
  }
  setPointerCapture(): void {}
  releasePointerCapture(): void {}
  hasPointerCapture(): boolean {
    return false;
  }
}

class FakeWindow extends FakeTarget {
  readonly innerWidth = 1440;
  readonly innerHeight = 900;
  readonly devicePixelRatio = 1;
  private next = 0;
  /** Timers and frames are handed an id and never run: a mount is drawn by what it does at once. */
  setTimeout(): number {
    return ++this.next;
  }
  clearTimeout(): void {}
  requestAnimationFrame(): number {
    return ++this.next;
  }
  cancelAnimationFrame(): void {}
}

class FakeDocument extends FakeTarget {
  readonly defaultView = new FakeWindow();
  readonly documentElement: FakeElement;
  readonly body: FakeElement;
  activeElement: FakeElement | null = null;
  readonly pointerLockElement = null;
  constructor() {
    super();
    this.documentElement = new FakeElement(this, 'html');
    this.body = new FakeElement(this, 'body');
    this.documentElement.append(this.body);
    this.activeElement = this.body;
  }
  createElement(tag: string): FakeElement {
    return new FakeElement(this, tag);
  }
  createElementNS(_ns: string, tag: string): FakeElement {
    return new FakeElement(this, tag);
  }
  createTextNode(text: string): FakeText {
    return new FakeText(this, text);
  }
  getElementById(id: string): FakeElement | null {
    return this.documentElement.querySelector(`#${id}`);
  }
  exitPointerLock(): void {}
}

/** Every key read or written in the storage the test puts in the browser's place. */
const storageKeys: string[] = [];
const spyStorage = {
  getItem: (k: string) => (storageKeys.push(k), null),
  setItem: (k: string) => void storageKeys.push(k),
  removeItem: (k: string) => void storageKeys.push(k),
  key: () => null,
  clear: () => {},
  length: 0,
};

/** A path that records nothing: its every method is a no-op. */
class FakePath {
  constructor() {
    return new Proxy(this, { get: () => () => undefined });
  }
}

const globals = ['document', 'window', 'HTMLElement', 'Path2D', 'localStorage'] as const;
const saved = new Map<string, PropertyDescriptor | undefined>();

/** The globals a mount reaches for (glyphs.ts reads `document`, the HUD's toast `window`), as the given document's. */
function useDocument(doc: FakeDocument): void {
  const values: Record<(typeof globals)[number], unknown> = {
    document: doc, window: doc.defaultView, HTMLElement: FakeElement, Path2D: FakePath, localStorage: spyStorage,
  };
  for (const k of globals) Object.defineProperty(globalThis, k, { value: values[k], configurable: true, writable: true });
}

beforeEach(() => {
  for (const k of globals) saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
  storageKeys.length = 0;
});

afterEach(() => {
  for (const k of globals) {
    const d = saved.get(k);
    if (d) Object.defineProperty(globalThis, k, d);
    else delete (globalThis as Record<string, unknown>)[k];
  }
});

/** Mounts `screen` into a fresh root of a fresh document, in touch mode or not, and hands back the root. */
function mount(screen: (typeof GALLERY_SCREENS)[number], touch: boolean): FakeElement {
  const doc = new FakeDocument();
  useDocument(doc);
  doc.documentElement.classList.toggle('touch-input', touch);
  const root = doc.createElement('div');
  root.id = 'ui';
  doc.body.append(root);
  screen.mount(root as unknown as HTMLElement, doc as unknown as Document);
  return root;
}

/** Each screen in each mode it is shot in. */
const MOUNTS = GALLERY_SCREENS.flatMap((s) => [...(s.touchOnly ? [] : [false]), ...(s.touchToo || s.touchOnly ? [true] : [])].map((touch) => ({ s, touch })));

test('every gallery screen id is unique and mounts without throwing', () => {
  const ids = GALLERY_SCREENS.map((s) => s.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const id of ids) expect(id, id).toMatch(/^[a-z][a-z0-9-]*$/);
  for (const { s, touch } of MOUNTS) {
    let root: FakeElement | null = null;
    expect(() => (root = mount(s, touch)), `${s.id}${touch ? ' (touch)' : ''}`).not.toThrow();
    expect(root!.children.length, `${s.id}${touch ? ' (touch)' : ''}`).toBeGreaterThan(0);
  }
});

test('the gallery has every screen of the plan, and touch-play only in touch mode', () => {
  expect(GALLERY_SCREENS.map((s) => s.id)).toEqual([
    'title', 'title-first', 'title-armed', 'title-load', 'report', 'pause', 'pause-confirm', 'settings-game', 'settings-controls', 'settings-graphics', 'settings-sound', 'card', 'pick', 'entering', 'lost', 'name', 'ending-card',
    'card-up', 'card-down', 'card-out', 'card-stay', 'card-dev', 'credits', // beta stage 13
    'title-v1', 'title-reinstalled', 'title-grass', 'title-empty', 'title-folder', 'title-book',
    'hud-day', 'hud-sprint', 'hud-winded', 'hud-dusk-task', 'hud-today-task', 'hud-night-hide', 'hud-clock',
    'dialogue', 'cutscene',
    'dev-caption', 'dev-opening', 'patch-slip',
    'journal-map', 'journal-schedule', 'journal-pages', 'journal-code', 'journal-people', 'journal-missions', 'journal-log', 'journal-endings',
    'book-map', 'book-ending', 'book-names', 'book-games', 'book-secret', 'keepsake-closeup', // beta stage 13
    'pen',
    'page', 'board', 'board-today', 'board-notes', 'board-roster', 'board-cut', 'board-message', 'board-question', 'exit', 'husk-plates', 'call-ring',
    'tool-lowered', 'tool-raised', 'box-keypad', 'board-deleted',
    'hud-axe', 'cut-plate', 'terminal', 'terminal-page7', 'console', // beta stage 07
    'endfx-crash', 'endfx-camera', 'endfx-monitor', 'endfx-slip', 'endfx-bar', 'endfx-credits', 'endfx-white', // beta stage 11
    'fade-caught', 'rotate',
    'end-cutbar', 'end-release', 'end-title', 'end-strike', 'end-folder', 'end-uninstall', 'end-roster', 'editor-night', 'night-talk', // beta stage 12
    'day-sleep', // beta 15d
    'touch-play',
  ]);
  expect(GALLERY_SCREENS.find((s) => s.id === 'touch-play')?.touchOnly).toBe(true);
});

test('beta stage 07: the terminal refuses one of the ten, prints page 7 for a new name; the console offers Take over', () => {
  const at = (id: string) => mount(GALLERY_SCREENS.find((x) => x.id === id)!, false);
  expect(at('terminal').querySelector('.dev-out')?.textContent).toBe('Name already in use.');
  const printed = at('terminal-page7');
  expect(printed.querySelector('.dev-page7')?.hidden).toBe(false);
  expect(printed.querySelector('.dev-page7-foot')?.textContent).toBe('(not mine)');
  const con = at('console');
  expect(con.querySelector('.dev-take')?.textContent).toBe('[ TAKE OVER ]');
  expect(at('cut-plate').querySelector('.cut-plate-name')?.textContent).toBe('NPC_04');
  expect(at('hud-axe').textContent).toContain("Bram's axe");
});

test('beta stage 13: a card per group, the credits, the book\'s pages, the close-up and the title\'s marks, each in both modes', () => {
  const ids = ['card-up', 'card-down', 'card-out', 'card-stay', 'card-dev', 'credits', 'title-v1', 'title-reinstalled', 'title-grass', 'title-empty',
    'title-folder', 'title-book', 'book-map', 'book-ending', 'book-names', 'book-games', 'book-secret', 'keepsake-closeup'];
  for (const id of ids) expect(GALLERY_SCREENS.find((x) => x.id === id)?.touchToo, id).toBe(true);
  const at = (id: string, touch = false) => mount(GALLERY_SCREENS.find((x) => x.id === id)!, touch);
  for (const [id, g] of [['card-up', 'up'], ['card-down', 'down'], ['card-out', 'out'], ['card-stay', 'stay'], ['card-dev', 'dev']]) {
    expect(at(id).querySelector('.ending-card-box')?.className, id).toContain(`book-g-${g}`);
    expect(at(id).querySelector('.ending-card-shelf')?.hidden, id).toBe(false);
  }
  const roll = at('credits');
  expect(roll.querySelector('.credits-roll')?.hidden).toBe(false);
  expect(roll.querySelector('.ending-card-box')?.hidden).toBe(true);
  expect(roll.querySelector('.credits-title')?.textContent).toBe('Test #4');
  expect(roll.querySelectorAll('.credits-row.deleted')).toHaveLength(1);
  expect(roll.querySelectorAll('.credits-name').map((e) => e.textContent).slice(-2)).toEqual(['the dev', LONG_NAME]);
  expect(at('title-v1').querySelector('.title-sticker')?.hidden).toBe(false);
  expect(at('title-v1').querySelector('.title-test')?.textContent).toBe('Test #004');
  expect(at('title-reinstalled').querySelector('.title-reinstalled')?.hidden).toBe(false);
  expect(at('title-grass').querySelector('.title-grass')?.hidden).toBe(false);
  expect(at('title-folder').querySelector('.title-folder')?.hidden).toBe(false);
  expect(at('title-empty').querySelectorAll('.title-tile')[1]?.hidden).toBe(true);
  expect(at('title-book').querySelector('.endings-book')?.innerHTML).toContain('Endings found 9 / 20');
  expect(at('title-book', true).querySelector('.endings-book')?.innerHTML).toContain('Swipe or tap');
  const pane = (id: string) => at(id).querySelector('.journal-endings')?.innerHTML ?? '';
  expect(pane('book-map')).toContain('book-link hint');
  expect(pane('book-ending')).toContain('data-page="ending:crash"');
  expect(pane('book-names')).toContain('book-plate deleted');
  expect(pane('book-names')).toContain('Juno');
  expect(pane('book-games')).toContain('MAZE!!');
  expect(pane('book-secret')).toContain('A Week Late');
  const up = at('keepsake-closeup');
  expect(up.querySelector('.keepsake-closeup')?.hidden).toBe(false);
  expect(up.querySelector('.keepsake-closeup-hint')?.textContent?.length).toBeGreaterThan(20);
  expect(up.querySelector('.game-ui')?.className).toContain('keepsake-up');
});

test("beta stage 12: the special screens, the editor and night 7's talk say the script's words", () => {
  const at = (id: string) => mount(GALLERY_SCREENS.find((x) => x.id === id)!, false);
  expect(at('end-cutbar').querySelector('.es-cutbar .cut-bar-label')?.textContent).toBe('Emptying _cut/ (11 items)');
  expect(at('end-release').querySelector('.es-slip-line')?.textContent).toBe('EMPTIED  _cut/ (11 items)');
  expect(at('end-strike').querySelector('.es-error-line')?.textContent).toBe('ERROR  All characters unresponsive.');
  expect(at('end-folder').querySelector('.es-folder-modified')?.textContent).toBe('Last modified: 3 days ago');
  expect(at('end-uninstall').querySelector('.es-window-pct')?.textContent).toBe('9%');
  expect(at('end-roster').querySelectorAll('.es-roster-slot').length).toBe(10);
  const ed = at('editor-night');
  expect(ed.querySelector('.dev-screen-head')?.textContent).toBe('Editor · sealed zone');
  expect(ed.querySelectorAll('.editor-cell').length).toBe(63);
  expect(ed.querySelectorAll('.ed-door').length).toBe(1);
  expect(ed.querySelectorAll('.ed-rough').length).toBe(6); // the five walls and the door
  const talk = at('night-talk');
  expect(talk.querySelectorAll('.night-talk-reply').map((b) => b.textContent)).toEqual(['They waited for you.', "You could've told me.", 'Juno was still waiting.']);
  // Beta 15b: on the board's paper, the dev's line in their pen, the replies the board's buttons.
  expect(talk.querySelector('.night-talk-box .night-talk-card .night-talk-dev')).not.toBeNull();
  expect(talk.querySelector('.night-talk-reply')?.className).toBe('duty-button night-talk-reply');
  expect(talk.querySelector('.dev-screen-box')).toBeNull();
});

test("beta stage 11: the endings' screens show what their scene puts up, over the filming overlay", () => {
  const at = (id: string): FakeElement => mount(GALLERY_SCREENS.find((x) => x.id === id)!, false);
  const up = (root: FakeElement, cls: string): boolean => root.querySelector('.endfx')?.hidden === false && root.querySelector(`.${cls}`)?.hidden === false;
  const crash = at('endfx-crash');
  expect(up(crash, 'endfx-crash')).toBe(true);
  expect(crash.querySelector('.endfx-crash-text')?.textContent).toBe('Level_01 is not responding.');
  expect(crash.querySelector('.cutscene')?.classList.contains('filming')).toBe(true);
  const camera = at('endfx-camera');
  expect(up(camera, 'endfx-camera')).toBe(true);
  expect(camera.querySelector('.dev-caption-text')?.textContent).toBe('Three years making this. First time I think it looks good.');
  expect(up(at('endfx-monitor'), 'endfx-monitor')).toBe(true);
  expect(at('endfx-slip').querySelector('.endfx-slip')?.textContent).toBe('REMOVED  Protagonist.\nADDED    Protagonist (v0.2 restored).');
  const bar = at('endfx-bar');
  expect([bar.querySelector('.endfx-bar .cut-bar-label')?.textContent, bar.querySelector('.endfx-bar .cut-bar-fill')?.style.width]).toEqual(['Emptying _cut/ (11 items)', '50%']);
  expect(at('endfx-credits').querySelectorAll('.endfx-credit.shown').map((c) => c.textContent)).toEqual(['MAZE!!', 'Made by mzkid99', 'Thanks for playing!', '(c) 2009']);
  expect(at('endfx-white').querySelector('.endfx-white')?.style.opacity).toBe('1');
});

test('the gallery touches no save slot', () => {
  useDocument(new FakeDocument());
  localStorage.getItem('probe'); // the spy hears a read
  expect(storageKeys).toEqual(['probe']);
  storageKeys.length = 0;
  for (const { s, touch } of MOUNTS) mount(s, touch);
  expect(storageKeys.filter((k) => /slot/.test(k))).toEqual([]);
  expect(storageKeys).toEqual([]); // nor anything else: whatever wants a store gets an in-memory one
});

test('the fixtures carry the long strings', () => {
  // The longest objective is rescue.ts's own, word for word, and longer than every other there.
  const rescue = readFileSync(new URL('../../src/story/beats/rescue.ts', import.meta.url), 'utf8');
  const objectives = [...rescue.slice(rescue.indexOf('const OBJECTIVES')).split('};')[0].matchAll(/: (["'])(.*?)\1,/g)].map((m) => m[2]);
  expect(objectives).toContain(LONG_OBJECTIVE);
  expect(Math.max(...objectives.map((o) => o.length))).toBe(LONG_OBJECTIVE.length);
  expect(LONG_NAME).toMatch(/^[A-Za-z]+$/);
  expect(LONG_NAME.length).toBe(CONFIG.NAME.max);
  expect(TOASTS_JOINED.split(' · ')).toHaveLength(3);
  expect(GALLERY_SLOTS.map((s, i) => slotLabel(s, i + 1))).toContain("Slot 3 · Can't be read");
});

test('the screens show the long strings where they belong', () => {
  const text = (id: string, touch = false): string => mount(GALLERY_SCREENS.find((s) => s.id === id)!, touch).textContent;
  expect(text('hud-dusk-task')).toContain(LONG_OBJECTIVE);
  expect(text('hud-today-task')).toContain('Carry the logs from the tree to the woodpile');
  expect(text('hud-today-task')).toMatch(/[↑↗→↘↓↙←↖] woodpile · \d+ m/);
  expect(text('settings-game')).toContain('Guide trail');
  expect(text('settings-game')).toContain('Third person');
  expect(text('settings-sound')).toContain('Music volume');
  expect(text('hud-day')).toContain(TOASTS_JOINED);
  expect(text('hud-sprint')).toContain('Jump · 3 cells');
  expect(text('hud-winded')).toContain('release Shift');
  expect(text('hud-winded', true)).toContain('inside the ring');
  // The dev's layer (beta stage 03): the longest line in the caption, the opening's line, the slip, the clock, the Log tab.
  expect(text('dev-caption')).toContain(LONG_DEV_LINE);
  expect(LONG_DEV_LINE.length).toBeGreaterThan(60); // two rows in the caption
  expect(text('dev-opening')).toContain('Test #004 started.');
  expect(text('patch-slip')).toContain('Patch 0.3.1');
  expect(text('hud-clock')).toContain('DAY 3 · 20:41');
  expect(text('hud-clock')).toContain('next build 21:00 · ');
  const logPane = mount(GALLERY_SCREENS.find((x) => x.id === 'journal-log')!, false).querySelector('.journal-log')!.innerHTML;
  expect(logPane).toContain('…OK. Bot, get up.');
  expect(logPane).toContain('<h3 class="log-day">Day 2</h3>');
  expect(text('dialogue')).toContain(LONG_NAME);
  expect(text('title-load')).toContain("Slot 3 · Can't be read");
  expect(text('title-armed')).toContain('Tap again to overwrite');
  expect(text('report')).toContain('Goes with your report');
  const confirmBox = (id: string): FakeElement | null => mount(GALLERY_SCREENS.find((s) => s.id === id)!, false).querySelector('.menu-confirm');
  expect(confirmBox('pause')?.hidden).toBe(true);
  expect(confirmBox('pause-confirm')?.hidden).toBe(false);
  expect(confirmBox('pause-confirm')?.textContent).toContain('Quit to title? Progress since dawn is lost.');
});

test('the Sound tab: Music off disables the Music volume slider and says so through onChange; on enables it again', () => {
  const doc = new FakeDocument();
  useDocument(doc);
  const root = doc.createElement('div');
  root.id = 'ui';
  doc.body.append(root);
  const heard: Settings[] = [];
  mountSettings(root as unknown as HTMLElement, doc as unknown as Document, 'sound', (s) => heard.push({ ...s }));
  const sound = root.querySelector('#settings-sound')!;
  const music = sound.querySelector('.menu-check')!;
  const [master, musicVolume] = sound.querySelectorAll('.menu-slider');
  expect(sound.textContent).toMatch(/^Master volume.*Music.*Music volume/);
  expect(music.checked).toBe(true); // on by default, and its slider live
  expect(musicVolume.disabled).toBe(false);
  music.checked = false;
  music.fire(new FakeEvent('change'));
  expect(musicVolume.disabled).toBe(true);
  expect(master.disabled).toBe(false);
  expect(heard.at(-1)?.musicOn).toBe(false);
  music.checked = true;
  music.fire(new FakeEvent('change'));
  expect(musicVolume.disabled).toBe(false);
  expect(heard.at(-1)?.musicOn).toBe(true);
});

test('the Game pane applies the camera motion choice immediately in both directions', () => {
  const doc = new FakeDocument();
  useDocument(doc);
  const root = doc.createElement('div');
  root.id = 'ui';
  doc.body.append(root);
  const heard: Settings[] = [];
  mountSettings(root as unknown as HTMLElement, doc as unknown as Document, 'game', (s) => heard.push({ ...s }));
  const row = root.querySelectorAll('label').find((l) => l.textContent.startsWith('Reduce camera motion'));
  const motion = row?.querySelector('.menu-check');
  expect(motion?.checked).toBe(false);
  for (const checked of [true, false]) {
    motion!.checked = checked;
    motion!.fire(new FakeEvent('change'));
    expect(heard.at(-1)).toMatchObject({ reducedMotion: checked, view: 'third' });
  }
});

test("the Game pane's Third person box is there and ticked for the default view", () => {
  const doc = new FakeDocument();
  useDocument(doc);
  const root = doc.createElement('div');
  root.id = 'ui';
  doc.body.append(root);
  const heard: Settings[] = [];
  mountSettings(root as unknown as HTMLElement, doc as unknown as Document, 'game', (s) => heard.push({ ...s }));
  const row = root.querySelectorAll('label').find((l) => l.textContent.startsWith('Third person'))!;
  const third = row.querySelector('.menu-check')!;
  expect(third.checked).toBe(true); // the gallery's settings are the defaults: third person
  third.checked = false;
  third.fire(new FakeEvent('change'));
  expect(heard.at(-1)?.view).toBe('first');
  third.checked = true;
  third.fire(new FakeEvent('change'));
  expect(heard.at(-1)?.view).toBe('third');
});

test('the duty board screens (beta stage 04): each tag, the cut confirm up, and the question with a choice selected', () => {
  const at = (id: string): FakeElement => mount(GALLERY_SCREENS.find((s) => s.id === id)!, false);
  expect(at('board-today').querySelector('.duty-tab.on')?.textContent).toBe('Today');
  expect(at('board-today').querySelectorAll('.duty-todo').length).toBe(3);
  expect(at('board-notes').querySelectorAll('.duty-slip').length).toBe(4); // and day 1's old slip at the foot (beta 15a)
  expect(at('board-roster').querySelector('.duty-reserves')?.textContent).toBe('WaitingJuno');
  expect(at('board-cut').querySelector('.duty-confirm-text')?.textContent).toBe('Cut Pell? They go to _cut/.');
  expect(at('board-message').querySelectorAll('.duty-reply').length).toBe(2);
  const q = at('board-question');
  expect(q.querySelector('.duty-q-choice.on')?.textContent).toBe('I want to help you finish it.');
  expect(q.querySelector('.duty-q-reason')?.textContent).toBe("Kit got cut on day 3. The roster can't take everyone back.");
});

test('the delete tool screens (beta stage 10): lowered and raised, the keypad half keyed, a deleted name blanked, the MICO scrap', () => {
  const at = (id: string, touch = false): FakeElement => mount(GALLERY_SCREENS.find((s) => s.id === id)!, touch);
  const low = at('tool-lowered');
  expect(low.querySelector('.tool-hud')?.classList.contains('raised')).toBe(false);
  expect(low.querySelector('.tool-shots')?.textContent).toBe('shots 20');
  expect(low.querySelector('.tool-hint')?.textContent).toBe('X · raise');
  const up = at('tool-raised');
  expect(up.querySelector('.tool-hud')?.classList.contains('raised')).toBe(true);
  expect([up.querySelector('.tool-aim')?.textContent, up.querySelector('.tool-hint')?.textContent]).toEqual(['Kit', 'Click to delete · X · lower']);
  const upTouch = at('tool-raised', true);
  expect([upTouch.querySelector('.tool-toggle')?.textContent, upTouch.querySelector('.tool-fire')?.textContent]).toEqual(['Lower', 'Delete']);
  expect(upTouch.querySelector('.tool-hint')?.hidden).toBe(true);
  const pad = at('box-keypad');
  expect(pad.querySelectorAll('.box-keypad-cell').map((c) => c.textContent)).toEqual(['L', 'I', '', '']);
  const board = at('board-deleted');
  const lines = board.querySelectorAll('.duty-slip').map((s) => s.textContent).join(' ');
  expect(lines).toContain('REMOVED  □□□□. (deleted)');
  expect(lines).not.toContain('Mara');
  expect(at('board-today').querySelector('.duty-scrap')?.textContent).toBe(BOARD_LINES.box);
  // The blanking is the board's alone: the next screen shows every name.
  expect(scrubNow()).toEqual([]);
});

test('beta 15b: the run screens show the beta HUD: the dev\'s clock, no old mission on the card, no old pin, no banned word', () => {
  for (const id of ['hud-day', 'hud-night-hide', 'dev-caption', 'patch-slip', 'husk-plates', 'call-ring', 'cut-plate', 'tool-raised', 'journal-map', 'board-today']) {
    const root = mount(GALLERY_SCREENS.find((s) => s.id === id)!, false);
    const head = root.querySelector('.hud-day-text')?.textContent ?? '';
    expect(head, id).toMatch(/^DAY [1-7] · \d\d:\d\d$/);
    expect(root.querySelector('.hud-build-bar')?.hidden, id).toBe(false);
    const text = root.textContent;
    for (const old of ['Late from the maze', 'Earn your place', 'Settle in', 'Dusk in', 'Gates close in', 'Dawn in', 'The cage']) expect(text, `${id}: ${old}`).not.toContain(old);
    expect(root.querySelector('.hud-pin')?.hidden ?? true, id).toBe(true);
  }
  // By day the card is the day's TODO under the board's head.
  const day = mount(GALLERY_SCREENS.find((s) => s.id === 'hud-day')!, false);
  expect(day.querySelector('.hud-objective-text')?.textContent).toBe('TODO · day 6');
  // The board's HUD and its header are the same day.
  const board = mount(GALLERY_SCREENS.find((s) => s.id === 'board-today')!, false);
  const boardDay = /DAY (\d)/.exec(board.querySelector('.hud-day-text')!.textContent)![1];
  expect(board.querySelector('.mission-board-heading')?.textContent).toMatch(new RegExp(`^Day ${boardDay} `, 'i'));
});

test("beta 15b: the endings' special screens are shown as the game shows them, in the run's box under a filming scene (its bars where the scene has them)", () => {
  const at = (id: string): FakeElement => mount(GALLERY_SCREENS.find((s) => s.id === id)!, false);
  // Release's slip (0.6–7.5 s) and its title (from 9 s) are never up together: a screen each.
  expect(at('end-release').querySelector('.es-title')).toBeNull();
  expect(at('end-title').querySelector('.es-title-logo')).not.toBeNull();
  expect(at('end-title').querySelector('.es-slip')).toBeNull();
  for (const [id, bars] of [['end-release', true], ['end-title', true], ['end-strike', true], ['end-folder', true], ['end-roster', true], ['end-uninstall', false]] as const) {
    const root = at(id);
    const box = root.querySelector('.game-ui');
    expect(box, id).not.toBeNull();
    expect(box!.querySelector('.cutscene')?.classList.contains('filming'), id).toBe(true);
    expect(box!.querySelector('.ending-screens'), id).not.toBeNull();
    expect(box!.style.getPropertyValue('--cutscene-bar') !== '0px', `${id} bars`).toBe(bars);
  }
  // The in-run bar (the last nights' `_cut/` bar) is not a scene's: no overlay.
  expect(at('end-cutbar').querySelector('.cutscene')).toBeNull();
});

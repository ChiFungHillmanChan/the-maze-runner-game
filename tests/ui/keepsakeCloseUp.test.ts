import { expect, test } from 'vitest';
import { KEEPSAKES } from '../../src/story/script/s12';
import { finalText } from '../../src/story/typer';
import { KeepsakeCloseUp } from '../../src/ui/keepsakeCloseUp';
import { STYLES } from './css';

// Beta stage 13: a keepsake's close-up (§17.13): its name in the serif, its hint typed in the dev's mono, Put it back
// (or E, Escape, Enter), the keys its own while it is up, and the run's HUD stepped aside.

type Key = { type: string; code?: string; key?: string; repeat?: boolean; stopPropagation(): void; preventDefault(): void };

class El {
  className = '';
  textContent = '';
  hidden = false;
  type = '';
  readonly kids: El[] = [];
  readonly attrs = new Map<string, string>();
  readonly classes = new Set<string>();
  readonly classList = { add: (c: string) => void this.classes.add(c), remove: (c: string) => void this.classes.delete(c) };
  private readonly on = new Map<string, ((e: unknown) => void)[]>();
  constructor(readonly ownerDocument: Doc | null, readonly tag = 'div') {}
  appendChild(c: El): El {
    this.kids.push(c);
    return c;
  }
  append(...cs: El[]): void {
    this.kids.push(...cs);
  }
  setAttribute(k: string, v: string): void {
    this.attrs.set(k, v);
  }
  addEventListener(type: string, fn: (e: unknown) => void): void {
    this.on.set(type, [...(this.on.get(type) ?? []), fn]);
  }
  click(): void {
    for (const fn of this.on.get('click') ?? []) fn({ stopPropagation() {} });
  }
  focus(): void {}
  blur(): void {}
  remove(): void {}
  all(): El[] {
    return this.kids.flatMap((k) => [k, ...k.all()]);
  }
  find(cls: string): El {
    return this.all().find((e) => e.className.split(' ').includes(cls))!;
  }
}

class Doc {
  readonly keys = new Set<(e: Key) => void>();
  createElement(tag: string): El {
    return new El(this, tag);
  }
  addEventListener(type: string, fn: (e: Key) => void): void {
    if (type === 'keydown') this.keys.add(fn);
  }
  removeEventListener(type: string, fn: (e: Key) => void): void {
    if (type === 'keydown') this.keys.delete(fn);
  }
  press(code: string, key = code): boolean {
    let stopped = false;
    for (const fn of [...this.keys]) fn({ type: 'keydown', code, key, stopPropagation: () => void (stopped = true), preventDefault() {} });
    return stopped;
  }
}

function build() {
  const doc = new Doc();
  const ui = new El(doc), hud = new El(doc);
  const c = new KeepsakeCloseUp(ui as unknown as HTMLElement, hud as unknown as HTMLElement);
  return { doc, ui, hud, c, root: ui.kids[0] };
}

test('open: the name, the hint typed a character at a time, the HUD stepped aside; Put it back closes and calls back once', () => {
  const { doc, hud, c, root } = build();
  expect(c.isOpen).toBe(false);
  let done = 0;
  c.open('crash', () => void done++);
  expect(c.isOpen).toBe(true);
  expect(root.find('keepsake-closeup-name').textContent).toBe(KEEPSAKES.crash.name);
  expect(c.typed).toBe('');
  c.tick(200);
  const some = c.typed;
  expect(some.length).toBeGreaterThan(0);
  expect(KEEPSAKES.crash.hint.startsWith(some)).toBe(true);
  c.tick(60_000);
  expect(c.typed).toBe(finalText(KEEPSAKES.crash.hint));
  expect(hud.classes.has('keepsake-up')).toBe(true);
  expect(root.find('keepsake-closeup-keys').textContent).toBe('E · Esc');
  const back = root.all().find((e) => e.tag === 'button')!;
  expect(back.textContent).toBe('Put it back');
  back.click();
  expect([c.isOpen, done, hud.classes.has('keepsake-up'), doc.keys.size]).toEqual([false, 1, false, 0]);
  c.tick(100); // nothing types while it is down
});

test('the keys are its own while it is up: E, Escape and Enter put it back; any other key goes no further', () => {
  for (const [code, key] of [['KeyE', 'e'], ['Escape', 'Escape'], ['Enter', 'Enter']]) {
    const { doc, c } = build();
    let done = 0;
    c.open('dc', () => void done++);
    expect(doc.press('KeyW', 'w')).toBe(true); // stopped, and still up
    expect(c.isOpen).toBe(true);
    doc.press(code, key);
    expect([c.isOpen, done]).toEqual([false, 1]);
  }
});

test('the sheet: the name in the serif, the hint in the dev\'s mono, and the HUD hidden while it is up', () => {
  expect(STYLES).toMatch(/\n\.keepsake-closeup-name \{[^}]*var\(--font-serif\);/);
  expect(STYLES).toMatch(/\n\.keepsake-closeup-hint \{[^}]*var\(--font-dev\);/);
  expect(STYLES).toMatch(/\n\.game-ui\.keepsake-up > :is\(\.crosshair, [^)]*\.hud-prompt-group[^)]*\) \{\n  display: none;/);
});

test("beta 15b: no keepsake's name or hint carries the script's markdown (a backtick), and the script file has each name as shown", async () => {
  const { KEEPSAKES } = await import('../../src/story/script/s12');
  const { readFileSync } = await import('node:fs');
  const md = readFileSync(new URL('../../docs/superpowers/specs/2026-12-01-beta-build-script.md', import.meta.url), 'utf8');
  for (const [id, k] of Object.entries(KEEPSAKES)) {
    expect(`${k.name}${k.hint}`, id).not.toContain('`');
    expect(md, id).toContain(`| ${k.name} |`);
  }
});

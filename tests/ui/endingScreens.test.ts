import { expect, test } from 'vitest';
import { ALL_NOTES, AXED_FOLDER, CLEAR_NOTES, STRIKE_ERROR, UNINSTALL, UNINSTALL_STEP } from '../../src/story/script/s5b';
import { CUTBAR_FOR, EndingScreens, ROWS, ROW_STEP, UNINSTALL_MAX } from '../../src/ui/endingScreens';
import { GAME_NAME } from '../../src/ui/menus';

// Beta stage 12's special screens (§17.10) on a stand-in DOM: what each says, how its bar moves, and that a scene's end
// takes every one down.

class El {
  className = '';
  textContent = '';
  hidden = false;
  readonly style: Record<string, string> = {};
  readonly kids: El[] = [];
  readonly attrs = new Map<string, string>();
  parent: El | null = null;
  constructor(readonly ownerDocument: Doc) {}
  appendChild<T extends El>(c: T): T {
    c.parent = this;
    this.kids.push(c);
    return c;
  }
  append(...cs: El[]): void {
    for (const c of cs) this.appendChild(c);
  }
  remove(): void {
    if (this.parent) this.parent.kids.splice(this.parent.kids.indexOf(this), 1);
    this.parent = null;
  }
  setAttribute(k: string, v: string): void {
    this.attrs.set(k, v);
  }
  /** Every element under this one with class `c`, in document order. */
  all(c: string): El[] {
    const out: El[] = [];
    for (const k of this.kids) {
      if (k.className.split(' ').includes(c)) out.push(k);
      out.push(...k.all(c));
    }
    return out;
  }
  one(c: string): El {
    const f = this.all(c)[0];
    if (!f) throw new Error(`no .${c}`);
    return f;
  }
  get text(): string {
    return this.textContent + this.kids.map((k) => k.text).join('');
  }
}

class Doc {
  createElement(): El {
    return new El(this);
  }
}

function rig(facts = { cut: 11, name: 'Ada' as string | null }) {
  const root = new El(new Doc());
  const s = new EndingScreens(root as unknown as HTMLElement, () => facts);
  const layer = root.kids[0];
  return { root, s, layer, facts };
}

test('the layer is hidden with nothing up, shown with any screen, and an unknown id or `off` does nothing more', () => {
  const { s, layer } = rig();
  expect(layer.className).toBe('ending-screens');
  expect(layer.hidden).toBe(true);
  s.set('error', 'on');
  expect(layer.hidden).toBe(false);
  expect(s.isOn('error')).toBe(true);
  s.set('nonsense', 'on');
  expect(layer.kids).toHaveLength(1);
  s.set('error', 'off');
  expect(s.isOn('error')).toBe(false);
  expect(layer.hidden).toBe(true);
});

test("the texts: Strike's error, the folder, the last notes (Release's count filled), the logo, the roster with your slot only", () => {
  const { s, layer, facts } = rig();
  s.set('error', 'on');
  expect(layer.one('es-error-line').textContent).toBe(STRIKE_ERROR);
  s.set('folder', 'on');
  expect([layer.one('es-folder-name').textContent, layer.one('es-folder-modified').textContent]).toEqual([AXED_FOLDER.name, AXED_FOLDER.modified]);
  facts.cut = 3;
  s.set('slip', 'ship');
  expect(layer.one('es-slip-line').textContent).toBe('EMPTIED  _cut/ (3 items)');
  expect(layer.one('es-slip').className.split(' ')).toContain('dev-slip'); // beta 15b: the run's patch slip's look
  s.set('slip', 'all');
  expect(layer.all('es-slip-line').map((e) => e.textContent)).toEqual([ALL_NOTES]); // one slip: the new state replaces it
  s.set('slip', 'clear');
  expect(layer.one('es-slip-line').textContent).toBe(CLEAR_NOTES);
  s.set('title', 'on');
  expect(layer.one('es-title-logo').textContent).toBe(GAME_NAME);
  s.set('roster', 'on');
  expect(layer.all('es-roster-slot').map((e) => e.textContent)).toEqual(['Ada', '', '', '', '', '', '', '', '', '']);
  facts.name = null;
  s.set('roster', 'on');
  expect(layer.one('es-roster-slot').textContent).toBe('Unnamed');
});

test("the `_cut/` bar fills in its 10 s; the uninstall bar moves 1% each 1.5 s and never reaches 100", () => {
  const { s, layer } = rig();
  s.set('cutbar', 'on');
  expect(layer.one('es-cutbar').one('cut-bar-label').textContent).toBe('Emptying _cut/ (11 items)');
  s.step(CUTBAR_FOR / 2);
  expect(layer.one('es-cutbar').one('cut-bar-fill').style.width).toBe('50.0%');
  s.step(CUTBAR_FOR);
  expect(layer.one('es-cutbar').one('cut-bar-fill').style.width).toBe('100.0%');
  s.set('uninstall', 'on');
  expect([layer.one('es-window-title').textContent, layer.one('es-window-body').textContent]).toEqual([UNINSTALL.title, UNINSTALL.body]);
  expect(layer.one('es-window-pct').textContent).toBe('0%');
  s.step(UNINSTALL_STEP * 3 + 0.01);
  expect(layer.one('es-window-pct').textContent).toBe('3%');
  s.step(UNINSTALL_STEP * 1000);
  expect(layer.one('es-window-pct').textContent).toBe(`${UNINSTALL_MAX}%`);
});

test('the black closes in a row at a time from the top, and clear() takes everything down', () => {
  const { s, layer } = rig();
  s.set('rows', 'on');
  const rows = layer.all('es-row');
  expect(rows).toHaveLength(ROWS);
  expect(rows.filter((r) => !r.hidden)).toHaveLength(1);
  s.step(ROW_STEP * 4 + 0.01);
  expect(rows.map((r) => r.hidden)).toEqual(rows.map((_, i) => i > 4));
  s.set('dust', 'on');
  s.set('flicker', 'on');
  s.clear();
  expect(layer.kids).toHaveLength(0);
  expect(layer.hidden).toBe(true);
});

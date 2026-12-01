import { expect, test } from 'vitest';
import { TOOL_UI } from '../../src/story/script/s18tools';
import { ToolHud, toolTexts, type ToolView } from '../../src/ui/toolHud';

// The delete tool's HUD (beta stage 10): its words from the view, then the panel on just enough of a DOM (Node has none).

const view = (v: Partial<ToolView> = {}): ToolView => ({ raised: false, shots: 20, aim: '', touch: false, ...v });

test('toolTexts: the count; on a keyboard the hint (X to raise; up, a click deletes and X lowers); on touch the buttons\' words', () => {
  expect(toolTexts(view())).toEqual({ shots: 'shots 20', hint: 'X · raise', toggle: 'Raise', fire: null });
  expect(toolTexts(view({ raised: true, shots: 7 }))).toEqual({ shots: 'shots 7', hint: 'Click to delete · X · lower', toggle: 'Lower', fire: null });
  expect(toolTexts(view({ touch: true }))).toEqual({ shots: 'shots 20', hint: null, toggle: 'Raise', fire: null });
  expect(toolTexts(view({ touch: true, raised: true }))).toEqual({ shots: 'shots 20', hint: null, toggle: 'Lower', fire: 'Delete' });
  expect(TOOL_UI.label).toBe('delete_tool (placeholder model)');
});

class El {
  className = '';
  textContent = '';
  hidden = false;
  type = '';
  removed = false;
  readonly kids: El[] = [];
  readonly attrs = new Map<string, string>();
  readonly on = new Map<string, ((e: { preventDefault(): void; stopPropagation(): void }) => void)[]>();
  readonly classList = {
    add: (c: string) => void (this.has(c) || (this.className = `${this.className} ${c}`.trim())),
    remove: (c: string) => void (this.className = this.className.split(' ').filter((x) => x !== c).join(' ')),
    toggle: (c: string, on: boolean) => (on ? this.classList.add(c) : this.classList.remove(c)),
  };
  constructor(readonly ownerDocument: unknown) {}
  has(c: string): boolean {
    return this.className.split(' ').includes(c);
  }
  appendChild(c: El): El {
    this.kids.push(c);
    return c;
  }
  setAttribute(k: string, v: string): void {
    this.attrs.set(k, v);
  }
  addEventListener(type: string, f: (e: { preventDefault(): void; stopPropagation(): void }) => void): void {
    this.on.set(type, [...(this.on.get(type) ?? []), f]);
  }
  fire(type: string): void {
    for (const f of this.on.get(type) ?? []) f({ preventDefault: () => {}, stopPropagation: () => {} });
  }
  remove(): void {
    this.removed = true;
  }
  find(c: string): El {
    const hit = this.all().find((e) => e.has(c));
    if (!hit) throw new Error(`no .${c}`);
    return hit;
  }
  private all(): El[] {
    return this.kids.flatMap((k) => [k, ...k.all()]);
  }
}

const built = () => {
  const doc = { createElement: () => new El(doc) };
  const root = new El(doc);
  const hud = new ToolHud(root as unknown as HTMLElement);
  return { root, hud, el: root.find('tool-hud') };
};

test('hidden until shown; the label in its card with the shots and the hint; raised, the ring and the name it is on', () => {
  const { root, hud, el } = built();
  expect(el.hidden).toBe(true);
  hud.show(view());
  expect(el.hidden).toBe(false);
  const card = root.find('tool-card');
  expect(card.kids.map((k) => [k.className, k.textContent])).toEqual([
    ['tool-label', 'delete_tool (placeholder model)'], ['tool-shots', 'shots 20'], ['tool-hint', 'X · raise'],
  ]);
  expect([root.find('tool-ring').hidden, root.find('tool-aim').hidden, el.has('raised')]).toEqual([true, true, false]);
  expect([root.find('tool-toggle').hidden, root.find('tool-fire').hidden]).toEqual([true, true]); // no touch buttons on a keyboard
  hud.show(view({ raised: true, shots: 19, aim: 'Kit' }));
  expect([root.find('tool-ring').hidden, root.find('tool-aim').textContent, root.find('tool-aim').hidden, el.has('raised')]).toEqual([false, 'Kit', false, true]);
  expect(root.find('tool-hint').textContent).toBe('Click to delete · X · lower');
  hud.show(view({ raised: true, shots: 0 }));
  expect([root.find('tool-shots').textContent, root.find('tool-shots').has('empty'), root.find('tool-aim').hidden]).toEqual(['shots 0', true, true]);
  hud.show(null);
  expect([el.hidden, el.has('raised')]).toEqual([true, false]);
  hud.dispose();
  expect(el.removed).toBe(true);
});

test('touch: Raise / Lower, and Delete while up; a tap is taken once', () => {
  const { root, hud } = built();
  hud.show(view({ touch: true }));
  const toggle = root.find('tool-toggle'), fire = root.find('tool-fire');
  expect([toggle.hidden, toggle.textContent, fire.hidden, root.find('tool-hint').hidden]).toEqual([false, 'Raise', true, true]);
  expect(toggle.has('touch-button')).toBe(true);
  toggle.fire('pointerdown');
  expect(hud.take()).toEqual({ toggle: true, fire: false });
  expect(hud.take()).toEqual({ toggle: false, fire: false });
  hud.show(view({ touch: true, raised: true }));
  expect([toggle.textContent, toggle.attrs.get('aria-pressed'), fire.hidden, fire.textContent]).toEqual(['Lower', 'true', false, 'Delete']);
  fire.fire('pointerdown');
  expect(fire.has('down')).toBe(true);
  fire.fire('pointerup');
  expect(fire.has('down')).toBe(false);
  expect(hud.take()).toEqual({ toggle: false, fire: true });
});

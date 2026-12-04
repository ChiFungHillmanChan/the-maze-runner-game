import { ED_H, ED_W, canFinish, isTodo, place, undo, type EditorState, type EdTool } from '../story/editorNight';
import { S18B } from '../story/script/s18b';
import { button, el } from './menus';

// Co-Developer's editor (beta spec §17.12, beta stage 12): the dev's layer (the lift's terminal look, 22-lift.css), a
// top-down grid of the sealed zone's corner with the `// TODO` stretch of the outer wall marked, two tools, undo, and
// Done, which needs an exit there. Open only while you sit at the desk, so Done is pressed seated; Stand up (or Esc)
// closes it. Every piece placed shows pink first, then rough (ROUGH_AFTER). It edits the model it is handed
// (story/editorNight) and knows nothing of the run.

/** Real seconds a placed piece stays pink before it gets its rough look. */
export const ROUGH_AFTER = 1.2;

export class EditorPanel {
  private readonly root: HTMLElement;
  private readonly box: HTMLElement;
  private readonly doc: Document;
  private readonly grid: HTMLElement;
  private readonly note: HTMLElement;
  private readonly tools: Record<EdTool, HTMLButtonElement>;
  private readonly done: HTMLButtonElement;
  private readonly cells: HTMLButtonElement[] = [];
  /** Seconds since each placed tile was placed, by index. */
  private readonly age = new Map<number, number>();
  private state: EditorState | null = null;
  private onDone: (() => void) | null = null;
  private onStand: (() => void) | null = null;

  constructor(uiRoot: HTMLElement) {
    const doc = (this.doc = uiRoot.ownerDocument);
    this.root = uiRoot.appendChild(el(doc, 'div', 'dev-screen editor-night'));
    this.root.hidden = true;
    const box = (this.box = el(doc, 'div', 'dev-screen-box editor-box'));
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', S18B['editor.title']);
    box.tabIndex = -1;
    const head = el(doc, 'div', 'dev-screen-head', S18B['editor.title']);
    this.grid = el(doc, 'div', 'editor-grid');
    for (let i = 0; i < ED_W * ED_H; i++) {
      const c = button(doc, '', () => this.tap(i), 'editor-cell');
      c.setAttribute('data-i', String(i));
      this.cells.push(c);
      this.grid.append(c);
    }
    const hint = el(doc, 'div', 'editor-hint', S18B['editor.hint']);
    this.note = el(doc, 'div', 'editor-note');
    const tools = el(doc, 'div', 'dev-foot editor-tools');
    this.tools = {
      wall: button(doc, S18B['editor.wall'], () => this.pick('wall'), 'dev-button editor-tool'),
      door: button(doc, S18B['editor.door'], () => this.pick('door'), 'dev-button editor-tool'),
    };
    this.done = button(doc, S18B['editor.done'], () => this.finish(), 'dev-button dev-primary editor-done');
    tools.append(this.tools.wall, this.tools.door, button(doc, S18B['editor.undo'], () => this.back(), 'dev-button editor-undo'), this.done,
      button(doc, S18B['editor.stand'], () => this.stand(), 'dev-button editor-stand'));
    box.append(head, this.grid, hint, this.note, tools);
    this.root.append(box);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** Opens on `state` (edited in place); `onDone` once Done is pressed with an exit, `onStand` on Stand up or Esc. */
  open(state: EditorState, onDone: () => void, onStand: () => void): void {
    this.state = state;
    this.onDone = onDone;
    this.onStand = onStand;
    this.note.textContent = '';
    this.draw();
    this.root.hidden = false;
    this.guardKeys(true);
    this.box.focus();
  }

  close(): void {
    this.root.hidden = true;
    this.guardKeys(false);
    this.onDone = this.onStand = null;
  }

  /** `realDt` real seconds on: pieces placed long enough ago get their rough look. */
  step(realDt: number): void {
    if (!this.isOpen) return;
    let changed = false;
    for (const [i, a] of this.age) {
      const next = a + Math.max(0, realDt);
      this.age.set(i, next);
      if (a < ROUGH_AFTER && next >= ROUGH_AFTER) changed = true;
    }
    if (changed) this.draw();
  }

  dispose(): void {
    this.close();
    this.root.remove();
  }

  private tap(i: number): void {
    const s = this.state;
    if (!s || !place(s, i)) return;
    this.age.set(i, 0);
    this.note.textContent = '';
    this.draw();
  }

  private pick(tool: EdTool): void {
    if (!this.state) return;
    this.state.tool = tool;
    this.draw();
  }

  private back(): void {
    const s = this.state;
    const last = s?.placed[s.placed.length - 1];
    if (!s || !undo(s)) return;
    if (last && !s.placed.some((p) => p.i === last.i)) this.age.delete(last.i);
    this.draw();
  }

  private finish(): void {
    const s = this.state;
    if (!s) return;
    if (!canFinish(s, true)) {
      this.note.textContent = S18B['editor.noexit'];
      return;
    }
    const done = this.onDone;
    this.close();
    done?.();
  }

  private stand(): void {
    const stand = this.onStand;
    this.close();
    stand?.();
  }

  private draw(): void {
    const s = this.state;
    if (!s) return;
    const mine = new Set(s.placed.map((p) => p.i));
    s.tiles.forEach((t, i) => {
      const cls = ['editor-cell', `ed-${t}`];
      if (isTodo(i)) cls.push('ed-todo');
      if (mine.has(i)) cls.push((this.age.get(i) ?? ROUGH_AFTER) < ROUGH_AFTER ? 'ed-fresh' : 'ed-rough');
      this.cells[i]!.className = cls.join(' ');
    });
    for (const k of ['wall', 'door'] as const) this.tools[k].className = `dev-button editor-tool${s.tool === k ? ' on' : ''}`;
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    e.stopPropagation();
    if (e.type === 'keydown' && e.key === 'Escape') {
      e.preventDefault();
      this.stand();
    }
  };

  private guardKeys(on: boolean): void {
    for (const type of ['keydown', 'keyup'] as const) {
      this.doc.removeEventListener(type, this.onKey, true);
      if (on) this.doc.addEventListener(type, this.onKey, true);
    }
  }
}

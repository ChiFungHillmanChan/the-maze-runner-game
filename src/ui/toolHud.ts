import { TOOL_UI } from '../story/script/s18tools';

// The delete tool's HUD (beta stage 10, §10.6): the dev's layer, in its mono. Once the tool is taken a card low on the
// left shows its label (S18 gun.label, the grip's, in pink: the dev never changed it), the shots left (S18 tool.shots)
// and how to raise it (S18 tool.raise: X on a keyboard). Raised, a ring stands at the middle to aim with, the name it
// is on under it, and the card's hint says how to fire (S18 tool.fire) and to lower it. On touch two buttons of its own stand over the
// right thumb: Raise / Lower above Crouch's place, and Delete in Crouch's place while the tool is up (Crouch and
// Lantern are put away then: 21-tool.css). A DOM layer: the tool's system (game/deleteTool) shows it and reads its
// buttons; the filmed-away rule (14-scene-touch.css) puts it away while a scene films.

/** What the tool's HUD shows: null while the tool is not taken (or play is not free for it). */
export interface ToolView {
  raised: boolean;
  shots: number;
  /** Whose name the ring is on (raised), or ''. */
  aim: string;
  touch: boolean;
}

/** Its lines, from the view: the count, the hint (null on touch), and the touch buttons' words. */
export interface ToolTexts {
  shots: string;
  hint: string | null;
  toggle: string;
  fire: string | null;
}

export function toolTexts(v: ToolView): ToolTexts {
  const keys = v.raised ? TOOL_UI.lower : TOOL_UI.raise;
  return {
    shots: TOOL_UI.shots.replace('{n}', String(v.shots)),
    hint: v.touch ? null : v.raised ? `${TOOL_UI.fire.hint} · ${keys.hint}` : keys.hint,
    toggle: keys.touch,
    fire: v.touch && v.raised ? TOOL_UI.fire.touch : null,
  };
}

const div = (doc: Document, className: string): HTMLDivElement => Object.assign(doc.createElement('div'), { className });

export class ToolHud {
  readonly root: HTMLElement;
  readonly toggle: HTMLButtonElement;
  readonly fire: HTMLButtonElement;
  /** Taps on the touch buttons since the last take(): the system reads and clears them each step. */
  private taps = { toggle: false, fire: false };
  private readonly ring: HTMLElement;
  private readonly label: HTMLElement;
  private readonly shots: HTMLElement;
  private readonly aim: HTMLElement;
  private readonly hint: HTMLElement;
  private last: string | null = null;

  constructor(parent: HTMLElement) {
    const doc = parent.ownerDocument;
    this.root = parent.appendChild(div(doc, 'tool-hud'));
    this.root.hidden = true;
    this.ring = this.root.appendChild(div(doc, 'tool-ring'));
    const card = this.root.appendChild(div(doc, 'tool-card'));
    this.label = card.appendChild(div(doc, 'tool-label'));
    this.label.textContent = TOOL_UI.label;
    this.shots = card.appendChild(div(doc, 'tool-shots'));
    this.hint = card.appendChild(div(doc, 'tool-hint'));
    this.aim = this.root.appendChild(div(doc, 'tool-aim'));
    const button = (className: string, tap: 'toggle' | 'fire'): HTMLButtonElement => {
      const b = this.root.appendChild(Object.assign(doc.createElement('button'), { className: `touch-button ${className}`, type: 'button' }));
      b.hidden = true;
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault(); // no focus, no emulated mouse events
        e.stopPropagation(); // never a look's start
        this.taps[tap] = true;
        b.classList.add('down');
      });
      const lift = (): void => void b.classList.remove('down');
      b.addEventListener('pointerup', lift);
      b.addEventListener('pointercancel', lift);
      return b;
    };
    this.toggle = button('tool-toggle', 'toggle');
    this.fire = button('tool-fire', 'fire');
  }

  /** The touch buttons' taps since the last call, cleared. */
  take(): { toggle: boolean; fire: boolean } {
    const t = this.taps;
    this.taps = { toggle: false, fire: false };
    return t;
  }

  /** The HUD for `v`, or hidden (null). Writes the DOM only when something changed. */
  show(v: ToolView | null): void {
    const key = v === null ? null : `${v.raised}|${v.shots}|${v.aim}|${v.touch}`;
    if (key === this.last) return;
    this.last = key;
    this.root.hidden = v === null;
    if (v === null) {
      this.root.classList.remove('raised');
      return;
    }
    const t = toolTexts(v);
    this.root.classList.toggle('raised', v.raised);
    this.ring.hidden = !v.raised;
    this.shots.textContent = t.shots;
    this.shots.classList.toggle('empty', v.shots === 0);
    this.aim.textContent = v.aim;
    this.aim.hidden = !v.raised || v.aim === '';
    this.hint.textContent = t.hint ?? '';
    this.hint.hidden = t.hint === null;
    this.toggle.textContent = t.toggle;
    this.toggle.hidden = !v.touch;
    this.toggle.setAttribute('aria-pressed', String(v.raised));
    this.fire.textContent = t.fire ?? '';
    this.fire.hidden = t.fire === null;
  }

  dispose(): void {
    this.root.remove();
  }
}

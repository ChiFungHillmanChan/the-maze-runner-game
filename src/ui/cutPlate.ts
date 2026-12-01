import type { PlateView } from '../story/lift';
import { el } from './menus';

// The plate on a bed in `_cut/` (beta stage 07, spec §8.5, script S18 bed.plate), read as you stand by it: the
// character's id, when they were removed, and the last thing they said in their sleep. The dev's layer, as the Husks'
// plates over their heads: grey, untextured, the mono face. A card at the top of the screen; it takes no input.

export class CutPlate {
  readonly root: HTMLElement;
  private readonly name: HTMLElement;
  private readonly removed: HTMLElement;
  private readonly line: HTMLElement;
  private shown = '';

  constructor(uiRoot: HTMLElement) {
    const doc = uiRoot.ownerDocument;
    this.root = uiRoot.appendChild(el(doc, 'div', 'cut-plate'));
    this.root.setAttribute('aria-live', 'polite');
    this.name = this.root.appendChild(el(doc, 'div', 'cut-plate-name'));
    this.removed = this.root.appendChild(el(doc, 'div', 'cut-plate-removed'));
    this.line = this.root.appendChild(el(doc, 'div', 'cut-plate-line'));
    this.root.hidden = true;
  }

  /** The plate read now, or none: written only when it changes. */
  show(v: PlateView | null): void {
    const key = v ? `${v.name}|${v.removed}|${v.line ?? ''}` : '';
    if (key === this.shown) return;
    this.shown = key;
    this.root.hidden = v === null;
    if (!v) return;
    this.name.textContent = v.name;
    this.removed.textContent = v.removed;
    this.line.textContent = v.line ? `"${v.line}"` : '';
    this.line.hidden = !v.line;
  }

  dispose(): void {
    this.root.remove();
  }
}

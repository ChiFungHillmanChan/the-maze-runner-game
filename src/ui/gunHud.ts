import { aimLabel, type ShotTarget } from '../story/gun';

// The gun's HUD at the exit (stage 6, spec 8): a ring at the centre to aim with, the bullets left, and whose Husk (or
// who) the ring is on. No gun model is drawn: the crosshair and the shot's sound carry it. Up only while the gun is.

/** What the gun's HUD shows: the bullets left, what the crosshair is on (or ''), and how to fire (null on touch). */
export interface GunView { bullets: number; label: string; hint: string | null }

/** The desktop's line under the count; touch has its Fire button instead. */
export const FIRE_HINT = 'Click to fire';

/** The HUD for the gun as the story gives it (StoryHud.gun) and what the aim is on: null while the gun is not up. */
export function gunView(
  gun: { bullets: number; targets: readonly ShotTarget[] } | null, aim: ShotTarget | null, touch: boolean,
): GunView | null {
  if (gun === null) return null;
  return { bullets: gun.bullets, label: aimLabel(aim), hint: touch ? null : FIRE_HINT };
}

const div = (doc: Document, className: string): HTMLDivElement => Object.assign(doc.createElement('div'), { className });

/** The crosshair, the count, the label and the hint; hidden with show(null). Writes the DOM only when a line changes. */
export class GunHud {
  readonly el: HTMLElement;
  private readonly bullets: HTMLElement;
  private readonly aim: HTMLElement;
  private readonly hint: HTMLElement;
  /** The view drawn last, or null while hidden. */
  private last: GunView | null = null;

  constructor(root: HTMLElement) {
    const doc = root.ownerDocument;
    this.el = div(doc, 'gun-hud');
    this.el.hidden = true;
    this.el.append(div(doc, 'gun-cross'));
    this.bullets = this.el.appendChild(div(doc, 'gun-bullets'));
    this.aim = this.el.appendChild(div(doc, 'gun-aim'));
    this.hint = this.el.appendChild(div(doc, 'gun-hint'));
    root.append(this.el);
  }

  show(v: GunView | null): void {
    const was = this.last;
    this.last = v;
    if (v === null) {
      this.el.hidden = true;
      return;
    }
    this.el.hidden = false;
    if (was?.bullets !== v.bullets) this.bullets.textContent = `Bullets ${v.bullets}`;
    if (was?.label !== v.label) {
      this.aim.textContent = v.label;
      this.aim.hidden = v.label === '';
    }
    if (was?.hint !== v.hint) {
      this.hint.textContent = v.hint ?? '';
      this.hint.hidden = v.hint === null;
    }
  }
}

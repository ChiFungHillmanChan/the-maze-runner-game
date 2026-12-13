import type { InputFrame } from './input';

/** W3C standard layout. Ignore raw device-specific layouts, whose buttons can mean anything. */
export interface PadSample {
  readonly axes: readonly number[];
  readonly buttons: readonly { pressed: boolean }[];
}

export function stick(x: number, y: number): [number, number] {
  const radius = Math.hypot(x, y);
  if (radius <= 0.18 || !Number.isFinite(radius)) return [0, 0];
  const scale = (Math.min(radius, 1) - 0.18) / (0.82 * radius);
  return [x * scale, y * scale];
}

export type MenuAction = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back' | 'start' | 'view' | 'next' | 'use';
const actions: [number, MenuAction][] = [[9, 'start'], [8, 'view'], [1, 'back'], [0, 'ok'], [2, 'use'], [3, 'next'],
  [12, 'up'], [13, 'down'], [14, 'left'], [15, 'right']];

/** One session, across menus and new runs. Latch press edges between animation and simulation ticks. */
export class Pad {
  active = false;
  engaged = false;
  private buttons = 0;
  private edges = 0;
  private held = 0;
  private x = 0;
  private y = 0;
  private dx = 0;
  private dy = 0;
  private last = 0;
  private consumed = 0;

  claim(): boolean {
    this.engaged = this.active;
    return this.engaged;
  }

  flush(): void {
    this.dx = this.dy = this.edges = 0;
  }

  release(): void {
    this.engaged = false;
    this.x = this.y = this.held = 0;
    this.flush();
  }

  disconnect(): void {
    this.release();
    this.active = false;
    this.buttons = this.consumed = this.last = 0;
  }

  read(p: PadSample, now: number, navigate: (action: MenuAction | undefined) => boolean): void {
    const dt = this.last ? Math.min(Math.max(now - this.last, 0), 50) * 0.001 : 0;
    this.last = now;
    const [x, y] = stick(p.axes[0], p.axes[1]);
    const [rx, ry] = stick(p.axes[2], p.axes[3]);
    let mask = 0;
    for (let i = 0; i < 16; i++) if (p.buttons[i]?.pressed) mask |= 1 << i;
    // Virtual d-pad directions for menus, independent of actual d-pad actions in play.
    if (Math.max(Math.abs(x), Math.abs(y)) > 0.56) mask |= 1 << (Math.abs(x) > Math.abs(y) ? x < 0 ? 18 : 19 : y < 0 ? 16 : 17);
    const edge = mask & ~this.buttons;
    this.buttons = mask;
    this.consumed &= mask;
    if (edge || rx || ry || x || y) this.active = true;
    if (!this.active) return;
    if ((mask || x || y || rx || ry) && navigate(actions.find(([i]) => (edge | ((edge & 0xf0000) >> 4)) & (1 << i))?.[1])) {
      this.consumed |= mask;
      this.x = this.y = this.held = 0;
      this.flush();
      return;
    }
    this.held = mask & ~this.consumed;
    this.edges |= edge & ~this.consumed;
    this.x = x;
    this.y = y;
    // At default sensitivity, full deflection turns about 145 degrees per second.
    this.dx += rx * Math.abs(rx) * dt * 1150;
    this.dy += ry * Math.abs(ry) * dt * 900;
  }

  mix(f: InputFrame, filming: boolean): InputFrame {
    if (!this.active) return f;
    const press = (i: number) => !!(this.edges & (1 << i));
    const down = (i: number) => !!(this.held & (1 << i));
    f.skipHeld ||= down(0);
    if (!filming) {
      f.strafe = Math.max(-1, Math.min(1, f.strafe + this.x));
      f.forward = Math.max(-1, Math.min(1, f.forward - this.y));
      f.lookDX += this.dx;
      f.lookDY += this.dy;
      f.sprint ||= down(6) || down(10);
      f.jump ||= press(0);
      f.crouch ||= press(1);
      f.interact ||= press(2);
      f.useHeld ||= down(2);
      f.lantern ||= press(3);
      f.callHeld ||= down(4);
      f.tool ||= press(5);
      f.fire ||= press(7);
      f.journal ||= press(8);
      f.pause ||= press(9);
      f.orbitHeld ||= down(11);
      f.hints ||= press(12);
    }
    this.flush();
    return f;
  }
}

export const pad = new Pad();

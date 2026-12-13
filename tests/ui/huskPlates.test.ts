import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { EDGE_COUNT } from '../../src/core/grid';
import { CallRing } from '../../src/ui/callRing';
import { HuskPlates, PLATE_FADE, PLATE_RANGE, plateSpot, type PlatePose, type PlateText } from '../../src/ui/huskPlates';

// Beta stage 06's two DOM layers on a stand-in DOM (Node has none): where a plate goes and what it says, and the ring.

type Listener = (e: { pointerId: number; clientX: number; clientY: number; preventDefault(): void }) => void;

/** Just enough of an element for the plates and the ring. */
class El {
  className = '';
  textContent = '';
  hidden = false;
  innerHTML = '';
  clientWidth = 800;
  clientHeight = 600;
  readonly kids: El[] = [];
  readonly attrs = new Map<string, string>();
  readonly style = { transform: '', opacity: '', vars: new Map<string, string>(), setProperty(k: string, v: string) { this.vars.set(k, v); } };
  readonly on = new Map<string, Listener>();
  parent: El | null = null;
  readonly classList = {
    add: (c: string) => void (this.className = [...new Set([...this.className.split(' ').filter(Boolean), c])].join(' ')),
    remove: (c: string) => void (this.className = this.className.split(' ').filter((k) => k && k !== c).join(' ')),
    contains: (c: string) => this.className.split(' ').includes(c),
  };
  constructor(readonly ownerDocument: Doc) {}
  appendChild<T extends El>(c: T): T {
    c.parent = this;
    this.kids.push(c);
    return c;
  }
  prepend(c: El): void {
    c.parent = this;
    this.kids.unshift(c);
  }
  remove(): void {
    if (this.parent) this.parent.kids.splice(this.parent.kids.indexOf(this), 1);
    this.parent = null;
  }
  setAttribute(k: string, v: string): void {
    this.attrs.set(k, v);
  }
  addEventListener(type: string, fn: Listener): void {
    this.on.set(type, fn);
  }
  setPointerCapture(): void {}
  fire(type: string, x = 0, y = 0): void {
    this.on.get(type)?.({ pointerId: 1, clientX: x, clientY: y, preventDefault() {} });
  }
  find(cls: string): El[] {
    const out: El[] = [];
    const walk = (e: El): void => {
      if (e.className.split(' ').includes(cls)) out.push(e);
      e.kids.forEach(walk);
    };
    walk(this);
    return out;
  }
}

class Doc {
  createElement(): El {
    return new El(this);
  }
  createElementNS(): El {
    return new El(this);
  }
}

const root = (): El => new El(new Doc());
const text = (o: Partial<PlateText> = {}): PlateText => ({ plate: 'NPC_04', named: false, line: null, slow: false, flash: false, ...o });

/** A camera at (0, 1.7, 0) looking north (-z), 800 × 600. */
const camera = (): THREE.PerspectiveCamera => {
  const c = new THREE.PerspectiveCamera(70, 800 / 600, 0.1, 100);
  c.position.set(0, 1.7, 0);
  c.updateMatrixWorld();
  return c;
};
const pose = (o: Partial<PlatePose> = {}): PlatePose => ({ id: 3, x: 0, z: -8, size: 1, drawn: true, ...o });

describe('plateSpot', () => {
  test('a Husk ahead gets its plate over its head, in the middle; full at hand, fading over the last metres', () => {
    const out = { x: 0, y: 0, alpha: 0 };
    expect(plateSpot(pose(), camera(), 800, 600, null, out)).toBe(true);
    expect(out.x).toBeCloseTo(400);
    expect(out.y).toBeLessThan(300); // above the eye line
    expect(out.alpha).toBe(1);
    expect(plateSpot(pose({ z: -(PLATE_RANGE - PLATE_FADE / 2) }), camera(), 800, 600, null, out)).toBe(true);
    expect(out.alpha).toBeCloseTo(0.5);
  });

  test('none for a Husk not drawn, behind, too far, off the view, or behind a wall', () => {
    const out = { x: 0, y: 0, alpha: 0 };
    expect(plateSpot(pose({ drawn: false }), camera(), 800, 600, null, out)).toBe(false);
    expect(plateSpot(pose({ z: 8 }), camera(), 800, 600, null, out)).toBe(false);
    expect(plateSpot(pose({ z: -(PLATE_RANGE + 1) }), camera(), 800, 600, null, out)).toBe(false);
    expect(plateSpot(pose({ x: 40 }), camera(), 800, 600, null, out)).toBe(false);
    const walls = new Uint8Array(EDGE_COUNT).fill(1);
    expect(plateSpot(pose(), camera(), 800, 600, walls, out)).toBe(false);
  });
});

describe('HuskPlates', () => {
  test('only visible plates need dimensions, read once for every plate in a frame', () => {
    const ui = root(), plates = new HuskPlates(ui as unknown as HTMLElement), layer = ui.kids[0];
    let reads = 0, height = 321;
    Object.defineProperties(layer, {
      clientWidth: { get() { reads++; return 569; } },
      clientHeight: { get() { reads++; return height; } },
    });
    const cam = camera(), poses = [pose(), pose({ id: 5, x: 1.23 })];
    plates.update([], cam, null, false, () => text());
    plates.update(poses, cam, null, true, () => text());
    plates.update(poses, cam, new Uint8Array(EDGE_COUNT).fill(1), false, () => text());
    expect(reads).toBe(0);
    plates.update(poses, cam, null, false, () => text());
    expect(reads).toBe(2);
    for (const [i, p] of poses.entries()) {
      const at = { x: 0, y: 0, alpha: 0 };
      expect(plateSpot(p, cam, 569, height, null, at)).toBe(true);
      expect(layer.kids[i].style.transform).toBe(`translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -100%)`);
    }
    height = 0;
    plates.update(poses, cam, null, false, () => text());
    expect(layer.kids.every(k => k.hidden)).toBe(true);
    expect(reads).toBe(4);
  });

  test('a plate a Husk in view, its text and look written; put away when hidden or out of view', () => {
    const ui = root(), plates = new HuskPlates(ui as unknown as HTMLElement);
    expect(ui.kids[0].className).toBe('husk-plates'); // first: under every panel
    const said = new Map<number, PlateText>([[3, text({ line: 'An old line.' })], [5, text({ plate: 'Ivo', named: true })]]);
    plates.update([pose(), pose({ id: 5, x: 1 })], camera(), null, false, (id) => said.get(id)!);
    const [a, b] = ui.find('husk-plate');
    expect([a.hidden, b.hidden]).toEqual([false, false]);
    expect(a.find('husk-plate-name')[0].textContent).toBe('NPC_04');
    expect(a.find('husk-plate-line')[0]).toMatchObject({ textContent: 'An old line.', hidden: false });
    expect(b.className).toBe('husk-plate named');
    expect(b.find('husk-plate-line')[0].hidden).toBe(true);
    said.set(3, text({ flash: true }));
    plates.update([pose(), pose({ id: 5, z: 8 })], camera(), null, false, (id) => said.get(id)!);
    expect([a.className, a.find('husk-plate-line')[0].hidden, b.hidden]).toEqual(['husk-plate flash', true, true]);
    plates.update([pose()], camera(), null, true, (id) => said.get(id)!);
    expect(a.hidden).toBe(true);
  });
});

describe('CallRing', () => {
  test('the names round the middle, the oldest at the top, the pick lit; closed, none', () => {
    const ui = root(), ring = new CallRing(ui as unknown as HTMLElement);
    expect(ring.isOpen).toBe(false);
    ring.show({ names: ['Ivo', 'Cass', 'Oren', 'Remy'], pick: 1, plate: 'NPC_03' });
    expect(ring.isOpen).toBe(true);
    const names = ui.find('call-ring-name');
    expect(names.map((n) => n.textContent)).toEqual(['Ivo', 'Cass', 'Oren', 'Remy']);
    expect(names.map((n) => n.style.vars.get('--a'))).toEqual(['0.00deg', '90.00deg', '180.00deg', '270.00deg']);
    expect(names.map((n) => n.classList.contains('picked'))).toEqual([false, true, false, false]);
    expect(ui.find('call-ring-plate')[0].textContent).toBe('NPC_03');
    ring.show({ names: ['Ivo', 'Cass', 'Oren', 'Remy'], pick: null, plate: 'NPC_03' });
    expect(names.some((n) => n.classList.contains('picked'))).toBe(false);
    ring.show(null);
    expect(ring.isOpen).toBe(false);
  });

  test('the hint under the middle, and the mouth: held, dragged, lifted; hidden, it lets go', () => {
    const ui = root(), ring = new CallRing(ui as unknown as HTMLElement);
    const hint = ui.find('call-ring-hint')[0], mouth = ui.find('call-ring-mouth')[0];
    expect(hint.hidden).toBe(true);
    ring.hint('Hold Q to call a name');
    expect(hint).toMatchObject({ hidden: false, textContent: 'Hold Q to call a name' });
    ring.hint(null);
    expect(hint.hidden).toBe(true);
    expect(mouth.hidden).toBe(true);
    ring.showMouth(true);
    expect(mouth.hidden).toBe(false);
    mouth.fire('pointerdown', 100, 200);
    mouth.fire('pointermove', 130, 160);
    expect([ring.touchHeld, ring.finger.x, ring.finger.y]).toEqual([true, 30, -40]);
    mouth.fire('pointerup');
    expect(ring.touchHeld).toBe(false);
    mouth.fire('pointerdown', 0, 0);
    ring.showMouth(false);
    expect([ring.touchHeld, mouth.hidden]).toEqual([false, true]);
  });
});

import { expect, test } from 'vitest';
import type { ShotTarget } from '../../src/story/gun';
import { FIRE_HINT, GunHud, gunView } from '../../src/ui/gunHud';

const cass: ShotTarget = { kind: 'husk', id: 1, x: 0, z: -10, size: 1 }; // NPC_02, Cass's (beta stage 06's owners)

test("gunView: null while the gun is down; else the count, the label, and the hint on a desktop only", () => {
  const gun = { bullets: 20, targets: [cass] };
  expect(gunView(null, cass, false)).toBeNull();
  expect(gunView(gun, cass, false)).toEqual({ bullets: 20, label: "Cass's Husk", hint: 'Click to fire' });
  expect(FIRE_HINT).toBe('Click to fire');
  expect(gunView(gun, cass, true)).toEqual({ bullets: 20, label: "Cass's Husk", hint: null });
  expect(gunView({ bullets: 3, targets: [] }, null, false)).toEqual({ bullets: 3, label: '', hint: FIRE_HINT });
});

// Just enough of a DOM to build the HUD on (Node has none).
class El {
  className = '';
  textContent = '';
  hidden = false;
  readonly kids: El[] = [];
  constructor(readonly ownerDocument: unknown) {}
  appendChild(c: El): El {
    this.kids.push(c);
    return c;
  }
  append(...cs: El[]): void {
    this.kids.push(...cs);
  }
  find(className: string): El {
    const hit = this.all().find((e) => e.className.split(' ').includes(className));
    if (!hit) throw new Error(`no .${className}`);
    return hit;
  }
  private all(): El[] {
    return this.kids.flatMap((k) => [k, ...k.all()]);
  }
}

test('GunHud: hidden at first; show writes the count and the label; show(null) hides it', () => {
  const doc = { createElement: () => new El(doc) };
  const root = new El(doc);
  const hud = new GunHud(root as unknown as HTMLElement);
  const el = root.find('gun-hud');
  expect(hud.el).toBe(el);
  expect(el.hidden).toBe(true);
  root.find('gun-cross'); // the ring is there
  hud.show({ bullets: 20, label: "Cass's Husk", hint: FIRE_HINT });
  expect(el.hidden).toBe(false);
  expect(root.find('gun-bullets').textContent).toBe('Bullets 20');
  expect(root.find('gun-aim').textContent).toBe("Cass's Husk");
  expect(root.find('gun-hint')).toMatchObject({ textContent: 'Click to fire', hidden: false });
  hud.show({ bullets: 19, label: '', hint: null });
  expect(root.find('gun-bullets').textContent).toBe('Bullets 19');
  expect(root.find('gun-aim').hidden).toBe(true);
  expect(root.find('gun-hint').hidden).toBe(true);
  hud.show(null);
  expect(el.hidden).toBe(true);
  hud.show({ bullets: 19, label: 'Mara', hint: null });
  expect([el.hidden, root.find('gun-aim').textContent, root.find('gun-aim').hidden]).toEqual([false, 'Mara', false]);
});

import * as THREE from 'three';
import { describe, expect, test, vi } from 'vitest';
import { BASE_PROPS, SHELTER, WALKIN_HOUSES, type BaseProp } from '../../src/core/baseLayout';
import { CELL_COUNT, cellCenter } from '../../src/core/grid';
import { BASE_BREAKABLES, DOOR_W, PEN_EDGE, PEN_GATE as PEOPLE_PEN_GATE, breakable, type BreakLook } from '../../src/people/breakables';
import { BreakablesView, CHAR, addPiece, addWreck, wreckYaw, type PieceShown } from '../../src/render/breakables';
import { HouseDoors } from '../../src/render/base/doors';
import { addHouse, doorOf } from '../../src/render/base/houses';
import type { BaseMaterials } from '../../src/render/base/materials';
import { SLOTS, Solid, frameOf, type Slot } from '../../src/render/base/solid';
import { PEN_GATE, addYardThing, penGate, penRails, tinted } from '../../src/render/base/yard';
import { drawCost } from './drawCost';

// The breakable pieces' looks (stage 8, Task 2): the pen's gate and front rails move out of the composed base into a layer
// of their own, each house's door gets a smashed and a burnt look over it, and the maze's wreck is a swallowed handcart.

const mats = (): BaseMaterials =>
  Object.fromEntries(SLOTS.map((s) => [s, new THREE.MeshStandardMaterial({ vertexColors: true })])) as unknown as BaseMaterials;
const plain = mats();
const pen: BaseProp = BASE_PROPS.find((p) => p.kind === 'pen')!;

const verts = (m: THREE.Mesh | undefined): THREE.Vector3[] => {
  if (!m) return [];
  const p = m.geometry.getAttribute('position');
  return Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i));
};
const meshOf = (s: Solid, slot: Slot): THREE.Mesh | undefined => s.meshes(plain).find((m) => m.name === `base:${slot}`);
/** The wood vertices of `s` in prop `p`'s frame. */
const woodIn = (s: Solid, p: BaseProp): THREE.Vector3[] => {
  const inv = frameOf(p).invert();
  return verts(meshOf(s, 'wood')).map((v) => v.applyMatrix4(inv));
};
const inPen = (draw: (s: Solid) => void): Solid => {
  const s = new Solid();
  s.at(frameOf(pen));
  draw(s);
  return s;
};
const shown = (look: (id: string) => BreakLook): PieceShown[] => BASE_BREAKABLES.map((b) => ({ id: b.id, look: look(b.id) }));
const meshNamed = (v: BreakablesView, name: string): THREE.Mesh => v.getObjectByName(name) as THREE.Mesh;
/** The hex (sRGB, as written) of each vertex colour of `m`. */
const hexes = (m: THREE.Mesh | undefined): number[] => {
  if (!m) return [];
  const c = m.geometry.getAttribute('color');
  return Array.from({ length: c.count }, (_, i) => new THREE.Color().setRGB(c.getX(i), c.getY(i), c.getZ(i), THREE.LinearSRGBColorSpace).getHex());
};
const channels = (c: number): number[] => [(c >> 16) & 0xff, (c >> 8) & 0xff, c & 0xff];

describe('doorOf', () => {
  test('is the real door: the hinged leaf of every house with one (render/base/doors), its width, foot, height and face', () => {
    const doored = BASE_PROPS.filter((p) => doorOf(p) !== null);
    expect(doored.length).toBe(11);
    const doors = new HouseDoors(new THREE.MeshStandardMaterial()), mesh = doors.leaves;
    mesh.geometry.computeBoundingBox();
    let leaf = 0;
    for (const p of doored) {
      const d = doorOf(p)!, inv = frameOf(p).invert(), boxes: THREE.Box3[] = [];
      for (const _ of Array.from({ length: d.w > 2 ? 2 : 1 })) {
        const m = new THREE.Matrix4();
        mesh.getMatrixAt(leaf++, m);
        boxes.push(mesh.geometry.boundingBox!.clone().applyMatrix4(m).applyMatrix4(inv));
      }
      const all = boxes.reduce((a, b) => a.union(b), new THREE.Box3());
      // Shut, the leaves span the opening (their far edge 0.03 m into the latch jamb, their ironwork a little more) ...
      expect(Math.abs(all.min.x + d.w / 2), p.id).toBeLessThanOrEqual(0.04);
      expect(Math.abs(all.max.x - d.w / 2), p.id).toBeLessThanOrEqual(0.04);
      // ... from the flush threshold to the head, standing in the wall's face.
      expect(all.min.y, p.id).toBeCloseTo(d.foot, 3);
      expect(all.max.y, p.id).toBeCloseTo(d.foot + d.h, 2);
      expect(all.min.z, p.id).toBeGreaterThanOrEqual(d.face - 0.1 - 1e-6);
      expect(all.max.z, p.id).toBeLessThan(d.face + 0.15);
      expect(DOOR_W[p.kind as keyof typeof DOOR_W], p.id).toBe(d.w);
      expect(d.w, p.id).toBeGreaterThanOrEqual(1.1); // part 6.2: every door at least 1.1 m clear
    }
    expect(leaf).toBe(doors.count);
  });

  test('the open shelter and the pen have none', () => {
    expect(doorOf(SHELTER)).toBeNull();
    expect(doorOf(pen)).toBeNull();
  });
});

describe("the pen's gate and front rails", () => {
  test("its frame is the registry's: the same gate, and the slats' fronts on the fence line", () => {
    expect(PEN_GATE).toBe(PEOPLE_PEN_GATE);
    const s = inPen((q) => penGate(q, pen)), hz = pen.d / 2 - PEN_EDGE, inv = frameOf(pen).invert(), m = meshOf(s, 'wood')!;
    const pos = m.geometry.getAttribute('position'), nor = m.geometry.getAttribute('normal'), p = new THREE.Vector3(), n = new THREE.Vector3();
    const slatYs = [0.305, 0.395, 0.655, 0.745, 1.005, 1.095];
    let fronts = 0;
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(inv);
      n.fromBufferAttribute(nor, i).transformDirection(inv);
      if (n.z < 0.99 || !slatYs.some((y) => Math.abs(p.y - y) < 1e-6)) continue;
      fronts++;
      expect(Math.abs(p.z - hz)).toBeLessThanOrEqual(0.06);
    }
    expect(fronts).toBeGreaterThanOrEqual(12); // three slats, four corners each
  });

  test('nothing is drawn twice: the composed pen has no gate and no front rails, which penGate and penRails draw', () => {
    const hx = pen.w / 2 - PEN_EDGE, hz = pen.d / 2 - PEN_EDGE, tops = [0.545, 1.045, 1.095];
    const composed = new Solid();
    addYardThing(composed, pen);
    const onFront = woodIn(composed, pen).filter((v) => Math.abs(v.x) < hx - 0.1 && Math.abs(v.z - hz) < 0.08 && tops.some((y) => Math.abs(v.y - y) < 1e-6));
    expect(onFront).toEqual([]);
    expect(woodIn(inPen((q) => penGate(q, pen)), pen).some((v) => Math.abs(v.y - 1.095) < 1e-6)).toBe(true);
    const west = woodIn(inPen((q) => penRails(q, pen, -1)), pen);
    expect(west.some((v) => Math.abs(v.y - 1.045) < 1e-6)).toBe(true);
    for (const v of west) expect(v.x).toBeLessThan(-PEN_GATE / 2 + 1e-6);
    const east = woodIn(inPen((q) => penRails(q, pen, 1)), pen);
    for (const v of east) expect(v.x).toBeGreaterThan(PEN_GATE / 2 - 1e-6);
  });
});

describe('the pieces', () => {
  test('a burnt piece is its broken look, every colour mixed 70% toward CHAR', () => {
    for (const id of ['pen.gate', 'pen.west', 'door.hut2', 'door.workshop']) {
      const broken = new Solid(), burnt = new Solid();
      addPiece(broken, breakable(id), 'broken');
      addPiece(burnt, breakable(id), 'burnt');
      const a = hexes(meshOf(broken, 'wood')), b = hexes(meshOf(burnt, 'wood'));
      expect(b.length, id).toBe(a.length);
      expect(a.length, id).toBeGreaterThan(0);
      a.forEach((c, i) => {
        const want = channels(tinted(c, CHAR)), got = channels(b[i]);
        for (let k = 0; k < 3; k++) expect(Math.abs(got[k] - want[k]), id).toBeLessThanOrEqual(1);
      });
    }
  });

  test('an intact door adds nothing: the house shows its own', () => {
    const s = new Solid();
    addPiece(s, breakable('door.healer'), 'intact');
    expect(s.triangles).toBe(0);
  });

  test('a burnt door has soot over its lintel, a broken one none', () => {
    const d = doorOf(BASE_PROPS.find((p) => p.id === 'healer')!)!;
    const over = (look: BreakLook): THREE.Vector3[] => {
      const s = new Solid(), p = BASE_PROPS.find((q) => q.id === 'healer')!;
      addPiece(s, breakable('door.healer'), look);
      const inv = frameOf(p).invert();
      return verts(meshOf(s, 'plaster')).map((v) => v.applyMatrix4(inv)).filter((v) => v.y > d.foot + d.h + 0.1);
    };
    expect(over('broken')).toEqual([]);
    const soot = over('burnt');
    expect(soot.length).toBeGreaterThan(0);
    for (const v of soot) expect(v.z).toBeCloseTo(d.face + 0.02, 6);
  });
});

describe('BreakablesView', () => {
  test('all intact and no wreck: one draw, the wood, and a second apply of the same rebuilds nothing', () => {
    const v = new BreakablesView(mats());
    expect(v.name).toBe('breakPieces');
    expect(v.apply(shown(() => 'intact'), null)).toBe(true);
    expect(v.apply(shown(() => 'intact'), null)).toBe(false);
    const cost = drawCost(v);
    expect(cost.draws).toBe(1);
    expect(cost.triangles).toBeLessThan(2000);
    expect(meshNamed(v, 'breakPieces:wood').visible).toBe(true);
    expect(meshNamed(v, 'breakPieces:plaster').visible).toBe(false);
  });

  test("a broken door shows no dark panel: its doorway stays open to the room behind (part 6), its planks hang and lie in front", () => {
    const v = new BreakablesView(mats());
    expect(v.apply(shown((id) => (id === 'door.healer' ? 'broken' : 'intact')), null)).toBe(true);
    expect(meshNamed(v, 'breakPieces:plaster').visible).toBe(false);
    const wood = meshNamed(v, 'breakPieces:wood');
    expect(wood.visible).toBe(true);
    expect(wood.geometry.boundingBox!.containsPoint(new THREE.Vector3(-42, 0.03, 11.5))).toBe(true);
  });

  test("a broken door's hinged leaves are hidden while it is broken, and hang again when it is mended (render/base/doors)", () => {
    const doors = new HouseDoors(new THREE.MeshStandardMaterial()), m = new THREE.Matrix4(), healer = WALKIN_HOUSES.findIndex((p) => p.id === 'healer');
    const leafOf = (): number => { let i = 0; for (let h = 0; h < healer; h++) i += WALKIN_HOUSES[h].kind === 'workshop' ? 2 : 1; return i; };
    doors.setBroken(healer, true);
    doors.leaves.getMatrixAt(leafOf(), m);
    expect(m.determinant()).toBe(0);
    doors.setBroken(healer, false);
    doors.leaves.getMatrixAt(leafOf(), m);
    expect(m.determinant()).not.toBe(0);
  });

  test('each changing apply disposes the geometry it replaced, and an unchanged one disposes nothing', () => {
    const v = new BreakablesView(mats());
    v.apply(shown(() => 'intact'), null);
    const meshes = v.children as THREE.Mesh[];
    expect(meshes.length).toBe(4);
    const watch = (): { before: THREE.BufferGeometry[]; spies: ReturnType<typeof vi.spyOn>[] } => {
      const before = meshes.map((m) => m.geometry);
      return { before, spies: before.map((g) => vi.spyOn(g, 'dispose')) };
    };
    let w = watch();
    expect(v.apply(shown(() => 'intact'), null)).toBe(false);
    for (const s of w.spies) expect(s).not.toHaveBeenCalled();
    w = watch();
    expect(v.apply(shown((id) => (id === 'pen.gate' ? 'broken' : 'intact')), { cell: 100, look: 'intact' })).toBe(true);
    meshes.forEach((m, i) => {
      expect(m.geometry).not.toBe(w.before[i]);
      expect(w.spies[i]).toHaveBeenCalledTimes(1);
    });
    // Only the wreck changes: the pieces' geometry stays.
    w = watch();
    expect(v.apply(shown((id) => (id === 'pen.gate' ? 'broken' : 'intact')), { cell: 100, look: 'broken' })).toBe(true);
    meshes.forEach((m, i) => {
      const wreck = m.name.startsWith('breakWreck');
      expect(m.geometry === w.before[i], m.name).toBe(!wreck);
      expect(w.spies[i], m.name).toHaveBeenCalledTimes(wreck ? 1 : 0);
    });
  });

  test('the budget: every piece burnt and the wreck broken is at most 4 draws and under 6,000 triangles', () => {
    const v = new BreakablesView(mats());
    v.apply(shown(() => 'burnt'), { cell: 100, look: 'broken' });
    const cost = drawCost(v);
    expect(cost.draws).toBeLessThanOrEqual(4);
    expect(cost.triangles).toBeLessThan(6000);
    for (const look of ['broken', 'intact'] as const) {
      v.apply(shown(() => 'broken'), { cell: 100, look });
      expect(drawCost(v).triangles, look).toBeLessThan(6000);
    }
  });

  test('the wreck stands at its cell, on the ground, turned by its cell', () => {
    const v = new BreakablesView(mats());
    for (const cell of [0, 100, 437, CELL_COUNT - 1]) {
      for (const look of ['intact', 'broken', 'burnt'] as const) {
        v.apply(shown(() => 'intact'), { cell, look });
        const box = new THREE.Box3();
        for (const n of ['breakWreck:wood', 'breakWreck:plaster']) {
          const m = meshNamed(v, n);
          if (m.visible) box.union(m.geometry.boundingBox!);
        }
        const c = cellCenter(cell), mid = box.getCenter(new THREE.Vector3());
        expect(Math.hypot(mid.x - c.x, mid.z - c.z), `${cell} ${look}`).toBeLessThan(1);
        expect(box.min.y, `${cell} ${look}`).toBeGreaterThan(-0.15);
        expect(box.min.y, `${cell} ${look}`).toBeLessThan(0.05);
      }
    }
    expect(wreckYaw(1)).toBeCloseTo(2.39996, 9);
    for (const cell of [0, 7, 999]) expect(wreckYaw(cell)).toBeGreaterThanOrEqual(0);
    for (const cell of [0, 7, 999]) expect(wreckYaw(cell)).toBeLessThan(Math.PI * 2);
  });

  test('no wreck hides its pair, and the wreck alone draws in its own pair', () => {
    const v = new BreakablesView(mats());
    v.apply(shown(() => 'intact'), { cell: 100, look: 'intact' });
    expect(meshNamed(v, 'breakWreck:wood').visible).toBe(true);
    v.apply(shown(() => 'intact'), null);
    expect(meshNamed(v, 'breakWreck:wood').visible).toBe(false);
    expect(meshNamed(v, 'breakWreck:plaster').visible).toBe(false);
  });

  test("every mesh wears one of the materials it was given, so there is no new program, and casts and takes shadows", () => {
    const m = mats(), v = new BreakablesView(m), given = Object.values(m) as THREE.Material[];
    v.apply(shown(() => 'burnt'), { cell: 100, look: 'broken' });
    const meshes = v.children as THREE.Mesh[];
    expect(meshes.length).toBe(4);
    for (const mesh of meshes) {
      expect(given.includes(mesh.material as THREE.Material), mesh.name).toBe(true);
      expect(mesh.castShadow && mesh.receiveShadow, mesh.name).toBe(true);
    }
    expect(meshNamed(v, 'breakPieces:wood').material).toBe(m.wood);
    expect(meshNamed(v, 'breakPieces:plaster').material).toBe(m.plaster);
  });

  test('addWreck sets its own frame: what it draws lies about its cell, whatever frame came before', () => {
    const s = new Solid();
    s.at(frameOf(pen));
    addWreck(s, 100, 'intact');
    const c = cellCenter(100), box = new THREE.Box3();
    for (const m of s.meshes(plain)) box.union(m.geometry.boundingBox!);
    const mid = box.getCenter(new THREE.Vector3());
    expect(Math.hypot(mid.x - c.x, mid.z - c.z)).toBeLessThan(1);
  });
});

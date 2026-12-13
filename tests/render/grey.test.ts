import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import type { MakeCanvas } from '../../src/render/floatNotes';
import { lightShare } from '../../src/render/gfx/finishPasses';
import { GREY, GREY_FAR, GREY_FOG, GREY_SKY } from '../../src/render/grey/greySky';
import { CONTENT_NEAR, GreyView } from '../../src/render/grey/greyView';
import { GLOW, worldGeometry } from '../../src/render/grey/greyWorlds';
import { Shape } from '../../src/render/grey/shape';
import { GREY_ENTRY, GREY_ORIGIN, GREY_WORLDS, greyWorld, type GreyShape } from '../../src/story/grey';
import { sceneFor } from '../../src/story/scenes';
import { drawCost } from './drawCost';

// Beta stage 09's look: the grey's light, the floor, the wall from outside, the six worlds and their names.

const fakeCanvas: MakeCanvas = (w, h) => {
  const g = { font: '', textBaseline: '', fillStyle: '', fillRect: () => {}, fillText: () => {}, measureText: (t: string) => ({ width: t.length * 24 }) };
  return { width: w, height: h, getContext: () => g } as unknown as HTMLCanvasElement;
};

const OPEN: GreyShape = { way: 'hole', shut: false, sixth: false };
const at = (x: number, z: number): { x: number; y: number; z: number } => ({ x, y: 1.7, z });
const ENTRY = at(GREY_ENTRY.x, GREY_ENTRY.z);

function view(canvas: MakeCanvas | null = fakeCanvas): { v: GreyView; scene: THREE.Scene } {
  const scene = new THREE.Scene();
  return { v: new GreyView(scene, canvas), scene };
}

function named(root: THREE.Object3D, name: string): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  root.traverse((o) => void (o.name === name && out.push(o)));
  return out;
}

/** Shown under root: whether o and every parent up to root is visible. */
function shown(o: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p && p !== root.parent; p = p.parent) if (!p.visible) return false;
  return true;
}

/** Lines drawn under root (a LineSegments is a draw; drawCost counts meshes). */
function lineDraws(root: THREE.Object3D): number {
  let n = 0;
  root.traverseVisible((o) => void ((o as THREE.LineSegments).isLineSegments && n++));
  return n;
}

describe('the grey\'s light', () => {
  test('no sun, no night; the fog is the background, so what it swallows is the grey', () => {
    expect(GREY_SKY.fogColor).toBe(GREY);
    expect(GREY_SKY.background).toBe(GREY);
    expect(GREY_SKY.sunIntensity).toBe(0);
    expect(GREY_SKY.night).toBe(0);
    expect(GREY_SKY.fogFar).toBe(GREY_FOG);
    // The sun under the ground: the finish takes no light share, so no soft corner shadows round you and no vignette.
    expect(lightShare({ night: GREY_SKY.night, dim: 1, sun: GREY_SKY.sunDir.y })).toBe(0);
  });

  test('the far plane reaches past the furthest cube from the wall; the fog closes long before', () => {
    for (const w of GREY_WORLDS) expect(Math.hypot(w.x - GREY_ENTRY.x, w.z - GREY_ENTRY.z) + w.size).toBeLessThan(GREY_FAR);
    expect(GREY_FOG * 2).toBeLessThan(GREY_FAR);
  });
});

describe('the view', () => {
  test('in the maze it is hidden and nothing is made', () => {
    const { v, scene } = view();
    v.update(at(0, 0), OPEN, 0);
    expect(v.group.parent).toBe(scene);
    expect(v.group.visible).toBe(false);
    expect(v.group.children.length).toBe(0);
  });

  test('out there: the floor under the eye in whole tiles, the wall with the hole open, pink-edged', () => {
    const { v } = view();
    v.update(ENTRY, OPEN, 0);
    expect(v.group.visible).toBe(true);
    const floor = named(v.group, 'grey.floor')[0]!;
    expect(floor.position.x % 8).toBe(0);
    expect(floor.position.z % 8).toBe(0);
    expect(Math.abs(floor.position.x - ENTRY.x)).toBeLessThan(8);
    expect(Math.abs(floor.position.z - ENTRY.z)).toBeLessThan(8);
    v.update(at(ENTRY.x + 13.5, ENTRY.z - 29), OPEN, 1);
    expect(floor.position.x).toBe(Math.floor((ENTRY.x + 13.5) / 8) * 8);
    const frame = named(v.group, 'grey.frame')[0]!, plug = named(v.group, 'grey.plug')[0]!, through = named(v.group, 'grey.through')[0]!;
    expect(shown(frame, v.group) && shown(through, v.group)).toBe(true);
    expect(shown(plug, v.group)).toBe(false);
    // The way through faces the grey alone: a camera in the opening (the chase's, behind you) sees through it.
    const n = (through as THREE.Mesh).geometry.getAttribute('position');
    const a = new THREE.Vector3().fromBufferAttribute(n, 0), b = new THREE.Vector3().fromBufferAttribute(n, 1), c = new THREE.Vector3().fromBufferAttribute(n, 2);
    const normal = b.sub(a).cross(c.sub(a)).normalize();
    expect(normal.z).toBeCloseTo(-1, 6);
    expect(((through as THREE.Mesh).material as THREE.Material).side).toBe(THREE.FrontSide);
  });

  test('shut, the opening is patched; a door is its own wall, the hole\'s hidden', () => {
    const { v } = view();
    v.update(ENTRY, { ...OPEN, shut: true }, 0);
    expect(shown(named(v.group, 'grey.plug')[0]!, v.group)).toBe(true);
    expect(shown(named(v.group, 'grey.frame')[0]!, v.group)).toBe(false);
    v.update(ENTRY, { way: 'door', shut: false, sixth: false }, 0);
    const hole = named(v.group, 'grey.wall.hole')[0]!, door = named(v.group, 'grey.wall.door')[0]!;
    expect(hole.visible).toBe(false);
    expect(door.visible).toBe(true);
    // The door's opening is the door's size: its frame no taller than it, the wall over it whole.
    const box = new THREE.Box3().setFromObject(named(door, 'grey.frame')[0]!);
    expect(box.max.y).toBeLessThan(2.6);
    expect(box.max.x - box.min.x).toBeLessThan(1.8);
  });

  test('MAZE!! is there only once the sixth shows, its name with it', () => {
    const { v } = view();
    v.update(ENTRY, OPEN, 0);
    expect(v.world('maze')!.root.visible).toBe(false);
    const fiveNames = (v.names!.geometry.getAttribute('position') as THREE.BufferAttribute).count;
    expect(fiveNames).toBe(5 * 6);
    v.update(ENTRY, { ...OPEN, sixth: true }, 0);
    expect(v.world('maze')!.root.visible).toBe(true);
    // A beacon above even the tallest cube, visible from the arc through fog.
    expect(new THREE.Box3().setFromObject(v.world('maze')!.edges).max.y).toBeGreaterThan(20);
    expect((v.names!.geometry.getAttribute('position') as THREE.BufferAttribute).count).toBe(6 * 6);
  });

  test('without a page no names are made; all else is', () => {
    const { v } = view(null);
    v.update(ENTRY, OPEN, 0);
    expect(v.names).toBeNull();
    expect(v.world('jump')).not.toBeNull();
  });

  test('a diorama is drawn only near; its cube always', () => {
    const { v } = view();
    v.update(ENTRY, OPEN, 0);
    const jump = greyWorld('jump');
    expect(v.world('jump')!.content.visible).toBe(false);
    expect(v.world('jump')!.edges.visible).toBe(true);
    v.update(at(jump.x, jump.z + CONTENT_NEAR - 10), OPEN, 0);
    expect(v.world('jump')!.content.visible).toBe(true);
  });

  test('the draw budget: a handful from the wall, three a world at most near it, no shadows anywhere', () => {
    const { v } = view();
    v.update(ENTRY, { ...OPEN, sixth: true }, 0);
    const fromWall = drawCost(v.group).draws + lineDraws(v.group);
    expect(fromWall).toBeLessThanOrEqual(1 + 4 + 6 * 2 + 1);
    const pal = greyWorld('pal');
    v.update(at(pal.x, pal.z + 4), { ...OPEN, sixth: true }, 0);
    for (const w of GREY_WORLDS) {
      const root = v.world(w.id)!.root;
      expect(drawCost(root).draws + lineDraws(root), w.id).toBeLessThanOrEqual(3);
    }
    expect(drawCost(v.group).casting).toBe(0);
    v.group.traverse((o) => {
      expect(o.castShadow).toBe(false);
      expect(o.receiveShadow).toBe(false);
    });
    expect(drawCost(v.group).triangles).toBeLessThan(60_000);
  });

  test('unlit and untone-mapped throughout; the floor, wall and dioramas fogged, the glow and the names not', () => {
    const { v } = view();
    v.update(ENTRY, { ...OPEN, sixth: true }, 0);
    v.group.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (!m) return;
      expect(m.type === 'MeshBasicMaterial' || m.type === 'LineBasicMaterial', o.name).toBe(true);
      expect(m.toneMapped, o.name).toBe(false);
      const fogged = ['grey.floor', 'grey.wall', 'grey.wallLines', 'grey.through', 'grey.plug', 'grey.diorama'].includes(o.name);
      expect((m as THREE.MeshBasicMaterial).fog, o.name).toBe(fogged);
    });
  });

  test('dispose takes it out of the scene', () => {
    const { v, scene } = view();
    v.update(ENTRY, OPEN, 0);
    v.dispose();
    expect(scene.children.includes(v.group)).toBe(false);
  });

  test('Off the Map reveals the globe only between its two cuts, then restores the wall and floor even on a skip', () => {
    const [pull, down] = sceneFor('end.out').camera.filter((k) => k.cut);
    let t: number | null = pull.t - 0.01;
    const v = new GreyView(new THREE.Scene(), null, () => t);
    const frame = () => v.update(ENTRY, { ...OPEN, shut: true }, 0);
    frame();
    const floor = v.group.getObjectByName('grey.floor')!, wall = v.group.getObjectByName('grey.wall')!;
    expect(v.group.getObjectByName('grey.glassMaze')).toBeUndefined();
    t = pull.t;
    frame();
    const globe = v.group.getObjectByName('grey.glassMaze')!;
    const miniature = globe.getObjectByName('grey.miniature') as THREE.Mesh;
    const angle = miniature.rotation.y;
    expect(shown(globe, v.group)).toBe(true);
    expect(shown(wall, v.group) || shown(floor, v.group)).toBe(false);
    expect(drawCost(globe).draws).toBe(4);
    expect(drawCost(globe).triangles).toBeLessThan(30000);
    for (const end of [down.t, null]) {
      t = down.t - 0.1;
      frame();
      expect(miniature.rotation.y).not.toBe(angle);
      expect(shown(globe, v.group)).toBe(true);
      t = end;
      frame();
      expect(shown(globe, v.group)).toBe(false);
      expect(shown(wall, v.group) && shown(floor, v.group)).toBe(true);
    }
    let disposed = 0;
    miniature.geometry.addEventListener('dispose', () => disposed++);
    v.dispose();
    expect(disposed).toBe(1);
  });
});

describe('the worlds\' art', () => {
  test('each diorama fits in its cube, on its floor, a few thousand triangles at most', () => {
    for (const w of GREY_WORLDS) {
      const geo = worldGeometry(w);
      const b = geo.boundingBox!, half = w.size / 2 + 1e-6;
      expect(b.min.x, w.id).toBeGreaterThanOrEqual(-half);
      expect(b.max.x, w.id).toBeLessThanOrEqual(half);
      expect(b.min.z, w.id).toBeGreaterThanOrEqual(-half);
      expect(b.max.z, w.id).toBeLessThanOrEqual(half);
      expect(b.min.y, w.id).toBeGreaterThanOrEqual(-1e-6);
      expect(b.max.y, w.id).toBeLessThanOrEqual(w.size);
      const tris = geo.getAttribute('position').count / 3;
      expect(tris, w.id).toBeGreaterThan(100);
      expect(tris, w.id).toBeLessThan(12_000);
    }
  });

  test('a protagonist stands on its spot: something is drawn there, waist high', () => {
    for (const w of GREY_WORLDS) {
      if (!w.hero) continue;
      const geo = worldGeometry(w), p = geo.getAttribute('position');
      const lx = w.hero.x, lz = w.hero.z; // local to the world's centre
      let near = 0;
      for (let i = 0; i < p.count; i++) if (Math.hypot(p.getX(i) - lx, p.getZ(i) - lz) < 0.7 && p.getY(i) > 0.3) near++;
      expect(near, w.id).toBeGreaterThan(30);
    }
  });

  test('each glow is its own colour', () => {
    expect(new Set(Object.values(GLOW)).size).toBe(6);
  });

  test('the builder bakes a light from above: tops brighter than sides, unshaded as given', () => {
    const s = new Shape().box(0, 0, 0, 1, 1, 1, 0xffffff);
    const c = s.build().getAttribute('color'), n = c.count;
    let lo = 1, hi = 0;
    for (let i = 0; i < n; i++) {
      lo = Math.min(lo, c.getX(i));
      hi = Math.max(hi, c.getX(i));
    }
    expect(hi).toBeCloseTo(1, 1);
    expect(lo).toBeLessThan(0.7);
    const flat = new Shape();
    flat.shaded = false;
    const fc = flat.box(0, 0, 0, 1, 1, 1, 0xffffff).build().getAttribute('color');
    for (let i = 0; i < fc.count; i++) expect(fc.getX(i)).toBe(1);
    expect(GREY_ORIGIN.z).toBeGreaterThan(0);
  });
});

import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { MID, cellCenter, cellIdx } from '../../src/core/grid';
import type { PropView } from '../../src/story/beat';
import { StoryPropsView } from '../../src/render/storyProps';

const at = cellCenter(cellIdx(MID, MID - 12));

const view = (id: PropView['id'], state: string, dx = 0): PropView => ({ id, state, x: at.x + dx, z: at.z, yaw: 0 });

/** Every state of every prop this view draws. */
const ALL: readonly PropView[] = [
  view('stone', 'down', 0), view('slab', 'shut', 4), view('trap', 'lit', 8), view('core', 'loose', 12),
  view('socket', 'empty', 16), view('timber', 'wedged', 20),
];

const meshes = (scene: THREE.Scene): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return;
    out.push(o);
  });
  return out;
};
const everyMesh = (scene: THREE.Scene): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  scene.traverse((o) => { if (o instanceof THREE.Mesh) out.push(o); });
  return out;
};

describe('StoryPropsView', () => {
  test('with no props it adds nothing the player can see', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    v.apply([]);
    expect(meshes(scene)).toHaveLength(0);
    expect(scene.children.some((c) => c instanceof THREE.Light && c.visible && c.intensity > 0)).toBe(false);
  });

  test('apply twice reuses meshes', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    v.apply(ALL);
    const first = everyMesh(scene);
    expect(first.length).toBeGreaterThanOrEqual(ALL.length);
    const objects = scene.children.length;
    v.apply(ALL.map((p) => ({ ...p, x: p.x + 1 })));
    const second = everyMesh(scene);
    expect(second).toHaveLength(first.length);
    second.forEach((m, i) => expect(m).toBe(first[i]));
    expect(scene.children).toHaveLength(objects);
  });

  test('a state change keeps the same mesh; a prop left out of apply is hidden, and comes back', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    v.apply([view('slab', 'shut')]);
    const before = everyMesh(scene);
    expect(meshes(scene)).toHaveLength(1);
    v.apply([view('slab', 'open')]);
    expect(everyMesh(scene)).toEqual(before);
    expect(meshes(scene)).toHaveLength(1);
    v.apply([]);
    expect(meshes(scene)).toHaveLength(0);
    v.apply([view('slab', 'shut')]);
    expect(everyMesh(scene)).toEqual(before);
    expect(meshes(scene)).toHaveLength(1);
  });

  test('every prop stands where it is put, and a slab differs shut and open', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    const box = (id: PropView['id'], state: string): THREE.Box3 => {
      v.apply([view(id, state)]);
      scene.updateMatrixWorld(true);
      const b = new THREE.Box3();
      // The solid body: a glow is only light, and the floor hides its lower half.
      for (const m of meshes(scene).filter((o) => o.name !== 'storyGlow')) b.union(new THREE.Box3().setFromObject(m));
      return b;
    };
    for (const p of ALL) {
      const b = box(p.id, p.state);
      expect(b.isEmpty(), p.id).toBe(false);
      const c = b.getCenter(new THREE.Vector3());
      expect(Math.abs(c.x - at.x), p.id).toBeLessThan(CONFIG.CELL);
      expect(Math.abs(c.z - at.z), p.id).toBeLessThan(CONFIG.CELL);
      expect(b.min.y, p.id).toBeGreaterThanOrEqual(-0.05);
    }
    const shut = box('slab', 'shut').getCenter(new THREE.Vector3());
    const open = box('slab', 'open').getCenter(new THREE.Vector3());
    expect(shut.distanceTo(open)).toBeGreaterThan(0.5);
  });

  test('the yaw turns a prop', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    v.apply([{ ...view('timber', 'wedged'), yaw: 0 }]);
    scene.updateMatrixWorld(true);
    const flat = new THREE.Box3().setFromObject(meshes(scene)[0]).getSize(new THREE.Vector3());
    v.apply([{ ...view('timber', 'wedged'), yaw: Math.PI / 2 }]);
    scene.updateMatrixWorld(true);
    const turned = new THREE.Box3().setFromObject(meshes(scene)[0]).getSize(new THREE.Vector3());
    expect(turned.x).toBeCloseTo(flat.z, 1);
    expect(turned.z).toBeCloseTo(flat.x, 1);
  });

  test('the trap burns with an orange light only while lit', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    const lights = (): THREE.PointLight[] => {
      const out: THREE.PointLight[] = [];
      scene.traverse((o) => { if (o instanceof THREE.PointLight) out.push(o); });
      return out;
    };
    const glowing = (): number => lights().filter((l) => l.visible && l.intensity > 0).length;
    v.apply([view('trap', 'set')]);
    expect(glowing()).toBe(0);
    v.apply([view('trap', 'lit')]);
    expect(glowing()).toBe(1);
    const l = lights().find((x) => x.intensity > 0)!;
    expect(l.color.r).toBeGreaterThan(l.color.b * 2); // orange, not white
    v.apply([view('trap', 'burnt')]);
    expect(glowing()).toBe(0);
    v.apply([view('trap', 'lit')]);
    v.apply([]);
    expect(glowing()).toBe(0); // gone from the world, gone from its light
  });

  test('the core glows in every state, and sits higher carried and socketed than loose', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    const top = (state: string): number => {
      v.apply([view('core', state)]);
      scene.updateMatrixWorld(true);
      const ms = meshes(scene);
      const lit = ms.some((m) => {
        const mat = m.material as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial;
        return ('emissiveIntensity' in mat && mat.emissiveIntensity > 0) || mat.blending === THREE.AdditiveBlending;
      });
      expect(lit, state).toBe(true);
      return Math.max(...ms.map((m) => new THREE.Box3().setFromObject(m).max.y));
    };
    const loose = top('loose');
    expect(top('carried')).toBeGreaterThan(loose + 0.3);
    expect(top('socketed')).toBeGreaterThan(loose + 0.3);
  });

  test('all props at once draw 12 times or fewer, in every state', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    const states: Record<string, readonly string[]> = {
      stone: ['down'], slab: ['open', 'shut'], trap: ['set', 'lit', 'burnt'], core: ['loose', 'carried', 'socketed'],
      socket: ['empty'], timber: ['wedged'],
    };
    for (let i = 0; i < 3; i++) {
      const props = Object.entries(states).map(([id, s], k) => view(id as PropView['id'], s[i % s.length], k * 4));
      v.apply(props);
      expect(meshes(scene).length).toBeLessThanOrEqual(12);
    }
    v.apply(ALL);
    expect(meshes(scene).length).toBeLessThanOrEqual(12);
  });

  test('ids this view does not draw (shaft, cage, beyond) are ignored, and a prop with named states draws nothing in an unknown one', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    v.apply([view('shaft', 'up'), view('cage', 'down'), view('beyond', 'open'), view('slab', 'no-such-state'), view('core', 'no-such-state')]);
    expect(meshes(scene)).toHaveLength(0);
  });

  test('the stone, socket and timber draw whatever state the story gives them', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    v.apply([view('stone', 'fallen'), view('socket', 'open', 4), view('timber', 'jammed', 8)]);
    expect(meshes(scene)).toHaveLength(3);
  });

  test('dispose removes everything it added', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    v.apply(ALL);
    v.dispose();
    expect(scene.children).toHaveLength(0);
  });
});

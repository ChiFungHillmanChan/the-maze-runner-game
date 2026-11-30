import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { MID, WALL_FACE, cellCenter, cellIdx } from '../../src/core/grid';
import type { PropView } from '../../src/story/beat';
import { awareIn } from '../../src/render/gfx/aware';
import { FIRE_GLOW } from '../../src/render/base/fire';
import { HIGH, LOW, drawCost, tell } from './drawCost';
import { StoryPropsView } from '../../src/render/storyProps';

const at = cellCenter(cellIdx(MID, MID - 12));

const view = (id: PropView['id'], state: string, dx = 0): PropView => ({ id, state, x: at.x + dx, z: at.z, yaw: 0 });

/** Every state of every prop this view draws. */
const ALL: readonly PropView[] = [
  view('stone', 'down', 0), view('slab', 'shut', 4), view('trap', 'lit', 8), view('core', 'loose', 12),
  view('socket', 'empty', 16), view('timber', 'wedged', 20), view('tube', 'lying', 24),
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

  test("Ivo's map tube lying: one mesh, a leather cylinder about 0.6 m long and 0.14 m thick on the floor", () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    v.apply([view('tube', 'lying')]);
    const shown = meshes(scene);
    expect(shown).toHaveLength(1);
    expect(shown[0].name).toBe('story-tube');
    scene.updateMatrixWorld(true);
    const size = new THREE.Box3().setFromObject(shown[0]).getSize(new THREE.Vector3());
    expect(size.x).toBeGreaterThan(0.6);
    expect(size.x).toBeLessThan(0.75);
    expect(size.y).toBeGreaterThan(0.14);
    expect(size.y).toBeLessThan(0.2);
    v.apply([]);
    expect(meshes(scene)).toHaveLength(0);
  });

  test('four keepsakes, one of each shape, 3 m apart: four bodies and four warm glows, each where it is put, in 8 draws or fewer', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    const shapes = ['small', 'long', 'flat', 'bulky'] as const;
    const four: PropView[] = shapes.map((shape, i) => ({ ...view('keepsake', shape, i * 3), key: 'abcd'[i] }));
    v.apply(four);
    scene.updateMatrixWorld(true);
    const shown = meshes(scene);
    const bodies = shown.filter((m) => m.name === 'story-keepsake');
    const glows = shown.filter((m) => m.name === 'storyGlow');
    expect(bodies).toHaveLength(4);
    expect(glows).toHaveLength(4);
    expect(shown).toHaveLength(8);
    // One glow for all four: warm, the same material.
    expect(new Set(glows.map((g) => g.material)).size).toBe(1);
    const glow = glows[0].material as THREE.MeshBasicMaterial;
    expect(glow.color.getHex()).toBe(0xffd98a);
    expect(glow.opacity).toBe(0.45);
    four.forEach((p, i) => {
      const group = scene.getObjectByName(`storyProp-keepsake-${'abcd'[i]}`)!;
      const body = group.getObjectByName('story-keepsake') as THREE.Mesh;
      const b = new THREE.Box3().setFromObject(body);
      const c = b.getCenter(new THREE.Vector3());
      expect(Math.abs(c.x - p.x), shapes[i]).toBeLessThan(0.01);
      expect(Math.abs(c.z - p.z), shapes[i]).toBeLessThan(0.01);
      expect(b.min.y, shapes[i]).toBeGreaterThanOrEqual(-0.001); // on the floor, not in it
      expect(b.min.y, shapes[i]).toBeLessThan(0.01);
      expect(b.max.y, shapes[i]).toBeLessThan(0.35); // a thing lying on the floor, under knee height
    });
    // Four shapes, four geometries; the long one is a rod 0.8 m along x, the flat one a board 0.6 × 0.4 m.
    expect(new Set(bodies.map((m) => m.geometry)).size).toBe(4);
    const size = (key: string): THREE.Vector3 =>
      new THREE.Box3().setFromObject(scene.getObjectByName(`storyProp-keepsake-${key}`)!.getObjectByName('story-keepsake')!).getSize(new THREE.Vector3());
    expect(size('b').x).toBeCloseTo(0.8, 2);
    expect(size('c').x).toBeCloseTo(0.6, 2);
    expect(size('c').z).toBeCloseTo(0.4, 2);
    expect(drawCost(scene).draws).toBeLessThanOrEqual(8);
    v.apply([]);
    expect(meshes(scene)).toHaveLength(0);
    v.dispose();
  });

  test('a keepsake in a state it has no shape for shows nothing', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    v.apply([{ ...view('keepsake', 'nope'), key: 'a' }]);
    expect(meshes(scene)).toHaveLength(0);
    v.dispose();
  });

  test("the truck's two parts, a wheel and a battery: two bodies and two warm glows, each where it is put", () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    const parts: PropView[] = [
      { id: 'part', key: 'wheel', state: 'wheel', x: 4, z: 0, yaw: 0 },
      { id: 'part', key: 'battery', state: 'battery', x: 8, z: -3, yaw: 0.7 },
    ];
    v.apply(parts);
    scene.updateMatrixWorld(true);
    const shown = meshes(scene);
    const bodies = shown.filter((m) => m.name === 'story-part');
    const glows = shown.filter((m) => m.name === 'storyGlow');
    expect(bodies).toHaveLength(2);
    expect(glows).toHaveLength(2);
    expect((glows[0].material as THREE.MeshBasicMaterial).color.getHex()).toBe(0xffd98a); // the keepsakes' glow
    for (const p of parts) {
      const body = scene.getObjectByName(`storyProp-part-${p.key}`)!.getObjectByName('story-part') as THREE.Mesh;
      const b = new THREE.Box3().setFromObject(body);
      const c = b.getCenter(new THREE.Vector3());
      expect(Math.abs(c.x - p.x), p.key).toBeLessThan(0.01);
      expect(Math.abs(c.z - p.z), p.key).toBeLessThan(0.01);
      expect(b.min.y, p.key).toBeGreaterThanOrEqual(-0.001);
    }
    const size = (key: string): THREE.Vector3 =>
      new THREE.Box3().setFromObject(scene.getObjectByName(`storyProp-part-${key}`)!.getObjectByName('story-part')!).getSize(new THREE.Vector3());
    expect(Math.max(size('wheel').x, size('wheel').z)).toBeGreaterThan(0.8); // a tyre lying flat, r 0.42 (14 sides)
    expect(Math.max(size('wheel').x, size('wheel').z)).toBeLessThanOrEqual(0.841);
    expect(size('wheel').y).toBeGreaterThan(0.24);
    expect(size('wheel').y).toBeLessThan(0.3);
    expect(size('battery').y).toBeLessThan(0.35);
    v.apply([]);
    expect(meshes(scene)).toHaveLength(0);
    v.dispose();
  });

  test('a part in a state it has no look for shows nothing', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    v.apply([{ id: 'part', key: 'wheel', state: 'nope', x: 0, z: 0, yaw: 0 }]);
    expect(meshes(scene)).toHaveLength(0);
    v.dispose();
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
      // The solid body: a glow is only light, and the floor hides its lower half; the fire's sprites are light too, placed by
      // their shaders, so their geometry's box (one quad at the origin) says nothing of where they burn.
      for (const m of meshes(scene).filter((o) => o.name !== 'storyGlow' && o.parent?.name !== 'storyTrapFire')) b.union(new THREE.Box3().setFromObject(m));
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
    // Dragged aside, the slab stands on the floor along its length and rests on the +x wall without going into it.
    const aside = box('slab', 'open');
    expect(aside.min.y).toBeGreaterThanOrEqual(-0.05);
    expect(aside.min.y).toBeLessThanOrEqual(0.001);
    expect(aside.max.x - at.x).toBeLessThanOrEqual(WALL_FACE + 1e-3);
    expect(aside.max.x - at.x).toBeGreaterThanOrEqual(WALL_FACE - 0.05);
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

  test('the trap burns with an orange light only while lit, and the scene always holds the same lights', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    // three.js collects only visible lights: a count that moves recompiles every lit material.
    const lights = (): THREE.PointLight[] => {
      const out: THREE.PointLight[] = [];
      scene.traverse((o) => {
        if (!(o instanceof THREE.PointLight)) return;
        for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return;
        out.push(o);
      });
      return out;
    };
    const glowing = (): number => lights().filter((l) => l.intensity > 0).length;
    const count = lights().length;
    expect(count).toBe(1);
    expect(glowing()).toBe(0);
    for (const [states, burning] of [
      [[view('trap', 'set')], 0], [[view('trap', 'lit')], 1], [[view('trap', 'burnt')], 0],
      [[view('trap', 'lit')], 1], [[], 0], [[view('slab', 'shut')], 0], [[view('trap', 'lit', 4)], 1],
    ] as const) {
      v.apply(states);
      expect(lights().length).toBe(count);
      expect(glowing()).toBe(burning);
    }
    v.apply([view('trap', 'lit', 8)]);
    const l = lights()[0];
    expect(l.color.r).toBeGreaterThan(l.color.b * 2); // orange, not white
    expect(l.position.x).toBeCloseTo(at.x + 8, 5); // over the trap
  });

  test('the lit trap burns with the base\'s fire, trimmed: made with the view, shown at the trap only while lit, and freed with it (Q6)', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    const fire = scene.getObjectByName('storyTrapFire')!;
    // In the scene from construction, as its own root, so the scene tells it the graphics values and the sky as it joins, and
    // the run's compile and the main warm reach its materials before any prop is shown.
    expect(fire).toBeDefined();
    expect(fire.parent).toBe(scene);
    expect(awareIn(fire).length).toBeGreaterThan(0);
    const parts = fire.children as THREE.Mesh[];
    expect(parts.map((m) => m.name).sort()).toEqual(['fireFlames', 'fireSparks']); // trimmed: no smoke, mist or motes
    const lit = (): number[] => parts.map((m) => (m.material as THREE.ShaderMaterial).uniforms.uLit.value as number);
    const shown = (): boolean => fire.visible && parts.every((m) => m.visible);
    expect(shown()).toBe(false);
    expect(lit()).toEqual([0, 0]);
    for (const [state, burning] of [['set', false], ['lit', true], ['burnt', false], ['lit', true]] as const) {
      v.apply([view('trap', state, 6)]);
      expect(shown(), state).toBe(burning);
      expect(lit(), state).toEqual(burning ? [1, 1] : [0, 0]);
    }
    expect(fire.position.x).toBeCloseTo(at.x + 6, 5); // on the trap
    expect(fire.position.z).toBeCloseTo(at.z, 5);
    expect(fire.position.y).toBe(0);
    expect(fire.children).toEqual(parts); // the same meshes all through: nothing rebuilt
    v.apply([]);
    expect(shown()).toBe(false);
    // The lit stack is logs alone: the fire's flames stand where the cones stood.
    v.apply([view('trap', 'lit')]);
    scene.updateMatrixWorld(true);
    const body = scene.getObjectByName('story-trap') as THREE.Mesh;
    expect(new THREE.Box3().setFromObject(body).max.y).toBeLessThan(0.6);
    // Freed with the view: its materials, never the session's flame and dot textures.
    let freed = 0, textures = 0;
    for (const m of parts) {
      const mat = m.material as THREE.ShaderMaterial;
      mat.addEventListener('dispose', () => freed++);
      (mat.uniforms.uMap.value as THREE.Texture).addEventListener('dispose', () => textures++);
    }
    v.dispose();
    expect(fire.parent).toBeNull();
    expect(freed).toBe(2);
    expect(textures).toBe(0);
  });

  test('the trap\'s flames are 0.35 of the glow where there is no bloom (Low), and the glow where it runs (High)', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    const fire = scene.getObjectByName('storyTrapFire')!;
    const color = ((fire.getObjectByName('fireFlames') as THREE.Mesh).material as THREE.ShaderMaterial).uniforms.uColor.value as THREE.Color;
    const glow = new THREE.Color(0xff5a10).multiplyScalar(FIRE_GLOW);
    const near = (want: number, label: string): void =>
      [color.r, color.g, color.b].forEach((x, i) => expect(x, `${label} [${i}]`).toBeCloseTo([glow.r, glow.g, glow.b][i] * want, 6));
    v.apply([view('trap', 'lit')]);
    for (const [values, gain, label] of [[LOW, 0.35, 'Low'], [HIGH, 1, 'High'], [{ ...HIGH, glow: false }, 0.35, 'High drawn without bloom'], [LOW, 0.35, 'Low again']] as const) {
      tell(fire, values);
      near(gain, label);
    }
    v.dispose();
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

  test('a state named like an Object method is not a state', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    v.apply([view('slab', 'constructor'), view('trap', 'toString'), view('core', '__proto__')]);
    expect(meshes(scene)).toHaveLength(0);
  });

  test('the stone, socket and timber draw whatever state the story gives them', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    v.apply([view('stone', 'fallen'), view('socket', 'open', 4), view('timber', 'jammed', 8)]);
    expect(meshes(scene)).toHaveLength(3);
  });

  test('one timber mesh per key: the four beams of the final run show at once, each where it is put (P4-X35)', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    const beam = (key: string | undefined, dx: number): PropView => ({ ...view('timber', 'jammed', dx), ...(key === undefined ? {} : { key }) });
    const four = ['N', 'E', 'S', 'W'].map((g, i) => beam(`timber.${g}`, i * 4));
    v.apply(four);
    scene.updateMatrixWorld(true);
    const shown = meshes(scene);
    expect(shown).toHaveLength(4);
    const centres = shown.map((m) => new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3()).x - at.x).sort((a, b) => a - b);
    centres.forEach((x, i) => expect(x).toBeCloseTo(i * 4, 0));
    // The same meshes again; one key left out hides only its own; a keyless timber (a scene's) is one more of its own.
    const first = everyMesh(scene);
    v.apply([four[0], four[2], four[3]]);
    expect(meshes(scene)).toHaveLength(3);
    v.apply([...four, beam(undefined, 20)]);
    expect(meshes(scene)).toHaveLength(5);
    v.apply(four);
    expect(meshes(scene)).toHaveLength(4);
    everyMesh(scene).slice(0, first.length).forEach((m, i) => expect(m).toBe(first[i]));
    // One geometry for all four: the beams share their look's.
    expect(new Set(shown.map((m) => m.geometry)).size).toBe(1);
    v.apply([]);
    expect(meshes(scene)).toHaveLength(0);
  });

  test('dispose removes everything it added', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    v.apply(ALL);
    v.dispose();
    expect(scene.children).toHaveLength(0);
  });

  test("the core stays green when lit (H13, the rendered story-core check): its crystal is the emissive's green at 0.3 of its linear level, and its emissive 0.9", () => {
    // A paler crystal at 1.3 went white: the loose core failed C4 at 10 m, and the carried core read white under the
    // lantern (whose warm light adds about as much red as green). Measured on the maze look page's story exhibits.
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    for (const state of ['loose', 'carried', 'socketed']) {
      v.apply([view('core', state)]);
      const body = meshes(scene).find((m) => m.material instanceof THREE.MeshStandardMaterial && m.material.emissiveIntensity > 0)!;
      const mat = body.material as THREE.MeshStandardMaterial;
      expect(mat.emissiveIntensity, state).toBe(0.9);
      expect(mat.emissive.getHex(), state).toBe(0xbfff9a);
      expect(mat.roughness, state).toBe(0.35);
      const col = body.geometry.getAttribute('color');
      for (let i = 0; i < col.count; i++) {
        expect(col.getX(i), `${state} r ${i}`).toBeCloseTo(mat.emissive.r * 0.3, 2);
        expect(col.getY(i), `${state} g ${i}`).toBeCloseTo(mat.emissive.g * 0.3, 2);
        expect(col.getZ(i), `${state} b ${i}`).toBeCloseTo(mat.emissive.b * 0.3, 2);
      }
    }
    v.dispose();
  });
});

import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_PROPS } from '../../src/core/baseLayout';
import { MID, WALL_FACE, cellCenter, cellIdx } from '../../src/core/grid';
import type { PropView } from '../../src/story/beat';
import { boxSite } from '../../src/story/box';
import { awareIn } from '../../src/render/gfx/aware';
import { FIRE_GLOW } from '../../src/render/base/fire';
import { PLINTH, PLINTH_FACE } from '../../src/render/base/houses';
import { HIGH, LOW, drawCost, tell } from './drawCost';
import { partsMaterial } from '../../src/render/props';
import { BOX_LID_OPEN, ROOT_STUB, StoryPropsView } from '../../src/render/storyProps';
import { DEEP_TRIS } from '../../src/render/deepProps';
import { binDress } from '../../src/story/endingFx';
import { bays } from '../../src/render/burrow/shell';
import { burrowCells, burrowWalls } from '../../src/story/burrow';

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

  // ---- stage 6: the root walls and the box ----

  const roots = (key: string, state: string, dx = 0): PropView => ({ ...view('roots', state, dx), key });
  const FOUR_ROOTS = ['root.0', 'root.1', 'root.2', 'root.3'].map((key, i) => roots(key, i % 2 ? 'burnt' : 'grown', i * 8));
  const body = (scene: THREE.Scene, key: string): THREE.Mesh =>
    scene.getObjectByName(`storyProp-roots-${key}`)!.getObjectByName('story-roots') as THREE.Mesh;
  /** The triangles of a non-indexed geometry whose centre stands above `y`. */
  const above = (g: THREE.BufferGeometry, y: number): number => {
    const pos = g.getAttribute('position');
    let n = 0;
    for (let i = 0; i < pos.count; i += 3) if ((pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3 > y) n++;
    return n;
  };

  test('stage 6 (Low stays light): the four root walls and the box add at most 6 draws and under 2,000 triangles, in every state', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    const before = drawCost(scene);
    expect(before.draws).toBe(0);
    for (const [wall, lid] of [['grown', 'shut'], ['burnt', 'open'], ['grown', 'open']] as const) {
      v.apply([...FOUR_ROOTS.map((p) => ({ ...p, state: wall })), view('box', lid, 40)]);
      const cost = drawCost(scene);
      expect(cost.draws, `${wall} ${lid}`).toBeLessThanOrEqual(6);
      expect(cost.triangles, `${wall} ${lid}`).toBeLessThan(2000);
      expect(meshes(scene).filter((m) => m.name === 'story-roots'), wall).toHaveLength(4); // one draw a wall
      expect(meshes(scene).filter((m) => m.name.startsWith('story-box')), lid).toHaveLength(2); // the body and the lid
    }
    // No new light: the scene holds the trap's one, as before.
    const lights: THREE.Light[] = [];
    scene.traverse((o) => { if (o instanceof THREE.Light) lights.push(o); });
    expect(lights).toHaveLength(1);
    v.apply([]);
    expect(meshes(scene)).toHaveLength(0);
    v.dispose();
    expect(scene.children).toHaveLength(0);
  });

  test("stage 6: a root wall's strands are its key's, the same every build; another key grows other strands", () => {
    const build = (key: string): Float32Array => {
      const scene = new THREE.Scene();
      const v = new StoryPropsView(scene);
      v.apply([roots(key, 'grown')]);
      const pos = body(scene, key).geometry.getAttribute('position').array as Float32Array;
      v.dispose();
      return pos;
    };
    const a = build('root.2'), b = build('root.2');
    expect(a.length).toBeGreaterThan(0);
    expect(b.length).toBe(a.length);
    expect(Array.from(b)).toEqual(Array.from(a));
    expect(Array.from(build('root.1'))).not.toEqual(Array.from(a));
  });

  test('stage 6: a root wall covers its face, 3 m along it and 5 m up, never into the wall; burnt, its strands are stumps under 0.6 m over soot', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    v.apply([roots('root.0', 'grown')]);
    scene.updateMatrixWorld(true);
    const grown = body(scene, 'root.0');
    const b = new THREE.Box3().setFromObject(grown);
    expect(b.max.x - b.min.x).toBeGreaterThan(2.4);
    expect(Math.max(Math.abs(b.min.x - at.x), Math.abs(b.max.x - at.x))).toBeLessThanOrEqual(WALL_FACE); // within the face
    expect(b.max.y).toBeGreaterThan(4.8);
    expect(b.max.y).toBeLessThan(5.2);
    expect(b.min.y).toBeLessThan(0.01); // from the floor
    expect(b.min.z - at.z).toBeGreaterThanOrEqual(-1e-3); // on the face (z = 0), out into the corridor
    expect(b.max.z - at.z).toBeLessThan(0.3);
    const grownGeo = grown.geometry;
    // Grey-white: every strand's colour is pale and nearly grey.
    const col = grownGeo.getAttribute('color');
    for (let i = 0; i < col.count; i += 30) {
      expect(col.getX(i)).toBeGreaterThan(0.3);
      expect(Math.abs(col.getX(i) - col.getZ(i))).toBeLessThan(0.1);
    }
    v.apply([roots('root.0', 'burnt')]);
    const burnt = body(scene, 'root.0');
    expect(burnt).toBe(grown); // the same mesh, its geometry swapped
    expect(above(burnt.geometry, ROOT_STUB)).toBeLessThan(above(grownGeo, ROOT_STUB));
    expect(above(burnt.geometry, ROOT_STUB)).toBeLessThanOrEqual(42); // the soot alone stands above the stumps
    expect(above(grownGeo, ROOT_STUB)).toBeGreaterThan(200);
    // Charcoal: dark all through.
    const dark = burnt.geometry.getAttribute('color');
    for (let i = 0; i < dark.count; i++) expect(dark.getX(i) + dark.getY(i) + dark.getZ(i)).toBeLessThan(0.3);
    // Every triangle is wound to face the way its normals point: a two-sided material lights a back face's normals turned round.
    for (const g of [grownGeo, burnt.geometry]) {
      const pos = g.getAttribute('position'), nrm = g.getAttribute('normal');
      const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
      for (let i = 0; i < pos.count; i += 3) {
        a.fromBufferAttribute(pos, i);
        b.fromBufferAttribute(pos, i + 1).sub(a);
        c.fromBufferAttribute(pos, i + 2).sub(a);
        n.fromBufferAttribute(nrm, i).add(new THREE.Vector3().fromBufferAttribute(nrm, i + 1)).add(new THREE.Vector3().fromBufferAttribute(nrm, i + 2));
        expect(b.cross(c).dot(n), `triangle ${i / 3}`).toBeGreaterThan(0);
      }
    }
    v.dispose();
  });

  test('BG-9: a grown root wall is a wall: to over your head its roots stand shoulder to shoulder, with no gap you would think to walk through', () => {
    // It was twelve strands 6 to 16 cm thick across 3 m: reeds, with the stone showing between them in gaps half a metre wide.
    const HALF = 1.3; // the patch is 3 m along the face; its roots close it to within 20 cm of each end
    /** The stretches of the line at height `y` that the wall's triangles cover, seen square on (its x along the face). */
    const covered = (g: THREE.BufferGeometry, y: number): [number, number][] => {
      const pos = g.getAttribute('position'), runs: [number, number][] = [];
      for (let i = 0; i < pos.count; i += 3) {
        const xs: number[] = [];
        for (let k = 0; k < 3; k++) {
          const a = i + k, b = i + ((k + 1) % 3), ya = pos.getY(a), yb = pos.getY(b);
          if ((ya - y) * (yb - y) > 0 || ya === yb) continue;
          xs.push(pos.getX(a) + ((y - ya) / (yb - ya)) * (pos.getX(b) - pos.getX(a)));
        }
        if (xs.length >= 2) runs.push([Math.min(...xs), Math.max(...xs)]);
      }
      return runs.sort((p, q) => p[0] - q[0]);
    };
    /** The widest bare stretch of that line within HALF of the patch's middle, and the share of it that is covered. */
    const bare = (g: THREE.BufferGeometry, y: number): { gap: number; share: number } => {
      let at = -HALF, gap = 0, open = 0;
      for (const [x0, x1] of covered(g, y)) {
        if (x0 > at) { gap = Math.max(gap, Math.min(x0, HALF) - at); open += Math.max(0, Math.min(x0, HALF) - at); }
        at = Math.max(at, x1);
        if (at >= HALF) break;
      }
      if (at < HALF) { gap = Math.max(gap, HALF - at); open += HALF - at; }
      return { gap, share: 1 - open / (2 * HALF) };
    };
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    v.apply(['root.0', 'root.1', 'root.2', 'root.3'].map((key, i) => roots(key, 'grown', i * 8)));
    for (const key of ['root.0', 'root.1', 'root.2', 'root.3']) {
      const g = body(scene, key).geometry;
      for (let y = 0.2; y <= 2.41; y += 0.1) {
        const { gap, share } = bare(g, y);
        expect(gap, `${key}: the widest gap at ${y.toFixed(1)} m`).toBeLessThan(0.2); // narrower than a shoulder, by half
        expect(share, `${key}: covered at ${y.toFixed(1)} m`).toBeGreaterThan(0.85);
      }
      // Higher it thins out to its tips, as roots do: at 4.5 m most of the face is bare stone again.
      expect(bare(g, 3.2).share, key).toBeGreaterThan(0.5);
      expect(bare(g, 4.5).share, key).toBeLessThan(0.6);
      // Still one draw's worth: no more triangles than the twelve strands had.
      expect(g.getAttribute('position').count / 3, key).toBeLessThanOrEqual(360);
    }
    v.dispose();
  });

  test("BG-5: a burnt wall's soot is a stain on the stone, not a hole in it: a soot colour off black, thick at its heart and thinned to nothing at its edge", () => {
    // It was a flat ten-sided patch of 0x221e1b on the opaque material: in the lantern's light a hard-edged black shape.
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    v.apply([roots('root.0', 'grown')]);
    const mesh = body(scene, 'root.0'), plain = mesh.material as THREE.MeshStandardMaterial;
    expect(plain.transparent).toBe(false);
    v.apply([roots('root.0', 'burnt')]);
    const g = mesh.geometry, pos = g.getAttribute('position'), nrm = g.getAttribute('normal'), col = g.getAttribute('color');
    expect(col.itemSize).toBe(4); // each vertex carries how thick the soot is there
    // The soot's vertices: flat on the face, 2 cm proud of it. Everything else is a stump, and whole.
    const soot: number[] = [];
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(pos.getZ(i) - 0.02) < 1e-6 && nrm.getZ(i) === 1) soot.push(i);
      else expect(col.getW(i), `stump vertex ${i}`).toBe(1);
    }
    expect(soot.length).toBe(42 * 3); // a heart, a body ring and an outline of 14: 42 triangles in the wall's one draw
    const want = new THREE.Color(0x403932);
    let thick = 0, lowest = 1;
    const edge = new Map<string, number>(); // how many of the soot's triangles each of its edges is in
    const keyOf = (i: number) => `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)}`;
    for (let t = 0; t < soot.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        const i = soot[t + k], j = soot[t + ((k + 1) % 3)];
        expect([col.getX(i), col.getY(i), col.getZ(i)].map((c) => +c.toFixed(5))).toEqual([want.r, want.g, want.b].map((c) => +c.toFixed(5)));
        thick = Math.max(thick, col.getW(i));
        lowest = Math.min(lowest, col.getW(i));
        const e = [keyOf(i), keyOf(j)].sort().join('|');
        edge.set(e, (edge.get(e) ?? 0) + 1);
      }
    }
    // Off black: 0x221e1b was 0.014 in linear light. Still dark, as soot is.
    const lum = 0.2126 * want.r + 0.7152 * want.g + 0.0722 * want.b;
    expect(lum).toBeGreaterThan(0.035);
    expect(lum).toBeLessThan(0.08);
    expect(thick).toBeGreaterThanOrEqual(0.8); // thick at its heart
    expect(thick).toBeLessThan(1); // never a solid lid: the stone's joints show through it, faintly
    expect(lowest).toBe(0);
    // Every vertex of its outline is thinned to nothing, so it has no edge to see; nothing inside it is.
    const outline = new Set<string>();
    for (const [e, n] of edge) if (n === 1) for (const k of e.split('|')) outline.add(k);
    expect(outline.size).toBe(14);
    let inside = 0;
    for (const i of soot) {
      if (outline.has(keyOf(i))) expect(col.getW(i), keyOf(i)).toBe(0);
      else { inside++; expect(col.getW(i), keyOf(i)).toBeGreaterThanOrEqual(0.6); }
    }
    expect(inside).toBeGreaterThan(0);
    // Burnt, the wall wears the plain material's blended twin: one mesh and one pass still, lit as the stone is.
    const m = mesh.material as THREE.MeshStandardMaterial;
    expect(m).not.toBe(plain);
    expect([m.transparent, m.forceSinglePass, m.depthWrite, m.vertexColors, m.side, m.roughness]).toEqual([true, true, true, true, THREE.DoubleSide, plain.roughness]);
    expect(mesh.castShadow).toBe(false);
    // Its program is built with the run's: a hidden twin with the same kind of colours wears it from the start.
    const fresh = new THREE.Scene(), v2 = new StoryPropsView(fresh);
    const twin = fresh.getObjectByName('storySootWarm') as THREE.Mesh;
    expect(twin).toBeDefined();
    expect(twin.visible).toBe(false);
    expect(twin.geometry.getAttribute('color').itemSize).toBe(4);
    v2.apply([roots('root.0', 'burnt')]);
    expect(twin.material).toBe(body(fresh, 'root.0').material);
    // Grown again (a new run), it is the plain material's once more.
    v.apply([roots('root.0', 'grown')]);
    expect(mesh.material).toBe(plain);
    expect(mesh.geometry.getAttribute('color').itemSize).toBe(3);
    v.dispose();
    v2.dispose();
    expect(fresh.getObjectByName('storySootWarm')).toBeUndefined();
  });

  test("stage 6: the box is 0.8 by 0.5 by 0.5 m, two meshes, and 'open' turns its lid 100 degrees back about its hinge", () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    v.apply([view('box', 'shut')]);
    scene.updateMatrixWorld(true);
    const group = scene.getObjectByName('storyProp-box')!;
    const lid = group.getObjectByName('story-box-lid') as THREE.Mesh;
    const boxBody = group.getObjectByName('story-box') as THREE.Mesh;
    expect(lid.rotation.x).toBe(0);
    const shut = new THREE.Box3().setFromObject(boxBody).union(new THREE.Box3().setFromObject(lid));
    expect(shut.max.x - shut.min.x).toBeGreaterThan(0.79);
    expect(shut.max.x - shut.min.x).toBeLessThan(0.86);
    expect(shut.max.y).toBeGreaterThan(0.49);
    expect(shut.max.y).toBeLessThan(0.54);
    expect(shut.min.y).toBeGreaterThanOrEqual(-1e-3);
    // Chained to the wall behind it, 0.45 m back from its centre.
    expect(at.z - shut.min.z).toBeGreaterThan(0.42);
    expect(at.z - shut.min.z).toBeLessThan(0.47);
    const lidShut = new THREE.Box3().setFromObject(lid);
    v.apply([view('box', 'open')]);
    scene.updateMatrixWorld(true);
    expect(Math.abs(lid.rotation.x) * (180 / Math.PI)).toBeCloseTo(100, 0);
    expect(Math.abs(Math.abs(lid.rotation.x) - (100 * Math.PI) / 180)).toBeLessThan((0.5 * Math.PI) / 180);
    expect(BOX_LID_OPEN).toBeCloseTo((100 * Math.PI) / 180, 10);
    const lidOpen = new THREE.Box3().setFromObject(lid);
    expect(lidOpen.max.y).toBeGreaterThan(lidShut.max.y + 0.35); // its front has lifted up over the hinge
    expect(lidOpen.max.z).toBeLessThan(lidShut.max.z - 0.3); // and gone back
    v.apply([view('box', 'shut')]);
    expect(lid.rotation.x).toBe(0);
    v.apply([view('box', 'nope'), roots('root.1', 'nope'), view('box', 'constructor'), roots('root.1', 'toString')]);
    expect(meshes(scene)).toHaveLength(0);
    v.dispose();
  });

  test("the box's staple plate stands proud of the Chart House's stone, and the chain ends in it (RN-5)", () => {
    // Where the stone's face is, in the box's own frame (-z is toward the wall): the footprint's edge behind the box's
    // centre, from the real site, less how far the plinth stands out of the footprint.
    const house = BASE_PROPS.find((b) => b.kind === 'chartHouse')!;
    const { at: site } = boxSite();
    const out = Math.sin(site.yaw) * (site.x - house.x) - Math.cos(site.yaw) * (site.z - house.z); // along the box's facing
    const stone = -(out - house.d / 2 - PLINTH_FACE);
    expect(stone).toBeCloseTo(-0.43, 6);
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    v.apply([view('box', 'shut')]);
    const pos = (scene.getObjectByName('storyProp-box')!.getObjectByName('story-box') as THREE.Mesh).geometry.getAttribute('position');
    // Behind the box's back there is only the plate (0.1 m square: its corners at x = ±0.05) and the chain (narrower).
    const plate = new THREE.Box3(), chain = new THREE.Box3();
    for (let i = 0; i < pos.count; i++) {
      const p = new THREE.Vector3().fromBufferAttribute(pos, i);
      if (p.z > -0.27) continue;
      (Math.abs(Math.abs(p.x) - 0.05) < 1e-6 ? plate : chain).expandByPoint(p);
    }
    expect(plate.max.y).toBeLessThan(PLINTH); // it is on the stone, not on the plaster above
    expect(plate.min.y).toBeGreaterThan(0);
    // Its face 3 cm in front of the stone's (more than the soot's 2 cm), and its back let into the stone: no face of it
    // lies in the stone's plane, and no gap shows behind it.
    expect(plate.max.z - stone).toBeCloseTo(0.03, 5);
    expect(plate.min.z).toBeLessThan(stone - 0.005);
    // The chain runs into the plate and stops inside it: it never reaches the stone past the plate.
    expect(chain.min.z).toBeLessThan(plate.max.z - 0.01);
    expect(chain.min.z).toBeGreaterThanOrEqual(plate.min.z);
    v.dispose();
  });

  test('stage 6, no mid-run compile: the root walls and the box are built with the view, and wear a program the props shown from the start built', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    const built = v as unknown as { roots: Map<string, Record<'grown' | 'burnt', THREE.BufferGeometry>>; boxBody: THREE.BufferGeometry; boxLid: THREE.BufferGeometry };
    expect([...built.roots.keys()]).toEqual(['root.0', 'root.1', 'root.2', 'root.3']); // before any is shown
    v.apply([...FOUR_ROOTS, view('box', 'open', 40)]);
    for (const p of FOUR_ROOTS) expect(body(scene, p.key!).geometry, p.key).toBe(built.roots.get(p.key!)![p.state as 'grown' | 'burnt']);
    const group = scene.getObjectByName('storyProp-box')!;
    expect((group.getObjectByName('story-box') as THREE.Mesh).geometry).toBe(built.boxBody);
    expect((group.getObjectByName('story-box-lid') as THREE.Mesh).geometry).toBe(built.boxLid);
    const parts = partsMaterial();
    const shown = meshes(scene).filter((m) => m.name === 'story-roots' || m.name.startsWith('story-box'));
    expect(shown).toHaveLength(6);
    // A burnt wall's soot is blended (BG-5): the plain material's twin, whose own program a hidden twin in the scene
    // from the start built (storySootWarm), with RGBA colours as a burnt wall's are.
    const warm = scene.getObjectByName('storySootWarm') as THREE.Mesh;
    let blended = 0;
    for (const m of shown) {
      const mat = m.material as THREE.MeshStandardMaterial;
      expect(mat).toBeInstanceOf(THREE.MeshStandardMaterial);
      const burnt = mat === warm.material;
      if (burnt) blended++;
      expect(m.geometry.getAttribute('color').itemSize, m.name).toBe(burnt ? 4 : 3);
      for (const k of ['vertexColors', 'flatShading', 'side', 'transparent', 'alphaTest', 'fog', 'map', 'normalMap', 'roughnessMap', 'emissiveMap', 'metalnessMap', 'alphaMap', 'aoMap'] as const) {
        expect(mat[k], `${m.name} ${k}`).toBe(burnt && k === 'transparent' ? true : parts[k]);
      }
    }
    expect(blended).toBe(2); // the two burnt walls of the four
    // The roots lie flat on the face: they cast no shadow (no shadow draw); the box does.
    for (const m of shown) expect(m.castShadow, m.name).toBe(m.name !== 'story-roots');
    v.dispose();
  });

  // ---- stage 10: the deep props (render/deepProps) ----

  const deep = (id: PropView['id'], state: string, key?: string, dx = 0): PropView => ({ ...view(id, state, dx), ...(key === undefined ? {} : { key }) });
  const lightsOf = (scene: THREE.Scene): THREE.Light[] => {
    const out: THREE.Light[] = [];
    scene.traverse((o) => { if (o instanceof THREE.Light) out.push(o); });
    return out;
  };

  test('the lab and glazing follow the burrow without casting shadows, the heart adds its glow and no light', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    v.apply([deep('burrow', 'on')]);
    const shown = meshes(scene);
    expect(shown.map((m) => m.name).sort()).toEqual(['labFixtures', 'labGlazing', 'story-burrow']);
    expect(drawCost(scene)).toMatchObject({ draws: 3, casting: 0 });
    expect(drawCost(scene).triangles).toBeLessThanOrEqual(90_000);
    const glass = scene.getObjectByName('labGlazing') as THREE.Mesh;
    expect(glass.material).toMatchObject({ depthWrite: false, blending: THREE.AdditiveBlending });
    const geometry = glass.geometry;
    const fixtures = scene.getObjectByName('labFixtures') as THREE.Mesh;
    expect(fixtures.parent).toBe(glass.parent);
    expect(fixtures.parent?.name).toBe('storyProp-burrow');
    v.apply([deep('burrow', 'on'), deep('heart', 'alive', undefined, 8)]);
    scene.updateMatrixWorld(true);
    const heart = scene.getObjectByName('storyProp-heart')!;
    const glow = heart.getObjectByName('storyGlow') as THREE.Mesh;
    expect(meshes(scene).map((m) => m.name).sort()).toEqual(['labFixtures', 'labGlazing', 'story-burrow', 'story-heart', 'storyGlow']);
    expect(glass.geometry).toBe(geometry);
    expect(glow.visible).toBe(true);
    expect(glow.scale.x).toBe(2.2);
    expect((glow.material as THREE.MeshBasicMaterial).blending).toBe(THREE.AdditiveBlending);
    expect(glow.getWorldPosition(new THREE.Vector3()).x).toBeCloseTo(at.x + 8, 5); // on the heart
    // No light of its own: the scene holds the trap's one, dark, as before.
    expect(lightsOf(scene)).toHaveLength(1);
    expect(lightsOf(scene)[0].intensity).toBe(0);
    // Given, the glow dims on the same mesh; dead, it is gone.
    v.apply([deep('heart', 'given', undefined, 8)]);
    expect(glow.visible).toBe(true);
    expect((glow.material as THREE.MeshBasicMaterial).opacity).toBeLessThan(0.3);
    v.apply([deep('heart', 'dead', undefined, 8)]);
    expect(glow.visible).toBe(false);
    expect(meshes(scene).map((m) => m.name)).toEqual(['story-heart']);
    expect(lightsOf(scene)).toHaveLength(1);
    v.apply([]);
    expect(meshes(scene)).toHaveLength(0);
    v.dispose();
    expect(scene.children).toHaveLength(0);
  });

  test('observation bays replace only solid boundaries with rock behind them', () => {
    const faces = new Set<string>();
    for (const { x, z, yaw } of bays) {
      const wall = burrowWalls().find((w) => Math.hypot(x - w.x, z - w.z) < CONFIG.WALL_T)!;
      expect(wall).toBeDefined();
      faces.add(`${wall.x},${wall.z}`);
      const cell = (offset: number) => burrowCells().some(({ cx, cy }) =>
        Math.hypot(cx * CONFIG.CELL - x - Math.sin(yaw) * offset, cy * CONFIG.CELL - z - Math.cos(yaw) * offset) < 0.001);
      expect(cell(WALL_FACE)).toBe(true);
      expect(cell(WALL_FACE - CONFIG.CELL)).toBe(false);
    }
    expect(faces.size).toBe(18);
  });

  test('a plate names both the cradle and its sleeper, including when Recycle Bin turns both to squares', () => {
    const scene = new THREE.Scene(), v = new StoryPropsView(scene);
    const bed = deep('bed', 'made', 'NPC_01'), sleeper = deep('sleeper', 'asleep', 'NPC_01');
    const names = () => meshes(scene).map((m) => m.name).sort();
    v.apply([bed, sleeper]);
    expect(names()).toEqual(['story-bed', 'story-sleeper', 'storyGlow']);
    v.apply([bed]);
    expect(names()).toEqual(['story-bed']);
    v.apply(binDress([bed, sleeper], 0, at));
    expect(names()).toEqual(['story-bed', 'story-sleeper']);
    v.apply(binDress([bed, sleeper], 1, at));
    expect(names()).toEqual([]);
    v.dispose();
  });

  test('lab batches, five sleepers and the heart share geometry and stay within 15 draws including glow', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    const below: PropView[] = [
      deep('burrow', 'on'), deep('heart', 'alive', undefined, 40),
      ...[0, 1, 2, 3, 4].map((k) => deep('sleeper', k % 2 ? 'stirring' : 'asleep', `s${k}`, 4 + k * 4)),
    ];
    v.apply(below);
    const cost = drawCost(scene);
    expect(cost.draws).toBe(15); // lab, five sleepers and the heart, six halos
    expect(cost.casting).toBe(6);
    expect(cost.triangles).toBeLessThanOrEqual(90_000 + 5 * DEEP_TRIS.sleeper + DEEP_TRIS.heart + 6 * 4);
    // The five sleepers share two geometries, asleep and stirring.
    const sleepers = meshes(scene).filter((m) => m.name === 'story-sleeper');
    expect(sleepers).toHaveLength(5);
    expect(new Set(sleepers.map((m) => m.geometry)).size).toBe(2);
    // One stirs: its own mesh takes the other look, nothing new.
    const before = everyMesh(scene);
    v.apply(below.map((p) => (p.key === 's0' ? { ...p, state: 'stirring' } : p)));
    expect(everyMesh(scene)).toEqual(before);
    expect(drawCost(scene).draws).toBe(15);
    v.dispose();
  });

  test('stage 10: the garden casts no shadow; the house, a sleeper and the sap root do; and the house\'s glow stands at its window, lit and with the door open', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    v.apply([deep('garden', 'on'), deep('house', 'dark', undefined, 200), deep('sap', 'weeping', undefined, 220), deep('sleeper', 'asleep', undefined, 240)]);
    const cast = (name: string): boolean => (scene.getObjectByName(name) as THREE.Mesh).castShadow;
    expect(cast('story-garden')).toBe(false);
    expect(cast('story-house')).toBe(true);
    expect(cast('story-sap')).toBe(true);
    expect(cast('story-sleeper')).toBe(true);
    expect(drawCost(scene).triangles).toBeLessThanOrEqual(DEEP_TRIS.garden + DEEP_TRIS.house + DEEP_TRIS.sap + DEEP_TRIS.sleeper + 4);
    const house = scene.getObjectByName('storyProp-house')!;
    expect(house.getObjectByName('storyGlow')).toBeUndefined(); // dark: no glow yet
    const sap = scene.getObjectByName('storyProp-sap')!.getObjectByName('storyGlow') as THREE.Mesh;
    expect(sap.scale.x).toBe(0.8);
    expect(sap.position.x).toBe(0); // on its prop, as every glow but the window's
    expect(sap.position.z).toBe(0);
    for (const state of ['lit', 'door']) {
      v.apply([deep('house', state, undefined, 200)]);
      const glow = house.getObjectByName('storyGlow') as THREE.Mesh;
      expect(glow.visible, state).toBe(true);
      expect(glow.position.x, state).toBeCloseTo(0.95, 6); // right of the door
      expect(glow.position.z, state).toBeLessThan(-0.8); // just off the front wall
      expect(glow.position.z, state).toBeGreaterThan(-1);
      expect(glow.position.y, state).toBeCloseTo(1.5, 6);
    }
    v.apply([deep('house', 'dark', undefined, 200)]);
    expect((house.getObjectByName('storyGlow') as THREE.Mesh).visible).toBe(false);
    v.dispose();
  });

  test("ending 14's climb: Kit's route is one draw on the plain material, with no shadow draw, no glow and no light; gone when the story stops naming it", () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    v.apply([deep('route', 'chalked')]);
    const shown = meshes(scene);
    expect(shown.map((m) => m.name)).toEqual(['story-route']);
    expect([shown[0].castShadow, shown[0].material === (v as unknown as { plain: THREE.Material }).plain]).toEqual([false, true]);
    const cost = drawCost(scene);
    expect([cost.draws, cost.casting]).toEqual([1, 0]);
    expect(cost.triangles).toBeLessThanOrEqual(DEEP_TRIS.route);
    expect(scene.getObjectByName('storyProp-route')!.getObjectByName('storyGlow')).toBeUndefined();
    expect(lightsOf(scene)).toHaveLength(1); // the trap's, and no other
    // NG-1: the lit mark is a state of the same mesh: its geometry is changed for one as big, and nothing is added.
    const body = shown[0], plain = body.geometry;
    v.apply([deep('route', 'next4')]);
    expect(meshes(scene)).toEqual([body]);
    expect(body.geometry).not.toBe(plain);
    expect([drawCost(scene).draws, drawCost(scene).casting, drawCost(scene).triangles]).toEqual([1, 0, cost.triangles]);
    const lit = body.geometry;
    v.apply([deep('route', 'chalked')]);
    v.apply([deep('route', 'next4')]);
    expect(body.geometry).toBe(lit); // built once, and kept
    v.apply([deep('route', 'rubbed')]); // a state it has no look for
    expect(meshes(scene)).toHaveLength(0);
    v.apply([]);
    expect(meshes(scene)).toHaveLength(0);
    v.dispose();
  });

  test('stage 10: a deep prop in a state it has no look for shows nothing, and a state named like an Object method is not a state', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    v.apply([deep('sleeper', 'awake'), deep('heart', 'toString'), deep('house', 'constructor'), deep('sap', '__proto__'), deep('sap', 'dry')]);
    expect(meshes(scene)).toHaveLength(0);
    v.dispose();
  });

  test('stage 10, no mid-run compile: the plain and lab materials are ready before the descent, and each glow\'s twin was in the scene from construction', () => {
    const scene = new THREE.Scene();
    const v = new StoryPropsView(scene);
    const warm = scene.getObjectByName('storyGlowWarm')!;
    const twins = new Set((warm.children as THREE.Mesh[]).map((t) => t.material)); // before any prop is shown
    const inside = v as unknown as { plain: THREE.MeshStandardMaterial };
    const metal = (scene.getObjectByName('labFixtures') as THREE.Mesh).material as THREE.MeshStandardMaterial;
    expect(metal.map).toBeInstanceOf(THREE.Texture);
    const parts = partsMaterial();
    const states: readonly (readonly [PropView['id'], string])[] = [
      ['burrow', 'on'], ['sleeper', 'asleep'], ['sleeper', 'stirring'], ['heart', 'alive'], ['heart', 'given'], ['heart', 'dead'],
      ['house', 'dark'], ['house', 'lit'], ['house', 'door'], ['garden', 'on'], ['sap', 'weeping'], ['route', 'chalked'],
      ['route', 'next1'], ['route', 'next11'],
    ];
    for (const [id, state] of states) {
      v.apply([deep(id, state)]);
      const group = scene.getObjectByName(`storyProp-${id}`)!;
      const body = group.getObjectByName(`story-${id}`) as THREE.Mesh;
      const lab = id === 'burrow' || id === 'sleeper';
      expect(body.material, `${id} ${state}`).toBe(lab ? metal : inside.plain);
      const mat = body.material as THREE.MeshStandardMaterial;
      for (const k of ['vertexColors', 'flatShading', 'side', 'transparent', 'alphaTest', 'fog', 'map', 'normalMap', 'roughnessMap', 'emissiveMap', 'metalnessMap', 'alphaMap', 'aoMap'] as const) {
        expect(mat[k], `${id} ${state} ${k}`).toBe(lab && k === 'map' ? metal.map : parts[k]);
      }
      const glow = group.getObjectByName('storyGlow') as THREE.Mesh | undefined;
      if (glow?.visible) expect(twins.has(glow.material as THREE.Material), `${id} ${state} glow`).toBe(true);
    }
    expect(lightsOf(scene)).toHaveLength(1); // the trap's, and no other
    v.dispose();
    expect(scene.children).toHaveLength(0);
  });
});

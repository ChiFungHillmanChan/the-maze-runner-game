import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { edgeCells, edgeCenter } from '../../src/core/grid';
import { createWorld } from '../../src/core/world';
import { RAISE } from '../../src/story/climbRoute';
import { floatNotes } from '../../src/story/floatNotes';
import { FloatNotesView, type MakeCanvas } from '../../src/render/floatNotes';
import { buildMazeMeshes, raiseFinished } from '../../src/render/maze';
import { makeTextures } from '../../src/render/textures';
import { DEEP_TRIS } from '../../src/render/deepProps';
import { StoryPropsView } from '../../src/render/storyProps';
import { LOW, drawCost, tell } from './drawCost';
import { MAX_SPIKES, TopFixesView } from '../../src/render/topFixes';
import { isWhite, type TopWorld } from '../../src/story/tops';

// Beta stage 05's looks: the finished walls raised, the spikes and the air wall on the tops round you, the floating notes.

const world = createWorld(4242);

/** A canvas for node: a 2D context that measures 16 px a character and draws nothing. */
const fakeCanvas: MakeCanvas = (w, h) => {
  const g = { font: '', textBaseline: '', fillStyle: '', fillRect: () => {}, fillText: () => {}, measureText: (t: string) => ({ width: t.length * 16 }) };
  return { width: w, height: h, getContext: () => g } as unknown as HTMLCanvasElement;
};

describe('the climb looks', () => {
  test('raiseFinished stretches every finished fixed wall RAISE m taller, the white model\'s never, and back again', () => {
    const m = buildMazeMeshes(world, makeTextures());
    const fixedEdges: number[] = [];
    for (let e = 0; e < world.fixed.length; e++) if (world.fixed[e] === 1) fixedEdges.push(e);
    expect(m.finished.is).toEqual(fixedEdges.map((e) => !isWhite(...edgeCells(e))));
    expect(m.finished.is.some(Boolean) && m.finished.is.some((f) => !f)).toBe(true);
    const scaleY = (i: number): number => {
      const { chunk, index } = m.finished.at[i], mat = new THREE.Matrix4(), s = new THREE.Vector3();
      m.fixed[chunk].getMatrixAt(index, mat);
      mat.decompose(new THREE.Vector3(), new THREE.Quaternion(), s);
      return s.y;
    };
    const fin = m.finished.is.indexOf(true), white = m.finished.is.indexOf(false);
    expect([scaleY(fin), scaleY(white)]).toEqual([1, 1]);
    raiseFinished(m, true);
    expect(scaleY(fin)).toBeCloseTo((CONFIG.WALL_H + RAISE) / CONFIG.WALL_H, 5);
    expect(scaleY(white)).toBe(1);
    raiseFinished(m, true); // nothing when already so
    expect(scaleY(fin)).toBeCloseTo((CONFIG.WALL_H + RAISE) / CONFIG.WALL_H, 5);
    raiseFinished(m, false);
    expect(scaleY(fin)).toBeCloseTo(1, 5);
  });

  test('spikes from the ladder\'s second fix and the air wall from its third, only while you are up, on finished tops near you', () => {
    const scene = new THREE.Group(), view = new TopFixesView(scene);
    expect(scene.children).toHaveLength(2); // a draw each
    const tw: TopWorld = { layout: world, pose: [], raised: true, pads: [] };
    // Beside a finished fixed wall.
    const e = [...world.fixed.keys()].find((k) => world.fixed[k] === 1 && !isWhite(...edgeCells(k)))!, at = edgeCenter(e);
    view.update(false, 5, tw, at.x, at.z);
    expect([view.spikes.visible, view.air.visible]).toEqual([false, false]);
    view.update(true, 1, tw, at.x, at.z);
    expect([view.spikes.visible, view.air.visible]).toEqual([false, false]);
    view.update(true, 2, tw, at.x, at.z);
    expect([view.spikes.visible, view.air.visible]).toEqual([true, false]);
    expect(view.spikes.count).toBeGreaterThan(0);
    expect(view.spikes.count).toBeLessThanOrEqual(MAX_SPIKES);
    view.update(true, 3, tw, at.x, at.z);
    expect([view.spikes.visible, view.air.visible]).toEqual([true, true]);
    expect(view.air.count).toBeGreaterThan(0);
    // The spikes stand on the tops' height (raised: 32 m).
    const mat = new THREE.Matrix4(), p = new THREE.Vector3();
    view.spikes.getMatrixAt(0, mat);
    p.setFromMatrixPosition(mat);
    expect(p.y).toBe(CONFIG.WALL_H + RAISE);
    view.dispose();
    expect(scene.children).toHaveLength(0);
  });

  test('the floating notes: one mesh made the first time you are up, hidden on the ground, remade only when the notes change', () => {
    const scene = new THREE.Group(), view = new FloatNotesView(scene, fakeCanvas);
    let reads = 0;
    const notes = () => (reads++, floatNotes(world, 4242, null, false));
    view.update(false, 'a', notes);
    expect([view.object, reads]).toEqual([null, 0]); // a run that never climbs makes nothing
    view.update(true, 'a', notes);
    const mesh = view.object!;
    expect(mesh.visible).toBe(true);
    expect(scene.children).toEqual([mesh]);
    expect(mesh.geometry.getAttribute('position').count).toBe(13 * 12); // two triangles a side, a front and a back a note
    view.update(true, 'a', notes);
    view.update(false, 'a', notes);
    expect([view.object, mesh.visible, reads]).toEqual([mesh, false, 1]);
    view.update(true, 'b', () => floatNotes(world, 4242, { x: 10, z: 10, y: 30 }, true));
    expect(view.object).not.toBe(mesh);
    expect(view.object!.geometry.getAttribute('position').count).toBe(15 * 12);
    expect(scene.children).toEqual([view.object]);
    view.dispose();
    expect(scene.children).toHaveLength(0);
  });

  test('two stacks, each its own entry by its key and as tall as its logs, and the bench up on its wall top', () => {
    const scene = new THREE.Scene(), v = new StoryPropsView(scene);
    v.apply([
      { id: 'stack', key: 'stack10', state: 'n3', x: 1, z: 2, yaw: 0 },
      { id: 'stack', key: 'stack11', state: 'n12', x: 5, z: 2, yaw: 0 },
      { id: 'bench', state: 'placed', x: 7, z: 8, yaw: -Math.PI / 2, y: 32 },
    ]);
    const a = scene.getObjectByName('storyProp-stack-stack10')!, b = scene.getObjectByName('storyProp-stack-stack11')!;
    const bench = scene.getObjectByName('storyProp-bench')!;
    const height = (o: THREE.Object3D): number => new THREE.Box3().setFromObject(o).max.y;
    expect(height(a)).toBeCloseTo(1.5, 1);
    expect(height(b)).toBeCloseTo(6, 1);
    expect(bench.position.toArray()).toEqual([7, 32, 8]);
    v.apply([]);
    expect([a.visible, b.visible, bench.visible]).toEqual([false, false, false]);
    v.dispose();
  });

  test('Low stays light: up on a top at the ladder\'s worst, with the notes, the spikes, the air wall, two full stacks and the bench, it is 6 draws', () => {
    const scene = new THREE.Scene();
    const notes = new FloatNotesView(scene, fakeCanvas), fixes = new TopFixesView(scene), props = new StoryPropsView(scene);
    const before = drawCost(scene);
    notes.update(true, 'k', () => floatNotes(world, 4242, { x: 0, z: 0, y: 32 }, true));
    const e = [...world.fixed.keys()].find((k) => world.fixed[k] === 1 && !isWhite(...edgeCells(k)))!, at = edgeCenter(e);
    fixes.update(true, 5, { layout: world, pose: [], raised: true, pads: [] }, at.x, at.z);
    props.apply([
      { id: 'stack', key: 'stack1', state: 'n50', x: 0, z: 0, yaw: 0 },
      { id: 'stack', key: 'stack2', state: 'n50', x: 4, z: 0, yaw: 0 },
      { id: 'bench', state: 'placed', x: 0, z: 0, yaw: 0, y: 32 },
    ]);
    tell(scene, LOW);
    const cost = drawCost(scene);
    // The notes (one mesh, one-sided: its back faces are quads of their own), the spikes, the air wall, the two stacks and the bench.
    expect(cost.draws - before.draws).toBe(6);
    expect(cost.casting - before.casting).toBeLessThanOrEqual(3); // the stacks and the bench; the fixes and notes cast none
    expect(cost.triangles - before.triangles).toBeLessThan(2 * DEEP_TRIS.stack + DEEP_TRIS.bench + MAX_SPIKES * 8 + 12 * 48 + 2 * 15 * 2);
    notes.dispose(); fixes.dispose(); props.dispose();
  });
});


test('a floating note reads left to right from both sides: a front facing the centre and a back facing away, each one-sided', () => {
  const view = new FloatNotesView(new THREE.Group(), fakeCanvas);
  view.update(true, 'a', () => [{ id: 'note.sky', text: '// sky: placeholder', x: 40, y: 34, z: 0, pink: false }]);
  const mesh = view.object!, pos = mesh.geometry.getAttribute('position'), uv = mesh.geometry.getAttribute('uv');
  expect((mesh.material as THREE.Material).side).toBe(THREE.FrontSide);
  const v = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, i);
  const normal = (i: number) => v(i + 1).sub(v(i)).cross(v(i + 2).sub(v(i))).normalize();
  // The note at x = 40 faces the centre (-x); its back faces +x.
  expect(normal(0).x).toBeCloseTo(-1);
  expect(normal(6).x).toBeCloseTo(1);
  // Seen from its own side, each face's u runs left to right: from the centre (looking +x) right is +z; from beyond
  // it (looking -x) right is -z.
  const rightward = (first: number, right: THREE.Vector3) => {
    const a = v(first), b = v(first + 1); // bottom-left then bottom-right in each face's own winding
    return [Math.sign(b.sub(a).dot(right)), uv.getX(first + 1) - uv.getX(first) > 0];
  };
  expect(rightward(0, new THREE.Vector3(0, 0, 1))).toEqual([1, true]);
  expect(rightward(6, new THREE.Vector3(0, 0, -1))).toEqual([1, true]);
  view.dispose();
});

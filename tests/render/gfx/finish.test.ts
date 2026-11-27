import * as THREE from 'three';
import { describe, expect, test, vi } from 'vitest';
import { Finish, floatTargets } from '../../../src/render/gfx/finish';
import { finishPlan } from '../../../src/render/gfx/finishPlan';
import { presetValues } from '../../../src/render/gfx/settings';
import { fakeRenderer } from '../fakeRenderer';

const desk = { touch: false, shortSide: 1080 };
const low = presetValues('low', desk);
const high = presetValues('high', desk);

/** A Finish on a fresh fake renderer, bound to a scene. */
function rig(float = true) {
  const fr = fakeRenderer({ float });
  const f = Finish.for(fr.renderer);
  f.bind(new THREE.Scene(), new THREE.PerspectiveCamera());
  return { f, fr, r: fr.renderer };
}

describe('the Finish', () => {
  test('one per renderer, for the session; half-float targets as the device says', () => {
    const { f, r } = rig();
    expect(Finish.for(r)).toBe(f);
    expect(Finish.for(fakeRenderer().renderer)).not.toBe(f);
    expect(floatTargets(r)).toBe(true);
    expect(floatTargets(fakeRenderer({ float: false }).renderer)).toBe(false);
  });

  test('direct: no render target is made', () => {
    const { f, fr, r } = rig();
    expect(f.apply(finishPlan(low, low, true))).toBe(false); // it starts direct
    expect(f.sceneTarget).toBeNull();
    f.setSize(1920, 1080);
    let drawn = 0;
    f.draw(() => {
      drawn++;
      expect(r.getRenderTarget()).toBeNull();
    });
    const materials = new Set<THREE.Material>();
    expect(f.compile(() => materials)).toBe(materials);
    expect(drawn).toBe(1);
    expect(f.sceneTarget).toBeNull();
    expect(fr.draws).toHaveLength(0); // nothing but what direct() itself draws
  });

  test('passes: a half-float scene target with the plan\'s samples and a depth buffer', () => {
    const { f } = rig();
    expect(f.apply(finishPlan(high, high, true))).toBe(true);
    expect(f.sceneTarget!.texture.type).toBe(THREE.HalfFloatType);
    expect(f.sceneTarget!.samples).toBe(4);
    expect(f.sceneTarget!.depthBuffer).toBe(true);
    expect(f.sceneTarget!.depthTexture).toBeNull(); // GTAO draws its own
    expect(f.apply(finishPlan({ ...high, smoothing: false }, high, true))).toBe(false); // same route
    expect(f.sceneTarget!.samples).toBe(0);
    const t = f.sceneTarget;
    expect(f.apply(finishPlan({ ...high, smoothing: false, ao: false }, high, true))).toBe(false);
    expect(f.sceneTarget).toBe(t); // nothing the target holds changed: it stays
    expect(f.apply(finishPlan(low, low, true))).toBe(true); // back to direct: the target goes
    expect(f.sceneTarget).toBeNull();
  });

  test('R4-A2: without half-float targets, High draws straight to the screen: no scene target is made', () => {
    const { f } = rig(false);
    expect(f.apply(finishPlan(high, high, false))).toBe(false); // it starts direct, and stays there
    expect(f.plan.route).toBe('direct');
    expect(f.sceneTarget).toBeNull();
  });

  test('passes: draw draws the scene into the scene target, then the output pass from it to the canvas', () => {
    const { f, fr, r } = rig();
    f.apply(finishPlan(high, high, true));
    f.setSize(1920, 1080);
    const into: (THREE.WebGLRenderTarget | null)[] = [];
    f.draw(() => into.push(r.getRenderTarget()));
    expect(into).toEqual([f.sceneTarget]);
    expect(fr.draws).toHaveLength(1);
    expect(fr.draws[0].target).toBeNull(); // the output pass, on the canvas
    expect((fr.draws[0].scene as THREE.Mesh).material).toBeInstanceOf(THREE.RawShaderMaterial);
    expect(r.getRenderTarget()).toBeNull();
    const t = f.sceneTarget;
    f.draw(() => {});
    expect(f.sceneTarget).toBe(t); // a steady frame makes nothing
  });

  test('passes: compile is for the scene target, then the output pass is drawn once into a 1 x 1 scratch, never the canvas', () => {
    const { f, fr, r } = rig();
    f.apply(finishPlan(high, high, true));
    f.setSize(1920, 1080);
    const materials = new Set<THREE.Material>();
    const into: (THREE.WebGLRenderTarget | null)[] = [];
    expect(f.compile(() => { into.push(r.getRenderTarget()); return materials; })).toBe(materials);
    expect(into).toEqual([f.sceneTarget]);
    expect(fr.draws).toHaveLength(1);
    const scratch = fr.draws[0].target!;
    expect(scratch).not.toBeNull();
    expect(scratch).not.toBe(f.sceneTarget);
    expect([scratch.width, scratch.height]).toEqual([1, 1]);
    expect(r.getRenderTarget()).toBeNull(); // as it was
    const waiting = Promise.resolve(materials); // compileAsync's promise comes back as it is, after plain() ran inside
    expect(f.compile(() => { into.push(r.getRenderTarget()); return waiting; })).toBe(waiting);
    expect(into).toEqual([f.sceneTarget, f.sceneTarget]);
  });

  test('a frame: one reset, every draw numbered as it; one that throws still leaves the canvas, autoReset and the count right', () => {
    const { f, fr, r } = rig();
    f.apply(finishPlan(high, high, true));
    const info = r.info as unknown as { autoReset: boolean; resets: number; render: { frame: number } };
    const start = info.render.frame;
    f.draw(() => r.render(new THREE.Scene(), new THREE.PerspectiveCamera()));
    expect(fr.draws.map((d) => d.frame)).toEqual([start + 1, start + 1]);
    expect(info.resets).toBe(1);
    expect(() => f.draw(() => { throw new Error('lost'); })).toThrow('lost');
    expect(r.getRenderTarget()).toBeNull();
    expect(info.autoReset).toBe(true);
    expect(info.render.frame).toBe(start + 2);
    f.apply(finishPlan(low, low, true)); // direct: the same count
    f.draw(() => r.render(new THREE.Scene(), new THREE.PerspectiveCamera()));
    expect(fr.draws.at(-1)?.frame).toBe(start + 3);
    expect(info.render.frame).toBe(start + 3);
    expect(info.resets).toBe(3);
  });

  test('Review Focus 1: setSize follows the drawing buffer and never makes a 0 x 0 target', () => {
    const { f } = rig();
    f.apply(finishPlan(high, high, true));
    f.setSize(1920, 1080);
    expect([f.sceneTarget!.width, f.sceneTarget!.height]).toEqual([1920, 1080]);
    f.setSize(0, 0);
    expect([f.sceneTarget!.width, f.sceneTarget!.height]).toEqual([1, 1]);
    f.setSize(1280, 720);
    f.apply(finishPlan({ ...high, smoothing: false }, high, true)); // a target made anew is made at the size in force
    expect([f.sceneTarget!.width, f.sceneTarget!.height]).toEqual([1280, 720]);
  });

  test('unbind frees the targets; the next bind and apply make them again', () => {
    const { f } = rig();
    f.apply(finishPlan(high, high, true));
    const old = f.sceneTarget!;
    const freed = vi.fn();
    old.addEventListener('dispose', freed);
    f.unbind();
    expect(f.sceneTarget).toBeNull();
    expect(freed).toHaveBeenCalled();
    f.bind(new THREE.Scene(), new THREE.PerspectiveCamera());
    f.apply(finishPlan(high, high, true));
    expect(f.sceneTarget).not.toBeNull();
    expect(f.sceneTarget).not.toBe(old);
  });

  test('Review Focus 2: a restored context drops every target, and the next setSize makes them again on the same route', () => {
    const { f } = rig();
    f.apply(finishPlan(high, high, true));
    f.setSize(1920, 1080);
    const old = f.sceneTarget;
    f.contextRestored();
    expect(f.sceneTarget).toBeNull();
    f.setSize(1920, 1080);
    expect(f.sceneTarget).not.toBe(old);
    expect(f.plan.route).toBe('passes');
    expect(f.sceneTarget!.samples).toBe(4);
  });

  test('R2-3: the first draw after a restored context makes the target again, at the size and plan in force, and draws', () => {
    const { f, fr, r } = rig();
    f.apply(finishPlan(high, high, true));
    f.setSize(1920, 1080);
    const old = f.sceneTarget;
    f.contextRestored();
    const into: (THREE.WebGLRenderTarget | null)[] = [];
    f.draw(() => into.push(r.getRenderTarget()));
    expect(f.sceneTarget).not.toBeNull();
    expect(f.sceneTarget).not.toBe(old);
    expect(into).toEqual([f.sceneTarget]);
    expect(f.sceneTarget!.samples).toBe(4);
    expect([f.sceneTarget!.width, f.sceneTarget!.height]).toEqual([1920, 1080]);
    expect(fr.draws.at(-1)?.target).toBeNull(); // and the frame reached the canvas
  });
});

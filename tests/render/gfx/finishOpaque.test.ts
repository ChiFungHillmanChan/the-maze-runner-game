import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { Finish } from '../../../src/render/gfx/finish';
import type { LightShare } from '../../../src/render/gfx/finishPasses';
import { finishPlan } from '../../../src/render/gfx/finishPlan';
import { presetValues } from '../../../src/render/gfx/settings';
import { fakeRenderer } from '../fakeRenderer';

// The picture on screen is opaque: three's context always has an alpha channel, and a cut-out card drawn with
// alpha-to-coverage leaves its partial alpha in it, so the page's own background shows through every card edge. The
// Finish ends each frame it puts on screen by setting the buffer's alpha to 1 and leaving the colour alone.

const desk = { touch: false, shortSide: 1080 };
const low = presetValues('low', desk);
const high = presetValues('high', desk);
const bare = { ...high, ao: false, glow: false };
/** The two routes: Low's direct, and High's passes (the scene target, GTAO, bloom and the grade, then the output pass). */
const routes = [['direct', low], ['passes, no finishing pass', bare], ['passes, every pass', high]] as const;

/** What a half-covered card edge leaves in the buffer: a colour at half alpha. */
const EDGE = [0.1, 0.2, 0.3, 0.5];

function rig(preset: typeof low) {
  const fr = fakeRenderer({ float: true });
  const r = fr.renderer;
  const f = Finish.for(r);
  const light: LightShare = { night: 0, dim: 1, sun: 1 };
  f.bind(new THREE.Scene(), new THREE.PerspectiveCamera(), light);
  f.apply(finishPlan(preset, preset, true));
  f.setSize(1920, 1080);
  const g = fr.glFake();
  /** What renderer.render does to the colour buffer at the start of a frame (WebGLBackground): clear to the scene's colour. */
  const backgroundClear = (rgba: number[]): void => {
    g.state.buffers.color.setClear(rgba[0], rgba[1], rgba[2], rgba[3]);
    g.state.buffers.color.setMask(true);
    (g.gl as unknown as { clear(bits: number): void }).clear(0x4000);
  };
  /** A frame whose card edges left EDGE in the buffer (the direct route draws them on screen; on the passes route the output pass does). */
  const drawEdges = (): void => {
    if (f.plan.route === 'direct') backgroundClear(EDGE);
  };
  return { f, fr, r, g, backgroundClear, drawEdges };
}

const clears = (g: ReturnType<typeof rig>['g']) => g.calls.filter((c) => c.op === 'clear');
const alphaOnly = (g: ReturnType<typeof rig>['g']) =>
  g.calls.filter((c) => c.op === 'colorMask' && c.args.join() === 'false,false,false,true');

describe('the picture on screen is opaque', () => {
  for (const [name, preset] of routes) {
    test(`${name}: the frame ends with an alpha-only clear to 1, after the last screen draw, with the screen bound, the colour untouched`, () => {
      const { f, fr, g, drawEdges } = rig(preset);
      if (f.plan.route === 'passes') g.live.pixel = [...EDGE]; // what the output pass left on the screen
      f.draw(drawEdges);
      const last = clears(g).at(-1)!;
      expect(last.target).toBeNull(); // the screen, never a render target
      expect(last.drawn).toBe(fr.draws.length); // after every draw of the frame, the output pass's the last
      if (f.plan.route === 'passes') expect(fr.draws.at(-1)!.target).toBeNull();
      const at = g.calls.indexOf(last);
      expect(g.calls[at - 1]).toMatchObject({ op: 'colorMask', args: [false, false, false, true] });
      expect(g.live.clearColor).toEqual([0, 0, 0, 1]); // the clear's colour: alpha 1 (sent, or already so in three's cache and the context)
      expect(g.calls[at + 1]).toMatchObject({ op: 'colorMask', args: [true, true, true, true] }); // and the mask is put back at once
      expect(alphaOnly(g)).toHaveLength(1);
      expect(g.live.pixel).toEqual([EDGE[0], EDGE[1], EDGE[2], 1]); // alpha 1, colour as it was
      expect(g.live.colorMask).toEqual([true, true, true, true]); // and the mask is back
    });

    test(`${name}: every frame, the held ones and a lent drawer's too`, () => {
      const { f, g, drawEdges } = rig(preset);
      f.draw(drawEdges);
      f.draw(drawEdges);
      expect(alphaOnly(g)).toHaveLength(2);
      const held = f.lend(new THREE.Scene(), new THREE.PerspectiveCamera(), { night: 0, dim: 1, sun: 1 }); // the graphics test's frames
      f.draw(drawEdges);
      expect(alphaOnly(g)).toHaveLength(3);
      f.restore(held);
      f.draw(drawEdges);
      expect(alphaOnly(g)).toHaveLength(4);
    });

    test(`${name}: three's cached colour mask and clear colour stay true to the context, so the next frame is not fooled`, () => {
      const { f, g, backgroundClear } = rig(preset);
      const sky = [0.3, 0.5, 0.8, 0.5];
      const direct = f.plan.route === 'direct';
      f.draw(() => { if (direct) backgroundClear(sky); }); // three's cache holds the sky now (direct), or its start (passes)
      // Whatever three believes it holds, the next thing it sets reaches, or already is in, the context.
      g.state.buffers.color.setClear(sky[0], sky[1], sky[2], sky[3]);
      expect(g.live.clearColor).toEqual(sky); // not left at the alpha clear's (0, 0, 0, 1)
      g.state.buffers.color.setMask(false); // a depth-only material, say
      expect(g.live.colorMask).toEqual([false, false, false, false]);
      g.state.buffers.color.setMask(true);
      expect(g.live.colorMask).toEqual([true, true, true, true]);
      // and a frame after a frame that left the mask off: the cache said false, the context is not left at the alpha mask
      g.state.buffers.color.setMask(false);
      f.draw(() => { if (direct) backgroundClear(sky); });
      g.state.buffers.color.setMask(false);
      expect(g.live.colorMask).toEqual([false, false, false, false]);
      g.state.buffers.color.setMask(true);
      g.live.pixel = [0, 0, 0, 0];
      f.draw(() => { if (direct) backgroundClear(sky); });
      expect(g.live.pixel).toEqual(direct ? [sky[0], sky[1], sky[2], 1] : [0, 0, 0, 1]); // the scene's colour (alpha made 1), never (0, 0, 0, 1)
    });

    test(`${name}: with the scissor test on, the clear runs without it and it is back on after`, () => {
      const { f, r, g, drawEdges } = rig(preset);
      r.setScissorTest(true);
      f.draw(drawEdges);
      expect(clears(g).at(-1)!.scissor).toBe(false);
      expect(r.getScissorTest()).toBe(true);
      expect(g.live.scissorTest).toBe(true);
      r.setScissorTest(false);
      f.draw(drawEdges);
      expect(clears(g).at(-1)!.scissor).toBe(false);
      expect(g.live.scissorTest).toBe(false);
    });

    test(`${name}: a frame that throws mid-draw leaves the mask as it was, and the next frame is clean`, () => {
      const { f, g, drawEdges } = rig(preset);
      expect(() => f.draw(() => { throw new Error('mid-draw'); })).toThrow('mid-draw');
      expect(alphaOnly(g)).toHaveLength(0); // no half-drawn frame is put on screen
      expect(g.live.colorMask).toEqual([true, true, true, true]);
      f.draw(drawEdges);
      expect(alphaOnly(g)).toHaveLength(1);
      expect(g.live.colorMask).toEqual([true, true, true, true]);
    });

    test(`${name}: a clear that throws still leaves the mask restored, and three's cache true to the context`, () => {
      const { f, g, drawEdges } = rig(preset);
      g.methods.clear = (): never => { throw new Error('clear failed'); };
      expect(() => f.draw(drawEdges)).toThrow('clear failed');
      expect(g.live.colorMask).toEqual([true, true, true, true]);
      delete g.methods.clear;
      g.state.buffers.color.setMask(false);
      expect(g.live.colorMask).toEqual([false, false, false, false]); // three's cache and the context still agree
      g.state.buffers.color.setClear(0.5, 0.5, 0.5, 1);
      expect(g.live.clearColor).toEqual([0.5, 0.5, 0.5, 1]);
    });
  }

  test('a frame whose scene left a render target bound still clears the screen, not the target', () => {
    const { f, r, g } = rig(low);
    f.draw(() => r.setRenderTarget(new THREE.WebGLRenderTarget<THREE.Texture>(4, 4)));
    expect(clears(g).at(-1)!.target).toBeNull();
    expect(r.getRenderTarget()).toBeNull();
  });

  test('the alpha clear is no draw call: the frame counts the same draws, and no program is made', () => {
    const { f, fr, r } = rig(low);
    f.draw(() => r.render(new THREE.Scene(), new THREE.PerspectiveCamera()));
    expect(fr.draws).toHaveLength(1);
    expect(r.info.render.calls).toBe(1);
  });
});

import * as THREE from 'three';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import {
  Finish, HELD_FRAME_BUDGET_MS, HELD_KINDS_A_FRAME, SEED, SWAP_WAIT_FRAMES, denyFloatTargets, floatTargets, seedPdNoise,
} from '../../../src/render/gfx/finish';
import { FINISH_LOOK, FULL_LIGHT, NumberedQuad, compileQuads, targetKind, vignetteFor, type LightShare } from '../../../src/render/gfx/finishPasses';
import { finishPlan, type FinishPlan } from '../../../src/render/gfx/finishPlan';
import { markPlayFrame, tookPlayFrame } from '../../../src/render/gfx/inPlay';
import { levelsOf, presetValues, type GraphicsValues, type SettingKey } from '../../../src/render/gfx/settings';
import { STEP_ORDER } from '../../../src/render/gfx/smooth';
import { MainWarm, mainKind } from '../../../src/render/gfx/mainWarm';
import { ShadowWarm, castsInTurn, depthKind } from '../../../src/render/gfx/shadowWarm';
import { fakeRenderer } from '../fakeRenderer';

const desk = { touch: false, shortSide: 1080 };
const low = presetValues('low', desk);
const medium = presetValues('medium', desk);
const high = presetValues('high', desk);
/** High with Smoothing alone: the passes route with no finishing pass, the scene target straight to the output pass. */
const bare = { ...high, ao: false, glow: false };

type Drawn = ReturnType<typeof fakeRenderer>['draws'][number];
/** The material a draw drew with: a pass's full-screen quad's (undefined for a scene). */
const materialOf = (d: Drawn): THREE.Material | undefined => d.material;
/** A uniform's value at the draw, in the material it drew with, by its name: undefined where it has none. */
const input = (d: Drawn, name: string): unknown => d.uniforms?.[name];

/** A Finish on a fresh fake renderer, bound to a scene and its light share (a day's: no night, no dimming). */
/** `m`, casting: the shadow warm passes over a mesh that casts nothing (jtidy item 9). */
function caster<T extends THREE.Mesh>(m: T): T {
  m.castShadow = true;
  return m;
}

/** `scene` with the sun in it, casting, as a run's is: the shadow warm draws only under a light that draws a shadow map (jtidy item 9). */
function sunIn(scene: THREE.Scene): THREE.Scene {
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  scene.add(sun);
  return scene;
}

/**
 * A Finish of its own, a scene bound. Its clock (Finish.now: the gap rule's, rulings 2 and 4) is `clock`, moved by hand
 * only: no test reads real time, so a stall under load is no gap.
 */
function rig(float = true) {
  const fr = fakeRenderer({ float });
  const f = Finish.for(fr.renderer);
  const clock = { now: 1000 };
  f.now = () => clock.now;
  const light: LightShare = { night: 0, dim: 1, sun: 1 };
  const scene = sunIn(new THREE.Scene());
  f.bind(scene, new THREE.PerspectiveCamera(), light);
  return { f, fr, r: fr.renderer, light, scene, clock };
}

describe('the Finish', () => {
  test('one per renderer, for the session; half-float targets as the device says', () => {
    const { f, r } = rig();
    expect(Finish.for(r)).toBe(f);
    expect(Finish.for(fakeRenderer().renderer)).not.toBe(f);
    expect(floatTargets(r)).toBe(true);
    expect(floatTargets(fakeRenderer({ float: false }).renderer)).toBe(false);
  });

  test('denyFloatTargets (the dev override ?float=0) makes one renderer report no half-float targets, and only that one', () => {
    const a = fakeRenderer().renderer;
    const b = fakeRenderer().renderer;
    denyFloatTargets(a);
    expect(floatTargets(a)).toBe(false);
    expect(floatTargets(b)).toBe(true);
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

  test('passes: a half-float scene target with the plan\'s samples and a depth texture, which GTAO reads (R3-2)', () => {
    const { f } = rig();
    expect(f.apply(finishPlan(high, high, true))).toBe(true);
    expect(f.sceneTarget!.texture.type).toBe(THREE.HalfFloatType);
    expect(f.sceneTarget!.samples).toBe(4);
    expect(f.sceneTarget!.depthBuffer).toBe(true);
    expect(f.sceneTarget!.depthTexture).toBeInstanceOf(THREE.DepthTexture); // GTAO's depth: no second scene draw
    expect((f.passes!.ao as GTAOPass).depthTexture).toBe(f.sceneTarget!.depthTexture);
    expect(f.apply(finishPlan({ ...high, smoothing: false }, high, true))).toBe(false); // same route
    expect(f.sceneTarget!.samples).toBe(0);
    expect((f.passes!.ao as GTAOPass).depthTexture).toBe(f.sceneTarget!.depthTexture); // a new target's depth is GTAO's
    const t = f.sceneTarget;
    expect(f.apply(finishPlan({ ...high, smoothing: false, ao: false }, high, true))).toBe(false);
    expect(f.sceneTarget).toBe(t); // nothing the target holds changed: it stays
    expect(f.apply(finishPlan(low, low, true))).toBe(true); // back to direct: the target goes
    expect(f.sceneTarget).toBeNull();
  });

  test('the plan turns passes on and off without remaking anything', () => {
    const { f } = rig();
    f.apply(finishPlan(high, high, true));
    const t = f.sceneTarget;
    f.apply(finishPlan({ ...high, ao: false }, high, true));
    expect(f.passes!.ao.enabled).toBe(false);
    expect(f.passes!.bloom.enabled).toBe(true);
    f.apply(finishPlan({ ...high, glow: false }, high, true));
    expect(f.passes!.bloom.enabled).toBe(false);
    expect(f.passes!.grade.enabled).toBe(false);
    expect(f.sceneTarget).toBe(t);
  });

  test('R3-2: the scene target\'s depth is resolved while AO runs, and not otherwise, on the same target', () => {
    const { f } = rig();
    f.apply(finishPlan(high, high, true));
    const t = f.sceneTarget!;
    expect(t.resolveDepthBuffer).toBe(true);
    f.apply(finishPlan({ ...high, ao: false }, high, true));
    expect(f.sceneTarget).toBe(t);
    expect(t.resolveDepthBuffer).toBe(false); // three reads it at each resolve: no remake to stop the depth blit
    f.apply(finishPlan(high, high, true));
    expect(t.resolveDepthBuffer).toBe(true);
    f.apply(finishPlan({ ...high, smoothing: false }, high, true)); // a target made anew takes the plan's
    expect(f.sceneTarget!.resolveDepthBuffer).toBe(true);
  });

  test('R4-A2: without half-float targets, High draws straight to the screen: no scene target is made', () => {
    const { f } = rig(false);
    expect(f.apply(finishPlan(high, high, false))).toBe(false); // it starts direct, and stays there
    expect(f.plan.route).toBe('direct');
    expect(f.sceneTarget).toBeNull();
  });

  test('passes: draw draws the scene into the scene target, then the output pass from it to the canvas', () => {
    const { f, fr, r } = rig();
    f.apply(finishPlan(bare, high, true));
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

  test('passes: compile is for the scene target, then the output pass is drawn once into a 1 x 1 scratch, never the canvas', async () => {
    const { f, fr, r } = rig();
    f.apply(finishPlan(high, high, true));
    f.setSize(1920, 1080);
    const materials = new Set<THREE.Material>();
    const into: (THREE.WebGLRenderTarget | null)[] = [];
    expect(f.compile(() => { into.push(r.getRenderTarget()); return materials; })).toBe(materials);
    expect(into).toEqual([f.sceneTarget]);
    expect(fr.draws.some((d) => d.target === null)).toBe(false); // the passes warm into targets of their own (see below)
    const scratch = fr.draws.at(-1)!.target!; // and the output pass comes last
    expect(scratch).not.toBeNull();
    expect(scratch).not.toBe(f.sceneTarget);
    expect([scratch.width, scratch.height]).toEqual([1, 1]);
    expect(r.getRenderTarget()).toBeNull(); // as it was
    // compileAsync's promise, after plain() ran inside, comes back raced against a lost context (compilehole item 3a): it
    // settles as compileAsync's does.
    const waiting = Promise.resolve(materials);
    const back = f.compile(() => { into.push(r.getRenderTarget()); return waiting; });
    expect(into).toEqual([f.sceneTarget, f.sceneTarget]);
    await expect(back).resolves.toBe(materials);
  });

  test('R3-15: compile ends with the shadow pass\'s warm draw of the bound scene while the shadows are on, on both routes, never on the canvas', () => {
    for (const plan of [finishPlan(low, low, true), finishPlan(high, high, true)]) {
      const { f, fr, r, scene } = rig();
      scene.add(caster(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())));
      f.apply(plan);
      f.setSize(1920, 1080);
      r.shadowMap.enabled = true;
      f.compile(() => new Set<THREE.Material>());
      const warm = fr.draws.filter((d) => d.scene === scene);
      expect(warm).toHaveLength(1);
      expect(warm[0].target).not.toBeNull();
      expect([warm[0].target!.width, warm[0].target!.height]).toEqual([1, 1]);
      expect(fr.draws.some((d) => d.target === null)).toBe(false);
      expect(r.getRenderTarget()).toBeNull(); // as it was
      let drawn = fr.draws.length;
      f.compile(() => new Set<THREE.Material>());
      expect(fr.draws.slice(drawn).some((d) => d.scene === scene)).toBe(false); // nothing new: no warm draw
      scene.add(caster(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())));
      r.shadowMap.enabled = false;
      drawn = fr.draws.length;
      f.compile(() => new Set<THREE.Material>());
      expect(fr.draws.slice(drawn).some((d) => d.scene === scene)).toBe(false); // no shadows, no warm draw
    }
  });

  test('fix 2: a run\'s first compile warms the shadow pass within the call; a later one only once compileAsync has resolved, and in play staged, at the next frame\'s start (direct) or idle slice (passes) (jtidy item 8)', async () => {
    const kinds = vi.spyOn(MainWarm.prototype, 'kinds').mockReturnValue([]); // the main pass's warm in play is jtidy's, below
    try { for (const plan of [finishPlan(low, low, true), finishPlan(high, high, true)]) {
      const { f, fr, r, scene, light } = rig();
      const mesh = (): THREE.Mesh => caster(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
      scene.add(mesh());
      f.apply(plan);
      f.setSize(1920, 1080);
      r.shadowMap.enabled = true;
      const warms = (s: THREE.Scene = scene): Drawn[] => fr.draws.filter((d) => d.scene === s);
      let release = (): void => {};
      const waiting = (): Promise<void> => new Promise<void>((done) => { release = done; });
      void f.compile(waiting); // the run's first (NightFlow.warmUp's window): within the call, though not yet resolved
      expect(warms()).toHaveLength(1);
      release();
      f.draw(() => {}); // the run's first frame: play from here (before it, a compile is the build's: jank-yard)
      scene.add(mesh()); // the people's kit comes in during play
      const late = f.compile(waiting);
      expect(warms()).toHaveLength(1); // not while compileAsync's programs may still be compiling
      release();
      await new Promise((go) => setTimeout(go, 0));
      expect(warms()).toHaveLength(1); // resolved: in play it is a step of the warm in play, not the resolution's task (item 8)
      const step = async (): Promise<void> => {
        f.draw(() => {}); // the direct route's step, at the frame's start
        await new Promise((go) => setTimeout(go, 0)); // the passes route's, an idle slice (setTimeout 0 without requestIdleCallback)
      };
      await step();
      expect(warms()).toHaveLength(2); // then
      await late; // the compile in play settles once that is done (jtidy)
      const warm = warms().at(-1)!;
      expect([warm.target!.width, warm.target!.height]).toEqual([1, 1]); // offscreen, as ever
      expect(r.getRenderTarget()).toBeNull(); // and the target in use put back
      scene.add(mesh());
      f.compile(() => new Set<THREE.Material>()); // compileAsync's fallback, plain: no promise, so no wait on one
      expect(warms()).toHaveLength(2); // in play, staged still (item 8)
      await step();
      expect(warms()).toHaveLength(3);
      scene.add(mesh());
      const lost = f.compile(() => Promise.reject(new Error('lost')));
      await expect(lost).rejects.toThrow('lost'); // the caller alone hears of it (its fallback compiles again)
      expect(warms()).toHaveLength(3); // a rejected compileAsync: no warm draw
      const ended = f.compile(waiting);
      f.unbind(); // the run ends before compileAsync resolves
      release();
      await ended;
      expect(warms()).toHaveLength(3); // a run that ended is not drawn
      const next = sunIn(new THREE.Scene());
      next.add(mesh());
      f.bind(next, new THREE.PerspectiveCamera(), light);
      f.apply(plan);
      void f.compile(waiting); // the next run's first: within the call again
      expect(warms(next)).toHaveLength(1);
      release();
    } } finally {
      kinds.mockRestore();
    }
  });

  test('1b final review Minor 4: a later compile whose shadow warm throws (a context lost between the two) rejects nowhere unheard; in play the throw is a step\'s (jtidy item 8)', async () => {
    const { f, r, scene } = rig();
    scene.add(caster(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())));
    f.apply(finishPlan(low, low, true));
    f.setSize(1920, 1080);
    r.shadowMap.enabled = true;
    void f.compile(() => Promise.resolve()); // the run's first: its warm within the call
    f.draw(() => {}); // in play from here
    scene.add(caster(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())));
    const unheard: unknown[] = [];
    const hear = (e: unknown): void => void unheard.push(e);
    process.on('unhandledRejection', hear);
    const lost = vi.spyOn(ShadowWarm.prototype, 'warm').mockImplementation(() => {
      throw new TypeError('the context was lost');
    });
    onTestFinished(() => {
      lost.mockRestore(); // even should the test time out: a throwing warm left in place would fail every test after it
      process.off('unhandledRejection', hear);
      f.unbind();
    });
    const later = f.compile(() => Promise.resolve()); // a later one: its warm once compileAsync resolves
    await new Promise((go) => setTimeout(go, 0));
    f.draw(() => {}); // in play the warm is staged: on the direct route its step is this frame's start, and that throws
    await later; // the warm in play dropped, the compile settles
    await new Promise((go) => setTimeout(go, 0)); // past the turn where an unheard rejection is reported
    expect(lost).toHaveBeenCalledOnce();
    expect(unheard).toEqual([]);
  });

  test('fix 2: the passes warm only at a run\'s first compile, the first after a restored context or after the passes are made; a later compile draws no pass and leaves AO\'s buffers be', () => {
    const { f, fr, r, light } = rig();
    f.apply(finishPlan(medium, medium, true));
    f.setSize(1920, 1080);
    const ao = f.passes!.ao as GTAOPass;
    const freed: string[] = [];
    ao.gtaoRenderTarget.addEventListener('dispose', () => freed.push('gtao'));
    ao.pdRenderTarget.addEventListener('dispose', () => freed.push('denoise'));
    /** The pass and output draws a compile made: a pass quad has a material, a scene none. */
    const passDraws = (compile: () => void): Drawn[] => {
      const from = fr.draws.length;
      compile();
      return fr.draws.slice(from).filter((d) => materialOf(d) !== undefined);
    };
    const plain = (): Set<THREE.Material> => new Set<THREE.Material>();
    const first = passDraws(() => f.compile(plain));
    expect(first.some((d) => materialOf(d) === ao.gtaoMaterial)).toBe(true); // the run's first: every pass, once
    expect(freed).toEqual(['gtao', 'denoise']); // and Medium's AO buffers freed after
    const into: (THREE.WebGLRenderTarget | null)[] = [];
    expect(passDraws(() => f.compile(() => { into.push(r.getRenderTarget()); return plain(); }))).toEqual([]); // later: none
    expect(into).toEqual([f.sceneTarget]); // still compiled for the scene target
    expect(freed).toHaveLength(2); // Medium's AO buffers neither made nor freed again
    expect(r.getRenderTarget()).toBeNull();
    f.contextRestored();
    f.setSize(1920, 1080);
    expect(passDraws(() => f.compile(plain)).length).toBeGreaterThan(0); // after a restored context: all again
    expect(passDraws(() => f.compile(plain))).toEqual([]);
    f.bind(new THREE.Scene(), new THREE.PerspectiveCamera(), light); // the next run
    expect(passDraws(() => f.compile(plain)).length).toBeGreaterThan(0);
    expect(passDraws(() => f.compile(plain))).toEqual([]);
    const lowFirst = rig(); // a run started on Low, then High chosen: the passes are new, so their first compile warms them
    lowFirst.f.apply(finishPlan(low, low, true));
    lowFirst.f.compile(plain);
    lowFirst.f.apply(finishPlan(high, high, true));
    const made = lowFirst.fr.draws.length;
    lowFirst.f.compile(plain);
    expect(lowFirst.fr.draws.slice(made).some((d) => materialOf(d) === (lowFirst.f.passes!.ao as GTAOPass).gtaoMaterial)).toBe(true);
    const warmed = lowFirst.fr.draws.length;
    lowFirst.f.compile(plain);
    expect(lowFirst.fr.draws.slice(warmed).filter((d) => materialOf(d) !== undefined)).toEqual([]);
  });

  test('a frame: one reset, every draw numbered as it; one that throws still leaves the canvas, autoReset and the count right', () => {
    const { f, fr, r } = rig();
    f.apply(finishPlan(high, high, true));
    const info = r.info as unknown as { autoReset: boolean; resets: number; render: { frame: number; calls: number } };
    const start = info.render.frame;
    f.draw(() => r.render(new THREE.Scene(), new THREE.PerspectiveCamera()));
    // R3-12: the scene, GTAO's two, the combine, bloom's mips, the grade and the output pass, all one frame
    expect(fr.draws.length).toBeGreaterThan(10);
    expect(new Set(fr.draws.map((d) => d.frame))).toEqual(new Set([start + 1]));
    expect(info.resets).toBe(1);
    expect(info.render.calls).toBe(fr.draws.length); // the whole frame's draw calls, every pass counted (R3-2)
    const perFrame = fr.draws.length;
    f.draw(() => r.render(new THREE.Scene(), new THREE.PerspectiveCamera()));
    expect(new Set(fr.draws.slice(perFrame).map((d) => d.frame))).toEqual(new Set([start + 2]));
    expect(fr.draws.length).toBe(2 * perFrame); // a steady frame draws the same
    expect(() => f.draw(() => { throw new Error('lost'); })).toThrow('lost');
    expect(r.getRenderTarget()).toBeNull();
    expect(info.autoReset).toBe(true);
    expect(info.render.frame).toBe(start + 3);
    f.apply(finishPlan(low, low, true)); // direct: the same count
    f.draw(() => r.render(new THREE.Scene(), new THREE.PerspectiveCamera()));
    expect(fr.draws.at(-1)?.frame).toBe(start + 4);
    expect(info.render.frame).toBe(start + 4);
    expect(info.resets).toBe(4);
  });

  test('High: the scene, then AO from its depth, the combine, bloom, the grade, and the output pass alone on the canvas', () => {
    const { f, fr, r } = rig();
    f.apply(finishPlan(high, high, true));
    f.setSize(1920, 1080);
    const scene = new THREE.Scene();
    f.draw(() => r.render(scene, new THREE.PerspectiveCamera()));
    const ao = f.passes!.ao as GTAOPass, grade = f.passes!.grade;
    const target = f.sceneTarget!;
    expect(fr.draws[0]).toMatchObject({ scene, target }); // the scene once, into the scene target
    expect(fr.draws.slice(1).every((d) => d.scene !== scene)).toBe(true); // R3-2: GTAO never draws the scene again
    expect(fr.draws.filter((d) => d.target === null)).toEqual([fr.draws.at(-1)]); // only the output pass on the canvas
    const at = (m: THREE.Material): number => fr.draws.findIndex((d) => materialOf(d) === m);
    const gtao = at(ao.gtaoMaterial), denoise = at(ao.pdMaterial);
    const combine = fr.draws.findIndex((d) => input(d, 'tAO') !== undefined);
    const bloomFirst = fr.draws.findIndex((d) => input(d, 'luminosityThreshold') !== undefined);
    const graded = fr.draws.findIndex((d) => input(d, 'vignette') !== undefined);
    expect([0, gtao, denoise, combine, bloomFirst, graded, fr.draws.length - 1]).toEqual([...[0, gtao, denoise, combine, bloomFirst, graded, fr.draws.length - 1]].sort((a, b) => a - b));
    expect(gtao).toBeGreaterThan(0);
    expect(input(fr.draws[combine], 'tBeauty')).toBe(target.texture); // the picture ...
    expect(input(fr.draws[combine], 'tAO')).toBe(ao.gtaoMap); // ... times the denoised AO
    expect(input(fr.draws[combine], 'intensity')).toBe(FINISH_LOOK.aoBlend);
    const combined = fr.draws[combine].target!;
    expect(combined).not.toBe(target);
    expect(input(fr.draws[bloomFirst], 'tDiffuse')).toBe(combined.texture); // bloom reads the combined picture
    expect(fr.draws[graded - 1].target).toBe(combined); // and adds itself back onto it
    expect(input(fr.draws[graded], 'tDiffuse')).toBe(combined.texture);
    expect(fr.draws[graded].target).not.toBe(combined);
    expect(input(fr.draws.at(-1)!, 'tDiffuse')).toBe(fr.draws[graded].target!.texture); // the output shows the grade
    expect(grade.enabled).toBe(true);
    expect(r.getRenderTarget()).toBeNull();
  });

  test('R3-17: the grade\'s vignette follows the bound light share, read afresh at each draw', () => {
    const { f, fr, r, light } = rig();
    f.apply(finishPlan(high, high, true));
    const drawAt = (night: number, dim: number, sun = 1): void => {
      light.night = night;
      light.dim = dim;
      light.sun = sun;
      f.draw(() => r.render(new THREE.Scene(), new THREE.PerspectiveCamera()));
    };
    drawAt(0, 1); // day
    drawAt(1, 1); // night
    drawAt(0, 0); // a story scene's dark
    drawAt(0.35, 1); // a night share of 0.35, under a high sun
    drawAt(0, 1, 0.2); // a low sun: dusk
    const vignettes = fr.draws.filter((d) => input(d, 'vignette') !== undefined).map((d) => input(d, 'vignette'));
    expect(vignettes).toEqual([FINISH_LOOK.grade.vignette, 0, 0, vignetteFor({ night: 0.35, dim: 1, sun: 1 }), 0]);
  });

  test('R3-19: the combine takes the AO as the bound light share asks, read afresh at each draw', () => {
    const { f, fr, r, light } = rig();
    f.apply(finishPlan(high, high, true));
    const ao = f.passes!.ao as GTAOPass;
    const drawAt = (night: number, dim: number, sun = 1): void => {
      Object.assign(light, { night, dim, sun });
      f.draw(() => r.render(new THREE.Scene(), new THREE.PerspectiveCamera()));
    };
    drawAt(0, 1); // day
    drawAt(1, 1); // night
    drawAt(0, 1, 0.2); // dusk
    drawAt(0, 0); // a story scene's dark
    drawAt(0.5, 1);
    const combines = fr.draws.filter((d) => input(d, 'tAO') !== undefined);
    expect(combines.map((d) => input(d, 'intensity'))).toEqual([FINISH_LOOK.aoBlend, 0, 0, 0, FINISH_LOOK.aoBlend / 4]);
    expect(combines.map((d) => input(d, 'tAO') === ao.gtaoMap)).toEqual([true, false, false, false, true]); // the white at none
    expect(fr.draws.filter((d) => materialOf(d) === ao.gtaoMaterial)).toHaveLength(2); // GTAO only where it adds some (fix 2)
    f.apply(finishPlan(medium, medium, true));
    drawAt(0, 1);
    expect(input(fr.draws.filter((d) => input(d, 'tAO') !== undefined).at(-1)!, 'intensity')).toBe(0); // AO off: none by day either
  });

  test('fix 2: a frame whose light share asks no AO runs neither GTAO nor the depth resolve, and the combine samples the white; the next that asks some runs both again, on the same target', () => {
    const { f, fr, r, light } = rig();
    f.apply(finishPlan(high, high, true));
    f.setSize(1920, 1080);
    const ao = f.passes!.ao as GTAOPass;
    const target = f.sceneTarget!;
    const buffers = [ao.gtaoRenderTarget, ao.pdRenderTarget];
    const freed: string[] = [];
    ao.gtaoRenderTarget.addEventListener('dispose', () => freed.push('gtao'));
    ao.pdRenderTarget.addEventListener('dispose', () => freed.push('denoise'));
    const resolving: boolean[] = [];
    const drawAt = (share: Partial<LightShare>): Drawn[] => {
      Object.assign(light, { night: 0, dim: 1, sun: 1 }, share);
      const from = fr.draws.length;
      f.draw(() => {
        resolving.push(r.getRenderTarget()!.resolveDepthBuffer); // as three reads it, at the scene's resolve
        r.render(new THREE.Scene(), new THREE.PerspectiveCamera());
      });
      return fr.draws.slice(from);
    };
    const aoDraws = (ds: Drawn[]): number => ds.filter((d) => materialOf(d) === ao.gtaoMaterial || materialOf(d) === ao.pdMaterial).length;
    const combine = (ds: Drawn[]): Drawn => ds.find((d) => input(d, 'tAO') !== undefined)!;
    const day = drawAt({});
    expect(aoDraws(day)).toBe(2);
    expect(input(combine(day), 'tAO')).toBe(ao.gtaoMap);
    for (const share of [{ night: 1 }, { sun: 0.2 }, { dim: 0 }]) { // night, dusk below 15 degrees, a story's dark
      const none = drawAt(share);
      expect(aoDraws(none)).toBe(0); // GTAO's draws and the denoise: none
      const white = input(combine(none), 'tAO') as THREE.DataTexture;
      expect(white).toBeInstanceOf(THREE.DataTexture);
      expect(white).not.toBe(ao.gtaoMap);
      expect(input(combine(none), 'intensity')).toBe(0);
      expect(none.filter((d) => input(d, 'vignette') !== undefined)).toHaveLength(1); // glow and the grade run on
    }
    const again = drawAt({ night: 0.5 });
    expect(aoDraws(again)).toBe(2);
    expect(input(combine(again), 'tAO')).toBe(ao.gtaoMap);
    expect(resolving).toEqual([true, false, false, false, true]); // the scene target's depth only where GTAO reads it
    expect(f.sceneTarget).toBe(target); // the same plan: no remake
    expect([ao.gtaoRenderTarget, ao.pdRenderTarget]).toEqual(buffers); // and nothing made ...
    expect(freed).toEqual([]); // ... or freed: flag flips only
    expect(f.passes!.ao.enabled).toBe(true); // GTAO is still the plan's
    expect(f.plan.ao).toBe(true);
  });

  test('fix 2: AO and no Glow & colour, at a share asking none: no pass runs, and the output shows the scene target', () => {
    const { f, fr, r, light } = rig();
    f.apply(finishPlan({ ...high, glow: false }, high, true));
    light.night = 1;
    f.draw(() => r.render(new THREE.Scene(), new THREE.PerspectiveCamera()));
    expect(fr.draws).toHaveLength(2); // the scene, then the output pass
    expect(input(fr.draws[1], 'tDiffuse')).toBe(f.sceneTarget!.texture);
    expect(fr.draws[1].target).toBeNull();
  });

  test('Medium: no AO, but the combine still guards the picture for bloom; the grade follows', () => {
    const { f, fr, r } = rig();
    f.apply(finishPlan(medium, medium, true));
    f.draw(() => r.render(new THREE.Scene(), new THREE.PerspectiveCamera()));
    const ao = f.passes!.ao as GTAOPass;
    expect(fr.draws.some((d) => materialOf(d) === ao.gtaoMaterial || materialOf(d) === ao.pdMaterial)).toBe(false);
    const combine = fr.draws.find((d) => input(d, 'tAO') !== undefined)!;
    expect(input(combine, 'intensity')).toBe(0); // no AO: the guard and the clamp alone
    expect(fr.draws.some((d) => input(d, 'vignette') !== undefined)).toBe(true);
    expect(f.sceneTarget!.resolveDepthBuffer).toBe(false);
  });

  test('R3-18: after compile\'s warm-up, AO\'s buffers are freed while AO is off; turning it on makes them again, with no recompile', () => {
    const { f, fr, r } = rig();
    f.apply(finishPlan(medium, medium, true));
    f.setSize(1920, 1080);
    const ao = f.passes!.ao as GTAOPass;
    const freed: string[] = [];
    ao.gtaoRenderTarget.addEventListener('dispose', () => freed.push('gtao'));
    ao.pdRenderTarget.addEventListener('dispose', () => freed.push('denoise'));
    const aoDraws = (): (THREE.WebGLRenderTarget | null)[] =>
      fr.draws.filter((d) => materialOf(d) === ao.gtaoMaterial || materialOf(d) === ao.pdMaterial).map((d) => d.target);
    expect(freed).toEqual([]); // nothing drawn into them yet: nothing to free
    f.compile(() => new Set<THREE.Material>());
    expect(aoDraws()).toEqual([ao.gtaoRenderTarget, ao.pdRenderTarget]); // warmed: GTAO's programs are built
    expect(freed).toEqual(['gtao', 'denoise']); // then freed: Medium never draws AO
    const materials = [ao.gtaoMaterial, ao.pdMaterial];
    expect(f.apply(finishPlan({ ...medium, ao: true }, medium, true))).toBe(false); // AO on: the same route, no recompile
    fr.draws.length = 0;
    f.draw(() => r.render(new THREE.Scene(), new THREE.PerspectiveCamera()));
    expect(aoDraws()).toEqual([ao.gtaoRenderTarget, ao.pdRenderTarget]); // drawn into again: three makes them again
    expect([ao.gtaoMaterial, ao.pdMaterial]).toEqual(materials); // the same materials, so the same programs
    f.compile(() => new Set<THREE.Material>());
    expect(freed).toHaveLength(2); // AO on: a compile keeps them
    f.apply(finishPlan(medium, medium, true));
    expect(freed).toEqual(['gtao', 'denoise', 'gtao', 'denoise']); // AO off again: freed at once
    f.apply(finishPlan(medium, medium, true));
    f.draw(() => r.render(new THREE.Scene(), new THREE.PerspectiveCamera()));
    expect(freed).toHaveLength(4); // and only once: nothing has drawn into them since
  });

  test('R3-18: while AO is off the combine samples a 1 x 1 white, never a freed map; with AO on, the denoised AO', () => {
    const { f, fr, r } = rig();
    f.apply(finishPlan(medium, medium, true));
    const ao = f.passes!.ao as GTAOPass;
    const sampled = (): unknown => input(fr.draws.filter((d) => input(d, 'tAO') !== undefined).at(-1)!, 'tAO');
    f.draw(() => r.render(new THREE.Scene(), new THREE.PerspectiveCamera()));
    const white = sampled() as THREE.DataTexture;
    expect(white).toBeInstanceOf(THREE.DataTexture);
    expect([white.image.width, white.image.height, [...(white.image.data as Uint8Array)]]).toEqual([1, 1, [255, 255, 255, 255]]);
    expect(white).not.toBe(ao.gtaoMap);
    f.compile(() => new Set<THREE.Material>()); // the warm-up runs AO, but the combine still takes none of it
    expect(sampled()).toBe(white);
    f.draw(() => r.render(new THREE.Scene(), new THREE.PerspectiveCamera())); // and after it, AO's buffers freed
    expect(sampled()).toBe(white);
    f.apply(finishPlan(high, high, true));
    f.draw(() => r.render(new THREE.Scene(), new THREE.PerspectiveCamera()));
    expect(sampled()).toBe(ao.gtaoMap);
  });

  test('R3-18: the passes are made the first time a half-float passes plan is applied, so Low and an 8-bit device make none', () => {
    const lowOnly = rig();
    expect(lowOnly.f.passes).toBeNull(); // a Finish makes none of its own
    lowOnly.f.apply(finishPlan(low, low, true));
    lowOnly.f.setSize(1920, 1080);
    lowOnly.f.draw(() => {});
    lowOnly.r.shadowMap.enabled = true;
    lowOnly.f.compile(() => new Set<THREE.Material>());
    expect(lowOnly.f.passes).toBeNull(); // Low: no GTAO, bloom or grade
    const eightBit = rig(false);
    eightBit.f.apply(finishPlan(high, high, false));
    eightBit.f.setSize(1920, 1080);
    eightBit.f.compile(() => new Set<THREE.Material>());
    expect(eightBit.f.passes).toBeNull(); // no half-float targets: none either
    const { f } = rig();
    f.apply(finishPlan(bare, high, true));
    const passes = f.passes!;
    expect([passes.ao, passes.bloom, passes.grade].map((p) => p.constructor.name)).toEqual(['GTAOPass', 'UnrealBloomPass', 'QuadPass']);
    f.apply(finishPlan(low, low, true));
    f.apply(finishPlan(high, high, true));
    expect(f.passes).toBe(passes); // kept for the session: made once
  });

  test('AO without Glow & colour: the output shows the combined picture, ungraded', () => {
    const { f, fr, r } = rig();
    f.apply(finishPlan({ ...high, glow: false }, high, true));
    f.draw(() => r.render(new THREE.Scene(), new THREE.PerspectiveCamera()));
    const combine = fr.draws.find((d) => input(d, 'tAO') !== undefined)!;
    expect(fr.draws.some((d) => input(d, 'vignette') !== undefined || input(d, 'luminosityThreshold') !== undefined)).toBe(false);
    expect(input(fr.draws.at(-1)!, 'tDiffuse')).toBe(combine.target!.texture);
  });

  test('compile warms every pass once, whatever the plan, into targets of its own: nothing reaches the canvas', () => {
    const { f, fr, r } = rig();
    f.apply(finishPlan(bare, high, true)); // the passes route with every pass off
    f.setSize(1920, 1080);
    const materials = new Set<THREE.Material>();
    expect(f.compile(() => materials)).toBe(materials);
    const ao = f.passes!.ao as GTAOPass;
    const drawn = new Set(fr.draws.map(materialOf));
    expect(drawn.has(ao.gtaoMaterial)).toBe(true);
    expect(drawn.has(ao.pdMaterial)).toBe(true);
    expect(fr.draws.some((d) => input(d, 'tAO') !== undefined)).toBe(true); // the combine
    expect(fr.draws.some((d) => input(d, 'luminosityThreshold') !== undefined)).toBe(true); // bloom
    expect(fr.draws.some((d) => input(d, 'vignette') !== undefined)).toBe(true); // the grade
    expect(fr.draws.every((d) => d.target !== null)).toBe(true);
    const out = fr.draws.at(-1)!.target!;
    expect([out.width, out.height]).toEqual([1, 1]); // the output pass, into the scratch
    expect([f.passes!.ao.enabled, f.passes!.bloom.enabled, f.passes!.grade.enabled]).toEqual([false, false, false]); // as planned
    expect(r.getRenderTarget()).toBeNull();
    fr.draws.length = 0;
    f.draw(() => {});
    expect(fr.draws).toHaveLength(1); // and a frame on that plan runs none of them
  });

  test('setSize: AO\'s buffers at aoScale of the drawing buffer, bloom\'s following it', () => {
    const { f } = rig();
    f.apply(finishPlan(high, high, true));
    f.setSize(1920, 1080);
    const ao = f.passes!.ao as GTAOPass;
    expect([ao.width, ao.height]).toEqual([1920 * FINISH_LOOK.aoScale, 1080 * FINISH_LOOK.aoScale]);
    expect([ao.gtaoRenderTarget.width, ao.pdRenderTarget.height]).toEqual([1920 * FINISH_LOOK.aoScale, 1080 * FINISH_LOOK.aoScale]);
    const bloom = f.passes!.bloom as UnrealBloomPass & { renderTargetBright: THREE.WebGLRenderTarget };
    expect([bloom.renderTargetBright.width, bloom.renderTargetBright.height]).toEqual([960, 540]);
  });

  test('unbind frees the passes\' buffers too, and keeps the passes; GTAO follows the next run\'s camera', () => {
    const { f } = rig();
    f.apply(finishPlan(high, high, true));
    const ao = f.passes!.ao as GTAOPass;
    const runScene = new THREE.Scene(), runCamera = new THREE.PerspectiveCamera();
    f.bind(runScene, runCamera, { night: 0, dim: 1, sun: 1 });
    const freed = vi.fn();
    ao.pdRenderTarget.addEventListener('dispose', freed);
    f.unbind();
    expect(freed).toHaveBeenCalled();
    expect([ao.scene === runScene, ao.camera === runCamera]).toEqual([false, false]); // the run that ended is let go
    const camera = new THREE.PerspectiveCamera();
    f.bind(new THREE.Scene(), camera, { night: 0, dim: 1, sun: 1 });
    expect(f.passes!.ao).toBe(ao);
    expect(ao.camera).toBe(camera);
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
    f.bind(new THREE.Scene(), new THREE.PerspectiveCamera(), { night: 0, dim: 1, sun: 1 });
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
    expect((f.passes!.ao as GTAOPass).depthTexture).toBe(f.sceneTarget!.depthTexture); // the new target's depth
  });

  // hold and restore (R6-1): the graphics test draws through the session's one Finish, and gives it back as it found it.

  /** The pass and output draws `act` made: a pass quad has a material, a scene none. */
  const passDrawsOf = (fr: ReturnType<typeof fakeRenderer>, act: () => void): Drawn[] => {
    const from = fr.draws.length;
    act();
    return fr.draws.slice(from).filter((d) => materialOf(d) !== undefined);
  };
  const noMaterials = (): Set<THREE.Material> => new Set<THREE.Material>();
  /** Another scene draws through the Finish a while: its own binding, plan, size, compile and frame. */
  function drawOther(f: Finish, plan = finishPlan(medium, medium, true)): THREE.Scene {
    const other = new THREE.Scene();
    f.bind(other, new THREE.PerspectiveCamera(), { night: 1, dim: 0.5, sun: 0 });
    f.setSize(640, 360);
    f.apply(plan);
    f.compile(noMaterials);
    f.draw(() => {});
    return other;
  }

  test('R6-1: restore puts back what hold found: the run, its camera and light, its plan, its size and how far its compiles got', () => {
    const { f, fr, scene, light } = rig();
    const camera = new THREE.PerspectiveCamera();
    f.bind(scene, camera, light);
    f.setSize(1920, 1080);
    const plan = finishPlan(high, high, true);
    f.apply(plan);
    f.compile(noMaterials); // the run's first compile: the passes warmed
    const held = f.hold();
    expect(held.bound).toEqual({ scene, camera, light, caster: null }); // bound with no shadow caster (shadowswitch)
    expect(held.bound!.scene).toBe(scene);
    expect([held.plan, held.width, held.height, held.runCompiled, held.passesDue]).toEqual([plan, 1920, 1080, true, false]);
    const other = drawOther(f, finishPlan({ ...high, smoothing: false }, high, true)); // a target made anew, at another size
    expect(f.hold().bound!.scene).toBe(other);
    f.restore(held);
    const back = f.hold();
    expect(back.bound!.scene).toBe(scene);
    expect(back.bound!.camera).toBe(camera);
    expect(back.bound!.light).toBe(light);
    expect(back.plan).toBe(plan);
    expect([back.width, back.height, back.runCompiled, back.passesDue]).toEqual([1920, 1080, true, false]);
    expect((f.passes!.ao as GTAOPass).camera).toBe(camera); // GTAO reads the run's camera again
    expect(f.sceneTarget!.samples).toBe(4);
    expect([f.sceneTarget!.width, f.sceneTarget!.height]).toEqual([1920, 1080]);
    expect(passDrawsOf(fr, () => f.compile(noMaterials))).toEqual([]); // nothing re-warms: the passes' programs stand
  });

  test('R6-1: a hold of nothing bound restores to nothing bound, its plan back and every target freed', () => {
    const { r } = rig();
    const f = Finish.for(fakeRenderer().renderer); // a fresh one: nothing bound yet
    expect(Finish.for(r)).not.toBe(f);
    const held = f.hold();
    expect(held.bound).toBeNull();
    drawOther(f, finishPlan(high, high, true));
    const target = f.sceneTarget!;
    const freed = vi.fn();
    target.addEventListener('dispose', freed);
    f.restore(held);
    expect(f.hold().bound).toBeNull();
    expect(f.plan).toBe(held.plan);
    expect(f.sceneTarget).toBeNull();
    expect(freed).toHaveBeenCalled();
    expect(f.passes).not.toBeNull(); // the passes are kept for the session
  });

  // R6-7: the graphics test compiles in steps, each a task of its own on the title, and a run's compile while it holds
  // the Finish is the run's.

  test('R6-7: within compileQuads a numbered quad compiles its own mesh, for the target in use, and draws nothing', async () => {
    const fr = fakeRenderer();
    const r = fr.renderer;
    const material = new THREE.ShaderMaterial();
    const numbered = vi.fn();
    const quad = new NumberedQuad(material, numbered);
    const mesh = (quad as unknown as { _mesh: unknown })._mesh; // three's FullScreenQuad draws this: a rename fails here
    expect(mesh).toBeInstanceOf(THREE.Mesh);
    const target = new THREE.WebGLRenderTarget(4, 4);
    r.setRenderTarget(target);
    const ready = compileQuads(r, () => quad.render(r));
    expect(fr.draws).toEqual([]);
    expect(numbered).not.toHaveBeenCalled();
    expect(fr.compileAsyncOf).toEqual([mesh]);
    expect((mesh as THREE.Mesh).material).toBe(material);
    expect(fr.compileAsyncs).toEqual([target]);
    await expect(ready).resolves.toBeDefined();
    quad.render(r); // outside it, a draw as ever, numbered
    expect(fr.draws.map((d) => d.scene)).toEqual([mesh]);
    expect(numbered).toHaveBeenCalledOnce();
  });

  test('R6-7: compileSteps is compile\'s work in four steps: the scene, the passes\' programs ahead with none drawn, the warm-up\'s draws, the shadow warm draw', async () => {
    // compile's own work, on a twin, to compare with
    const twin = rig();
    twin.scene.add(caster(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())));
    twin.f.apply(finishPlan(high, high, true));
    twin.f.setSize(1920, 1080);
    twin.r.shadowMap.enabled = true;
    twin.f.compile(noMaterials);
    const twinPasses = twin.fr.draws.filter((d) => materialOf(d) !== undefined).map((d) => d.material!.type + d.material!.uuid.length);

    const { f, fr, r, scene } = rig();
    scene.add(caster(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())));
    f.apply(finishPlan(high, high, true));
    f.setSize(1920, 1080);
    r.shadowMap.enabled = true;
    const plain = vi.fn(() => r.compileAsync(scene, new THREE.PerspectiveCamera()));
    // What each compileAsync was asked for, as it was asked: a quad's mesh takes each pass's material in turn.
    const asked: { material: unknown; into: THREE.WebGLRenderTarget | null }[] = [];
    const compileAsync = r.compileAsync.bind(r);
    r.compileAsync = (o, c) => {
      asked.push({ material: (o as THREE.Mesh).material, into: r.getRenderTarget() });
      return compileAsync(o, c);
    };
    const steps = f.compileSteps(plain);
    expect(steps).toHaveLength(4);
    expect(plain).not.toHaveBeenCalled(); // nothing till a step runs

    await steps[0]();
    expect(plain).toHaveBeenCalledOnce();
    expect(fr.compileAsyncs).toEqual([f.sceneTarget]); // for the scene target, as compile's
    expect(fr.draws).toEqual([]);
    expect(r.getRenderTarget()).toBeNull();
    expect(f.hold().runCompiled).toBe(true);

    const from = asked.length;
    await steps[1]();
    expect(fr.draws).toEqual([]); // the passes' programs compile, and nothing is drawn
    const ahead = asked.slice(from).map((a) => a.material);
    const aheadInto = asked.slice(from).map((a) => a.into);
    expect(ahead.length).toBeGreaterThan(5);
    expect(r.getRenderTarget()).toBeNull();

    await steps[2]();
    // Each draw compiled ahead first drawn once on its own, into a 1 x 1 target of its target's kind (its pipeline, on a
    // cold driver), in the order compiled, a material and kind once; then the warm-up's draws, as compile's.
    const quads = fr.draws.filter((d) => materialOf(d) !== undefined);
    const firsts = new Map<string, { material: unknown; into: THREE.WebGLRenderTarget | null }>();
    for (const a of asked.slice(from)) {
      const t = a.into!;
      const kind = [t.texture.type, t.texture.format, t.samples, t.depthBuffer, t.depthTexture?.type].join();
      firsts.set(`${(a.material as THREE.Material).uuid} ${kind}`, a);
    }
    const alone = quads.slice(0, firsts.size), drawn = quads.slice(firsts.size);
    expect(alone.map((d) => d.material)).toEqual([...firsts.values()].map((a) => a.material));
    alone.forEach((d, i) => {
      const like = [...firsts.values()][i].into!;
      expect([d.target!.width, d.target!.height]).toEqual([1, 1]);
      expect([d.target!.texture.type, d.target!.texture.format, d.target!.samples, d.target!.depthBuffer])
        .toEqual([like.texture.type, like.texture.format, like.samples, like.depthBuffer]);
      expect(d.target).not.toBe(like);
    });
    expect(new Set(alone.map((d) => d.frame)).size).toBe(1); // no frame counted for them
    // the warm-up's draws, each material compiled ahead for the very target it draws into, in the same order
    expect(drawn.map((d) => d.material)).toEqual(ahead);
    expect(drawn.map((d) => d.target)).toEqual(aheadInto);
    expect(drawn.map((d) => d.material!.type + d.material!.uuid.length)).toEqual(twinPasses); // the same as compile's
    expect(drawn.some((d) => d.target === null)).toBe(false); // never the canvas
    expect(f.hold().passesDue).toBe(false);
    expect(fr.draws.some((d) => d.scene === scene)).toBe(false);

    await steps[3]();
    const warm = fr.draws.filter((d) => d.scene === scene);
    expect(warm).toHaveLength(1); // the shadow pass's warm draw, offscreen
    expect([warm[0].target!.width, warm[0].target!.height]).toEqual([1, 1]);
    expect(r.getRenderTarget()).toBeNull();

    // a second round finds the work done: the scene compiles again, and no pass, no warm draw
    const after = fr.draws.length;
    for (const step of f.compileSteps(plain)) await step();
    expect(fr.draws.length).toBe(after);
    expect(plain).toHaveBeenCalledTimes(2);
  });

  test("the passes' first draws, one per idle slice: the third step draws one alone each slice it is given, then the warm-up in one more; the 1 x 1 targets are freed", async () => {
    const { f, fr, r, scene } = rig();
    f.apply(finishPlan(high, high, true));
    f.setSize(1920, 1080);
    r.shadowMap.enabled = true;
    const held = f.lend(scene, new THREE.PerspectiveCamera(), FULL_LIGHT); // as the graphics test draws
    const slices: (() => void)[] = [];
    const slice = (): Promise<void> => new Promise<void>((go) => slices.push(go));
    const steps = f.compileSteps(() => r.compileAsync(scene, new THREE.PerspectiveCamera()), slice);
    // The targets the passes draw into (the Finish's own, its 1 x 1 scratch among them), as compiled for.
    const theirs = new Set<THREE.WebGLRenderTarget | null>();
    const compileAsync = r.compileAsync.bind(r);
    r.compileAsync = (o, c) => (theirs.add(r.getRenderTarget()), compileAsync(o, c));
    await steps[0]();
    await steps[1]();
    const quads = (): number => fr.draws.filter((d) => materialOf(d) !== undefined).length;
    const made: THREE.WebGLRenderTarget[] = [];
    const freed: THREE.WebGLRenderTarget[] = [];
    const own = r.render.bind(r);
    r.render = (o, c) => {
      const t = r.getRenderTarget();
      if (t && !theirs.has(t) && !made.includes(t)) {
        expect([t.width, t.height]).toEqual([1, 1]);
        made.push(t);
        t.addEventListener('dispose', () => freed.push(t));
      }
      own(o, c);
    };
    const done = steps[2]();
    expect(quads()).toBe(1); // the first in the step's own slice
    const counts = [quads()];
    while (slices.length > 0) {
      slices.shift()!();
      await Promise.resolve();
      await Promise.resolve();
      counts.push(quads());
    }
    await done;
    const alone = made.length > 0 ? counts.findIndex((n, i) => i > 0 && n - counts[i - 1] > 1) : -1;
    // One more each slice, until the last slice, which holds the whole warm-up.
    for (let i = 1; i < alone; i++) expect(counts[i] - counts[i - 1], `slice ${i}`).toBe(1);
    expect(alone).toBe(counts.length - 1);
    expect(f.hold().passesDue).toBe(false);
    expect(made.length).toBeGreaterThan(0);
    expect(new Set(freed)).toEqual(new Set(made)); // every 1 x 1 target freed after
    expect(freed).toHaveLength(made.length);
    f.restore(held);
  });

  test("the passes' staged draws stop when the lending ends meanwhile (the test stopped, a run took the Finish): nothing more is drawn, the passes stay due", async () => {
    const { f, fr, r, scene } = rig();
    f.apply(finishPlan(high, high, true));
    f.setSize(1920, 1080);
    const held = f.lend(scene, new THREE.PerspectiveCamera(), FULL_LIGHT);
    const slices: (() => void)[] = [];
    const slice = (): Promise<void> => new Promise<void>((go) => slices.push(go));
    const steps = f.compileSteps(() => r.compileAsync(scene, new THREE.PerspectiveCamera()), slice);
    await steps[0]();
    await steps[1]();
    const done = steps[2]();
    const quads = fr.draws.filter((d) => materialOf(d) !== undefined).length;
    f.restore(held); // the test ends
    slices.shift()!();
    await done;
    expect(fr.draws.filter((d) => materialOf(d) !== undefined).length).toBe(quads);
    expect(slices).toHaveLength(0);
    expect(f.hold().passesDue).toBe(true); // a run's first compile warms them, as ever
  });

  test("the shadow warm step draws a kind of depth program a slice (depthKind), the first in the step's own; with one kind, within the call, as ever", async () => {
    const { f, fr, r, scene } = rig();
    const plain = caster(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
    const crowd = caster(new THREE.InstancedMesh(new THREE.BoxGeometry(), plain.material, 3));
    const other = caster(new THREE.Mesh(new THREE.BoxGeometry(), plain.material));
    scene.add(plain, crowd, other);
    f.apply(finishPlan(low, low, true));
    f.setSize(1920, 1080);
    r.shadowMap.enabled = true;
    const held = f.lend(scene, new THREE.PerspectiveCamera(), FULL_LIGHT);
    const slices: (() => void)[] = [];
    const slice = (): Promise<void> => new Promise<void>((go) => slices.push(go));
    const steps = f.compileSteps(() => r.compileAsync(scene, new THREE.PerspectiveCamera()), slice);
    for (const step of steps.slice(0, -1)) await step();
    const warms = (): number => fr.draws.filter((d) => d.scene === scene).length;
    const done = steps.at(-1)!();
    expect(warms()).toBe(1); // the plain meshes' kind, now
    expect(slices).toHaveLength(1);
    slices.shift()!();
    await done;
    expect(warms()).toBe(2); // the instanced one's, a slice later
    expect(steps.at(-1)!()).toBeUndefined(); // nothing new: no draw, nothing to wait for
    scene.add(caster(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }))));
    expect(f.compileSteps(() => Promise.resolve()).at(-1)!()).toBeUndefined(); // one kind new: drawn within the call
    expect(warms()).toBe(3);
    f.restore(held);
  });

  test("the shadow warm step's later kinds stop when the lending ends meanwhile", async () => {
    const { f, fr, r, scene } = rig();
    scene.add(caster(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())));
    scene.add(caster(new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 2)));
    f.apply(finishPlan(low, low, true));
    r.shadowMap.enabled = true;
    const held = f.lend(scene, new THREE.PerspectiveCamera(), FULL_LIGHT);
    const slices: (() => void)[] = [];
    const steps = f.compileSteps(() => Promise.resolve(), () => new Promise<void>((go) => slices.push(go)));
    const done = steps.at(-1)!();
    f.restore(held);
    slices.shift()!();
    await done;
    expect(fr.draws.filter((d) => d.scene === scene)).toHaveLength(1);
  });

  test('R6-7: on the direct route compileSteps compiles for the canvas, and warms no pass', async () => {
    const { f, fr, r, scene } = rig();
    scene.add(caster(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())));
    f.apply(finishPlan(low, low, true));
    f.setSize(1920, 1080);
    r.shadowMap.enabled = true;
    for (const step of f.compileSteps(() => r.compileAsync(scene, new THREE.PerspectiveCamera()))) await step();
    expect(fr.compileAsyncs).toEqual([null]);
    expect(fr.draws.filter((d) => materialOf(d) !== undefined)).toEqual([]);
    expect(fr.draws.filter((d) => d.scene === scene)).toHaveLength(1); // the shadow warm draw
  });

  test('R6-7: lent, a compile is the run\'s: for its route and its shadows, drawing nothing; the run\'s scene is warmed at restore, never the drawer\'s', async () => {
    for (const [runPlan, drawerPlan] of [[finishPlan(high, high, true), finishPlan(low, low, true)], [finishPlan(low, low, true), finishPlan(high, high, true)]]) {
      const { f, fr, r, scene, light } = rig();
      const camera = new THREE.PerspectiveCamera();
      const mesh = (): THREE.Mesh => caster(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
      scene.add(mesh());
      f.bind(scene, camera, light);
      f.setSize(1920, 1080);
      f.apply(runPlan);
      r.shadowMap.enabled = true;
      f.compile(noMaterials); // the run's first: warmed
      // the test takes it, on its own preset, with the shadows off
      const test = sunIn(new THREE.Scene());
      test.add(mesh());
      const held = f.lend(test, new THREE.PerspectiveCamera(), FULL_LIGHT);
      expect(f.hold().bound!.scene).toBe(test);
      f.apply(drawerPlan);
      f.setSize(640, 360);
      r.shadowMap.enabled = false;
      for (const step of f.compileSteps(noMaterials as () => never)) await step();
      // the people's kit comes into the run meanwhile, and compiles
      scene.add(mesh());
      let release = (): void => {};
      const seen: { into: THREE.WebGLRenderTarget | null; shadows: boolean }[] = [];
      const kit = f.compile(() => {
        seen.push({ into: r.getRenderTarget(), shadows: r.shadowMap.enabled });
        return new Promise<void>((done) => { release = done; });
      });
      expect(seen).toHaveLength(1);
      if (runPlan.route === 'passes') expect(seen[0].into).not.toBeNull(); // the run draws into a target: so is it compiled
      else expect(seen[0].into).toBeNull(); // the run draws on the canvas
      expect(seen[0].shadows).toBe(true); // as the run has them
      expect(r.shadowMap.enabled).toBe(false); // and the test's put back
      expect(r.getRenderTarget()).toBeNull();
      const warms = (s: THREE.Scene): number => fr.draws.filter((d) => d.scene === s).length;
      const testWarms = warms(test);
      release();
      await kit;
      expect(warms(scene)).toBe(1); // not yet: the run is not bound
      expect(warms(test)).toBe(testWarms); // and the test's scene is never warmed for it
      r.shadowMap.enabled = true; // the test puts back the renderer, then the Finish
      f.restore(held);
      await Promise.resolve();
      expect(warms(scene)).toBe(2); // the run's kit, warmed for the run
      expect(warms(test)).toBe(testWarms);
      expect(f.hold().bound!.scene).toBe(scene);
    }
  });

  test('fix round 1, I-1: a run\'s compile in flight when the Finish is lent warms the run\'s scene, once it is the run\'s again; the compile settles only after, the people held through the lend (jtidy)', async () => {
    const kinds = vi.spyOn(MainWarm.prototype, 'kinds').mockReturnValue([]); // the main pass's warm in play: none new
    try { for (const resolves of ['while lent', 'after restore'] as const) {
      const { f, fr, r, scene, light } = rig();
      const camera = new THREE.PerspectiveCamera();
      const mesh = (): THREE.Mesh => caster(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
      scene.add(mesh());
      f.bind(scene, camera, light);
      f.setSize(1920, 1080);
      f.apply(finishPlan(high, high, true));
      r.shadowMap.enabled = true;
      f.compile(noMaterials); // the run's first: warmed within the call
      f.draw(() => {}); // in play from here: Test again is the pause menu's
      const warms = (s: THREE.Object3D): number => fr.draws.filter((d) => d.scene === s).length;
      expect(warms(scene)).toBe(1);
      // The people's kit arrives and compiles; the same moment lets Test again go on, which lends the Finish before
      // compileAsync resolves.
      scene.add(mesh());
      let release = (): void => {};
      const kit = f.compile(() => new Promise<void>((done) => { release = done; }));
      const test = sunIn(new THREE.Scene());
      test.add(mesh());
      const held = f.lend(test, new THREE.PerspectiveCamera(), FULL_LIGHT);
      let settled = false;
      void kit.then(() => (settled = true));
      if (resolves === 'while lent') {
        release();
        await new Promise((go) => setTimeout(go, 0));
        expect(warms(scene), resolves).toBe(1); // not while lent: the test's scene is bound
        expect(settled, resolves).toBe(false); // and the people stay held through the lend
      }
      f.restore(held);
      if (resolves === 'after restore') {
        await Promise.resolve();
        expect(warms(scene), resolves).toBe(1); // not before compileAsync resolves
        release();
      }
      await kit; // once the run's warms are done, after restore
      expect(warms(scene), resolves).toBe(2); // the kit's figures, warmed for the run
      expect(warms(test), resolves).toBe(0); // and never the test's scene for it
    } } finally {
      kinds.mockRestore();
    }
  });

  test('R6-7: a bind ends the lending (isLent): a compile after it is that run\'s own', () => {
    const { f, fr, r, light } = rig();
    f.apply(finishPlan(high, high, true));
    f.setSize(1920, 1080);
    r.shadowMap.enabled = true;
    const held = f.lend(new THREE.Scene(), new THREE.PerspectiveCamera(), FULL_LIGHT);
    expect(f.isLent(held)).toBe(true);
    const next = sunIn(new THREE.Scene());
    next.add(caster(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())));
    f.bind(next, new THREE.PerspectiveCamera(), light);
    expect(f.isLent(held)).toBe(false);
    let into: THREE.WebGLRenderTarget | null = null;
    f.compile(() => {
      into = r.getRenderTarget();
      return new Set<THREE.Material>();
    });
    expect(fr.draws.filter((d) => d.scene === next)).toHaveLength(1); // its first compile, warmed within the call
    expect(into).toBe(f.sceneTarget); // for its own scene target, as compile's
  });

  test('R6-1: restore never calls warmed what is not: passes due when it let go are still due', () => {
    const { f, fr, scene, light } = rig();
    f.bind(scene, new THREE.PerspectiveCamera(), light);
    f.setSize(1920, 1080);
    f.apply(finishPlan(high, high, true));
    f.compile(noMaterials);
    const held = f.hold();
    expect(held.passesDue).toBe(false);
    drawOther(f);
    f.contextRestored(); // the programs went: the next compile must build them again
    f.restore(held);
    expect(f.hold().passesDue).toBe(true);
    expect(passDrawsOf(fr, () => f.compile(noMaterials)).length).toBeGreaterThan(0);
  });
});

describe("jank-yard: the main pass's warm draw ends a run's build", () => {
  const noMaterials = (): Set<THREE.Material> => new Set<THREE.Material>();
  /**
   * A Finish on `plan`, its shadows on, a mesh in its scene (each mesh its own kind: its own material). MainWarm spied:
   * each warm's target and how many meshes the scene held (`warmed`), and the kind it was asked for, '*' for all
   * (`drawnKinds`); it marks what it draws, and `kinds` lists what is not marked, as MainWarm's own do. With
   * opts.perKind it marks them by the kind of target too, as MainWarm's record is kept (switchfix Fix 1).
   */
  function built(plan = finishPlan(high, high, true), opts: { depth?: boolean; perKind?: boolean } = {}) {
    const { f, fr, r, scene, light, clock } = rig();
    const mesh = (): THREE.Mesh => caster(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
    scene.add(mesh());
    f.apply(plan);
    f.setSize(1920, 1080);
    r.shadowMap.enabled = true;
    const warmed: { into: THREE.WebGLRenderTarget | null; meshes: number }[] = [];
    const drawnKinds: string[] = [];
    /** Each warm in order: `depth <kind>` (ShadowWarm, with opts.depth) and `main <kind>`, '*' for all. */
    const log: string[] = [];
    const done = new Set<string>();
    /** What a kind is marked by: itself, or with opts.perKind with the kind of target it is warmed into (the canvas: null). */
    const mark = (into: THREE.WebGLRenderTarget | null, k: string): string => (opts.perKind ? `${into === null ? 'canvas' : targetKind(into)} ${k}` : k);
    const kindsOf = (s: THREE.Scene, into: THREE.WebGLRenderTarget | null): string[] => {
      const out: string[] = [];
      s.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh) return;
        const k = mainKind(o as THREE.Mesh);
        if (!done.has(mark(into, k)) && !out.includes(k)) out.push(k);
      });
      return out;
    };
    const kinds = vi.spyOn(MainWarm.prototype, 'kinds').mockImplementation((_r, s, _c, into) => kindsOf(s, into));
    const spy = vi.spyOn(MainWarm.prototype, 'warm').mockImplementation((_r, s, _c, into, kind) => {
      warmed.push({ into, meshes: s.children.filter((o) => (o as THREE.Mesh).isMesh).length });
      drawnKinds.push(kind ?? '*');
      log.push(`main ${kind ?? '*'}`);
      for (const k of kind === undefined ? kindsOf(s, into) : [kind]) done.add(mark(into, k));
      return true;
    });
    // The shadow warm in play is staged with the main pass's (jtidy item 8): with opts.depth its kinds are ShadowWarm's
    // own, and each warm is logged; without, it has none new in play, so the tests of the main pass's steps count those.
    const realDepth = ShadowWarm.prototype.warm;
    const depthKinds = opts.depth ? null : vi.spyOn(ShadowWarm.prototype, 'kinds').mockReturnValue([]);
    /** Each shadow warm draw's new meshes by name, cast and unculled for it (ShadowWarm unculls only the new). */
    const casts: string[][] = [];
    const depthWarm = vi.spyOn(ShadowWarm.prototype, 'warm').mockImplementation(function (this: ShadowWarm, ...a) {
      const [renderer] = a, render = renderer.render, cast: string[] = [];
      renderer.render = function (this: THREE.WebGLRenderer, s: THREE.Object3D, c: THREE.Camera) {
        s.traverse((o) => void ((o as THREE.Mesh).isMesh && o.castShadow && !o.frustumCulled && cast.push(o.name)));
        return render.call(this, s, c);
      };
      let drew: boolean;
      try {
        drew = realDepth.apply(this, a);
      } finally {
        renderer.render = render;
      }
      if (drew) {
        log.push(`depth ${a[3] ?? '*'}`);
        casts.push(cast);
      }
      return drew;
    });
    const restore = (): void => {
      f.unbind(); // a warm in play under way ends with its run: nothing of this test's draws in the next
      spy.mockRestore();
      kinds.mockRestore();
      depthKinds?.mockRestore();
      depthWarm.mockRestore();
    };
    return { f, fr, r, scene, light, clock, mesh, warmed, drawnKinds, log, casts, spy, restore };
  }
  /** The end of the task: the microtasks queued in it have run. */
  const taskEnds = (): Promise<void> => new Promise((go) => setTimeout(go, 0));
  /**
   * The page's idle slices given by hand (requestIdleCallback stood in): how many are asked for, and the next given, its
   * continuation run; the slice has `left` ms of it left as it is read (timeRemaining), 50 unless said.
   */
  function idleByHand() {
    const asked: IdleRequestCallback[] = [];
    vi.stubGlobal('requestIdleCallback', (cb: IdleRequestCallback) => asked.push(cb));
    return {
      asked: (): number => asked.length,
      idle: async (left: () => number = () => 50): Promise<void> => {
        asked.shift()?.({ didTimeout: false, timeRemaining: left });
        await taskEnds();
      },
      restore: (): void => void vi.unstubAllGlobals(),
    };
  }

  test('a compile before the run\'s first draw asks for it at the end of the build\'s task, never within the call: for the scene target on the passes route, the canvas on the direct; what the build adds after its compile is in it', async () => {
    for (const plan of [finishPlan(high, high, true), finishPlan(low, low, true)]) {
      const { f, scene, mesh, warmed, spy, restore } = built(plan);
      try {
        f.compile(() => Promise.resolve()); // Game's compileAll, early in its constructor
        expect(warmed).toEqual([]);
        scene.add(mesh(), mesh()); // the systems built after it (the goats, the board), in the same task
        await taskEnds();
        expect(warmed).toEqual([{ into: plan.route === 'passes' ? f.sceneTarget : null, meshes: 3 }]);
        if (plan.route === 'passes') expect(f.sceneTarget).not.toBeNull();
      } finally {
        restore();
      }
    }
  });

  test("on the passes route the build's warm draws the output pass once to the canvas, scissored to one pixel, so its canvas pipeline is built in the build, not at the first frame; the scissor, its test, the viewport and the target put back, even on a throw; the direct route draws none (jtidy review 1, Important 3)", async () => {
    const onCanvas = (fr: ReturnType<typeof fakeRenderer>) => fr.draws.map((d, i) => ({ d, i })).filter(({ d }) => d.target === null && d.material?.name === 'OutputShader');
    for (const plan of [finishPlan(high, high, true), finishPlan(low, low, true)]) {
      const { f, fr, r, restore } = built(plan);
      try {
        r.setScissor(5, 6, 7, 8);
        r.setViewport(1, 2, 3, 4);
        const before = fr.view();
        f.compile(() => Promise.resolve());
        expect(onCanvas(fr)).toEqual([]); // nothing on the canvas within the call: compile's warm-up is the scratch's
        await taskEnds();
        const drawn = onCanvas(fr);
        if (plan.route === 'direct') {
          expect(drawn).toEqual([]);
          continue;
        }
        expect(drawn).toHaveLength(1);
        expect(fr.scissors[drawn[0].i]).toEqual([0, 0, 1, 1]); // one pixel, which the first frame draws over
        expect(fr.view()).toEqual(before);
        expect(r.getRenderTarget()).toBeNull();
        let frame: number[] = [];
        f.draw(() => {});
        frame = onCanvas(fr).map(({ i }) => i).filter((i) => i > drawn[0].i);
        expect(frame).toHaveLength(1); // the frame's own output draw, the whole canvas
        expect(fr.scissors[frame[0]]).toBeNull();
      } finally {
        restore();
      }
    }
    const { f, fr, r, restore } = built();
    const broken = vi.spyOn(OutputPass.prototype, 'render');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      r.setScissor(5, 6, 7, 8);
      r.setViewport(1, 2, 3, 4);
      const before = fr.view();
      f.compile(() => Promise.resolve()); // its warm-up draws the output pass into the scratch: before the throw is armed
      broken.mockImplementationOnce(() => {
        throw new TypeError('the context was lost');
      });
      await taskEnds();
      expect(broken).toHaveBeenCalledTimes(2);
      expect(warn).toHaveBeenCalledOnce();
      expect(fr.view()).toEqual(before);
      expect(r.getRenderTarget()).toBeNull();
    } finally {
      broken.mockRestore();
      warn.mockRestore();
      restore();
    }
  });

  test('a later compile before the first draw (the people\'s kit, in a microtask of the build\'s task) warms again at its end, its shadow warm too, without waiting on its promise; once the run has drawn, a compile asks for no build\'s warm (its own warms wait on its promise, then are staged: jtidy, below)', async () => {
    const hand = idleByHand();
    const { f, fr, scene, mesh, warmed, restore } = built(finishPlan(high, high, true), { depth: true });
    try {
      const warms = (): number => fr.draws.filter((d) => d.scene === scene).length;
      f.compile(() => Promise.resolve());
      await taskEnds();
      expect([warmed.length, warms()]).toEqual([1, 1]); // the first compile's shadow warm, within its call
      scene.add(mesh());
      void f.compile(() => new Promise<void>(() => {})); // a compileAsync still building when the task ends
      await taskEnds();
      expect([warmed.length, warms()]).toEqual([2, 2]); // both warms, in the build
      f.draw(() => {}); // the run's first frame: play
      scene.add(mesh());
      f.compile(() => Promise.resolve());
      expect(warmed).toHaveLength(2); // no build's warm asked
      await taskEnds();
      expect([warms(), warmed.length]).toEqual([2, 2]); // resolved: in play its warms are staged (jtidy item 8)
      await hand.idle();
      expect([warms(), warmed.length]).toEqual([3, 2]); // the shadow warm first, in an idle slice of its own
      await hand.idle();
      expect([warms(), warmed.length]).toEqual([3, 3]); // and the main pass's after it, in the next (jtidy)
    } finally {
      restore();
      hand.restore();
    }
  });

  test("the people's kit landing in play (C8): its main warm a kind an idle slice, the first in a slice of its own, into the twin, after its shadow warm (a slice of its own too: item 8); no kind drawn twice; the compile's promise (the people's hold) settles only once the last kind is warm (jtidy)", async () => {
    const hand = idleByHand();
    const { f, fr, scene, mesh, warmed, drawnKinds, spy, restore } = built(finishPlan(high, high, true), { depth: true });
    try {
      f.compile(() => Promise.resolve()); // the build's
      await taskEnds();
      expect(drawnKinds).toEqual(['*']); // its warm draws every kind at once, before the first frame
      f.draw(() => {}); // the run's first frame: play
      const kit = [mesh(), mesh(), mesh()]; // the kit's figures, three kinds, in a task of play
      scene.add(...kit);
      let linked!: () => void;
      let heard = false;
      void (f.compile(() => new Promise<void>((go) => (linked = go))) as Promise<void>).then(() => (heard = true));
      await taskEnds();
      expect([drawnKinds.length, hand.asked()]).toEqual([1, 0]); // nothing while its programs link
      const shadows = fr.draws.filter((d) => d.scene === scene).length;
      linked();
      await taskEnds();
      expect(fr.draws.filter((d) => d.scene === scene).length).toBe(shadows); // in play its shadow warm is a step (item 8)
      expect([drawnKinds.length, heard, hand.asked()]).toEqual([1, false, 1]); // each waits for an idle slice
      f.draw(() => {});
      await hand.idle();
      expect(fr.draws.filter((d) => d.scene === scene).length).toBe(shadows + 1); // the kit's one depth kind (three plain meshes)
      expect([drawnKinds.length, heard, hand.asked()]).toEqual([1, false, 1]); // alone in its slice
      for (let i = 0; i < kit.length; i++) {
        f.draw(() => {}); // a frame between: no kind drawn in it on the passes route
        expect([drawnKinds.length, heard]).toEqual([1 + i, false]);
        await hand.idle();
        expect(drawnKinds).toHaveLength(2 + i); // one kind a slice
        expect(warmed.at(-1)!.into).toBe(f.sceneTarget);
      }
      expect(drawnKinds.slice(1)).toEqual(kit.map(mainKind)); // each once, in the scene's order
      expect(heard).toBe(true); // once the last is warm
      expect(hand.asked()).toBe(0);
      f.draw(() => {});
      expect([hand.asked(), spy.mock.calls.length]).toEqual([0, 4]);
    } finally {
      restore();
      hand.restore();
    }
  });

  /** The kit's figures in small: a skinned body, an instanced crowd and a plain prop, each its own depth kind and main kind. */
  function kitOf(): THREE.Mesh[] {
    const box = new THREE.BoxGeometry();
    const body = new THREE.SkinnedMesh(box, new THREE.MeshStandardMaterial());
    body.bind(new THREE.Skeleton([new THREE.Bone()]));
    const crowd = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial(), 4);
    const prop = new THREE.Mesh(box, new THREE.MeshStandardMaterial());
    for (const m of [body, crowd, prop]) m.castShadow = true;
    return [body, crowd, prop];
  }

  test("item 8: in play the shadow warm is staged too: a depth kind a step, before the main pass's kinds, a step an idle slice on the passes route; nothing in the compile's own task; none drawn twice; the compile's promise settles after the last of both (jtidy)", async () => {
    const hand = idleByHand();
    const { f, fr, scene, log, restore } = built(finishPlan(high, high, true), { depth: true });
    try {
      f.compile(() => Promise.resolve()); // the build's: its shadow warm within the call, all of it
      await taskEnds();
      expect(log).toEqual(['depth *', 'main *']);
      f.draw(() => {});
      const kit = kitOf();
      scene.add(...kit);
      let heard = false;
      void (f.compile(() => Promise.resolve()) as Promise<void>).then(() => (heard = true));
      const shadows = fr.draws.filter((d) => d.scene === scene).length;
      await taskEnds();
      expect(fr.draws.filter((d) => d.scene === scene).length).toBe(shadows); // no shadow warm in the compile's task
      expect([log.length, hand.asked()]).toEqual([2, 1]);
      for (let i = 0; i < 6; i++) {
        f.draw(() => {}); // frames between draw no kind on the passes route
        expect([log.length, heard]).toEqual([2 + i, false]);
        await hand.idle();
        expect(log).toHaveLength(3 + i); // one kind a slice, depth or main
      }
      const steps = log.slice(2);
      expect(steps.slice(0, 3).every((e) => e.startsWith('depth ') && e !== 'depth *')).toBe(true); // the depth kinds first
      expect(steps.slice(3)).toEqual(kit.map((m) => `main ${mainKind(m)}`));
      expect(new Set(steps).size).toBe(6); // none twice
      expect(fr.draws.filter((d) => d.scene === scene).length).toBe(shadows + 3); // a shadow warm draw each, offscreen
      expect(heard).toBe(true);
      expect(hand.asked()).toBe(0);
    } finally {
      restore();
      hand.restore();
    }
  });

  test("item 8: on the direct route a depth kind or a main kind a frame, at the frame's start; between frames none: the one idle slice kept asked while the compile waits (compilehole) takes nothing in play; with the shadows off, the main pass's alone; the promise settles after the last (jtidy)", async () => {
    for (const shadows of [true, false]) {
      const hand = idleByHand();
      const { f, r, scene, log, restore } = built(finishPlan(low, low, true), { depth: true });
      try {
        r.shadowMap.enabled = shadows;
        f.compile(() => Promise.resolve());
        await taskEnds();
        f.draw(() => {});
        const kit = kitOf();
        scene.add(...kit);
        let heard = false;
        void (f.compile(() => Promise.resolve()) as Promise<void>).then(() => (heard = true));
        await taskEnds();
        const before = log.length;
        expect(hand.asked()).toBe(1); // its watch: should the frames stop, a slice out of play lets the compile go
        await hand.idle();
        expect([log.length, hand.asked()]).toEqual([before, 1]); // in play it draws nothing, and asks again
        const steps = shadows ? 6 : 3;
        for (let i = 0; i < steps; i++) {
          const atDraw: number[] = [];
          f.draw(() => void atDraw.push(log.length));
          expect(atDraw, `shadows ${shadows}`).toEqual([before + 1 + i]); // before the frame's own draw
          await taskEnds();
          expect(heard).toBe(i === steps - 1);
        }
        expect(log.slice(before).filter((e) => e.startsWith('depth ')).length).toBe(shadows ? 3 : 0);
        f.draw(() => {});
        expect(log).toHaveLength(before + steps);
      } finally {
        restore();
        hand.restore();
      }
    }
  });

  /**
   * A person of the people's in small: skinned, with a body depth of their own, casting nothing this frame (nobody near),
   * and cast in turn by the people's own rule, which lets them cast on High alone (render/people: castsInTurn).
   */
  function personFor(tier: () => string, name: string): THREE.SkinnedMesh {
    const body = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    body.bind(new THREE.Skeleton([new THREE.Bone()]));
    body.name = name;
    body.customDepthMaterial = new THREE.MeshDepthMaterial();
    castsInTurn(body, () => tier() === 'high');
    return body;
  }
  const plans = { low: finishPlan(low, low, true), medium: finishPlan(medium, medium, true), high: finishPlan(high, high, true) };
  /** A frame of `f`: the scene target before it, the target its scene draw went into, and the scene target after it. */
  type Framed = { before: THREE.WebGLRenderTarget | null; into: THREE.WebGLRenderTarget | null | undefined; after: THREE.WebGLRenderTarget | null };
  const frameOf = (f: Finish, r: THREE.WebGLRenderer): Framed => {
    const before = f.sceneTarget;
    let into: THREE.WebGLRenderTarget | null | undefined;
    f.draw(() => (into = r.getRenderTarget()));
    return { before, into, after: f.sceneTarget };
  };
  /** The first mesh `scene` was built with (built's own): neither a person nor a kit's. */
  const ownMesh = (scene: THREE.Scene): THREE.Mesh => scene.children.find((o) => (o as THREE.Mesh).isMesh) as THREE.Mesh;
  /** The scene target a swap waits on (switchfix Fix 2), or null: the Finish's own, read for the tests' sake. */
  const nextOf = (f: Finish): THREE.WebGLRenderTarget | null => (f as unknown as { next?: THREE.WebGLRenderTarget | null }).next ?? null;
  /** `v` with `key` one level down, as keep-smooth steps it (smooth.ts lowered: shadows stop at low), or undefined. */
  const stepDown = (v: GraphicsValues, key: SettingKey): GraphicsValues | undefined => {
    const levels = levelsOf(key) as readonly unknown[] | undefined;
    const i = levels?.indexOf(v[key]) ?? -1;
    return levels !== undefined && i > (key === 'shadows' ? 1 : 0) ? ({ ...v, [key]: levels[i - 1] } as GraphicsValues) : undefined;
  };

  test("item 9 (a, b): no depth program for a caster the tier never draws: on Low and Medium no person is cast in any warm draw, at the build or as a late kit lands in play; on High each is (jtidy)", async () => {
    for (const tier of ['low', 'medium', 'high'] as const) {
      const hand = idleByHand();
      const { f, scene, casts, restore } = built(plans[tier], { depth: true });
      try {
        scene.add(personFor(() => tier, 'atBuild'));
        f.compile(() => Promise.resolve()); // the build's: its warms at the end of its task
        await taskEnds();
        f.draw(() => {});
        scene.add(personFor(() => tier, 'late')); // the kit landing in play
        const done = f.compile(() => Promise.resolve()) as Promise<void>;
        for (let i = 0; i < 4; i++) {
          f.draw(() => {}); // the direct route's steps
          await hand.idle(); // the passes route's
        }
        await done;
        const people = casts.flat().filter((n) => n === 'atBuild' || n === 'late');
        expect(people, tier).toEqual(tier === 'high' ? ['atBuild', 'late'] : []);
        expect(casts.length, tier).toBeGreaterThan(0); // the build's own casters were warmed, on every tier
      } finally {
        restore();
        hand.restore();
      }
    }
  });

  test("item 9 (c): a switch from Low to High lets the people cast: the compile that follows it warms their depth kinds in its staged steps, one a slice, and its promise settles after the last (jtidy)", async () => {
    const hand = idleByHand();
    let tier = 'low';
    const { f, scene, log, casts, restore } = built(plans.low, { depth: true });
    try {
      const rook = personFor(() => tier, 'rook'), mara = personFor(() => tier, 'mara');
      scene.add(rook, mara);
      f.compile(() => Promise.resolve());
      await taskEnds();
      f.draw(() => {});
      expect(casts.flat()).toEqual(['']); // Low: the build's caster alone, no person
      tier = 'high'; // the menu's change, told before the compile it asks for
      f.apply(plans.high); // and the passes route with it
      let heard = false;
      void (f.compile(() => Promise.resolve()) as Promise<void>).then(() => (heard = true));
      await taskEnds();
      const from = log.length;
      expect([hand.asked(), heard]).toEqual([1, false]);
      await hand.idle();
      expect([log.slice(from), heard]).toEqual([[`depth ${depthKind(rook)}`], false]); // each person's body depth its own kind
      await hand.idle();
      expect([log.slice(from), heard]).toEqual([[`depth ${depthKind(rook)}`, `depth ${depthKind(mara)}`], false]);
      // Then the passes' warm-up, made at the switch, staged a slice at a time (switchfix Fix 3): the promise after it.
      for (let i = 0; i < 40 && !heard; i++) await hand.idle();
      expect([log.slice(from), heard, f.hold().passesDue]).toEqual([[`depth ${depthKind(rook)}`, `depth ${depthKind(mara)}`], true, false]);
      expect(casts.slice(-2)).toEqual([['rook'], ['mara']]);
      expect([rook.castShadow, mara.castShadow]).toEqual([false, false]); // put back: the people's own
    } finally {
      restore();
      hand.restore();
    }
  });

  test("item 9 (d): a switch from High to Low warms nothing new: the people's depth kinds were warmed on High, and on Low they may not cast; the compile's promise settles at its first step, once the swap to the direct route it waits on has come in the slice after it (switchfix Fix 2) (jtidy)", async () => {
    const hand = idleByHand();
    let tier = 'high';
    const { f, scene, log, restore } = built(plans.high, { depth: true });
    try {
      scene.add(personFor(() => tier, 'rook'));
      f.compile(() => Promise.resolve());
      await taskEnds();
      f.draw(() => {});
      const from = log.length;
      tier = 'low';
      f.apply(plans.low); // the direct route
      let heard = false;
      void (f.compile(() => Promise.resolve()) as Promise<void>).then(() => (heard = true));
      await taskEnds();
      f.draw(() => {}); // the direct route's first step: nothing new of either kind
      await taskEnds();
      expect([log.slice(from), heard, hand.asked()]).toEqual([[], false, 1]); // a slice for the swap, never a frame
      await hand.idle();
      expect([log.slice(from), heard, hand.asked(), f.sceneTarget]).toEqual([[], true, 0, null]);
      scene.add(personFor(() => tier, 'late')); // and one landing on Low: nothing to warm either
      void f.compile(() => Promise.resolve());
      await taskEnds();
      f.draw(() => {});
      expect(log.slice(from).filter((e) => e.startsWith('depth '))).toEqual([]);
    } finally {
      restore();
      hand.restore();
    }
  });

  test("fix round 2 (Important 1): a graphics change in play that no compile follows (Medium to High: the shadows on and the passes route on both) starts the warm in play: nothing within the call, then the people's body depths a kind an idle slice, then each main kind for High's 4-sample target (switchfix Fix 2), frames between drawing none, and what it returns settles after the last (jtidy)", async () => {
    const hand = idleByHand();
    let tier = 'medium';
    const { f, scene, log, casts, warmed, restore } = built(plans.medium, { depth: true, perKind: true });
    try {
      const rook = personFor(() => tier, 'rook'), mara = personFor(() => tier, 'mara');
      scene.add(rook, mara);
      f.compile(() => Promise.resolve()); // the build's: Medium warms no person (item 9)
      await taskEnds();
      f.draw(() => {});
      const from = log.length;
      tier = 'high'; // the scene kit tells its aware things first: the people hear High
      expect(f.apply(plans.high)).toBe(false); // the same route: no recompile asked
      let heard = false;
      void f.warmAfterChange()!.then(() => (heard = true));
      expect(log.slice(from)).toEqual([]); // none within the call
      await taskEnds();
      expect([hand.asked(), heard]).toEqual([1, false]);
      await hand.idle();
      expect(log.slice(from)).toEqual([`depth ${depthKind(rook)}`]);
      f.draw(() => {}); // a frame between draws no kind on the passes route
      expect(log.slice(from)).toHaveLength(1);
      await hand.idle();
      expect([log.slice(from), heard]).toEqual([[`depth ${depthKind(rook)}`, `depth ${depthKind(mara)}`], false]);
      expect(casts.slice(-2)).toEqual([['rook'], ['mara']]);
      // Then each main kind, new for the 4-sample target (switchfix Fix 1), a kind an idle slice; the frames between
      // draw into the 1-sample target still, and draw no kind (switchfix Fix 2).
      const mains = [ownMesh(scene), rook, mara].map((m) => `main ${mainKind(m)}`);
      for (let i = 0; i < mains.length; i++) {
        f.draw(() => {});
        expect([log.slice(from).length, f.sceneTarget!.samples, heard]).toEqual([2 + i, 0, false]);
        await hand.idle();
      }
      expect([log.slice(from).slice(2), warmed.slice(-3).map((x) => x.into!.samples)]).toEqual([mains, [4, 4, 4]]);
      expect([f.sceneTarget!.samples, heard]).toEqual([4, true]);
      expect(hand.asked()).toBe(0);
    } finally {
      restore();
      hand.restore();
    }
  });

  test("fix round 2 (Important 1): on a device that draws every preset direct (no half-float targets), Low to High starts it too, a kind at each frame's start before the frame's own draw, no idle slice asked (jtidy)", async () => {
    const hand = idleByHand();
    let tier = 'low';
    const { f, scene, log, restore } = built(finishPlan(low, low, false), { depth: true });
    try {
      const rook = personFor(() => tier, 'rook'), mara = personFor(() => tier, 'mara');
      scene.add(rook, mara);
      f.compile(() => Promise.resolve());
      await taskEnds();
      f.draw(() => {});
      const from = log.length;
      tier = 'high';
      expect(f.apply(finishPlan(high, high, false))).toBe(false); // direct on both
      let heard = false;
      void f.warmAfterChange()!.then(() => (heard = true));
      await taskEnds();
      expect([log.slice(from), hand.asked()]).toEqual([[], 0]);
      for (const [i, person] of [rook, mara].entries()) {
        const atDraw: string[][] = [];
        f.draw(() => void atDraw.push(log.slice(from)));
        expect(atDraw[0].at(-1)).toBe(`depth ${depthKind(person)}`); // before the frame's own draw
        expect(atDraw[0]).toHaveLength(i + 1);
        await taskEnds();
      }
      expect([heard, hand.asked()]).toEqual([true, 0]);
    } finally {
      restore();
      hand.restore();
    }
  });

  test("fix round 2 (Important 1): a change with no kind new (a same-tier change: Texture quality, say) starts nothing: no warm draw, no idle slice asked, nothing returned; nor before the run's first frame (the build's warms draw it), nor while the Finish is lent (jtidy)", async () => {
    const hand = idleByHand();
    const { f, fr, scene, log, restore } = built(plans.high, { depth: true });
    try {
      scene.add(personFor(() => 'high', 'rook'));
      expect(f.warmAfterChange()).toBeUndefined(); // before the first frame, though all is new
      f.compile(() => Promise.resolve());
      await taskEnds();
      /** A frame's draws: the scene's and the passes'. */
      const frameDraws = (): number => {
        const n = fr.draws.length;
        f.draw(() => {});
        return fr.draws.length - n;
      };
      const steady = frameDraws();
      const from = log.length;
      expect(f.warmAfterChange()).toBeUndefined(); // the build warmed every kind: none is new
      await taskEnds();
      expect([log.slice(from), hand.asked(), frameDraws()]).toEqual([[], 0, steady]); // the frame's own draws alone
      const other = sunIn(new THREE.Scene());
      other.add(caster(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())));
      const held = f.lend(other, new THREE.PerspectiveCamera(), FULL_LIGHT); // the graphics test draws its own scene
      f.draw(() => {});
      expect(f.warmAfterChange()).toBeUndefined(); // the drawer's scene is not the run's to warm
      await taskEnds();
      expect([log.slice(from), hand.asked()]).toEqual([[], 0]);
      f.restore(held);
    } finally {
      restore();
      hand.restore();
    }
  });

  /**
   * A run built and drawn once, on `plan`, with Rook cast in turn (on Medium, so his depth is not warmed at the build),
   * then the late kit's figures added (kitOf: three depth kinds and three main kinds, all new): the moment a compile of
   * the kit in play begins. `toHigh` is the switch to High, told: Rook's depth is new then too.
   */
  async function kitInPlay(plan: FinishPlan) {
    let tier = 'medium';
    const run = built(plan, { depth: true });
    const rook = personFor(() => tier, 'rook');
    run.scene.add(rook);
    run.f.compile(() => Promise.resolve());
    await taskEnds();
    run.f.draw(() => {});
    const kit = kitOf();
    run.scene.add(...kit);
    /** A compile of compileAsync's kind: in flight until `link` (or `fail`) is called. */
    const inFlight = () => {
      let link!: () => void, fail!: (e: Error) => void;
      const p = new Promise<void>((go, no) => ((link = go), (fail = no)));
      return { p, link: () => link(), fail: (e: Error) => fail(e) };
    };
    const from = run.log.length;
    const steps = (): string[] => run.log.slice(from);
    const mains = (): string[] => steps().filter((e) => e.startsWith('main '));
    const depths = (): string[] => steps().filter((e) => e.startsWith('depth '));
    return { ...run, rook, kit, inFlight, steps, mains, depths, toHigh: () => (tier = 'high') };
  }

  test("item 10 (m): a real change while a compile in play is in flight: its depth kinds warm at once, a kind a slice, but no main kind is drawn while the compile's programs may still be compiling; once it settles the main kinds go on, a kind a slice, and the compile's promise settles after the last (jtidy)", async () => {
    const hand = idleByHand();
    const run = await kitInPlay(plans.high);
    try {
      const kitCompile = run.inFlight();
      let heard = false;
      void (run.f.compile(() => kitCompile.p) as Promise<void>).then(() => (heard = true)); // the people's kit, in flight
      run.toHigh(); // keep-smooth's undo back up, say, told the people first
      expect(run.f.warmAfterChange()).toBeInstanceOf(Promise); // the kit's main kinds are new, and Rook's depth
      for (let i = 0; i < 6; i++) {
        run.f.draw(() => {});
        await hand.idle();
      }
      expect(run.depths()).toEqual([run.rook, ...run.kit].map((m) => `depth ${depthKind(m)}`)); // the async compile builds none
      expect(run.mains()).toEqual([]); // and no main kind while the compile is in flight
      expect(hand.asked()).toBe(0); // and it waits asking for no slice
      run.f.draw(() => {});
      expect(hand.asked()).toBe(0); // nor at a frame
      kitCompile.link();
      await taskEnds();
      expect(hand.asked()).toBe(1);
      const kinds = run.kit.map(mainKind);
      for (let i = 0; i < kinds.length; i++) {
        expect(heard).toBe(false);
        await hand.idle();
        expect(run.mains()).toHaveLength(i + 1); // a kind a slice
      }
      expect(new Set(run.mains())).toEqual(new Set(kinds.map((k) => `main ${k}`)));
      expect([heard, hand.asked()]).toEqual([true, 0]);
    } finally {
      run.restore();
      hand.restore();
    }
  });

  test("item 10 (m), direct route (Low): while the compile is in flight a frame's start draws no main kind and goes through no kind at all (nothing made a frame); once it settles, a main kind at each frame's start (jtidy)", async () => {
    const hand = idleByHand();
    const run = await kitInPlay(finishPlan(low, low, false));
    const depthKinds = vi.spyOn(ShadowWarm.prototype, 'kinds');
    try {
      const kitCompile = run.inFlight();
      void run.f.compile(() => kitCompile.p);
      run.toHigh();
      void run.f.warmAfterChange();
      for (let i = 0; i < 5; i++) run.f.draw(() => {}); // the four depth kinds, then the step that finds the compile in flight
      expect(run.depths()).toHaveLength(4);
      expect(run.mains()).toEqual([]);
      const mainKinds = vi.mocked(MainWarm.prototype.kinds);
      const traversals = (): number[] => [depthKinds.mock.calls.length, mainKinds.mock.calls.length];
      const before = traversals();
      for (let i = 0; i < 5; i++) run.f.draw(() => {});
      expect(traversals()).toEqual(before); // the frames meanwhile go through no kind
      expect([run.mains(), hand.asked()]).toEqual([[], 0]);
      kitCompile.link();
      await taskEnds();
      for (let i = 0; i < 3; i++) {
        const atDraw: number[] = [];
        run.f.draw(() => void atDraw.push(run.mains().length));
        expect(atDraw).toEqual([i + 1]); // before the frame's own draw
      }
    } finally {
      depthKinds.mockRestore();
      run.restore();
      hand.restore();
    }
  });

  test("item 10 (n): a compile that rejects lets the main kinds go on as one that resolves does; its own promise still rejects as compileAsync's (jtidy)", async () => {
    const hand = idleByHand();
    const run = await kitInPlay(plans.high);
    try {
      const kitCompile = run.inFlight();
      const compiled = run.f.compile(() => kitCompile.p) as Promise<void>;
      let rejected: unknown = null;
      compiled.catch((e: unknown) => (rejected = e));
      run.toHigh();
      let done = false;
      void run.f.warmAfterChange()!.then(() => (done = true));
      for (let i = 0; i < 6; i++) await hand.idle();
      expect([run.mains(), hand.asked()]).toEqual([[], 0]);
      const lost = new Error('the context was lost mid-compile');
      kitCompile.fail(lost);
      await taskEnds();
      expect(rejected).toBe(lost);
      for (let i = 0; i < 3; i++) await hand.idle();
      expect(run.mains()).toHaveLength(3);
      expect([done, hand.asked()]).toEqual([true, 0]);
    } finally {
      run.restore();
      hand.restore();
    }
  });

  test("item 10 (o): two compiles in flight overlapping: the main kinds wait for both, the first settling releases nothing (jtidy)", async () => {
    const hand = idleByHand();
    const run = await kitInPlay(plans.high);
    try {
      const first = run.inFlight(), second = run.inFlight();
      void run.f.compile(() => first.p);
      void run.f.compile(() => second.p);
      run.toHigh();
      void run.f.warmAfterChange();
      for (let i = 0; i < 6; i++) await hand.idle();
      expect(run.mains()).toEqual([]);
      first.link();
      await taskEnds();
      for (let i = 0; i < 4; i++) {
        run.f.draw(() => {});
        await hand.idle();
      }
      expect(run.mains()).toEqual([]); // the second still in flight
      second.link();
      await taskEnds();
      for (let i = 0; i < 3; i++) await hand.idle();
      expect(run.mains()).toHaveLength(3);
      expect(hand.asked()).toBe(0);
    } finally {
      run.restore();
      hand.restore();
    }
  });

  test("item 10: with no main kind new a compile in flight holds nothing: the warm a change starts ends after its depth kinds (jtidy)", async () => {
    const hand = idleByHand();
    const run = await kitInPlay(plans.high);
    try {
      run.f.compile(() => Promise.resolve()); // the kit's compile, done
      await taskEnds();
      for (let i = 0; i < 8; i++) await hand.idle();
      const before = run.steps().length;
      const other = run.inFlight();
      void run.f.compile(() => other.p); // another in flight, for nothing new
      run.toHigh(); // Rook's depth alone is new now
      let done = false;
      void run.f.warmAfterChange()!.then(() => (done = true));
      await hand.idle();
      expect(run.steps().slice(before)).toEqual([`depth ${depthKind(run.rook)}`]);
      await taskEnds();
      expect([done, hand.asked()]).toEqual([true, 0]);
      other.link();
    } finally {
      run.restore();
      hand.restore();
    }
  });

  test("on the direct route a kind a frame, at the frame's start before its own draw, into the canvas; between frames none, and the slice kept asked while the compile waits (compilehole) draws none in play; the compile's promise settles after the last (jtidy)", async () => {
    const hand = idleByHand();
    const { f, scene, mesh, warmed, drawnKinds, restore } = built(finishPlan(low, low, true));
    try {
      f.compile(() => Promise.resolve());
      await taskEnds();
      f.draw(() => {});
      const kit = [mesh(), mesh()];
      scene.add(...kit);
      let heard = false;
      void (f.compile(() => Promise.resolve()) as Promise<void>).then(() => (heard = true));
      await taskEnds();
      expect([drawnKinds.length, hand.asked()]).toEqual([1, 1]); // a frame the frame-rate limit skips would show its pixel alone
      await hand.idle(); // the watch's slice, in play: no main kind outside a frame
      expect([drawnKinds.length, hand.asked()]).toEqual([1, 1]);
      const atDraw: number[] = [];
      f.draw(() => void atDraw.push(drawnKinds.length));
      expect(atDraw).toEqual([2]); // before the frame's own draw, which draws the canvas whole
      expect(warmed.at(-1)!.into).toBeNull();
      await taskEnds();
      expect(heard).toBe(false);
      f.draw(() => void atDraw.push(drawnKinds.length));
      expect(atDraw).toEqual([2, 3]);
      await taskEnds();
      expect(heard).toBe(true);
      f.draw(() => {});
      expect(drawnKinds.slice(1)).toEqual(kit.map(mainKind));
    } finally {
      restore();
      hand.restore();
    }
  });

  test("a second compile in play joins the warm under way: no kind drawn twice, one new since drawn too, the promises of both settled after the last; one with nothing new settles at its first step, drawing nothing (jtidy)", async () => {
    const hand = idleByHand();
    const { f, scene, mesh, drawnKinds, restore } = built();
    try {
      f.compile(() => Promise.resolve());
      await taskEnds();
      f.draw(() => {});
      const [a, b, c] = [mesh(), mesh(), mesh()];
      scene.add(a, b);
      const heard: string[] = [];
      void (f.compile(() => Promise.resolve()) as Promise<void>).then(() => heard.push('first'));
      await taskEnds();
      await hand.idle();
      expect(drawnKinds.slice(1)).toEqual([mainKind(a)]);
      scene.add(c); // more of the kit, or a menu's change
      void (f.compile(() => Promise.resolve()) as Promise<void>).then(() => heard.push('second'));
      await taskEnds();
      expect(hand.asked()).toBe(1); // the one slice the warm under way asked for
      await hand.idle();
      await hand.idle();
      expect(drawnKinds.slice(1)).toEqual([a, b, c].map(mainKind));
      expect(heard).toEqual(['first', 'second']);
      void (f.compile(() => Promise.resolve()) as Promise<void>).then(() => heard.push('nothing new'));
      await taskEnds();
      expect(heard).toHaveLength(2);
      await hand.idle();
      expect(heard).toEqual(['first', 'second', 'nothing new']);
      expect(drawnKinds).toHaveLength(4);
    } finally {
      restore();
      hand.restore();
    }
  });

  test("the warm in play waits while the Finish is lent, and the run's first frame after restore takes it on; a compile of the run's while lent settles only once the run's warm after restore is done; a run ended or another bound drops it, settling its promise; the plain fallback's set comes back as it is (jtidy)", async () => {
    const hand = idleByHand();
    const { f, scene, light, mesh, drawnKinds, restore } = built();
    try {
      f.compile(noMaterials);
      await taskEnds();
      f.draw(() => {});
      const materials = new Set<THREE.Material>();
      scene.add(mesh(), mesh());
      expect(f.compile(() => materials)).toBe(materials); // compileAgain, after a compileAsync that rejected
      expect(hand.asked()).toBe(1);
      const held = f.lend(new THREE.Scene(), new THREE.PerspectiveCamera(), light); // the graphics test takes it
      await hand.idle(); // a slice while lent: nothing of the run's
      f.draw(() => {}); // the drawer's frame
      expect(drawnKinds).toHaveLength(1);
      scene.add(mesh()); // the kit lands meanwhile
      let kitHeard = false;
      void (f.compile(() => Promise.resolve()) as Promise<void>).then(() => (kitHeard = true));
      await taskEnds();
      await hand.idle();
      expect([drawnKinds.length, kitHeard]).toEqual([1, false]); // held through the lend
      f.restore(held);
      await taskEnds();
      // The passes are due again (the drawer warmed none, R6-1), so their staged warm-up comes first (switchfix Fix 3).
      for (let i = 0; i < 40 && hand.asked() > 0; i++) await hand.idle();
      expect(drawnKinds).toHaveLength(4); // the run's three, a slice each, after restore
      expect(kitHeard).toBe(true);
      scene.add(mesh());
      let endedHeard = false;
      void (f.compile(() => Promise.resolve()) as Promise<void>).then(() => (endedHeard = true));
      await taskEnds();
      f.unbind(); // the run is over before its next step
      await taskEnds();
      expect(endedHeard).toBe(true);
      await hand.idle();
      expect(drawnKinds).toHaveLength(4);
      f.bind(scene, new THREE.PerspectiveCamera(), light);
      f.compile(noMaterials); // the next run's build
      await taskEnds();
      expect(drawnKinds).toHaveLength(5); // its build's warm, not the ended run's
      f.draw(() => {});
      scene.add(mesh());
      let droppedHeard = false;
      void (f.compile(() => Promise.resolve()) as Promise<void>).then(() => (droppedHeard = true));
      await taskEnds();
      f.bind(new THREE.Scene(), new THREE.PerspectiveCamera(), light); // another run, before the step
      await hand.idle();
      expect([drawnKinds.length, droppedHeard]).toEqual([5, true]);
      const kitLent = f.lend(new THREE.Scene(), new THREE.PerspectiveCamera(), light);
      let lentHeard = false;
      void (f.compile(() => Promise.resolve()) as Promise<void>).then(() => (lentHeard = true)); // that run never drew
      await taskEnds();
      expect(lentHeard).toBe(true); // a run in its build is not held: its warms are the build's
      f.restore(kitLent);
    } finally {
      restore();
      hand.restore();
    }
  });

  test('two compiles in one task ask for one warm; a run ended, another bound, or the Finish lent before the task ends: none', async () => {
    const { f, scene, light, warmed, spy, restore } = built();
    try {
      f.compile(noMaterials);
      f.compile(noMaterials);
      await taskEnds();
      expect(warmed).toHaveLength(1);
      f.bind(scene, new THREE.PerspectiveCamera(), light); // the next run, before its first draw
      f.compile(noMaterials);
      f.unbind();
      await taskEnds();
      expect(warmed).toHaveLength(1);
      f.bind(scene, new THREE.PerspectiveCamera(), light);
      f.compile(noMaterials);
      f.lend(new THREE.Scene(), new THREE.PerspectiveCamera(), light); // the graphics test takes it
      await taskEnds();
      expect(warmed).toHaveLength(1);
    } finally {
      restore();
    }
  });

  test('a warm that throws (a context lost meanwhile, a bug in a warm) rejects nowhere, and the dev server says so once (jtidy); restore keeps whether the run had drawn', async () => {
    const { f, light, scene, spy, restore } = built();
    const lost = new TypeError('the context was lost');
    spy.mockImplementation(() => {
      throw lost;
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const unheard: unknown[] = [];
    const hear = (e: unknown): void => void unheard.push(e);
    process.on('uncaughtException', hear);
    try {
      f.compile(noMaterials);
      await taskEnds();
      expect(spy).toHaveBeenCalledOnce();
      expect(unheard).toEqual([]);
      expect(warn).toHaveBeenCalledOnce(); // import.meta.env.DEV: a bug in MainWarm no longer hides
      expect(warn.mock.calls[0]).toContain(lost);
      f.draw(() => {});
      const held = f.hold();
      expect(held.runDrawn).toBe(true);
      f.lend(new THREE.Scene(), new THREE.PerspectiveCamera(), light);
      f.restore(held);
      f.compile(noMaterials); // in play still: no build's warm, but the main pass's in play (jtidy), which throws too
      // After the passes' staged warm-up: due again after the lend, the drawer having warmed none (switchfix Fix 3).
      for (let i = 0; i < 40 && spy.mock.calls.length < 2; i++) await taskEnds();
      expect(spy).toHaveBeenCalledTimes(2);
      expect(unheard).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(2);
      expect(warn.mock.calls[1]).toContain(lost);
      expect(f.hold().bound!.scene).toBe(scene);
    } finally {
      process.off('uncaughtException', hear);
      warn.mockRestore();
      restore();
    }
  });

  test('in a production build a warm that throws says nothing: the build ends, and the run draws (jtidy)', async () => {
    vi.stubEnv('DEV', false);
    const { f, fr, scene, spy, restore } = built();
    spy.mockImplementation(() => {
      throw new TypeError('the context was lost');
    });
    const said = (['log', 'info', 'warn', 'error', 'debug'] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {}));
    try {
      expect(import.meta.env.DEV).toBe(false);
      expect(() => f.compile(noMaterials)).not.toThrow();
      await taskEnds();
      expect(spy).toHaveBeenCalledOnce();
      for (const s of said) expect(s).not.toHaveBeenCalled();
      let drawn = 0;
      f.draw(() => void drawn++);
      expect([drawn, f.hold().runDrawn, f.hold().bound!.scene]).toEqual([1, true, scene]);
      expect(fr.draws.length).toBeGreaterThan(0);
    } finally {
      for (const s of said) s.mockRestore();
      restore();
      vi.unstubAllEnvs();
    }
  });

  test('a restored context makes every kind new again; a run\'s end frees the twin', () => {
    const { f, restore } = built();
    restore();
    f.bind(new THREE.Scene(), new THREE.PerspectiveCamera(), { night: 0, dim: 1, sun: 1 }); // restore() ended the run
    const drop = vi.spyOn(MainWarm.prototype, 'drop'), free = vi.spyOn(MainWarm.prototype, 'free');
    try {
      f.contextRestored();
      expect(drop).toHaveBeenCalledOnce();
      f.unbind();
      expect(free).toHaveBeenCalledOnce();
    } finally {
      drop.mockRestore();
      free.mockRestore();
    }
  });

  /**
   * Notes each compileAsync of a pass's quad (compileQuads: a mesh, not `scene`) as its material, at the call, into its
   * kind of target: the draws warmQuad stands for, once each, in their order.
   */
  function quadCompiles(r: THREE.WebGLRenderer, scene: THREE.Scene): string[] {
    const keys: string[] = [];
    const own = r.compileAsync;
    r.compileAsync = function (this: THREE.WebGLRenderer, o: THREE.Object3D, c: THREE.Camera, ...rest: unknown[]) {
      const t = r.getRenderTarget();
      if (o !== scene && t !== null) {
        const key = `${((o as THREE.Mesh).material as THREE.Material).uuid} ${targetKind(t)}`;
        if (!keys.includes(key)) keys.push(key);
      }
      return (own as (...a: unknown[]) => Promise<unknown>).call(this, o, c, ...rest);
    } as typeof r.compileAsync;
    return keys;
  }

  test("switchfix Fix 3: a compile in play on the passes route with the passes due (Low to High) draws nothing within the call; the quads compile through compileQuads in an idle slice, each quad's first draw comes in a slice of its own after that settles, then the warm-up in a slice more; the compile's promise settles only after them (the people's hold)", async () => {
    const hand = idleByHand();
    const { f, fr, r, scene, restore } = built(plans.low);
    try {
      f.compile(() => Promise.resolve()); // the build's, on Low: no pass is made
      await taskEnds();
      f.draw(() => {}); // play
      expect(f.apply(plans.high)).toBe(true); // rerouted: the passes and the output pass are made now, so they are due
      expect(f.hold().passesDue).toBe(true);
      const frame = r.info.render.frame, draws = fr.draws.length, asyncs = fr.compileAsyncs.length;
      const keys = quadCompiles(r, scene);
      let heard = false;
      void (f.compile(() => Promise.resolve()) as Promise<void>).then(() => (heard = true));
      expect([r.info.render.frame, fr.draws.length, f.hold().passesDue]).toEqual([frame, draws, true]); // none within the call
      expect(fr.compileAsyncs.length).toBe(asyncs); // nor the quads' compile
      await taskEnds();
      expect([fr.draws.length, heard]).toEqual([draws, false]);
      await hand.idle(); // the quads' programs, through compileAsync (compileQuads): none drawn
      expect(keys.length).toBeGreaterThan(2);
      expect([fr.draws.length, heard, f.hold().passesDue]).toEqual([draws, false, true]);
      for (const key of keys) {
        const from = fr.draws.length;
        await hand.idle(); // a quad's first draw, alone in its slice, into a 1 x 1 target of its kind
        const d = fr.draws.slice(from);
        expect(d.map((x) => `${materialOf(x)!.uuid} ${targetKind(x.target!)}`)).toEqual([key]);
        expect([d[0].target!.width, d[0].target!.height, heard]).toEqual([1, 1, false]);
      }
      const from = fr.draws.length;
      await hand.idle(); // then the warm-up, in a slice more
      expect(fr.draws.length - from).toBeGreaterThan(keys.length - 1);
      expect(f.hold().passesDue).toBe(false);
      for (let i = 0; i < 3 && !heard; i++) await hand.idle();
      expect(heard).toBe(true); // only once they are all drawn
      expect(hand.asked()).toBe(0);
    } finally {
      restore();
      hand.restore();
    }
  });

  test("switchfix guard (the story session's review): a keep-smooth step in play never defers: on Ultra, High and Medium each STEP_ORDER step one level down (v lowered, chosen unchanged), and its undo, applies at once: no swap waits, the next frame draws into the same scene target, and no main kind is warmed for another (passes before and after Fix 2)", async () => {
    const tiers = { ultra: presetValues('ultra', desk), high, medium };
    for (const [tier, v] of Object.entries(tiers)) {
      const hand = idleByHand();
      const { f, r, log, restore } = built(finishPlan(v, v, true), { depth: true, perKind: true });
      try {
        f.compile(() => Promise.resolve());
        await taskEnds();
        f.draw(() => {});
        const t = f.sceneTarget!;
        expect(t, tier).not.toBeNull();
        const from = log.length;
        let stepped = 0;
        for (const key of STEP_ORDER) {
          const down = stepDown(v, key);
          if (down === undefined) continue;
          stepped++;
          for (const values of [down, v]) { // the step, then its undo
            f.apply(finishPlan(values, v, true)); // the route follows the chosen values, the samples v.smoothing
            f.warmAfterChange(); // as the scene kit asks after every change
            expect([nextOf(f), f.sceneTarget], `${tier} ${key}`).toEqual([null, t]);
            expect(frameOf(f, r), `${tier} ${key}`).toEqual({ before: t, into: t, after: t });
            await hand.idle();
            await hand.idle();
            expect(f.sceneTarget, `${tier} ${key}`).toBe(t);
          }
        }
        expect(stepped, tier).toBeGreaterThan(2);
        expect(log.slice(from).filter((e) => e.startsWith('main ')), tier).toEqual([]);
      } finally {
        restore();
        hand.restore();
      }
    }
  });

  test("switchfix Fix 2: Medium to High in play: the frames draw on into the 1-sample target while the warm in play takes the people's depth kinds, then each main kind into a twin of the 4-sample target, a kind an idle slice; only once the last is warm is the 4-sample target swapped in, in that slice, never in a frame; the old one is freed", async () => {
    const hand = idleByHand();
    let tier = 'medium';
    const { f, r, scene, log, warmed, restore } = built(plans.medium, { depth: true, perKind: true });
    try {
      const rook = personFor(() => tier, 'rook'), mara = personFor(() => tier, 'mara');
      scene.add(rook, mara);
      f.compile(() => Promise.resolve());
      await taskEnds();
      f.draw(() => {});
      const one = f.sceneTarget!;
      expect(one.samples).toBe(0);
      let freed = false;
      one.addEventListener('dispose', () => (freed = true));
      const from = log.length, w = warmed.length;
      tier = 'high';
      expect(f.apply(plans.high)).toBe(false); // the same route: nothing recompiles
      expect(f.sceneTarget).toBe(one); // and nothing the frames draw into is new at the choice
      let heard = false;
      void f.warmAfterChange()!.then(() => (heard = true));
      const kinds = [ownMesh(scene), rook, mara].map(mainKind);
      const steps = [`depth ${depthKind(rook)}`, `depth ${depthKind(mara)}`, ...kinds.map((k) => `main ${k}`)];
      for (let i = 0; i < steps.length; i++) {
        expect(frameOf(f, r), `frame ${i}`).toEqual({ before: one, into: one, after: one }); // drawn on into the 1-sample target
        await hand.idle();
        expect(log.slice(from), `slice ${i}`).toEqual(steps.slice(0, i + 1)); // a kind a slice
        if (i < steps.length - 1) expect([f.sceneTarget, heard]).toEqual([one, false]);
      }
      const four = warmed.at(-1)!.into!;
      expect([four.samples, four === one]).toEqual([4, false]);
      expect(warmed.slice(w).map((x) => x.into)).toEqual([four, four, four]); // each into a twin of the target to come
      expect([f.sceneTarget, freed, heard]).toEqual([four, true, true]); // swapped in the last kind's slice
      expect(frameOf(f, r)).toEqual({ before: four, into: four, after: four });
      expect(hand.asked()).toBe(0);
    } finally {
      restore();
      hand.restore();
    }
  });

  test("switchfix Fix 2: Low to High in play (direct to passes): the compile that follows compiles for the canvas the frames draw, then binds a render target (review 1, Important 1); the frames draw on to the canvas, no scene target bound, until the compile has settled and the passes and the main kinds are warm; then a frame's start draws the output pass's pixel on the canvas, and that frame draws the passes route", async () => {
    const hand = idleByHand();
    const { f, fr, r, scene, warmed, restore } = built(plans.low, { perKind: true });
    try {
      f.compile(() => Promise.resolve());
      await taskEnds();
      f.draw(() => {});
      expect(f.apply(plans.high)).toBe(true); // rerouted: the caller compiles
      const into: (THREE.WebGLRenderTarget | null)[] = [];
      const links: (() => void)[] = [];
      let heard = false;
      void (f.compile(() => {
        into.push(r.getRenderTarget());
        return new Promise<void>((go) => links.push(go));
      }) as Promise<void>).then(() => (heard = true));
      expect(into).toHaveLength(2);
      expect(into[0]).toBeNull(); // first for the canvas the frames still draw (review 1, Important 1)
      expect(into[1]).not.toBeNull(); // then a render target's program key (any)
      expect(r.getRenderTarget()).toBeNull();
      const direct = (i: number): void => {
        const n = fr.draws.length;
        expect(frameOf(f, r), `frame ${i}`).toEqual({ before: null, into: null, after: null });
        expect(fr.draws.slice(n).filter((d) => d.target === null), `frame ${i}`).toEqual([]); // no pass, no output pass
      };
      for (let i = 0; i < 3; i++) {
        direct(i);
        await hand.idle(); // nothing while the compile is in flight
      }
      expect(f.hold().passesDue).toBe(true);
      links[1](); // the plan's settles first: the warm waits on the drawn route's still
      await taskEnds();
      for (let i = 0; i < 3; i++) {
        direct(i);
        await hand.idle();
      }
      expect([f.hold().passesDue, heard]).toEqual([true, false]);
      links[0]();
      await taskEnds();
      let slices = 0;
      for (; slices < 60 && f.sceneTarget === null; slices++) {
        direct(slices);
        await hand.idle();
      }
      const four = f.sceneTarget!;
      expect(four.samples).toBe(4);
      expect(slices).toBeGreaterThan(4); // the quads' compile, a draw each, the warm-up, the main kind
      expect([f.hold().passesDue, heard]).toEqual([false, true]);
      expect(warmed.at(-1)!.into).toBe(four); // the main kind into a twin of it, before the swap
      expect(warmed.at(-1)!.meshes).toBe(scene.children.filter((o) => (o as THREE.Mesh).isMesh).length);
      const n = fr.draws.length;
      expect(frameOf(f, r)).toEqual({ before: four, into: four, after: four }); // the passes route
      const drawn = fr.draws.slice(n), scissors = fr.scissors.slice(n);
      expect([drawn[0].target, scissors[0], materialOf(drawn[0]) !== undefined]).toEqual([null, [0, 0, 1, 1], true]); // the output pass's pixel first
      expect([drawn.at(-1)!.target, scissors.at(-1)]).toEqual([null, null]); // then the output pass, whole
      expect(new Set(drawn.map((d) => d.frame)).size).toBe(1); // all of it one frame
      const m = fr.draws.length;
      f.draw(() => {});
      expect(fr.scissors.slice(m).filter((sc) => sc !== null)).toEqual([]); // once
      expect(hand.asked()).toBe(0);
    } finally {
      restore();
      hand.restore();
    }
  });

  test("switchfix Fix 2: High to Low in play (passes to direct): the frames draw on into the scene target while the main kinds warm into the canvas, a kind at a frame's start; then an idle slice swaps, never a frame: the scene target freed, and the frames draw direct", async () => {
    const hand = idleByHand();
    const { f, r, scene, warmed, restore } = built(plans.high, { perKind: true });
    try {
      f.compile(() => Promise.resolve());
      await taskEnds();
      f.draw(() => {});
      const t = f.sceneTarget!;
      let freed = false;
      t.addEventListener('dispose', () => (freed = true));
      expect(f.apply(plans.low)).toBe(true);
      let heard = false;
      void (f.compile(() => Promise.resolve()) as Promise<void>).then(() => (heard = true));
      await taskEnds();
      expect(hand.asked()).toBe(1); // the direct route's steps are a frame's start's; this is the waiting compile's watch (compilehole)
      const w = warmed.length;
      const atDraw: number[] = [];
      const before = f.sceneTarget;
      const into: (THREE.WebGLRenderTarget | null)[] = [];
      f.draw(() => {
        atDraw.push(warmed.length);
        into.push(r.getRenderTarget());
      });
      expect([before, ...into, f.sceneTarget]).toEqual([t, t, t]); // drawn on on the passes route
      expect(atDraw).toEqual([w + 1]); // the main kind first, into the canvas, before the frame's own draw
      expect([warmed.at(-1)!.into, warmed.at(-1)!.meshes]).toEqual([null, scene.children.filter((o) => (o as THREE.Mesh).isMesh).length]);
      expect([freed, heard, hand.asked()]).toEqual([false, false, 1]); // no swap in a frame: a slice is asked for it
      await hand.idle();
      expect([f.sceneTarget, freed, heard]).toEqual([null, true, true]);
      expect(frameOf(f, r)).toEqual({ before: null, into: null, after: null });
      expect(warmed).toHaveLength(w + 1);
    } finally {
      restore();
      hand.restore();
    }
  });

  test("switchfix Fix 2: a change back to the kind drawn before the swap cancels it: the target to come is freed, no frame ever drew into it, and the warm in play ends with nothing more; Low to High and back alike draws direct throughout", async () => {
    const hand = idleByHand();
    const { f, r, scene, mesh, warmed, restore } = built(plans.medium, { perKind: true });
    try {
      scene.add(mesh());
      f.compile(() => Promise.resolve());
      await taskEnds();
      f.draw(() => {});
      const one = f.sceneTarget!;
      f.apply(plans.high);
      let heard = false;
      void f.warmAfterChange()!.then(() => (heard = true));
      await hand.idle(); // the first of the two main kinds into the 4-sample twin
      const four = warmed.at(-1)!.into!;
      expect([four.samples, f.sceneTarget]).toEqual([4, one]);
      let freed = false;
      four.addEventListener('dispose', () => (freed = true));
      const w = warmed.length;
      f.apply(plans.medium); // back before the swap
      expect([freed, f.sceneTarget, nextOf(f)]).toEqual([true, one, null]);
      expect(frameOf(f, r)).toEqual({ before: one, into: one, after: one });
      await hand.idle();
      expect([warmed.length, heard, f.sceneTarget, hand.asked()]).toEqual([w, true, one, 0]); // nothing new for the kind drawn
    } finally {
      restore();
      hand.restore();
    }
    const hand2 = idleByHand();
    const low = built(plans.low, { perKind: true });
    try {
      low.f.compile(() => Promise.resolve());
      await taskEnds();
      low.f.draw(() => {});
      low.f.apply(plans.high);
      expect(frameOf(low.f, low.r)).toEqual({ before: null, into: null, after: null });
      low.f.apply(plans.low);
      expect(nextOf(low.f)).toBeNull();
      for (let i = 0; i < 5; i++) {
        expect(frameOf(low.f, low.r)).toEqual({ before: null, into: null, after: null });
        await hand2.idle();
      }
      expect(low.f.sceneTarget).toBeNull();
    } finally {
      low.restore();
      hand2.restore();
    }
  });

  test("switchfix Fix 2: a swap waits for a compile in flight, even when its warm's last step is a depth kind (the main kinds already warm for the target to come): the plan's frames need the programs still compiling", async () => {
    const hand = idleByHand();
    let tier = 'medium';
    const { f, scene, log, restore } = built(plans.high, { depth: true, perKind: true });
    try {
      const rook = personFor(() => tier, 'rook');
      scene.add(rook);
      f.compile(() => Promise.resolve()); // High's build, the people told Medium: every main kind into the 4-sample twin, no body depth
      await taskEnds();
      f.draw(() => {});
      const four = f.sceneTarget!;
      f.apply(plans.medium);
      for (let i = 0; i < 4 && f.sceneTarget === four; i++) await hand.idle(); // its main kinds into the 1-sample twin, then the swap
      const one = f.sceneTarget!;
      expect(one.samples).toBe(0);
      let linked!: () => void;
      void f.compile(() => new Promise<void>((go) => (linked = go))); // a compile in flight (Custom shadows, say)
      tier = 'high';
      f.apply(plans.high); // back to High: its main kinds stand for the 4-sample kind, but Rook's body depth is new
      const from = log.length;
      await hand.idle();
      expect(log.slice(from)).toEqual([`depth ${depthKind(rook)}`]);
      for (let i = 0; i < 3; i++) await hand.idle();
      expect(f.sceneTarget).toBe(one); // the swap waits for the compile
      linked();
      await taskEnds();
      await hand.idle();
      expect(f.sceneTarget!.samples).toBe(4);
      expect(log.slice(from)).toEqual([`depth ${depthKind(rook)}`]); // nothing more drawn: the main kinds stood
    } finally {
      restore();
      hand.restore();
    }
  });

  test("switchfix Fix 2, edge cases: setSize while a swap waits sizes both; unbind frees both; a restored context drops both, and the next draw makes the plan's; a lend swaps at once; a change before the run's first frame swaps at once, and the build's warm draws for it (jank-yard)", async () => {
    const hand = idleByHand();
    /** The run in hand: one at a time, as built's spies are the prototypes' own. */
    let run = null as { restore: () => void } | null; // set in next: tsc reads it as null here otherwise
    const next = <T extends { restore: () => void }>(make: () => T): T => {
      run?.restore(); // before the next is built
      const r = make();
      run = r;
      return r;
    };
    const pending = async () => {
      const made = next(() => built(plans.medium, { perKind: true }));
      made.f.compile(() => Promise.resolve());
      await taskEnds();
      made.f.draw(() => {});
      const one = made.f.sceneTarget!;
      made.f.apply(plans.high);
      const four = nextOf(made.f)!;
      const freed: string[] = [];
      one.addEventListener('dispose', () => freed.push('one'));
      four.addEventListener('dispose', () => freed.push('four'));
      return { ...made, one, four, freed };
    };
    try {
      const sized = await pending();
      expect([sized.four.samples, sized.f.sceneTarget]).toEqual([4, sized.one]);
      sized.f.setSize(800, 600);
      expect([sized.one.width, sized.one.height, sized.four.width, sized.four.height]).toEqual([800, 600, 800, 600]);
      sized.freed.length = 0; // three's setSize frees what it resizes, to be made again at its next bind
      await hand.idle(); // the main kind, then the swap
      expect(sized.f.sceneTarget).toBe(sized.four);
      expect(sized.freed).toEqual(['one']);

      const ended = await pending();
      ended.f.unbind();
      expect(ended.freed.sort()).toEqual(['four', 'one']);
      expect([ended.f.sceneTarget, nextOf(ended.f)]).toEqual([null, null]);

      const lost = await pending();
      lost.f.contextRestored();
      expect([lost.freed, lost.f.sceneTarget, nextOf(lost.f)]).toEqual([[], null, null]); // dropped: their GL objects went with the context
      expect(frameOf(lost.f, lost.r).into!.samples).toBe(4); // the next draw makes the plan's, as ever (R2-3)

      const lent = await pending();
      const held = lent.f.lend(new THREE.Scene(), new THREE.PerspectiveCamera(), FULL_LIGHT); // the graphics test takes it
      expect([lent.freed, nextOf(lent.f)]).toEqual([['one'], null]);
      expect(held.plan.samples).toBe(4);
      lent.f.restore(held);
      expect(lent.f.sceneTarget).toBe(lent.four);

      const early = next(() => built(plans.medium, { perKind: true }));
      early.f.compile(() => Promise.resolve()); // the build's
      const t = early.f.sceneTarget!;
      early.f.apply(plans.high); // before the first frame: at once, as ever
      expect([early.f.sceneTarget!.samples, early.f.sceneTarget === t, nextOf(early.f)]).toEqual([4, false, null]);
      await taskEnds();
      expect(early.warmed.map((x) => x.into)).toEqual([early.f.sceneTarget]); // the build's warm draws for it
    } finally {
      run?.restore();
      hand.restore();
    }
  });

  test("switchfix ruling 2: a swap whose warm never ends (a compile in flight that never settles) still comes, at the start of the first frame after 5 s of play frames counted from the first after the change (30 a second: fewer than 300 frames); a held view's redraws (250 ms apart) count for no time; never mid-draw", async () => {
    const hand = idleByHand();
    const { f, r, clock, restore } = built(plans.medium, { perKind: true });
    try {
      f.compile(() => Promise.resolve());
      await taskEnds();
      f.draw(() => {});
      const one = f.sceneTarget!;
      void f.compile(() => new Promise<void>(() => {})); // in flight for good: the main kinds wait on it
      f.apply(plans.high);
      const four = nextOf(f)!;
      clock.now += 5000; // a long gap before the first frame after the change: not counted
      for (let i = 0; i < 3; i++) await hand.idle();
      expect(f.sceneTarget).toBe(one); // the warm waits, parked
      let played = 0;
      const frame = (gap: number): Framed => {
        clock.now += gap;
        return frameOf(f, r);
      };
      expect(frame(16)).toEqual({ before: one, into: one, after: one }); // the first after the change: the count starts
      for (let i = 0; i < 10; i++) expect(frame(250).after).toBe(one); // the menu's held redraws: none counted
      let frames = 11;
      for (; played + 33 < 5000; played += 33, frames++) expect(frame(33), `${played} ms`).toEqual({ before: one, into: one, after: one });
      expect(frames).toBeLessThan(300);
      const swapped = frame(33); // 5 s of play reached at this frame's start
      expect(swapped).toEqual({ before: one, into: four, after: four }); // swapped before its scene draw, not mid-draw
      expect(four.samples).toBe(4);
      expect(frame(33)).toEqual({ before: four, into: four, after: four });
    } finally {
      restore();
      hand.restore();
    }
  });

  test("switchfix ruling 2, the frame count: a swap whose warm never ends comes at the start of the frame after the 300th drawn since the change, under 5 s of play (fast frames, 8 ms apart), a held view's redraws (250 ms apart, no time of play) counted too; never mid-draw", async () => {
    const hand = idleByHand();
    const { f, r, clock, restore } = built(plans.medium, { perKind: true });
    try {
      f.compile(() => Promise.resolve());
      await taskEnds();
      f.draw(() => {});
      const one = f.sceneTarget!;
      void f.compile(() => new Promise<void>(() => {})); // in flight for good: the main kinds wait on it
      f.apply(plans.high);
      const four = nextOf(f)!;
      for (let i = 0; i < 3; i++) await hand.idle();
      const frame = (gap: number): Framed => {
        clock.now += gap;
        return frameOf(f, r);
      };
      for (let i = 1; i <= 100; i++) expect(frame(250), `held ${i}`).toEqual({ before: one, into: one, after: one }); // the menu's
      for (let i = 101; i <= 300; i++) expect(frame(8), `frame ${i}`).toEqual({ before: one, into: one, after: one }); // 1.6 s of play
      expect(frame(8)).toEqual({ before: one, into: four, after: four }); // the 301st: 300 drawn since the change
      expect(frame(8)).toEqual({ before: four, into: four, after: four });
    } finally {
      restore();
      hand.restore();
    }
  });

  /**
   * Medium in play, built's own mesh and `more` more, each a main kind of its
   * own: the run's build and warm, then frames of play 16 ms apart on the Finish's clock (rig's), the last at its `now`.
   * For ruling 4's tests.
   */
  async function playing(more: number) {
    const hand = idleByHand();
    const run = built(plans.medium, { perKind: true });
    const clock = run.clock;
    for (let i = 0; i < more; i++) run.scene.add(run.mesh());
    run.f.compile(() => Promise.resolve());
    await taskEnds();
    for (let i = 0; i < 5; i++, clock.now += 16) run.f.draw(() => {});
    clock.now -= 16;
    const kinds = (): number => run.log.filter((l) => l.startsWith('main ') && l !== 'main *').length; // the warm in play's
    return {
      ...run, hand, clock, kinds,
      /** A frame `gap` ms after the last. */
      frame: (gap: number): Framed => {
        clock.now += gap;
        return frameOf(run.f, run.r);
      },
      done: (): void => {
        run.restore();
        hand.restore();
      },
    };
  }

  test("switchfix ruling 4: with no frame drawn for 200 ms or more (the paused menu), an idle slice warms up to 4 main kinds, fewer once less than 2 ms of it is left, and asks for the next; so does one after a held view's redraw (250 ms after the frame before it); the swap comes in the last kind's slice", async () => {
    const p = await playing(9); // 10 main kinds
    try {
      const one = p.f.sceneTarget!;
      p.clock.now += 250; // the menu up: no frame since
      p.f.apply(plans.high);
      void p.f.warmAfterChange();
      expect(p.hand.asked()).toBe(1);
      await p.hand.idle();
      expect([p.kinds(), p.hand.asked(), p.f.sceneTarget]).toEqual([4, 1, one]); // 4, then the next slice asked for
      expect(p.frame(250)).toEqual({ before: one, into: one, after: one }); // the held view's redraw
      let drawn = p.kinds();
      await p.hand.idle(() => 5 - 2.5 * (p.kinds() - drawn)); // 5 ms left, then 2.5, then none
      expect([p.kinds() - drawn, p.hand.asked(), p.f.sceneTarget]).toEqual([2, 1, one]); // fewer: 2
      p.clock.now += 50;
      drawn = p.kinds();
      await p.hand.idle();
      expect(p.kinds() - drawn).toBe(4); // the last 4
      const four = p.f.sceneTarget!;
      expect([four === one, four.samples, p.hand.asked()]).toEqual([false, 4, 0]); // swapped in that slice
    } finally {
      p.done();
    }
  });

  test("switchfix ruling 4 (a guard: one a slice in play, as before the batching): in play, the last frame under 200 ms ago after one under 200 ms before it, an idle slice warms exactly 1 main kind, however much of it is left", async () => {
    const p = await playing(5); // 6 main kinds
    try {
      const one = p.f.sceneTarget!;
      p.f.apply(plans.high);
      void p.f.warmAfterChange();
      for (let i = 1; i <= 5; i++) {
        expect(p.frame(16), `frame ${i}`).toEqual({ before: one, into: one, after: one });
        p.clock.now += i === 3 ? 150 : 4; // a slice soon after the frame, or 150 ms after: in play still
        await p.hand.idle(() => 50);
        expect(p.kinds(), `slice ${i}`).toBe(i);
      }
      expect(p.f.sceneTarget).toBe(one);
      p.frame(16);
      await p.hand.idle();
      expect([p.kinds(), p.f.sceneTarget === one, p.hand.asked()]).toEqual([6, false, 0]);
    } finally {
      p.done();
    }
  });

  test("switchfix ruling 4 reads the Finish's own clock (Finish.now), not real time: a real 250 ms between a frame of play and the slices, with no time passed on that clock, is in play still: 1 kind a slice", async () => {
    const p = await playing(3); // 4 main kinds
    try {
      const one = p.f.sceneTarget!;
      p.f.apply(plans.high);
      void p.f.warmAfterChange();
      expect(p.frame(16).into).toBe(one);
      await new Promise((go) => setTimeout(go, 250)); // a stall under load: real time only
      for (let i = 1; i <= 3; i++) {
        await p.hand.idle(() => 50);
        expect(p.kinds(), `slice ${i}`).toBe(i);
      }
      expect(p.f.sceneTarget).toBe(one);
    } finally {
      p.done();
    }
  });

  test("switchfix ruling 4, the game's scene shape (97 main kinds, Medium's measure): Medium to High chosen with the paused menu up (its held view redrawn every 250 ms, an idle slice 10 ms after each redraw and every 50 ms after) swaps in the 25th slice, 1.21 s after the choice, before Resume; the frames after Resume draw into the 4-sample target", async () => {
    const p = await playing(96);
    try {
      const one = p.f.sceneTarget!;
      p.frame(16); // the menu opens: the held view's first frame
      for (let i = 0; i < 3; i++) p.frame(250); // its redraws
      p.f.apply(plans.high); // High chosen in the menu, as a redraw comes
      void p.f.warmAfterChange();
      const chosen = p.clock.now;
      let slices = 0;
      for (let held = 0; held < 40 && p.f.sceneTarget === one; held++) { // 10 s of the menu at most
        if (held > 0) expect(p.frame(40).into, `redraw ${held}`).toBe(one); // into the 1-sample target still
        for (let i = 0; i < 5 && p.f.sceneTarget === one; i++, slices++) {
          p.clock.now += i === 0 ? 10 : 50;
          await p.hand.idle();
        }
      }
      expect([slices, p.kinds(), p.clock.now - chosen]).toEqual([25, 97, 1210]); // 97 kinds, 4 a slice: 25 slices
      const four = p.f.sceneTarget!;
      expect(four.samples).toBe(4);
      for (let i = 0; i < 3; i++) expect(p.frame(i === 0 ? 120 : 16)).toEqual({ before: four, into: four, after: four }); // Resume
    } finally {
      p.done();
    }
  });

  /**
   * heldbatch: High in play, built's own mesh and `more` more (each a main kind of its own), each canvas kind's warm
   * draw costing `cost` ms on the Finish's clock (a chip building its pipeline: 0.5 ms fast, 8 ms slow). The run's build
   * and 5 frames of play. `choose()` is Low chosen (the scene kit's apply, then Game's compileAll, its task run out);
   * `frame(gap, play)` a frame `gap` ms after the last thing on that clock, the game's word that it is one of play first
   * with `play` (the graphics controller's frame(): markPlayFrame), giving the canvas kinds its start took (`took`), the
   * target its scene draw went into and the canvas kinds still cold as it drew (`cold`); `slice()` the idle slice 10 ms
   * after it.
   */
  async function highToLow(more: number, cost: number) {
    const hand = idleByHand();
    const run = built(plans.high, { perKind: true });
    const { f, r, clock, scene } = run;
    for (let i = 0; i < more; i++) scene.add(run.mesh());
    f.compile(() => Promise.resolve());
    await taskEnds();
    for (let i = 0; i < 5; i++) {
      clock.now += 16;
      f.draw(() => {});
    }
    tookPlayFrame(); // no word from an earlier test stands
    const t = f.sceneTarget!;
    let took = 0;
    const own = run.spy.getMockImplementation()!;
    run.spy.mockImplementation((...a) => {
      if (a[3] === null && a[4] !== undefined) {
        took++;
        clock.now += cost; // the draw's pipeline built, on the Finish's clock
      }
      return own(...a);
    });
    const camera = new THREE.PerspectiveCamera();
    const cold = (): number => MainWarm.prototype.kinds(r, scene, camera, null).length; // the canvas kinds still new (built's)
    return {
      ...run, hand, t, cold,
      choose: async (): Promise<void> => {
        expect(f.apply(plans.low)).toBe(true);
        void f.compile(() => Promise.resolve());
        await taskEnds();
      },
      frame: (gap: number, play = false): { took: number; into: THREE.WebGLRenderTarget | null | undefined; cold: number } => {
        clock.now += gap;
        if (play) markPlayFrame();
        const was = took;
        let into: THREE.WebGLRenderTarget | null | undefined, left = -1;
        f.draw(() => {
          into = r.getRenderTarget();
          left = cold();
        });
        return { took: took - was, into, cold: left };
      },
      slice: async (): Promise<void> => {
        clock.now += 10;
        await hand.idle();
      },
      done: (): void => {
        tookPlayFrame();
        run.restore();
        hand.restore();
      },
    };
  }

  test("heldbatch: High to Low with the paused menu up (the game's 97 canvas kinds): a held redraw's start takes canvas kinds till HELD_KINDS_A_FRAME (16), or till its warm has run HELD_FRAME_BUDGET_MS (24 ms), before its own draw: a fast chip (0.5 ms a kind) 16 a redraw, the swap in the slice after the 7th (1.75 s of the menu, not 24 s); a slow chip (8 ms a kind) 3, the budget stopping it; till the swap every frame draws into the scene target, its programs warm; the target freed once, in the swap's slice; after it no frame draws a canvas kind cold", async () => {
    expect([HELD_KINDS_A_FRAME, HELD_FRAME_BUDGET_MS]).toEqual([16, 24]);
    for (const [cost, per, redraws] of [[0.5, 16, 7], [8, 3, 33]] as const) {
      const p = await highToLow(96, cost);
      try {
        let freed = 0;
        p.t.addEventListener('dispose', () => void freed++);
        p.frame(16); // the menu opens: the held view's first frame
        p.frame(250); // a held redraw (no word of play: it never asks the frame-rate limit)
        await p.choose();
        expect(p.cold()).toBe(97);
        const takes: number[] = [];
        while (p.f.sceneTarget !== null && takes.length < 100) {
          const before = p.clock.now + 250;
          const held = p.frame(250);
          expect([held.into, freed], `chip ${cost}, redraw ${takes.length + 1}`).toEqual([p.t, 0]); // drawn on into the scene target
          expect(p.clock.now - before, `chip ${cost}`).toBeLessThanOrEqual(HELD_FRAME_BUDGET_MS); // its warm's run
          takes.push(held.took);
          await p.slice();
        }
        expect(takes, `chip ${cost}`).toEqual([...Array<number>(redraws - 1).fill(per), 97 - per * (redraws - 1)]);
        expect([p.cold(), freed, p.hand.asked()], `chip ${cost}`).toEqual([0, 1, 0]); // swapped in the slice after the last
        expect(p.frame(250), `chip ${cost}`).toEqual({ took: 0, into: null, cold: 0 }); // the menu's next redraw: direct, warm
        for (let i = 0; i < 3; i++) expect(p.frame(i === 0 ? 120 : 16, true), `chip ${cost}, Resume ${i}`).toEqual({ took: 0, into: null, cold: 0 });
      } finally {
        p.done();
      }
    }
  });

  test('only the final canvas kind waits for the GPU in play, while a held redraw still budgets each kind', async () => {
    for (const held of [false, true]) {
      const p = await highToLow(2, 1);
      try {
        await p.choose();
        const start = p.spy.mock.calls.length;
        if (held) expect(p.frame(250).took).toBe(3);
        else for (let i = 0; i < 3; i++) expect(p.frame(16, true).took).toBe(1);
        const waits = p.spy.mock.calls.slice(start).map((args) => args[6]);
        expect(waits).toEqual([held, held, true]);
        expect(p.f.sceneTarget).toBe(p.t);
        await p.slice();
        expect(p.f.sceneTarget).toBeNull();
      } finally {
        p.done();
      }
    }
  });

  test("heldbatch: in play a frame's start takes one canvas kind, as ever, a fast chip's too; and from Resume on none takes more, its first frame neither, though it comes 210 ms after the last held redraw, its gap the menu's (review 1, M2): the game says it is a frame of play (markPlayFrame), as it says of every frame of play; with no word the gap alone would take it for a held redraw", async () => {
    const inPlay = await highToLow(96, 0.5);
    try {
      await inPlay.choose(); // Low chosen in play
      for (let i = 0; i < 6; i++) {
        expect(inPlay.frame(16, i % 2 === 0), `frame ${i}`).toEqual({ took: 1, into: inPlay.t, cold: 96 - i });
        await inPlay.slice();
      }
    } finally {
      inPlay.done();
    }
    for (const word of [true, false]) {
      const p = await highToLow(96, 0.5);
      try {
        p.frame(16);
        p.frame(250);
        await p.choose();
        expect(p.frame(250).took).toBe(16); // a held redraw
        await p.slice();
        const first = p.frame(210, word); // Resume: the first frame of play, its gap the menu's
        expect(first, `word ${word}`).toEqual({ took: word ? 1 : 16, into: p.t, cold: word ? 80 : 65 });
        if (!word) continue;
        for (let i = 0; i < 3; i++) {
          await p.slice();
          expect(p.frame(16, true).took, `Resume ${i + 1}`).toBe(1);
        }
      } finally {
        p.done();
      }
    }
  });

  test("heldbatch: the batch makes nothing a frame: the frame start's loop (warmAtFrameStart), draw, and the word of play (markPlayFrame, tookPlayFrame) make no object by `new`, a literal, a closure, a spread, a template string or an iterator (the reading tests/render/people.test.ts makes of a frame's methods)", () => {
    /** `fn`'s body as it runs, its comments taken out: from its first brace, so a declaration's own `function` is not read. */
    const codeOf = (fn: unknown): string => {
      const text = String(fn).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
      return text.slice(text.indexOf('{'));
    };
    const allocates: readonly (readonly [string, RegExp])[] = [
      ['new', /\bnew\s/],
      ['an array literal', /(?:^|[=(,:?[!&|]|\breturn|\bconst|\blet)\s*\[/m],
      ['an object literal', /(?:[=(,:?[]|\breturn)\s*\{/],
      ['a closure', /=>|\bfunction\b/],
      ['a spread', /\.\.\./],
      ['a template string', /`/],
      ['an iterator', /\bfor\s*\([^;)]*\bof\b/],
      ['an allocating call', /\.(?:map|filter|slice|concat|forEach|reduce|flat|flatMap|entries|keys|values|sort)\(|\bArray\.from\b|\bObject\.(?:keys|values|entries|assign)\b/],
    ];
    const finds = (fn: unknown): string[] => allocates.filter(([, re]) => re.test(codeOf(fn))).map(([what]) => what);
    expect(finds(function made(this: { go(f: () => void): void }) { // the reading finds what a body makes
      this.go(() => {});
      return [1];
    })).toEqual(['an array literal', 'a closure']);
    const proto = Finish.prototype as unknown as Record<string, unknown>;
    const loop = codeOf(proto.warmAtFrameStart);
    expect(loop).toContain('HELD_KINDS_A_FRAME'); // the batch is in it
    expect(loop).toContain('HELD_FRAME_BUDGET_MS');
    for (const [name, fn] of [['warmAtFrameStart', proto.warmAtFrameStart], ['draw', proto.draw], ['markPlayFrame', markPlayFrame], ['tookPlayFrame', tookPlayFrame]] as const) {
      const text = codeOf(fn);
      expect(text.length, name).toBeGreaterThan(20);
      for (const [what, re] of allocates) expect(re.test(text), `${name} makes ${what}`).toBe(false);
    }
  });

  /**
   * The program keys of `scene`'s materials as three reads them (WebGLPrograms: into a render target or the canvas, the
   * shadow map on or off), at each compileAsync of it (`compiled`), and at each frame's scene draw (`frame`): review 1,
   * Important 1. The shadows are the renderer's switch, turned at once by the scene kit's applyGraphics.
   */
  function programKeys(f: Finish, r: THREE.WebGLRenderer, scene: THREE.Scene) {
    const key = (): string => `${r.getRenderTarget() === null ? 'canvas' : 'target'}${r.shadowMap.enabled ? ' shadows' : ''}`;
    const compiled: string[] = [];
    const own = r.compileAsync;
    r.compileAsync = function (this: THREE.WebGLRenderer, o: THREE.Object3D, c: THREE.Camera, ...rest: unknown[]) {
      if (o === scene) compiled.push(key());
      return (own as (...a: unknown[]) => Promise<unknown>).call(this, o, c, ...rest);
    } as typeof r.compileAsync;
    const camera = new THREE.PerspectiveCamera();
    return {
      compiled,
      /** The caller's compile (Game's compileAll: `toggled || rerouted`), its promise left to the warm. */
      compile: (): void => void f.compile(() => r.compileAsync(scene, camera)),
      /** A frame: the key its scene draw read. */
      frame: (): string => {
        let drawn = '';
        f.draw(() => (drawn = key()));
        return drawn;
      },
    };
  }

  /** `run`'s frames and idle slices, a frame then a slice, until `swapped`: each frame's key one a compile made. */
  async function playOnTill(run: { compiled: string[]; frame: () => string }, hand: ReturnType<typeof idleByHand>, swapped: () => boolean): Promise<string[]> {
    const drawn: string[] = [];
    for (let i = 0; i < 40 && !swapped(); i++) {
      drawn.push(run.frame());
      expect(run.compiled, `frame ${i}: ${drawn.at(-1)}`).toContain(drawn.at(-1));
      await hand.idle();
    }
    expect(swapped()).toBe(true);
    drawn.push(run.frame());
    expect(run.compiled).toContain(drawn.at(-1));
    return drawn;
  }

  test("switchfix review 1, Important 1 (i): phone Low (shadows off, direct) to High in play: the shadows on at once, the compile that follows compiles for the canvas the frames still draw, then for a render target, the plan's; no frame draws a program key no compile made, before the swap or after", async () => {
    const hand = idleByHand();
    const { f, r, scene, restore } = built(plans.low);
    try {
      r.shadowMap.enabled = false; // a phone's Low
      const run = programKeys(f, r, scene);
      run.compile(); // the build's
      await taskEnds();
      expect(run.frame()).toBe('canvas');
      const from = run.compiled.length;
      r.shadowMap.enabled = true; // High: applyGraphics turns them on before the Finish's apply
      expect(f.apply(plans.high)).toBe(true);
      run.compile();
      expect(run.compiled.slice(from)).toEqual(['canvas shadows', 'target shadows']); // the drawn route's first, before any frame
      await taskEnds();
      const drawn = await playOnTill(run, hand, () => f.sceneTarget !== null);
      expect([drawn[0], drawn.at(-1)]).toEqual(['canvas shadows', 'target shadows']);
    } finally {
      restore();
      hand.restore();
    }
  });

  test("switchfix review 1, Important 1 (ii): High to phone Low (shadows off) in play: the compile that follows compiles for the scene target the frames still draw into, then for the canvas, the plan's; no frame draws a program key no compile made", async () => {
    const hand = idleByHand();
    const { f, r, scene, restore } = built(plans.high);
    try {
      const run = programKeys(f, r, scene);
      run.compile(); // the build's
      await taskEnds();
      expect(run.frame()).toBe('target shadows');
      const from = run.compiled.length;
      r.shadowMap.enabled = false; // a phone's Low
      expect(f.apply(plans.low)).toBe(true);
      run.compile();
      expect(run.compiled.slice(from)).toEqual(['target', 'canvas']);
      await taskEnds();
      const drawn = await playOnTill(run, hand, () => f.sceneTarget === null);
      expect([drawn[0], drawn.at(-1)]).toEqual(['target', 'canvas']);
    } finally {
      restore();
      hand.restore();
    }
  });

  test("switchfix review 1, Important 1 (iii): Custom Shadows Off chosen while a Low to High swap waits: its compile is for the canvas the frames still draw too, then the plan's target; no frame draws a program key no compile made", async () => {
    const hand = idleByHand();
    const { f, r, scene, restore } = built(plans.low);
    try {
      const run = programKeys(f, r, scene);
      run.compile(); // the build's
      await taskEnds();
      expect(run.frame()).toBe('canvas shadows');
      expect(f.apply(plans.high)).toBe(true);
      run.compile();
      await taskEnds();
      expect(run.frame()).toBe('canvas shadows'); // the swap waits
      expect(f.sceneTarget).toBeNull();
      const from = run.compiled.length;
      r.shadowMap.enabled = false; // Custom: Shadows Off
      const off = { ...high, shadows: 'off' } as GraphicsValues;
      f.apply(finishPlan(off, off, true));
      run.compile();
      expect(run.compiled.slice(from)).toEqual(['canvas', 'target']);
      await taskEnds();
      const drawn = await playOnTill(run, hand, () => f.sceneTarget !== null);
      expect([drawn[0], drawn.at(-1)]).toEqual(['canvas', 'target']);
    } finally {
      restore();
      hand.restore();
    }
  });

  test("switchfix review 2, Minor 1: while a route swap waits, a drawn route's compile that rejects (a lost context) while the plan's resolves later: the caller's promise rejects with it, and no rejection goes unhandled", async () => {
    const hand = idleByHand();
    const unhandled: unknown[] = [];
    const heard = (e: unknown): void => void unhandled.push(e);
    process.on('unhandledRejection', heard);
    const { f, r, restore } = built(plans.low);
    try {
      f.compile(() => Promise.resolve()); // the build's
      await taskEnds();
      f.draw(() => {});
      expect(f.apply(plans.high)).toBe(true); // a swap of route waits
      const lost = new Error('context lost');
      const bound: (THREE.WebGLRenderTarget | null)[] = [];
      let caught: unknown = null;
      const compiled = f.compile(() => {
        bound.push(r.getRenderTarget());
        return bound.length === 1 ? Promise.reject(lost) : new Promise<void>((go) => setTimeout(go, 0));
      }) as Promise<void>;
      compiled.then(undefined, (e: unknown) => (caught = e));
      expect([bound[0], bound[1] !== null]).toEqual([null, true]); // the drawn route's (the canvas) first
      for (let i = 0; i < 4; i++) await taskEnds();
      expect(caught).toBe(lost);
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', heard);
      restore();
      hand.restore();
    }
  });

  test("switchfix review 1, Minor 1: a throw at once from the passes' first stage in play (their compile) parks nothing: the warm in play goes on to the main kinds, and the swap waiting (Low to High) comes in a slice, well before ruling 2's fallback", async () => {
    const hand = idleByHand();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { f, r, restore } = built(plans.low, { perKind: true });
    const quads = vi.spyOn(Finish.prototype as unknown as { compilePasses: () => unknown }, 'compilePasses').mockImplementation(() => {
      throw new Error('context lost');
    });
    try {
      f.compile(() => Promise.resolve()); // the build's, on Low: no pass is made
      await taskEnds();
      f.draw(() => {});
      expect(f.apply(plans.high)).toBe(true);
      void f.compile(() => Promise.resolve());
      await taskEnds();
      let frames = 0;
      for (; frames < 20 && f.sceneTarget === null; frames++) {
        expect(frameOf(f, r).into).toBeNull(); // on the canvas still
        await hand.idle();
      }
      expect(quads).toHaveBeenCalledTimes(1); // once a job
      expect(warn).toHaveBeenCalledTimes(1); // said once, the stage named: the only trace of the throw (review 2, Minor 2)
      expect(String(warn.mock.calls[0][0])).toContain("the passes' warm in play threw");
      expect(warn.mock.calls[0][1]).toEqual(new Error('context lost'));
      expect(f.sceneTarget).not.toBeNull(); // swapped in a slice
      expect(frames).toBeLessThan(SWAP_WAIT_FRAMES);
      expect(f.hold().passesDue).toBe(true); // the passes stay due: a later compile warms them
      expect(frameOf(f, r).into).toBe(f.sceneTarget);
    } finally {
      quads.mockRestore();
      warn.mockRestore();
      restore();
      hand.restore();
    }
  });
});

test('ledger 168: a scene bound to the Finish is a run in play for the texture bank (inPlay), from bind to unbind; a lend and its restore to nothing bound too', async () => {
  vi.resetModules(); // the Finishes of the tests above stay bound: this one's modules are its own
  const { Finish: OwnFinish } = await import('../../../src/render/gfx/finish');
  const { inPlay } = await import('../../../src/render/gfx/inPlay');
  const fr = fakeRenderer();
  const f = OwnFinish.for(fr.renderer);
  const light: LightShare = { night: 0, dim: 1, sun: 1 };
  expect(inPlay()).toBe(false);
  f.bind(new THREE.Scene(), new THREE.PerspectiveCamera(), light);
  expect(inPlay()).toBe(true);
  f.unbind();
  expect(inPlay()).toBe(false);
  const held = f.lend(new THREE.Scene(), new THREE.PerspectiveCamera(), light); // the graphics test on the title
  expect(inPlay()).toBe(true);
  f.restore(held);
  expect(inPlay()).toBe(false);
});

describe('the soft corner shadows\' noise is seeded (C30), so pictures repeat from load to load', () => {
  /** A GTAO pass as the Finish makes its own (makeChain): 1 x 1, reading a depth texture, so it makes no buffers of its own. */
  const gtaoPass = (): GTAOPass =>
    new GTAOPass(new THREE.Scene(), new THREE.PerspectiveCamera(), 1, 1, { depthTexture: new THREE.DepthTexture(1, 1) });
  const noiseOf = (p: GTAOPass): Uint8Array => (p.pdNoiseTexture.image as { data: Uint8Array }).data;

  test('seedPdNoise: one seed gives the same denoise noise on two passes, byte for byte', () => {
    expect(SEED).toBe(1);
    const a = gtaoPass(), b = gtaoPass(), c = gtaoPass();
    const versionBefore = a.pdNoiseTexture.version;
    const dataBefore = noiseOf(a);
    seedPdNoise(a, SEED);
    seedPdNoise(b, SEED);
    seedPdNoise(c, 2);
    expect(noiseOf(a)).toBe(dataBefore); // rebuilt in place: the texture keeps its array
    expect(noiseOf(a)).toHaveLength(64 * 64 * 4);
    expect(Buffer.from(noiseOf(a)).equals(Buffer.from(noiseOf(b)))).toBe(true);
    expect(Buffer.from(noiseOf(a)).equals(Buffer.from(noiseOf(c)))).toBe(false);
    expect(a.pdNoiseTexture.version).toBeGreaterThan(versionBefore); // needsUpdate (m18): the new bytes are uploaded
    expect(new Set(noiseOf(a)).size).toBeGreaterThan(100); // noise, not a constant
  });

  test('the Finish seeds its own GTAO with SEED: its noise is the same as any pass seeded so', () => {
    const { f } = rig();
    f.apply(finishPlan(high, high, true));
    const own = f.passes!.ao as GTAOPass;
    const ref = gtaoPass();
    seedPdNoise(ref, SEED);
    expect(Buffer.from(noiseOf(own)).equals(Buffer.from(noiseOf(ref)))).toBe(true);
  });
});

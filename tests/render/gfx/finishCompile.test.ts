import * as THREE from 'three';
import { describe, expect, test, vi } from 'vitest';
import { Finish, HELD_KINDS_A_FRAME } from '../../../src/render/gfx/finish';
import { finishPlan } from '../../../src/render/gfx/finishPlan';
import { markPlayFrame } from '../../../src/render/gfx/inPlay';
import { MainWarm } from '../../../src/render/gfx/mainWarm';
import { presetValues } from '../../../src/render/gfx/settings';
import { ShadowWarm } from '../../../src/render/gfx/shadowWarm';
import { fakeRenderer } from '../fakeRenderer';

// compilehole: no compile's promise waits on a frame that never comes, and a lost context never leaves one pending.
// The Finish's own warms (ShadowWarm, MainWarm) run here on the fake renderer, as they would on a real one; each warm
// that draws is logged with where it was drawn: within a frame (Finish.draw) or not (an idle slice).

const desk = { touch: false, shortSide: 1080 };
const low = presetValues('low', desk);
const high = presetValues('high', desk);
const plans = { low: finishPlan(low, low, true), high: finishPlan(high, high, true) };
type Tier = keyof typeof plans;

/** The end of the task: the microtasks queued in it have run. */
const taskEnds = (): Promise<void> => new Promise((go) => setTimeout(go, 0));

/** A mesh of a kind of its own (its own material), casting: a new depth draw and a new main kind. */
const mesh = (): THREE.Mesh => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  m.castShadow = true;
  return m;
};

/** Whether `p` has settled, and how: 'pending' till it does. */
function watch(p: unknown): () => string {
  let state = 'pending';
  (p as Promise<unknown>).then(() => (state = 'resolved'), (e: unknown) => (state = `rejected ${(e as Error).name}`));
  return () => state;
}

/**
 * A run on `tier`'s plan, its shadows on under a casting sun, built: its build's compile, then its first frame drawn, so
 * a compile now is in play (runDrawn). The page's idle slices are given by hand (requestIdleCallback stood in), or with
 * `byHand` false are Node's own (no idle callbacks: a task, as on Safari), and the Finish's clock (Finish.now) is moved
 * by hand; `reads` counts its reads. `log`: each warm that drew, as `frame depth`, `slice main`, and so on.
 */
function built(tier: Tier, byHand = true) {
  const asked: IdleRequestCallback[] = [];
  if (byHand) vi.stubGlobal('requestIdleCallback', (cb: IdleRequestCallback) => asked.push(cb));
  const fr = fakeRenderer();
  const f = Finish.for(fr.renderer);
  const clock = { now: 1000, reads: 0 };
  f.now = () => (clock.reads++, clock.now);
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  scene.add(sun, mesh());
  const camera = new THREE.PerspectiveCamera();
  const light = { night: 0, dim: 1, sun: 1 };
  f.bind(scene, camera, light);
  f.apply(plans[tier]);
  f.setSize(1920, 1080);
  fr.renderer.shadowMap.enabled = true;
  const log: string[] = [];
  let drawing = false;
  const where = (): string => (drawing ? 'frame' : 'slice');
  const depth = ShadowWarm.prototype.warm, main = MainWarm.prototype.warm;
  const spies = [
    vi.spyOn(ShadowWarm.prototype, 'warm').mockImplementation(function (this: ShadowWarm, ...a) {
      const drew = depth.apply(this, a);
      if (drew) log.push(`${where()} depth`);
      return drew;
    }),
    vi.spyOn(MainWarm.prototype, 'warm').mockImplementation(function (this: MainWarm, ...a) {
      const drew = main.apply(this, a);
      if (drew) log.push(`${where()} main ${a[3] === null ? 'canvas' : 'twin'}`);
      return drew;
    }),
  ];
  /**
   * A frame drawn, its time on the Finish's clock `gap` ms after the last, its own draw taking `long` ms. `play`: the
   * game's word that it is a frame of play first (gfx/inPlay's markPlayFrame), as the graphics controller's frame()
   * gives it before every frame Game draws but a held view's, whatever its gap (heldbatch); false for a drawer that
   * never gives it (a look page).
   */
  const frame = (gap = 16, long = 0, play = true): void => {
    clock.now += gap;
    if (play) markPlayFrame();
    drawing = true;
    try {
      f.draw(() => void (clock.now += long));
    } finally {
      drawing = false;
    }
  };
  /** The next idle slice asked for, given (50 ms of it left), and the task it is in ended. */
  const idle = async (): Promise<void> => {
    asked.shift()?.({ didTimeout: false, timeRemaining: () => 50 });
    await taskEnds();
  };
  /** Gives slices while any is asked, `most` at most: how many were given. */
  const idleAll = async (most = 40): Promise<number> => {
    let n = 0;
    for (; n < most && asked.length > 0; n++) await idle();
    return n;
  };
  const end = (): void => {
    f.unbind();
    for (const s of spies) s.mockRestore();
    vi.unstubAllGlobals();
  };
  return { f, fr, scene, camera, light, clock, log, frame, idle, idleAll, asked: () => asked.length, end, ready: async () => {
    f.compile(() => Promise.resolve()); // the build's (Game's compileAll)
    await taskEnds(); // its warms, at the end of the build's task
    frame(); // the run's first frame: a compile from now on is in play
    log.length = 0;
  } };
}

describe('compilehole item 1: a compile in play awaited with no frame drawn after it settles in idle slices alone', () => {
  test('direct route (Low): in play a slice draws nothing; once no frame is in play (NO_PLAY_GAP_MS), a slice warms the depth kinds and lets the compile go; the canvas\'s main kinds wait for the frames, a kind at each frame\'s start, as before', async () => {
    const run = built('low');
    try {
      await run.ready();
      run.scene.add(mesh(), mesh()); // the people's kit lands in play: their depth draw and two main kinds new
      const heard = watch(run.f.compile(() => Promise.resolve()));
      await taskEnds();
      expect([run.log, heard()]).toEqual([[], 'pending']); // nothing within the call
      for (let i = 0; i < 3; i++) await run.idle(); // the last frame just drawn: in play, so a slice takes nothing, and asks again
      expect([run.log, heard()]).toEqual([[], 'pending']);
      run.clock.now += 250; // no frame since (the look page between a show and its shots, a hidden tab)
      await run.idle(); // the gap seen: a frame may begin yet (review 1, I1)
      expect([run.log, heard()]).toEqual([[], 'pending']);
      run.clock.now += 50; // and none has: the frames have stopped
      const slices = await run.idleAll();
      expect(heard()).toBe('resolved');
      expect(slices).toBe(1); // in one slice: its depth kind, then let go
      expect(run.log).toEqual(['slice depth']); // never a main kind outside a frame: its pixel is the canvas's
      expect(run.asked()).toBe(0); // nothing is asked any more: the frames take the rest
      run.frame(250);
      run.frame();
      run.frame();
      expect(run.log).toEqual(['slice depth', 'frame main canvas', 'frame main canvas']); // a kind a frame, as ever
    } finally {
      run.end();
    }
  });

  test('direct route (Low): one slow frame in play (250 ms after the last) is play still: the slice after it lets no compile go, and the frames warm the main kinds before the compile settles', async () => {
    const run = built('low');
    try {
      await run.ready();
      run.scene.add(mesh(), mesh());
      const heard = watch(run.f.compile(() => Promise.resolve()));
      await taskEnds();
      run.frame(250); // a hitch: its start draws the depth kind
      await run.idle(); // just after it: frames are coming
      expect([run.log, heard()]).toEqual([['frame depth'], 'pending']);
      run.frame();
      await run.idle();
      run.frame();
      await taskEnds();
      expect(run.log).toEqual(['frame depth', 'frame main canvas', 'frame main canvas']);
      expect(heard()).toBe('resolved');
    } finally {
      run.end();
    }
  });

  // Review 1, I1: the gap opens in play too, a frame's start being drawnAt. On a weak machine the frame that first draws
  // the people's kit can run 250 ms (its textures' upload, a pipeline built cold), or a long task can follow a frame;
  // the next slice, before the next frame, finds no frame begun for NO_PLAY_GAP_MS. The compile must not go then, with
  // main kinds still cold for the next frame to build.
  for (const [what, hitch] of [
    ['a frame that runs 250 ms', (run: ReturnType<typeof built>) => run.frame(16, 250)],
    ['a long task of 250 ms after a frame', (run: ReturnType<typeof built>) => { run.frame(); run.clock.now += 250; }],
  ] as const) {
    test(`direct route (Low), review 1 I1: ${what} in play lets no compile go; the frames warm its main kinds, a kind a frame, before it settles`, async () => {
      const run = built('low');
      try {
        await run.ready();
        run.scene.add(mesh(), mesh(), mesh()); // the people's kit: a depth kind and three main kinds new
        const heard = watch(run.f.compile(() => Promise.resolve()));
        await taskEnds();
        run.frame(); // its start: the depth kind
        await run.idle();
        hitch(run); // its start (the frame's): the first main kind
        await run.idle(); // the slice after it, before the next frame: the gap seen
        expect([run.log, heard()]).toEqual([['frame depth', 'frame main canvas'], 'pending']);
        for (let i = 0; i < 2; i++) {
          run.frame(); // the next frame begins: play
          await run.idle();
          expect(heard()).toBe(i === 0 ? 'pending' : 'resolved'); // the third main kind's frame ends the warm
        }
        expect(run.log).toEqual(['frame depth', 'frame main canvas', 'frame main canvas', 'frame main canvas']);
      } finally {
        run.end();
      }
    });
  }

  test('direct route (Low), heldbatch: a page that never gives the word of play (a look page) and draws a slow frame (250 ms after the last) takes it for a held redraw: its start warms HELD_KINDS_A_FRAME main kinds at most, each within the frame; the slice after it lets no compile go, and the compile settles only once the frames have warmed the last', async () => {
    const run = built('low');
    try {
      await run.ready();
      for (let i = 0; i < 20; i++) run.scene.add(mesh()); // a depth kind and 20 main kinds new
      const heard = watch(run.f.compile(() => Promise.resolve()));
      await taskEnds();
      const mains = (): number => run.log.filter((e) => e.startsWith('frame main')).length;
      run.frame(16, 0, false); // in play by the gap rule: one step, the depth kind
      await run.idle();
      expect([run.log, heard()]).toEqual([['frame depth'], 'pending']);
      run.frame(250, 0, false); // the slow frame, no word: a batch at its start
      await run.idle(); // the slice after it: the gap not yet seen
      expect([mains(), heard()]).toEqual([HELD_KINDS_A_FRAME, 'pending']);
      for (let left = 20 - HELD_KINDS_A_FRAME; left > 0; left--) {
        expect(heard(), `${left} main kinds cold`).toBe('pending');
        run.frame(16, 0, false); // in play by the gap rule again: one a frame
        await run.idle();
      }
      expect([mains(), heard()]).toEqual([20, 'resolved']);
      expect(run.log.filter((e) => !e.startsWith('frame '))).toEqual([]); // every warm drawn within a frame
    } finally {
      run.end();
    }
  });

  test('direct route (Low), review 1 M2 and I1, where the browser has no idle callbacks (Safari: a task a slice): the watch asks a slice at most once each 16 ms, and a frame that runs 250 ms lets no compile go', async () => {
    const run = built('low', false);
    const ms = (n: number): Promise<void> => new Promise((go) => setTimeout(go, n));
    try {
      await run.ready();
      run.scene.add(mesh(), mesh(), mesh());
      const heard = watch(run.f.compile(() => Promise.resolve()));
      await taskEnds();
      run.frame(); // in play: the watch asks on, taking nothing
      const before = run.clock.reads, wait = 160;
      await ms(wait);
      expect((run.clock.reads - before) / 2).toBeLessThanOrEqual(wait / 16 + 1); // two reads a slice: framesInPlay, quietOnDirect
      run.frame(16, 250);
      await ms(60); // every slice meanwhile sees the gap, and none a frame begun since: the clock stands
      expect([run.log, heard()]).toEqual([['frame depth', 'frame main canvas'], 'pending']);
      run.frame();
      run.frame();
      await ms(30);
      expect([run.log.length, heard()]).toEqual([4, 'resolved']);
    } finally {
      run.end();
    }
  });

  test('direct route (Low): a compile in play with nothing new (the look page\'s second view of one stage: a lamp lit, no mesh new) settles at once, no frame and no slice asked (fix ii)', async () => {
    const run = built('low');
    try {
      await run.ready();
      const heard = watch(run.f.compile(() => Promise.resolve()));
      await taskEnds();
      expect([heard(), run.asked(), run.log]).toEqual(['resolved', 0, []]);
    } finally {
      run.end();
    }
  });

  test('passes route (High): the same compile settles in slices alone, its main kinds into the scene target\'s twin; this held before compilehole, and is why High never hung', async () => {
    const run = built('high');
    try {
      await run.ready();
      run.scene.add(mesh(), mesh());
      const heard = watch(run.f.compile(() => Promise.resolve()));
      await taskEnds();
      run.clock.now += 250;
      await run.idleAll();
      expect(heard()).toBe('resolved');
      expect(run.log).toEqual(['slice depth', 'slice main twin', 'slice main twin']);
    } finally {
      run.end();
    }
  });

  for (const tier of ['low', 'high'] as const) {
    test(`${tier}: a compile in play still waiting when the Finish is lent (the graphics test) settles after its restore in slices alone, with no frame drawn`, async () => {
      const run = built(tier);
      try {
        await run.ready();
        run.scene.add(mesh());
        const heard = watch(run.f.compile(() => Promise.resolve()));
        await taskEnds();
        const held = run.f.lend(new THREE.Scene(), new THREE.PerspectiveCamera(), run.light); // before any slice of it
        await run.idleAll(); // slices while lent: nothing of the run's
        expect([heard(), run.log]).toEqual(['pending', []]);
        run.f.restore(held); // nothing was compiled while lent: no compile carries it on
        run.clock.now += 250; // and the run draws no frame
        await run.idle();
        run.clock.now += 50;
        await run.idleAll();
        expect(heard()).toBe('resolved');
      } finally {
        run.end();
      }
    });
  }
});

describe('compilehole item 3: a lost context settles the compile waiting on it, and the Finish recovers', () => {
  const never = (): Promise<unknown> => new Promise(() => {}); // three 0.187's compileAsync on a lost context

  for (const tier of ['low', 'high'] as const) {
    test(`${tier} (a): a compile in flight rejects with ContextLost when the canvas loses its context, in play or in the build; one asked while lost rejects at once; once restored a compile settles as ever`, async () => {
      const run = built(tier);
      try {
        const build = watch(run.f.compile(never)); // the build's, before the first frame
        await taskEnds();
        run.frame();
        run.scene.add(mesh());
        const inPlay = watch(run.f.compile(never));
        await taskEnds();
        expect([build(), inPlay()]).toEqual(['pending', 'pending']);
        run.fr.fire('webglcontextlost');
        await taskEnds();
        expect([build(), inPlay()]).toEqual(['rejected ContextLost', 'rejected ContextLost']);
        const whileLost = watch(run.f.compile(() => Promise.resolve())); // the kit landing under the cover
        await taskEnds();
        expect(whileLost()).toBe('rejected ContextLost');
        run.fr.fire('webglcontextrestored');
        run.f.contextRestored(); // the scene kit's listener
        const after = watch(run.f.compile(() => Promise.resolve()));
        await taskEnds();
        run.clock.now += 250;
        await run.idleAll();
        for (let i = 0; i < 6; i++) run.frame(); // the run draws again: the warm a kind a frame on the direct route
        await run.idleAll();
        expect(after()).toBe('resolved');
      } finally {
        run.end();
      }
    });

    test(`${tier} (b): the warm in play parked behind a compile the loss left in flight runs again once restored: its main kinds drawn, and a later compile settles`, async () => {
      const run = built(tier);
      try {
        await run.ready();
        run.scene.add(mesh());
        void (run.f.compile(never) as Promise<unknown>).catch(() => {}); // its loss is (a)'s
        await taskEnds();
        for (let i = 0; i < 4; i++) {
          run.frame();
          await run.idleAll();
        }
        expect(run.log.filter((e) => e.includes('main'))).toEqual([]); // parked: its programs may still be compiling
        run.fr.fire('webglcontextlost');
        await taskEnds();
        run.fr.fire('webglcontextrestored');
        run.f.contextRestored();
        run.log.length = 0;
        const later = watch(run.f.compile(() => Promise.resolve()));
        await taskEnds();
        for (let i = 0; i < 8; i++) {
          run.frame();
          await run.idleAll();
        }
        expect(run.log.filter((e) => e.includes('main')).length).toBeGreaterThanOrEqual(2); // every kind new again: the run's and the kit's
        expect(later()).toBe('resolved');
      } finally {
        run.end();
      }
    });
  }
});

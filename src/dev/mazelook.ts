import * as THREE from 'three';
import { PAINT_NAMES } from '../render/gfx/painters';
import { presetValues, type GraphicsValues, type Preset } from '../render/gfx/settings';
import { sessionSurfaces } from '../render/gfx/surfaces';
import { pageBankDeps, startSessionBank } from '../render/gfx/textureBank';
import { setWindTime } from '../render/gfx/wind';
import { VIEW_FOV, createRenderer, createScene, type SceneKit } from '../render/scene';
import { applySky, skyAt } from '../render/sky';
import type { Exhibit } from './exhibit';
import { LOOK_DEVICE, LOOK_TIMES, lookWaitMs, type LookTime } from './look';
import { OneStage, compileInSky } from './lookSky';
import { MAZE_TIMES, mazeViewTime, mazeViews } from './mazeViews';
import { MaskPass, maskMeshes, maskObject } from './lookMask';
import { boxCorners, maskStats, readRegion, rectOf, type RegionReading } from './regions';
import { lumaOf, shotPreset } from './shots';

// The maze look page (mazelook.html; the build keeps only index.html): one exhibit of stage 3's maze builders at a time, in
// the game's own light and shadows (createScene, the sky), at afternoon, dusk, night and night with the lantern lit. Reached
// at /?look=maze on the dev server (look.ts's rewrite), so scripts/shots.mjs shoots it unchanged: with ?shots=1&preset=<p>
// it speaks the shots protocol, one `SHOT <exhibit>-<time> {luma, calls, triangles, settled}` per view (?only=<view,view>
// picks some; settled is whether every texture and load it waited for was in; an exhibit with regions adds regions: {name:
// {mean, p10, rgb, px} | null}, each region's pixels at the frame's full size, a disc region's the ellipse inscribed in its
// rect, a mask region's its object's own silhouette less a 1 px rim from one extra render of it alone (lookMask.ts), with
// all, bounds and centre, regions.ts), then `SHOTS done`, or `SHOTS failed <why>`. It waits ?wait=<s> seconds at most for
// them (30 by default). There is no ground slab: an exhibit brings its own floor. The scene tells every aware thing where
// the eye is before each draw (Aware.eye), the values as it joins and the sky at each applySky. Without shots=1 it shows the
// first exhibit; T changes the light, E the exhibit.

/** Frames drawn before a view is read: the wind moves on, and late textures and shaders are in. */
const VIEW_FRAMES = 30;
/** The wind's time step per frame, as seconds. */
const WIND_STEP = 1 / 60;
/** The luma is read from the frame drawn small, into a canvas this size. */
const LUMA_W = 96;
const LUMA_H = 54;

const app = document.getElementById('app')!;
const label = document.getElementById('label')!;
const search = location.search;
const params = new URLSearchParams(search);
const shooting = params.get('shots') === '1';

const nextFrame = (): Promise<number> => new Promise((resolve) => requestAnimationFrame(resolve));
const oneLine = (e: unknown): string => (e instanceof Error ? e.message : String(e)).replace(/\s+/g, ' ').trim() || 'no reason given';

function onIdle(fn: () => void, timeout: number): void {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(() => fn(), { timeout });
  else setTimeout(fn, 0);
}

const modules = import.meta.glob<{ default: Exhibit }>('./mazeExhibits/*.ts', { eager: true });
const exhibits: Exhibit[] = Object.entries(modules)
  .map(([path, m]) => {
    const file = /\/([^/]+)\.ts$/.exec(path)![1];
    if (m.default.name !== file) throw new Error(`exhibit ${path} is named '${m.default.name}', not '${file}'`);
    return m.default;
  })
  .sort((a, b) => a.name.localeCompare(b.name));

/**
 * One exhibit's scene: the kit and the exhibit's root. The scene tells the root's aware things the values as they join it,
 * the sky at each applySky and where the eye is before each draw (the scene hooks).
 */
interface Stage {
  exhibit: Exhibit;
  view: SceneKit;
  /** What the exhibit built: a mask region's path starts here. */
  root: THREE.Object3D;
  dispose(): void;
}

async function run(): Promise<void> {
  const preset: Preset | null = shotPreset(`?shots=1&preset=${params.get('preset') ?? 'high'}`);
  if (preset === null) throw new Error(`no such preset '${params.get('preset')}'`);
  const paintWait = lookWaitMs(params.get('wait'));
  const values: Readonly<GraphicsValues> = presetValues(preset, LOOK_DEVICE);

  const renderer = createRenderer(app);
  // The painted textures, got ready as the game gets them (honouring ?nocache=1 and ?noworker=1), so the ground is the game's.
  const bank = startSessionBank(pageBankDeps(
    () => new Promise<void>((done) => onIdle(done, 100)),
    () => renderer.info.render.frame,
    search,
  ));
  const prepared = bank.prepare(PAINT_NAMES);
  // The texture sets the exhibits wear, on that bank and its one worker, at the preset's Texture quality, told before
  // anything is built; the renderer uploads again any the page frees.
  const surfaces = sessionSurfaces();
  surfaces.setQuality(values.textures);
  surfaces.useRenderer(renderer);

  // One stage at a time, as the engine has one kit per renderer: createScene binds the renderer's Finish to its scene and
  // dispose unbinds it, so a stage made beside another would leave the first drawn through the second's.
  const stages = new OneStage<Stage>();
  const stageOf = (exhibit: Exhibit): Stage => stages.switchTo(exhibit.name, () => {
    const view = createScene(renderer, values);
    const root = exhibit.build({ values });
    view.scene.add(root);
    return { exhibit, view, root, dispose: () => view.dispose() };
  });

  /** Draws `stage`'s frame: the scene tells its aware things where the eye is first. */
  const draw = (stage: Stage): void => stage.view.draw();

  /**
   * Puts `stage` in the light of `time` (the lantern lit or not) and the camera at its exhibit's eye; its shaders are
   * compiled when this resolves.
   */
  const show = async (stage: Stage, time: LookTime, lantern: boolean): Promise<void> => {
    const { view, exhibit } = stage;
    const sky = skyAt(LOOK_TIMES[time]);
    applySky(sky, view.lights, view.scene);
    view.sunDir.copy(sky.sunDir);
    view.fitFarToFog(sky.fogFar);
    view.setLantern(lantern);
    view.followShadow(exhibit.target[0], exhibit.target[2]);
    const [x, y, z] = exhibit.eye, [lookX, lookY, lookZ] = exhibit.target;
    view.placeCamera({ x, y, z, lookX, lookY, lookZ, fov: exhibit.fov ?? VIEW_FOV });
    await compileInSky(view, sky);
  };

  if (!shooting) return interactive(stageOf, show, draw);

  const names = exhibits.map((e) => e.name);
  const wanted = mazeViews(names, params.get('only'));
  const exhibitOf = (view: string): Exhibit => exhibits.find((e) => e.name === view.slice(0, view.lastIndexOf('-')))!;

  /**
   * Waits for the painted textures, the texture sets the stage's exhibit asked for and whatever its build started (its
   * settled(), if it has one), drawing the stage meanwhile: the pacer hands their bytes over only as frames are drawn.
   * The bank is the session's, so after the first exhibit it is short. Resolves with whether they were all in in time.
   */
  const settle = async (stage: Stage): Promise<boolean> => {
    const until = performance.now() + paintWait;
    let painted = false;
    void Promise.all([prepared, surfaces.settled(), stage.exhibit.settled?.()])
      .then(() => { painted = true; })
      .catch((e: unknown) => console.error('[shiftwall] look: a load the shot waits for failed; shooting what has arrived when the wait is up', e));
    while (!painted && performance.now() < until) {
      await nextFrame();
      draw(stage);
    }
    if (!painted) console.warn(`[shiftwall] look: the textures and the exhibit's loads were not all in after ${paintWait / 1000} s; shooting what has arrived`);
    return painted;
  };

  const small = Object.assign(document.createElement('canvas'), { width: LUMA_W, height: LUMA_H });
  const ctx = small.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2D canvas to read the luma with');
  // The regions are read at the frame's full size, from a canvas made when an exhibit first asks for one.
  let full: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null = null;
  let masks: MaskPass | null = null;
  /**
   * The exhibit's regions as the last frame shows them: each region's eight corners projected with the camera, and the
   * pixels in their box read; a mask region's where its object alone draws (one extra render into a target of its own,
   * after the frame's pixels are read), with its centre pixel at the object's origin.
   */
  const regionsOf = (stage: Stage, regions: NonNullable<Exhibit['regions']>): Record<string, RegionReading | null> => {
    const source = renderer.domElement;
    const { width: w, height: h } = source;
    if (!full) {
      const canvas = document.createElement('canvas');
      const c = canvas.getContext('2d', { willReadFrequently: true });
      if (!c) throw new Error('no 2D canvas to read the regions with');
      full = { canvas, ctx: c };
    }
    if (full.canvas.width !== w || full.canvas.height !== h) Object.assign(full.canvas, { width: w, height: h });
    full.ctx.drawImage(source, 0, 0, w, h);
    const { data } = full.ctx.getImageData(0, 0, w, h);
    const camera = stage.view.camera;
    camera.updateMatrixWorld();
    const out: Record<string, RegionReading | null> = {};
    for (const r of regions) {
      const corners = boxCorners(r.min, r.max).map((p) => {
        const v = new THREE.Vector3(...p).project(camera);
        return [v.x, v.y, v.z] as [number, number, number];
      });
      const rect = rectOf(corners, w, h);
      if (r.mask) {
        const o = maskObject(stage.root, r.mask);
        if (!o) throw new Error(`${stage.exhibit.name}: no ${r.mask.join(' / ')} for the region ${r.name}`);
        masks ??= new MaskPass(renderer);
        const mask = masks.read(stage.view.scene, camera, maskMeshes(o));
        const c = o.getWorldPosition(new THREE.Vector3()).project(camera);
        const at: [number, number] | null = c.z <= 1 ? [Math.floor(((c.x + 1) / 2) * w), Math.floor(((1 - c.y) / 2) * h)] : null;
        out[r.name] = rect && maskStats(data, w, h, rect, mask, at);
      } else {
        out[r.name] = rect && readRegion(r, data, w, h, rect);
      }
    }
    return out;
  };
  let seconds = 0;
  let settled: Stage | null = null;
  let inTime = false;
  for (const name of wanted) {
    // The views run exhibit by exhibit: a new exhibit's stage is made only once the last one's is disposed, and waits for its
    // own textures and sets before its first shot.
    const stage = stageOf(exhibitOf(name));
    const { time, lantern } = mazeViewTime(name);
    await show(stage, time, lantern);
    if (settled !== stage) {
      inTime = await settle(stage);
      settled = stage;
    }
    for (let i = 0; i < VIEW_FRAMES; i++) {
      await nextFrame();
      setWindTime((seconds += WIND_STEP));
      draw(stage);
    }
    // Read in the task of the frame just drawn, before the browser clears the buffer.
    ctx.drawImage(renderer.domElement, 0, 0, LUMA_W, LUMA_H);
    const { calls, triangles } = renderer.info.render;
    const regions = stage.exhibit.regions;
    const reading = {
      ...lumaOf(ctx.getImageData(0, 0, LUMA_W, LUMA_H).data), calls, triangles, settled: inTime,
      ...(regions?.length ? { regions: regionsOf(stage, regions) } : {}),
    };
    let taken = false;
    const win = window as unknown as { __shotTaken?: () => void };
    win.__shotTaken = () => {
      win.__shotTaken = undefined;
      taken = true;
    };
    console.log(`SHOT ${name} ${JSON.stringify(reading)}`);
    while (!taken) { // the same frame, drawn again, until the picture is taken
      await nextFrame();
      draw(stage);
    }
  }
}

/**
 * Without shots=1: the first exhibit, the wind moving, T for the next light, E for the next exhibit. Switching exhibit
 * disposes the stage on show and makes the next one (one stage at a time); keys pressed meanwhile are ignored.
 */
async function interactive(
  stageOf: (e: Exhibit) => Stage,
  show: (s: Stage, t: LookTime, lantern: boolean) => Promise<void>,
  draw: (s: Stage) => void,
): Promise<void> {
  let e = 0, t = 0;
  let stage: Stage | null = null; // null while a switch is under way
  let busy = false;
  const apply = async (): Promise<void> => {
    busy = true;
    try {
      stage = null;
      const next = stageOf(exhibits[e]);
      const name = `${next.exhibit.name}-${MAZE_TIMES[t]}`;
      label.textContent = `${name}  (T: light, E: exhibit)`;
      const { time, lantern } = mazeViewTime(name);
      await show(next, time, lantern);
      stage = next;
    } finally {
      busy = false;
    }
  };
  await apply();
  addEventListener('keydown', (ev) => {
    if (busy) return;
    if (ev.key === 't' || ev.key === 'T') t = (t + 1) % MAZE_TIMES.length;
    else if (ev.key === 'e' || ev.key === 'E') e = (e + 1) % exhibits.length;
    else return;
    void apply();
  });
  const timer = new THREE.Timer();
  timer.connect(document);
  let seconds = 0;
  const loop = (now: number): void => {
    timer.update(now);
    setWindTime((seconds += Math.min(timer.getDelta(), 0.1)));
    if (stage) draw(stage);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

addEventListener('error', (ev) => console.log(`SHOTS failed ${oneLine(ev.error ?? ev.message)}`));
run().then(
  () => { if (shooting) console.log('SHOTS done'); },
  (e) => console.log(`SHOTS failed ${oneLine(e)}`),
);

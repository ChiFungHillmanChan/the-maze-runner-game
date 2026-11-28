import * as THREE from 'three';
import { CONFIG } from '../config';
import { awareIn } from '../render/gfx/aware';
import { PAINT_NAMES } from '../render/gfx/painters';
import { presetValues, type GraphicsValues, type Preset } from '../render/gfx/settings';
import { sessionSurfaces } from '../render/gfx/surfaces';
import { pageBankDeps, startSessionBank } from '../render/gfx/textureBank';
import { setWindTime } from '../render/gfx/wind';
import { VIEW_FOV, createRenderer, createScene, type SceneKit } from '../render/scene';
import { applySky, skyAt } from '../render/sky';
import { TEXTURE_METRES, makeTextures } from '../render/textures';
import type { Exhibit } from './exhibit';
import { LOOK_DEVICE, LOOK_TIMES, LOOK_TIME_NAMES, lookViews, type LookTime } from './look';
import { lumaOf, shotPreset } from './shots';

// The dev look page (baselook.html; the build keeps only index.html): one exhibit of the base's builders at a time, on the
// game's ground, in the game's own light and shadows (createScene, the sky), at afternoon, dusk and night. Reached at
// /?look=1 on the dev server (look.ts's rewrite), so scripts/shots.mjs shoots it unchanged: with ?shots=1&preset=<p> it
// speaks the shots protocol, one `SHOT <exhibit>-<time> {luma, calls, triangles}` per view (?only=<view,view> picks some),
// then `SHOTS done`, or `SHOTS failed <why>`. Without shots=1 it shows the first exhibit; T changes the time, E the exhibit.

/** Frames drawn before a view is read: the wind moves on, and late textures and shaders are in. */
const VIEW_FRAMES = 30;
/** The wind's time step per frame, as seconds. */
const WIND_STEP = 1 / 60;
/** The longest the page waits for the painted textures and texture sets before it shoots with what has arrived. */
const PAINT_WAIT_MS = 30_000;
/** The luma is read from the frame drawn small, into a canvas this size. */
const LUMA_W = 96;
const LUMA_H = 54;
/** Half the yard's side in metres, as maze.ts lays the yard's grass. The ground slab reaches 20 m beyond it all round. */
const YARD_HALF = ((CONFIG.YARD_MAX - CONFIG.YARD_MIN + 1) * CONFIG.CELL) / 2;
const SLAB = 2 * YARD_HALF + 40;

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

const modules = import.meta.glob<{ default: Exhibit }>('./exhibits/*.ts', { eager: true });
const exhibits: Exhibit[] = Object.entries(modules)
  .map(([path, m]) => {
    const file = /\/([^/]+)\.ts$/.exec(path)![1];
    if (m.default.name !== file) throw new Error(`exhibit ${path} is named '${m.default.name}', not '${file}'`);
    return m.default;
  })
  .sort((a, b) => a.name.localeCompare(b.name));

/** One exhibit's scene: the kit, the ground slab and the exhibit's root. */
interface Stage {
  exhibit: Exhibit;
  view: SceneKit;
  aware: ReturnType<typeof awareIn>;
}

async function run(): Promise<void> {
  const preset: Preset | null = shotPreset(`?shots=1&preset=${params.get('preset') ?? 'high'}`);
  if (preset === null) throw new Error(`no such preset '${params.get('preset')}'`);
  const values: Readonly<GraphicsValues> = presetValues(preset, LOOK_DEVICE);

  const renderer = createRenderer(app);
  // The painted textures, got ready as the game gets them (honouring ?nocache=1 and ?noworker=1), so the ground is the game's.
  const bank = startSessionBank(pageBankDeps(
    () => new Promise<void>((done) => onIdle(done, 100)),
    () => renderer.info.render.frame,
    search,
  ));
  const prepared = bank.prepare(PAINT_NAMES);
  const tex = makeTextures();
  // The texture sets the exhibits wear, on that bank and its one worker, at the preset's Texture quality, told before
  // anything is built; the renderer uploads again any the page frees.
  const surfaces = sessionSurfaces();
  surfaces.setQuality(values.textures);
  surfaces.useRenderer(renderer);

  const stages = new Map<string, Stage>();
  const stageOf = (exhibit: Exhibit): Stage => {
    let stage = stages.get(exhibit.name);
    if (stage) return stage;
    const view = createScene(renderer, values);
    const geo = new THREE.PlaneGeometry(SLAB, SLAB).rotateX(-Math.PI / 2);
    const uv = geo.getAttribute('uv');
    const tiles = SLAB / TEXTURE_METRES.grass;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * tiles, uv.getY(i) * tiles);
    const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex.grass, roughness: 1 }));
    ground.receiveShadow = true;
    ground.name = 'ground';
    const root = exhibit.build({ values });
    view.scene.add(ground, root);
    stage = { exhibit, view, aware: awareIn(root) };
    stages.set(exhibit.name, stage);
    return stage;
  };

  /** Puts `stage` in the light of `time` and the camera at its exhibit's eye; its shaders are compiled when this resolves. */
  const show = async (stage: Stage, time: LookTime): Promise<void> => {
    const { view, exhibit, aware } = stage;
    const sky = skyAt(LOOK_TIMES[time]);
    applySky(sky, view.lights, view.scene);
    view.sunDir.copy(sky.sunDir);
    view.fitFarToFog(sky.fogFar);
    view.followShadow(exhibit.target[0], exhibit.target[2]);
    for (const a of aware) {
      a.graphics?.(values);
      a.sky?.(sky);
    }
    const [x, y, z] = exhibit.eye, [lookX, lookY, lookZ] = exhibit.target;
    view.placeCamera({ x, y, z, lookX, lookY, lookZ, fov: VIEW_FOV });
    await view.compile();
  };

  if (!shooting) return interactive(stageOf, show);

  const names = exhibits.map((e) => e.name);
  const wanted = lookViews(names, params.get('only'));
  /** A view's exhibit, built once, and its time of day. */
  const viewOf = (name: string): { stage: Stage; time: LookTime } => {
    const cut = name.lastIndexOf('-');
    return { stage: stageOf(exhibits.find((e) => e.name === name.slice(0, cut))!), time: name.slice(cut + 1) as LookTime };
  };
  // Every view's exhibit is built before the first shot, so each set it wears is asked for now and in by then.
  for (const name of wanted) viewOf(name);
  // The first view, drawn while the textures and sets arrive: the pacer hands their bytes over only as frames are drawn.
  const first = viewOf(wanted[0]);
  await show(first.stage, first.time);
  const until = performance.now() + PAINT_WAIT_MS;
  let painted = false;
  void Promise.all([prepared, surfaces.settled()]).then(() => { painted = true; });
  while (!painted && performance.now() < until) {
    await nextFrame();
    first.stage.view.draw();
  }
  if (!painted) console.warn(`[shiftwall] look: the textures were not all in after ${PAINT_WAIT_MS / 1000} s; shooting what has arrived`);

  const small = Object.assign(document.createElement('canvas'), { width: LUMA_W, height: LUMA_H });
  const ctx = small.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2D canvas to read the luma with');
  let seconds = 0;
  for (const name of wanted) {
    const { stage, time } = viewOf(name);
    await show(stage, time);
    for (let i = 0; i < VIEW_FRAMES; i++) {
      await nextFrame();
      setWindTime((seconds += WIND_STEP));
      stage.view.draw();
    }
    // Read in the task of the frame just drawn, before the browser clears the buffer.
    ctx.drawImage(renderer.domElement, 0, 0, LUMA_W, LUMA_H);
    const { calls, triangles } = renderer.info.render;
    const reading = { ...lumaOf(ctx.getImageData(0, 0, LUMA_W, LUMA_H).data), calls, triangles };
    let taken = false;
    const win = window as unknown as { __shotTaken?: () => void };
    win.__shotTaken = () => {
      win.__shotTaken = undefined;
      taken = true;
    };
    console.log(`SHOT ${name} ${JSON.stringify(reading)}`);
    while (!taken) { // the same frame, drawn again, until the picture is taken
      await nextFrame();
      stage.view.draw();
    }
  }
}

/** Without shots=1: the first exhibit, the wind moving, T for the next time of day, E for the next exhibit. */
async function interactive(
  stageOf: (e: Exhibit) => Stage,
  show: (s: Stage, t: LookTime) => Promise<void>,
): Promise<void> {
  let e = 0, t = 0;
  let stage = stageOf(exhibits[e]);
  const apply = async (): Promise<void> => {
    stage = stageOf(exhibits[e]);
    label.textContent = `${stage.exhibit.name} · ${LOOK_TIME_NAMES[t]}  (T: time, E: exhibit)`;
    await show(stage, LOOK_TIME_NAMES[t]);
  };
  await apply();
  addEventListener('keydown', (ev) => {
    if (ev.key === 't' || ev.key === 'T') t = (t + 1) % LOOK_TIME_NAMES.length;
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
    stage.view.draw();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

addEventListener('error', (ev) => console.log(`SHOTS failed ${oneLine(ev.error ?? ev.message)}`));
run().then(
  () => { if (shooting) console.log('SHOTS done'); },
  (e) => console.log(`SHOTS failed ${oneLine(e)}`),
);

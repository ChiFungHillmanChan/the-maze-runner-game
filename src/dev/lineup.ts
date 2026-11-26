import * as THREE from 'three';
import { BODY_IDS, type Palette } from '../people/bodies';
import { HOLD_LAST, figureYaw, loadCharacters, makePerson, type CharacterKit, type Motion } from '../render/characters';
import { createRenderer, createScene } from '../render/scene';
import { applySky, skyAt } from '../render/sky';
import { TEXTURE_METRES, makeTextures } from '../render/textures';

// A dev-only look page (lineup.html; the build keeps only index.html): the sixteen bodies in two rows on the game's
// grass, in its noon light and shadows, each tinted with a sample palette, playing one motion together. The camera
// stands 5 m or 15 m from the front row. window.lineup drives it from a script and reads the draw calls.

/** Sample palettes, one per body: natural skin and hair, muted clothes. Task 4 gives the cast their own. */
const SKIN = [0xf1d3bc, 0x8a5a3a, 0xe0b896, 0x5a3622, 0xc89a72, 0xa87650, 0x6b4128, 0xd8a982];
const HAIR = [0x1c1410, 0x6a4426, 0xc8a060, 0x3b2616, 0x8e4a22, 0x9a9a94, 0x2a1a10, 0xb07a40];
const SHIRT = [0x6b7a4a, 0x4e6070, 0x9a5a3a, 0xc8b898, 0x7a3a34, 0x5a6a5a, 0x46506a, 0x8a7a5a];
const TROUSERS = [0x3e3a34, 0x4a4e58, 0x5a4a38, 0x36404a, 0x6a5e4a, 0x2e2e30, 0x4a5240, 0x5e4e44];
const ACCENT = [0x5a3a22, 0x3a2a1e, 0x7a6a50, 0x2a2a2a, 0x8a6a3a, 0x4a3a2e, 0x6a4a2a, 0x30302a];
const paletteFor = (i: number): Palette => ({
  skin: SKIN[i % 8],
  hair: HAIR[(i * 3 + 1) % 8],
  shirt: SHIRT[(i * 5 + 2) % 8],
  trousers: TROUSERS[(i * 3 + 5) % 8],
  accent: ACCENT[(i * 7 + 3) % 8],
});

const MOTIONS: [Motion, string][] = [['idle', 'Idle'], ['walk', 'Walk'], ['crouchWalk', 'Crouch walk'], ['lie', 'Lie']];
const DISTANCES = [5, 15];
/** The figures' facing, as the player's yaw: toward the camera, three-quarter, side on. */
const FACINGS: [string, number][] = [['Front', Math.PI], ['Three-quarter', Math.PI - 0.7], ['Side', Math.PI / 2]];
const SPACING = 1.3;
const ROW_GAP = 2.2;
const EYE = 1.6;

interface LineupApi {
  ready: Promise<void>;
  setMotion(m: Motion): void;
  setDistance(metres: number): void;
  setFacing(yaw: number): void;
  /** The last frame's draw calls and triangles (renderer.info.render), and the figures drawn. */
  stats(): { calls: number; triangles: number; figures: number };
}

declare global {
  interface Window { lineup?: LineupApi }
}

const app = document.getElementById('app')!;
const panel = document.getElementById('panel')!;
const renderer = createRenderer(app, 'high');
const view = createScene(renderer, 'high');
const { scene, camera } = view;

const noon = skyAt({ day: 1, phase: 'day', t: 300 });
applySky(noon, view.lights, scene);
view.sunDir.copy(noon.sunDir);
view.fitFarToFog(noon.fogFar);
view.followShadow(0, -ROW_GAP / 2);

const tex = makeTextures();
const size = 2 * noon.fogFar; // its edge lies in the fog
const grassGeo = new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2);
const uv = grassGeo.getAttribute('uv');
for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * size) / TEXTURE_METRES.grass, (uv.getY(i) * size) / TEXTURE_METRES.grass);
const grass = new THREE.Mesh(grassGeo, new THREE.MeshStandardMaterial({ map: tex.grass, roughness: 1 }));
grass.receiveShadow = true;
scene.add(grass);

interface Figure { root: THREE.Object3D; mixer: THREE.AnimationMixer; offset: number }
const figures: Figure[] = [];
let kit: CharacterKit | null = null;
let motion: Motion = 'idle';
let distance = DISTANCES[0];
let facing = FACINGS[0][1];

function place(): void {
  camera.position.set(0, EYE, distance);
  camera.lookAt(0, 0.9, -ROW_GAP / 2);
}

function play(): void {
  for (const f of figures) {
    f.mixer.stopAllAction();
    const clip = kit?.clips.get(motion) ?? kit?.clips.get('idle');
    if (!clip) continue;
    const action = f.mixer.clipAction(clip);
    if (HOLD_LAST.has(motion)) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    action.play();
    // Out of step, so sixteen walkers do not march; a held motion starts together so it can be seen to land.
    f.mixer.setTime(HOLD_LAST.has(motion) ? 0 : f.offset);
  }
}

const buttons: { group: string; key: string; el: HTMLButtonElement }[] = [];
function button(group: string, key: string, label: string, onClick: () => void): void {
  const el = document.createElement('button');
  el.textContent = label;
  el.addEventListener('click', onClick);
  buttons.push({ group, key, el });
  panel.append(el);
}
/** Marks the button `key` of `group` pressed and the rest of its group not, whether a click or a script chose it. */
function press(group: string, key: string): void {
  for (const b of buttons) if (b.group === group) b.el.setAttribute('aria-pressed', String(b.key === key));
}
const gap = () => panel.append(Object.assign(document.createElement('span'), { className: 'gap' }));

const api: LineupApi = {
  ready: Promise.resolve(),
  setMotion(m) { motion = m; press('motion', m); play(); },
  setDistance(metres) { distance = metres; press('distance', String(metres)); place(); },
  setFacing(yaw) {
    facing = yaw;
    press('facing', String(yaw));
    for (const f of figures) f.root.rotation.y = figureYaw(yaw);
  },
  stats: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, figures: figures.length }),
};

for (const [m, label] of MOTIONS) button('motion', m, label, () => api.setMotion(m));
gap();
for (const d of DISTANCES) button('distance', String(d), `${d} m`, () => api.setDistance(d));
gap();
for (const [label, yaw] of FACINGS) button('facing', String(yaw), label, () => api.setFacing(yaw));
const stats = Object.assign(document.createElement('span'), { id: 'stats', textContent: 'loading…' });
panel.append(stats);
press('motion', motion);
press('distance', String(distance));
press('facing', String(facing));

api.ready = loadCharacters(`${import.meta.env.BASE_URL}characters/`, BODY_IDS).then((k) => {
  kit = k;
  BODY_IDS.forEach((id, i) => {
    const row = Math.floor(i / 8), col = i % 8;
    const root = makePerson(k.bodies.get(id)!, paletteFor(i));
    root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    // The back row stands between the front row's figures, so every one of them can be seen.
    root.position.set((col - 3.5 + row * 0.5) * SPACING, 0, -row * ROW_GAP);
    root.rotation.y = figureYaw(facing);
    scene.add(root);
    figures.push({ root, mixer: new THREE.AnimationMixer(root), offset: i * 0.137 });
  });
  play();
});
window.lineup = api;

place();
const timer = new THREE.Timer();
timer.connect(document);
let shown = 0;
renderer.setAnimationLoop((now) => {
  timer.update(now);
  const dt = Math.min(timer.getDelta(), 0.1);
  for (const f of figures) f.mixer.update(dt);
  renderer.render(scene, camera);
  shown += dt;
  if (shown > 0.5 && kit) {
    shown = 0;
    const s = api.stats();
    stats.textContent = `${s.figures} figures · ${s.calls} draw calls · ${s.triangles} triangles`;
  }
});

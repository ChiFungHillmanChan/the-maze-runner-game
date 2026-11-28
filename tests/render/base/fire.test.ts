import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import { FIRE_BED, FIRE_GLOW, FIRE_MOTION, FX, MOTE_LEVEL, buildFireFx, darkness, mistLevel, moteLevel } from '../../../src/render/base/fire';
import { LOOK_TIMES } from '../../../src/dev/look';
import { awareIn } from '../../../src/render/gfx/aware';
import { Surfaces } from '../../../src/render/gfx/surfaces';
import { WIND, setWindTime } from '../../../src/render/gfx/wind';
import { skyAt } from '../../../src/render/sky';
import { HIGH, LOW, drawCost, tell, tellSky } from '../drawCost';

const AT = { fire: { x: 12, y: 0, z: 12 }, chimneys: [{ x: 0, y: 6, z: -20 }, { x: 20, y: 6, z: 0 }] };
const surfaces = new Surfaces('high', null);
const fx = buildFireFx(AT, surfaces);

const meshes = (root: THREE.Object3D): THREE.InstancedMesh[] => {
  const out: THREE.InstancedMesh[] = [];
  root.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) out.push(o as THREE.InstancedMesh); });
  return out;
};
const named = (root: THREE.Object3D, name: string): THREE.InstancedMesh => root.getObjectByName(name) as THREE.InstancedMesh;
const mat = (m: THREE.Object3D): THREE.ShaderMaterial => (m as THREE.Mesh).material as THREE.ShaderMaterial;
const uniform = <T>(m: THREE.Object3D, name: string): T => mat(m).uniforms[name].value as T;
/** The brightest channel of the flames' colour, in linear light: what passes the bloom's threshold. */
const brightest = (m: THREE.Object3D): number => { const c = uniform<THREE.Color>(m, 'uColor'); return Math.max(c.r, c.g, c.b); };
const hazeColour = (root: THREE.Object3D): THREE.Color => uniform<THREE.Color>(named(root, 'fireHaze'), 'uHaze');
const mistAlpha = (root: THREE.Object3D): number => uniform<number>(named(root, 'fireHaze'), 'uMist');
const hazeDark = (root: THREE.Object3D): number => uniform<number>(named(root, 'fireHaze'), 'uDark');
const moteAlpha = (root: THREE.Object3D): number => uniform<number>(named(root, 'fireSparks'), 'uMote');
const attr = (m: THREE.Object3D, name: string): THREE.BufferAttribute => (m as THREE.Mesh).geometry.getAttribute(name) as THREE.BufferAttribute;

test('three draws on high, two on low, none casting; nothing is hidden to get there (Review Focus 3)', () => {
  tell(fx, HIGH);
  expect(drawCost(fx)).toMatchObject({ draws: 3, casting: 0 });
  expect(drawCost(fx).triangles).toBeLessThan(3000);
  const mats = meshes(fx).map((m) => m.material);
  tell(fx, { ...HIGH, fx: 'low' });
  expect(drawCost(fx).draws).toBe(2);
  expect(named(fx, 'fireSparks').count).toBe(FX.embers);
  expect(named(fx, 'fireHaze').count).toBe(0);
  expect(named(fx, 'fireFlames').count).toBe(6);
  meshes(fx).forEach((m, k) => {
    expect(m.visible).toBe(true);
    expect(m.material).toBe(mats[k]);
  });
  tell(fx, HIGH);
  expect(named(fx, 'fireHaze').count).toBe(FX.puffs * 3 + FX.mist);
  expect(named(fx, 'fireSparks').count).toBe(FX.embers + FX.sparks + FX.motes);
  expect(drawCost(fx).draws).toBe(3);
  tell(fx, LOW);
  expect(drawCost(fx)).toMatchObject({ draws: 2, casting: 0 });
});

test('until it is told, it draws as high: every sprite, and the one time-uniform each', () => {
  const fresh = buildFireFx({ fire: { x: 0, y: 0, z: 0 }, chimneys: [] }, surfaces);
  expect(named(fresh, 'fireSparks').count).toBe(400);
  expect(named(fresh, 'fireHaze').count).toBe(FX.puffs + FX.mist);
  expect(FX).toEqual({ embers: 40, sparks: 60, motes: 300, puffs: 14, mist: 24 });
  expect(drawCost(fresh).draws).toBe(3);
});

test("the flames glow; the haze takes the fog's colour; the mist is gone by day", () => {
  expect(brightest(named(fx, 'fireFlames'))).toBeGreaterThan(2.5);
  const noon = skyAt({ day: 1, phase: 'day', t: CONFIG.DAY / 2 }), night = skyAt({ day: 1, phase: 'night', t: 60 });
  tellSky(fx, noon);
  expect(hazeColour(fx).getHex()).toBe(noon.fogColor);
  expect(mistAlpha(fx)).toBe(0);
  tellSky(fx, night);
  expect(hazeColour(fx).getHex()).toBe(night.fogColor);
  expect(mistAlpha(fx)).toBeGreaterThan(0.2);
  expect(mistAlpha(fx)).toBeLessThanOrEqual(0.25);
});

test('the flame is 0xff5a10 four times over, and it is the flame set that the flames wear', () => {
  const c = uniform<THREE.Color>(named(fx, 'fireFlames'), 'uColor'), want = new THREE.Color(0xff5a10).multiplyScalar(4);
  expect([c.r, c.g, c.b]).toEqual([want.r, want.g, want.b]);
  expect(FIRE_GLOW).toBe(4);
  expect(uniform(named(fx, 'fireFlames'), 'uMap')).toBe(surfaces.set('flame').map);
  expect(uniform(named(fx, 'fireSparks'), 'uMap')).toBe(surfaces.set('softdot').map);
  expect(uniform(named(fx, 'fireHaze'), 'uMap')).toBe(surfaces.set('softdot').map);
});

test("the motes' brightness follows look C: 0.25 by day, 0.5 at dusk, none at night, through the sky alone", () => {
  expect(MOTE_LEVEL).toEqual({ day: 0.25, dusk: 0.5, night: 0 });
  const day = skyAt(LOOK_TIMES.afternoon), dusk = skyAt(LOOK_TIMES.dusk), night = skyAt(LOOK_TIMES.night);
  expect(moteLevel(day)).toBeCloseTo(0.25, 6);
  expect(moteLevel(dusk)).toBeCloseTo(0.5, 6);
  expect(moteLevel(night)).toBe(0);
  tellSky(fx, dusk);
  expect(moteAlpha(fx)).toBeCloseTo(0.5, 6);
  tellSky(fx, night);
  expect(moteAlpha(fx)).toBe(0);
  tellSky(fx, day);
  expect(moteAlpha(fx)).toBeCloseTo(0.25, 6);
  // Between, it moves smoothly and stays between: no sky is brighter than dusk or darker than none.
  for (let t = 0; t <= CONFIG.DUSK; t += CONFIG.DUSK / 40) {
    const m = moteLevel(skyAt({ day: 1, phase: 'dusk', t }));
    expect(m).toBeGreaterThanOrEqual(0);
    expect(m).toBeLessThanOrEqual(0.5 + 1e-9);
  }
  // The fire lights its smoke only in the dark: not by day, fully at night.
  expect(darkness(day)).toBe(0);
  expect(darkness(night)).toBe(1);
  tellSky(fx, night);
  expect(hazeDark(fx)).toBe(1);
  tellSky(fx, day);
  expect(hazeDark(fx)).toBe(0);
  expect(hazeColour(fx).getHex()).toBe(day.fogColor); // and the haze's colour is the fog's all the same
  // Mist: none at the afternoon, some at dusk, most at night; never over a quarter.
  expect(mistLevel(day)).toBe(0);
  expect(mistLevel(dusk)).toBeGreaterThan(0.1);
  expect(mistLevel(night)).toBeCloseTo(0.25, 6);
});

test('telling the sky makes nothing: the same colour and numbers are written into, again and again', () => {
  const haze = named(fx, 'fireHaze'), colour = hazeColour(fx), u = mat(haze).uniforms;
  const keys = Object.keys(u), values = keys.map((k) => u[k]);
  for (let i = 0; i < 50; i++) tellSky(fx, skyAt({ day: 1, phase: 'dusk', t: i * 5 }));
  expect(hazeColour(fx)).toBe(colour);
  expect(Object.keys(mat(haze).uniforms)).toEqual(keys);
  keys.forEach((k, i) => expect(mat(haze).uniforms[k], k).toBe(values[i]));
  // It hears the sky and the graphics only: nothing is asked of it per frame, and there is no state to carry.
  expect(awareIn(fx)).toHaveLength(1);
  expect(Object.keys(awareIn(fx)[0]).sort()).toEqual(['graphics', 'sky']);
});

test('nothing writes depth or casts; every attribute is finite; the time uniform is the session wind', () => {
  setWindTime(41.5);
  for (const m of meshes(fx)) {
    const material = mat(m);
    expect(material.depthWrite, m.name).toBe(false);
    expect(material.depthTest, m.name).toBe(true);
    expect(material.transparent, m.name).toBe(true);
    expect(material.fog, m.name).toBe(true);
    expect(m.castShadow, m.name).toBe(false);
    expect(m.receiveShadow, m.name).toBe(false);
    expect(material.uniforms.uTime, m.name).toBe(WIND.uTime);
    expect(material.uniforms.uTime.value).toBe(41.5);
    expect(m.instanceColor, m.name).toBeNull(); // P5: no instanceColor, so the program never changes in play
    for (const [name, a] of Object.entries(m.geometry.attributes)) {
      expect(Array.from((a as THREE.BufferAttribute).array).every(Number.isFinite), `${m.name}.${name}`).toBe(true);
    }
  }
  expect(mat(named(fx, 'fireFlames')).blending).toBe(THREE.AdditiveBlending);
  expect(mat(named(fx, 'fireSparks')).blending).toBe(THREE.AdditiveBlending);
  expect(mat(named(fx, 'fireHaze')).blending).toBe(THREE.NormalBlending);
});

test('culling is off for all three, whose sprites move in the shader beyond any sphere three computed once (P4)', () => {
  for (const m of meshes(fx)) expect(m.frustumCulled, m.name).toBe(false);
});

test('each program has its own key, and each shader moves its sprites from the time uniform (P5)', () => {
  const keys = meshes(fx).map((m) => mat(m).customProgramCacheKey());
  expect(new Set(keys).size).toBe(3);
  for (const m of meshes(fx)) {
    const v = mat(m).vertexShader;
    expect(v, m.name).toContain('uniform float uTime');
    expect(v, m.name).toContain('#include <fog_vertex>');
    expect(mat(m).fragmentShader, m.name).toContain('#include <tonemapping_fragment>');
    expect(mat(m).fragmentShader, m.name).toContain('#include <colorspace_fragment>');
  }
  // No Math.random in the build's layout: two builds of the same place are the same bytes.
  const again = buildFireFx(AT, surfaces);
  for (const name of ['fireFlames', 'fireSparks', 'fireHaze']) {
    for (const a of Object.keys(named(fx, name).geometry.attributes)) {
      expect(Array.from(attr(named(again, name), a).array), `${name}.${a}`).toEqual(Array.from(attr(named(fx, name), a).array));
    }
  }
});

test('the sparks hold embers first, then sparks, then motes, so `count` takes a prefix; the haze, puffs then mist', () => {
  const kind = Array.from(attr(named(fx, 'fireSparks'), 'aKind').array);
  expect(kind.slice(0, FX.embers).every((k) => k === 0)).toBe(true);
  expect(kind.slice(FX.embers, FX.embers + FX.sparks).every((k) => k === 1)).toBe(true);
  expect(kind.slice(FX.embers + FX.sparks).every((k) => k === 2)).toBe(true);
  expect(kind).toHaveLength(FX.embers + FX.sparks + FX.motes);
  const haze = Array.from(attr(named(fx, 'fireHaze'), 'aKind').array);
  expect(haze.slice(0, FX.puffs).every((k) => k === 2)).toBe(true); // the fire's own smoke, which the fire lights
  expect(haze.slice(FX.puffs, FX.puffs * 3).every((k) => k === 0)).toBe(true);
  expect(haze.slice(FX.puffs * 3).every((k) => k === 1)).toBe(true);
  expect(haze).toHaveLength(FX.puffs * 3 + FX.mist);
});

test('where each thing starts: embers on the logs, puffs at the fire and each chimney, mist and motes round the fire', () => {
  const seed = attr(named(fx, 'fireSparks'), 'aSeed');
  for (let i = 0; i < FX.embers; i++) {
    const dx = seed.getX(i) - AT.fire.x, dz = seed.getZ(i) - AT.fire.z, y = seed.getY(i) - AT.fire.y;
    expect(Math.hypot(dx, dz), `ember ${i}`).toBeLessThanOrEqual(FIRE_BED.radius);
    expect(y, `ember ${i}`).toBeGreaterThanOrEqual(FIRE_BED.low);
    expect(y, `ember ${i}`).toBeLessThanOrEqual(FIRE_BED.high);
  }
  const wander = FIRE_MOTION.moteWanderXZ, bob = FIRE_MOTION.moteBob;
  for (let i = FX.embers + FX.sparks; i < FX.embers + FX.sparks + FX.motes; i++) {
    expect(Math.hypot(seed.getX(i) - AT.fire.x, seed.getZ(i) - AT.fire.z) + wander * Math.SQRT2, `mote ${i}`).toBeLessThanOrEqual(30);
    expect(seed.getY(i) - bob, `mote ${i}`).toBeGreaterThanOrEqual(0);
    expect(seed.getY(i) + bob, `mote ${i}`).toBeLessThanOrEqual(4);
  }
  const haze = attr(named(fx, 'fireHaze'), 'aSeed'), origins: Array<[number, number, number]> = [[12, FIRE_MOTION.smokeFoot, 12], [0, 6, -20], [20, 6, 0]]; // the fire's smoke starts over its flames
  origins.forEach(([x, y, z], s) => {
    for (let i = s * FX.puffs; i < (s + 1) * FX.puffs; i++) expect([haze.getX(i), haze.getY(i), haze.getZ(i)], `puff ${i}`).toEqual([x, Math.fround(y), z]);
  });
  for (let i = FX.puffs * 3; i < FX.puffs * 3 + FX.mist; i++) {
    expect(haze.getY(i), `mist ${i}`).toBeGreaterThan(0);
    expect(haze.getY(i), `mist ${i}`).toBeLessThan(0.8);
    expect(Math.hypot(haze.getX(i) - AT.fire.x, haze.getZ(i) - AT.fire.z), `mist ${i}`).toBeLessThanOrEqual(30);
  }
  // The phases spread over 0..1, so the puffs and sparks are not in step.
  for (const a of [seed, haze]) {
    const ph = Array.from({ length: a.count }, (_, i) => a.getW(i));
    expect(Math.min(...ph)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...ph)).toBeLessThan(1);
    expect(new Set(ph.map((p) => Math.floor(p * 8))).size).toBeGreaterThan(5);
  }
});

test("the motion's numbers are the brief's: sparks rise 2.5 m, puffs 6 m, mist 5 m wide under 0.8 m", () => {
  expect(FIRE_MOTION).toMatchObject({ sparkRise: 2.5, puffRise: 6, mistWidth: 5, mistTop: 0.8, moteReach: 30, moteTop: 4 });
  const v = mat(named(fx, 'fireSparks')).vertexShader, h = mat(named(fx, 'fireHaze')).vertexShader;
  expect(v).toContain('#define SPARK_RISE 2.5');
  expect(h).toContain('#define PUFF_RISE 6.0');
  expect(h).toContain('#define MIST_WIDTH 5.0');
});

test('the flame cards stand over the fire: six of them, each its own phase, none at the same place', () => {
  const f = named(fx, 'fireFlames'), seed = attr(f, 'aSeed');
  expect(f.count).toBe(6);
  const spots = new Set<string>();
  for (let i = 0; i < 6; i++) {
    expect(Math.hypot(seed.getX(i) - AT.fire.x, seed.getZ(i) - AT.fire.z)).toBeLessThanOrEqual(0.3);
    spots.add(`${seed.getX(i).toFixed(3)},${seed.getZ(i).toFixed(3)}`);
  }
  expect(spots.size).toBe(6);
  expect(f.geometry.getAttribute('position').count).toBe(4); // a quad: one draw, two triangles a card
});

import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, test } from 'vitest';
// @ts-expect-error three's types do not cover this internal module; it is the one that hands a material its fog uniforms
import { WebGLMaterials } from 'three/src/renderers/webgl/WebGLMaterials.js';
import { CONFIG } from '../../../src/config';
import { TREES } from '../../../src/core/baseLayout';
import { FIRE_BED, FIRE_GLOW, FIRE_MOTION, FX, MIST_FADE, MOTE_LEVEL, SMOKE_GAIN, SMOKE_GREY, buildFireFx, darkness, groundFade, mistLevel, moteLevel, setFireLit, smokeTint } from '../../../src/render/base/fire';
import { LOOK_TIMES } from '../../../src/dev/look';
import { awareIn } from '../../../src/render/gfx/aware';
import { Surfaces } from '../../../src/render/gfx/surfaces';
import { WIND, setWindTime } from '../../../src/render/gfx/wind';
import { skyAt } from '../../../src/render/sky';
import { HIGH, LOW, drawCost, tell, tellSky } from '../drawCost';

/** The haze's colour (linear) at noon and at the look page's dusk, as smokeTint gives it; pinned. */
const NOON_TINT = [0.42368, 0.45192, 0.4738], DUSK_TINT = [0.33504, 0.24223, 0.21091];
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

test('the flames glow, by luminance (what the bloom reads): one card is under 2.5, three overlapped are over', () => {
  const flames = named(fx, 'fireFlames'), c = uniform<THREE.Color>(flames, 'uColor');
  expect(brightest(flames)).toBeGreaterThan(2.5);
  const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  expect(lum).toBeCloseTo(1.145, 2); // the bloom's threshold is 2.5 of luminance (finishPasses)
  expect(lum).toBeLessThan(2.5);
  expect(2 * lum).toBeLessThan(2.5);
  expect(3 * lum).toBeGreaterThan(2.5);
});

test('fire tongues rise and break up on the existing cards without extra texture reads or fragment trigonometry', () => {
  const flames = mat(named(fx, 'fireFlames'));
  expect(flames.vertexShader).toContain('fract( uTime * vec3(');
  expect(flames.fragmentShader).toContain('- vTint.yzw');
  expect(flames.fragmentShader).toContain('t.a * tongue');
  expect(flames.fragmentShader.match(/texture2D\(/g)).toHaveLength(1);
  expect(flames.fragmentShader).not.toMatch(/\b(?:sin|cos)\s*\(/);
});

test('the mist is gone by day, and a quarter at night', () => {
  const noon = skyAt({ day: 1, phase: 'day', t: CONFIG.DAY / 2 }), night = skyAt({ day: 1, phase: 'night', t: 60 });
  tellSky(fx, noon);
  expect(mistAlpha(fx)).toBe(0);
  tellSky(fx, night);
  expect(mistAlpha(fx)).toBeGreaterThan(0.2);
  expect(mistAlpha(fx)).toBeLessThanOrEqual(0.25);
});

test("the haze is the scene's fog colour, read from three's own fog uniform, so it follows the story's dark (I2)", () => {
  const haze = named(fx, 'fireHaze'), m = mat(haze);
  expect(m.fog).toBe(true);
  expect(m.fragmentShader).toContain('vec3 haze = fogColor;');
  expect(m.fragmentShader).toContain('sRGBTransferEOTF( vec4( fogColor, 1.0 ) )'); // decoded when the output is not linear, as fogFirst does
  expect(Object.keys(m.uniforms)).not.toContain('uHaze'); // no colour of its own to disagree with the scene's
  // three refreshes the fog uniforms of a fogged material from scene.fog: dimming that colour (dimLights) reaches the haze.
  const wm = new WebGLMaterials({ outputColorSpace: THREE.SRGBColorSpace, getRenderTarget: () => null } as never, {} as never);
  const fog = new THREE.FogExp2(0xb4c2cc, 0.005);
  wm.refreshFogUniforms(m.uniforms, fog);
  const lit = (m.uniforms.fogColor.value as THREE.Color).clone();
  // Handed over in the output space (sRGB here), which the shader decodes: so read it back as sRGB.
  const linear = (c: THREE.Color): THREE.Color => new THREE.Color().setRGB(c.r, c.g, c.b, THREE.SRGBColorSpace);
  expect(lit.r).toBeCloseTo(0xb4 / 255, 3);
  fog.color.multiplyScalar(0.05); // the story's darkest
  wm.refreshFogUniforms(m.uniforms, fog);
  const dim = m.uniforms.fogColor.value as THREE.Color;
  expect(linear(dim).r).toBeCloseTo(linear(lit).r * 0.05, 4);
  expect(linear(dim).b).toBeCloseTo(linear(lit).b * 0.05, 4);
  // And the sky call does not write a colour of its own.
  tellSky(fx, skyAt(LOOK_TIMES.dusk));
  expect(Object.keys(m.uniforms)).not.toContain('uHaze');
});

test('the haze is the fog greyed a little and dimmed, as the mockup smoke is; pinned at noon and dusk, near black at night (I4)', () => {
  const tint = (hex: number): [number, number, number] => {
    const c = new THREE.Color(hex);
    return smokeTint([c.r, c.g, c.b]);
  };
  expect([SMOKE_GREY, SMOKE_GAIN]).toEqual([0.6, 0.85]);
  expect(mat(named(fx, 'fireHaze')).fragmentShader).toContain('#define SMOKE_GREY 0.6');
  expect(mat(named(fx, 'fireHaze')).fragmentShader).toContain('#define SMOKE_GAIN 0.85');
  const noon = skyAt({ day: 1, phase: 'day', t: CONFIG.DAY / 2 }), dusk = skyAt(LOOK_TIMES.dusk), night = skyAt(LOOK_TIMES.night);
  const pins: Array<[string, number, number[]]> = [['noon', noon.fogColor, NOON_TINT], ['dusk', dusk.fogColor, DUSK_TINT]];
  for (const [name, hex, want] of pins) tint(hex).forEach((v, k) => expect(v, `${name}[${k}]`).toBeCloseTo(want[k], 4));
  // Greyer than the fog (the channels closer together) and dimmer (each at most the fog's 0.85 of it or under), at noon and dusk.
  for (const hex of [noon.fogColor, dusk.fogColor]) {
    const c = new THREE.Color(hex), t = tint(hex);
    expect(Math.max(...t) - Math.min(...t)).toBeLessThan((Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b)) * 0.5);
    expect(Math.max(...t)).toBeLessThan(Math.max(c.r, c.g, c.b));
  }
  // Night stays dark: dimmer than the night's fog, which stage 1b Task 8 lightened and blued so things stand against it
  // (0x0c1424 -> 0x1e2a48, R8-1 ruling (a)); the haze's brightest channel is 0.034 there, 0.011 before.
  const nf = new THREE.Color(night.fogColor);
  expect(Math.max(...tint(night.fogColor))).toBeLessThan(Math.min(0.04, Math.max(nf.r, nf.g, nf.b)));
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
  // Mist: none at the afternoon, some at dusk, most at night; never over a quarter.
  expect(mistLevel(day)).toBe(0);
  expect(mistLevel(dusk)).toBeGreaterThan(0.1);
  expect(mistLevel(night)).toBeCloseTo(0.25, 6);
});

test('telling the sky makes nothing: the same uniforms are written into, again and again', () => {
  const haze = named(fx, 'fireHaze'), u = mat(haze).uniforms;
  const keys = Object.keys(u), values = keys.map((k) => u[k]);
  for (let i = 0; i < 50; i++) tellSky(fx, skyAt({ day: 1, phase: 'dusk', t: i * 5 }));
  expect(Object.keys(mat(haze).uniforms)).toEqual(keys);
  keys.forEach((k, i) => expect(mat(haze).uniforms[k], k).toBe(values[i]));
  // It hears the sky, a story scene's dim and the graphics only: nothing else is asked of it per frame.
  expect(awareIn(fx)).toHaveLength(1);
  expect(Object.keys(awareIn(fx)[0]).sort()).toEqual(['dim', 'graphics', 'sky']);
});

test('a story scene\'s dim takes the motes down from the sky\'s level, never compounding; the haze and the fire keep theirs', () => {
  const dusk = skyAt({ day: 1, phase: 'dusk', t: CONFIG.DUSK / 2 }), [a] = awareIn(fx);
  const haze = mat(named(fx, 'fireHaze')).uniforms, flames = mat(named(fx, 'fireFlames')).uniforms;
  tellSky(fx, dusk);
  const level = moteLevel(dusk), mist = haze.uMist.value, dark = haze.uDark.value, lit = flames.uLit.value;
  expect(level).toBeGreaterThan(0.25); // the motes are out at dusk: there is something to dim
  expect(moteAlpha(fx)).toBe(level);
  a.dim!(0.3);
  expect(moteAlpha(fx)).toBeCloseTo(level * 0.3, 12);
  a.dim!(0.3); // twice in a frame: written from the sky's level, so the same
  expect(moteAlpha(fx)).toBeCloseTo(level * 0.3, 12);
  a.dim!(1);
  expect(moteAlpha(fx)).toBe(level);
  // The smoke's and the mist's colour is the fog's, which the scene dims itself; the flames are the fire's own light.
  expect([haze.uMist.value, haze.uDark.value, flames.uLit.value]).toEqual([mist, dark, lit]);
  a.dim!(0.05);
  tellSky(fx, dusk); // the next frame with no scene: the sky alone, undimmed
  expect(moteAlpha(fx)).toBe(level);
});

test('nothing writes depth or casts; every attribute is finite; the time uniform is the session wind', () => {
  setWindTime(41.5);
  for (const m of meshes(fx)) {
    const material = mat(m);
    expect(material.side, m.name).toBe(THREE.FrontSide); // a quad that faces the eye needs no back face (and a stock transparent DoubleSide draws twice)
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

test('where each thing starts: embers on the logs, puffs at the fire and each chimney, motes round the fire, mist among the trees', () => {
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
  // The mist lies among the trees (core/baseLayout's), a card a little off each, none at the same tree twice (I3).
  const jitter = FIRE_MOTION.mistJitter, trees = TREES.map((t) => [t.x, t.z]), used = new Set<number>();
  expect(trees.length).toBeGreaterThanOrEqual(FX.mist);
  for (let i = FX.puffs * 3; i < FX.puffs * 3 + FX.mist; i++) {
    const x = haze.getX(i), z = haze.getZ(i);
    expect(haze.getY(i), `mist ${i}`).toBeGreaterThan(0.2);
    expect(haze.getY(i), `mist ${i}`).toBeLessThan(0.8);
    const at = trees.findIndex(([tx, tz]) => Math.abs(tx - x) <= jitter + 1e-4 && Math.abs(tz - z) <= jitter + 1e-4);
    expect(at, `mist ${i} is at a tree`).toBeGreaterThanOrEqual(0);
    used.add(at);
  }
  expect(used.size).toBe(FX.mist);
  // The phases spread over 0..1, so the puffs and sparks are not in step.
  for (const a of [seed, haze]) {
    const ph = Array.from({ length: a.count }, (_, i) => a.getW(i));
    expect(Math.min(...ph)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...ph)).toBeLessThan(1);
    expect(new Set(ph.map((p) => Math.floor(p * 8))).size).toBeGreaterThan(5);
  }
});

test("the mist lies among the caller's own points when it gives them, picked by a seed; with fewer points than cards it goes round again (I3)", () => {
  const points = Array.from({ length: 40 }, (_, i) => ({ x: 3 + (i % 8) * 10, y: 0, z: 5 + Math.floor(i / 8) * 10 }));
  const a = buildFireFx({ ...AT, mist: points }, surfaces), b = buildFireFx({ ...AT, mist: points }, surfaces);
  const seedA = attr(named(a, 'fireHaze'), 'aSeed'), seedB = attr(named(b, 'fireHaze'), 'aSeed'), j = FIRE_MOTION.mistJitter + 1e-4;
  const from = (s: THREE.BufferAttribute, k: number): number => points.findIndex((p) => Math.abs(p.x - s.getX(k)) <= j && Math.abs(p.z - s.getZ(k)) <= j);
  const first = FX.puffs * 3, picked = new Set<number>();
  for (let i = first; i < first + FX.mist; i++) {
    expect(seedA.getX(i)).toBe(seedB.getX(i)); // the same seed, the same pick
    expect(from(seedA, i), `card ${i}`).toBeGreaterThanOrEqual(0);
    picked.add(from(seedA, i));
  }
  expect(picked.size).toBe(FX.mist);
  // Three points for twenty-four cards: eight at each.
  const three = buildFireFx({ ...AT, mist: points.slice(0, 3) }, surfaces), s3 = attr(named(three, 'fireHaze'), 'aSeed'), tally = new Map<number, number>();
  for (let i = first; i < first + FX.mist; i++) {
    const k = points.slice(0, 3).findIndex((p) => Math.abs(p.x - s3.getX(i)) <= j && Math.abs(p.z - s3.getZ(i)) <= j);
    expect(k).toBeGreaterThanOrEqual(0);
    tally.set(k, (tally.get(k) ?? 0) + 1);
  }
  expect([...tally.values()]).toEqual([8, 8, 8]);
  // None at all (an empty list) falls back to the trees, not to nothing.
  expect(named(buildFireFx({ ...AT, mist: [] }, surfaces), 'fireHaze').count).toBe(FX.puffs * 3 + FX.mist);
});

test("the motion's numbers are the brief's: sparks rise 2.5 m, puffs 6 m, mist 5 m wide under 0.8 m", () => {
  expect(FIRE_MOTION).toMatchObject({ sparkRise: 2.5, puffRise: 6, mistWidth: 5, mistTop: 0.8, moteReach: 30, moteTop: 4 });
  expect(Object.keys(FIRE_MOTION)).not.toContain('mistReach'); // the mist is among the trees, not within a reach of the fire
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

test('every quad faces the eye counter-clockwise, so FrontSide shows it (I1)', () => {
  for (const m of meshes(fx)) {
    const pos = m.geometry.getAttribute('position'), idx = m.geometry.index!;
    for (let t = 0; t < idx.count; t += 3) {
      const [a, b, c] = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
      const cross = (pos.getX(b) - pos.getX(a)) * (pos.getY(c) - pos.getY(a)) - (pos.getY(b) - pos.getY(a)) * (pos.getX(c) - pos.getX(a));
      expect(cross, `${m.name} triangle ${t / 3}`).toBeGreaterThan(0); // +z, toward the eye
    }
  }
  tell(fx, HIGH);
  expect(drawCost(fx).draws).toBe(3); // drawCost counts a transparent DoubleSide material twice: this holds if one ever is
  tell(fx, LOW);
  expect(drawCost(fx).draws).toBe(2);
  tell(fx, HIGH);
});

test('uLit lights or darkens the fire at no cost: every program holds it from the start, default lit (M3)', () => {
  for (const m of meshes(fx)) {
    expect(mat(m).uniforms.uLit.value, m.name).toBe(1);
    expect(mat(m).vertexShader, m.name).toContain('uLit');
  }
  expect(mat(named(fx, 'fireFlames')).vertexShader).toContain('if ( uLit <= 0.0 ) gl_Position');
  expect(mat(named(fx, 'fireSparks')).vertexShader).toContain('( aKind < 1.5 && uLit <= 0.0 )'); // embers and sparks, never the motes
  const keys = meshes(fx).map((m) => mat(m).customProgramCacheKey()), counts = meshes(fx).map((m) => m.count), mats = meshes(fx).map((m) => m.material);
  setFireLit(fx, 0);
  for (const m of meshes(fx)) expect(mat(m).uniforms.uLit.value, m.name).toBe(0);
  setFireLit(fx, 1);
  for (const m of meshes(fx)) expect(mat(m).uniforms.uLit.value, m.name).toBe(1);
  expect(meshes(fx).map((m) => m.count)).toEqual(counts);
  expect(meshes(fx).map((m) => m.material)).toEqual(mats);
  expect(meshes(fx).map((m) => mat(m).customProgramCacheKey())).toEqual(keys);
  meshes(fx).forEach((m) => expect(m.visible).toBe(true));
});

test('faded quads are culled in the vertex shader, as the motes and the mist are (M1)', () => {
  expect(mat(named(fx, 'fireHaze')).vertexShader).toContain('alpha < 0.004 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 )');
  // A spark's life fade is in its rgb, not its alpha, so the cull reads the brightest channel times the alpha.
  expect(mat(named(fx, 'fireSparks')).vertexShader).toContain('max( max( vTint.r, vTint.g ), vTint.b ) * vTint.a < 0.004 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 )');
});

test("the aware callbacks and setFireLit make nothing: no `new` in them (M4); graphics() owns the sparks' count", () => {
  const src = readFileSync(new URL('../../../src/render/base/fire.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const aware = src.slice(src.indexOf('return makeAware(g, {'));
  expect(aware).toContain('sky(sky)');
  expect(aware).toContain('graphics(v)');
  expect(aware).toContain('function setFireLit');
  expect(aware).not.toMatch(/\bnew\b|=>\s*\{|\bfunction\s*\(/); // no object, array nor closure made
  expect(src.match(/\.count =/g)).toHaveLength(2); // the sparks' and the haze's counts, both in graphics()
  expect(aware.match(/\.count =/g)).toHaveLength(2);
});

test("a mist card is clear at the ground: its alpha ramps from 0 at height 0 to whole at half a metre, so the ground cuts nothing opaque", () => {
  const frag = mat(named(fx, 'fireHaze')).fragmentShader, vert = mat(named(fx, 'fireHaze')).vertexShader;
  expect(MIST_FADE).toBe(0.5);
  expect(frag).toContain('smoothstep( 0.0, MIST_FADE, vH )');
  expect(frag).toContain('#define MIST_FADE 0.5');
  expect(frag).toContain('varying float vH;');
  expect(vert).toContain('varying float vH;');
  expect(vert).toContain('vH = 1.0;'); // puffs are whole
  expect(vert).toContain('vH = world.y;'); // a mist card's corner takes its world height
  expect([groundFade(-2), groundFade(-0.001), groundFade(0)]).toEqual([0, 0, 0]);
  expect(groundFade(0.25)).toBeCloseTo(0.5, 6);
  expect([groundFade(0.5), groundFade(3)]).toEqual([1, 1]);
  // Every card's foot (its lowest corners, MIST_HEIGHT / 2 under its middle) is at or under the ground at the trees: alpha 0 there.
  const haze = attr(named(fx, 'fireHaze'), 'aSeed');
  for (let i = FX.puffs * 3; i < FX.puffs * 3 + FX.mist; i++) {
    const foot = haze.getY(i) - FIRE_MOTION.mistHeight / 2;
    expect(foot, `mist ${i}`).toBeLessThanOrEqual(0);
    expect(groundFade(foot), `mist ${i}`).toBe(0);
  }
});

test('the haze reads the fog only where there is fog, and is a plain grey where there is none', () => {
  const frag = mat(named(fx, 'fireHaze')).fragmentShader;
  const guard = frag.slice(frag.indexOf('#ifdef USE_FOG'), frag.indexOf('#endif', frag.indexOf('#ifdef USE_FOG')));
  expect(guard).toContain('vec3 haze = fogColor;');
  expect(guard).toContain('#else');
  expect(guard).toContain('vec3 haze = vec3( 0.7 );');
  // fogColor is read nowhere outside the guard (three declares it only under USE_FOG).
  expect(frag.replace(frag.slice(frag.indexOf('#ifdef USE_FOG'), frag.indexOf('#endif', frag.indexOf('#ifdef USE_FOG')) + 6), '')).not.toMatch(/\bfogColor\b/);
});

// --- The trimmed set: flames, embers and sparks only (the story's trap), and the options that size it ---------------------

const TRAP = { fire: { x: 4, y: 0, z: -3 }, chimneys: [] };
const TRIMMED = { trimmed: true } as const;
/** Every instance attribute of every mesh, as numbers: what two builds must agree on to be the same bytes. */
const bytes = (root: THREE.Object3D): Record<string, Record<string, number[]>> => {
  const out: Record<string, Record<string, number[]>> = {};
  for (const m of meshes(root)) {
    out[m.name] = { count: [m.count] };
    for (const [k, a] of Object.entries(m.geometry.attributes)) out[m.name][k] = Array.from((a as THREE.BufferAttribute).array);
  }
  return out;
};
/** A cheap checksum of `bytes`, so the full set's layout can be pinned. */
const sum = (root: THREE.Object3D): number => {
  let h = 0;
  const b = bytes(root);
  for (const name of Object.keys(b).sort()) for (const k of Object.keys(b[name]).sort()) b[name][k].forEach((v, i) => { h = (h + Math.fround(v) * ((i % 97) + 1) + name.length + k.length) % 1e9; });
  return h;
};

test('a trimmed set draws flames, embers and sparks only: no motes, no haze, no mist cards, no chimney smoke', () => {
  const t = buildFireFx({ ...TRAP, chimneys: [{ x: 0, y: 6, z: 0 }], mist: [{ x: 9, y: 0, z: 9 }] }, surfaces, TRIMMED);
  expect(t.children.map((c) => c.name)).toEqual(['fireFlames', 'fireSparks']);
  expect(t.getObjectByName('fireHaze')).toBeUndefined();
  const kind = Array.from(attr(named(t, 'fireSparks'), 'aKind').array);
  expect(kind).toHaveLength(FX.embers + FX.sparks);
  expect(kind.every((k) => k === 0 || k === 1)).toBe(true);
  expect(kind.filter((k) => k === 0)).toHaveLength(FX.embers);
  expect(named(t, 'fireSparks').count).toBe(FX.embers + FX.sparks);
  expect(named(t, 'fireFlames').count).toBe(6);
  tell(t, HIGH);
  expect(drawCost(t)).toMatchObject({ draws: 2, casting: 0 });
});

test('a trimmed set never reaches for the base\'s trees: the mist fallback does not run', () => {
  // The fallback maps TREES into places; watch that call on the array itself, which the full set makes and the trimmed set must not.
  const trees = TREES as unknown as { map: unknown };
  const map = TREES.map.bind(TREES) as (...x: unknown[]) => unknown;
  let reads = 0;
  trees.map = (...a: unknown[]) => { reads++; return map(...a); };
  try {
    buildFireFx(TRAP, surfaces, TRIMMED);
    expect(reads).toBe(0);
    buildFireFx(TRAP, surfaces);
    expect(reads).toBeGreaterThan(0); // the full set does, so the watch works
  } finally {
    delete trees.map;
  }
});

test('a trimmed set compiles nothing new: its flames and sparks have the full set\'s program keys and shader text', () => {
  const t = buildFireFx(TRAP, surfaces, TRIMMED), full = buildFireFx(TRAP, surfaces);
  for (const name of ['fireFlames', 'fireSparks']) {
    expect(mat(named(t, name)).customProgramCacheKey(), name).toBe(name);
    expect(mat(named(t, name)).customProgramCacheKey(), name).toBe(mat(named(full, name)).customProgramCacheKey());
    expect(mat(named(t, name)).vertexShader, name).toBe(mat(named(full, name)).vertexShader);
    expect(mat(named(t, name)).fragmentShader, name).toBe(mat(named(full, name)).fragmentShader);
    expect(Object.keys(mat(named(t, name)).uniforms).sort(), name).toEqual(Object.keys(mat(named(full, name)).uniforms).sort());
  }
});

test('a trimmed set\'s flames, embers and sparks are the full set\'s own, place for place (the same seeded sequence)', () => {
  const t = buildFireFx(TRAP, surfaces, TRIMMED), full = buildFireFx(TRAP, surfaces);
  for (const a of ['aSeed', 'aScale']) expect(Array.from(attr(named(t, 'fireFlames'), a).array), a).toEqual(Array.from(attr(named(full, 'fireFlames'), a).array));
  const n = FX.embers + FX.sparks;
  for (const [a, size] of [['aSeed', 4], ['aKind', 1]] as const) {
    expect(Array.from(attr(named(t, 'fireSparks'), a).array), a).toEqual(Array.from(attr(named(full, 'fireSparks'), a).array).slice(0, n * size));
  }
});

/** The checksum of the full set's layout, taken from the build before the options existed. */
const FULL_SUM = 461415.53534841095;

test('the full set is unchanged by the options: the same children, counts and seeds, with none, {} or the defaults named', () => {
  const plain = buildFireFx(AT, surfaces);
  expect(plain.children.map((c) => c.name)).toEqual(['fireHaze', 'fireFlames', 'fireSparks']);
  expect([named(plain, 'fireHaze').count, named(plain, 'fireFlames').count, named(plain, 'fireSparks').count]).toEqual([FX.puffs * 3 + FX.mist, 6, 400]);
  expect(bytes(buildFireFx(AT, surfaces, {}))).toEqual(bytes(plain));
  expect(bytes(buildFireFx(AT, surfaces, { trimmed: false, flameScale: 1, bed: FIRE_BED.radius }))).toEqual(bytes(plain));
  expect(bytes(buildFireFx(AT, surfaces, undefined))).toEqual(bytes(plain));
  expect(sum(plain)).toBeCloseTo(FULL_SUM, 2); // pinned from the build before the options existed
});

test('setFireLit and graphics(v) work on a trimmed set, with no haze to count or light', () => {
  const t = buildFireFx(TRAP, surfaces, TRIMMED);
  tell(t, { ...HIGH, fx: 'low' });
  expect(named(t, 'fireSparks').count).toBe(FX.embers); // Low: flames and embers only
  expect(named(t, 'fireFlames').count).toBe(6);
  expect(drawCost(t).draws).toBe(2);
  tell(t, HIGH);
  expect(named(t, 'fireSparks').count).toBe(FX.embers + FX.sparks); // High: and the sparks, which are all it has
  tellSky(t, skyAt(LOOK_TIMES.dusk)); // the sky call has no haze to write and does not throw
  tellSky(t, skyAt(LOOK_TIMES.night));
  setFireLit(t, 0);
  for (const m of meshes(t)) expect(mat(m).uniforms.uLit.value, m.name).toBe(0);
  setFireLit(t, 1);
  for (const m of meshes(t)) expect(mat(m).uniforms.uLit.value, m.name).toBe(1);
  tell(t, LOW);
  expect(named(t, 'fireSparks').count).toBe(FX.embers);
  expect(awareIn(t)).toHaveLength(1);
});

test('a trimmed set never disposes or copies the session\'s flame and softdot textures', () => {
  const flame = surfaces.set('flame').map, dot = surfaces.set('softdot').map;
  let disposed = 0;
  for (const tex of [flame, dot]) tex.addEventListener('dispose', () => disposed++);
  const t = buildFireFx(TRAP, surfaces, TRIMMED);
  expect(uniform(named(t, 'fireFlames'), 'uMap')).toBe(flame);
  expect(uniform(named(t, 'fireSparks'), 'uMap')).toBe(dot);
  expect(surfaces.set('flame').map).toBe(flame);
  expect(disposed).toBe(0);
});

test('flameScale multiplies each card\'s aScale, and the bed sizes where the flames and embers lie; the defaults are today\'s', () => {
  const base = Array.from(attr(named(fx, 'fireFlames'), 'aScale').array);
  for (const s of [0.5, 1.1, 2]) {
    const big = buildFireFx(AT, surfaces, { flameScale: s });
    Array.from(attr(named(big, 'fireFlames'), 'aScale').array).forEach((v, i) => expect(v, `x${s} card ${i}`).toBeCloseTo(base[i] * s, 5));
  }
  expect(Math.min(...base)).toBeGreaterThanOrEqual(0.5);
  expect(Math.max(...base)).toBeLessThanOrEqual(1);
  // The bed: a wider one spreads the flames (±bed/2 round the middle) and the embers (within bed of it); the seeds' order is the same.
  const wide = buildFireFx(TRAP, surfaces, { trimmed: true, bed: 0.85, flameScale: 1.1 });
  const fl = attr(named(wide, 'fireFlames'), 'aSeed'), em = attr(named(wide, 'fireSparks'), 'aSeed');
  let far = 0;
  for (let i = 0; i < 6; i++) {
    expect(Math.abs(fl.getX(i) - TRAP.fire.x), `flame ${i}`).toBeLessThanOrEqual(0.425 + 1e-6);
    expect(Math.abs(fl.getZ(i) - TRAP.fire.z), `flame ${i}`).toBeLessThanOrEqual(0.425 + 1e-6);
    far = Math.max(far, Math.abs(fl.getX(i) - TRAP.fire.x), Math.abs(fl.getZ(i) - TRAP.fire.z));
  }
  expect(far, 'wider than today\'s 0.2').toBeGreaterThan(0.2);
  let reach = 0;
  for (let i = 0; i < FX.embers; i++) {
    const r = Math.hypot(em.getX(i) - TRAP.fire.x, em.getZ(i) - TRAP.fire.z);
    expect(r, `ember ${i}`).toBeLessThanOrEqual(0.85 + 1e-6);
    reach = Math.max(reach, r);
    expect(em.getY(i) - TRAP.fire.y, `ember ${i}`).toBeGreaterThanOrEqual(FIRE_BED.low);
    expect(em.getY(i) - TRAP.fire.y, `ember ${i}`).toBeLessThanOrEqual(FIRE_BED.high);
  }
  expect(reach, 'wider than today\'s 0.4').toBeGreaterThan(FIRE_BED.radius);
});

// --- lowFlameGain: the flames lowered where there is no bloom, so a big trimmed fire on Low keeps its orange -----------------

/** The flames' glow as built: 0xff5a10 times FIRE_GLOW, in linear light. */
const GLOW = new THREE.Color(0xff5a10).multiplyScalar(FIRE_GLOW);
const rgb = (c: THREE.Color): number[] => [c.r, c.g, c.b];
const flameColor = (root: THREE.Object3D): THREE.Color => uniform<THREE.Color>(named(root, 'fireFlames'), 'uColor');
const scaled = (c: THREE.Color, want: readonly number[], label: string): void => rgb(c).forEach((x, i) => expect(x, `${label} [${i}]`).toBeCloseTo(want[i], 6));
/** What a build compiles and draws, beyond its bytes: each mesh's name, count, program key, defines, shader text and uniform names. */
const shape = (root: THREE.Object3D): unknown[] => meshes(root).map((m) => ({
  name: m.name, count: m.count, key: mat(m).customProgramCacheKey(), defines: { ...mat(m).defines },
  vert: mat(m).vertexShader, frag: mat(m).fragmentShader, uniforms: Object.keys(mat(m).uniforms).sort(),
}));

test('Low has no bloom and High has: the presets the gain is decided from', () => {
  expect(LOW.glow).toBe(false);
  expect(HIGH.glow).toBe(true);
});

test('lowFlameGain absent or 1: the flames are the glow as built on Low and on High, the base\'s fire and a trimmed one', () => {
  const cases = [['base', AT, undefined], ['base {}', AT, {}], ['base 1', AT, { lowFlameGain: 1 }], ['trimmed', TRAP, TRIMMED], ['trimmed 1', TRAP, { ...TRIMMED, lowFlameGain: 1 }]] as const;
  for (const [label, at, opts] of cases) {
    const t = buildFireFx(at, surfaces, opts), c = flameColor(t);
    expect(rgb(c), `${label} as built`).toEqual(rgb(GLOW));
    for (const v of [LOW, HIGH, LOW, { ...HIGH, glow: false }]) {
      tell(t, v);
      expect(flameColor(t), `${label}: the same Color`).toBe(c);
      expect(rgb(c), `${label}, glow ${v.glow}`).toEqual(rgb(GLOW)); // exact: the base's fire is byte-identical
    }
  }
  // The base's flames hold the uniforms they always did, and no more.
  expect(Object.keys(mat(named(buildFireFx(AT, surfaces), 'fireFlames')).uniforms).sort()).toEqual(['fogColor', 'fogDensity', 'fogFar', 'fogNear', 'uColor', 'uLit', 'uMap', 'uTime']);
});

test('lowFlameGain 0.7: under the Low values (no bloom) the flames are 0.7 of the glow; under High (bloom) the glow again', () => {
  const t = buildFireFx(TRAP, surfaces, { ...TRIMMED, flameScale: 1.1, bed: 0.85, lowFlameGain: 0.7 }), c = flameColor(t);
  const low = rgb(GLOW).map((x) => x * 0.7);
  expect(rgb(c), 'as built it draws as High').toEqual(rgb(GLOW));
  tell(t, LOW);
  expect(flameColor(t)).toBe(c);
  scaled(c, low, 'Low');
  tell(t, HIGH);
  expect(flameColor(t)).toBe(c);
  expect(rgb(c), 'High').toEqual(rgb(GLOW));
  // What decides is Glow & colour (the bloom), not the effects or any other value.
  tell(t, { ...HIGH, glow: false });
  scaled(c, low, 'High without glow');
  tell(t, { ...LOW, glow: true });
  expect(rgb(c), 'Low with glow').toEqual(rgb(GLOW));
  // The full set takes it the same way.
  const full = buildFireFx(AT, surfaces, { lowFlameGain: 0.7 });
  tell(full, LOW);
  scaled(flameColor(full), low, 'full set, Low');
  tell(full, HIGH);
  expect(rgb(flameColor(full)), 'full set, High').toEqual(rgb(GLOW));
});

test('switching Low, High, Low again and again lands on the right value each time: written from the glow, never multiplied in', () => {
  const t = buildFireFx(TRAP, surfaces, { ...TRIMMED, lowFlameGain: 0.7 }), c = flameColor(t);
  const low = rgb(GLOW).map((x) => x * 0.7);
  for (let i = 0; i < 5; i++) {
    tell(t, LOW);
    tell(t, LOW); // told Low twice: lowered once
    scaled(c, low, `Low ${i}`);
    tell(t, HIGH);
    tell(t, HIGH);
    expect(rgb(c), `High ${i}`).toEqual(rgb(GLOW));
  }
  expect(flameColor(t)).toBe(c);
});

test('lowFlameGain compiles nothing new and adds nothing: the same meshes, counts, keys, shaders, materials and uniforms', () => {
  for (const [label, at, base] of [['full', AT, {}], ['trimmed', TRAP, TRIMMED]] as const) {
    const plain = buildFireFx(at, surfaces, base), lowered = buildFireFx(at, surfaces, { ...base, lowFlameGain: 0.55 });
    const mats = meshes(lowered).map((m) => m.material), us = meshes(lowered).map((m) => mat(m).uniforms), color = flameColor(lowered);
    expect(lowered.children.map((c) => c.name), label).toEqual(plain.children.map((c) => c.name));
    for (const v of [LOW, HIGH, LOW]) {
      tell(plain, v);
      tell(lowered, v);
      expect(shape(lowered), `${label}, glow ${v.glow}`).toEqual(shape(plain));
      expect(bytes(lowered), `${label}, glow ${v.glow}`).toEqual(bytes(plain));
      expect(drawCost(lowered), `${label}, glow ${v.glow}`).toEqual(drawCost(plain));
      meshes(lowered).forEach((m, k) => {
        expect(m.material, m.name).toBe(mats[k]);
        expect(mat(m).uniforms, m.name).toBe(us[k]);
        expect(m.visible, m.name).toBe(true);
      });
      expect(flameColor(lowered)).toBe(color);
    }
    expect(mat(named(lowered, 'fireFlames')).customProgramCacheKey()).toBe('fireFlames');
  }
});

test('setFireLit works alongside it: lighting or darkening leaves the flames\' colour, and Low or High leaves uLit', () => {
  const t = buildFireFx(TRAP, surfaces, { ...TRIMMED, lowFlameGain: 0.7 }), c = flameColor(t);
  const low = rgb(GLOW).map((x) => x * 0.7);
  const lit = (): number[] => meshes(t).map((m) => uniform<number>(m, 'uLit'));
  tell(t, LOW);
  setFireLit(t, 0);
  expect(lit()).toEqual([0, 0]);
  scaled(c, low, 'Low, dark');
  tell(t, HIGH);
  expect(lit(), 'High keeps it dark').toEqual([0, 0]);
  expect(rgb(c), 'High, dark').toEqual(rgb(GLOW));
  setFireLit(t, 1);
  expect(lit()).toEqual([1, 1]);
  expect(rgb(c), 'High, lit').toEqual(rgb(GLOW));
  tell(t, LOW);
  expect(lit(), 'Low keeps it lit').toEqual([1, 1]);
  scaled(c, low, 'Low, lit');
  expect(flameColor(t)).toBe(c);
});

test('the gain clamps to 0..1, and NaN or anything not finite is 1: no negative, black or over-bright flames from a typo', () => {
  const cases: readonly [number, number][] = [[-0.7, 0], [0, 0], [0.3, 0.3], [1.5, 1], [NaN, 1], [Infinity, 1], [-Infinity, 1]];
  for (const [gain, want] of cases) {
    const t = buildFireFx(TRAP, surfaces, { ...TRIMMED, lowFlameGain: gain }), c = flameColor(t);
    tell(t, LOW);
    rgb(c).forEach((x, i) => {
      expect(Number.isFinite(x), `gain ${gain} [${i}] finite`).toBe(true);
      expect(x, `gain ${gain} [${i}]`).toBeCloseTo(rgb(GLOW)[i] * want, 6);
    });
    tell(t, HIGH);
    expect(rgb(c), `gain ${gain}, High`).toEqual(rgb(GLOW));
  }
});

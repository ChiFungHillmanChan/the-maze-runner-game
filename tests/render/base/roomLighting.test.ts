import { expect, test } from 'vitest';
import * as THREE from 'three';
import { bakeIrradiance } from '../../../scripts/lighting/rooms';
import { HEARTHS, HEARTH_TOP, roomItems } from '../../../src/core/houseRooms';
import { contactUV, roomContacts, WALL_BAND, wallUV } from '../../../src/render/base/contact';
import { houseGlass } from '../../../src/render/base/glass';
import { HouseView } from '../../../src/render/base/houseView';
import generated from '../../../src/render/base/irradiance.json';
import { baseMaterials } from '../../../src/render/base/materials';
import { PROBE_GRIDS } from '../../../src/render/base/pure/probeGrid';
import { fireShare, readBounce, skyShare } from '../../../src/render/base/roomLight';
import { ROOM_FORMS, buildFurniture, buildShells } from '../../../src/render/base/rooms';
import { Surfaces } from '../../../src/render/gfx/surfaces';
import { skyAt } from '../../../src/render/sky';
import { HIGH, LOW, tell, tellSky } from '../drawCost';

const cook = ROOM_FORMS.find(r => r.prop.kind === 'cookhouse')!;
const local = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(cook.frame);

test('rebaking three diffuse reflections reproduces the committed probes, including colour transfer', () => {
  expect(bakeIrradiance(), 'run node scripts/lighting/bake.mjs').toEqual(generated);
  const first = bakeIrradiance(1);
  const energy = (s: string) => Buffer.from(s, 'base64').reduce((sum, c) => sum + c * c, 0);
  expect(energy(generated.cookhouse)).toBeGreaterThan(energy(first.cookhouse));
  const near = new Float32Array(9), far = new Float32Array(9);
  readBounce(cook.index, 3.5, 1, 0, near);
  readBounce(cook.index, -3.5, 1, 0, far);
  expect(near[3]).toBeGreaterThan(far[3] * 2);
  expect(near[3]).toBeGreaterThan(near[5]);
  expect(far[2]).toBeGreaterThan(0);
  expect(far[6]).toBeGreaterThan(0);
});

test('shell, fallback and atlas all carry the same three baked sources and authored surface response', () => {
  const f = buildFurniture(new Map([['cookPot', new THREE.BoxGeometry(1, 1, 1)]]));
  const shells = buildShells();
  for (const g of [shells.plaster, shells.wood, shells.stone, f.placeholders!, f.models!]) {
    // The former five float lighting/life flags together cost twenty bytes per vertex.
    const bytes = Object.entries(g.attributes).filter(([name]) => name.startsWith('a'))
      .reduce((sum, [, attr]) => sum + attr.array.byteLength / attr.count, 0);
    const moving = g === f.placeholders || g === f.models;
    expect(bytes).toBeLessThanOrEqual(20 + (moving ? 12 : 3)); // aPull on shells stores three signed bytes
    const packed = g.getAttribute('aPull');
    expect(packed.normalized).toBe(!moving);
    if (!moving) {
      const day = g.getAttribute('aDay');
      let peak = 0, excess = 0;
      for (let i = 0; i < packed.count; i++) {
        const magnitude = Math.hypot(packed.getX(i), packed.getY(i), packed.getZ(i));
        peak = Math.max(peak, magnitude);
        excess = Math.max(excess, magnitude - day.getX(i));
      }
      expect(peak).toBeGreaterThan(.3);
      expect(excess).toBeLessThan(.01); // rounding of three signed bytes and one unsigned byte
    }
    expect(g.getAttribute('aFire').itemSize).toBe(4);
    for (const attr of ['aIndirect', 'aFire', 'aLamp', 'aContact']) {
      const a = g.getAttribute(attr);
      expect(a.count).toBe(g.getAttribute('position').count);
      expect(a.normalized).toBe(true);
    }
  }
  // The iron pot has a narrower highlight than plaster.
  expect(f.models!.getAttribute('aIndirect').getW(0)).toBeLessThan(.5);
  const walls = shells.plaster.getAttribute('aContact');
  let min = 1;
  for (let i = 0; i < walls.count; i++) min = Math.min(min, walls.getY(i));
  expect(min).toBeGreaterThan(WALL_BAND);
});

test('the daylight vector points towards a nearby opening, with no extra diffuse energy', () => {
  const window = PROBE_GRIDS[cook.index].windows[0];
  const outward = new THREE.Vector3(-window.nx, 0, -window.nz);
  const p = new THREE.Vector3(window.x, window.y, window.z).addScaledVector(outward, -.4);
  const direction = new THREE.Vector3();
  const share = skyShare(cook.index, p, outward, direction);
  expect(share).toBeCloseTo(skyShare(cook.index, p, outward));
  expect(direction.length()).toBeLessThanOrEqual(share);
  expect(direction.dot(outward)).toBeGreaterThan(.6 * share);
});

test('both hearths admit direct light through the mouth, with only bounce outside the stone cheeks', () => {
  const chart = ROOM_FORMS.find(r => r.prop.kind === 'chartHouse')!;
  const p = new THREE.Vector3(), bounce = new Float32Array(9);
  expect(fireShare(cook.index, p.set(3.2, .6, 0))).toBe(1);
  expect(fireShare(cook.index, p.set(4.25, 2, 0))).toBe(0);
  expect(fireShare(cook.index, p.set(4.25, .6, 1.5))).toBe(0);
  readBounce(cook.index, p.x, p.y, p.z, bounce);
  expect(bounce[3]).toBeGreaterThan(0);
  expect(fireShare(chart.index, p.set(-2.55, .45, 0))).toBe(1);
  expect(fireShare(chart.index, p.set(-3.35, .45, 1.1))).toBe(0);
});

test('the logs rest on the slab and the hearth has a hot core and a dim outer edge', () => {
  const { wood, stone } = buildShells(), inv = cook.frame.clone().invert();
  const logs = new THREE.Box3(), p = new THREE.Vector3(), pos = wood.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    if (wood.getAttribute('aHouse').getX(i) !== cook.index) continue;
    p.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(inv);
    // Exclude the half-timbered wall behind the firebox.
    if (p.x > HEARTHS.cookhouse.x0 && p.x < HEARTHS.cookhouse.x1 - .22 && Math.abs(p.z) < .75 && p.y < 1) logs.expandByPoint(p);
  }
  expect(logs.min.y).toBeCloseTo(HEARTH_TOP, 1);
  expect(logs.max.y).toBeLessThan(HEARTH_TOP + .15);
  expect(logs.max.z - logs.min.z).toBeGreaterThan(.8);
  const glow = stone.getAttribute('aGlow'), levels = new Set<number>();
  for (let i = 0; i < glow.count; i++) if (glow.getX(i) > 0) levels.add(glow.getX(i));
  expect(Math.min(...levels)).toBeLessThan(.02);
  expect(Math.max(...levels)).toBeGreaterThan(.4);
});

test('wall contacts share the floor atlas and darken the plaster behind shelves and posts', () => {
  const { width, height, data } = roomContacts().image;
  expect(width * height).toBeLessThanOrEqual(512 * 864);
  expect(data![0]).toBe(255);
  const back = new THREE.Vector3(0, 0, 1), uv = new Uint16Array(2);
  const mask = (x: number, y: number) => {
    wallUV(cook.index, new THREE.Vector3(x, y, -cook.iz), back, uv, 0);
    return data![Math.floor(uv[1] * height / 65535) * width + Math.floor(uv[0] * width / 65535)];
  };
  const clear = mask(.7, 2.45);
  expect(mask(.7, 1.4)).toBeLessThan(clear);
  expect(mask(0, 2.45)).toBeLessThan(clear);
});

test('local room light follows the same sky and fire as the room and fades at its door', () => {
  const surfaces = new Surfaces('high', null);
  const v = new HouseView(surfaces, baseMaterials(surfaces), houseGlass());
  const camera = new THREE.PerspectiveCamera();
  camera.position.copy(local(0, 1.5, 0));
  camera.updateMatrixWorld();
  const frame = (cycle: number) => v.update({ camera, cycle, seconds: 3, dt: 1 / 60, comers: [], n: 0, people: [] });
  const sample = (x: number, z: number) => {
    const p = local(x, 1, z), out = new THREE.Color();
    return { weight: v.life.sampleLight(p.x, p.y, p.z, out), out };
  };
  tellSky(v, skyAt({ day: 1, phase: 'day', t: 220 }));
  frame(220);
  const byFire = sample(3.5, 0), inShade = sample(-3, -2);
  expect(byFire.weight).toBe(1);
  expect(byFire.out.r).toBeGreaterThan(inShade.out.r);
  expect(byFire.out.r / byFire.out.b).toBeGreaterThan(inShade.out.r / inShade.out.b);
  expect(sample(0, cook.iz - .25).weight).toBeGreaterThan(0);
  expect(sample(0, cook.iz - .25).weight).toBeLessThan(1);
  expect(sample(0, cook.iz + .1).weight).toBe(0);
  tellSky(v, skyAt({ day: 1, phase: 'night', t: 100 }));
  frame(760);
  expect(sample(-3, -2).out.b).toBeLessThan(inShade.out.b * .1);
  expect(sample(3.5, 0).out.r).toBeGreaterThan(sample(-3, -2).out.r);
  expect(sample(3.5, 0).out.r).toBeLessThan(byFire.out.r * .5);
  v.life.dim(.2);
  const dim = sample(3.5, 0);
  v.life.dim(.6);
  expect(sample(3.5, 0).out.r).toBeCloseTo(dim.out.r * 3);
});

test('sun follows window orientation, transmission and the FX switch', () => {
  const surfaces = new Surfaces('high', null);
  const v = new HouseView(surfaces, baseMaterials(surfaces), houseGlass());
  const camera = new THREE.PerspectiveCamera();
  const sky = skyAt({ day: 1, phase: 'day', t: 150 });
  const frame = () => v.update({ camera, cycle: 150, seconds: 3, dt: 1 / 60, comers: [], n: 0, people: [] });
  const sample = (x: number, z: number) => {
    const p = local(x, 1, z), out = new THREE.Color();
    v.life.sampleLight(p.x, p.y, p.z, out);
    return out.r;
  };
  frame();
  // Cookhouse faces world north. The side window looks east and its light falls west.
  tellSky(v, { ...sky, sunDir: { x: .8, y: .6, z: 0 } });
  tell(v, LOW);
  const flat = sample(-cook.ix + 1, 0);
  tell(v, HIGH);
  expect(sample(-cook.ix + 1, 0)).toBeGreaterThan(flat);
  tellSky(v, { ...sky, sunDir: { x: -.8, y: .6, z: 0 } });
  expect(sample(-cook.ix + 1, 0)).toBeCloseTo(flat);
  tellSky(v, { ...sky, sunDir: { x: 0, y: .6, z: -.8 } });
  const shut = sample(0, cook.iz - .8);
  v.setBroken(cook.prop.id, true);
  frame();
  expect(sample(0, cook.iz - .8)).toBeGreaterThan(shut);
  v.setBroken(cook.prop.id, false);
  frame();
  expect(sample(0, cook.iz - .8)).toBeCloseTo(shut);
});

test('material and contact maps survive quality switches and distinguish the table from what stands on it', () => {
  const surfaces = new Surfaces('high', null);
  const v = new HouseView(surfaces, baseMaterials(surfaces), houseGlass());
  const uniforms = (v.shells[0].material as THREE.ShaderMaterial).uniforms;
  expect(uniforms.uShell.value).toBe(true);
  expect(uniforms.uNormal.value).toBe(surfaces.set('plaster').normalMap);
  const tex = uniforms.uContact.value as THREE.DataTexture;
  expect((v.shells[1].material as THREE.ShaderMaterial).uniforms.uRoughness.value).toBe(surfaces.set('timber').roughnessMap);
  const mask = (x: number, z: number, elevated = false) => {
    const uv = new Uint16Array(2);
    contactUV(cook.index, x, z, elevated, uv, 0);
    const u = uv[0] / 65535, v = uv[1] / 65535;
    return tex.image.data![Math.floor(v * tex.image.height) * tex.image.width + Math.floor(u * tex.image.width)];
  };
  const table = roomItems(cook.prop.id, 'cookhouse').find(i => i.spot === 'diningTable')!;
  expect(mask(table.x, table.z)).toBeLessThan(mask(0, 2.3));
  const bowl = roomItems(cook.prop.id, 'cookhouse').find(i => i.kind === 'bowl')!;
  expect(mask(bowl.x, bowl.z, true)).toBeLessThan(mask(table.x, table.z, true));
  for (const values of [HIGH, LOW, HIGH]) {
    tell(v, values);
    expect(uniforms.uDetail.value).toBe(values.fx === 'high' ? 1 : 0);
    expect(uniforms.uContact.value).toBe(tex);
  }
});

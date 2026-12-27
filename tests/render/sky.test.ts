import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import type { Phase } from '../../src/core/clock';
import { skyHooks } from '../../src/render/gfx/skyHook';
import { skyLight } from '../../src/render/gfx/skyLight';
import type { SceneLights } from '../../src/render/scene';
import { applySky, firstBuildSky, heldSunset, mixHex, sceneSky, skyAt, type Sky } from '../../src/render/sky';
import { HELD_AIR, LOW_BAND, hazeMask, hazeOf, skyParams, type SkyParams } from '../../src/render/gfx/skyLook';

const rgb = (hex: number): [number, number, number] => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
const at = (phase: Phase, t: number, day = 1): Sky => skyAt({ day, phase, t });

const luma = (c: THREE.Color): number => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
/**
 * All of a sky's light, as the eye takes it: the sun's (or the moon's), the hemisphere's (the mean of its sky and
 * ground colours, as a sphere of normals gets it) and the sky's own (env × skyLight), each by its colour's Rec. 709
 * luma, as skyLight is, with the colours as applySky sets them on the lights, in linear.
 */
function totalLight(sky: Sky): number {
  const lights: SceneLights = { hemi: new THREE.HemisphereLight(), sun: new THREE.DirectionalLight() };
  applySky(sky, lights, new THREE.Scene());
  const hemi = (luma(lights.hemi.color) + luma(lights.hemi.groundColor)) / 2;
  return lights.sun.intensity * luma(lights.sun.color) + lights.hemi.intensity * hemi + sky.env * skyLight(sky);
}

test('sky phases', () => {
  expect(skyAt({ day: 1, phase: 'day', t: 120 }).sunDir.y).toBeGreaterThan(0.5);
  expect(skyAt({ day: 1, phase: 'day', t: 120 }).fogFar).toBe(110); // the 30 m walls' world is seen 110 m out by day
  const n = skyAt({ day: 1, phase: 'night', t: 60 }); expect(n.isMoon).toBe(true); expect(n.fogFar).toBe(25);
});

describe("day 1's first build", () => {
  const seen = (t: number, day = 1, phase: Phase = 'night'): Sky => firstBuildSky(at(phase, t, day), { day, phase, t });
  test('the fog lifts while the walls move, and the night is itself again after', () => {
    expect(seen(0)).toEqual(at('night', 0));
    for (const t of [1.2, 5, 10]) expect(seen(t).fogFar, `${t}`).toBeCloseTo(CONFIG.FOG_DAY, 6);
    expect(seen(5).isMoon).toBe(true);
    expect(seen(12.5)).toEqual(at('night', 12.5));
  });
  test('it comes and goes with no jump', () => {
    let last = seen(0).fogFar;
    for (let t = 1 / 60; t < 14; t += 1 / 60) {
      const far = seen(t).fogFar;
      expect(Math.abs(far - last), `${t}`).toBeLessThan(2);
      last = far;
    }
  });
  test('no other night and no other hour has it', () => {
    for (let day = 2; day <= 7; day++) expect(seen(5, day)).toEqual(at('night', 5, day));
    for (const phase of ['dawn', 'day', 'dusk'] as const) expect(seen(5, 1, phase)).toEqual(at(phase, 5));
  });
});

describe('sky', () => {
  test('the day sun rises in the east (+x), sets in the west (-x) and stays above the horizon', () => {
    expect(at('day', 0).sunDir.x).toBeGreaterThan(0.5);
    expect(at('day', CONFIG.DAY).sunDir.x).toBeLessThan(-0.5);
    let lastX = Infinity;
    for (let t = 0; t <= CONFIG.DAY; t += 10) {
      const s = at('day', t);
      expect(s.isMoon).toBe(false);
      expect(s.fogFar).toBe(CONFIG.FOG_DAY);
      expect(s.sunDir.y).toBeGreaterThan(0);
      expect(Math.hypot(s.sunDir.x, s.sunDir.y, s.sunDir.z)).toBeCloseTo(1);
      expect(s.sunDir.x).toBeLessThan(lastX);
      lastX = s.sunDir.x;
    }
  });

  test('dusk is low, in the west and red-orange', () => {
    for (const t of [5, 20, 35]) {
      const s = at('dusk', t);
      expect(s.isMoon).toBe(false);
      expect(s.sunDir.y).toBeGreaterThan(0);
      expect(s.sunDir.y).toBeLessThan(0.35);
      expect(s.sunDir.x).toBeLessThan(-0.8);
      const [r, g, b] = rgb(s.sunColor);
      expect(r).toBeGreaterThan(200);
      expect(g).toBeLessThan(r * 0.8);
      expect(b).toBeLessThan(g);
      const [fr, , fb] = rgb(s.fogColor);
      expect(fr).toBeGreaterThan(fb);
    }
  });

  test('night is a cold blue moon arcing east to west, with close fog', () => {
    for (const t of [0, 40, 75, 110, 149]) {
      const s = at('night', t);
      expect(s.isMoon).toBe(true);
      expect(s.fogFar).toBe(CONFIG.FOG_NIGHT);
      expect(s.sunDir.y).toBeGreaterThan(0);
      for (const hex of [s.sunColor, s.fogColor, s.background]) {
        const [r, , b] = rgb(hex);
        expect(b).toBeGreaterThan(r);
      }
    }
    expect(at('night', 10).sunDir.x).toBeGreaterThan(0.5);
    expect(at('night', 140).sunDir.x).toBeLessThan(-0.5);
    expect(at('night', 75).sunIntensity).toBeLessThan(at('day', 120).sunIntensity / 2);
    // The ambient is no measure of the night: by day the sky's own light (the environment map, Task 5) does what the
    // hemisphere did, so the night's fill need not sit under the day's. All the light is (R5-15): noon's is at least
    // 4 x the middle of the night's (4.10 against 1.02 since Task 8's night; 0.58 before).
    expect(totalLight(at('day', CONFIG.DAY / 2))).toBeGreaterThanOrEqual(4 * totalLight(at('night', CONFIG.NIGHT / 2)));
  });

  test('dawn blends from the night look into the next morning', () => {
    const night = at('night', CONFIG.NIGHT);
    const dawn0 = at('dawn', 0);
    expect(dawn0.fogFar).toBeCloseTo(night.fogFar);
    expect(dawn0.background).toBe(night.background);
    const mid = at('dawn', CONFIG.DAWN / 2);
    expect(mid.fogFar).toBeGreaterThan(CONFIG.FOG_NIGHT);
    expect(mid.fogFar).toBeLessThan(CONFIG.FOG_DAY);
    expect(mid.isMoon).toBe(false);
    expect(mid.sunDir.x).toBeGreaterThan(0.5); // the sun comes up in the east
    const end = at('dawn', CONFIG.DAWN, 1), morning = at('day', 0, 2);
    expect(end.fogFar).toBeCloseTo(morning.fogFar);
    expect(end.background).toBe(morning.background);
    expect(end.sunDir.x).toBeCloseTo(morning.sunDir.x);
    expect(end.sunDir.y).toBeCloseTo(morning.sunDir.y);
  });

  test('day hands over to dusk without a jump', () => {
    const a = at('day', CONFIG.DAY), b = at('dusk', 0);
    expect(b).toEqual({ ...a, sunDir: expect.any(Object) });
    expect(b.sunDir.x).toBeCloseTo(a.sunDir.x);
    expect(b.sunDir.y).toBeCloseTo(a.sunDir.y);
  });

  test('the light is dim where the sun hands over to the moon, so the shadow flip is not seen', () => {
    expect(at('dusk', CONFIG.DUSK).sunIntensity).toBeLessThan(0.2);
    expect(at('night', 0).sunIntensity).toBeLessThan(0.2);
    expect(at('night', CONFIG.NIGHT).sunIntensity).toBeLessThan(0.2);
    expect(at('dawn', 0).sunIntensity).toBeLessThan(0.2);
  });

  test('skyAt stays a pure module: sky.ts imports three for types only', () => {
    const src = readFileSync('src/render/sky.ts', 'utf8');
    expect(src).not.toMatch(/^import (?!type )[^;]*from 'three'/m);
  });

  test('every keyframe carries an exposure, an environment level and a night amount, blended like the rest', () => {
    const noon = at('day', CONFIG.DAY / 2), night = at('night', CONFIG.NIGHT / 2);
    expect(noon).toMatchObject({ exposure: 0.78, env: 0.15, night: 0 });
    expect(night).toMatchObject({ exposure: 0.97, env: 2.45, night: 1 }); // Task 8: under ACES's toe, the night reads as today's (R8-1)
    // Between keyframes they blend as the other numbers do: a quarter of the way from MORNING to NOON.
    expect(at('day', CONFIG.DAY / 8).exposure).toBeCloseTo(0.85 + (0.78 - 0.85) / 4, 10);
    // The night comes in through dusk and goes out through dawn, and is 0 all day.
    expect(at('dusk', CONFIG.DUSK / 3).night).toBe(0);
    expect(at('dusk', CONFIG.DUSK).night).toBe(1);
    expect(at('dawn', CONFIG.DAWN / 2)).toMatchObject({ exposure: 1.1, env: 0.05, night: 0.5 });
    for (let t = 0; t <= CONFIG.DAY; t += 50) expect(at('day', t).night).toBe(0);
    expect(at('night', 0)).toMatchObject({ exposure: 0.97, env: 0.15, night: 1 }); // MOONSET: the light hands over, the held maps swap
  });

  test('look C\'s light at its three anchors: noon, dusk and night, for the physical sky and ACES', () => {
    const pick = (s: Sky) => [s.sunColor, s.sunIntensity, s.fogColor];
    expect(pick(at('day', CONFIG.DAY / 2))).toEqual([0xfff1dc, 4.2, 0xb4c2cc]);
    expect(pick(at('dusk', CONFIG.DUSK / 3))).toEqual([0xff9050, 3.2, 0xc08a70]);
    expect(pick(at('night', CONFIG.NIGHT / 2))).toEqual([0x9fb6ff, 1.6, 0x1e2a48]); // the fog lighter and bluer than the walls (Task 8)
    // The hemisphere is a fill now that the sky lights the scene (Task 5): a quarter of what it was by day, more at dusk
    // as the sky dims; dusk's and the night's are Task 8's.
    expect([at('day', CONFIG.DAY / 2).ambient, at('dusk', CONFIG.DUSK / 3).ambient, at('night', CONFIG.NIGHT / 2).ambient]).toEqual([0.33, 1.55, 0.68]);
    // R8-5: dusk's fill lifts its shade to today's, and its exposure takes the sunlit side down to it (Task 8).
    expect(at('dusk', CONFIG.DUSK / 3)).toMatchObject({ ambient: 1.55, env: 0.68, exposure: 0.48 });
    // ACES at these exposures takes the sun up: it is brighter at every keyframe than it was under no tone mapping.
    for (const [phase, t, before] of [['day', 0, 2.1], ['day', CONFIG.DAY, 2.3], ['dawn', CONFIG.DAWN / 2, 1.0], ['night', CONFIG.NIGHT / 2, 0.62]] as const) {
      expect(at(phase, t).sunIntensity, `${phase} ${t}`).toBeGreaterThan(before);
    }
  });

  test('R8-7 (Task 8 fix round): the fill of dusk\'s last keys is lifted, so no frame before the settled night is darker than it', () => {
    // The frame means are measured (shots' track views; the commits' tables): the night's corridor is 0.042, and dusk
    // fell to 0.018 at GLOAM and 0.020 at MOONSET under it. Only the fill moves: the colours, exposures and envs stay.
    // MOONSET keeps the night's colours, exposure and env of 0.15 (the held maps swap there); dawn starts from it.
    expect(at('night', 0)).toMatchObject({ ambient: 1.33, env: 0.15, exposure: 0.97, sunIntensity: 0.08 });
    expect(at('dusk', CONFIG.DUSK).ambient).toBe(1.33);
    expect(at('dawn', 0).ambient).toBe(1.33);
    // GLOAM, at 92 % of dusk: its fill carries the corridor down to the night's, not under it.
    const gloam = at('dusk', CONFIG.DUSK * 0.92);
    expect(gloam.ambient).toBeCloseTo(0.86, 9);
    expect(gloam.env).toBeCloseTo(0.03, 9);
    expect(gloam.exposure).toBeCloseTo(1.35, 9);
    // EMBER, the gates' red warning as they start to close: its colours stay; its fill keeps the corridor over the night's.
    expect(at('dusk', CONFIG.DUSK - CONFIG.GATE_CLOSE)).toMatchObject({ ambient: 0.8, env: 0.04, exposure: 1.15, sunColor: 0xe8582e, fogColor: 0x7a3c38, background: 0x5a2838 });
    // The afternoon, NOON's and EVENING's blend, is as it was.
    const afternoon = at('day', CONFIG.DAY * 0.7);
    expect(afternoon.ambient).toBeCloseTo(0.314, 12);
    expect(afternoon.env).toBeCloseTo(0.154, 12);
  });

  test('applySky calls the scene\'s hook with the sky it was given, and does nothing more without one', () => {
    const lights: SceneLights = { hemi: new THREE.HemisphereLight(), sun: new THREE.DirectionalLight() };
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0, 1, 2);
    scene.background = new THREE.Color(0);
    const sky = at('day', 120);
    expect(() => applySky(sky, lights, scene)).not.toThrow(); // no hook: as before
    expect(lights.sun.intensity).toBe(sky.sunIntensity);
    const hook = vi.fn((s: Sky) => {
      expect(lights.hemi.intensity).toBe(s.ambient); // the last thing applySky does
      expect((scene.background as THREE.Color).getHex()).toBe(0x123456);
    });
    skyHooks.set(scene, hook);
    applySky(sky, lights, scene, 0x123456);
    expect(hook).toHaveBeenCalledTimes(1);
    expect(hook.mock.calls[0][0]).toBe(sky);
    applySky(sky, lights, new THREE.Scene()); // another scene's hook is not this one's
    expect(hook).toHaveBeenCalledTimes(1);
    skyHooks.delete(scene);
  });

  test('mixHex blends each channel', () => {
    expect(mixHex(0x000000, 0xffffff, 0.5)).toBe(0x808080);
    expect(mixHex(0x102030, 0xa0b0c0, 0)).toBe(0x102030);
    expect(mixHex(0x102030, 0xa0b0c0, 1)).toBe(0xa0b0c0);
    expect(mixHex(0xff0000, 0x0000ff, 0.25)).toBe(0xbf0040);
  });
});

test('the night is the dimmest time and the moon is cool', () => {
  const night = skyAt({ day: 1, phase: 'night', t: CONFIG.NIGHT / 2 }), noon = skyAt({ day: 1, phase: 'day', t: CONFIG.DAY / 2 });
  expect(night.sunIntensity * night.exposure).toBeLessThan(noon.sunIntensity * noon.exposure);
  expect(night.sunColor & 255).toBeGreaterThan((night.sunColor >> 16) & 255); // bluer than red
});

// Beta 15c: Sunset's scene (spec §12.1: "The sun stops on the horizon and doesn't set") showed no sun at Low or High:
// at dusk the haze is full (fogFar about 48 m) up to 45°, and the sun is behind it. Its scene's sky holds the sun low in
// the west with the haze lifted, so its disc is seen.
describe("Sunset's held sun", () => {
  const DUSKS = [0, 10, 20, 30, 45].map((t) => skyAt({ day: 7, phase: 'dusk', t }));
  test('in every dusk, the sun is behind the haze: what the scene had', () => {
    for (const sky of DUSKS.slice(1)) expect(hazeMask(sky.sunDir.y, hazeOf(sky.fogFar))).toBeGreaterThan(0.5);
  });
  test('held: low in the west, just over the low band, the haze lifted, its disc seen; no night in it', () => {
    for (const dusk of DUSKS) {
      const sky = sceneSky('end.sunset', dusk);
      expect(sky).toEqual(heldSunset(dusk));
      const { x, y, z } = sky.sunDir;
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 9);
      expect(x).toBeLessThan(-0.95); // west, where the sitter faces
      expect(y).toBeGreaterThan(LOW_BAND); // over the band that is the fog's colour at every hour
      expect(Math.asin(y) * 180 / Math.PI).toBeLessThan(8); // on the horizon
      expect(hazeMask(y, hazeOf(sky.fogFar))).toBeLessThan(0.05);
      expect(sky.fogFar).toBe(CONFIG.FOG_DAY);
      expect(sky.night).toBe(0);
      expect(sky.isMoon).toBe(false);
    }
  });
  test("held in clear air: the dome's disc tight with little halo (the dusky air's halo filled the frame, and High's bloom the rest)", () => {
    const out = {} as SkyParams;
    for (const dusk of DUSKS) {
      const p = skyParams(sceneSky('end.sunset', dusk), out);
      expect({ turbidity: p.turbidity, rayleigh: p.rayleigh, mieCoefficient: p.mieCoefficient, mieDirectionalG: p.mieDirectionalG }).toEqual(HELD_AIR);
      expect(p.stars).toBe(0);
      expect(skyParams(dusk, {} as SkyParams).turbidity).not.toBe(HELD_AIR.turbidity); // the hour's own sky keeps its air
    }
    expect(HELD_AIR.mieCoefficient).toBeLessThan(0.004); // less than even a clear noon's
  });
  test('every other scene, and play, keep the sky as it is', () => {
    const dusk = DUSKS[1]!;
    expect(sceneSky(null, dusk)).toBe(dusk);
    for (const id of ['end.nowall', 'end.crash', 'end.double', 'nameFlash'] as const) expect(sceneSky(id, dusk)).toBe(dusk);
  });
});

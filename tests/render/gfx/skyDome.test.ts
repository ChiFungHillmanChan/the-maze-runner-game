import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import { DAWN_SKY_ORDER, DOME_ORDER, OVER_DOME_ORDER, SKY_MAX, SkyDome } from '../../../src/render/gfx/skyDome';
import { HAZE_LOW_FROM, HAZE_LOW_TO } from '../../../src/render/gfx/placedFog';
import { presetValues } from '../../../src/render/gfx/settings';
import { CLOUD_COVERAGE, fogDensity, hazeMask, hazeOf, skyParams, type SkyParams } from '../../../src/render/gfx/skyLook';
import { TWILIGHT_GLSL } from '../../../src/render/gfx/twilight';
import { GREY_FOG } from '../../../src/render/grey/greySky';
import { heldSunset, skyAt } from '../../../src/render/sky';

const blank = (): SkyParams => ({
  turbidity: 0, rayleigh: 0, mieCoefficient: 0, mieDirectionalG: 0, scale: 0, cloudTime: 0, nightDriftX: 0, nightDriftY: 0, stars: 0,
});

/** Every drawable in the dome's group, by name. */
function parts(d: SkyDome): Map<string, THREE.Mesh | THREE.Points> {
  const out = new Map<string, THREE.Mesh | THREE.Points>();
  d.group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints) out.set(o.name, o as THREE.Mesh | THREE.Points);
  });
  return out;
}

/** A uniform's value as plain numbers. */
const plain = (v: unknown): unknown => {
  if (v instanceof THREE.Color) return v.toArray();
  if (v instanceof THREE.Vector3 || v instanceof THREE.Vector2) return v.toArray();
  return v;
};

/** Every uniform's value (the day dome's, which the env dome shares), the stars' opacity and the moon's place. */
function snapshot(d: SkyDome): unknown {
  const u = Object.fromEntries(Object.entries(d.dayMaterial.uniforms).map(([k, v]) => [k, plain(v.value)]));
  const p = parts(d);
  const stars = p.get('skyStars')!, moon = p.get('skyMoon')!;
  return {
    u,
    stars: { opacity: (stars.material as THREE.PointsMaterial).opacity, visible: stars.visible },
    moon: { visible: moon.visible, quaternion: moon.quaternion.toArray(), position: moon.position.toArray() },
    env: Object.fromEntries(Object.entries((d.envScene.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material.uniforms)
      .map(([k, v]) => [k, plain(v.value)])),
  };
}

test('the day dome is three\'s Sky, patched: it still carries the scale and the haze', () => {
  const d = new SkyDome();
  const f = d.dayMaterial.fragmentShader;
  expect(f).toMatch(/skyScale/);
  expect(f).toMatch(/hazeColor/);
  expect(f).toMatch(/Preetham|rayleighPhase/); // three's own scattering, kept
  expect(d.dayMaterial.uniforms.cloudCoverage.value).toBe(0.4);
  expect(d.dayMaterial.uniforms.cloudDensity.value).toBe(0.5);
  // A rotation-only view, depth on the far plane: the dome is at infinity, whatever the camera's far plane.
  expect(d.dayMaterial.vertexShader).toMatch(/mat3\( viewMatrix \)/);
  expect(d.dayMaterial.vertexShader).toMatch(/gl_Position\.z = gl_Position\.w/);
  expect(f).not.toMatch(/vWorldPosition - cameraPosition/);
});

test('the distant yard silhouette follows the eye only in the visible dome, never across the held sunset', () => {
  const d = new SkyDome(), m = d.dayMaterial, f = m.fragmentShader;
  const day = skyAt({ day: 1, phase: 'day', t: 20 });
  for (const s of [day, heldSunset(day), day]) {
    d.set(s);
    expect(m.uniforms.yardHorizon.value).toBe(s.heldSun ? 0 : 1);
  }
  expect(f).toContain('showSunDisc * yardHorizon');
  expect(f.indexOf('float wallCover =')).toBeGreaterThan(f.indexOf('vec3 direction = normalize( vWorldPosition );'));
  expect(f.indexOf('vec3 direction = normalize( vWorldPosition );')).toBeGreaterThan(f.indexOf('void main() {'));
  expect(f).toContain('yardSilhouette( cameraPosition, direction )');
  expect(f.indexOf('if ( distanceToWall <= 0.0 ) return 0.0;')).toBeGreaterThan(f.indexOf('float distanceToWall ='));
  expect(f.indexOf('float veil =')).toBeGreaterThan(f.indexOf('if ( distanceToWall <= 0.0 )'));
  expect(f.indexOf('texColor = mix( texColor, hazeHere, wallCover )')).toBeGreaterThan(f.indexOf('hazeHere = mix('));
  expect(f.indexOf('texColor = mix( texColor, hazeHere, wallCover )')).toBeLessThan(f.indexOf('texColor *= skyDim'));
  d.dispose();
});

test('daylight haze meets the distant wall before dimming and leaves the grey zone and full night alone', () => {
  const d = new SkyDome(), f = d.dayMaterial.fragmentShader;
  expect(f).toContain('showSunDisc * daylightAmount( skyAirDensity )');
  expect(f).toContain('daylightAir( hazeHere, direction.y, dayAir )');
  expect(f.indexOf('daylightAir( hazeHere')).toBeLessThan(f.indexOf('texColor = mix( texColor, hazeHere, wallCover )'));
  expect(f).toContain('smoothstep( 0.013, 0.015, density ) * ( 1.0 - smoothstep( 0.018, 0.031, density ) )');
  expect(fogDensity(GREY_FOG)).toBeLessThan(0.013);
  expect(fogDensity(CONFIG.FOG_DAY)).toBeGreaterThan(0.015);
  expect(fogDensity(CONFIG.FOG_DAY)).toBeLessThan(0.018);
  expect(fogDensity(CONFIG.FOG_NIGHT)).toBeGreaterThan(0.031);
  d.dispose();
});

test('twilight shares the scene fog gradient, with cloud relief restricted to the visible sky', () => {
  const d = new SkyDome(), { uniforms: u, fragmentShader: f } = d.dayMaterial;
  for (const phase of ['day', 'dusk', 'night', 'dawn'] as const) {
    const sky = skyAt({ day: 1, phase, t: phase === 'dusk' ? CONFIG.DUSK / 3 : 3 });
    d.set(sky);
    expect(u.skyAirDensity.value).toBe(fogDensity(sky.fogFar));
    expect(u.skyFogFar.value).toBe(sky.fogFar);
  }
  expect(f).toContain(TWILIGHT_GLSL);
  expect(f).toContain('showSunDisc * twilightAmount( skyAirDensity )');
  expect(f).toContain('twilightAir( hazeHere, direction, twilight )');
  expect(f.indexOf('float openSky =')).toBeGreaterThan(f.indexOf('if ( twilight > 0.0 && wallCover < 1.0'));
  expect(f.indexOf('float fold = noise( p *')).toBeGreaterThan(f.lastIndexOf('if ( cloudCoverage > 0.0 )'));
  expect(f.indexOf('texColor = mix( texColor, bank')).toBeLessThan(f.indexOf('texColor = mix( texColor, hazeHere, wallCover'));
  d.dispose();
});

test('visible daylight has wind-sheared cloud detail, but the environment keeps its calibrated cloud field', () => {
  const d = new SkyDome(), f = d.dayMaterial.fragmentShader;
  expect(f).toContain('if ( showSunDisc > 0.5 )');
  expect(f).toContain('fbm( cloudUV * 1000.0, evolve )');
  expect(f).toContain('skyScale > 0.0 && direction.y > 0.0');
  expect(f.indexOf('cloudDetail( cloudUV')).toBeGreaterThan(f.indexOf('cloudCoverage > 0.0'));
  expect(f).not.toMatch(/sampler2D/);
  d.dispose();
});

test('one dome, one shader: day, night and haze summed before tone mapping, opaque, capped at SKY_MAX', () => {
  const d = new SkyDome();
  const m = d.dayMaterial;
  const domes = [...parts(d).values()].filter((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).material instanceof THREE.ShaderMaterial
    && ((o as THREE.Mesh).material as THREE.ShaderMaterial).uniforms.skyScale !== undefined);
  expect(domes).toHaveLength(1);
  expect((domes[0] as THREE.Mesh).material).toBe(m);
  expect(m.blending).not.toBe(THREE.AdditiveBlending);
  expect(m.transparent).toBe(false);
  expect(m.toneMapped).toBe(true);
  const f = m.fragmentShader;
  const at = (s: string): number => f.indexOf(s);
  expect(at('texColor = texColor * skyScale;')).toBeGreaterThan(0);
  // Fix 1: the night's sky only where there is night: a uniform branch, so Low pays nothing for it by day.
  expect(at('if ( night > 0.0 ) texColor += nightSky( direction ) * night;')).toBeGreaterThan(at('texColor = texColor * skyScale;'));
  expect(f.split('nightSky( direction )').length - 1).toBe(1);
  expect(at('mix( texColor, hazeHere, hazeMask(')).toBeGreaterThan(at('if ( night > 0.0 )'));
  expect(at('min( texColor, vec3( SKY_MAX ) )')).toBeGreaterThan(at('mix( texColor, hazeHere'));
  expect(at('#include <tonemapping_fragment>')).toBeGreaterThan(at('min( texColor, vec3( SKY_MAX ) )'));
  expect(at('#include <colorspace_fragment>')).toBeGreaterThan(at('#include <tonemapping_fragment>'));
  expect(SKY_MAX).toBe(64);
  expect(f).toMatch(/#define SKY_MAX 64\.0/);
});

test('everything in the sky draws after the opaque world (early depth rejects it under walls), before Phase 4\'s dawn sky, and GTAO skips it', () => {
  const p = parts(new SkyDome());
  expect([...p.keys()].sort()).toEqual(['skyDome', 'skyMoon', 'skyStars']);
  for (const o of p.values()) {
    expect(o.renderOrder).toBeGreaterThan(0);
    expect(o.renderOrder).toBeLessThan(DAWN_SKY_ORDER);
    expect(o.frustumCulled).toBe(false);
    expect(o.userData.noAO).toBe(true);
    const m = o.material as THREE.Material;
    expect(m.depthWrite).toBe(false);
    expect((m as THREE.ShaderMaterial).fog).toBeFalsy();
  }
  expect(p.get('skyDome')!.renderOrder).toBe(DOME_ORDER);
  expect(p.get('skyStars')!.renderOrder).toBe(OVER_DOME_ORDER);
  expect(p.get('skyMoon')!.renderOrder).toBe(OVER_DOME_ORDER);
  expect(DOME_ORDER).toBeLessThan(OVER_DOME_ORDER);
  expect((p.get('skyStars')!.material as THREE.Material).blending).toBe(THREE.AdditiveBlending);
  // The moon adds its light, faded by the haze (fix 1): none of it where the haze is whole.
  expect((p.get('skyMoon')!.material as THREE.Material).blending).toBe(THREE.AdditiveBlending);
});

test('fix 1: the moon fades into the night haze as the stars do: none of it at the horizon under full haze, more with height', () => {
  const d = new SkyDome();
  const moon = parts(d).get('skyMoon') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  expect(moon.material.uniforms.haze).toBe(d.dayMaterial.uniforms.haze); // the one haze, the dome's
  expect(moon.material.fragmentShader).toContain('float hazeMask( float y, float haze )');
  expect(moon.material.fragmentShader).toContain('moonColor * skyDim * ( 1.0 - hazeMask( normalize( vMoonDir ).y, haze ) )');
  expect(moon.material.vertexShader).toContain('vMoonDir = mat3( modelMatrix ) * position;');
  // The moon's share of its light, 1 - hazeMask (the shader's sum, in the twin): 0 at the horizon under full haze, and
  // rising with height.
  const share = (deg: number, haze: number): number => 1 - hazeMask(Math.sin((deg * Math.PI) / 180), haze);
  expect(share(0, 1)).toBe(0);
  expect(share(0, 0)).toBe(0); // at and below the horizon, always the fog
  let prev = -1;
  for (let deg = 0; deg <= 90; deg += 5) {
    expect(share(deg, 1)).toBeGreaterThanOrEqual(prev);
    prev = share(deg, 1);
  }
  expect(share(90, 1)).toBe(1);
  expect(share(30, 0)).toBe(1);
  // Where it rises and sets (the night's first and last moments, 9° up, full haze), it is wholly hidden: it never pops.
  for (const t of [0, CONFIG.NIGHT]) {
    const sky = skyAt({ day: 1, phase: 'night', t });
    expect(share((Math.asin(sky.sunDir.y) * 180) / Math.PI, hazeOf(sky.fogFar)), `t ${t}`).toBe(0);
  }
});

test('fix 1: the night dome drifts by the Sky\'s nightDrift, not by the day clouds\' time', () => {
  const d = new SkyDome();
  const f = d.dayMaterial.fragmentShader;
  expect(f).toContain('uniform vec2 nightDrift;');
  expect(f).toContain('* 1.6 + nightDrift;');
  expect(f).not.toMatch(/time \* NIGHT_DRIFT/);
  const sky = skyAt({ day: 1, phase: 'night', t: 40 }), p = skyParams(sky, blank());
  d.set(sky);
  expect((d.dayMaterial.uniforms.nightDrift.value as THREE.Vector2).toArray()).toEqual([p.nightDriftX, p.nightDriftY]);
});

test('the stars: 2,400 on the upper dome, the same every time; the moon is about a degree across', () => {
  const a = parts(new SkyDome()).get('skyStars')!, b = parts(new SkyDome()).get('skyStars')!;
  const pos = a.geometry.getAttribute('position');
  expect(pos.count).toBe(2400);
  expect(Array.from(pos.array as Float32Array)).toEqual(Array.from(b.geometry.getAttribute('position').array as Float32Array));
  for (let i = 0; i < pos.count; i++) {
    expect(pos.getY(i)).toBeGreaterThan(0);
    expect(Math.hypot(pos.getX(i), pos.getY(i), pos.getZ(i))).toBeCloseTo(1, 5);
  }
  const moon = parts(new SkyDome()).get('skyMoon')!;
  moon.geometry.computeBoundingSphere();
  const r = moon.geometry.boundingSphere!.radius, centre = moon.geometry.boundingSphere!.center.length();
  expect((2 * Math.atan2(r, centre) * 180) / Math.PI).toBeGreaterThan(0.8);
  expect((2 * Math.atan2(r, centre) * 180) / Math.PI).toBeLessThan(1.3);
});

test('set takes every number from the Sky: the Preetham sky, the night, the haze in the fog\'s colour, the stars, the moon', () => {
  const d = new SkyDome();
  const night = skyAt({ day: 1, phase: 'night', t: CONFIG.NIGHT / 2 });
  d.set(night);
  const u = d.dayMaterial.uniforms, p = skyParams(night, blank());
  expect(u.skyScale.value).toBe(0);
  expect(u.night.value).toBe(1);
  expect(u.time.value).toBe(p.cloudTime);
  expect((u.nightDrift.value as THREE.Vector2).toArray()).toEqual([p.nightDriftX, p.nightDriftY]);
  expect(u.haze.value).toBe(hazeOf(night.fogFar));
  expect((u.hazeColor.value as THREE.Color).getHex()).toBe(night.fogColor);
  expect((u.sunPosition.value as THREE.Vector3).toArray()).toEqual([night.sunDir.x, night.sunDir.y, night.sunDir.z]);
  const parts_ = parts(d), stars = parts_.get('skyStars')!, moon = parts_.get('skyMoon')!;
  expect((stars.material as THREE.PointsMaterial).opacity).toBe(1);
  expect(stars.visible).toBe(true);
  expect(moon.visible).toBe(true);
  const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(moon.quaternion);
  expect(ahead.distanceTo(new THREE.Vector3(night.sunDir.x, night.sunDir.y, night.sunDir.z))).toBeLessThan(1e-6);

  const noon = skyAt({ day: 1, phase: 'day', t: CONFIG.DAY / 2 });
  d.set(noon);
  expect(u.skyScale.value).toBe(0.5);
  expect(u.night.value).toBe(0);
  expect(u.turbidity.value).toBe(4);
  expect(u.haze.value).toBe(0);
  expect(stars.visible).toBe(false); // no stars by day: not even drawn
  expect(moon.visible).toBe(false);
});

test('the env dome shares every uniform but its cloud cover, shows no sun disc, is never dimmed, and holds neither moon nor stars', () => {
  const d = new SkyDome();
  expect(d.envScene.children).toHaveLength(1);
  const env = d.envScene.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  expect(env.material).not.toBe(d.dayMaterial);
  expect(env.material.fragmentShader).toBe(d.dayMaterial.fragmentShader);
  for (const [k, v] of Object.entries(d.dayMaterial.uniforms)) {
    if (k === 'showSunDisc' || k === 'skyDim' || k === 'hazeLow' || k === 'cloudCoverage') continue;
    expect(env.material.uniforms[k]).toBe(v); // the same uniform object: set once, both see it
  }
  // The low haze is the day dome's alone (Task 15, F-18): the env dome's is its haze colour, the Sky's, wherever the eye is.
  expect(env.material.uniforms.hazeLow).toBe(env.material.uniforms.hazeColor);
  expect(env.material.uniforms.hazeLow).not.toBe(d.dayMaterial.uniforms.hazeLow);
  // The cloud cover is the day dome's own (B7): Low draws the dome without clouds, never the light from the sky.
  expect(env.material.uniforms.cloudCoverage).not.toBe(d.dayMaterial.uniforms.cloudCoverage);
  expect(d.dayMaterial.uniforms.showSunDisc.value).toBe(1);
  expect(env.material.uniforms.showSunDisc.value).toBe(0);
  d.dim(0.2);
  expect(env.material.uniforms.skyDim.value).toBe(1); // the environment light dims through its own intensity (Task 5)
});

test('R4-A3: dim(k) scales the dome (sky and haze), the moon and the stars by k; set() gives the Sky\'s values back', () => {
  const d = new SkyDome();
  const night = skyAt({ day: 1, phase: 'night', t: 30 });
  const stars = parts(d).get('skyStars') as THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  const moon = parts(d).get('skyMoon') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  d.set(night);
  const undimmed = snapshot(d);
  expect(d.dayMaterial.uniforms.skyDim.value).toBe(1);
  const full = stars.material.opacity;
  d.dim(0.3);
  d.dim(0.3); // twice in a frame: the same as once
  expect(d.dayMaterial.uniforms.skyDim.value).toBe(0.3);
  expect(moon.material.uniforms.skyDim).toBe(d.dayMaterial.uniforms.skyDim); // one number for the dome and the moon
  expect(stars.material.opacity).toBeCloseTo(full * 0.3, 12);
  expect((d.dayMaterial.uniforms.hazeColor.value as THREE.Color).getHex()).toBe(night.fogColor); // the dim is the shader's
  d.set(night);
  expect(snapshot(d)).toEqual(undimmed);
  // In the shader: the haze mixed in first, then the dim over sky and haze alike, then the cap; the moon by the same.
  const f = d.dayMaterial.fragmentShader;
  const at = (x: string): number => f.indexOf(x);
  expect(at('texColor *= skyDim;')).toBeGreaterThan(at('texColor = mix( texColor, hazeHere'));
  expect(at('texColor *= skyDim;')).toBeLessThan(at('texColor = min( texColor, vec3( SKY_MAX ) );'));
  expect(moon.material.fragmentShader).toContain('moonColor * skyDim');
});

test('Task 15: with no low colour the dome is as it was; with one, the haze is it at the horizon and the Sky\'s by 34°', () => {
  const d = new SkyDome();
  const env = d.envScene.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  const u = d.dayMaterial.uniforms, hex = (k: string, m = u): number => (m[k].value as THREE.Color).getHex();
  const dusk = skyAt({ day: 1, phase: 'dusk', t: CONFIG.DUSK / 3 });
  // No low colour: the low haze is the Sky's fog, as the haze above it is, so the dome is as it was.
  d.set(dusk);
  expect([hex('hazeLow'), hex('hazeColor')]).toEqual([dusk.fogColor, dusk.fogColor]);
  const asItWas = snapshot(d);
  // A low colour: the haze low down is it; the haze above, and the env dome's at every height, stay the Sky's.
  const low = new THREE.Color(0x58607a);
  d.set(dusk, low);
  expect(hex('hazeLow')).toBe(0x58607a);
  expect(hex('hazeColor')).toBe(dusk.fogColor);
  expect([hex('hazeLow', env.material.uniforms), hex('hazeColor', env.material.uniforms)]).toEqual([dusk.fogColor, dusk.fogColor]);
  expect(u.hazeLow.value).not.toBe(low); // copied, not kept: the caller's colour is its own
  // setLow writes the low haze alone (the scene's draw, from the final camera: F-1); set() puts the Sky's back.
  d.setLow(new THREE.Color(0x203040));
  expect(hex('hazeLow')).toBe(0x203040);
  expect(hex('hazeColor')).toBe(dusk.fogColor);
  d.set(dusk);
  expect(snapshot(d)).toEqual(asItWas);
  // In the shader: one mix where the haze colour is read, the low colour at the horizon, the Sky's from 34° up.
  const f = d.dayMaterial.fragmentShader, at = (x: string): number => f.indexOf(x);
  expect(f).toContain(`#define SKY_HAZE_LOW_FROM ${HAZE_LOW_FROM.toFixed(8)}`);
  expect(f).toContain(`#define SKY_HAZE_LOW_TO ${HAZE_LOW_TO.toFixed(8)}`);
  const mix = 'vec3 hazeHere = mix( hazeLow, hazeColor, smoothstep( SKY_HAZE_LOW_FROM, SKY_HAZE_LOW_TO, direction.y ) );';
  expect(at(mix)).toBeGreaterThan(at('if ( night > 0.0 )'));
  expect(at('texColor = mix( texColor, hazeHere, hazeMask( direction.y, haze ) );')).toBeGreaterThan(at(mix));
  expect(f.split('hazeColor').length - 1).toBe(2); // its uniform line, and the one mix: the haze is read nowhere else
  // The moon and the stars fade by the haze's mask as before: they never read its colour.
  const p = parts(d);
  expect((p.get('skyMoon') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material.fragmentShader).not.toMatch(/hazeLow|hazeColor/);
  expect(((p.get('skyStars') as THREE.Points).material as THREE.Material).onBeforeCompile.toString()).not.toMatch(/hazeLow|hazeColor/);
});

test('setLow allocates nothing either: the low haze keeps its colour object', () => {
  const d = new SkyDome(), held = d.dayMaterial.uniforms.hazeLow.value;
  d.set(skyAt({ day: 1, phase: 'dusk', t: 20 }), new THREE.Color(0x102030));
  d.setLow(new THREE.Color(0x405060));
  expect(d.dayMaterial.uniforms.hazeLow.value).toBe(held);
});

test('Review Focus 3: set() is the Sky value and nothing else: the ending\'s morning light after a night', () => {
  const d = new SkyDome();
  const morning = skyAt({ day: 1, phase: 'day', t: 0 });
  d.set(skyAt({ day: 3, phase: 'night', t: 60 }));
  d.set(morning);
  const a = snapshot(d);
  const fresh = new SkyDome();
  fresh.set(morning);
  expect(a).toEqual(snapshot(fresh));
});

test('set allocates nothing: the uniforms keep their value objects', () => {
  const d = new SkyDome();
  const before = Object.fromEntries(Object.entries(d.dayMaterial.uniforms).map(([k, v]) => [k, v.value]));
  for (const t of [0, 100, 300]) d.set(skyAt({ day: 1, phase: 'day', t }));
  d.set(skyAt({ day: 1, phase: 'night', t: 30 }));
  for (const [k, v] of Object.entries(d.dayMaterial.uniforms)) {
    if (typeof v.value === 'object') expect(v.value).toBe(before[k]);
  }
});

test('dispose frees the geometries and the materials', () => {
  const d = new SkyDome();
  let freed = 0;
  const seen = new Set<object>();
  const count = (x: THREE.EventDispatcher<{ dispose: object }>): void => {
    if (seen.has(x)) return;
    seen.add(x);
    x.addEventListener('dispose', () => freed++);
  };
  for (const o of [...parts(d).values(), d.envScene.children[0] as THREE.Mesh]) {
    count(o.geometry as never);
    count(o.material as never);
  }
  d.dispose();
  expect(freed).toBe(seen.size);
});

test('B7: Low draws the day dome without its clouds (fx low), Medium to Ultra with them; the env dome keeps them on every preset', () => {
  const d = new SkyDome();
  const env = d.envScene.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  expect(d.dayMaterial.uniforms.cloudCoverage.value).toBe(CLOUD_COVERAGE); // until the values are heard, as it was
  for (const p of ['low', 'medium', 'high', 'ultra'] as const) {
    d.graphics(presetValues(p, { touch: false, shortSide: 1080 }));
    expect(d.dayMaterial.uniforms.cloudCoverage.value, p).toBe(p === 'low' ? 0 : 0.4); // three's Sky skips its cloud noise at 0
    expect(env.material.uniforms.cloudCoverage.value, p).toBe(0.4); // the light from the sky is the same on every preset
  }
  d.dispose();
});

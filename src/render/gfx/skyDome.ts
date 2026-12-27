import * as THREE from 'three';
import { Sky as ThreeSky } from 'three/examples/jsm/objects/Sky.js';
import { CONFIG } from '../../config';
import { TWILIGHT_GLSL } from './twilight';
import { BASE_WALL_FACE } from '../../core/baseLayout';
import { mulberry32 } from '../../core/rng';
import type { Sky } from '../sky';
import { HAZE_LOW_FROM, HAZE_LOW_TO } from './placedFog';
import type { GraphicsValues } from './settings';
import {
  CLOUD_COVERAGE, CLOUD_DENSITY, HAZE_FULL, HAZE_GONE, LOW_BAND, NIGHT_BELOW, NIGHT_CLOUD, NIGHT_COVER, NIGHT_HORIZON, NIGHT_TOP, SKY_MAX,
  fogDensity, hazeOf, skyParams, type SkyParams,
} from './skyLook';

// The physical sky (Task 4): one dome whose one shader sums three's Preetham sky (Sky.js, with its clouds), scaled down
// and gone at night, and the mockup's painted night dome, then mixes in the haze, which is the fog's own colour toward
// the horizon (R4-4), all in linear light before tone mapping (R4-3). Over it, 2,400 stars and a moon, both faded by
// the same haze. All of it is at infinity: a rotation-only view and depth on the far plane, so the night's 35 m far
// plane never cuts it, and it writes no depth, takes no fog, and is drawn after the opaque world (the dome at DOME_ORDER, the stars
// and the moon at OVER_DOME_ORDER), behind the world and the ending's dawn sky (DAWN_SKY_ORDER), by depth. Everything it shows is set from the Sky value alone (set), so a fixed moment of the day is a
// still sky. envScene holds a second dome on the same uniforms with no sun disc, moon or stars, for the environment
// light (Task 5). Low down, the haze takes the placed fog's colour (stage 3 Task 15: placedFog, set by the scene from the
// eye's place), turning to the Sky's own fog colour by HAZE_LOW_TO; the env dome's haze is the Sky's at every height.

export { SKY_MAX };

const STAR_COUNT = 2400;
const STAR_SEED = 17;
const STAR_SIZE = 1.6;
const STAR_COLOR: readonly [number, number, number] = [1.6, 1.6, 1.8];
const MOON_COLOR: readonly [number, number, number] = [3.5, 3.4, 3.1];
/** The moon's disc is this many degrees across. */
const MOON_DEGREES = 1;

// Drawn after the opaque world, never before it (perf, 2026-12-17): three sorts the opaque list by renderOrder ahead of
// depth, so a dome drawn first shaded its Preetham sky and cloud noise under every wall pixel, then the walls painted
// over it. On the far plane (z = w) with depth testing on, drawn last it is rejected by the early depth test wherever the
// world already stands, and shades only the sky that shows. It writes no depth, so nothing opaque drawn after it may rely
// on drawing over it unless it writes depth itself: the ending's dawn sky (render/beyond, no depth write) draws at
// DAWN_SKY_ORDER, after the dome, stars and moon, as it did before. Transparent objects are a list of their own, after all of these.
export const DOME_ORDER = 900;
export const OVER_DOME_ORDER = 901;
/** The ending's dawn sky (render/beyond): over the dome, stars and moon, as before. */
export const DAWN_SKY_ORDER = 902;

const glslFloat = (x: number): string => x.toFixed(8);

/** The haze mask (skyLook's hazeMask), in GLSL: the same sum on the same numbers. */
const HAZE_GLSL = /* glsl */ `
#define SKY_LOW_BAND ${glslFloat(LOW_BAND)}
#define SKY_HAZE_FULL ${glslFloat(HAZE_FULL)}
#define SKY_HAZE_GONE ${glslFloat(HAZE_GONE)}
float hazeMask( float y, float haze ) {
	return max( 1.0 - smoothstep( 0.0, SKY_LOW_BAND, y ), haze * ( 1.0 - smoothstep( SKY_HAZE_FULL, SKY_HAZE_GONE, y ) ) );
}`;

/** The mockup's painted night dome (gradient and soft clouds), in linear light; its own noise, apart from Sky.js's. */
const NIGHT_GLSL = /* glsl */ `
uniform float skyAirDensity;
uniform float skyFogFar;
${TWILIGHT_GLSL}
uniform float skyScale;
uniform float night;
uniform vec3 hazeColor;
uniform vec3 hazeLow;
uniform float haze;
uniform float skyDim;
uniform vec3 nightTop;
uniform vec3 nightHorizon;
uniform vec3 nightBelow;
uniform vec3 nightCloud;
uniform float nightCover;
uniform vec2 nightDrift;
#define SKY_MAX ${SKY_MAX.toFixed(1)}
#define SKY_HAZE_LOW_FROM ${glslFloat(HAZE_LOW_FROM)}
#define SKY_HAZE_LOW_TO ${glslFloat(HAZE_LOW_TO)}
${HAZE_GLSL}
float nightHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float nightNoise( vec2 p ) {
	vec2 i = floor( p ), f = fract( p );
	f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( nightHash( i ), nightHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( nightHash( i + vec2( 0.0, 1.0 ) ), nightHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
float nightFbm( vec2 p ) {
	float s = 0.0, a = 0.5;
	for ( int i = 0; i < 5; i ++ ) { s += a * nightNoise( p ); p *= 2.03; a *= 0.5; }
	return s;
}
vec3 nightSky( vec3 d ) {
	float h = d.y;
	vec3 col = h > 0.0 ? mix( nightHorizon, nightTop, pow( h, 0.55 ) ) : mix( nightHorizon, nightBelow, pow( max( - h, 0.0 ), 0.4 ) );
	if ( h > 0.0 ) {
		vec2 p = d.xz / ( h + 0.12 ) * 1.6 + nightDrift;
		float c = smoothstep( 1.0 - nightCover, 1.0 - nightCover + 0.28, nightFbm( p ) ) * smoothstep( 0.0, 0.18, h );
		vec3 cc = nightCloud * ( 0.82 + 0.3 * nightFbm( p * 2.0 + 3.0 ) );
		col = mix( col, cc, c * 0.85 );
	}
	return col;
}`;

// The two sides at the far corner of the yard can run behind the camera's far plane.
// At that distance the walls are entirely fog coloured. Continue their actual outline in
// the visible sky, without extending the camera or drawing more of the maze.
// A ray through an open gate also hits the far wall when the eye is outside.
const YARD_GLSL = /* glsl */ `
uniform float yardHorizon;
float yardSilhouette( vec3 eye, vec3 ray ) {
    const float extent = ${glslFloat(BASE_WALL_FACE)};
    const float rim = ${glslFloat(CONFIG.WALL_H)};
    vec2 exitAt = ( extent - sign( ray.xz ) * eye.xz ) / max( abs( ray.xz ), vec2( 0.0001 ) );
    float distanceToWall = min( exitAt.x, exitAt.y );
    if ( distanceToWall <= 0.0 ) return 0.0;
    // The exit must be on a wall segment. An eye in the maze can look past a
    // corner without crossing the yard, or have both intersections behind it.
    vec2 hit = abs( eye.xz + ray.xz * distanceToWall );
    float onWall = 1.0 - smoothstep( extent + 0.01, extent + 0.18, max( hit.x, hit.y ) );
    float height = eye.y + distanceToWall * ray.y;
    float twilight = twilightAmount( skyAirDensity );
    float fogFar = mix( ${glslFloat(CONFIG.FOG_DAY)}, skyFogFar, twilight );
    float blur = 0.16 + 0.82 * smoothstep( fogFar, fogFar * 1.5, distanceToWall );
    // The wall's last row stays opaque. Veil the sky immediately above it in
    // the same coloured air, even where geometry ends before the far corner.
    float veil = twilight * min( 11.0, distanceToWall * 0.19 )
        + daylightAmount( skyAirDensity ) * smoothstep( fogFar * 0.88, fogFar * 1.3, distanceToWall ) * 3.5;
    return onWall * smoothstep( fogFar * 0.78, fogFar * 0.95, distanceToWall )
        * ( 1.0 - smoothstep( rim - blur, rim + blur + veil, height ) );
}`;

// Use the same four gradient samples as Sky.js. Rotate and stretch the finer
// layers along the wind to form wisps that break up the edges of the banks.
// Their signed density also shades the soft hollows below the sunlit crowns.
const CLOUD_GLSL = /* glsl */ `
float cloudDetail( vec2 uv, float drift, out float relief ) {
    vec2 p = uv * 1850.0;
    const mat2 turn = mat2( 0.8, 0.6, -0.6, 0.8 );
    float bank = noise( p );
    vec2 q = turn * p * 2.8 + drift;
    float fold = noise( q );
    vec2 tuft = turn * q * 3.3 + drift + 0.48 * fold;
    float billow = noise( tuft );
    float wisp = noise( ( turn * tuft ) * vec2( 2.4, 3.8 ) + drift );
    relief = 0.52 * fold + 0.36 * billow + 0.12 * wisp;
    return bank + relief;
}`;

/** three's Sky shader as Sky.js defines it (its types declare SkyShader as a bare object). */
const SKY_SHADER = ThreeSky.SkyShader as {
  uniforms: Record<string, THREE.IUniform>;
  vertexShader: string;
  fragmentShader: string;
};

/** Replaces `from` in `text`, which must hold it: a three upgrade that moves it fails here, not in the picture. */
function patch(text: string, from: string | RegExp, to: string): string {
  const found = typeof from === 'string' ? text.includes(from) : from.test(text);
  if (!found) throw new Error(`skyDome: three's Sky shader has changed (no ${String(from)})`);
  return text.replace(from, to);
}

/** three's Sky shader, at infinity, with the night, the haze and the cap summed in before its tone mapping. */
function skyShaders(): { vertexShader: string; fragmentShader: string } {
  let v = SKY_SHADER.vertexShader;
  v = patch(v, /vec4 worldPosition = modelMatrix \* vec4\( position, 1\.0 \);\s*vWorldPosition = worldPosition\.xyz;/,
    'vWorldPosition = position; // a direction in the world\'s own axes: the dome is never moved or turned');
  v = patch(v, 'gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );',
    'gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 ); // the camera turns, never moves, against it');
  if (!v.includes('gl_Position.z = gl_Position.w;')) throw new Error('skyDome: three\'s Sky no longer draws on the far plane');
  let f = SKY_SHADER.fragmentShader;
  f = patch(f, 'uniform float time;', `uniform float time;\n${NIGHT_GLSL}\n${YARD_GLSL}`);
  f = patch(f, 'void main() {', `${CLOUD_GLSL}\nvoid main() {`);
  // No daylight scattering below the horizon, at full night or under opaque haze.
  f = patch(f, 'vec3 direction = normalize( vWorldPosition - cameraPosition );', `
    vec3 direction = normalize( vWorldPosition );
    vec3 texColor = vec3( 0.0 );
    float twilight = showSunDisc * twilightAmount( skyAirDensity );
    float wallCover = 0.0;
    if ( showSunDisc * yardHorizon > 0.5 && direction.y > 0.0 && ( direction.y < 0.4 || twilight > 0.0 ) )
        wallCover = yardSilhouette( cameraPosition, direction );
    if ( skyScale > 0.0 && direction.y > 0.0 && wallCover < 1.0 && hazeMask( direction.y, haze ) < 1.0 ) {`);
  f = patch(f, /vec3 (texColor = \( Lin \+ L0 \))/, '$1');
  f = patch(f, 'float cloudNoise = clamp( fbm( cloudUV * 1000.0, evolve ) * 0.7 + 0.5, 0.0, 1.0 );', `
    float relief = 0.0, density;
    if ( showSunDisc > 0.5 ) density = cloudDetail( cloudUV, evolve, relief );
    else density = fbm( cloudUV * 1000.0, evolve );
    float cloudNoise = clamp( density * 0.7 + 0.5, 0.0, 1.0 );`);
  f = patch(f, 'vec3 cloudColor = skyAmbient + sunColor * shade;', `
    vec3 cloudColor = skyAmbient + sunColor * shade;
    if ( showSunDisc > 0.5 ) {
        float hollow = smoothstep( 0.04, 0.38, depth ) * clamp( 0.64 - 1.3 * relief, 0.0, 1.0 );
        cloudColor *= mix( vec3( 1.0 ), vec3( 0.42, 0.51, 0.64 ), hollow );
        // Light on thin edges facing the sun, blue-grey undersides in the
        // deep banks. Reuse the existing samples, even in the fine wisps.
        float facing = max( 0.0, dot( direction, vSunDirection ) );
        float bank = smoothstep( 0.08, 0.47, depth - 0.24 * relief );
        cloudColor *= mix( vec3( 1.0 ), vec3( 0.48, 0.58, 0.76 ), bank * ( 1.0 - 0.7 * facing ) );
        cloudColor += ( 1.0 - bank ) * facing * facing * sunColor * vec3( 0.28, 0.17, 0.05 );
    }`);
  f = patch(f, 'gl_FragColor = vec4( texColor, 1.0 );', [
    '}', // day sky
    '// Day (scaled, none at night) and night in one sum, then the haze in the fog\'s colour, in linear light (R4-3, R4-4).',
    '\t\t\ttexColor = texColor * skyScale;',
    '\t\t\tif ( night > 0.0 ) texColor += nightSky( direction ) * night; // a uniform branch: no night sky to pay for by day',
    '\t\t\t// The haze\'s colour: the placed fog\'s low down, the Sky\'s from SKY_HAZE_LOW_TO up (Task 15).',
    '\t\t\tvec3 hazeHere = mix( hazeLow, hazeColor, smoothstep( SKY_HAZE_LOW_FROM, SKY_HAZE_LOW_TO, direction.y ) );',
    '\t\t\tfloat dayAir = showSunDisc * daylightAmount( skyAirDensity );',
    '\t\t\tif ( dayAir > 0.0 ) hazeHere = daylightAir( hazeHere, direction.y, dayAir );',
    '\t\t\tif ( twilight > 0.0 ) hazeHere = twilightAir( hazeHere, direction, twilight );',
    '\t\t\ttexColor = mix( texColor, hazeHere, hazeMask( direction.y, haze ) );',
    // Above the silhouette, light catches the lower faces of the high clouds.
    // No second scattering pass. Low skips the noise, keeping the solar glow.
    `if ( twilight > 0.0 && wallCover < 1.0 && direction.y > 0.12 && direction.y < 0.94 ) {
        float openSky = twilight * smoothstep( 0.12, 0.52, direction.y ) * ( 1.0 - smoothstep( 0.70, 0.94, direction.y ) );
        float toward = max( dot( direction, vSunDirection ), 0.0 );
        float warmth = toward * toward;
        vec3 backlight = hazeHere * vec3( 1.2, 0.64, 0.32 );
        vec3 bank = texColor * vec3( 0.86, 0.97, 1.09 ) + backlight * warmth * 0.48;
        if ( cloudCoverage > 0.0 ) {
            vec2 p = direction.xz / ( direction.y + 0.14 ) * 3.1 + nightDrift;
            float fold = noise( p * 3.7 ) + 0.38 * noise( p * 10.8 );
            float depth = smoothstep( -0.24, 0.34, noise( p + 0.21 * fold ) + 0.42 * fold );
            vec3 lit = backlight * ( 0.19 + 0.68 * warmth ) * ( 1.0 - depth * 0.68 );
            bank = mix( bank, bank * 0.62 + lit, depth );
        }
        texColor = mix( texColor, bank, openSky );
    }`,
    '\t\t\ttexColor = mix( texColor, hazeHere, wallCover );',
    '\t\t\ttexColor *= skyDim; // a scene\'s dark (dimLights, R4-A3): sky and haze alike, so the haze stays the fog\'s',
    '\t\t\ttexColor = min( texColor, vec3( SKY_MAX ) );',
    '\t\t\tgl_FragColor = vec4( texColor, 1.0 );',
  ].join('\n'));
  return { vertexShader: v, fragmentShader: f };
}

/** The moon's disc and the stars: a rotation-only view (with the object's own turn, for the moon) and the far plane. */
const MOON_VERTEX = /* glsl */ `
varying vec3 vMoonDir;
void main() {
	vMoonDir = mat3( modelMatrix ) * position;
	gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * vMoonDir, 1.0 );
	gl_Position.z = gl_Position.w;
}`;
/** The moon adds its light, faded by the haze as the stars are: none of it where the sky is the fog's colour. */
const MOON_FRAGMENT = /* glsl */ `
uniform vec3 moonColor;
uniform float skyDim;
uniform float haze;
varying vec3 vMoonDir;
${HAZE_GLSL}
void main() {
	gl_FragColor = vec4( moonColor * skyDim * ( 1.0 - hazeMask( normalize( vMoonDir ).y, haze ) ), 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`;

/** Seeded points on the upper dome, at unit distance (the mockup's spread). */
function starGeometry(): THREE.BufferGeometry {
  const r = mulberry32(STAR_SEED);
  const pos = new Float32Array(STAR_COUNT * 3);
  for (let i = 0; i < STAR_COUNT; i++) {
    const a = r() * Math.PI * 2, y = r() ** 0.7 * 0.98 + 0.02, s = Math.sqrt(1 - y * y);
    pos.set([Math.cos(a) * s, y, Math.sin(a) * s], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return geo;
}

const NEG_Z = new THREE.Vector3(0, 0, -1);

export class SkyDome {
  /** The dome, the stars and the moon: add it to the scene. */
  readonly group = new THREE.Group();
  /** A second dome on the same uniforms, with no sun disc, moon or stars, for the environment light (Task 5). */
  readonly envScene = new THREE.Scene();
  /** The one dome's material: three's Sky, patched. */
  readonly dayMaterial: THREE.ShaderMaterial;
  private readonly envMaterial: THREE.ShaderMaterial;
  private readonly stars: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private readonly moon: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly dome: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly params: SkyParams = {
    turbidity: 0, rayleigh: 0, mieCoefficient: 0, mieDirectionalG: 0, scale: 0, cloudTime: 0, nightDriftX: 0, nightDriftY: 0, stars: 0,
  };
  private readonly dir = new THREE.Vector3();

  constructor() {
    const shared: Record<string, THREE.IUniform> = {
      ...THREE.UniformsUtils.clone(SKY_SHADER.uniforms),
      skyScale: { value: 0 },
      skyAirDensity: { value: 0 },
      skyFogFar: { value: CONFIG.FOG_DAY },
      night: { value: 0 },
      hazeColor: { value: new THREE.Color() },
      haze: { value: 0 },
      yardHorizon: { value: 1 },
      skyDim: { value: 1 },
      nightDrift: { value: new THREE.Vector2() },
      nightTop: { value: new THREE.Color(NIGHT_TOP) },
      nightHorizon: { value: new THREE.Color(NIGHT_HORIZON) },
      nightBelow: { value: new THREE.Color(NIGHT_BELOW) },
      nightCloud: { value: new THREE.Color(NIGHT_CLOUD) },
      nightCover: { value: NIGHT_COVER },
    };
    shared.cloudCoverage.value = CLOUD_COVERAGE;
    shared.cloudDensity.value = CLOUD_DENSITY;
    const { vertexShader, fragmentShader } = skyShaders();
    // The env dome is never dimmed: a scene's dark dims the environment light through its own intensity (Task 5). Nor is
    // its haze placed: its low haze is its haze colour, the Sky's, so the light from the sky never hangs on the eye's place
    // (Task 15, F-18). The day dome's low haze is its own.
    const dome = (showSunDisc: number, dim: THREE.IUniform, low: THREE.IUniform): THREE.ShaderMaterial => new THREE.ShaderMaterial({
      name: 'SkyDome', uniforms: { ...shared, showSunDisc: { value: showSunDisc }, skyDim: dim, hazeLow: low }, vertexShader, fragmentShader,
      side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: true, transparent: false, blending: THREE.NormalBlending,
    });
    this.dayMaterial = dome(1, shared.skyDim, { value: new THREE.Color() });
    this.envMaterial = dome(0, { value: 1 }, shared.hazeColor);
    // The day dome's own cloud cover (B7): graphics() takes it to 0 where the effects are Low, and three's Sky then skips
    // its cloud noise (0.03-0.11 ms on Low). The env dome keeps the shared cover, so the light from the sky never changes.
    this.dayMaterial.uniforms.cloudCoverage = { value: CLOUD_COVERAGE };
    const box = new THREE.BoxGeometry(1, 1, 1);
    this.dome = new THREE.Mesh(box, this.dayMaterial);
    this.dome.name = 'skyDome';
    this.dome.renderOrder = DOME_ORDER;
    const envDome = new THREE.Mesh(box, this.envMaterial);
    envDome.name = 'skyDomeEnv';
    envDome.frustumCulled = false;
    this.envScene.add(envDome);

    const starMaterial = new THREE.PointsMaterial({
      size: STAR_SIZE, sizeAttenuation: false, color: new THREE.Color().setRGB(...STAR_COLOR), blending: THREE.AdditiveBlending,
      depthWrite: false, fog: false, transparent: false,
    });
    starMaterial.name = 'SkyStars';
    // At infinity like the dome, and fading into the haze as the sky behind them does.
    starMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.haze = shared.haze;
      shader.vertexShader = patch(shader.vertexShader, 'void main() {', `uniform float haze;\nvarying float vStarFade;\n${HAZE_GLSL}\nvoid main() {`);
      shader.vertexShader = patch(shader.vertexShader, '#include <project_vertex>', [
        'vec4 mvPosition = vec4( mat3( viewMatrix ) * transformed, 1.0 );',
        '\tgl_Position = projectionMatrix * mvPosition;',
        '\tgl_Position.z = gl_Position.w;',
        '\tvStarFade = 1.0 - hazeMask( normalize( transformed ).y, haze );',
      ].join('\n'));
      shader.fragmentShader = patch(shader.fragmentShader, 'void main() {', 'varying float vStarFade;\nvoid main() {');
      shader.fragmentShader = patch(shader.fragmentShader, '#include <opaque_fragment>', '#include <opaque_fragment>\n\tgl_FragColor.a *= vStarFade;');
    };
    starMaterial.customProgramCacheKey = () => 'skyStars';
    this.stars = new THREE.Points(starGeometry(), starMaterial);
    this.stars.name = 'skyStars';
    this.stars.renderOrder = OVER_DOME_ORDER;

    const half = Math.tan(((MOON_DEGREES / 2) * Math.PI) / 180);
    const moonMaterial = new THREE.ShaderMaterial({
      name: 'SkyMoon', uniforms: { moonColor: { value: new THREE.Color().setRGB(...MOON_COLOR) }, skyDim: shared.skyDim, haze: shared.haze },
      vertexShader: MOON_VERTEX, fragmentShader: MOON_FRAGMENT, depthWrite: false, fog: false, toneMapped: true, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, transparent: false,
    });
    this.moon = new THREE.Mesh(new THREE.CircleGeometry(half, 32).translate(0, 0, -1), moonMaterial);
    this.moon.name = 'skyMoon';
    this.moon.renderOrder = OVER_DOME_ORDER;

    for (const o of [this.dome, this.stars, this.moon]) {
      o.frustumCulled = false; // at infinity, wherever the camera is
      o.userData.noAO = true;
    }
    this.group.name = 'sky';
    this.group.add(this.dome, this.stars, this.moon);
  }

  /**
   * Sets every uniform, the stars and the moon from `sky` alone, and the low haze from `low` (the placed fog, in linear
   * light), or the Sky's fog colour without one: no allocation, nothing kept from the last call.
   */
  set(sky: Sky, low?: THREE.Color): void {
    const p = skyParams(sky, this.params);
    const u = this.dayMaterial.uniforms;
    u.turbidity.value = p.turbidity;
    u.rayleigh.value = p.rayleigh;
    u.mieCoefficient.value = p.mieCoefficient;
    u.mieDirectionalG.value = p.mieDirectionalG;
    (u.sunPosition.value as THREE.Vector3).set(sky.sunDir.x, sky.sunDir.y, sky.sunDir.z);
    u.time.value = p.cloudTime;
    (u.nightDrift.value as THREE.Vector2).set(p.nightDriftX, p.nightDriftY);
    u.skyScale.value = p.scale;
    u.skyAirDensity.value = fogDensity(sky.fogFar);
    u.skyFogFar.value = sky.fogFar;
    u.night.value = sky.night;
    (u.hazeColor.value as THREE.Color).setHex(sky.fogColor);
    if (low) (u.hazeLow.value as THREE.Color).copy(low);
    else (u.hazeLow.value as THREE.Color).setHex(sky.fogColor);
    u.haze.value = hazeOf(sky.fogFar);
    u.yardHorizon.value = sky.heldSun ? 0 : 1;
    u.skyDim.value = 1;
    this.stars.material.opacity = p.stars;
    this.stars.visible = p.stars > 0;
    this.moon.visible = sky.isMoon;
    this.moon.quaternion.setFromUnitVectors(NEG_Z, this.dir.set(sky.sunDir.x, sky.sunDir.y, sky.sunDir.z).normalize());
  }

  /** The graphics values: the day dome's clouds are drawn but where the effects (fx) are Low; the env dome's always (B7). */
  graphics(v: Readonly<Pick<GraphicsValues, 'fx'>>): void {
    this.dayMaterial.uniforms.cloudCoverage.value = v.fx === 'low' ? 0 : CLOUD_COVERAGE;
  }

  /**
   * The low haze alone, from `low` (the placed fog, in linear light): the scene writes it at the draw, from the final camera
   * (F-1). Copied, not kept; set() puts the Sky's back. No allocation.
   */
  setLow(low: THREE.Color): void {
    (this.dayMaterial.uniforms.hazeLow.value as THREE.Color).copy(low);
  }

  /**
   * A scene's dark (dimLights, ruling R4-A3): the dome (sky and haze), the moon and the stars at `k` of what set() gave
   * them this frame. Written from set()'s numbers, never multiplied in, so a second call is the same as one; set() puts
   * them back to the Sky's.
   */
  dim(k: number): void {
    this.dayMaterial.uniforms.skyDim.value = k;
    this.stars.material.opacity = this.params.stars * k;
  }

  dispose(): void {
    this.dome.geometry.dispose();
    this.dayMaterial.dispose();
    this.envMaterial.dispose();
    this.stars.geometry.dispose();
    this.stars.material.dispose();
    this.moon.geometry.dispose();
    this.moon.material.dispose();
  }
}

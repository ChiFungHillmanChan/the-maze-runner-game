import * as THREE from 'three';
import { POT, roomItems } from '../../core/houseRooms';
import { WIND } from '../gfx/wind';
import { ROOM_FORMS } from './rooms';

// The steam off the cookhouse pot (base detail part 6b): a few soft puffs rising from the stew and thinning out, each a
// card turned to the eye in its vertex shader on the wind clock (WIND.uTime), so it costs nothing on the CPU per frame.
// One draw, transparent, writing no depth, casting nothing; render/base/houseView shows it only while the cookhouse's
// room is drawn and its pot is on (render/base/life LIFE.pot). Built once, at load.

/** Puffs in the column, each a quad. */
export const STEAM_PUFFS = 7;
/** How high a puff rises over its life (m), how long it lives (s), and its size at the start and end (m). */
export const STEAM = { rise: 0.75, life: 2.6, from: 0.1, to: 0.34 } as const;

const VERT = `#define RISE ${STEAM.rise.toFixed(3)}
#define LIFE ${STEAM.life.toFixed(3)}
#define FROM ${STEAM.from.toFixed(3)}
#define TO ${STEAM.to.toFixed(3)}
uniform float uTime;
uniform vec3 uFoot;
attribute vec2 aCorner;
attribute float aPhase;
varying vec2 vUv;
varying float vAlpha;
varying float vRise;
void main() {
	float a = fract( uTime / LIFE + aPhase );
	vec3 world = uFoot + vec3( sin( a * 5.0 + aPhase * 17.0 ) * 0.05, a * RISE, cos( a * 4.0 + aPhase * 11.0 ) * 0.05 );
	vec4 mv = viewMatrix * vec4( world, 1.0 );
	mv.xy += aCorner * mix( FROM, TO, a );
	gl_Position = projectionMatrix * mv;
	vUv = aCorner * 0.5 + 0.5;
	vRise = a;
	vAlpha = smoothstep( 0.0, 0.15, a ) * ( 1.0 - smoothstep( 0.4, 1.0, a ) );
}`;

const FRAG = `uniform float uOn;
uniform vec3 uColor;
varying vec2 vUv;
varying float vAlpha;
varying float vRise;
void main() {
	float r = length( vUv - 0.5 ) * 2.0;
	float soft = 1.0 - smoothstep( 0.2, 1.0, r );
	vec3 tint = mix( vec3(1., .54, .23), uColor, smoothstep(.0, .72, vRise) );
	gl_FragColor = vec4( tint, 0.25 * soft * vAlpha * uOn );
	#include <colorspace_fragment>
}`;

/** The steam mesh: its geometry (STEAM_PUFFS quads), its material, over the cookhouse pot in the world. */
export function buildSteam(): THREE.Mesh {
  const cook = ROOM_FORMS.find((r) => r.prop.kind === 'cookhouse');
  if (!cook) throw new Error('the base has no cookhouse to steam');
  // The stew's top in the pot (render/base/life draws it there): the pot's top on the hearth, less its rim.
  const pot = roomItems(cook.prop.id, 'cookhouse').find((i) => i.spot === 'hearth')!;
  const foot = new THREE.Vector3(POT.x, pot.y + pot.size[2] - 0.05, POT.z).applyMatrix4(cook.frame);
  const corner: number[] = [], phase: number[] = [], index: number[] = [];
  for (let i = 0; i < STEAM_PUFFS; i++) {
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      corner.push(x, y);
      phase.push(i / STEAM_PUFFS);
    }
    const k = i * 4;
    index.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const g = new THREE.BufferGeometry();
  // A position for three's bookkeeping (bounds, culling): every corner at the foot; the shader places the cards.
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Array<number>(STEAM_PUFFS * 4).fill(0).flatMap(() => [foot.x, foot.y, foot.z]), 3));
  g.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 2));
  g.setAttribute('aPhase', new THREE.Float32BufferAttribute(phase, 1));
  g.setIndex(index);
  g.boundingSphere = new THREE.Sphere(foot.clone().setY(foot.y + STEAM.rise / 2), STEAM.rise + STEAM.to);
  const m = new THREE.ShaderMaterial({
    name: 'steam',
    uniforms: { uTime: WIND.uTime, uFoot: { value: foot }, uOn: { value: 0 }, uColor: { value: new THREE.Color(0.78, 0.76, 0.72) } },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'rooms:steam';
  mesh.castShadow = mesh.receiveShadow = false;
  mesh.renderOrder = 2;
  mesh.visible = false;
  return mesh;
}

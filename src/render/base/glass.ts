import * as THREE from 'three';
import { HOUSES } from './interior';

// The base's glass (base detail part 6.4): every window pane and door lamp of the houses, one transparent mesh (one draw),
// drawn after the opaque things with no depth write, seen through from both sides: a little tinted, a little of the
// sky's light caught on it (stronger as it is seen edge-on), so a room shows through it by day. Each pane glows by its
// own house's room (uLit: 0 dark to 1 lit, render/base/houseLife), softly, since the lit room itself now shows through
// it; a door's lamp (aHouse −1) glows by the sky's dark alone, as all the glass did before (windowGlow).

/** The glow a lit room's pane gets at full (× the sky's window glow share: render/base/pure/glow), and a lamp's. */
export const PANE_GLOW = 0.22;
export const LAMP_GLOW = 1;

const VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute float aHouse;
uniform float uLit[${HOUSES}];
uniform float uLamp;
varying float vGlow;
varying vec3 vN;
varying vec3 vView;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vec4 mvPosition = viewMatrix * w;
  gl_Position = projectionMatrix * mvPosition;
  int h = int(aHouse + 0.5);
  vGlow = aHouse < -0.5 ? uLamp : uLit[h];
  vN = normalize(mat3(modelMatrix) * normal);
  vView = cameraPosition - w.xyz;
  #include <fog_vertex>
}
`;

const FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform vec3 uTint;
uniform vec3 uSkyCol;
uniform vec3 uGlowCol;
uniform float uGlow;
uniform float uDim;
varying float vGlow;
varying vec3 vN;
varying vec3 vView;
void main() {
  vec3 v = normalize(vView);
  float edge = 1.0 - abs(dot(normalize(vN), v));
  float fres = 0.06 + 0.5 * pow(edge, 4.0);
  vec3 col = uTint * (1.0 - fres) * 0.25 + uSkyCol * fres;
  float glow = vGlow * uGlow;
  col += uGlowCol * glow * uDim;
  float alpha = clamp(0.16 + fres + 0.12 * glow, 0.0, 0.95);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

/** The glass's material and its numbers: each house's lit share, the sky's glow and dimming. */
export interface HouseGlass extends THREE.ShaderMaterial {
  readonly uniforms: {
    uLit: { value: number[] };
    uLamp: { value: number };
    uGlow: { value: number };
    uDim: { value: number };
    uSkyCol: { value: THREE.Color };
    uTint: { value: THREE.Color };
    uGlowCol: { value: THREE.Color };
  } & Record<string, THREE.IUniform>;
}

export function houseGlass(): HouseGlass {
  const m = new THREE.ShaderMaterial({
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uLit: { value: new Array<number>(HOUSES).fill(0) },
      uLamp: { value: LAMP_GLOW },
      uGlow: { value: 0 },
      uDim: { value: 1 },
      uSkyCol: { value: new THREE.Color(0.5, 0.6, 0.7) },
      uTint: { value: new THREE.Color(0x3a4a48) },
      uGlowCol: { value: new THREE.Color(0xffa040) },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    // One draw (part 6.8): both sides in one pass, the panes thin and flat, so their order within it never shows.
    forceSinglePass: true,
    fog: true,
  }) as HouseGlass;
  m.name = 'houseGlass';
  return m;
}

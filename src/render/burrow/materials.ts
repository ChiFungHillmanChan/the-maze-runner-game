import * as THREE from 'three';
import { CONFIG } from '../../config';
import { BURROW_WALL_H } from '../../story/burrow';
import { projectUvPatch } from '../gfx/projectUv';
import { sessionSurfaces } from '../gfx/surfaces';
import { WIND } from '../gfx/wind';

// The shaft's riveted sheet continues below the lift. One program for the shell, its fittings
// and the occupied beds. Pools on the metal come from the regular overhead fixtures, without
// adding point lights or changing the lantern. Saturated reds and greens mark luminous parts.
const LIGHT = /* glsl */ `
  // The maze's noise channels carry runoff, blotches, pitting and broad patches of damp.
  vec4 wear = texture2D(tWear, pMapUv * 0.62);
  float stain = smoothstep(0.52, 0.83, dot(wear, vec4(0.32, 0.22, 0.16, 0.30)));
  float rust = smoothstep(0.57, 0.75, 0.75 * wear.a + 0.25 * wear.b);
  diffuseColor.rgb *= mix(vec3(0.62 + 0.22 * wear.b), vec3(0.28, 0.087, 0.047), max(stain, rust));
  const float pitch = ${CONFIG.CELL.toFixed(2)};
  vec2 tile = mod(wardP.xz + pitch * 0.5, pitch) - pitch * 0.5;
  vec3 delta = vec3(-tile.x, ${(BURROW_WALL_H - 0.22).toFixed(2)} - wardP.y, -tile.y);
  float pool = max(0.0, dot(normalize(delta), wardN)) / (0.6 + dot(delta, delta));
  float alert = 0.68 + 0.32 * sin(uTime * 2.45);
  float core = step(0.65, vColor.g) * (1.0 - step(0.5, vColor.r));
  float lamp = step(0.82, vColor.r) * (1.0 - step(0.2, vColor.g));
  vec3 cold = vec3(0.18, 0.8, 0.84);
  vec3 red = vec3(1.0, 0.045, 0.013);
  float hotSpot = exp(-4.0 * (dot(tile, tile) + (wardP.y - 2.65) * (wardP.y - 2.65)));
  vec3 spill = cold * (0.044 + 2.42 * pool) + red * (hotSpot * alert);
  totalEmissiveRadiance += diffuseColor.rgb * spill;
  totalEmissiveRadiance += vColor.rgb * (core * (1.18 + 0.18 * sin(uTime * 1.8 + wardP.z)) + lamp * alert * 2.4);
  // Reflect the periodic strips in a broken slick on the deck. Offset the reflected ray
  // slightly using the steel texture so the rivets and joints interrupt the highlight.
  if (wardP.y < 0.025 && wardN.y > 0.9) {
    vec3 ray = wardP - cameraPosition;
    float wet = smoothstep(0.31, 0.60, wear.a * 0.66 + 0.34 * wear.g);
    vec2 r = wardP.xz + ray.xz * (2.94 / max(0.3, -ray.y)) + 0.42 * (wear.br - 0.5);
    vec2 d = abs(mod(r + pitch * 0.5, pitch) - pitch * 0.5);
    vec2 line = max(d - vec2(0.48, 0.0), 0.0);
    float shine = exp(-12.0 * dot(line, line)) + 0.2 * exp(-1.2 * dot(d, d));
    totalEmissiveRadiance += cold * shine * 0.15 * wet;
  }
`;

export function labMetal(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    map: sessionSurfaces().set('shaftplate').map, vertexColors: true, side: THREE.DoubleSide,
    roughness: 0.49, metalness: 0.32,
  });
  material.onBeforeCompile = (shader) => {
    projectUvPatch(shader);
    shader.uniforms.uTime = WIND.uTime;
    shader.uniforms.tWear = { value: sessionSurfaces().set('mazenoise').map };
    const varyings = 'varying vec3 wardP, wardN;\n';
    shader.vertexShader = varyings + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      wardP = (modelMatrix * vec4(position, 1.0)).xyz;
      wardN = mat3(modelMatrix) * normal;`);
    shader.fragmentShader = varyings + 'uniform float uTime; uniform sampler2D tWear;\n' + shader.fragmentShader.replace('#include <emissivemap_fragment>', LIGHT);
  };
  material.customProgramCacheKey = () => 'ward-metal';
  return material;
}

// All the transparent detail is additive, so tubes, glass and haze need no per-pixel sorting.
// UVs 0..1 belong to the curved glass, 2..3 to the diffused lamp and mist cards.
const GLASS = /* glsl */ `
  vec2 p = paneUv;
  float strength;
  if (p.x > 1.5) {
    p = (p - vec2(2.5, 0.5)) * 2.0;
    strength = pow(max(0.0, 1.0 - dot(p, p)), 3.0);
    // Vapour at the foot of the glass, drifting out of the vents.
    float height = cameraPosition.y - eyeDir.y;
    if (height < 0.95) {
      vec2 q = p * vec2(0.59, 0.32) + uTime * vec2(0.033, 0.023);
      vec4 vapour = texture2D(tWear, q);
      float wisp = smoothstep(0.18, 0.75, vapour.g * vapour.a * 1.35) * smoothstep(0.4, 2.1, length(eyeDir));
      strength *= mix(wisp, 1.0, smoothstep(0.55, 0.95, height));
    }
  } else {
    float edge = max(0.0, 1.0 - abs(dot(normalize(eyeDir), normalize(paneNormal))));
    strength = 0.032 + 0.21 * pow(edge, 3.0);
    float u = 0.5 + 0.5 * sin(6.2831853 * p.x + 0.25 * p.y);
    strength += 0.08 * smoothstep(0.93, 1.0, u) + 0.22 * smoothstep(0.997, 1.0, u);
    // Individual trails of bubbles in the fluid, rising at different rates.
    float lane = floor(80.0 * p.x);
    float seed = fract(sin(lane * 79.3) * 743.0);
    vec2 bubbles = fract(vec2(80.0 * p.x, p.y * 9.0 + 18.0 * seed - uTime * (0.42 + seed))) - 0.5;
    bubbles.y *= 4.0;
    strength += (1.0 - smoothstep(0.06, 0.17, length(bubbles))) * step(0.72, seed) * 0.63;
  }
  diffuseColor.a *= strength;
`;

export function labGlass(): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = WIND.uTime;
    shader.uniforms.tWear = { value: sessionSurfaces().set('mazenoise').map };
    const varyings = 'varying vec2 paneUv; varying vec3 eyeDir, paneNormal;\n';
    shader.vertexShader = varyings + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      paneUv = uv;
      paneNormal = mat3(modelMatrix) * normal;
      eyeDir = cameraPosition - (modelMatrix * vec4(position, 1.0)).xyz;`);
    shader.fragmentShader = varyings + 'uniform float uTime; uniform sampler2D tWear;\n' + shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + GLASS);
  };
  m.customProgramCacheKey = () => 'ward-glass';
  return m;
}

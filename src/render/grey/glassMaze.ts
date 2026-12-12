import * as THREE from 'three';
import { mulberry32 } from '../../core/rng';
import { GREY_ORIGIN } from '../../story/grey';
import { greyBasic, Shape } from './shape';

// The pullback between Off the Map's two camera cuts (scenes/endingsA). This miniature
// is seen only in that shot, from the grey side of the patched wall, looking along +z.
const PINK = 0xff429d, WHITE = 0xf1f5ff, INK = 0x172236;
const RADIUS = 22;

function model(): THREE.BufferGeometry {
  const s = new Shape(), rnd = mulberry32(809);
  // The underside: broken, hanging blocks below an uninterrupted pink seam.
  s.box(0, -1.3, 0, 28.6, 1.3, 28.6, INK).box(0, -0.4, 0, 28.7, 0.13, 28.7, PINK);
  for (let i = 0; i < 11; i++) for (let j = 0; j < 11; j++) {
    const h = 0.6 + rnd() ** 3 * 4.4;
    s.box((i - 5) * 2.48, -1.3 - h, (j - 5) * 2.48, 2.4, h, 2.4, rnd() < 0.3 ? 0x374354 : 0x232c3f);
  }
  // A small binary-tree maze around the clearing. Each cell opens east or south.
  const n = 19, step = 28 / n;
  function wall(x: number, z: number, along: boolean, outer = false): void {
    const length = step + 0.02, width = outer ? 0.44 : 0.29, h = outer ? 1.5 : 1.07;
    const w = along ? length : width, d = along ? width : length;
    s.box(x, 0, z, w, h, d, outer ? 0x8695aa : 0x9cacc3).box(x, h, z, w, 0.14, d, WHITE);
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = (i - 9) * step, z = (j - 9) * step;
    if (i === 0 || i === n - 1) wall(Math.sign(x) * 14, z, false, true);
    if (j === 0 || j === n - 1) wall(x, Math.sign(z) * 14, true, true);
    if (i === n - 1 || j === n - 1 || (Math.abs(x) < 4 && Math.abs(z) < 4)) continue;
    // Leave the clearing's perimeter to the four gates below.
    if (rnd() < 0.5) {
      if (i !== 6 || Math.abs(z) >= 4) wall(x + step / 2, z, false);
    } else if (j !== 6 || Math.abs(x) >= 4) wall(x, z + step / 2, true);
  }
  for (const sign of [-1, 1]) {
    for (const other of [-1, 1]) {
      const x = 14 * sign, z = 14 * other;
      s.box(x, 0, z, 1.12, 2.3, 1.12, 0x596882).box(x, 2.3, z, 1.16, 0.24, 1.16, WHITE);
      s.box(x, 2.54, z, 0.57, 0.28, 0.57, PINK);
    }
    for (const i of [-2, -1, 1, 2]) {
      wall(sign * step * 2.5, i * step, false);
      wall(i * step, sign * step * 2.5, true);
    }
  }
  // The four gates meet at the fire. A miniature of the base gives the walls scale.
  const yard = 5 * step;
  s.box(0, 0, 0, yard, 0.06, yard, 0x416961);
  s.box(0, 0.06, 0, yard, 0.02, 0.52, 0xdebda2).box(0, 0.06, 0, 0.52, 0.02, yard, 0xdebda2);
  for (const x of [-2.4, -1.3, 1.4, 2.5]) for (const z of [-2, 2]) {
    s.box(x, 0, z, 0.77, 0.6, 1.1, 0xeecba3).cone(x, 0.6, z, 0.85, 0.6, 0xab6545, 4, { ry: Math.PI / 4 });
  }
  s.cyl(0, 0, 0, 0.75, 0.82, 0.22, INK).ball(0, 0.29, 0, 0.43, 0xffaf4d, 1.4);
  return s.build();
}

/** Broken strips of the white model, suspended outside the glass. */
function fragments(): THREE.BufferGeometry {
  const s = new Shape(), rnd = mulberry32(603);
  for (let i = 0; i < 190; i++) {
    const a = rnd() * 2 * Math.PI, r = 24 + rnd() * 37;
    const x = Math.sin(a) * r, y = Math.cos(a) * r, z = rnd() * 28 - 10;
    const size = 0.14 + rnd() ** 3 * 1.5;
    const tint = [PINK, WHITE, 0x8291a0, 0x4b5063, INK][i % 5];
    if (i % 4 === 0) s.box(x, y, z, size * 5, size * 0.09, 0.12, tint);
    else s.box(x, y, z, size, size, size, tint, { ry: rnd() * 3, rz: rnd() * 3 });
  }
  return s.build();
}

const VERTEX = /* glsl */ `
  varying vec3 ray, local;
  void main() {
    local = position;
    ray = (modelMatrix * vec4(position, 1.)).xyz - cameraPosition;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }
`;

/** A dim echo of the grey grid, now well below the suspended maze. */
const VOID = /* glsl */ `
  varying vec3 ray, local;
  void main() {
    vec3 eye = local - ray, d = normalize(ray);
    float horizon = exp(-abs(d.y + 0.03) * 3.);
    vec3 c = mix(vec3(.026,.032,.05), vec3(.24,.25,.29), horizon);
    vec2 floorAt = eye.xz - d.xz * (eye.y + 30.) / min(-0.001, d.y);
    vec2 p = floorAt / 8.;
    vec2 line = abs(fract(p - .5) - .5) / max(fwidth(p), vec2(.001));
    float grid = 1. - min(1., min(line.x, line.y));
    c += (.05 * grid + vec3(.17,.008,.067) * exp(-length(floorAt) * .035)) * smoothstep(.08,.5,-d.y);
    gl_FragColor = vec4(c, 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** The soft reflections move over the glass with the camera. Almost clear head-on, icy at grazing angles. */
const GLASS = /* glsl */ `
  varying vec3 ray, local;
  void main() {
    vec3 n = normalize(local), v = normalize(-ray);
    float edge = 1. - max(0., dot(n, v));
    vec3 r = reflect(-v, n);
    float glint = pow(max(0., dot(r, normalize(vec3(.94,.79,-.12)))), 48.);
    float strip = smoothstep(.946,.975,r.y) * smoothstep(-.31,.06,-r.x) * (1. - smoothstep(.01,.085,abs(r.z)));
    float rim = pow(edge, 3.) + .29 * exp(-abs(edge - .58) * 76.);
    vec3 c = mix(vec3(.62,.82,1.), vec3(1.,.21,.49), smoothstep(.07,.85,-n.y));
    c += glint * 2. + strip * .8;
    gl_FragColor = vec4(c, min(1., .024 + rim * .92 + glint * .68 + strip * .27));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function glassMaze() {
  const group = new THREE.Group();
  group.name = 'grey.glassMaze';
  group.position.set(GREY_ORIGIN.x, 13.8, GREY_ORIGIN.z);
  const back = new THREE.Mesh(new THREE.SphereGeometry(220, 24, 16), new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: VOID, side: THREE.BackSide,
  }));
  const glass = new THREE.Mesh(new THREE.SphereGeometry(RADIUS, 96, 64), new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: GLASS, transparent: true, depthWrite: false,
  }));
  const material = greyBasic({ vertexColors: true, fog: false });
  const maze = new THREE.Mesh(model(), material), shards = new THREE.Mesh(fragments(), material);
  maze.name = 'grey.miniature';
  group.add(back, glass, maze, shards);
  return {
    group,
    pose(t: number) {
      maze.rotation.set(-0.47, 0.19 + t * 0.057, 0);
      shards.rotation.z = t * 0.019;
      shards.position.y = Math.sin(t * 0.7) * 0.47;
    },
  };
}

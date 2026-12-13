import * as THREE from 'three';
import { expect, test } from 'vitest';
import { BASE_PATHS } from '../../../src/core/baseLayout';
import { LOOK_DEVICE } from '../../../src/dev/look';
import { GRASS_KEY, buildGrass, centreGrassOn, type GrassUniforms } from '../../../src/render/base/grass';
import {
  BLADE, FADE_FROM, FLOWER, FLOWER_COLOURS, FOOT_SHADE, FORWARD, MADE, MASK_CUT, NEAR, NEAR_WIDTH, PALETTE, SEED_HASH, TROD_CUT,
  TROD_HEIGHT, WORN_CUT, WORN_HEIGHT, WORN_THIN, YARD_REACH, grassDraw,
} from '../../../src/render/base/pure/grassField';
import { treadPath, troddenMask } from '../../../src/render/base/trodden';
import { MASK_SPAN, YARD_HALF } from '../../../src/render/gfx/paint/baseMask';
import { presetValues, type GraphicsValues } from '../../../src/render/gfx/settings';
import { Surfaces } from '../../../src/render/gfx/surfaces';
import { WIND } from '../../../src/render/gfx/wind';
import { HIGH, LOW, drawCost, tell } from '../drawCost';
import { threeOnFakeGl } from '../fakeThree';

// The yard's grass, built in Node (no bank: its mask is its stand-in), as the game will draw it.

const grass = buildGrass(new Surfaces('high', null));
const MEDIUM = presetValues('medium', LOOK_DEVICE), ULTRA = presetValues('ultra', LOOK_DEVICE);
const uniformsOf = (m: THREE.Mesh): GrassUniforms => (m.material as THREE.Material).userData.grass as GrassUniforms;
const geoOf = (m: THREE.Mesh): THREE.InstancedBufferGeometry => m.geometry as THREE.InstancedBufferGeometry;
/** The instances three draws (the documented accessor: the geometry's instanceCount). */
const drawn = (m: THREE.Mesh): number => geoOf(m).instanceCount;
const drawOf = (v: Readonly<GraphicsValues>) => grassDraw(v.grass, v.detail);

/** How far out of the yard square an eye still draws the grass of `radius`. */
const GRASS_REACH = (radius: number): number => radius + YARD_REACH;

/** A camera 1.7 m up at (x, z), looking north, its world matrix up to date as three has it at a draw. */
function cameraAt(x: number, z: number): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 500);
  c.position.set(x, 1.7, z);
  c.lookAt(x, 1.2, z - 10);
  c.updateMatrixWorld(true);
  return c;
}
/** Calls the mesh's onBeforeRender as three's renderer does before it draws the mesh. */
function render(mesh: THREE.Mesh, camera: THREE.Camera): void {
  mesh.onBeforeRender({} as THREE.WebGLRenderer, new THREE.Scene(), camera, mesh.geometry, mesh.material as THREE.Material, null as unknown as THREE.Group);
}

/** The grass's shaders, patched as three patches them (onBeforeCompile on the standard material's). */
function shadersOf(m: THREE.Mesh) {
  const lib = THREE.ShaderLib.standard;
  const shader = { vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, uniforms: THREE.UniformsUtils.clone(lib.uniforms) } as THREE.WebGLProgramParametersWithUniforms;
  (m.material as THREE.Material).onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

test('one draw, no shadow cast, never culled: a plain mesh on instanced geometry, with no instance matrices (fix round 1)', () => {
  tell(grass, HIGH); expect(drawCost(grass)).toEqual({ draws: 1, casting: 0, triangles: 48_000 * 5 });
  expect(grass.frustumCulled).toBe(false); expect(grass.receiveShadow).toBe(true);
  expect(grass).toBeInstanceOf(THREE.Mesh);
  expect((grass as unknown as THREE.InstancedMesh).isInstancedMesh).toBeUndefined();
  expect(geoOf(grass).isInstancedBufferGeometry).toBe(true);
  expect(Object.keys(grass.geometry.attributes).sort()).toEqual(['aFlower', 'aSeed', 'normal', 'position']);
});

test('each preset sets the instances, the near tier, the radii, the flowers and the draw range: nothing else', () => {
  const geo = grass.geometry, mat = grass.material, u = uniformsOf(grass);
  for (const v of [LOW, MEDIUM, HIGH, ULTRA, LOW, HIGH]) {
    const d = drawOf(v);
    tell(grass, v);
    expect(grass.geometry).toBe(geo); expect(grass.material).toBe(mat); expect(grass.visible).toBe(true);
    expect(drawn(grass)).toBe(d.blades);
    expect(u.uNear.value).toBe(d.near);
    expect(u.uNearRadius.value).toBe(d.nearRadius);
    expect(u.uRadius.value).toBe(d.radius);
    expect(u.uFlowers.value).toBe(d.flowers ? 1 : 0);
    expect(grass.geometry.drawRange).toEqual(d.short ? { start: 15, count: 9 } : { start: 0, count: 15 });
    expect(drawCost(grass).triangles).toBe(d.blades * (d.short ? 3 : 5));
  }
  tell(grass, LOW); expect(drawCost(grass).triangles).toBe(30_780);
  tell(grass, MEDIUM); expect(drawCost(grass).triangles).toBe(218_800);
  tell(grass, HIGH); expect(drawCost(grass).triangles).toBe(240_000);
  tell(grass, ULTRA); expect(drawCost(grass).triangles).toBe(447_600);
});

test('it draws nothing from out in the maze, and comes back at the gate (Review Focus 2)', () => {
  tell(grass, HIGH); render(grass, cameraAt(YARD_HALF + 60, 0)); expect(drawn(grass)).toBe(0);
  expect(drawCost(grass).draws).toBe(0); // three issues no draw at an instanceCount of 0
  render(grass, cameraAt(0, 6)); expect(drawn(grass)).toBe(48_000);   // render(): calls onBeforeRender as three does
  expect(drawCost(grass).draws).toBe(1);
});

test("the tiles stand round the eye on the ground: the camera's own place, or yours while the chase camera draws", () => {
  const g = buildGrass(new Surfaces('high', null), true), eye = uniformsOf(g).uEye.value; // the base's own
  tell(g, HIGH);
  // First person, a scene's camera, any frame the game names no place for: the camera's own, to the bit.
  const first = cameraAt(3.3, -7.1);
  render(g, first);
  expect([eye.x, eye.y]).toEqual([first.matrixWorld.elements[12], first.matrixWorld.elements[14]]);
  expect(drawn(g)).toBe(48_000);
  // The chase camera 3.2 m behind you: the tiles are yours, so the near grass is at your feet and not behind them.
  centreGrassOn(10, 4);
  const chase = cameraAt(10, 7.2);
  render(g, chase);
  expect([eye.x, eye.y]).toEqual([10, 4]);
  // Not the load test's grass or an exhibit's (built without `follows`): round the camera that draws it, whatever is named.
  const other = buildGrass(new Surfaces('high', null)), its = uniformsOf(other).uEye.value;
  render(other, chase);
  expect([its.x, its.y]).toEqual([chase.matrixWorld.elements[12], chase.matrixWorld.elements[14]]);
  // In reach is judged from the same place: you at the gate with the camera still out in the maze behind you.
  centreGrassOn(YARD_HALF + 23, 0);
  render(g, cameraAt(YARD_HALF + 26.2, 0));
  expect(drawn(g)).toBe(48_000);
  // Named no more (first person again, or a scene's cut-away): the camera's own, and out of reach from there.
  centreGrassOn(null);
  const away = cameraAt(YARD_HALF + 26.2, 0);
  render(g, away);
  expect([eye.x, eye.y]).toEqual([away.matrixWorld.elements[12], away.matrixWorld.elements[14]]);
  expect(drawn(g)).toBe(0);
  // The flowers still turn to the camera itself, wherever the tiles stand.
  expect(shadersOf(g).vertexShader).toContain('vec2 gToSpot = normalize(gSpot - cameraPosition.xz + vec2(1e-4, 0.0));');
});

test('out of reach and back at each density, with the density told while out of reach', () => {
  const g = buildGrass(new Surfaces('high', null));
  tell(g, LOW);
  render(g, cameraAt(YARD_HALF + GRASS_REACH(8) + 0.5, 0)); expect(drawn(g)).toBe(0);
  render(g, cameraAt(YARD_HALF + GRASS_REACH(8) - 0.5, 0)); expect(drawn(g)).toBe(10_260);
  render(g, cameraAt(0, -YARD_HALF - 40)); expect(drawn(g)).toBe(0);
  tell(g, HIGH); // told while out in the maze: it shows the new count at once, then the next draw hides it again
  render(g, cameraAt(0, -YARD_HALF - 40)); expect(drawn(g)).toBe(0);
  render(g, cameraAt(0, -YARD_HALF - 23)); expect(drawn(g)).toBe(48_000);
  expect(drawCost(g).triangles).toBe(48_000 * 5);
});

test('a re-tell of the same grass and detail (a scale-only move) makes no new draw sizes; a change is heard at once', () => {
  const g = buildGrass(new Surfaces('high', null)), u = uniformsOf(g);
  tell(g, LOW);
  render(g, cameraAt(0, -YARD_HALF - 40)); expect(drawn(g)).toBe(0); // out in the maze: the draw hides it
  tell(g, { ...LOW, fpsLimit: 30, showFps: true }); // the same grass and detail in a new object: nothing is redone
  expect(drawn(g)).toBe(0);
  tell(g, { ...LOW, detail: 'far' }); // a new detail: heard, the count put back at once (the next draw hides it again)
  expect(drawn(g)).toBe(grassDraw('short', 'far').blades);
  expect(u.uNear.value).toBe(grassDraw('short', 'far').near);
  tell(g, HIGH);
  expect(drawn(g)).toBe(48_000);
});

test('untold, it draws as High: normal grass with flowers and a Far near tier', () => {
  const g = buildGrass(new Surfaces('high', null)), u = uniformsOf(g);
  expect(drawn(g)).toBe(48_000);
  expect(g.geometry.drawRange).toEqual({ start: 0, count: 15 });
  expect([u.uNear.value, u.uNearRadius.value, u.uRadius.value, u.uFlowers.value]).toEqual([NEAR.far.blades, 6, 20, 1]);
  tell(g, LOW);
  expect(g.geometry.drawRange).toEqual({ start: 15, count: 9 });
  expect(u.uFlowers.value).toBe(0);
  tell(g, HIGH);
  expect(g.geometry.drawRange).toEqual({ start: 0, count: 15 });
  expect(u.uFlowers.value).toBe(1);
});

test('one blade: seven vertices at 0, ⅓, ⅔ and the tip; the tall blade 5 triangles, the short one 3, 0.05 m wide at the foot', () => {
  const geo = grass.geometry, pos = geo.getAttribute('position'), index = [...geo.index!.array];
  expect(pos.count).toBe(7);
  expect([...Array(7).keys()].map((i) => pos.getY(i))).toEqual([0, 0, 1 / 3, 1 / 3, 2 / 3, 2 / 3, 1].map(Math.fround));
  expect(pos.getX(1) - pos.getX(0)).toBeCloseTo(0.05, 6);
  expect(pos.getX(3) - pos.getX(2)).toBeLessThan(0.05);
  expect(pos.getX(6)).toBe(0);
  expect(pos.getZ(6)).toBeCloseTo(0.16, 6); // the bend, at the tip
  expect(index.length).toBe(24);
  expect(index.slice(0, 15)).toEqual([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6]);
  expect(index.slice(15)).toEqual([0, 1, 4, 1, 5, 4, 4, 5, 6]);
  const n = geo.getAttribute('normal');
  for (let i = 0; i < 7; i++) expect([n.getX(i), n.getY(i), n.getZ(i)]).toEqual([0, 0.94, 0.34].map(Math.fround));
});

test('MADE blades are made once, seeded, each with its seed and whether it is a flower candidate: one in FLOWER.every', () => {
  const seed = grass.geometry.getAttribute('aSeed') as THREE.InstancedBufferAttribute;
  const flower = grass.geometry.getAttribute('aFlower') as THREE.InstancedBufferAttribute;
  expect(MADE).toBe(89_520);
  expect(seed.count).toBe(MADE); expect(seed.itemSize).toBe(4); expect(seed.meshPerAttribute).toBe(1);
  expect(flower.count).toBe(MADE);
  const again = buildGrass(new Surfaces('high', null));
  expect([...(again.geometry.getAttribute('aSeed').array as Float32Array).slice(0, 400)]).toEqual([...(seed.array as Float32Array).slice(0, 400)]);
  let candidates = 0;
  const palettes = new Set<number>();
  for (let i = 0; i < MADE; i++) {
    for (const k of [0, 1, 2]) {
      const v = seed.getComponent(i, k);
      expect(v >= 0 && v < 1).toBe(true);
    }
    palettes.add(Math.floor(seed.getComponent(i, 3)));
    const f = flower.getX(i);
    expect(f > 0).toBe(i % FLOWER.every === 0);
    if (f > 0) {
      expect([1, 2, 3]).toContain(f);
      candidates++;
    }
  }
  expect(candidates).toBe(Math.ceil(MADE / FLOWER.every));
  expect([...palettes].sort()).toEqual([0, 1, 2, 3]); // the four greens; the shader turns some dry (4, 5) where the grass is shorter
  // Each tier's blades are spread over its whole tile: the near tier's first instances, and the main tile's after them.
  for (const [from, n] of [[0, NEAR.near.blades], [0, NEAR.far.blades], [NEAR.near.blades, 9_000], [NEAR.far.blades, 41_520]]) {
    let east = 0, south = 0;
    for (let i = from; i < from + n; i++) {
      if (seed.getComponent(i, 0) > 0.5) east++;
      if (seed.getComponent(i, 1) > 0.5) south++;
    }
    expect(Math.abs(east / n - 0.5), `${from}+${n}`).toBeLessThan(0.03);
    expect(Math.abs(south / n - 0.5), `${from}+${n}`).toBeLessThan(0.03);
  }
});

test('the mockup\'s colours', () => {
  expect(PALETTE).toEqual([0x5a7a2c, 0x6b8a34, 0x4d6a28, 0x7a8f3e, 0x8f9450, 0x9a9558]);
  expect(FLOWER_COLOURS).toEqual([0xf2f0e6, 0xe8d36a, 0xd9d4f0]);
});

test('its own program, which never changes in play (P5): a distinct key, no instance colour, the mask and wind by reference', () => {
  const s = new Surfaces('high', null), g = buildGrass(s), m = g.material as THREE.MeshStandardMaterial;
  expect(g.name).toBe('baseGrass');
  expect(m).toBeInstanceOf(THREE.MeshStandardMaterial);
  expect(m.customProgramCacheKey()).toBe(GRASS_KEY);
  expect(GRASS_KEY).not.toBe(new THREE.MeshStandardMaterial().customProgramCacheKey());
  expect((g as unknown as THREE.InstancedMesh).instanceColor).toBeUndefined(); // the colours are the shader's, from the seed
  expect(m.roughness).toBe(0.82);
  expect(m.side).toBe(THREE.DoubleSide);
  expect(m.vertexColors).toBe(false);
  const u = uniformsOf(g);
  expect(u.uTime).toBe(WIND.uTime);
  expect(u.uMask.value).toBe(s.set('basemask').map);
  // The trodden mask from the build, the session's for good (never null): a trail's path changes its texels, not the program.
  expect(u.uTrod.value).toBe(troddenMask());
  expect(uniformsOf(buildGrass(new Surfaces('high', null))).uTrod.value).toBe(troddenMask());
  expect(g.castShadow).toBe(false);
  // It stands at the world's origin: its place in the world is the shader's, from cameraPosition.
  g.updateMatrixWorld(true);
  expect(g.matrixWorld.equals(new THREE.Matrix4())).toBe(true);
});

test('the patched shaders: every chunk it replaces is found; they read the mask, the wind, the tiers, and no instance matrix', () => {
  const g = buildGrass(new Surfaces('high', null)), shader = shadersOf(g), v = shader.vertexShader, f = shader.fragmentShader;
  for (const chunk of ['#include <beginnormal_vertex>', '#include <begin_vertex>']) expect(v).not.toContain(chunk);
  expect(f).not.toContain('#include <normal_fragment_begin>');
  expect(f).toContain('float faceDirection = 1.0;'); // both faces keep the blade's normal (keepNormals)
  for (const want of ['uniform sampler2D uMask', 'uniform sampler2D uTrod', 'textureLod(uTrod', 'attribute vec4 aSeed', 'attribute float aFlower', 'float windAt(', 'cameraPosition.xz', 'textureLod(uMask', 'mod(', 'gl_InstanceID']) {
    expect(v).toContain(want);
  }
  expect(f).toContain('#include <color_fragment>');
  expect(f).toContain('vGrassShow');
  expect(v).toContain('texelFetch(uMask'); // grownShare: its own texel, unfiltered
  // No instance matrix: three's own instancing chunks stay behind USE_INSTANCING, which a plain mesh never defines.
  const ours = v.slice(v.indexOf('uniform float uNear;'));
  expect(ours).not.toContain('instanceMatrix');
  const u = uniformsOf(g);
  for (const k of ['uTime', 'uRadius', 'uNear', 'uNearRadius', 'uFlowers', 'uMask', 'uTrod'] as const) expect(shader.uniforms[k]).toBe(u[k]);
});

/** The shader's lines, each trimmed. */
const linesOf = (src: string): string[] => src.split('\n').map((l) => l.trim());

test('(Minor a) the GLSL-only logic is pinned: the tier, the tile, the fade from the tile\'s centre, the own-texel gate', () => {
  const v = linesOf(shadersOf(grass).vertexShader);
  for (const line of [
    'float gNear = step(float(gl_InstanceID) + 0.5, uNear);',
    'float gRadius = mix(uRadius, uNearRadius, gNear);',
    'vec2 gFwd = -vec2(viewMatrix[0][2], viewMatrix[2][2]);',
    'vec2 gCentre = uEye + gFwd * (FORWARD * gRadius);',
    'float gSide = 2.0 * gRadius;',
    'vec2 gLo = gCentre - gRadius;',
    'vec2 gSpot = gLo + mod(aSeed.xy * gSide - gLo, gSide);',
    // bladeFade from the tile's centre (P10): a fade measured from the eye (cameraPosition) fails here.
    'float gFade = 1.0 - smoothstep(FADE_FROM * gRadius, gRadius, distance(gSpot, gCentre));',
    'float gOwn = texelFetch(uMask, clamp(ivec2(floor(gUv * vec2(gSize))), ivec2(0), gSize - 1), 0).r;',
    'float gSampled = textureLod(uMask, gUv, 0.0).r;',
    // grownShare: none where its own texel is bare (P7), else the cut of the filtered share.
    'float gShare = step(0.5 / 255.0, gOwn) * gSampled * smoothstep(MASK_CUT0, MASK_CUT1, gSampled);',
    'gShare *= step(max(abs(gSpot.x), abs(gSpot.y)), 0.5 * MASK_SPAN);',
    'float gGrow = gShare * gFade;',
  ]) expect(v, line).toContain(line);
  expect(v.filter((l) => l.startsWith('float gFade')).length).toBe(1);
});

test('(Minor a) every constant the shaders are made with is the pure module\'s', () => {
  const s = shadersOf(grass), v = s.vertexShader, f = s.fragmentShader;
  const glsl = (x: number): string => (Number.isInteger(x) ? x.toFixed(1) : String(x));
  const floats: [string, number][] = [
    ['FORWARD', FORWARD], ['FADE_FROM', FADE_FROM], ['MASK_SPAN', MASK_SPAN], ['MASK_CUT0', MASK_CUT[0]], ['MASK_CUT1', MASK_CUT[1]],
    ['LEAST', BLADE.least], ['MORE', BLADE.more], ['LEAN', BLADE.lean], ['NEAR_WIDTH', NEAR_WIDTH / BLADE.width],
    ['FLOWER_PATCH', FLOWER.patch], ['FLOWER_NOISE', FLOWER.noise], ['FLOWER_CLEAR', FLOWER.clear], ['FLOWER_HEAD', FLOWER.head],
    ['FLOWER_STEM', FLOWER.stem], ['FLOWER_LEAST', FLOWER.least], ['FLOWER_MORE', FLOWER.more],
    ['TROD_CUT0', TROD_CUT[0]], ['TROD_CUT1', TROD_CUT[1]], ['TROD_HEIGHT', TROD_HEIGHT],
    ['WORN_CUT0', WORN_CUT[0]], ['WORN_CUT1', WORN_CUT[1]], ['WORN_HEIGHT', WORN_HEIGHT], ['WORN_THIN', WORN_THIN],
  ];
  for (const [name, x] of floats) expect(v, name).toContain(`const float ${name} = ${glsl(x)};`);
  expect(f).toContain(`const float FOOT_SHADE = ${glsl(FOOT_SHADE)};`);
  expect(v).toContain(`const vec3 PALETTE[${PALETTE.length}] = vec3[${PALETTE.length}](`);
  expect(v).toContain(`const vec3 FLOWERS[${FLOWER_COLOURS.length}] = vec3[${FLOWER_COLOURS.length}](`);
  // The paths, each as its middle and half its size, for pathDistance.
  expect(v).toContain(`const vec4 PATHS[${BASE_PATHS.length}] = vec4[${BASE_PATHS.length}](`);
  for (const b of BASE_PATHS) {
    const c = [(b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2, (b.maxX - b.minX) / 2, (b.maxZ - b.minZ) / 2].map(glsl).join(', ');
    expect(v).toContain(`vec4(${c})`);
  }
  // hash12, as the pure module documents it.
  expect(v).toContain('float gHash(vec2 p) {');
  expect(v).toContain('vec3 p3 = fract(vec3(p.xyx) * 0.1031);');
  expect(v).toContain('p3 += dot(p3, p3.yzx + 33.33);');
  expect(v).toContain('return fract((p3.x + p3.y) * p3.z);');
});

test('(Minor d) the turn, the tilt, the dry tone and a flower\'s size are drawn from the seed\'s x and z, never its height\'s hash', () => {
  const v = linesOf(shadersOf(grass).vertexShader);
  for (const [key, [a, b]] of Object.entries(SEED_HASH)) {
    const call = `gHash(aSeed.xy * 4096.0 + vec2(${a.toFixed(1)}, ${b.toFixed(1)}))`;
    expect(v.some((l) => l.includes(call)), key).toBe(true);
  }
  // aSeed.z is the height's alone (and a flower's height's).
  const z = v.filter((l) => l.includes('aSeed.z'));
  expect(z.length).toBeGreaterThan(0);
  for (const l of z) expect(l, l).toMatch(/^float gHeight = /);
});

test('the flowers: candidates of the main tier only, in patches, clear of the paths, a stem and a head turned to the eye', () => {
  const v = linesOf(shadersOf(grass).vertexShader);
  for (const line of [
    // None on ground worn at all, so none where trodden either (the worn cut is the lower): the yard's own ways bear none.
    'if (aFlower > 0.5 && uFlowers > 0.5 && gNear < 0.5 && gShare > 0.0 && gWorn <= 0.0) {',
    'gFlower = step(FLOWER_PATCH, flowerPatch(gSpot)) * step(FLOWER_CLEAR, pathDistance(gSpot));',
    // Turned to the eye: its across is square to the line from the eye.
    'vec2 gToSpot = normalize(gSpot - cameraPosition.xz + vec2(1e-4, 0.0));',
  ]) expect(v, line).toContain(line);
});

test('blade folds and flower centres share the existing seven vertices and need no new texture reads', () => {
  const { vertexShader: v, fragmentShader: f } = shadersOf(grass);
  expect(v).toContain('varying vec2 vFold;');
  expect(v).toContain('float gTwist = (fract(aSeed.w) - 0.5)');
  expect(v).toContain('gLocal.x += gTwist * gGrow');
  expect(v).toContain('gLocal.x *= gSheath');
  expect(v).toContain('dot(gPush, gPush)');
  expect(v).toContain('vFold = vec2(gAcross, 0.0);');
  expect(f).toContain('abs(vFold.x)');
  expect(f).toContain('dot(vFold, vFold)');
  expect(f).toContain('reflectedLight.directDiffuse *=');
  expect(f).toContain('leafBack * leafBack * (vGrassT * vGrassFade)');
  expect(f).not.toMatch(/texture(Lod)?\(|discard/);
  expect(v.match(/textureLod\(/g)).toHaveLength(2);
  expect(v.match(/texelFetch\(/g)).toHaveLength(1);
});

test('telling it the values never flips visible, and each preset draws its own blades', () => {
  for (const v of [LOW, HIGH, ULTRA, MEDIUM, LOW]) {
    tell(grass, v);
    expect(grass.visible).toBe(true);
    expect(drawn(grass)).toBe({ low: 10_260, medium: 43_760, high: 48_000, ultra: 89_520 }[v === LOW ? 'low' : v === HIGH ? 'high' : v === ULTRA ? 'ultra' : 'medium']);
  }
});

test('the trodden path (lane trodden) and the yard\'s own wear: one more fetch at the foot, where uMask is sampled; a trodden blade lies down, its sway with it; a worn one is shorter and one of fewer; no flower', () => {
  const s = shadersOf(grass), v = linesOf(s.vertexShader);
  for (const line of [
    // The trodden mask at the blade's foot, at the very uv the yard's mask is sampled at, read once for both cuts
    // (the yard's wear lies in the same mask, under the trail's cut): troddenShare and wornShare.
    'vec2 gUv = gSpot / MASK_SPAN + 0.5;',
    'float gTrodden = textureLod(uTrod, gUv, 0.0).r;',
    'float gTrod = smoothstep(TROD_CUT0, TROD_CUT1, gTrodden);',
    'float gWorn = smoothstep(WORN_CUT0, WORN_CUT1, gTrodden);',
    // wornStands: fewer blades on worn ground, by the shade each already has (no draw more), all of them under the trail.
    'gShare *= step(WORN_THIN * gWorn * (1.0 - gTrod), fract(aSeed.w));',
    // trodPress: a worn blade at WORN_HEIGHT of its height, a trodden one pressed down to TROD_HEIGHT...
    'float gPress = mix(mix(1.0, WORN_HEIGHT, gWorn), TROD_HEIGHT, gTrod);',
    'float gHeight = mix((LEAST + MORE * aSeed.z) * gGrow * gPress, (FLOWER_LEAST + FLOWER_MORE * aSeed.z) * gFade, gFlower);',
    // ...its bend kept (grow alone), so it lies over...
    'gLocal = vec3(position.x * mix(1.0, NEAR_WIDTH, gNear), gT * gHeight, position.z * gGrow);',
    // ...and its sway in the wind pressed with it.
    'transformed.xz += vec2(1.0, 0.35) * (windAt(vec3(gSpot.x, 0.0, gSpot.y)) * LEAN * gT * gT * mix(gGrow * gPress, gFade, gFlower));',
  ]) expect(v, line).toContain(line);
  // One fetch of it, after the place it is sampled at is known; none in the fragment shader.
  const src = s.vertexShader;
  expect(src.match(/uTrod/g)).toHaveLength(2); // its declaration and its one textureLod
  expect(src.indexOf('textureLod(uTrod')).toBeGreaterThan(src.indexOf('vec2 gUv = '));
  expect(src.indexOf('textureLod(uTrod')).toBeLessThan(src.indexOf('if (aFlower > 0.5'));
  expect(s.fragmentShader).not.toContain('uTrod');
  // The thinning is settled before the blade's growth is: a blade gone from worn ground has no height, no bend and no sway.
  expect(src.indexOf('gShare *= step(WORN_THIN')).toBeLessThan(src.indexOf('float gGrow = gShare * gFade;'));
  expect(src.indexOf('gShare *= step(WORN_THIN')).toBeGreaterThan(src.indexOf('gShare *= step(max(abs(gSpot.x)'));
});

test("on three's own renderer: the run's compile builds the grass's one program, and a trail's paths, cleared and laid again, link none and keep its key", () => {
  const renderer = threeOnFakeGl();
  renderer.capabilities.maxTextureSize = 4096; // the fake GL answers 8 for every limit; the mask is 256 px
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene(), g = buildGrass(new Surfaces('high', null));
  scene.fog = new THREE.FogExp2(0x1e2a48, 0.06);
  scene.add(g, new THREE.HemisphereLight(0xffffff, 0x444444, 1));
  const camera = cameraAt(0, 6);
  tell(g, LOW);
  treadPath([], 0);
  renderer.compile(scene, camera);
  const programs = (): readonly unknown[] => [...renderer.info.programs!];
  const built = programs();
  expect(built).toHaveLength(1);
  const key = (built[0] as { cacheKey: string }).cacheKey;
  expect(key).toContain(GRASS_KEY);
  const mask = troddenMask(), at: number[] = [];
  const frame = (): void => {
    renderer.render(scene, camera);
    expect(programs()).toEqual(built); // the same program object: nothing linked, nothing dropped
    expect(renderer.info.render.calls).toBe(1); // the grass, one draw
    at.push(mask.version);
  };
  frame();
  const prints = [{ x: 0, z: 4 }, { x: 0.12, z: 3.3 }, { x: 0, z: 2.6 }, { x: 0.12, z: 1.9 }];
  for (let i = 0; i < 4; i++) {
    expect(treadPath(prints, 4 - i)).toBe(true); // a re-lay: new texels sent up
    frame();
    frame(); // and a frame of no re-lay sends nothing
    expect(at.at(-1)).toBe(at.at(-2));
  }
  treadPath(prints, 0); // hidden: cleared once
  frame();
  for (const v of [HIGH, LOW, presetValues('ultra', LOOK_DEVICE), LOW]) {
    tell(g, v);
    treadPath(prints, 3);
    frame();
  }
  expect((programs()[0] as { cacheKey: string }).cacheKey).toBe(key);
  expect(uniformsOf(g).uTrod.value).toBe(mask);
  treadPath(prints, 0);
});

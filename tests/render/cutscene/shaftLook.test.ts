import * as THREE from 'three';
import { expect, test } from 'vitest';
import { DISPLAY_HOLD_KEY, holdDisplaySets, isHeld } from '../../../src/render/gfx/unlit';
import { sessionSurfaces } from '../../../src/render/gfx/surfaces';
import { createShaft } from '../../../src/render/shaft';
import { LAMP_Y, SHAFT_KEY, SHAFT_SET, shaftWallMaterial } from '../../../src/render/cutscene/shaftLook';

test('the walls\' material: held at build on one program, the plate\'s map, vertex colours, a colour setLamp can write', () => {
  const a = shaftWallMaterial(), b = shaftWallMaterial();
  for (const m of [a, b]) {
    expect(m).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect(m.vertexColors).toBe(true);
    expect(isHeld(m)).toBe(true);
    expect(m.map).toBe(sessionSurfaces().set(SHAFT_SET).map); // a real texture from the start: its stand-in, then its paint
  }
  expect(a.onBeforeCompile).toBe(b.onBeforeCompile);
  expect(a.customProgramCacheKey()).toBe(`${DISPLAY_HOLD_KEY}:${SHAFT_KEY}`);
  a.color.setScalar(0.08); // setLamp's write at the lamps' lowest: a uniform
  expect(a.color.r).toBe(0.08);
});

test('Q7: the walls add one program and the pool adds none: the shaft keys two programs, with the pool or without', () => {
  const shaft = createShaft();
  (shaft.group.getObjectByName('shaftWalls') as THREE.Mesh).material = shaftWallMaterial();
  const scene = new THREE.Scene();
  scene.add(shaft.group);
  holdDisplaySets(scene);
  const keys = new Set<string>();
  shaft.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) keys.add(((o as THREE.Mesh).material as THREE.Material).customProgramCacheKey()); });
  expect([...keys].sort()).toEqual([DISPLAY_HOLD_KEY, `${DISPLAY_HOLD_KEY}:${SHAFT_KEY}`].sort()); // the cages and bulbs share DisplayHold's
  shaft.dispose();
});

test('the lamp pool follows the lamps up the shaft, as far as setLift carries them, on one module-level uniform', () => {
  const shaft = createShaft(), walls = shaft.group.getObjectByName('shaftWalls') as THREE.Mesh;
  const lamps = shaft.group.getObjectByName('shaftLamps')!, m = shaftWallMaterial();
  walls.material = m;
  const call = () => m.onBeforeRender({} as never, {} as never, {} as never, walls.geometry, walls, null as never);
  shaft.setLift(0); call();
  const low = LAMP_Y.value, lowY = lamps.position.y;
  shaft.setLift(1); call();
  const high = LAMP_Y.value, highY = lamps.position.y;
  expect(high - low).toBeCloseTo(highY - lowY, 6); // the pool's middle rides with the lamps (shaft.ts:91–94)
  expect(low).toBeGreaterThan(lowY); // the lamps' own middle, in their frame, above their origin: a world box would fail this
  const s = { vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader, uniforms: {} } as never as THREE.WebGLProgramParametersWithUniforms;
  m.onBeforeCompile(s, {} as THREE.WebGLRenderer);
  expect(s.uniforms.uLampY).toBe(LAMP_Y); // review S5
  shaft.dispose();
});

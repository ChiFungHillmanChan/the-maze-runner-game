import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import { FOLIAGE_SEE, buildForest } from '../../../src/render/base/trees';
import { Surfaces } from '../../../src/render/gfx/surfaces';

// The third-person foliage fade (R32): the needle and leaf cards' shared program fades a card nearer the camera than
// FOLIAGE_SEE's edge, before the alpha test; nothing else of the forest is patched for it. Built in Node on stand-ins.

const instanced = (root: THREE.Object3D): THREE.InstancedMesh[] => {
  const out: THREE.InstancedMesh[] = [];
  root.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) out.push(o as THREE.InstancedMesh); });
  return out;
};
const material = (m: THREE.Mesh) => m.material as THREE.MeshStandardMaterial;

/** What the material's onBeforeCompile makes of three's standard shaders (none: the material is three's own). */
function patched(mat: THREE.Material): { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string } {
  const sh = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  mat.onBeforeCompile(sh as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  return sh;
}

const FADE = 'diffuseColor.a *= smoothstep( uSee - 1.000, uSee, length( vViewPosition ) );';

test('the fade\'s edge is 0 until Game writes it: at 0 it fades nothing (R32)', () => {
  expect(FOLIAGE_SEE.uSee.value).toBe(0);
  expect(CONFIG.CHASE.see).toEqual({ past: 0.4, band: 1.0 });
});

test('both card materials, needles and leaves, fade before the alpha test on the one shared uniform, in their one program; bark and stumps are untouched (R32)', () => {
  const forest = buildForest(new Surfaces('high', null));
  const leaves = instanced(forest).filter((m) => /^trees:[^:]+:leaves$/.test(m.name));
  const bark = instanced(forest).filter((m) => !/^trees:[^:]+:leaves$/.test(m.name));
  expect(new Set(leaves.map((m) => m.name.split(':')[1].replace(/\d+$/, ''))).size).toBeGreaterThan(1); // pines and broadleaves
  const keys = new Set<string>(), mats = new Set<THREE.Material>();
  for (const m of leaves) {
    const mat = material(m), sh = patched(mat);
    keys.add(mat.customProgramCacheKey());
    mats.add(mat);
    expect(sh.uniforms.uSee, m.name).toBe(FOLIAGE_SEE.uSee); // the holder itself, by reference
    const f = sh.fragmentShader;
    expect(f).toContain('uniform float uSee;');
    expect(f.indexOf('uniform float uSee;')).toBeLessThan(f.indexOf('void main()')); // declared at the top
    // The fade once, right before three's alpha test, after the map and the colours have made diffuseColor's alpha.
    expect(f.split(FADE)).toHaveLength(2);
    expect(f).toContain(`${FADE}\n#include <alphatest_fragment>`);
    expect(f.indexOf(FADE)).toBeGreaterThan(f.indexOf('#include <alphamap_fragment>'));
    expect(f.indexOf(FADE)).toBeGreaterThan(f.indexOf('#include <color_fragment>'));
  }
  expect(keys).toEqual(new Set(['trees:foliage'])); // one program
  expect(mats.size).toBe(2); // the needle set's and the leaf set's
  for (const m of bark) {
    const sh = patched(material(m));
    expect(sh.uniforms.uSee, m.name).toBeUndefined();
    expect(sh.fragmentShader).not.toContain('uSee');
  }
});

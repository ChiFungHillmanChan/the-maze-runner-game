import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_WALL_FACE, footprint } from '../../src/core/baseLayout';
import type { Bed, BedStage } from '../../src/people/state';
import {
  CROPS, DENSITY, FIELDS, POLE_TOP, RIDGE_TOP, TUFT_TOP, WHEAT_CLUMPS, densityCount, plantsOf, polesOf, wheatStalks, wheatTop,
} from '../../src/render/cropLayout';
import { BED_LOOKS, BED_STAGES, BedsView, CASTS, FIELD_PARTS, RIPE_PROPS, FAR_OUT, FAR_SHARE, NEAR, fieldInSight, fieldSeen, SHOWS, WHEAT_LOW, bedLook, farShare, ripeCasts, type BedLook, type FieldPart } from '../../src/render/crops';
import { STALK_TRIANGLES, WHEAT_KEY } from '../../src/render/wheat';
import { SWAY_KEY } from '../../src/render/cropSway';
import type { Aware } from '../../src/render/gfx/aware';
import { presetValues } from '../../src/render/gfx/settings';
import { sessionSurfaces } from '../../src/render/gfx/surfaces';
import type { Props } from '../../src/render/propsFile';
import type { PropsAtlas } from '../../src/render/propsLoad';

// The fields' beds (base detail part 5): a mesh for each thing a bed can show, toggled by its look; the plants instanced
// per crop and stage, swaying, a share of them by preset; the leafy placeholders swapped for the props file's models.

const DEVICE = { touch: false, shortSide: 1080 };
const bed = (stage: BedStage, cut?: boolean): Bed => ({ stage, growth: 0, wateredOn: 0, ...(cut ? { cut: true } : {}) });
const lookBed = (look: BedLook): Bed => (look === 'cut' ? bed('bare', true) : bed(look));

function patched(material: THREE.Material, lib: typeof THREE.ShaderLib.standard) {
  const shader = { vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader,
    uniforms: THREE.UniformsUtils.clone(lib.uniforms) } as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

const meshes = (v: THREE.Object3D): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  v.traverse((o) => { if (o instanceof THREE.Mesh) out.push(o); });
  return out;
};

/** How many draws (and shadow calls) field `f` costs as shown: one a visible mesh, and one more for each that casts. */
function drawsOf(v: BedsView, f: number): { draws: number; shadows: number } {
  let draws = 0, shadows = 0;
  for (const name of FIELD_PARTS) {
    const m = v.mesh(f, name);
    if (!m.visible) continue;
    draws++;
    if (m.castShadow) shadows++;
  }
  return { draws, shadows };
}

/** The world-space vertices of a plain (not instanced) mesh. */
function vertices(m: THREE.Mesh): THREE.Vector3[] {
  m.updateMatrixWorld(true);
  const pos = m.geometry.getAttribute('position'), out: THREE.Vector3[] = [];
  for (let i = 0; i < pos.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
  return out;
}

/** Every instance's bounds in the world: its geometry's box through its matrix. */
function instanceBoxes(m: THREE.InstancedMesh): THREE.Box3[] {
  m.geometry.computeBoundingBox();
  const box = m.geometry.boundingBox!, mat = new THREE.Matrix4(), out: THREE.Box3[] = [];
  for (let i = 0; i < m.count; i++) {
    m.getMatrixAt(i, mat);
    out.push(box.clone().applyMatrix4(mat));
  }
  return out;
}

/** A synthetic props file: a box model under each id given, and an atlas whose material carries a map. */
function fakeProps(ids: readonly string[]): { props: Props; atlas: PropsAtlas; map: THREE.Texture } {
  const geometry = new Map<string, THREE.BufferGeometry>();
  for (const id of ids) {
    // Its foot off the origin and too tall, as a baked model may be: the swap stands it and fits it under 1 m.
    const g = new THREE.BoxGeometry(0.4, 1.6, 0.4).translate(3, 2, -1);
    geometry.set(id, g);
  }
  const map = new THREE.Texture();
  const material = new THREE.MeshStandardMaterial({ map });
  return { props: { entries: [], geometry, images: [] } as unknown as Props, atlas: { material } as unknown as PropsAtlas, map };
}

describe('the beds, drawn by look (render/crops)', () => {
  test("a bed's look: its stage, or cut for a harvested bare bed until it is tilled", () => {
    expect(BED_STAGES).toEqual(['bare', 'tilled', 'sown', 'ripe']);
    expect(BED_LOOKS).toEqual(['bare', 'tilled', 'sown', 'ripe', 'cut']);
    expect(bedLook(undefined)).toBe('bare');
    expect(bedLook(bed('bare'))).toBe('bare');
    expect(bedLook(bed('bare', true))).toBe('cut');
    for (const s of ['tilled', 'sown', 'ripe'] as const) expect(bedLook(bed(s, true))).toBe(s);
  });

  test("each field's meshes are named by part, and each look shows its own; field3's poles always stand", () => {
    const v = new BedsView();
    // Six meshes a field, and the bean poles: the beds' look is a visibility toggle, never a rebuild.
    expect(meshes(v)).toHaveLength(FIELDS.length * FIELD_PARTS.length + 1);
    FIELDS.forEach((f, i) => {
      for (const part of FIELD_PARTS) expect(v.getObjectByName(`${f.id}.${part}`), `${f.id}.${part}`).toBe(v.mesh(i, part));
    });
    const poles = v.getObjectByName('field3.poles')!;
    const mixes: BedLook[][] = [
      ['bare', 'bare', 'bare', 'bare'], ['ripe', 'sown', 'tilled', 'cut'], ['cut', 'ripe', 'bare', 'tilled'],
      ['ripe', 'ripe', 'ripe', 'ripe'], ['cut', 'cut', 'cut', 'cut'], ['sown', 'sown', 'sown', 'sown'],
    ];
    for (const mix of mixes) {
      v.update(mix.map(lookBed));
      FIELDS.forEach((f, i) => {
        const shown = FIELD_PARTS.filter((p) => v.mesh(i, p).visible);
        expect(shown, `${f.id} at ${mix.join(',')}`).toEqual([...SHOWS[mix[i]]]);
      });
      expect(poles.visible).toBe(true);
    }
    // No bed: bare.
    v.update([]);
    for (let i = 0; i < FIELDS.length; i++) expect(FIELD_PARTS.filter((p) => v.mesh(i, p).visible)).toEqual(['soil', 'weeds']);
    v.dispose();
  });

  // The draws budget (spec 5.1: the fields' draws and shadow calls on screen rise by no more than 4 over today's).
  // Today's (before part 5, counted from its 17 meshes): a field drew one mesh a stage, bare and tilled one draw and no
  // shadow, sown and ripe one draw and one shadow call; the poles one and one. Now: bare is the soil and its weeds (2, +1),
  // tilled the ridges (1, ±0), sown the ridges and seedlings that cast nothing (2 and 0: +1 draw, -1 shadow), ripe the
  // ridges, the crop and its shadow (3: +1), cut the ridges and stubble (2, and the cut bed was today's bare: +1). The
  // poles are as they were. So at most +1 a field, +4 over the four, whatever their looks.
  test('the draws budget: no field costs more than one draw over today, four over the fields', () => {
    const TODAY: Record<BedLook, number> = { bare: 1, tilled: 1, sown: 2, ripe: 2, cut: 1 };
    const NOW: Record<BedLook, { draws: number; shadows: number }> = {
      bare: { draws: 2, shadows: 0 }, tilled: { draws: 1, shadows: 0 }, sown: { draws: 2, shadows: 0 },
      ripe: { draws: 2, shadows: 1 }, cut: { draws: 2, shadows: 0 },
    };
    const v = new BedsView();
    for (const look of BED_LOOKS) {
      v.update(FIELDS.map(() => lookBed(look)));
      let over = 0;
      for (let f = 0; f < FIELDS.length; f++) {
        const d = drawsOf(v, f);
        expect(d, `field ${f} ${look}`).toEqual(NOW[look]);
        expect(d.draws + d.shadows - TODAY[look], `field ${f} ${look}`).toBeLessThanOrEqual(1);
        over += d.draws + d.shadows - TODAY[look];
      }
      expect(over, look).toBeLessThanOrEqual(4);
    }
    // Only the ripe crops cast (and the poles, as today).
    expect([...CASTS]).toEqual(['ripe']);
    for (let f = 0; f < FIELDS.length; f++) {
      for (const part of FIELD_PARTS) {
        expect(v.mesh(f, part).castShadow, `field ${f} ${part}`).toBe(part === 'ripe');
        expect(v.mesh(f, part).receiveShadow, `field ${f} ${part}`).toBe(true);
      }
    }
    const poles = v.getObjectByName('field3.poles') as THREE.Mesh;
    expect(poles.castShadow).toBe(true);
    v.dispose();
  });

  test('instanced per crop and stage: the plants and the wheat stalks, each with a casting ripe stage of its own depth', () => {
    const v = new BedsView();
    FIELDS.forEach((_, f) => {
      expect(v.mesh(f, 'weeds'), `field ${f} weeds`).toBeInstanceOf(THREE.InstancedMesh);
      for (const stage of ['sown', 'ripe', 'cut'] as const) {
        const m = v.mesh(f, stage);
        if (CROPS[f] === 'wheat') {
          expect(m.geometry, `wheat ${stage}`).toBeInstanceOf(THREE.InstancedBufferGeometry);
          expect((m.material as THREE.Material).customProgramCacheKey(), `wheat ${stage}`).toContain(WHEAT_KEY);
        } else {
          expect(m, `field ${f} ${stage}`).toBeInstanceOf(THREE.InstancedMesh);
          expect((m.material as THREE.Material).customProgramCacheKey(), `field ${f} ${stage}`).toContain(SWAY_KEY);
        }
      }
      const ripe = v.mesh(f, 'ripe');
      expect(ripe.customDepthMaterial, `field ${f}`).toBeInstanceOf(THREE.MeshDepthMaterial);
    });
    v.dispose();
  });

  test('green shoots omit both ear strips and cut straw also omits the leaf', () => {
    const v = new BedsView(), f = CROPS.indexOf('wheat');
    for (const [stage, triangles, kinds] of [
      ['ripe', STALK_TRIANGLES, [0, 1, 2]], ['sown', 8, [0, 1]], ['cut', 4, [0]],
    ] as const) {
      const g = v.mesh(f, stage).geometry;
      expect(g.index!.count).toBe(triangles * 3);
      expect([...new Set(g.getAttribute('aKind').array)]).toEqual(kinds);
    }
    v.dispose();
  });

  test('the ears rise from the straw then turn down, with the same arc and lean in the shadow pass', () => {
    const v = new BedsView();
    const ripe = v.mesh(CROPS.indexOf('wheat'), 'ripe');
    function shape(material: THREE.Material, lib: typeof THREE.ShaderLib.standard) {
      const shader = patched(material, lib);
      if (lib === THREE.ShaderLib.standard) {
        expect(shader.fragmentShader).toContain('centroid varying vec3 vStrip;');
        expect(shader.fragmentShader).toContain('fwidth(whAlong)');
        expect(shader.fragmentShader).toContain('reflectedLight.directDiffuse *=');
        expect(shader.fragmentShader).not.toMatch(/texture(Lod)?\(|discard/);
      } else {
        expect(shader.fragmentShader).toEqual(lib.fragmentShader);
      }
      const source = shader.vertexShader;
      // Elevation is measured from the horizontal. At PI/2 the tangent must point up, not sideways.
      expect(source).toContain('float outward = len * (sin(a0 + dd * s) - sin(a0)) / dd;');
      expect(source).toContain('float up = len * (cos(a0) - cos(a0 + dd * s)) / dd;');
      expect(source).toContain('wheatArc(top, dir, a0, -droop, uShape.w, s)');
      const start = source.indexOf('float whC =');
      const end = source.indexOf('vWheatUp = whUp;');
      expect(end).toBeGreaterThan(start);
      return source.slice(start, end);
    }
    expect(shape(ripe.material as THREE.Material, THREE.ShaderLib.standard))
      .toBe(shape(ripe.customDepthMaterial!, THREE.ShaderLib.depth));
    v.dispose();
  });

  test('only the lit crop pass shades the leafy greens, while both passes bend at the same rate', () => {
    const v = new BedsView(), plant = v.mesh(1, 'ripe');
    const lit = patched(plant.material as THREE.Material, THREE.ShaderLib.standard);
    const shadow = patched(plant.customDepthMaterial!, THREE.ShaderLib.depth);
    expect(lit.uniforms.uTime).toBe(shadow.uniforms.uTime);
    for (const shader of [lit, shadow]) expect(shader.vertexShader).toContain('windAt(swFoot)');
    expect(lit.fragmentShader).toContain('diffuseColor.g - diffuseColor.r');
    expect(lit.fragmentShader).toContain('leafBack * leafBack * (leafGreen)');
    expect(shadow.fragmentShader).toBe(THREE.ShaderLib.depth.fragmentShader);
    v.dispose();
  });

  test('the instance counts: every plant of the layout at High, and enough of each to read as a crop', () => {
    const v = new BedsView();
    FIELDS.forEach((_, f) => {
      expect(v.drawn(f, 'soil')).toBeNull();
      expect(v.drawn(f, 'ridges')).toBeNull();
      expect(v.drawn(f, 'weeds')).toEqual({ now: plantsOf(f, 'weeds').length, full: plantsOf(f, 'weeds').length });
      for (const stage of ['sown', 'ripe', 'cut'] as const) {
        const n = CROPS[f] === 'wheat' ? wheatStalks(stage).length : plantsOf(f, stage).length;
        expect(v.drawn(f, stage), `field ${f} ${stage}`).toEqual({ now: n, full: n });
      }
    });
    // Rows of crops: a crop's plants on each of its ten ridges.
    expect(wheatStalks('ripe').length).toBeGreaterThan(5000);
    expect(plantsOf(1, 'ripe').length).toBeGreaterThan(200); // cabbages: 25 a row
    expect(plantsOf(2, 'ripe').length).toBeGreaterThan(polesOf(FIELDS[2]).length * 2.5);
    expect(plantsOf(3, 'ripe').length).toBeGreaterThan(100); // squash
    v.dispose();
  });

  test('density by preset: Low draws half of each, Medium three quarters, High all, through the graphics values', () => {
    expect(DENSITY).toEqual({ low: 0.5, medium: 0.75, high: 1 });
    expect(densityCount(0, 'low')).toBe(0);
    expect(densityCount(1, 'low')).toBe(1);
    expect(densityCount(100, 'medium')).toBe(75);
    const v = new BedsView();
    const aware = v.userData.aware as Aware;
    const trisBy: Record<'low' | 'medium' | 'high', number[]> = { low: [], medium: [], high: [] };
    for (const tier of ['low', 'medium', 'high', 'low'] as const) {
      aware.graphics!(presetValues(tier, DEVICE));
      FIELDS.forEach((_, f) => {
        for (const part of ['weeds', 'sown', 'ripe', 'cut'] as const) {
          const d = v.drawn(f, part)!;
          // The ripe wheat on Low draws WHEAT_LOW of its stalks, under the half (its triangles, seen from the corridors).
          const want = tier === 'low' && part === 'ripe' && CROPS[f] === 'wheat' ? Math.ceil(d.full * WHEAT_LOW) : densityCount(d.full, tier);
          expect(d.now, `${tier} field ${f} ${part}`).toBe(want);
          const m = v.mesh(f, part);
          const count = m instanceof THREE.InstancedMesh ? m.count : (m.geometry as THREE.InstancedBufferGeometry).instanceCount;
          expect(count, `${tier} field ${f} ${part}`).toBe(d.now);
        }
        // The ripe crops cast from Medium up; a leafy placeholder draws its Low build on Low, three fifths of the triangles or fewer.
        const ripe = v.mesh(f, 'ripe');
        expect(ripe.castShadow, `${tier} field ${f} casts`).toBe(tier !== 'low');
        expect(ripeCasts(tier)).toBe(tier !== 'low');
        if (CROPS[f] !== 'wheat') {
          const tris = (ripe.geometry.index?.count ?? ripe.geometry.getAttribute('position').count) / 3;
          trisBy[tier][f] = tris;
        }
      });
    }
    for (let f = 1; f < FIELDS.length; f++) expect(trisBy.low[f], `field ${f} Low build`).toBeLessThanOrEqual(trisBy.high[f] * 0.6);
    v.dispose();
  });

  test('the first share of each layout is spread over the whole field: a lighter preset is thinner, never half a field', () => {
    FIELDS.forEach((p, f) => {
      const b = footprint(p), midX = (b.minX + b.maxX) / 2, midZ = (b.minZ + b.maxZ) / 2;
      const lists = CROPS[f] === 'wheat' ? [wheatStalks('ripe')] : [plantsOf(f, 'ripe'), plantsOf(f, 'weeds')];
      for (const list of lists) {
        const half = list.slice(0, densityCount(list.length, 'low'));
        const quarter = (x: number, z: number) => (x < midX ? 0 : 1) + (z < midZ ? 0 : 2);
        const seen = [0, 0, 0, 0];
        for (const q of half) seen[quarter(q.x, q.z)]++;
        for (const n of seen) expect(n / half.length, p.id).toBeGreaterThan(0.15);
      }
    });
  });

  test('nothing passes 1 m, and everything stands inside its field: the fields stay walkable', () => {
    const v = new BedsView();
    expect(wheatTop('ripe')).toBeLessThanOrEqual(0.9 + 1e-9); // the wheat's ears up to 0.9 m
    expect(wheatTop('ripe')).toBeGreaterThan(0.75);
    expect(wheatTop('sown')).toBeLessThan(0.4);
    expect(wheatTop('cut')).toBeLessThan(0.3);
    expect(TUFT_TOP).toBeLessThan(POLE_TOP);
    expect(POLE_TOP).toBeLessThan(1);
    FIELDS.forEach((p, f) => {
      const b = footprint(p);
      const inside = (x: number, z: number) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
      for (const name of ['soil', 'ridges'] as const) {
        for (const q of vertices(v.mesh(f, name))) {
          expect(q.y, `${p.id}.${name}`).toBeLessThan(0.3);
          expect(inside(q.x, q.z), `${p.id}.${name}`).toBe(true);
        }
      }
      for (const part of ['weeds', 'sown', 'ripe', 'cut'] as const) {
        const m = v.mesh(f, part);
        if (m instanceof THREE.InstancedMesh) {
          for (const box of instanceBoxes(m)) {
            expect(box.max.y, `${p.id}.${part}`).toBeLessThan(1);
            expect(inside(box.min.x, box.min.z) && inside(box.max.x, box.max.z), `${p.id}.${part}`).toBe(true);
          }
          if (part === 'weeds' || part === 'sown' || part === 'cut') for (const box of instanceBoxes(m)) expect(box.max.y, `${p.id}.${part}`).toBeLessThan(0.45);
        } else {
          for (const s of wheatStalks(part as 'sown' | 'ripe' | 'cut')) expect(inside(s.x, s.z), `${p.id}.${part}`).toBe(true);
        }
      }
    });
    // The poles stand on field3, from the ground to under a metre.
    const poles = v.getObjectByName('field3.poles') as THREE.Mesh, b = footprint(FIELDS[2]);
    for (const q of vertices(poles)) {
      expect(q.y).toBeLessThan(1);
      expect(q.x >= b.minX && q.x <= b.maxX && q.z >= b.minZ && q.z <= b.maxZ).toBe(true);
    }
    v.dispose();
  });

  test('the wheat: clumps along the ridge crests, heights by stage, every stalk different', () => {
    for (const stage of ['sown', 'ripe', 'cut'] as const) {
      const k = WHEAT_CLUMPS[stage], all = wheatStalks(stage);
      for (const s of all) {
        expect(s.height).toBeGreaterThanOrEqual(k.low);
        expect(s.height).toBeLessThanOrEqual(k.high);
      }
      expect(new Set(all.map((s) => s.yaw.toFixed(4))).size).toBeGreaterThan(all.length * 0.9);
      // Rows a metre apart: each stalk's z is near a ridge's crest line.
      const rows = new Set(all.map((s) => Math.round(s.z - FIELDS[0].z + 0.5)));
      expect(rows.size).toBeGreaterThanOrEqual(10);
    }
  });

  test("the soil's meshes wear the soil set, with UVs; the plants are standard materials over their vertex colours", () => {
    const soil = sessionSurfaces().set('soil');
    const v = new BedsView();
    FIELDS.forEach((_, f) => {
      for (const name of ['soil', 'ridges'] as const) {
        const m = v.mesh(f, name), mat = m.material as THREE.MeshStandardMaterial;
        expect(mat, m.name).toBeInstanceOf(THREE.MeshStandardMaterial);
        expect(mat.map, m.name).toBe(soil.map);
        expect(mat.normalMap, m.name).toBe(soil.normalMap);
        expect(m.geometry.getAttribute('uv'), m.name).toBeDefined();
      }
      for (const name of ['weeds', 'sown', 'ripe', 'cut'] as const) {
        if (CROPS[f] === 'wheat' && name !== 'weeds') continue; // the wheat's colours are its shader's (render/wheat)
        const mat = v.mesh(f, name).material as THREE.MeshStandardMaterial;
        expect(mat, `field ${f} ${name}`).toBeInstanceOf(THREE.MeshStandardMaterial);
        expect(mat.vertexColors, `field ${f} ${name}`).toBe(true);
        expect(mat.map, `field ${f} ${name}`).toBeNull();
      }
    });
    v.dispose();
  });
});

describe('the leafy placeholders and the props file', () => {
  test('the cabbage, the bean vine and the squash are marked as placeholders until their Tripo models are baked', () => {
    const src = readFileSync(new URL('../../src/render/cropPlants.ts', import.meta.url), 'utf8');
    for (const name of ['cabbage', 'beanTuft', 'squashPlant']) {
      const at = src.indexOf(`export function ${name}(`);
      expect(at, name).toBeGreaterThan(0);
      expect(src.slice(Math.max(0, at - 600), at), name).toContain('PLACEHOLDER (code-built) until the Tripo model is baked');
    }
    expect(RIPE_PROPS).toEqual({ 1: 'cabbage', 2: 'beanVine', 3: 'squash' });
  });

  test('useProps swaps each ripe placeholder for its model on the atlas map, swaying, stood and under 1 m', () => {
    const v = new BedsView();
    const before = FIELDS.map((_, f) => v.mesh(f, 'ripe').geometry);
    const { props, atlas, map } = fakeProps(['cabbage', 'beanVine', 'squash']);
    v.useProps(props, atlas);
    expect(v.modelledAt(0)).toBe(false); // the wheat is a shader of its own
    expect(v.mesh(0, 'ripe').geometry).toBe(before[0]);
    for (const f of [1, 2, 3]) {
      const m = v.mesh(f, 'ripe') as THREE.InstancedMesh;
      expect(v.modelledAt(f), `field ${f}`).toBe(true);
      expect(m.geometry, `field ${f}`).not.toBe(before[f]);
      expect(m.geometry, `field ${f}`).not.toBe(props.geometry.get(RIPE_PROPS[f]!)); // a copy: the file's stays its own
      const mat = m.material as THREE.MeshStandardMaterial;
      expect(mat.map, `field ${f}`).toBe(map);
      expect(mat.customProgramCacheKey(), `field ${f}`).toContain(SWAY_KEY);
      // Stood on its foot, fitted under a metre.
      m.geometry.computeBoundingBox();
      expect(m.geometry.boundingBox!.min.y).toBeCloseTo(0, 6);
      for (const box of instanceBoxes(m)) expect(box.max.y, `field ${f}`).toBeLessThan(1);
      // The cast and the draws stay the same.
      expect(m.castShadow).toBe(true);
    }
    // The beans' model is a pole and its plant: one to a pole, and the poles hide while it shows.
    expect(v.drawn(2, 'ripe')).toEqual({ now: polesOf(FIELDS[2]).length, full: polesOf(FIELDS[2]).length });
    v.update(FIELDS.map(() => bed('ripe')));
    expect(v.getObjectByName('field3.poles')!.visible).toBe(false);
    v.update(FIELDS.map(() => bed('sown')));
    expect(v.getObjectByName('field3.poles')!.visible).toBe(true);
    // The atlas's map changes (a texture size change): the swapped material follows it.
    const next = new THREE.Texture();
    (atlas.material as THREE.MeshStandardMaterial).map = next;
    expect((v.mesh(1, 'ripe').material as THREE.MeshStandardMaterial).map).toBe(next);
    // On Low each keeps its lite placeholder (the models are several times its triangles), its own plants and the
    // poles up; back on High, the models again, at their density.
    const models = [1, 2, 3].map((f) => v.mesh(f, 'ripe').geometry);
    (v.userData.aware as Aware).graphics!(presetValues('low', DEVICE));
    for (const f of [1, 2, 3]) {
      expect(v.modelledAt(f)).toBe(true);
      expect(v.drawsModel(f)).toBe(false);
      expect(v.mesh(f, 'ripe').geometry, `field ${f}`).not.toBe(models[f - 1]);
      expect((v.mesh(f, 'ripe').material as THREE.MeshStandardMaterial).map ?? null, `field ${f}`).not.toBe(next);
      expect(v.drawn(f, 'ripe')!.full, `field ${f}`).toBe(plantsOf(f, 'ripe').length);
    }
    v.update(FIELDS.map(() => bed('ripe')));
    expect(v.getObjectByName('field3.poles')!.visible).toBe(true);
    (v.userData.aware as Aware).graphics!(presetValues('high', DEVICE));
    for (const f of [1, 2, 3]) expect(v.mesh(f, 'ripe').geometry, `field ${f}`).toBe(models[f - 1]);
    expect(v.drawn(2, 'ripe')!.now).toBe(densityCount(polesOf(FIELDS[2]).length, 'high'));
    v.update(FIELDS.map(() => bed('ripe')));
    expect(v.getObjectByName('field3.poles')!.visible).toBe(false);
    v.dispose();
  });

  test('what the file lacks stays a placeholder; a second arrival changes nothing', () => {
    const v = new BedsView();
    const cabbage = fakeProps(['cabbage']);
    v.useProps(cabbage.props, cabbage.atlas);
    expect([1, 2, 3].map((f) => v.modelledAt(f))).toEqual([true, false, false]);
    const swapped = v.mesh(1, 'ripe').geometry;
    const all = fakeProps(['cabbage', 'beanVine', 'squash']);
    v.useProps(all.props, all.atlas);
    expect(v.mesh(1, 'ripe').geometry).toBe(swapped);
    expect([1, 2, 3].map((f) => v.modelledAt(f))).toEqual([true, true, true]);
    v.dispose();
  });
});

// Which stage each field part is drawn at, for the record of what the code names: the parts are exhaustively listed.
test('every part is shown by some look', () => {
  const used = new Set<FieldPart>(Object.values(SHOWS).flat());
  expect([...used].sort()).toEqual([...FIELD_PARTS].sort());
  expect(RIDGE_TOP).toBeGreaterThan(0.1);
});

describe('a field far from the camera draws fewer of its plants (farShare)', () => {
  test('all near, FAR_SHARE far, easing down between, never rising', () => {
    for (const tier of ['low', 'medium', 'high'] as const) {
      expect(farShare(0, tier)).toBe(1);
      expect(farShare(NEAR[tier], tier)).toBe(1);
      expect(farShare(NEAR[tier] * FAR_OUT, tier)).toBeCloseTo(FAR_SHARE, 9);
      expect(farShare(1000, tier)).toBeCloseTo(FAR_SHARE, 9);
      let last = 1;
      for (let d = 0; d < NEAR[tier] * 3; d += 0.5) {
        const s = farShare(d, tier);
        expect(s).toBeLessThanOrEqual(last + 1e-12);
        last = s;
      }
    }
    expect(NEAR.low).toBeLessThan(NEAR.medium);
    expect(NEAR.medium).toBeLessThan(NEAR.high);
  });

  test("each draw sets the count from the camera: its tier's share near, thinned far, and back when near again", () => {
    const v = new BedsView();
    const aware = v.userData.aware as Aware;
    aware.graphics!(presetValues('medium', DEVICE));
    const field = FIELDS[1], m = v.mesh(1, 'ripe') as THREE.InstancedMesh, cam = new THREE.PerspectiveCamera();
    const tierCount = v.drawn(1, 'ripe')!.now;
    const draw = (x: number, z: number) => {
      cam.position.set(x, 1.6, z);
      cam.updateMatrixWorld();
      m.onBeforeRender(null as never, null as never, cam, null as never, null as never, null as never);
      return m.count;
    };
    expect(draw(field.x, field.z)).toBe(tierCount);
    const far = draw(field.x * 0.2, (BASE_WALL_FACE - 1) * Math.sign(field.z || 1) * -1); // far across the base, inside its walls
    expect(far).toBe(Math.ceil(tierCount * FAR_SHARE));
    expect(draw(field.x, field.z)).toBe(tierCount);
    v.dispose();
  });
});

describe("the fields are drawn only where they can be seen: the base's walls hide them from the maze (fieldInSight)", () => {
  test('always from inside; from outside only through a gate, by the lines to the field', () => {
    const out = BASE_WALL_FACE + CONFIG.WALL_T, gate = CONFIG.CELL / 2;
    const box = { minX: out * 0.3, maxX: out * 0.6, minZ: -out * 0.7, maxZ: -out * 0.3 }; // north of the middle, east of the cross path
    expect(fieldInSight(box, 0, 0)).toBe(true);
    expect(fieldInSight(box, out - 0.1, -(out - 0.1))).toBe(true);
    expect(fieldInSight(box, out + 8, 30)).toBe(false); // out in the maze, off the gates' lines
    expect(fieldInSight(box, 0, -(out + 10))).toBe(false); // 10 m out down the north gate's channel: the gap shows the path, not the field
    expect(fieldInSight(box, 0, -(out + 1))).toBe(true); // a metre out of it, the field's near corner shows at a slant
    expect(fieldInSight(box, -5, -(out + 3))).toBe(true); // west of the gap, looking in through it at a slant
    expect(fieldInSight(box, 0, -(out + 200))).toBe(false); // straight back down the channel: only the path in line
    expect(fieldInSight({ minX: -gate, maxX: gate, minZ: -out * 0.7, maxZ: -out * 0.3 }, 0, -(out + 50))).toBe(true); // in line with the gap
  });

  test('from out of sight every field draws nothing (no draw call), and all again from inside', () => {
    const v = new BedsView(), cam = new THREE.PerspectiveCamera();
    const at = (x: number, z: number) => {
      cam.position.set(x, 1.6, z);
      cam.updateMatrixWorld();
      v.traverse((o) => {
        if (o instanceof THREE.Mesh) o.onBeforeRender(null as never, null as never, cam, null as never, null as never, null as never);
      });
    };
    const out = BASE_WALL_FACE + CONFIG.WALL_T + 8;
    at(out, 30); // off every gate's line
    v.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const n = o instanceof THREE.InstancedMesh ? o.count : o.geometry instanceof THREE.InstancedBufferGeometry ? o.geometry.instanceCount : o.geometry.drawRange.count;
      expect(n, o.name).toBe(0);
    });
    at(0, 0);
    v.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const n = o instanceof THREE.InstancedMesh ? o.count : o.geometry instanceof THREE.InstancedBufferGeometry ? o.geometry.instanceCount : o.geometry.drawRange.count;
      expect(n, o.name).toBeGreaterThan(0);
    });
    v.dispose();
  });
});

test('from outside, a field shows only with a gate in view: a metre out of the north gate, looking in shows it, looking away does not', () => {
  const out = BASE_WALL_FACE + CONFIG.WALL_T;
  const box = { minX: out * 0.3, maxX: out * 0.6, minZ: -out * 0.7, maxZ: -out * 0.3 };
  const cam = new THREE.PerspectiveCamera(70, 1.6, 0.1, 500);
  const look = (tx: number, tz: number) => {
    cam.position.set(0, 1.6, -(out + 1));
    cam.lookAt(tx, 1.6, tz);
    cam.updateMatrixWorld();
    return fieldSeen(box, cam);
  };
  expect(look(0, 0)).toBe(true); // in through the gate
  expect(look(0, -(out + 100))).toBe(false); // away, down the corridor
  expect(look(100, -(out + 60))).toBe(false); // off to the north-east, the gate behind the shoulder
  cam.position.set(0, 1.6, 0);
  cam.lookAt(0, 1.6, out);
  cam.updateMatrixWorld();
  expect(fieldSeen(box, cam)).toBe(true); // inside, any way (the frustum culls the rest)
});

import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import { N } from '../../../src/core/grid';
import { SECTORS } from '../../../src/core/sectors';
import { makeAware } from '../../../src/render/gfx/aware';
import { MAZE_SETS, WALL_COURSE } from '../../../src/render/gfx/paint/mazeSets';
import { setSpec } from '../../../src/render/gfx/paint/sets';
import { PAINT_FLAT, paintShape, type PaintKey } from '../../../src/render/gfx/painters';
import { Surfaces, type SurfaceSet } from '../../../src/render/gfx/surfaces';
import { TextureBank, type PaintWorker } from '../../../src/render/gfx/textureBank';
import { WIND } from '../../../src/render/gfx/wind';
import { fixtureLayout } from '../../../src/render/maze/pure/layout';
import { stoneTint, type Rgb } from '../../../src/render/maze/pure/shade';
import {
  CANYON, YARD_MOSS, canyonAware, layoutTexture, mazeMaterials, setCanyonDim, stonePatch,
} from '../../../src/render/maze/stone';
import { skyAt } from '../../../src/render/sky';
import { HIGH, LOW, tell, tellSky } from '../drawCost';

const std = () => ({ uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader });
const compiled = (m: THREE.Material) => { const s = std(); m.onBeforeCompile(s as never, null as never); return s; };
const lt = layoutTexture(fixtureLayout().layout), M = mazeMaterials(new Surfaces('high', null), lt);
const all = (): THREE.MeshStandardMaterial[] => [M.wall, M.riding, M.floor, M.rock, M.stones, M.tuft, M.plant, M.leaf];

describe('the patch', () => {
  test('the patch finds every include it replaces in three 0.187, and says which it did not', () => {
    for (const m of [M.wall, M.riding, M.floor, M.rock, M.leaf, M.tuft, M.piece(0x5a5550, 0.3, 0.6)]) expect(() => m.onBeforeCompile(std() as never, null as never)).not.toThrow();
    const broken = std(); broken.fragmentShader = broken.fragmentShader.replace('#include <lights_fragment_begin>', '');
    expect(() => M.wall.onBeforeCompile(broken as never, null as never)).toThrow(/lights_fragment_begin/);
    for (const inc of ['color_fragment', 'tonemapping_fragment', 'lights_fragment_end', 'map_fragment']) {
      const s = std(); s.fragmentShader = s.fragmentShader.replace(`#include <${inc}>`, '');
      expect(() => M.floor.onBeforeCompile(s as never, null as never), inc).toThrow(new RegExp(inc));
    }
    const v = std(); v.vertexShader = v.vertexShader.replace('#include <fog_vertex>', '');
    expect(() => M.wall.onBeforeCompile(v as never, null as never)).toThrow(/fog_vertex/);
  });

  test('each kind of stone has its own program key, the same every time', () => {
    const keys = all().map((m) => m.customProgramCacheKey());
    expect(new Set(keys).size).toBeGreaterThanOrEqual(6); expect(M.piece(1).customProgramCacheKey()).toBe(M.piece(2).customProgramCacheKey());
    for (const k of keys) expect(k.startsWith('mz:')).toBe(true);
    expect(all().map((m) => m.customProgramCacheKey())).toEqual(keys);
    expect(mazeMaterials(new Surfaces('high', null), lt).wall.customProgramCacheKey()).toBe(M.wall.customProgramCacheKey());
    expect(M.wall.customProgramCacheKey()).toBe('mz:' + JSON.stringify({ tile: 4, weather: 'wall', relief: 0.026 / 4 }));
    expect(M.floor.customProgramCacheKey()).toBe('mz:' + JSON.stringify({ tile: 4, weather: 'floor', relief: 0.05 / 4, rough: [0.12, 0.95] }));
  });

  test('a bumped face turned from a light takes none of it; a leaf keeps both its sides', () => {
    const s = std(); M.wall.onBeforeCompile(s as never, null as never); expect(s.fragmentShader).toContain('smoothstep( -0.03, 0.1, dot( nonPerturbedNormal, directLight.direction ) )');
    const l = std(); M.leaf.onBeforeCompile(l as never, null as never); expect(l.fragmentShader).not.toContain('nonPerturbedNormal, directLight.direction');
    expect(l.fragmentShader).toContain('float faceDirection = 1.0;');
    expect(s.fragmentShader).not.toContain('float faceDirection = 1.0;');
  });

  test('the mist is mixed before the tone mapping, and dims with a scene\'s dark', () => {
    const s = std(); M.floor.onBeforeCompile(s as never, null as never);
    expect(s.fragmentShader.indexOf('uMistColor')).toBeLessThan(s.fragmentShader.indexOf('#include <tonemapping_fragment>')); expect(s.fragmentShader).toContain('uDim');
    // The mix itself sits right before the tone mapping (where fog first mixes the fog), toward the mist's colour times the dark.
    const at = s.fragmentShader.indexOf('#include <tonemapping_fragment>'), before = s.fragmentShader.slice(at - 600, at);
    expect(before).toContain('mix( gl_FragColor.rgb, uMistColor * uDim');
    expect(s.fragmentShader).toContain('#include <fog_fragment>'); // fog first's chunks are composed with, never replaced
  });

  test('the bounce fills the indirect light where the sky does not reach, dimmed with a scene\'s dark', () => {
    const f = compiled(M.wall).fragmentShader;
    expect(f).toContain('uBounce * ( 1.0 - skyVis ) * uDim');
    // Added to the irradiance before three's lights_fragment_end hands it to RE_IndirectDiffuse.
    expect(f.indexOf('uBounce * ( 1.0 - skyVis )')).toBeGreaterThan(-1);
    expect(f.indexOf('uBounce * ( 1.0 - skyVis )')).toBeLessThan(f.indexOf('#include <lights_fragment_end>'));
  });

  test('every uniform is the session\'s object, held by reference: the canyon\'s, the layout\'s, the wind\'s', () => {
    const s = compiled(M.wall);
    for (const k of Object.keys(CANYON) as (keyof typeof CANYON)[]) expect(s.uniforms[k], k).toBe(CANYON[k]);
    expect(s.uniforms.tLayout).toBe(lt.tLayout); expect(s.uniforms.uLayoutN).toBe(lt.uLayoutN);
    expect(compiled(M.tuft).uniforms.uTime).toBe(WIND.uTime);
    // LAYOUT_GLSL declares its own two uniforms: the patch never declares them again.
    expect(s.fragmentShader.match(/uniform sampler2D tLayout;/g)).toHaveLength(1);
    expect(s.vertexShader.match(/uniform sampler2D tLayout;/g)!.length).toBeLessThanOrEqual(1);
  });

  test('a 4 m set is sampled at the world\'s metres over 4, in one place; a riding piece takes its own UVs (F-6, M3)', () => {
    for (const m of [M.wall, M.floor]) {
      const v = compiled(m).vertexShader;
      expect(v).toContain('const float STONE_TILE = 4.0;');
      expect(v).toContain('sUv /= STONE_TILE;');
      expect(v).toContain('vec2( vWPos.x, - vWPos.z )'); // the mockup's WORLD_UV
    }
    const r = compiled(M.riding).vertexShader;
    expect(r).not.toContain('vec2( vWPos.x, - vWPos.z )');
    expect(r).toContain('vec2 sUv = uv;');
    expect(compiled(M.stones).vertexShader).toContain('const float STONE_TILE = 1.5;');
  });

  test('a cap\'s and a plinth\'s faces wear the wall set\'s one course (M2), and a plinth stands back behind a bare face on a fixed wall only (F-8)', () => {
    const w = compiled(M.wall).vertexShader, r = compiled(M.riding).vertexShader;
    for (const v of [w, r]) {
      expect(v).toContain('attribute float aPart;');
      expect(v).toContain(`const float STONE_COURSE_MID = ${((WALL_COURSE.lo + WALL_COURSE.hi) / 2).toFixed(6)};`);
    }
    expect(w).toContain('STONE_PLINTH_BACK');
    expect(r).not.toContain('STONE_PLINTH_BACK');
    for (const m of [M.floor, M.stones, M.rock]) expect(compiled(m).vertexShader).not.toContain('aPart');
  });

  test('the relief is the set\'s own depth over its metres, on walls and the floor only, faded and switched by uniforms', () => {
    const f = compiled(M.wall).fragmentShader;
    expect(f).toContain('vec2 pomUv(');
    expect(f).toContain('uRelief > 0.0');
    expect(f).toContain('smoothstep( uReliefFade.x, uReliefFade.y,');
    expect(f).toContain('for ( int i = 0; i < 40; i ++ )'); expect(f).toContain('for ( int k = 0; k < 6; k ++ )');
    for (const m of [M.rock, M.stones, M.tuft, M.leaf, M.plant]) expect(compiled(m).fragmentShader).not.toContain('vec2 pomUv(');
    expect(MAZE_SETS.mazewall.kind === 'texels' && MAZE_SETS.mazewall.relief!.depth / MAZE_SETS.mazewall.metres).toBeCloseTo(0.026 / 4, 12);
  });

  test('the third map is the roughness and the cavity both, read once', () => {
    const f = compiled(M.wall).fragmentShader;
    expect(f.match(/roughnessMap, pUv/g)).toHaveLength(1);
    expect(f).not.toContain('texture2D( aoMap');
    expect(f).toContain('stoneOrm.r');
    const odd = new THREE.MeshStandardMaterial({ roughnessMap: new THREE.Texture(), aoMap: new THREE.Texture() });
    expect(() => stonePatch(odd, lt, { weather: 'wall' })).toThrow(/roughness/);
  });
  test('the salt, the lime and the dirt are the stone\'s own colour weathered: a zone\'s tint carries into them (M11)', () => {
    const w = compiled(M.wall).fragmentShader, f = compiled(M.floor).fragmentShader, r = compiled(M.rock).fragmentShader;
    // The mockup's stone was untinted; a zone's tint (as dark as today's Ashen wall) would leave them pale lines on it.
    expect(w).toContain('vec3( 0.6, 0.58, 0.53 ) * stoneTintC'); expect(w).toContain('vec3( 0.55, 0.53, 0.48 ) * stoneTintC');
    expect(f).toContain('vec3( 0.15, 0.12, 0.09 ) * stoneTintC'); expect(r).toContain('vec3( 0.16, 0.13, 0.1 ) * stoneTintC');
    // The tint: the material's colour, times the instance's where it has one.
    expect(w).toMatch(/vec3 stoneTintC = diffuse;\n#if defined\( USE_COLOR \) \|\| defined\( USE_COLOR_ALPHA \)\nstoneTintC \*= vColor\.rgb;/);
    expect(THREE.ShaderChunk.color_pars_fragment).toContain('varying vec4 vColor;'); // what it is read as
  });
});

describe('the canyon', () => {
  test('the canyon follows the Sky and a scene\'s dark (Review Focus 5)', () => {
    const g = canyonAware(new THREE.Group());
    tellSky(g, skyAt({ day: 1, phase: 'night', t: 60 })); expect(CANYON.uVisMin.value).toBeCloseTo(0.35); expect(CANYON.uMist.value.x).toBeCloseTo(0.025);
    setCanyonDim(0.2); expect(CANYON.uDim.value).toBe(0.2); setCanyonDim(1);
  });

  test('the canyon writes into its own objects: no allocation as the sky changes', () => {
    const g = canyonAware(new THREE.Group());
    const objs = [CANYON.uBounce.value, CANYON.uMist.value, CANYON.uMistColor.value, CANYON.uSheetColor.value, CANYON.uReliefFade.value, CANYON.uMossZone.value];
    tellSky(g, skyAt({ day: 1, phase: 'dusk', t: 10 })); tell(g, LOW); tellSky(g, skyAt({ day: 1, phase: 'day', t: 300 })); tell(g, HIGH);
    expect([CANYON.uBounce.value, CANYON.uMist.value, CANYON.uMistColor.value, CANYON.uSheetColor.value, CANYON.uReliefFade.value, CANYON.uMossZone.value]).toEqual(objs);
    for (let i = 0; i < objs.length; i++) expect([CANYON.uBounce.value, CANYON.uMist.value, CANYON.uMistColor.value, CANYON.uSheetColor.value, CANYON.uReliefFade.value, CANYON.uMossZone.value][i]).toBe(objs[i]);
    expect(CANYON.uWallH.value).toBe(CONFIG.WALL_H);
  });

  test('Detail distance sets the relief by uniform alone (Review Focus 4)', () => {
    const g = canyonAware(new THREE.Group()), key = M.floor.customProgramCacheKey(), map = M.floor.map;
    tell(g, LOW); expect(CANYON.uRelief.value).toBe(0);
    tell(g, { ...HIGH, detail: 'medium' }); expect(CANYON.uReliefFade.value.toArray()).toEqual([5, 10]);
    tell(g, HIGH); tell(g, LOW); tell(g, HIGH); expect(CANYON.uRelief.value).toBe(1); expect(CANYON.uReliefFade.value.toArray()).toEqual([7, 14]);
    expect(M.floor.customProgramCacheKey()).toBe(key); expect(M.floor.map).toBe(map);
  });

  test('a thing aware already keeps what it hears: the canyon hears through a child of its own (F-4)', () => {
    const heard: string[] = [], a = { graphics: () => void heard.push('g') };
    const g = canyonAware(makeAware(new THREE.Group(), a));
    expect(g.userData.aware).toBe(a);
    expect(g.children.filter((c) => c.name === 'canyon')).toHaveLength(1);
    canyonAware(g); expect(g.children.filter((c) => c.name === 'canyon')).toHaveLength(1); // made aware twice, it hears once
    tell(g, LOW); expect(heard).toEqual(['g']); expect(CANYON.uRelief.value).toBe(0); tell(g, HIGH);
  });

  test('seven moss colours: the Yard\'s, then each zone\'s', () => {
    expect(CANYON.uMossZone.value).toHaveLength(7); expect(CANYON.uMossZone.value[2].getHex()).toBe(SECTORS[1].mossColor);
    expect(CANYON.uMossZone.value[0].getHex()).toBe(YARD_MOSS);
    // maze.ts's own Yard moss (not exported: it is a hot file), read from its source.
    expect(readFileSync('src/render/maze.ts', 'utf8')).toContain(`const YARD_MOSS = 0x${YARD_MOSS.toString(16)};`);
  });
});

describe('the layout map', () => {
  test('the layout map is n by 2n, nearest, and frees itself (Review Focus 5)', () => {
    const own = layoutTexture(fixtureLayout().layout);
    const t = own.tLayout.value; expect(t.image.width).toBe(N); expect(t.image.height).toBe(2 * N); expect(t.magFilter).toBe(THREE.NearestFilter);
    expect(t.minFilter).toBe(THREE.NearestFilter); expect(t.generateMipmaps).toBe(false); expect(own.uLayoutN.value).toBe(N);
    let freed = 0; t.addEventListener('dispose', () => freed++); own.dispose(); expect(freed).toBe(1); own.dispose(); expect(freed).toBe(1);
  });

  test('its rows are the cells, then the ivy, as LAYOUT_GLSL reads them', () => {
    const l = fixtureLayout().layout, t = layoutTexture(l).tLayout.value, d = t.image.data as Uint8Array;
    expect(d.length).toBe(N * 2 * N * 4);
    expect([...d.subarray(0, N * N * 4)]).toEqual([...l.cells]);
    expect([...d.subarray(N * N * 4)]).toEqual([...l.ivy]);
    expect(t.flipY).toBe(false); expect(t.colorSpace).toBe(THREE.NoColorSpace);
  });
});

describe('the materials', () => {
  test('every stone material wears the session\'s sets: stand-ins with no bank, the same textures for two looks', () => {
    const s = new Surfaces('high', null), a = mazeMaterials(s, lt), b = mazeMaterials(s, lt), wall = s.set('mazewall'), flags = s.set('mazeflags'), rock = s.set('mazerock');
    const wears = (m: THREE.MeshStandardMaterial, set: SurfaceSet) => {
      expect(m.map).toBe(set.map); expect(m.normalMap).toBe(set.normalMap); expect(m.roughnessMap).toBe(set.roughnessMap); expect(m.aoMap).toBe(set.roughnessMap);
    };
    for (const k of [a, b]) { wears(k.wall, wall); wears(k.riding, wall); wears(k.floor, flags); wears(k.rock, rock); wears(k.stones, rock); wears(k.piece(0x8e8c88), wall); }
    expect(a.wall).not.toBe(b.wall); expect(a.wall.map).toBe(b.wall.map);
    expect(a.wall.map!.image).toMatchObject({ width: 1, height: 1 }); // a stand-in: a real 1 x 1 texture
    expect(a.floor.normalScale.toArray()).toEqual([1.2, 1.2]); expect(a.wall.normalScale.toArray()).toEqual([1, 1]);
    expect(compiled(a.wall).uniforms.tDetail.value).toBe(s.set('mazenoise').map);
    for (const m of [a.leaf, a.plant]) {
      expect(m.alphaTest).toBe(0.45); expect(m.alphaToCoverage).toBe(true); expect(m.side).toBe(THREE.DoubleSide); expect(m.map).toBeTruthy();
    }
    expect(a.tuft.vertexColors).toBe(true); expect(a.tuft.side).toBe(THREE.DoubleSide);
    expect(compiled(a.tuft).vertexShader).toContain('windAt(');
  });

  test('a zone\'s tint is stoneTint of the legacy stone and the new, as a colour; a piece is tinted as a wall is (M11, F-7)', () => {
    const want: Rgb = [0, 0, 0], legacy = PAINT_FLAT.stone.slice(0, 3), wall = MAZE_SETS.mazewall.flat.slice(0, 3);
    for (const z of SECTORS) {
      stoneTint(z.wallColor, legacy, wall, want);
      const c = M.tint(z.wallColor, new THREE.Color());
      expect([c.r, c.g, c.b]).toEqual(want);
    }
    const gate = M.piece(0x5a5550, 0.3, 0.6), t = M.tint(0x5a5550, new THREE.Color());
    expect(gate.color.equals(t)).toBe(true); expect(gate.metalness).toBe(0.3); expect(gate.roughness).toBe(0.6);
    expect(gate.customProgramCacheKey()).toBe(M.riding.customProgramCacheKey()); // the stone rides
    expect(M.piece(0x7a6248, 0, 1, false).customProgramCacheKey()).toBe(M.wall.customProgramCacheKey()); // the doorway: world-mapped
  });

  test('the leaf and the plant wear the maze\'s cards once they are painted (Task 6), and a card of the base until then', () => {
    const s = new Surfaces('high', null), m = mazeMaterials(s, lt);
    expect(m.leaf.map).toBe(s.set(setSpec('mazeivyleaf') ? 'mazeivyleaf' : 'leaf').map);
    expect(m.plant.map).toBe(s.set(setSpec('mazefern') ? 'mazefern' : 'leaf').map);
  });

  test('Texture quality changed twice while the wall set paints: the last wins, and each material\'s maps are the objects they were (Review Focus 4)', async () => {
    // A worker that answers every key at once with bytes of its shape, but holds the wall set at 1024 until let go.
    let release: (() => void) | null = null;
    const painted: PaintKey[] = [], frames: (() => void)[] = [];
    const worker = (): PaintWorker => ({
      paint: (key) => {
        painted.push(key);
        const { w, h, maps } = paintShape(key), bytes = new Uint8Array(w * h * 4 * maps).fill(100);
        if (key !== 'mazewall@1024') return Promise.resolve(bytes);
        return new Promise((done) => { release = () => done(bytes); });
      },
      close: () => undefined,
    });
    let t = 0;
    const bank = new TextureBank({ cache: Promise.resolve(null), worker, now: () => (t += 1), rest: () => Promise.resolve(), frame: (fn) => frames.push(fn) });
    const s = new Surfaces('high', bank), m = mazeMaterials(s, lt);
    s.useRenderer({ initTexture: (tex) => tex.onUpdate?.(tex) });
    const maps = (x: typeof m) => [x.wall, x.riding, x.floor, x.rock, x.stones, x.leaf, x.plant].flatMap((q) => [q.map, q.normalMap, q.roughnessMap, q.aoMap]);
    const before = maps(m), keys = [m.wall, m.floor, m.riding].map((q) => q.customProgramCacheKey());
    const flush = () => new Promise<void>((done) => setImmediate(done));
    await flush();
    expect(painted).toContain('mazewall@1024'); // at work
    s.setQuality('low'); await flush();
    s.setQuality('high'); await flush();
    release!();
    let settled = false;
    void s.settled().then(() => (settled = true));
    for (let i = 0; i < 400 && !settled; i++) { // the page keeps drawing while the sets land, a few uploads a frame
      for (const fn of frames.splice(0)) fn();
      await flush();
    }
    expect(settled).toBe(true);
    const width = (t: THREE.Texture | null) => (t!.image as { width: number }).width;
    expect([width(m.wall.map), width(m.wall.normalMap), width(m.wall.roughnessMap), width(m.floor.map)]).toEqual([1024, 1024, 1024, 1024]);
    expect(maps(m)).toEqual(before); for (let i = 0; i < before.length; i++) expect(maps(m)[i]).toBe(before[i]);
    expect([m.wall, m.floor, m.riding].map((q) => q.customProgramCacheKey())).toEqual(keys);
    expect(bank.ready('mazewall@512')).toBeNull(); // the size asked for in between is let go
  });
});

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import { N } from '../../../src/core/grid';
import { SECTORS } from '../../../src/core/sectors';
import { makeAware } from '../../../src/render/gfx/aware';
import { MAZE_SETS, WALL_COURSE, WALL_GRID } from '../../../src/render/gfx/paint/mazeSets';
import { setJob, setShape, type TexelSet } from '../../../src/render/gfx/paint/pbr';
import { setSpec } from '../../../src/render/gfx/paint/sets';
import { PAINT_FLAT, paintShape, type PaintKey } from '../../../src/render/gfx/painters';
import { Surfaces, type SurfaceSet } from '../../../src/render/gfx/surfaces';
import { TextureBank, type PaintWorker } from '../../../src/render/gfx/textureBank';
import { WIND } from '../../../src/render/gfx/wind';
import { LAYOUT_GLSL, fixtureLayout, mazeLayout, wallDistance } from '../../../src/render/maze/pure/layout';
import { createWorld } from '../../../src/core/world';
import { stoneTint, type Rgb } from '../../../src/render/maze/pure/shade';
import {
  CANYON, FAR, FAR_RELIEF, ROCK_UV, YARD_MOSS, canyonAware, layoutTexture, mazeMaterials, setCanyonDim, stoneDepthMaterial, stonePatch,
} from '../../../src/render/maze/stone';
import { plantGeo, rockGeo } from '../../../src/render/maze/shapes';
import { skyAt } from '../../../src/render/sky';
import { HIGH, LOW, tell, tellSky } from '../drawCost';

const std = () => ({ uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader });
const compiled = (m: THREE.Material) => { const s = std(); m.onBeforeCompile(s as never, null as never); return s; };
const lt = layoutTexture(fixtureLayout().layout), M = mazeMaterials(new Surfaces('high', null), lt);
/** LAYOUT_GLSL's wallDist as the JS port below follows it. */
const WALL_DIST_SHA = '886924941c0c';
/**
 * The wall kinds' wallBlock as the JS port below follows it. Re-pinned in the final fix wave (was 5c124a4afc38): the copy
 * along is counted in the course's own slid frame, so a block crossing the map's copy edge keeps one id.
 */
const WALL_BLOCK_SHA = 'bdcb2f55ac8a';
const all = (): THREE.MeshStandardMaterial[] => [M.wall, M.riding, M.floor, M.rock, M.stones, M.tuft, M.plant, M.leaf];

describe('the patch', () => {
  test('the floor alone samples nearby contacts and reuses the cell already fetched for the paving', () => {
    const f = compiled(M.floor);
    expect(f.uniforms.uPavingPatch).toBe(lt.light.contacts);
    expect(f.uniforms.uWallFoot).toBe(lt.light.wallFoot);
    expect(f.fragmentShader).toContain('floorShelter *= uWallFoot');
    expect(f.uniforms.tPavingContacts.value).toBe(lt.light.contacts.texture);
    expect(f.fragmentShader).toContain('wallDist( q, stoneCell )');
    expect(f.fragmentShader.match(/textureLod\( tPavingContacts/g)).toHaveLength(1);
    expect(f.fragmentShader).toContain('clear *= 1.0 - groundContact');
    for (const m of all().filter(m => m !== M.floor)) expect(compiled(m).uniforms.tPavingContacts).toBeUndefined();
    expect(compiled(M.wall).fragmentShader).toContain('float recess = endWall');
    expect(compiled(M.riding).fragmentShader).not.toContain('float recess = endWall');
  });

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
    // part 7 adds no option, so no program: the wall, riding and floor keys are pinned as they were.
    expect(M.wall.customProgramCacheKey()).toBe('mz:' + JSON.stringify({ tile: 4, weather: 'wall', relief: 0.026 / 4, rough: [0.5, 0.92] }));
    expect(M.riding.customProgramCacheKey()).toBe('mz:' + JSON.stringify({ tile: 4, ride: true, weather: 'wall', relief: 0.026 / 4, rough: [0.5, 0.92] }));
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

  test('C32: Low pays nothing for the relief it does not draw: the view and the fade are worked out only behind uRelief', () => {
    for (const m of [M.wall, M.floor, M.riding]) {
      const f = compiled(m).fragmentShader;
      const gate = f.indexOf('if ( uRelief > 0.0 ) {');
      expect(gate, m.name).toBeGreaterThan(0);
      // Low's uRelief 0 skips the view vector, the camera's distance and the fade's smoothstep, not only the steps
      for (const work of ['vec3 Vw = normalize( cameraPosition - vWPos );', 'float fade = 1.0 - smoothstep( uReliefFade.x, uReliefFade.y,', 'pUv = pomUv(']) {
        expect(f.indexOf(work), work).toBeGreaterThan(gate);
      }
      expect(f).not.toContain('uRelief > 0.0 && fade');
    }
  });

  test('wall moss follows the stone and its facing, with no additional detail samples', () => {
    for (const material of [M.wall, M.riding]) {
      const shader = compiled(material).fragmentShader;
      expect(shader).toContain('Nw.xz * 0.31');
      expect(shader).toContain('sampledDiffuseColor.g - 0.285');
      expect(shader).toContain('fringe = damp * side');
      expect(shader.match(/texture2D\( tDetail,/g)).toHaveLength(5);
    }
  });

  test('paving drains at gaps and moss, with two existing noise samples and a cheap sheen on lower presets', () => {
    const shader = compiled(M.floor).fragmentShader;
    expect(shader.match(/texture2D\( tDetail,/g)).toHaveLength(2);
    expect(shader).toContain('float clear = mask * (1.0 - m);');
    expect(shader).toContain('filmCoverage = smoothstep(0.475, 0.505, pool) * clear;');
    expect(shader).toContain('float puddle = smoothstep(0.425, 0.49, pool) * clear;');
    const low = shader.split('else if (uPolish < 0.5) {')[1].split('}')[0];
    expect(low).toContain('filmCoverage * uDaylight * uDim * probeSky');
    expect(low).not.toMatch(/reflectedCanyon|texture|texelFetch/);
  });

  test('only a nearby polished film looks up blocking edges and the existing wall paint', () => {
    const floor = compiled(M.floor);
    expect(floor.uniforms.tBlocking.value).toBe(lt.light.wallMask);
    expect(floor.uniforms.tFacingStone.value).toBe(M.wall.map);
    const src = floor.fragmentShader;
    const start = src.indexOf('vec3 reflectedCanyon(');
    const code = src.slice(start, src.indexOf('\n}', start));
    expect(code).toContain('for (int i = 0; i < 5; i++)');
    expect(code).toContain('texelFetch(tBlocking');
    expect(code).toContain('textureLod(tFacingStone');
    expect(code).not.toMatch(/texture2D\(|dFd[xy]\(|fwidth\(/);
    const polish = src.indexOf('if (uPolish > 0.5 && wetAmt > 0.12)');
    const trace = src.lastIndexOf('reflectedCanyon(');
    expect(polish).toBeGreaterThan(start);
    expect(trace).toBeGreaterThan(polish);
    expect(src.slice(polish, trace)).toContain('film > 0.01');
    const scene = canyonAware(new THREE.Group());
    for (const value of [LOW, { ...HIGH, detail: 'medium' as const }, HIGH, LOW]) {
      tell(scene, value);
      expect(floor.uniforms.uPolish.value).toBe(value === HIGH ? 1 : 0);
    }
    tell(scene, HIGH);
    for (const m of all().filter(m => m !== M.floor)) {
      const shader = compiled(m);
      expect(shader.fragmentShader).not.toContain('reflectedCanyon(');
      expect(shader.uniforms.tBlocking).toBeUndefined();
      expect(shader.uniforms.tFacingStone).toBeUndefined();
    }
  });

  test('the corridor preview reflects the fixture walls before the first live light update', () => {
    const { layout } = fixtureLayout();
    const mock = layoutTexture(layout);
    const mask = mock.light.grid.mask;
    expect(mask.some(bits => bits !== 0)).toBe(true);
    expect(mask.every((bits, c) => bits === (layout.cells[c * 4] & 15))).toBe(true);
    mock.dispose();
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

describe('fix round 1', () => {
  test('wet stone is damp, not hammered: the walls\' wet roughness is 0.5, and wetness flattens the normal as moss does (I1)', () => {
    for (const m of [M.wall, M.riding, M.piece(0x5a5550)]) {
      const f = compiled(m).fragmentShader;
      expect(f).toContain('roughnessFactor = mix( roughnessFactor, 0.50, wetAmt * 0.8 );');
      expect(f).toContain('roughnessFactor = mix( roughnessFactor, 0.92, mossAmt );');
    }
    expect(compiled(M.floor).fragmentShader).toContain('roughnessFactor = mix( roughnessFactor, 0.12, wetAmt * 0.8 );'); // the puddles keep their shine
    expect(compiled(M.floor).fragmentShader).toContain('mix( mossAmt * 0.45 + wetAmt * 0.4, 0.96, filmCoverage )');
    for (const m of [M.wall, M.rock]) {
      expect(compiled(m).fragmentShader).toContain('normal = normalize( mix( normal, nonPerturbedNormal, mossAmt * 0.45 + wetAmt * 0.4 ) );');
    }
  });

  test('Medium\'s relief costs less than High\'s: its step cap and halvings are uniforms, set per Detail distance, and the steps follow the fade (I2)', () => {
    const g = canyonAware(new THREE.Group()), text: string[] = [], keys: string[] = [];
    const at = (v: typeof HIGH) => {
      tell(g, v); text.push(compiled(M.wall).fragmentShader + compiled(M.floor).fragmentShader); keys.push(M.wall.customProgramCacheKey());
      return CANYON.uReliefSteps.value.toArray();
    };
    expect(at(LOW)).toEqual([0, 0, 0]);
    expect(at({ ...HIGH, detail: 'medium' })).toEqual([16, 4, 3]);
    expect(at(HIGH)).toEqual([40, 8, 6]);
    // No recompile: the same text and key at every level, the loops' bounds constant, no define per level.
    expect(new Set(text).size).toBe(1); expect(new Set(keys).size).toBe(1);
    const f = text[0];
    expect(f).toContain('uniform vec3 uReliefSteps;');
    expect(f).toContain('float n = max( 1.0, floor( mix( uReliefSteps.x, uReliefSteps.y, clamp( v.z, 0.0, 1.0 ) ) * fade + 0.5 ) ), layer = 1.0 / n;');
    expect(f).toContain('for ( int i = 0; i < 40; i ++ ) { if ( i >= steps || cur >= depth ) break;');
    expect(f).toContain('for ( int k = 0; k < 6; k ++ ) {\n    if ( k >= halvings ) break;');
    expect(f).toContain('int steps = int( n ), halvings = int( uReliefSteps.z );');
    expect(f).not.toMatch(/#define\s+\w*(STEP|HALV|RELIEF)/);
    expect(compiled(M.wall).uniforms.uReliefSteps).toBe(CANYON.uReliefSteps);
  });

  test('the mockup\'s logic is in the text, each piece pinned where it is used', () => {
    const wv = compiled(M.wall).vertexShader, wf = compiled(M.wall).fragmentShader, ff = compiled(M.floor).fragmentShader;
    const rf = compiled(M.rock).fragmentShader, lf = compiled(M.leaf).fragmentShader, rv = compiled(M.riding).vertexShader;
    // F-8: the plinth's pull, and the bit of the side the wall stands on (the cell's W wall when the face looks +x, ...).
    expect(wv).toContain('if ( layoutHas( red, bit * 16.0 ) > 0.5 ) transformed.z -= side * STONE_PLINTH_BACK;');
    expect(wv).toContain('float bit = abs( face.x ) > abs( face.z ) ? ( face.x > 0.0 ? LAYOUT_WALL_W : LAYOUT_WALL_E ) : ( face.z > 0.0 ? LAYOUT_WALL_N : LAYOUT_WALL_S );');
    expect(wv).toContain('float red = layoutRed( layoutGrid( bareM[ 3 ].xz + face.xz * ( LAYOUT_CELL * 0.25 ) ) );');
    // M2: a cap's or plinth's side and top take the course's middle.
    expect(wv).toContain('sUv.y = STONE_COURSE_MID + transformed.y - ( aPart < 1.5 ? uWallH - STONE_CAP_H * 0.5 : STONE_PLINTH_H * 0.5 );');
    expect(rv).toContain('sUv.y = STONE_COURSE_MID + transformed.y - ( aPart < 1.5 ? uWallH - STONE_CAP_H * 0.5 : STONE_PLINTH_H * 0.5 );');
    expect(wv).toContain('STONE_COURSE_MID + transformed.z * min( 1.0, STONE_COURSE_SPAN / w ) );');
    for (const f of [wf, ff, rf, lf]) {
      // The cell 0.1 m in front of the face, its zone, the zone's moss, and the Yard open.
      expect(f).toContain('vec4 sCell = mazeCell( vWPos.xz + normalize( vWNrm ).xz * 0.1 );');
      expect(f).toContain('float zone = floor( sCell.g * 255.0 + 0.5 );');
      expect(f).toContain('stoneOpen = zone < 0.5 ? 1.0 : 0.0;');
      expect(f).toContain('stoneMoss = uMossZone[ int( clamp( zone, 0.0, 6.0 ) ) ];');
      expect(f).toContain('skyVis = mix( skyVis, 1.0, stoneOpen );');
      // The sky's share of the light, and the mist, none of it in the Yard.
      expect(f).toContain('iblIrradiance *= skyVis;');
      expect(f).toContain('irradiance *= mix( 0.5, 1.0, skyVis );');
      expect(f).toContain('radiance *= mix( skyVis, 1.0, 0.15 );');
      expect(f).toContain('float share = 1.0 - exp( - max( uMist.x, 0.0 ) * ( 1.0 - stoneOpen ) * length( vWPos - cameraPosition ) * mean );');
    }
    for (const f of [wf, ff]) {
      expect(f).toContain('float fade = 1.0 - smoothstep( uReliefFade.x, uReliefFade.y, length( cameraPosition - vWPos ) );');
      expect(f).toContain('if ( fade > 0.01 ) pUv = pomUv( pUv, vec3( dot( Vw, normalize( vSTan ) ), dot( Vw, normalize( vSBit ) ), dot( Vw, normalize( vWNrm ) ) ), gUx, gUy, fade * uRelief );');
    }
    // F-19: stone is opaque once its joint mask is read; a card keeps its cut-out.
    for (const f of [wf, ff, rf]) expect(f).toContain('diffuseColor.a = 1.0; // the joint mask is read');
    expect(lf).not.toContain('diffuseColor.a = 1.0;');
  });

  test('the sun\'s shadow sees the plinth stand back: a depth material with the same pull, for Task 14 to give the walls', () => {
    const d = stoneDepthMaterial(lt), s = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.depth.vertexShader, fragmentShader: THREE.ShaderLib.depth.fragmentShader };
    d.onBeforeCompile(s as never, null as never);
    expect(d).toBeInstanceOf(THREE.MeshDepthMaterial);
    expect(d.customProgramCacheKey()).toBe('mz:depth');
    expect(s.uniforms.tLayout).toBe(lt.tLayout); expect(s.uniforms.uLayoutN).toBe(lt.uLayoutN);
    const pull = (v: string) => v.slice(v.indexOf('if ( aPart > 1.5 ) {'), v.indexOf('}', v.indexOf('transformed.z -= side * STONE_PLINTH_BACK;')) + 1);
    expect(pull(s.vertexShader)).toContain('transformed.z -= side * STONE_PLINTH_BACK;');
    expect(pull(s.vertexShader)).toBe(pull(compiled(M.wall).vertexShader)); // the one pull, word for word
    expect(s.vertexShader).toContain('attribute float aPart;');
    const broken = { ...s, vertexShader: THREE.ShaderLib.depth.vertexShader.replace('#include <begin_vertex>', '') };
    expect(() => d.onBeforeCompile(broken as never, null as never)).toThrow(/begin_vertex/);
  });

  test('a rock\'s stone is at the set\'s metres whatever the rock\'s size: its UVs taken to metres by its scale', () => {
    expect(M.rock.customProgramCacheKey()).toBe('mz:' + JSON.stringify({ tile: 1.5, scaled: ROCK_UV, weather: 'rubble' }));
    const v = compiled(M.rock).vertexShader;
    expect(v).toContain(`const float STONE_SCALED = ${ROCK_UV};`);
    expect(v).toContain('vec2 sUv = uv * pow( abs( determinant( mat3( stoneM ) ) ), 1.0 / 3.0 ) / STONE_SCALED;');
    expect(v).toContain('const float STONE_TILE = 1.5;');
    expect(v).not.toContain('vec2( vWPos.x, - vWPos.z )'); // not world-mapped: each face keeps its own box projection
    // ROCK_UV is rockGeo's own: every v is 0.45 of one of its vertex's coordinates (the face's box projection).
    for (const seed of [5, 18]) {
      const g = rockGeo(seed), p = g.getAttribute('position'), uv = g.getAttribute('uv');
      for (let i = 0; i < p.count; i++) {
        const w = uv.getY(i), off = Math.min(...[p.getX(i), p.getY(i), p.getZ(i)].map((c) => Math.abs(w - c * ROCK_UV)));
        expect(off).toBeLessThan(1e-6);
      }
    }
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
    const objs = [CANYON.uBounce.value, CANYON.uMist.value, CANYON.uMistColor.value, CANYON.uSheetColor.value, CANYON.uReliefFade.value, CANYON.uMossZone.value, CANYON.uFarRelief.value];
    tellSky(g, skyAt({ day: 1, phase: 'dusk', t: 10 })); tell(g, LOW); tellSky(g, skyAt({ day: 1, phase: 'day', t: 300 })); tell(g, HIGH);
    expect([CANYON.uBounce.value, CANYON.uMist.value, CANYON.uMistColor.value, CANYON.uSheetColor.value, CANYON.uReliefFade.value, CANYON.uMossZone.value, CANYON.uFarRelief.value]).toEqual(objs);
    for (let i = 0; i < objs.length; i++) expect([CANYON.uBounce.value, CANYON.uMist.value, CANYON.uMistColor.value, CANYON.uSheetColor.value, CANYON.uReliefFade.value, CANYON.uMossZone.value, CANYON.uFarRelief.value][i]).toBe(objs[i]);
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
    // The Yard's moss is today's colour, held once, here: maze.ts kept a copy it never read, so no second copy can drift.
    expect(YARD_MOSS).toBe(0x4f6340);
    expect(readFileSync('src/render/maze.ts', 'utf8')).not.toMatch(/\bYARD_MOSS\b/);
  });
});

describe('part 7: the far relief', () => {
  /** Today's moss and water flatten: the far relief goes in before it, so moss and wet stone flatten it too. */
  const FLATTEN = 'normal = normalize( mix( normal, nonPerturbedNormal, mossAmt * 0.45 + wetAmt * 0.4 ) );';

  test('Detail distance sets the far relief by uniform alone, Low included', () => {
    const g = canyonAware(new THREE.Group()), text: string[] = [], keys: string[] = [];
    const at = (v: typeof HIGH) => {
      tell(g, v); text.push(compiled(M.wall).fragmentShader); keys.push(M.wall.customProgramCacheKey());
      return CANYON.uFarRelief.value.toArray();
    };
    const { gain, ref } = FAR_RELIEF;
    expect(at(LOW)).toEqual([gain, 3, 8, ref]); // Low has no parallax: the far relief is its only relief, from 3 m
    expect(at({ ...HIGH, detail: 'medium' })).toEqual([gain, 5, 10, ref]);
    expect(at(HIGH)).toEqual([gain, 7, 14, ref]);
    // Low to High in play compiles nothing: the same text and key at every level.
    expect(new Set(text).size).toBe(1); expect(new Set(keys).size).toBe(1);
    expect(compiled(M.wall).uniforms.uFarRelief).toBe(CANYON.uFarRelief);
  });

  test('Low draws no block tone and no cracks, for its frame time: uFarDetail is a uniform, 0 on Low and 1 on Medium and High', () => {
    const g = canyonAware(new THREE.Group()), text: string[] = [], keys: string[] = [];
    const at = (v: typeof HIGH) => {
      tell(g, v); text.push(compiled(M.wall).fragmentShader); keys.push(M.wall.customProgramCacheKey());
      return CANYON.uFarDetail.value;
    };
    expect(at(LOW)).toBe(0);
    expect(at({ ...HIGH, detail: 'medium' })).toBe(1);
    expect(at(HIGH)).toBe(1);
    expect(at(LOW)).toBe(0);
    // one program: the same text and key at every level, so nothing compiles when Detail changes
    expect(new Set(text).size).toBe(1); expect(new Set(keys).size).toBe(1);
    // the uniform is the canyon's own, held by reference, on every wall kind, and declared wherever it is read
    for (const m of [M.wall, M.riding, M.piece(0x5a5550), M.staticWall(SECTORS[2].wallColor), M.piece(0x7a6248, 0, 1, false)]) {
      expect(compiled(m).uniforms.uFarDetail, m.customProgramCacheKey()).toBe(CANYON.uFarDetail);
      const f = compiled(m).fragmentShader;
      expect(f.match(/uniform float uFarDetail;/g), m.customProgramCacheKey()).toHaveLength(1);
      expect(f.indexOf('uniform float uFarDetail;')).toBeLessThan(f.indexOf('uFarDetail > 0.5'));
      expect(f).toContain('if ( uFarDetail > 0.5 ) { // far tone');
    }
    // the block tone is one uniform branch (its texture read is in uniform control flow); the cracks a gated ternary
    const f = compiled(M.wall).fragmentShader;
    expect(f).toContain('if ( uFarDetail > 0.5 ) { // far tone');
    expect(f).toContain('float crack = uFarDetail > 0.5 ? stoneCrack( vWPos, Nw, crackFw, crackHalo ) : 0.0;');
    expect(f.match(/stoneCrack\( vWPos/g)).toHaveLength(1);
    // the halo stays 0 when the cracks are skipped, so the crack moss line adds nothing
    expect(f).toContain('float crackHalo = 0.0;');
    // no kind that has no tone or crack mentions it
    for (const m of [M.floor, M.rock, M.stones, M.tuft, M.leaf, M.plant]) expect(compiled(m).fragmentShader, m.customProgramCacheKey()).not.toContain('uFarDetail');
  });

  test('the far relief takes no sample of its own, on the wall kinds only', () => {
    for (const m of [M.wall, M.riding, M.piece(0x5a5550), M.staticWall(SECTORS[2].wallColor)]) {
      const f = compiled(m).fragmentShader;
      expect(f).toContain('stoneKeepNm( textureGrad( normalMap, pUv, gUx, gUy ) )');
      // Both of normal_fragment_maps' #ifdef branches (object space, tangent space) are swapped; one is compiled, so one read
      // runs. Every read of the normal map at pUv keeps its texel, and three's own read is gone (W1).
      expect(f.match(/normalMap, pUv/g)).toHaveLength(2);
      expect(f.match(/stoneKeepNm\( textureGrad\( normalMap, pUv, gUx, gUy \) \)/g)).toHaveLength(2);
      expect(f).not.toContain('texture2D( normalMap, vNormalMapUv )');
      expect(f).toContain('dFdx( stoneNm.a )'); expect(f).toContain('dFdy( stoneNm.a )');
      expect(f).toContain('smoothstep( uFarRelief.y, uFarRelief.z,');
      // Its derivatives run in uniform control flow (no if), and moss and water flatten it after.
      const from = f.indexOf('// far relief (part 7)'), to = f.indexOf(FLATTEN);
      expect(from).toBeGreaterThan(0);
      const block = f.slice(from, to);
      expect(block.length).toBeGreaterThan(0);
      expect(block).not.toMatch(/\bif\s*\(/);
    }
    for (const m of [M.floor, M.rock, M.stones, M.tuft, M.leaf, M.plant]) {
      const f = compiled(m).fragmentShader;
      expect(f, m.customProgramCacheKey()).not.toContain('stoneNm'); expect(f, m.customProgramCacheKey()).not.toContain('uFarRelief');
    }
  });

  test('the far normal never goes NaN: an exactly edge-on pixel, or no far relief there, keeps the normal', () => {
    const GUARD = 'return k * abs( det ) > 0.0 ? normalize( abs( det ) * n - k * sign( det ) * ( hx * r1 + hy * r2 ) ) : n;';
    for (const m of [M.wall, M.riding, M.piece(0x5a5550), M.staticWall(SECTORS[2].wallColor)]) {
      const f = compiled(m).fragmentShader, at = f.indexOf('vec3 stoneFarNormal(');
      expect(at).toBeGreaterThan(0);
      const body = f.slice(at, f.indexOf('\n}', at));
      expect(body).toContain(GUARD);
      expect(body.match(/\breturn\b/g)).toHaveLength(1);
    }
    // The return line ported (GLSL's normalize divides by the length, so 0 gives NaN): edge-on, det is 0.
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const unit = (v: THREE.Vector3) => v.clone().divideScalar(v.length());
    const bend = (n: THREE.Vector3, sx: THREE.Vector3, sy: THREE.Vector3, hx: number, hy: number, k: number, guard: boolean) => {
      const r1 = V(0, 0, 0).crossVectors(sy, n), r2 = V(0, 0, 0).crossVectors(n, sx), det = sx.dot(r1);
      const b = n.clone().multiplyScalar(Math.abs(det)).sub(r1.clone().multiplyScalar(hx).add(r2.clone().multiplyScalar(hy)).multiplyScalar(k * Math.sign(det)));
      return !guard || k * Math.abs(det) > 0 ? unit(b) : n;
    };
    const n = V(0, 0, 1), edgeOn = [n, V(1, 0, 0), V(0, 0, 1)] as const; // the screen's y step runs along the normal: det 0
    expect(V(0, 0, 0).crossVectors(edgeOn[2], n).dot(edgeOn[1])).toBe(0);
    expect(Number.isNaN(bend(...edgeOn, 0.02, 0.01, 1.6, false).x)).toBe(true); // what it was
    expect(bend(...edgeOn, 0.02, 0.01, 1.6, true).toArray()).toEqual([0, 0, 1]);
    expect(bend(n, V(1, 0, 0), V(0, 1, 0), 0.02, 0.01, 0, true)).toBe(n); // no far relief here: the normal as it came
    const bent = bend(n, V(1, 0, 0), V(0, 1, 0), 0.02, 0.01, 1.6, true); // face on, with relief: bent, and a unit
    expect(bent.length()).toBeCloseTo(1, 9); expect(bent.z).toBeLessThan(1); expect(bent.x).toBeLessThan(0);
  });
});

describe('part 7: the far tone', () => {
  test('repairs follow courses and rain starts at an actual joint of the cap, without painting on signs', () => {
    const f = compiled(M.wall).fragmentShader;
    const cap = WALL_GRID.rows.find((_, i) => WALL_GRID.ys[i] < WALL_COURSE.lo && WALL_GRID.ys[i + 1] > WALL_COURSE.hi)!;
    expect(f).toContain(`float capX = pUv.x * WALL_M + ${cap.off};`);
    expect(f).toContain('float repair =');
    expect(f).toContain('float bleached =');
    expect(f).toContain('float footing =');
    expect(f).toContain('runoff *');
    expect(f).toContain('float mossPocket =');
    for (const mat of [M.floor, M.rock, M.riding, M.piece(0x5a5550)]) {
      expect(compiled(mat).fragmentShader).not.toContain('float capX =');
    }
  });
  const wallFs = (): string => compiled(M.wall).fragmentShader;
  const toneOf = (f: string): string => f.slice(f.indexOf('// far tone (part 7)'), f.indexOf('// far tone end'));
  const block = () => ({ dx0: 0, dx1: 0, dy0: 0, dy1: 0, ids: [0, 0, 0] as readonly number[], r: 0, j: 0 });
  /** The wall's GLSL numbers wallBlock reads, and wallBlock ported line for line from it: [course, block, copy along (slid), copy up]. */
  const wallGlsl = () => {
    const f = wallFs();
    const num = (name: string): number => Number(f.match(new RegExp(`const (?:float|int) ${name} = ([-0-9.e]+);`))![1]);
    const arr = (name: string): number[] => {
      const m = f.match(new RegExp(`const float ${name}\\[ (\\d+) \\] = float\\[ \\1 \\]\\( ([^)]*) \\);`))!;
      const v = m[2].split(',').map(Number);
      expect(v).toHaveLength(Number(m[1]));
      return v;
    };
    const WM = num('WALL_M'), K = num('WALL_K'), YS = arr('WALL_YS'), OFF = arr('WALL_OFF'), XS = arr('WALL_XS');
    const port = (u: number, v: number): [number, number, number, number] => {
      const cy = Math.floor(v), my = (v - cy) * WM;
      let r = 0; for (let i = 1; i < YS.length - 1; i++) if (my >= YS[i]) r = i;
      const s = u * WM + OFF[r], cx = Math.floor(s / WM), xx = s - cx * WM;
      let j = 0; for (let i = 1; i < K - 1; i++) if (xx >= XS[r * K + i]) j = i;
      return [r, j, cx, cy];
    };
    return { WM, K, YS, OFF, XS, port };
  };
  /** A course's middle, in copies up the map, for course `r`. */
  const courseMid = (YS: readonly number[], WM: number, r: number): number => (YS[r] + YS[r + 1]) / 2 / WM;

  test('wallBlock, ported line for line from its GLSL, finds the block the wall painter laid', () => {
    const f = wallFs(), at = f.indexOf('vec4 wallBlock( vec2 t ) {');
    expect(at).toBeGreaterThan(0);
    const body = f.slice(at, f.indexOf('\n}\n', at) + 3);
    expect(createHash('sha1').update(body).digest('hex').slice(0, 12), 'wallBlock changed: port it again').toBe(WALL_BLOCK_SHA);
    const { WM, K, YS, OFF, XS, port } = wallGlsl();
    expect(WM).toBe(4); expect(YS).toHaveLength(8); expect(OFF).toHaveLength(7); expect(XS).toHaveLength(7 * K);
    expect(K).toBe(Math.max(...WALL_GRID.rows.map((r) => r.xs.length)));
    // the slides are WALL_GRID's own (one source): the GLSL and the painter cannot drift
    expect(OFF).toEqual(WALL_GRID.rows.map((r) => r.off));
    // a slot past a course's last block holds 10000, and so does the course's own end bound
    WALL_GRID.rows.forEach((row, r) => { for (let i = row.xs.length - 1; i < K; i++) expect(XS[r * K + i]).toBe(10000); });
    let seed = 5;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const c = block();
    const rows = new Set<number>(), blocks = new Set<number>();
    for (let i = 0; i < 20000; i++) {
      const u = -40 + 80 * rand(), v = -40 + 80 * rand(), [r, j, cx, cy] = port(u, v), X = (u - Math.floor(u)) * 4;
      WALL_GRID(X, (v - Math.floor(v)) * 4, c);
      expect([c.r, c.j]).toEqual([r, j]);
      // The painter lays X from the block at ( X + off ) mod M: the copy along is the map's, and one more where that wrapped.
      expect([cx, cy]).toEqual([Math.floor(u) + (X + OFF[r] >= WM ? 1 : 0), Math.floor(v)]);
      rows.add(r); blocks.add(r * K + j);
    }
    expect(rows.size).toBe(7);
    expect(blocks.size).toBe(WALL_GRID.rows.reduce((n, row) => n + row.xs.length - 1, 0)); // every block is found
  });

  test('a block that crosses the map\'s copy edge keeps one id, in every course: its course\'s slid frame keys it', () => {
    const { WM, YS, port } = wallGlsl(), c = block(), e = 1e-4;
    for (let r = 0; r < 7; r++) {
      const mid = courseMid(YS, WM, r);
      // The painter's own block either side of the edge is one block (no joint within 0.4 mm of the edge) ...
      WALL_GRID(WM * (1 - e), mid * WM, c);
      const before = [c.r, c.j];
      WALL_GRID(WM * e, mid * WM, c);
      expect([c.r, c.j], `course ${r}`).toEqual(before);
      for (const k of [-13, -5, -2, -1, 0, 1, 2, 3, 7, 20]) for (const cy of [-4, 0, 3]) {
        const lo = port(k - e, cy + mid), hi = port(k + e, cy + mid);
        // ... and it has one id, where the map's copy (floor( u ), the old key) gave it two: a seam down the block's middle.
        expect(lo, `course ${r}, u ${k}`).toEqual(hi);
        expect(lo[0]).toBe(r); expect(lo[3]).toBe(cy);
        expect(Math.floor(k - e)).not.toBe(Math.floor(k + e));
      }
    }
  });

  test('along every course a block\'s id changes at a painted joint and nowhere else', () => {
    const { WM, YS, port } = wallGlsl(), c = block(), step = 1 / 2048; // in copies: 2 mm
    let changes = 0;
    for (let r = 0; r < 7; r++) for (const cy of [-2, 1]) {
      const mid = courseMid(YS, WM, r), v = cy + mid;
      WALL_GRID(0, mid * WM, c); // u = -3: the map's copy starts
      let prev = port(-3, v).join(), prevJ = c.j;
      for (let i = 1; i <= 6 * 2048; i++) {
        const u = -3 + i * step, id = port(u, v).join();
        WALL_GRID((u - Math.floor(u)) * WM, mid * WM, c);
        // the painter's block changed between the two samples exactly when the id did
        expect(id !== prev, `course ${r}, u ${u}`).toBe(c.j !== prevJ);
        if (id !== prev) { expect(c.dx0, `course ${r}, u ${u}`).toBeLessThan(step * WM + 1e-9); changes++; }
        prev = id; prevJ = c.j;
      }
    }
    expect(changes).toBeGreaterThan(14 * 6 * 2); // at least the blocks' two a copy, in each course and copy walked
  });

  test('a course\'s darker run ends at a joint: it counts its own blocks\' slid copies, FAR.courseRun metres of them', () => {
    for (const m of [M.wall, M.riding, M.piece(0x5a5550)]) {
      const tone = toneOf(compiled(m).fragmentShader);
      expect(tone).toContain('float hC = stoneHash( vec4( blk.w, blk.x, floor( blk.z / ( FAR_COURSE_RUN / WALL_M ) ), plane + 0.5 ) );');
      expect(tone).not.toMatch(/\balong\b/); // not the world's metres, which end a run mid-block
    }
    const { WM, YS, OFF, port } = wallGlsl(), c = block(), per = FAR.courseRun / WM, step = 1 / 2048;
    expect(Number.isInteger(per)).toBe(true); // a run is a whole number of copies: 12 m is 3
    for (let r = 0; r < 7; r++) {
      const mid = courseMid(YS, WM, r), run = (u: number): number => Math.floor(port(u, mid)[2] / per);
      const ends: number[] = [];
      let prev = run(-10);
      for (let i = 1; i <= 20 * 2048; i++) {
        const u = -10 + i * step, now = run(u);
        if (now === prev) continue;
        // the run changes where a block begins: the painter's block here starts within this step
        WALL_GRID((u - Math.floor(u)) * WM, mid * WM, c);
        expect(c.dx0, `course ${r}, u ${u}`).toBeLessThan(step * WM + 1e-9);
        ends.push(u); prev = now;
      }
      // every run is FAR.courseRun metres long, and its ends sit at the course's slid joint, u M + off = 12 k
      expect(ends.length, `course ${r}`).toBeGreaterThanOrEqual(6);
      for (let i = 1; i < ends.length; i++) expect(ends[i] - ends[i - 1]).toBeCloseTo(per, 2);
      for (const u of ends) {
        const at = (u * WM + OFF[r]) / FAR.courseRun;
        expect(at - Math.floor(at), `course ${r}, u ${u}`).toBeLessThan(step * WM / FAR.courseRun + 1e-9);
      }
    }
  });

  test('the far tone rides on the stone\'s own UV and place, on the wall kinds only (M3)', () => {
    for (const m of [M.wall, M.riding, M.piece(0x5a5550)]) {
      const f = compiled(m).fragmentShader, a = f.indexOf('// far tone (part 7)'), b = f.indexOf('// far tone end');
      expect(a).toBeGreaterThan(0); expect(b).toBeGreaterThan(a);
      const tone = f.slice(a, b);
      // The block is found at the albedo's UV, the parallax's pUv, so a joint's sunken side keeps its own block's tone.
      // pUv is the map's UV, written only by the parallax (whose view ray reads the camera's direction, as the albedo's
      // does), so on a riding kind it rides with the wall's own UVs (M3).
      expect(tone).toContain('vec4 blk = wallBlock( pUv );');
      expect(tone).not.toContain('vMapUv');
      expect(f).toContain('textureGrad( map, pUv, gUx, gUy )');
      expect(f.match(/\bpUv\s*=(?!=)[^;]*;/g)).toEqual([
        'pUv = vMapUv;', 'pUv = vec2( 0.0 );',
        'pUv = pomUv( pUv, vec3( dot( Vw, normalize( vSTan ) ), dot( Vw, normalize( vSBit ) ), dot( Vw, normalize( vWNrm ) ) ), gUx, gUy, fade * uRelief );',
      ]);
      expect(f.indexOf('vec2 pUv = vMapUv;')).toBeLessThan(a);
      expect(tone).toContain('texture2D( tDetail, q / FAR_PATCH');
      expect(tone).not.toContain('vWPos');
      // a fixed wall's two sides part by their plane; a riding piece's both round to 0, and the comment says so
      expect(tone).toContain('float plane = floor( dot( STONE_P, Nw ) + 0.5 ); // parts a fixed wall\'s two sides; a riding piece\'s');
      // the wall's stone keeps its one patch read: today's three reads of tDetail and the streak's two, plus the tone's one
      expect(f.match(/texture2D\( tDetail,/g)!.length).toBe(
        compiled(M.stones).fragmentShader.match(/texture2D\( tDetail,/g)!.length + 1);
    }
    for (const m of [M.floor, M.rock, M.stones]) expect(compiled(m).fragmentShader).not.toContain('wallBlock(');
    const plane = (d: number): number => Math.floor(d + 0.5), half = CONFIG.WALL_T / 2;
    expect(plane(half)).toBe(0); // a riding piece's sides: each half a wall out along its own normal, so both 0
    for (let k = -12; k <= 12; k++) { // a fixed wall stands on a cell's edge, k CELL + CELL / 2, its sides half a wall either way
      const c = k * CONFIG.CELL + CONFIG.CELL / 2;
      expect(plane(c + half), `wall at ${c}`).not.toBe(plane(-(c - half)));
    }
  });

  test('the far numbers in the GLSL are FAR\'s', () => {
    const f = wallFs(), glf = (v: number): string => (Number.isInteger(v) ? `${v}.0` : String(v));
    const list = (v: readonly number[]): string => v.map(glf).join(', ');
    const floats: [string, keyof typeof FAR][] = [
      ['BLOCK', 'block'], ['COURSE', 'course'], ['COURSE_SHARE', 'courseShare'], ['COURSE_RUN', 'courseRun'],
      ['SWAP_SHARE', 'swapShare'], ['PATCH', 'patch'], ['PALE', 'pale'], ['DARK', 'dark'],
      ['NEAR', 'near'], ['FULL', 'full'], ['STREAK_LONG', 'streakLong'], ['STREAK_MORE', 'streakMore'], ['STREAK_DARK', 'streakDark'],
      ['GRIME', 'grime'], ['DAMP', 'damp'], ['MOSS', 'moss'],
      ['CRACK_X', 'crackX'], ['CRACK_SLANT', 'crackSlant'], ['CRACK_WANDER', 'crackWander'], ['CRACK_STEP', 'crackStep'], ['CRACK_W', 'crackW'],
      ['CRACK_HALO', 'crackHalo'], ['CRACK_DARK', 'crackDark'], ['CRACK_STAIN', 'crackStain'], ['CRACK_MOSS', 'crackMoss'],
    ];
    for (const [k, key] of floats) expect(f, k).toContain(`const float FAR_${k} = ${glf(FAR[key] as number)};`);
    // Each form by name (W4): the swapped stone's tone a vec3, the cracks' count a loop's bound (int), their shares an array,
    // their tops' and lengths' ranges vec2s.
    expect(f).toContain(`const vec3 FAR_SWAP_TONE = vec3( ${list(FAR.swapTone)} );`);
    expect(f).toContain(`const int FAR_CRACKS = ${FAR.cracks};`);
    expect(f).toContain(`const float FAR_CRACK_SHARE[ ${FAR.cracks} ] = float[ ${FAR.cracks} ]( ${list(FAR.crackShare)} );`);
    expect(f).toContain(`const vec2 FAR_CRACK_TOP = vec2( ${list(FAR.crackTop)} );`);
    expect(f).toContain(`const vec2 FAR_CRACK_LEN = vec2( ${list(FAR.crackLen)} );`);
    // every key is named above, once
    const named = [...floats.map(([, key]) => key), 'swapTone', 'cracks', 'crackShare', 'crackTop', 'crackLen'];
    expect([...named].sort()).toEqual(Object.keys(FAR).sort());
    expect(FAR.crackShare).toHaveLength(FAR.cracks);
    expect(FAR).toEqual({
      block: 0.14, course: 0.1, courseShare: 0.15, courseRun: 12, swapShare: 0.05, swapTone: [1.14, 1.08, 0.97], patch: 37, pale: 0.12, dark: 0.1,
      near: 12, full: 45, streakLong: 0.6, streakMore: 0.08, streakDark: 0.15, grime: 0.1, damp: 0.1, moss: 0.45,
      cracks: 3, crackShare: [0.75, 0.45, 0.2], crackTop: [10, 29], crackLen: [5, 15], crackX: 1.2, crackSlant: 0.12, crackWander: 0.18,
      crackStep: 1.4, crackW: 0.012, crackHalo: 0.12, crackDark: 0.75, crackStain: 0.25, crackMoss: 0.6,
    });
    expect(Object.isFrozen(FAR)).toBe(true);
    for (const v of Object.values(FAR)) if (typeof v !== 'number') expect(Object.isFrozen(v)).toBe(true);
    // the stones (weathered as a wall, no far detail) declare them too, so the one stoneFar line compiles in every wall kind
    expect(compiled(M.stones).fragmentShader).toContain(`const float FAR_NEAR = ${glf(FAR.near)};`);
  });

  test('stoneHash has no sine, and the stones keep today\'s weathering text', () => {
    const f = wallFs(), at = f.indexOf('float stoneHash( vec4 p ) {'), body = f.slice(at, f.indexOf('\n}\n', at) + 3);
    expect(at).toBeGreaterThan(0);
    expect(body).not.toMatch(/\bsin\b|\bcos\b/);
    expect(body).toContain('fract( p * vec4( 0.1031, 0.1030, 0.0973, 0.1099 ) )');
    // the wall kinds' pars sit in order: the globals, the hash, the block finder
    expect(f.indexOf('vec3 stoneMoss = vec3( 0.0 );')).toBeLessThan(at);
    expect(at).toBeLessThan(f.indexOf('vec4 wallBlock( vec2 t ) {'));
    for (const m of [M.floor, M.rock, M.stones]) expect(compiled(m).fragmentShader).not.toContain('stoneHash');
  });
});

describe('part 7: the weathering from afar, and the cracks', () => {
  /** A kind's weathering: its text from the stone's tint to the Yard's sky. */
  const weathering = (f: string): string => {
    const a = f.indexOf('vec3 stoneTintC = diffuse;'), b = f.indexOf('skyVis = mix( skyVis, 1.0, stoneOpen );');
    expect(a).toBeGreaterThan(0); expect(b).toBeGreaterThan(a);
    return f.slice(a, b);
  };
  /** Today's streak, grime and damp lines, which the wall kinds make bolder from afar and on the Yard. */
  const TODAY = [
    'float sLen = mix( 5.0, 40.0, sCol * sCol );',
    'float streak = smoothstep( 0.5, 0.72, sN ) * exp( - max( uWallH - y, 0.0 ) / sLen ) * side;',
    'col *= 1.0 - 0.5 * streak;',
    'col *= 1.0 - 0.32 * smoothstep( uWallH - 2.8, uWallH - 0.25, y ) * side;',
    'col *= mix( 1.0, 0.52, damp );',
  ];
  const BOLDER = [
    'float sLen = mix( 5.0, 40.0, sCol * sCol ) * ( 1.0 + FAR_STREAK_LONG * stoneOpen );',
    'float more = FAR_STREAK_MORE * max( stoneOpen, stoneFar );',
    'float streak = smoothstep( 0.5 - more, 0.72 - more, sN ) * exp( - max( uWallH - y, 0.0 ) / sLen ) * side;',
    'col *= 1.0 - ( 0.5 + FAR_STREAK_DARK * stoneFar ) * streak;',
    'col *= 1.0 - ( 0.32 + FAR_GRIME * stoneFar ) * smoothstep( uWallH - 2.8, uWallH - 0.25, y ) * side;',
    'col *= mix( 1.0, 0.52 - FAR_DAMP * stoneFar, damp );',
    'm += FAR_MOSS * stoneFar * ( 1.0 - smoothstep( 0.2, 1.2 + 1.5 * dB.g, y ) ) * smoothstep( 0.35, 0.6, dB.g );',
  ];
  const STONE_FAR = 'stoneFar = smoothstep( FAR_NEAR, FAR_FULL, length( vWPos - cameraPosition ) );';
  const CLAMP = 'm = clamp( m, 0.0, 1.0 );';
  const CRACK_FW = 'float crackFw = max( fwidth( abs( Nw.z ) > abs( Nw.x ) ? vWPos.x : vWPos.z ), 1e-4 );';
  /** stoneCrack's lines for a crack's place and its halo, as the JS port below follows them. */
  const CRACK_SLANT = 'float slant = FAR_CRACK_SLANT * ( 2.0 * fract( h * 97.0 ) - 1.0 );';
  const CRACK_ROOM = 'float run = slant * len, room = 0.5 * LAYOUT_CELL - FAR_CRACK_WANDER - FAR_CRACK_HALO;';
  const CRACK_X0 = 'float x0 = clamp( FAR_CRACK_X * ( 2.0 * fract( h * 89.0 ) - 1.0 ), - room - min( run, 0.0 ), room - max( run, 0.0 ) );';
  const CRACK_PATH = 'float path = x0 + slant * ( top - P.y ) + FAR_CRACK_WANDER * ( 2.0 * stoneCrackNoise( P.y / FAR_CRACK_STEP + 37.0 * h ) - 1.0 );';
  const CRACK_TAPER = 'float taper = sin( PI * s ), w = FAR_CRACK_W * taper, hw = FAR_CRACK_HALO * ( 0.4 + 0.6 * taper ), d = abs( a - path );';
  const CRACK_CORE = 'core = max( core, ( 1.0 - smoothstep( 0.0, max( w, fw ), d ) ) * min( 1.0, w / fw ) );';
  const CRACK_ENDS = 'float ends = smoothstep( 0.0, 0.08, s ) * ( 1.0 - smoothstep( 0.92, 1.0, s ) );';
  const CRACK_HALO = 'halo = max( halo, ( 1.0 - smoothstep( 0.0, max( hw, fw ), d ) ) * min( 1.0, hw / fw ) * ends );';

  test('near and off the Yard the weathering is today\'s: each bolder term is nothing at stoneFar 0 and stoneOpen 0', () => {
    for (const m of [M.wall, M.riding, M.piece(0x5a5550), M.staticWall(SECTORS[2].wallColor)]) {
      const f = compiled(m).fragmentShader, w = weathering(f);
      expect(f).toContain(STONE_FAR);
      expect(f.indexOf(STONE_FAR)).toBeLessThan(f.indexOf('vec3 stoneTintC = diffuse;')); // set before the weathering reads it
      for (const line of BOLDER) expect(w, line).toContain(line);
      for (const line of TODAY) expect(w, line).not.toContain(line);
      // `more` just before the streak; the far moss after today's three moss lines, before the clamp
      expect(w).toContain(`${BOLDER[1]}\n  ${BOLDER[2]}`);
      expect(w.indexOf('m += max( up, 0.0 ) * smoothstep( 0.45, 0.72, dB.g ) * 0.85;')).toBeLessThan(w.indexOf(BOLDER[6]));
      expect(w.indexOf(BOLDER[6])).toBeLessThan(w.indexOf(CLAMP));
      // Each bolder term is a FAR number times stoneFar, stoneOpen or the larger: at 0 and 0 it is nothing, so today's
      // number is left (look C).
      const terms = w.match(/FAR_(?:STREAK_LONG|STREAK_MORE|STREAK_DARK|GRIME|DAMP|MOSS)\b[^;]*/g)!;
      expect(terms).toHaveLength(6);
      for (const t of terms) expect(t, t).toMatch(/^FAR_[A-Z_]+ \* (stoneFar|stoneOpen|max\( stoneOpen, stoneFar \))/);
      expect(w.match(/\bmore\b/g)).toHaveLength(3); // made once, read only by the streak's two edges
      // A moving wall carries its stone (M3): its weathering reads no world place; the camera's distance comes in by stoneFar.
      if (m === M.riding) expect(w).not.toContain('vWPos');
    }
    // The near-detail stones keep today's look (W2): today's lines word for word, and no bolder term in their weathering.
    const s = weathering(compiled(M.stones).fragmentShader);
    for (const line of TODAY) expect(s, line).toContain(line);
    expect(s).not.toContain('FAR_STREAK_MORE'); expect(s).not.toContain('FAR_MOSS');
    expect(s).not.toMatch(/FAR_|stoneFar|crack/);
    // stoneFar 0 nearer than FAR.near; every stone kind has it and the front cell, as globals
    expect(FAR.near).toBeGreaterThan(0); expect(FAR.full).toBeGreaterThan(FAR.near);
    for (const m of all()) {
      const f = compiled(m).fragmentShader;
      expect(f, m.customProgramCacheKey()).toContain('float stoneFar = 0.0;\nvec4 stoneCell = vec4( 0.0 );');
    }
    for (const m of [M.floor, M.rock, M.tuft, M.leaf, M.plant]) expect(compiled(m).fragmentShader).not.toContain(STONE_FAR);
  });

  test('cracks are placed by the layout\'s seed on walls that never move; none on a bare face, a top, or a wall that moves (M3)', () => {
    const f = compiled(M.wall).fragmentShader;
    for (const pin of ['float stoneCrack(', 'stoneCell = sCell;', 'floor( stoneCell.b * 255.0 + 0.5 )', 'float bare = layoutHas( floor( stoneCell.r * 255.0 + 0.5 ), bit * 16.0 );']) {
      expect(f, pin).toContain(pin);
    }
    // the front cell is sCell's, kept inside its block
    const cellAt = f.indexOf('vec4 sCell = mazeCell(');
    expect(f.indexOf('stoneCell = sCell;')).toBeGreaterThan(cellAt);
    expect(f.indexOf('stoneCell = sCell;')).toBeLessThan(f.indexOf('}', cellAt));
    // The pixel's width along the face is taken at the top of the weathering's block, in uniform control flow: inside main
    // and the block alone, before any branch, and before the first crack is drawn.
    expect(f).toContain(CRACK_FW);
    const fwAt = f.indexOf(CRACK_FW), blockAt = f.indexOf('{\n  float y = STONE_P.y;');
    expect(fwAt).toBeLessThan(f.indexOf('stoneCrack( vWPos'));
    expect(fwAt).toBeLessThan(f.indexOf('uFarDetail > 0.5')); // before the far tone's branch too
    expect(blockAt).toBeGreaterThan(0);
    expect(f.slice(blockAt + 1, fwAt)).not.toMatch(/\bif\b|\bfor\b|\bwhile\b|[{}]/);
    const fromMain = f.slice(f.indexOf('void main() {'), fwAt);
    expect(fromMain.split('{').length - fromMain.split('}').length).toBe(2);
    // right after the far tone, the crack darkens the stone and its halo stains it; its moss before the clamp
    expect(f).toContain('} // far tone end\n  float crackHalo = 0.0; float crack = uFarDetail > 0.5 ? stoneCrack( vWPos, Nw, crackFw, crackHalo ) : 0.0;\n  col *= 1.0 - FAR_CRACK_DARK * crack;\n  col *= 1.0 - FAR_CRACK_STAIN * crackHalo;');
    expect(f).toContain(`m += FAR_CRACK_MOSS * crackHalo * smoothstep( 0.3, 0.6, dB.g + 0.25 );\n  ${CLAMP}`);
    expect(f.indexOf('m += FAR_CRACK_MOSS * crackHalo')).toBeLessThan(f.indexOf(CLAMP));
    // stoneCrack reads no texture and takes no derivative; it comes after the layout's GLSL and the far tone's helpers (W3)
    const at = f.indexOf('float stoneCrack('), body = f.slice(at, f.indexOf('\n}\n', at) + 3);
    expect(body).not.toMatch(/texture|dFd[xy]|fwidth/);
    expect(f.indexOf('vec4 stoneCell = vec4( 0.0 );')).toBeLessThan(f.indexOf('float stoneHash( vec4 p ) {'));
    expect(f.indexOf('float stoneHash( vec4 p ) {')).toBeLessThan(f.indexOf('vec4 wallBlock( vec2 t ) {'));
    expect(f.indexOf('vec4 wallBlock( vec2 t ) {')).toBeLessThan(at);
    expect(f.indexOf('float layoutHas(')).toBeLessThan(at);
    // the face: along x when it looks along z; its front cell as sCell's; the side its wall stands on as the plinth's pull
    expect(body).toContain('bool alongX = abs( N.z ) > abs( N.x );');
    expect(body).toContain('vec2 g = layoutGrid( P.xz + N.xz * 0.1 );');
    expect(body).toContain('float bit = alongX ? ( N.z > 0.0 ? LAYOUT_WALL_N : LAYOUT_WALL_S ) : ( N.x > 0.0 ? LAYOUT_WALL_W : LAYOUT_WALL_E );');
    // none on a face the layout keeps bare, or on a top
    expect(body).toContain('if ( bare > 0.5 || abs( N.y ) > 0.5 ) return 0.0;');
    // each crack's draws: the cell's own byte (the seed's), the side, the crack, the cell's place
    expect(body).toContain('for ( int i = 0; i < FAR_CRACKS; i ++ ) {');
    expect(body).toContain('float h = stoneHash( vec4( floor( stoneCell.b * 255.0 + 0.5 ), bit, float( i ), g.x + 157.0 * g.y ) );');
    expect(body).toContain('if ( h >= FAR_CRACK_SHARE[ i ] ) continue;');
    // its middle held so its whole run stays on its cell's face (the slant drawn first), and its path
    for (const pin of [CRACK_SLANT, CRACK_ROOM, CRACK_X0, CRACK_PATH]) expect(body, pin).toContain(pin);
    expect(body.indexOf(CRACK_SLANT)).toBeLessThan(body.indexOf(CRACK_ROOM));
    expect(body.indexOf(CRACK_ROOM)).toBeLessThan(body.indexOf(CRACK_X0));
    expect(body.indexOf(CRACK_X0)).toBeLessThan(body.indexOf(CRACK_PATH));
    // thin at both ends, at least a pixel wide at its true share of darkness; its halo the widest at its middle, faded out
    // at both ends, and at its true share far off as the core is
    for (const pin of [CRACK_TAPER, CRACK_CORE, CRACK_ENDS, CRACK_HALO]) expect(body, pin).toContain(pin);
    expect(body).not.toMatch(/smoothstep\( 1\.0,/); // GLSL leaves smoothstep with edge0 >= edge1 undefined
    // Walls that never move: the fixed walls, the exit's doorway, a plaque. Not a wall that moves (it leaves its cells
    // behind), a gate, the floor, the rubble or the near-detail stones.
    for (const m of [M.wall, M.staticWall(SECTORS[2].wallColor), M.piece(0x7a6248, 0, 1, false)]) expect(compiled(m).fragmentShader).toContain('float stoneCrack(');
    for (const m of [M.riding, M.piece(0x5a5550), M.floor, M.rock, M.stones]) {
      const g = compiled(m).fragmentShader;
      expect(g, m.customProgramCacheKey()).not.toContain('stoneCrack'); expect(g, m.customProgramCacheKey()).not.toContain('crackFw');
    }
  });

  /** GLSL's smoothstep. */
  const smooth = (e0: number, e1: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  test('a crack stays on its own cell\'s face: its run, wander and halo inside ±LAYOUT_CELL / 2, so no cell\'s edge cuts it', () => {
    const f = compiled(M.wall).fragmentShader, at = f.indexOf('float stoneCrack('), body = f.slice(at, f.indexOf('\n}\n', at) + 3);
    for (const pin of [CRACK_SLANT, CRACK_ROOM, CRACK_X0, CRACK_PATH, CRACK_TAPER]) expect(body, pin).toContain(pin); // what the port follows
    expect(f).toContain('mix( stoneHash( vec4( i, 5.0, 3.0, 1.0 ) ), stoneHash( vec4( i + 1.0, 5.0, 3.0, 1.0 ) ), smoothstep( 0.0, 1.0, t - i ) );');
    const CELL = Number(LAYOUT_GLSL.match(/const float LAYOUT_CELL = ([-0-9.e]+);/)![1]), half = CELL / 2;
    expect(CELL).toBe(CONFIG.CELL);
    // The clamp's range is never empty: the longest, most slanted run fits between the margins. The core lies in the halo.
    expect(FAR.crackSlant * FAR.crackLen[1]).toBeLessThan(2 * (half - FAR.crackWander - FAR.crackHalo));
    expect(FAR.crackW).toBeLessThanOrEqual(FAR.crackHalo * 0.4);
    // The draw, ported from the GLSL in float32 (stoneHash and stoneCrackNoise as written), over random cell bytes, sides,
    // cracks and cells (any run's seed): every crack's path, its wander and its halo's half-width stay within ±half.
    const f32 = Math.fround, fract = (x: number): number => f32(x - Math.floor(x));
    const hash = (x: number, y: number, z: number, w: number): number => {
      let a = fract(f32(x * 0.1031)), b = fract(f32(y * 0.1030)), c = fract(f32(z * 0.0973)), e = fract(f32(w * 0.1099));
      const dot = f32(a * f32(e + 33.33) + b * f32(c + 33.33) + c * f32(a + 33.33) + e * f32(b + 33.33)); // dot( p, p.wzxy + 33.33 )
      a = f32(a + dot); b = f32(b + dot); c = f32(c + dot); e = f32(e + dot);
      return fract(f32(f32(a + b) * f32(c + e)));
    };
    const noise = (t: number): number => {
      const i = Math.floor(t);
      const lo = hash(i, 5, 3, 1), hi = hash(i + 1, 5, 3, 1);
      return lo + (hi - lo) * smooth(0, 1, t - i);
    };
    const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
    let seed = 11;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    let cracks = 0, worst = 0, cut = 0, x0Lo = 0, x0Hi = 0;
    for (let k = 0; k < 4000; k++) {
      const own = Math.floor(rand() * 256), bit = [1, 2, 4, 8][Math.floor(rand() * 4)], i = Math.floor(rand() * FAR.cracks);
      const gx = Math.floor(rand() * N), gy = Math.floor(rand() * N);
      const h = hash(own, bit, i, gx + 157 * gy);
      if (h >= FAR.crackShare[i]) continue;
      cracks++;
      const top = mix(FAR.crackTop[0], FAR.crackTop[1], fract(h * 53)), len = mix(FAR.crackLen[0], FAR.crackLen[1], fract(h * 71));
      const slant = FAR.crackSlant * (2 * fract(h * 97) - 1);
      const run = slant * len, room = 0.5 * CELL - FAR.crackWander - FAR.crackHalo;
      const drawn = FAR.crackX * (2 * fract(h * 89) - 1), x0 = Math.min(Math.max(drawn, -room - Math.min(run, 0)), room - Math.max(run, 0));
      x0Lo = Math.min(x0Lo, x0); x0Hi = Math.max(x0Hi, x0);
      let left = false;
      for (let y = top - len; y <= top; y += 0.05) {
        const s = (top - y) / len, wander = FAR.crackWander * (2 * noise(y / FAR.crackStep + 37 * h) - 1);
        const hw = FAR.crackHalo * (0.4 + 0.6 * Math.sin(Math.PI * s));
        worst = Math.max(worst, Math.abs(x0 + slant * (top - y) + wander) + hw);
        if (Math.abs(drawn + slant * (top - y) + wander) + hw > half) left = true; // as it was drawn before the clamp
      }
      if (left) cut++;
    }
    expect(cracks).toBeGreaterThan(1000);
    expect(worst).toBeLessThanOrEqual(half + 1e-6);
    // the clamp holds a crack near the edge, no further in (the halo is narrowest at the run's ends, where it drifts most)
    expect(worst).toBeGreaterThan(half - 0.2);
    expect(cut).toBeGreaterThan(0); // unclamped, some cracks did leave their cell (the cut the clamp prevents)
    expect(x0Lo).toBeLessThan(-1); expect(x0Hi).toBeGreaterThan(1); // the cracks still spread across the face
  });

  test('a crack\'s halo fades out at both its ends, and far off keeps its true share, as the core does', () => {
    const f = compiled(M.wall).fragmentShader;
    expect(f).toContain(CRACK_ENDS); expect(f).toContain(CRACK_HALO);
    // CRACK_ENDS and CRACK_HALO, as written
    const ends = (s: number): number => smooth(0, 0.08, s) * (1 - smooth(0.92, 1, s));
    const halo = (d: number, hw: number, fw: number, s: number): number => (1 - smooth(0, Math.max(hw, fw), d)) * Math.min(1, hw / fw) * ends(s);
    expect(ends(0)).toBe(0); expect(ends(1)).toBe(0);
    for (const s of [0.08, 0.3, 0.5, 0.92]) expect(ends(s)).toBe(1);
    for (const s of [0.04, 0.96]) expect(ends(s)).toBeCloseTo(0.5, 6);
    // Its strength summed across the crack is its true half-width's at any pixel size: far off it thins, it is not widened
    // to a pixel at full stain and moss. It stays in 0..1.
    for (const hw of [FAR.crackHalo * 0.4, FAR.crackHalo]) {
      for (const fw of [1e-3, 0.01, 0.05, hw, 0.3, 1]) {
        const span = Math.max(hw, fw), n = 4000;
        let sum = 0;
        for (let k = 0; k < n; k++) sum += (halo(((k + 0.5) / n) * span, hw, fw, 0.5) * span) / n;
        expect(sum / (hw / 2), `hw ${hw} fw ${fw}`).toBeCloseTo(1, 3);
        for (let k = 0; k <= 20; k++) {
          const v = halo((k / 20) * span, hw, fw, 0.5);
          expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1);
        }
      }
    }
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

  test('the floor\'s wallDist, ported line for line to JS over the layout map, is wallDistance on the fixture and a run\'s maze', () => {
    // The GLSL this port follows: if it changes, the port must follow it again (its constants are read from the text).
    const begin = LAYOUT_GLSL.indexOf('float wallDist(vec2 xz, vec4 cell) {');
    const body = LAYOUT_GLSL.slice(begin, LAYOUT_GLSL.indexOf('\n}\n', begin) + 2);
    expect(createHash('sha1').update(body).digest('hex').slice(0, 12), 'LAYOUT_GLSL\'s wallDist changed: port it again').toBe(WALL_DIST_SHA);
    const C = (name: string): number => Number(LAYOUT_GLSL.match(new RegExp(`const float ${name} = ([-0-9.e]+);`))![1]);
    const CELL = C('LAYOUT_CELL'), MIDG = C('LAYOUT_MID'), FACE = C('LAYOUT_FACE'), CAP = C('LAYOUT_CAP');
    const masks = ['N', 'E', 'S', 'W'].map(k => C('LAYOUT_WALL_' + k));
    const port = (t: ReturnType<typeof layoutTexture>) => {
      const n = t.uLayoutN.value, d = t.tLayout.value.image.data as Uint8Array;
      return (x: number, z: number): number => {
        const gx = Math.floor(x / CELL + 0.5) + MIDG, gy = Math.floor(z / CELL + 0.5) + MIDG;
        if (!(gx >= 0 && gy >= 0 && gx < n && gy < n)) return CAP;
        const px = x - (gx - MIDG) * CELL, pz = z - (gy - MIDG) * CELL;
        const i = (gy * n + gx) * 4;
        const side = [pz, -px, -pz, px].map(v => Math.max(0, FACE + v));
        let closest = CAP;
        for (let j = 0; j < 4; j++) if (d[i] & masks[j]) closest = Math.min(closest, side[j]);
        const ends = d[i + 3], [north, east, south, west] = side.map(s => s * s);
        let d2 = closest * closest;
        if (ends & 1) d2 = Math.min(d2, north + west);
        if (ends & 2) d2 = Math.min(d2, north + east);
        if (ends & 4) d2 = Math.min(d2, south + west);
        if (ends & 8) d2 = Math.min(d2, south + east);
        return Math.sqrt(d2);
      };
    };
    let seed = 7;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const half = (N / 2 + 1) * CONFIG.CELL;
    // The fixture's corridor and branches (x -14..14, z -32..12), and a whole run's maze and its edges.
    const cases = [[fixtureLayout().layout, -14, 14, -32, 12], [mazeLayout(createWorld(7), []), -half, half, -half, half]] as const;
    for (const [l, x0, x1, z0, z1] of cases) {
      const t = layoutTexture(l), wd = port(t);
      let worst = 0, walls = 0;
      for (let k = 0; k < 40000; k++) {
        const x = x0 + rand() * (x1 - x0), z = z0 + rand() * (z1 - z0), want = wallDistance(l, x, z);
        worst = Math.max(worst, Math.abs(wd(x, z) - want));
        if (want < 0.5) walls++;
      }
      expect(worst).toBeLessThan(1e-9);
      expect(walls).toBeGreaterThan(100); // the points do find walls
      for (const [x, z] of [[NaN, 0], [0, NaN], [half * 2, 0], [0, -half * 2]]) expect(wd(x, z)).toBe(wallDistance(l, x, z));
      t.dispose();
    }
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

  test('a zone\'s tint is stoneTint\'s cast on grey stone, as a colour (M11 as amended)', () => {
    const want: Rgb = [0, 0, 0];
    for (const z of SECTORS) {
      stoneTint(z.wallColor, want);
      const c = M.tint(z.wallColor, new THREE.Color());
      expect([c.r, c.g, c.b]).toEqual(want);
    }
  });

  test('a piece wears today\'s colour at today\'s mean: on the wall set\'s stone, as bright as on the legacy stone, channel by channel (F-7)', () => {
    // Today a piece is its colour on the legacy stone paint; in look C it is its colour, restored by the two stones' means.
    const srgb = (rgb: readonly number[]) => new THREE.Color().setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace);
    const legacy = srgb(PAINT_FLAT.stone), wall = srgb((MAZE_SETS.mazewall as TexelSet).flat);
    const lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    const walls = Math.min(...[...SECTORS.map((z) => z.wallColor), 0x9c968c].map((hex) => lum(M.tint(hex, new THREE.Color()).multiply(wall))));
    // The gates, the vault and core doors and the plaques, and the locks: today's colours in maze.ts.
    for (const hex of [0x5a5550, 0x7a6248, 0x8e8c88]) {
      const today = new THREE.Color(hex).multiply(legacy), now = M.piece(hex).color.clone().multiply(wall);
      for (const k of ['r', 'g', 'b'] as const) expect(now[k], `${hex.toString(16)} ${k}`).toBeCloseTo(today[k], 6);
      expect(lum(now), hex.toString(16)).toBeLessThan(walls); // a gate, a door and a lock read darker than the walls round them, as today
    }
    const gate = M.piece(0x5a5550, 0.3, 0.6);
    expect(gate.metalness).toBe(0.3); expect(gate.roughness).toBe(0.6);
    expect(M.piece(0x5a5550, 0, 1, false).color.equals(gate.color)).toBe(true); // a static piece (a plaque) too
    expect(gate.customProgramCacheKey()).toBe(M.riding.customProgramCacheKey()); // the stone rides
    expect(M.piece(0x7a6248, 0, 1, false).customProgramCacheKey()).toBe(M.wall.customProgramCacheKey()); // a plaque: world-mapped
  });

  test('a static wall\'s own material (the exit\'s doorway): the walls\' stone, world-mapped, in a zone\'s tint, with no piece\'s gain', () => {
    const zone = SECTORS[2].wallColor, a = M.staticWall(zone), b = M.staticWall(zone);
    expect(a).not.toBe(M.wall); expect(a).not.toBe(b); // each call its own, for one mesh
    expect(a.customProgramCacheKey()).toBe(M.wall.customProgramCacheKey());
    expect([a.color.r, a.color.g, a.color.b]).toEqual(stoneTint(zone, [0, 0, 0])); // a wall's tint (M11), not today's colour at today's mean (F-7)
    expect([a.map, a.normalMap, a.roughnessMap, a.aoMap]).toEqual([M.wall.map, M.wall.normalMap, M.wall.roughnessMap, M.wall.aoMap]);
    expect([a.metalness, a.roughness, a.normalScale.x, a.normalScale.y]).toEqual([M.wall.metalness, M.wall.roughness, M.wall.normalScale.x, M.wall.normalScale.y]);
    expect(compiled(a).fragmentShader).toBe(compiled(M.wall).fragmentShader); expect(compiled(a).vertexShader).toBe(compiled(M.wall).vertexShader);
  });

  test('a fern\'s tip rows are at the drawn plant\'s tips: its card unflipped, row 0 at v 0, where plantGeo ends each frond', () => {
    const map = M.plant.map!;
    expect(map.flipY).toBe(false); // row 0 of the painted card is v 0
    const g = plantGeo(), p = g.getAttribute('position'), uv = g.getAttribute('uv');
    let tip = 0;
    for (let i = 0; i < p.count; i++) {
      const d = Math.hypot(p.getX(i), p.getY(i), p.getZ(i));
      if (uv.getY(i) === 0) tip = Math.max(tip, d);
    }
    expect(tip).toBeGreaterThan(0.6); // v 0 is the frond's far end, not its root
    const fern = setSpec('mazefern');
    if (fern?.kind === 'card') { // once Task 6's fern is in the build: its tip is in its top rows, its rachis down to the foot
      const { w, h } = setShape(fern, fern.size), job = setJob(fern, w, h);
      while (job.step()) { /* paint it whole */ }
      const opaque = (y: number) => { for (let x = 0; x < w; x++) if (job.out[(y * w + x) * 4 + 3] === 255) return true; return false; };
      let top = 0;
      while (top < h && !opaque(top)) top++;
      expect(top).toBeGreaterThan(0); expect(top / h).toBeLessThan(0.05); // the rachis stops short of row 0: its tip
      expect(opaque(h - 1)).toBe(true); // and runs out of the foot
    }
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
        if (key !== 'mazewall@1024') return Promise.resolve({ data: bytes, cached: false });
        return new Promise((done) => { release = () => done({ data: bytes, cached: false }); });
      },
      close: () => undefined,
    });
    let t = 0;
    const bank = new TextureBank({ worker, now: () => (t += 1), rest: () => Promise.resolve(), frame: (fn) => frames.push(fn) });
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

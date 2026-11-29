import * as THREE from 'three';

// The box projection (PC2): a story piece built for vertex colours carries no texture coordinates worth reading (its
// parts are merged from three's primitives, render/props' mergeParts, with their UVs dropped), so a set is laid on it
// by position instead. This is the look C mockup's projUV at tile 1, in the piece's own metres: a top face takes (x, -z),
// a side facing x takes (-sign(nx) z, y), one facing z takes (sign(nz) x, y). The mockup picks the plane per vertex by its
// normal, which on a smooth-shaded log or a lathe jumps the texture inside a face where its corners' normals fall on
// different planes; here the plane is picked per face, by the face's flat normal, so one face is one orthographic
// projection and never smears. The shader finds that normal from the derivatives of the object-space position
// (projectUvPatch), so the material changes and the geometry does not: every swap is material-only.
//
// It reads object space, so the set rides with the piece (the slab's drag, the shaft's lamps' rise). It costs a cross,
// a normalize and a dot a fragment, on every preset alike: no define per preset, one program key for every projected
// material (PROJECT_UV_KEY). The derivatives are core in WebGL 2's GLSL ES 3.0. A face edge can show a seam one pixel
// wide where two faces pick different planes; on these faceted pieces that is where the shading already breaks.
//
// A set's own colour is dark (its albedo is the painted stone's or wood's, at its mean), and a piece's vertex colour is
// the colour it was authored in. flatGain divides the set's linear-light mean out (LINEAR_MEANS), so the vertex colour
// times the painted set times the gain averages, in linear light, to the authored colour: the set adds its detail, not
// its tint or its dark. Until a set is painted, its 1 x 1 stand-in is the set's `flat` colour, whose linear value is
// below the linear mean by the set's own contrast, so a piece reads up to that much darker for those frames (the props'
// sets are painted at page start, so no cutscene meets it in practice).

/** The projected materials' program cache key: one program per kind of material, projected. */
export const PROJECT_UV_KEY = 'projUv';

/**
 * The texture coordinate, in metres, of the object-space point p on a face whose flat normal is n: the mockup's projUV
 * at tile 1 (its ties, `>=`, and its `sign` exactly, as the shader has them). Written into `out`, which it returns. The
 * CPU twin of projectUvPatch's GLSL, for the tests.
 */
export function projectedUv(px: number, py: number, pz: number, nx: number, ny: number, nz: number, out: [number, number]): [number, number] {
  const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
  if (ay >= ax && ay >= az) {
    out[0] = px;
    out[1] = -pz;
  } else if (ax >= az) {
    out[0] = -Math.sign(nx) * pz;
    out[1] = py;
  } else {
    out[0] = Math.sign(nz) * px;
    out[1] = py;
  }
  return out;
}

/** The maps that read the projected coordinate: each one's define, its transform uniform and its UV's name in three. */
const MAPS = [
  { define: 'USE_MAP', transform: 'mapTransform', uv: 'MapUv' },
  { define: 'USE_NORMALMAP', transform: 'normalMapTransform', uv: 'NormalMapUv' },
  { define: 'USE_ROUGHNESSMAP', transform: 'roughnessMapTransform', uv: 'RoughnessMapUv' },
] as const;

const UV_VERTEX = '#include <uv_vertex>';
const UV_PARS_FRAGMENT = '#include <uv_pars_fragment>';
const MAIN = 'void main() {';

const VARYINGS = 'varying vec3 vProjP;\nvarying vec3 vProjN;';

/**
 * The fragment's declarations, after three's uv varyings: the object-space position and vertex normal, and for each map
 * its transform (declared as the vertex shader declares it; three gives both stages the same float precision, so the
 * shared uniform matches), a global for its projected coordinate, and a define that turns three's own reads of the
 * map's varying (map_fragment, normal_fragment_begin and _maps, roughnessmap_fragment) onto that global.
 */
const FRAGMENT_PARS = [
  VARYINGS,
  ...MAPS.map((m) => `#ifdef ${m.define}\n\tuniform mat3 ${m.transform};\n\tvec2 p${m.uv};\n\t#define v${m.uv} p${m.uv}\n#endif`),
].join('\n');

/**
 * The start of the fragment's main: the face's flat normal from the derivatives of its object-space position, turned to
 * its vertex normal's side, the plane picked from it by projectedUv's rule, and each map's coordinate through its own
 * transform. In a block of its own, so its names never meet main's.
 */
const FRAGMENT_MAIN = [
  '\t{',
  '\t\tvec3 f = normalize( cross( dFdx( vProjP ), dFdy( vProjP ) ) );',
  '\t\tif ( dot( f, vProjN ) < 0.0 ) f = -f;',
  '\t\tvec3 a = abs( f );',
  '\t\tvec2 pUv = a.y >= a.x && a.y >= a.z ? vec2( vProjP.x, - vProjP.z )',
  '\t\t\t: a.x >= a.z ? vec2( - sign( f.x ) * vProjP.z, vProjP.y )',
  '\t\t\t: vec2( sign( f.z ) * vProjP.x, vProjP.y );',
  ...MAPS.map((m) => `\t\t#ifdef ${m.define}\n\t\t\tp${m.uv} = ( ${m.transform} * vec3( pUv, 1.0 ) ).xy;\n\t\t#endif`),
  '\t}',
].join('\n');

/**
 * A projected material's onBeforeCompile: one function, shared by every projected material. The vertex keeps its
 * object-space position and normal just after three's uv chunk; the fragment picks each face's plane and feeds three's
 * own map reads. Throws, naming projectUv, where three's chunks it hangs on are missing (a three upgrade fails loudly).
 */
export function projectUvPatch(shader: THREE.WebGLProgramParametersWithUniforms): void {
  const v = shader.vertexShader, f = shader.fragmentShader;
  for (const [text, chunk, stage] of [[v, UV_VERTEX, 'vertex'], [f, UV_PARS_FRAGMENT, 'fragment'], [f, MAIN, 'fragment']] as const) {
    if (!text.includes(chunk)) throw new Error(`projectUv: the ${stage} shader has no ${chunk}`);
  }
  shader.vertexShader = `${VARYINGS}\n${v.replace(UV_VERTEX, `${UV_VERTEX}\n\tvProjP = position;\n\tvProjN = normal;`)}`;
  shader.fragmentShader = f.replace(UV_PARS_FRAGMENT, `${UV_PARS_FRAGMENT}\n${FRAGMENT_PARS}`).replace(MAIN, `${MAIN}\n${FRAGMENT_MAIN}`);
}

const projectKey = (): string => PROJECT_UV_KEY;

/** Has `mat` wear its maps by the box projection: the shared patch and the shared key. Returns `mat`. */
export function projectUv<M extends THREE.MeshStandardMaterial>(mat: M): M {
  mat.onBeforeCompile = projectUvPatch;
  mat.customProgramCacheKey = projectKey;
  return mat;
}

/**
 * Per set, the linear-light mean of its albedo map, each texel sRGB-decoded before averaging: from its 512 paint
 * (paintAll('<set>@512'), High's side). The test holds each within 1 % of the paint at every side the game paints the
 * set at. A painter change that moves a mean fails it; the number is then re-read from the paint.
 */
export const LINEAR_MEANS: Readonly<Record<string, readonly [number, number, number]>> = Object.freeze({
  mazerock: [0.343248, 0.308932, 0.249835],
  timber: [0.1036, 0.068178, 0.040846],
  bark: [0.088141, 0.06086, 0.039268],
  meadow: [0.768223, 0.876015, 0.739944],
});

/** The gain that divides the set's linear-light mean out, per channel (a linear colour). Throws for a set with no mean. */
export function flatGain(set: string): THREE.Color {
  if (!Object.hasOwn(LINEAR_MEANS, set)) throw new Error(`flatGain: no linear mean for the set ${set}`);
  const [r, g, b] = LINEAR_MEANS[set];
  return new THREE.Color().setRGB(1 / r, 1 / g, 1 / b, THREE.LinearSRGBColorSpace);
}

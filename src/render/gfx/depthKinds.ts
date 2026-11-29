import * as THREE from 'three';

// The shadow pass's depth materials, one to a kind of caster (task alloc). three's shadow pass (WebGLShadowMap's
// getDepthMaterial) draws every caster that names no customDepthMaterial with its one MeshDepthMaterial, and a caster that
// names one (the maze's wall depth, the Husks' rig) with that one, whoever else casts with it. But a material's program
// is kept for the last object it was drawn for: when the next is instanced and the last was not (or skinned, or with
// instance colours, or morphed), WebGLRenderer's setProgram finds needsProgramChange and looks the program up again,
// getProgram's getParameters and getProgramCacheKey, a new parameters object and key string each time. And the alpha
// test three copies onto it from the caster's material bumps its version whenever it crosses 0 (Material's alphaTest
// setter), which does the same. In the maze that was four lookups a shadow draw (a gate, the lock slabs, another plain
// mesh, the rubble: one material switched between plain and instanced), every frame; W1's chase sampled 92 MB a minute.
//
// So each caster the shadow warm draws (gfx/shadowWarm) is given a depth material of its kind, made once and shared by
// every caster of that kind: one whose program never needs another, so a steady frame looks nothing up. The kind is what
// setProgram checks of the object (instancing, instance colours and morphs, skinning, batching, the geometry's morphs),
// and the caster's material. On three's own path (the game named no depth material) each material has its own, as three
// gives a cut-out's (its _materialCache, by the source material), cut-out or not: three chooses again at every draw, and
// one shared by two materials would not follow them should both become cut-outs after (review 1, I1 (i)). three copies
// each caster's map and alpha test onto the depth material at its draw, but uploads them only when the material or the
// program differs from the last draw's (setProgram's refreshMaterial), so the second of two drawn back to back would be
// cut with the first's map. A mesh whose groups have different materials is left to three's own (its one material is
// then shared by such meshes alone). A caster that names its own depth material keeps it, unless an earlier caster of
// another kind holds it already: it then gets a copy, with the same onBeforeCompile and program key (the same shader, so
// the same program), its uniforms the same objects; and a cut-out (three's rule: a map or alpha map with an alpha test,
// alpha to coverage, a displacement, clip planes; or any alpha test, which crossing 0 would bump a shared one's version)
// gets a copy for its own material. three still copies the caster's side, map, alpha test and the rest onto whichever it
// draws with (getDepthMaterial does so for a custom one too), so each caster's shadow is drawn as three would draw it
// alone, with the program it would choose.
//
// The invariant: what a caster is given is chosen at its warm draw, by its object's kind and its material. A change to
// the material in place after it is followed at the next draw: an alpha test that crosses 0 bumps the depth material's
// version (three's alphaTest setter), and so does a map, alpha map or displacement map that comes or goes, on one made
// for one material (FollowsMaps: three versions none of them, so one built with no map would cut with none after, I1
// (ii)). A change to the object (instance colours or a morph texture added) is not: setProgram finds the program wrong
// for it and looks it up again at each of its draws, slower and never wrong, till the next warm draw gives the mesh its
// new kind's (ShadowWarm remembers each mesh's kind with its material); a depth material the game sets after is drawn
// with as set, as three would, till then too. Two gaps stay, neither met in the game. A depth material the game set is
// shared, as three shares it, by casters with no cut-out: should two of their materials become cut-outs in place, its
// uniforms would keep the first's map for the second, in three alone too; the game sets one only on casters whose
// materials take no alpha test (the walls, the Husks, the bodies). And a mesh whose material is swapped is new to the
// shadow warm, given again at its next warm draw; till then it draws with the one it had, which the old material's
// other casters may share: were both cut-outs with different maps, drawn back to back, the second would be cut with the
// first's. No caster's material is swapped in play but a body's (dressPerson, with a depth material of its own, one a
// mesh).
//
// Point lights' distance materials are left to three: no point light casts in the game.

/** What setProgram checks of the object a depth material is drawn for (WebGLRenderer.setProgram's needsProgramChange). */
function objectKind(m: THREE.Mesh): string {
  const i = m as Partial<THREE.InstancedMesh>, b = m as Partial<THREE.BatchedMesh> & { _colorsTexture?: THREE.Texture | null };
  const morph = m.geometry.morphAttributes, count = (morph.position ?? morph.normal ?? morph.color)?.length ?? 0;
  return [
    i.isInstancedMesh === true, !!i.instanceColor, !!i.morphTexture, (m as Partial<THREE.SkinnedMesh>).isSkinnedMesh === true,
    b.isBatchedMesh === true, !!b._colorsTexture, !!morph.position, !!morph.normal, !!morph.color, count,
  ].map(Number).join('');
}

/**
 * Whether three's shadow pass gives `x` a depth material of its own (getDepthMaterial's rule), or its alpha test, which
 * three copies onto the one it draws with, would bump that one's version whenever it crossed 0: then a caster of `x`
 * on a depth material of the game's gets a copy for `x` alone.
 */
function ownDepth(x: THREE.Material, clipping: boolean): boolean {
  const t = x as THREE.Material & Partial<THREE.MeshStandardMaterial>;
  return (clipping && x.clipShadows && Array.isArray(x.clippingPlanes) && x.clippingPlanes.length !== 0)
    || (!!t.displacementMap && t.displacementScale !== 0) || x.alphaTest > 0 || x.alphaToCoverage;
}

/** Every depth material made here, by any DepthKinds. */
const MADE = new WeakSet<THREE.Material>();
/** Each caster given one here, with the depth material the game had set on it then (undefined: three's own). */
const GAME = new WeakMap<THREE.Object3D, THREE.Material | undefined>();

/**
 * The depth material the game set on `mesh` (undefined: none, three's own), whether or not one made here stands in for
 * it now: what its depth program is made from (shadowWarm's depthKind keys by it, so a kind is the same before and after
 * a warm draw gives its meshes theirs).
 */
export function gameDepth(mesh: THREE.Object3D): THREE.Material | undefined {
  const d = mesh.customDepthMaterial;
  return d !== undefined && MADE.has(d) ? GAME.get(mesh) : d;
}

/**
 * Gives each caster its kind's depth material (give). One per ShadowWarm, for the session: a material made for a
 * caster's own material, or copied from a depth material the game made, goes when that one is disposed.
 */
export class DepthKinds {
  /** Each depth material made, by its kind's key. */
  private readonly byKey = new Map<string, THREE.MeshDepthMaterial>();
  /** The keys made from each material (a caster's own, or a depth material the game made): they go with it. */
  private readonly from = new Map<THREE.Material, string[]>();
  /** The key each of the game's depth materials serves: the kind of the first caster with no cut-out given it. */
  private readonly serves = new WeakMap<THREE.Material, string>();

  /**
   * Gives `mesh` its kind's depth material, as its customDepthMaterial: made at the first caster of the kind, shared by
   * every one after. A mesh whose materials (a group each) would want different ones is left with what it has. Again
   * for the same mesh, the same answer, unless its material, its object's kind or its own depth material has changed
   * since.
   */
  give(mesh: THREE.Mesh, renderer: THREE.WebGLRenderer): void {
    const base = gameDepth(mesh);
    // Only one of three's depth materials is copied: another kind (a ShaderMaterial, say) would copy its uniforms too.
    if (base !== undefined && !(base as THREE.MeshDepthMaterial).isMeshDepthMaterial) return;
    const clipping = renderer.localClippingEnabled === true;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    // The material the depth material is made for: on three's own path every caster's own, on the game's a cut-out's.
    let source: THREE.Material | null = null, shared = false;
    for (const x of materials) {
      if (!x) continue;
      if (base === undefined || ownDepth(x, clipping)) {
        if (shared || (source !== null && source !== x)) return this.leave(mesh, base); // its groups want different ones
        source = x;
      } else {
        if (source !== null) return this.leave(mesh, base);
        shared = true;
      }
    }
    const key = `${base?.id ?? '-'} ${objectKind(mesh)} ${source?.id ?? '-'}`;
    GAME.set(mesh, base);
    if (base !== undefined && source === null) { // the game's own, kept by its first kind's casters
      const served = this.serves.get(base);
      if (served === undefined) this.serves.set(base, key);
      if (served === undefined || served === key) {
        mesh.customDepthMaterial = base;
        return;
      }
    }
    let depth = this.byKey.get(key);
    if (depth === undefined) {
      const from = base as THREE.MeshDepthMaterial | undefined;
      if (source !== null) depth = from !== undefined ? copyOf(from, new FollowsMaps()) : new FollowsMaps();
      else depth = from !== undefined ? copyOf(from) : new THREE.MeshDepthMaterial();
      depth.name ||= 'depthKind';
      this.byKey.set(key, depth);
      MADE.add(depth);
      if (base !== undefined) this.keyFrom(base, key);
      if (source !== null) this.keyFrom(source, key);
    }
    mesh.customDepthMaterial = depth;
  }

  /** `mesh` keeps the game's own depth material, or three's (none set): one made here is taken off it. */
  private leave(mesh: THREE.Mesh, base: THREE.Material | undefined): void {
    GAME.delete(mesh);
    mesh.customDepthMaterial = base;
  }

  /** `key` was made from `m`: when `m` is disposed, what was made for it is disposed too. */
  private keyFrom(m: THREE.Material, key: string): void {
    let keys = this.from.get(m);
    if (keys === undefined) {
      keys = [];
      this.from.set(m, keys);
      const gone = (): void => {
        m.removeEventListener('dispose', gone);
        for (const k of this.from.get(m) ?? []) {
          this.byKey.get(k)?.dispose();
          this.byKey.delete(k);
        }
        this.from.delete(m);
      };
      m.addEventListener('dispose', gone);
    }
    keys.push(key);
  }
}

/**
 * A copy of the game's depth material `m` (three's clone, or `into` made one): three's copy, and its onBeforeCompile and
 * program key (functions three's copy leaves behind), so it builds the same shader, under the same key; its uniforms,
 * put in by that onBeforeCompile, are the same objects.
 */
function copyOf(m: THREE.MeshDepthMaterial, into?: THREE.MeshDepthMaterial): THREE.MeshDepthMaterial {
  const c = into === undefined ? m.clone() : into.copy(m);
  c.onBeforeCompile = m.onBeforeCompile;
  c.customProgramCacheKey = m.customProgramCacheKey;
  return c;
}

/**
 * three's depth material, made for one caster material: its version is bumped when a map, alpha map or displacement map
 * comes or goes (three copies each onto it from that material at its draw, and versions none), so the draw looks its
 * program up again with the map or without, as three's own pass chooses another material then (review 1, I1 (ii)). For
 * one material alone: shared by two, one with a map and one with none, it would be looked up at every draw.
 */
class FollowsMaps extends THREE.MeshDepthMaterial {}
for (const name of ['map', 'alphaMap', 'displacementMap'] as const) {
  const slot = Symbol(name);
  type Held = THREE.Material & Record<symbol, THREE.Texture | null | undefined>;
  // On the prototype, so three's own constructor's `this.map = null` comes here too, and every one is of one shape.
  Object.defineProperty(FollowsMaps.prototype, name, {
    get(this: Held) { return this[slot] ?? null; },
    set(this: Held, v: THREE.Texture | null) {
      if ((v == null) !== (this[slot] == null)) this.needsUpdate = true; // its version, bumped
      this[slot] = v;
    },
  });
}

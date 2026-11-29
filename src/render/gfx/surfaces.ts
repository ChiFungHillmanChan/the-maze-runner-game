import * as THREE from 'three';
import { standIns, type Rgba, type SetSpec, type TexelSet } from './paint/pbr';
import { DRAWN_SETS, setKey, setSpec, type Quality } from './paint/sets';
import { paintShape, type PaintKey } from './painters';
import { sessionBank, type TextureBank } from './textureBank';

// What surfaces wear: each texture set (gfx/paint) as three.js textures, the session's one copy of each (S6).
// - A set starts as its stand-ins, real 1 × 1 textures in its flat colour (S4), so a material made with them keeps its
//   program when the paint lands: no compile in play.
// - Its key at the Texture quality in force goes to the bank, the keys asked for in one tick in one prepare, onto the
//   bank's one worker (P6, P18). When the bytes are in hand, each texture takes a view of its part of them (S2, never a
//   copy) through the bank's UploadPacer, a few a draw by their cost; given the renderer (useRenderer), each is uploaded as
//   it takes them, so a frame uploads just that cost whether the set is on screen or not.
// - A quality change asks for the other size; the last choice wins, a paint for an older one that lands late is
//   dropped, and once the new size is in, the bank lets the other go (P18).
// - A run's end frees the GPU copies only (S6). Given the renderer (useRenderer), each painted texture is uploaded again
//   through the pacer, a few a frame, so the next run's first frame does not take every set at once (P8).
// - With no bank (Node, the line-up) a set keeps its stand-ins and nothing is painted (S5). The session's surfaces made
//   before the session's bank is started (an import that builds a material: the look page's exhibits are imported before
//   its set-up) take that bank at the next sessionSurfaces(), which every page's set-up calls after starting it: each set
//   handed out so far asks it then, at the quality in force, as one handed out now would.
// - The texture objects are never replaced, and a landing, a new size or an upload again changes only the image (and
//   marks it for upload): what a material's builder sets on one (a clamped wrapT, a second UV set's channel) holds.
// - A layered set (pbr.ts: its tiles, top to bottom, are one image) is handed out by layers(), not set(): each map one
//   texture array, a layer a tile, in a uniform holder for the shader that reads it (the people's body material). It
//   goes through the same bank, pacer and quality changes; its arrays are never replaced either, and the holders'
//   values never change. The arrays are the session's and stay on the GPU from run to run, about 21 MB at High and
//   5 MB at Low: a run's end does not reach them (a shader's uniforms hold them, not a material's maps), and freeing
//   them would only upload them again for the next run.

export interface SurfaceSet {
  readonly map: THREE.DataTexture;
  readonly normalMap: THREE.DataTexture | null;
  readonly roughnessMap: THREE.DataTexture | null;
  /** The ground one copy covers, in metres: each texture repeats 1 / metres to a UV unit (UVs in metres). A card's is 1. */
  readonly metres: number;
  /** The set's roughness, for a material with no roughness map (a set of one or two maps). A card has none: 1. */
  readonly rough: number;
}

/** What uploads a texture now (THREE.WebGLRenderer). */
export interface TextureUploader {
  initTexture(texture: THREE.Texture): void;
}

/**
 * A layered set (layers()): each of its three maps one texture array of `layers` layers, a layer a tile of the set, each
 * in a uniform holder whose value is that array for good. Until painted, each array is 1 × 1 × layers, every layer at
 * its own painted means (the set's layerStandIns), so nothing pops as the paint lands (S4); painted, it is w × w ×
 * layers, a view of its map's part of the bank's bytes (S2: map i from i · w · h · 4). A landing or a new size changes
 * an array's image (and marks it for upload), never a holder's value, so what holds a holder (a material's uniforms)
 * sees the paint with no new texture and no new program. The arrays stay on the GPU for the session (a run's end does
 * not reach them). The albedo is sRGB, the others data; each is repeat-wrapped and mipmapped as set()'s maps are, with
 * no texture transform: the shader makes its own coordinates.
 */
export interface LayeredSet {
  readonly map: THREE.IUniform<THREE.DataArrayTexture>;
  readonly normalMap: THREE.IUniform<THREE.DataArrayTexture>;
  readonly roughnessMap: THREE.IUniform<THREE.DataArrayTexture>;
  /** How many layers each array holds: the set's tiles, in their order. */
  readonly layers: number;
  /** The ground one tile covers, in metres. */
  readonly metres: number;
}

/** The anisotropy every set's textures ask for (three holds it to what the device can). */
export const SET_ANISOTROPY = 4;

/**
 * One texture's share of a draw's UploadPacer budget: a map of 512 × 512 costs 1, a texture array as much a layer of
 * that size (`depth` layers), and none costs under 0.25.
 */
export function uploadCost(w: number, h: number, depth = 1): number {
  return Math.max(0.25, (w * h * depth) / (512 * 512));
}

type SetTexture = THREE.DataTexture | THREE.DataArrayTexture;

interface Entry {
  readonly name: string;
  /** The set as set() hands it out; null for a layered set. */
  readonly set: SurfaceSet | null;
  /** The set as layers() hands it out; null for a set without layers. */
  readonly layered: LayeredSet | null;
  /** The set's textures in the order of its maps in the bytes: albedo, then normal, then roughness. */
  readonly textures: readonly SetTexture[];
  /** The key asked for at the quality in force; null with no bank. */
  key: PaintKey | null;
  /** The key whose bytes every texture holds; null for the stand-ins, or while a new key's are being taken. */
  shown: PaintKey | null;
  /** How many of the textures are still to take the asked-for key's bytes. */
  left: number;
  /** Cancels the bank's whenReady for the asked-for key, until it is heard. */
  cancel: (() => void) | null;
  /** The asked-for key, once its painter has thrown. */
  failed: PaintKey | null;
  /** Counts the landings: a want or a landing moves it on, and an upload of an older landing is dropped. */
  landing: number;
}

/** `tex` set up as every set's textures are, stand-in or painted, and marked for upload. */
function setUp<T extends SetTexture>(tex: T, colour: boolean): T {
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = SET_ANISOTROPY;
  tex.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** A 1 × 1 texture of one texel, set up as the painted texture that takes its place will be. */
function standIn(rgba: Rgba, colour: boolean, metres: number): THREE.DataTexture {
  const tex = setUp(new THREE.DataTexture(new Uint8Array(rgba), 1, 1), colour);
  tex.repeat.set(1 / metres, 1 / metres);
  return tex;
}

/** A 1 × 1 array of one texel a layer (`texels`, in layer order), set up as the painted array in its place will be. */
function standInArray(texels: readonly Rgba[], colour: boolean): THREE.DataArrayTexture {
  return setUp(new THREE.DataArrayTexture(new Uint8Array(texels.flat()), 1, 1, texels.length), colour);
}

const other = (q: Quality): Quality => (q === 'high' ? 'low' : 'high');

export class Surfaces {
  private readonly entries = new Map<string, Entry>();
  /** Null for stand-ins only, until useBank gives one (the session's surfaces, made before the session's bank). */
  private bank: TextureBank | null;
  /** The keys asked for this tick, for the one prepare at its end. */
  private readonly asking = new Set<PaintKey>();
  private askQueued = false;
  private readonly settledWaiters: (() => void)[] = [];
  /** Painted textures freed on the GPU, waiting in the pacer to be uploaded again. */
  private readonly again = new Set<SetTexture>();
  /** The keys reported on the console as failed: each once. */
  private readonly reported = new Set<PaintKey>();
  /** True while a texture frees its own GPU copy to take new bytes: not a run's end. */
  private swapping = false;
  private uploader: TextureUploader | null = null;

  /** `bank`: the session's by default; null for stand-ins only (S5). */
  constructor(private quality: Quality = 'high', bank: TextureBank | null = sessionBank()) {
    this.bank = bank;
  }

  /**
   * The set of that name, the same object every time; its textures are its stand-ins until its paint is in. Throws for
   * a layered set (layers()): one 2D texture of its tiles would mipmap them into each other.
   */
  set(name: string): SurfaceSet {
    return this.entry(name, false).set!;
  }

  /**
   * The layered set of that name (LayeredSet), the same object every time, its holders the same and holding the same
   * arrays for good; they are its stand-ins until its paint is in. Throws for a set with no layers.
   */
  layers(name: string): LayeredSet {
    return this.entry(name, true).layered!;
  }

  /** The Texture quality every set is painted at from now on; each set keeps what it shows until the new size is in. */
  setQuality(q: Quality): void {
    if (q === this.quality) return;
    this.quality = q;
    for (const e of this.entries.values()) this.want(e);
  }

  /**
   * Resolves once every set asked for so far is painted and in its textures (each marked for upload, which the draw
   * that shows it does), or has failed, and every texture freed at a run's end is uploaded again. The pacer hands the
   * bytes over only as frames are drawn, so the page keeps drawing while it waits.
   */
  settled(): Promise<void> {
    if (this.idle()) return Promise.resolve();
    return new Promise((done) => this.settledWaiters.push(done));
  }

  /**
   * The renderer, which uploads each texture as it takes its bytes, and again when a run's end frees it (P8), a few a
   * frame by the pacer. Until it is given, three uploads each when it is next drawn.
   */
  useRenderer(uploader: TextureUploader | null): void {
    this.uploader = uploader;
  }

  /**
   * For surfaces made with no bank (the session's, made before the session's bank was started; sessionSurfaces calls
   * this): `bank` from now on, and every set handed out so far asks it for its key at the quality in force, in this
   * tick's one prepare, as a set handed out now would; a quality told in the same task (a page's set-up) is the only one
   * asked of the worker. Surfaces on a bank keep it.
   */
  useBank(bank: TextureBank): void {
    if (this.bank) return;
    this.bank = bank;
    for (const e of this.entries.values()) this.want(e);
  }

  /**
   * The set's entry, made and asked of the bank at the first call. Throws, having made and asked nothing, for a name no
   * set has, and for a set asked for the other way: by layers() (`layered`) one with no layers, by set() one with them.
   */
  private entry(name: string, layered: boolean): Entry {
    const had = this.entries.get(name);
    if (had && (had.layered !== null) === layered) return had;
    const spec = setSpec(name);
    if (!spec) throw new Error(`no texture set is named ${name}`);
    const layers = spec.kind === 'texels' ? spec.layers : undefined;
    if (layered && layers === undefined) throw new Error(`the texture set ${name} has no layers: set() hands it out`);
    if (!layered && layers !== undefined) {
      throw new Error(`the texture set ${name} has ${layers} layers: layers() hands it out, a texture array a map`);
    }
    const e = spec.kind === 'texels' && layers !== undefined
      ? this.makeLayered(name, spec, layers)
      : this.make(name, spec);
    this.entries.set(name, e);
    this.want(e);
    return e;
  }

  private make(name: string, spec: SetSpec): Entry {
    const metres = spec.kind === 'card' ? 1 : spec.metres;
    const textures = standIns(spec).map((rgba, i) => standIn(rgba, i === 0 && !spec.data, metres));
    const set: SurfaceSet = {
      map: textures[0], normalMap: textures[1] ?? null, roughnessMap: textures[2] ?? null, metres,
      rough: spec.kind === 'card' ? 1 : spec.rough,
    };
    return this.made(name, set, null, textures);
  }

  /** A layered set's three arrays, each layer standing in as the set would at that layer's own means (layerStandIns). */
  private makeLayered(name: string, spec: TexelSet, layers: number): Entry {
    if (spec.maps !== 3) throw new Error(`the texture set ${name} has ${spec.maps} maps: a layered set hands out three`);
    const own = spec.layerStandIns ?? [];
    if (own.length !== layers) {
      throw new Error(`the texture set ${name} has ${layers} layers and ${own.length} layer stand-ins: one each`);
    }
    const perLayer = own.map((l) => standIns({ ...spec, flat: l.flat, rough: l.rough }));
    const arrays = [0, 1, 2].map((m) => standInArray(perLayer.map((texels) => texels[m]), m === 0 && !spec.data));
    const layered: LayeredSet = {
      map: { value: arrays[0] }, normalMap: { value: arrays[1] }, roughnessMap: { value: arrays[2] },
      layers, metres: spec.metres,
    };
    return this.made(name, null, layered, arrays);
  }

  private made(
    name: string, set: SurfaceSet | null, layered: LayeredSet | null, textures: readonly SetTexture[],
  ): Entry {
    for (const tex of textures) tex.addEventListener('dispose', () => this.disposed(tex));
    return { name, set, layered, textures, key: null, shown: null, left: 0, cancel: null, failed: null, landing: 0 };
  }

  /** Asks the bank for the set's key at the quality in force, if that is not what it has asked for already. */
  private want(e: Entry): void {
    const bank = this.bank;
    if (!bank) return;
    const key = setKey(e.name, this.quality);
    if (key === e.key) return;
    e.cancel?.();
    e.cancel = null;
    e.key = key;
    e.left = 0;
    e.failed = null;
    e.landing++; // what an older landing still has in the pacer is dropped
    if (key === e.shown) {
      // Back to the size it shows: the other size's uploads still in the pacer are dropped, and its bytes go.
      this.letGo(e, key);
      this.check();
      return;
    }
    this.ask(key);
    const cancel = bank.whenReady(key, (bytes) => this.land(e, key, bytes), () => this.fail(e, key));
    if (e.key === key && e.left === 0 && e.failed !== key) e.cancel = cancel; // not heard at once
  }

  /** Queues `key` for the one prepare at the end of this tick, which takes only the keys still asked for then. */
  private ask(key: PaintKey): void {
    this.asking.add(key);
    if (this.askQueued) return;
    this.askQueued = true;
    queueMicrotask(() => {
      this.askQueued = false;
      const keys = [...this.asking].filter((k) => this.wanted(k));
      this.asking.clear();
      if (keys.length > 0) void this.bank!.prepare(keys);
    });
  }

  private wanted(key: PaintKey): boolean {
    for (const e of this.entries.values()) if (e.key === key && e.shown !== key) return true;
    return false;
  }

  /**
   * The key's bytes are in hand: each texture is given its part, through the pacer. A layered set's part is its tiles
   * back to back, so an array of w × h / layers × layers takes the same bytes, and costs as much.
   */
  private land(e: Entry, key: PaintKey, bytes: Uint8Array<ArrayBuffer>): void {
    if (e.key !== key) return;
    e.cancel = null;
    const { w, h } = paintShape(key), part = w * h * 4, depth = e.layered?.layers ?? 1, landing = ++e.landing;
    const lh = h / depth, cost = uploadCost(w, lh, depth);
    e.left = e.textures.length;
    e.textures.forEach((tex, i) => {
      const data = bytes.subarray(i * part, (i + 1) * part);
      this.bank!.uploads.add((uploaded) => this.take(e, key, landing, tex, data, w, lh, depth, uploaded), cost);
    });
  }

  /**
   * A texture takes its part of the key's bytes and is uploaded: now, by the renderer, given one; else by the next draw
   * that shows it. Dropped if another landing (a quality change) has come since. An array's h is a layer's, of depth.
   */
  private take(
    e: Entry, key: PaintKey, landing: number, tex: SetTexture, data: Uint8Array<ArrayBuffer>, w: number, h: number,
    depth: number, uploaded: () => void,
  ): void {
    if (e.landing !== landing) {
      uploaded(); // nothing to upload: the pacer goes on
      return;
    }
    // Its GPU copy is of the old size, which three cannot write the new one into: freed, three makes one of this size.
    this.swapping = true;
    try {
      tex.dispose();
    } finally {
      this.swapping = false;
    }
    if (tex instanceof THREE.DataArrayTexture) tex.image = { data, width: w, height: h, depth };
    else tex.image = { data, width: w, height: h };
    tex.onUpdate = () => {
      tex.onUpdate = null;
      uploaded();
    };
    tex.needsUpdate = true;
    try {
      // Uploaded here, off screen or on, so each frame uploads just the cost the pacer gave it; three calls onUpdate.
      this.uploader?.initTexture(tex);
    } finally {
      this.took(e, key);
    }
  }

  /** One of the set's textures holds `key`'s bytes: once all do, the set shows it. */
  private took(e: Entry, key: PaintKey): void {
    e.shown = null;
    if (--e.left > 0) return;
    e.shown = key;
    this.letGo(e, key);
    this.check();
  }

  /** P18: once a set shows `key`, the bank lets the other quality's size go (a fixed set has the one key). */
  private letGo(e: Entry, key: PaintKey): void {
    const was = setKey(e.name, other(this.quality));
    if (was !== key) this.bank!.free(was);
  }

  /** The key's painter threw (a bug): reported once, and the set stays as it is drawn, its stand-in at first (P18). */
  private fail(e: Entry, key: PaintKey): void {
    if (e.key !== key) return;
    e.cancel = null;
    e.failed = key;
    if (!this.reported.has(key)) {
      this.reported.add(key);
      console.error(`[shiftwall] the texture set ${key} could not be painted (its painter threw): it keeps its stand-in`);
    }
    this.check();
  }

  /**
   * A texture was freed on the GPU by someone else (a run's end, disposeObjects). Painted, it is uploaded again through
   * the pacer by the renderer, a few a frame; not in this listener, which runs before three's own frees the GPU copy.
   */
  private disposed(tex: SetTexture): void {
    if (this.swapping || !this.uploader || !this.bank || this.again.has(tex)) return;
    const { width, height } = tex.image, depth = tex instanceof THREE.DataArrayTexture ? tex.image.depth : 1;
    if (width * height <= 1) return; // a stand-in, one texel (a layer): three uploads it when it is next drawn
    this.again.add(tex);
    this.bank.uploads.add((uploaded) => {
      this.again.delete(tex);
      try {
        this.uploader?.initTexture(tex);
      } finally {
        uploaded();
        this.check();
      }
    }, uploadCost(width, height, depth));
  }

  private idle(): boolean {
    if (this.again.size > 0) return false;
    for (const e of this.entries.values()) if (e.key !== null && e.shown !== e.key && e.failed !== e.key) return false;
    return true;
  }

  private check(): void {
    if (this.settledWaiters.length === 0 || !this.idle()) return;
    for (const done of this.settledWaiters.splice(0)) done();
  }
}

let session: Surfaces | null = null;

/**
 * The session's surfaces, made at the first call on the session's bank (none in Node: stand-ins), at High until told.
 * Made before the bank was started (an import that builds a material), they take it at the first call once it is: each
 * page's set-up calls this after startSessionBank (main.ts, mazelook.ts, baselook.ts), so the sets handed out early are
 * painted as every other set is, not left on their stand-ins for good.
 */
export function sessionSurfaces(): Surfaces {
  session ??= new Surfaces();
  const bank = sessionBank();
  if (bank) session.useBank(bank);
  return session;
}

/** What followTextureQuality reads of the graphics controller (gfx/controller): the values chosen, and its changes. */
export interface ChosenTextures {
  chosen(): Readonly<{ textures: Quality }>;
  subscribe(fn: () => void): () => void;
}

/**
 * Keeps `surfaces`, and the bank's paints of the sets the game draws (DRAWN_SETS), at the Texture quality chosen: now,
 * and again whenever the chosen quality changes, at a run or between runs (the load test's result, the first-start card,
 * the title's menu, a harness's preset), so a run's first ask finds its sets painted at its quality (ruling R12-1). On a
 * change, the old quality's sets still queued in the bank and asked for by nothing (Surfaces has moved on first) are
 * withdrawn, so a weak first start lowered to Low never paints High's before its own; one already at work finishes. A
 * change to anything else does nothing. Returns the unsubscribe.
 */
export function followTextureQuality(
  graphics: ChosenTextures, surfaces: Surfaces, bank: Pick<TextureBank, 'prepare' | 'withdraw'> | null,
): () => void {
  let q: Quality | null = null;
  const follow = (): void => {
    const now = graphics.chosen().textures, was = q;
    if (now === was) return;
    q = now;
    surfaces.setQuality(now);
    if (!bank) return;
    if (was !== null) for (const name of DRAWN_SETS) bank.withdraw(setKey(name, was));
    void bank.prepare(DRAWN_SETS.map((name) => setKey(name, now)));
  };
  follow();
  return graphics.subscribe(follow);
}

import * as THREE from 'three';
import { standIns, type Rgba, type SetSpec } from './paint/pbr';
import { setKey, setSpec, type Quality } from './paint/sets';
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
// - With no bank (Node, the line-up) a set keeps its stand-ins and nothing is painted (S5).
// - The texture objects are never replaced, and a landing, a new size or an upload again changes only the image (and
//   marks it for upload): what a material's builder sets on one (a clamped wrapT, a second UV set's channel) holds.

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

/** The anisotropy every set's textures ask for (three holds it to what the device can). */
export const SET_ANISOTROPY = 4;

/** One texture's share of a draw's UploadPacer budget: a map of 512 × 512 costs 1, and none costs under 0.25. */
export function uploadCost(w: number, h: number): number {
  return Math.max(0.25, (w * h) / (512 * 512));
}

interface Entry {
  readonly name: string;
  readonly set: SurfaceSet;
  /** The set's textures in the order of its maps in the bytes: albedo, then normal, then roughness. */
  readonly textures: readonly THREE.DataTexture[];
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

/** A 1 × 1 texture of one texel, set up as the painted texture that takes its place will be. */
function standIn(rgba: Rgba, colour: boolean, metres: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array(rgba), 1, 1);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = SET_ANISOTROPY;
  tex.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.repeat.set(1 / metres, 1 / metres);
  tex.needsUpdate = true;
  return tex;
}

const other = (q: Quality): Quality => (q === 'high' ? 'low' : 'high');

export class Surfaces {
  private readonly entries = new Map<string, Entry>();
  private readonly bank: TextureBank | null;
  /** The keys asked for this tick, for the one prepare at its end. */
  private readonly asking = new Set<PaintKey>();
  private askQueued = false;
  private readonly settledWaiters: (() => void)[] = [];
  /** Painted textures freed on the GPU, waiting in the pacer to be uploaded again. */
  private readonly again = new Set<THREE.DataTexture>();
  /** The keys reported on the console as failed: each once. */
  private readonly reported = new Set<PaintKey>();
  /** True while a texture frees its own GPU copy to take new bytes: not a run's end. */
  private swapping = false;
  private uploader: TextureUploader | null = null;

  /** `bank`: the session's by default; null for stand-ins only (S5). */
  constructor(private quality: Quality = 'high', bank: TextureBank | null = sessionBank()) {
    this.bank = bank;
  }

  /** The set of that name, the same object every time; its textures are its stand-ins until its paint is in. */
  set(name: string): SurfaceSet {
    let e = this.entries.get(name);
    if (!e) {
      const spec = setSpec(name);
      if (!spec) throw new Error(`no texture set is named ${name}`);
      e = this.make(name, spec);
      this.entries.set(name, e);
      this.want(e);
    }
    return e.set;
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

  private make(name: string, spec: SetSpec): Entry {
    const metres = spec.kind === 'card' ? 1 : spec.metres;
    const textures = standIns(spec).map((rgba, i) => standIn(rgba, i === 0 && !spec.data, metres));
    const set: SurfaceSet = {
      map: textures[0], normalMap: textures[1] ?? null, roughnessMap: textures[2] ?? null, metres,
      rough: spec.kind === 'card' ? 1 : spec.rough,
    };
    for (const tex of textures) tex.addEventListener('dispose', () => this.disposed(tex));
    return { name, set, textures, key: null, shown: null, left: 0, cancel: null, failed: null, landing: 0 };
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

  /** The key's bytes are in hand: each texture is given its part, through the pacer. */
  private land(e: Entry, key: PaintKey, bytes: Uint8Array<ArrayBuffer>): void {
    if (e.key !== key) return;
    e.cancel = null;
    const { w, h } = paintShape(key), part = w * h * 4, cost = uploadCost(w, h), landing = ++e.landing;
    e.left = e.textures.length;
    e.textures.forEach((tex, i) => {
      const data = bytes.subarray(i * part, (i + 1) * part);
      this.bank!.uploads.add((uploaded) => this.take(e, key, landing, tex, data, w, h, uploaded), cost);
    });
  }

  /**
   * A texture takes its part of the key's bytes and is uploaded: now, by the renderer, given one; else by the next draw
   * that shows it. Dropped if another landing (a quality change) has come since.
   */
  private take(
    e: Entry, key: PaintKey, landing: number, tex: THREE.DataTexture, data: Uint8Array<ArrayBuffer>, w: number, h: number,
    uploaded: () => void,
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
    tex.image = { data, width: w, height: h };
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
  private disposed(tex: THREE.DataTexture): void {
    if (this.swapping || !this.uploader || !this.bank || this.again.has(tex)) return;
    const { width, height } = tex.image;
    if (width * height <= 1) return; // a stand-in: three uploads it when it is next drawn
    this.again.add(tex);
    this.bank.uploads.add((uploaded) => {
      this.again.delete(tex);
      try {
        this.uploader?.initTexture(tex);
      } finally {
        uploaded();
        this.check();
      }
    }, uploadCost(width, height));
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

/** The session's surfaces, made at the first call on the session's bank (none in Node: stand-ins), at High until told. */
export function sessionSurfaces(): Surfaces {
  return (session ??= new Surfaces());
}

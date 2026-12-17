import * as THREE from 'three';
import type { Aware } from './gfx/aware';
import type { GraphicsValues } from './gfx/settings';
import type { TextureUploader } from './gfx/surfaces';
import { KIT_SLICE_MS, inflateIfGzip, yieldToBrowser, type YieldNow } from './kitLoad';
import { ATLAS_GRID, ROPE_CELL, atlasUv, decodePropsSteps, type PropId, type Props } from './propsFile';

// The hand tools reach the page after its first frame: the one props file (render/propsFile) fetched and inflated (the
// build gzips it, as the kit: 32% smaller though mostly JPEG), decoded in short steps with a turn for the browser each time KIT_SLICE_MS of
// work has passed, then one texture atlas and one material for every tool. Nothing waits on it: until it arrives nobody holds
// a tool, and a file that fails prints one warning and the game plays on.

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * The props at `url`, or null after one console.warn if they could not be had (not downloaded, an error status, not a
 * props file, a file cut off or corrupt, or the browser's turn failing): it never throws. `yieldNow` is awaited after a
 * step once the steps since the last yield have taken KIT_SLICE_MS (a single longer step yields right after it), never after
 * the last; `now` is the clock that times them.
 */
export async function loadProps(url: string, yieldNow: YieldNow = yieldToBrowser, now: () => number = () => performance.now()): Promise<Props | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} answered ${res.status}`);
    const steps = decodePropsSteps(new Uint8Array(await inflateIfGzip(await res.arrayBuffer()))); // the build gzips it (vite.config's kit-gzip)
    let sliceMs = 0;
    for (;;) {
      const start = now();
      const r = steps.next();
      sliceMs += now() - start;
      if (r.done) return r.value;
      if (sliceMs >= KIT_SLICE_MS) {
        sliceMs = 0;
        await yieldNow();
      }
    }
  } catch (e) {
    console.warn(`[shiftwall] the hand tools could not be loaded; the game plays on without them: ${messageOf(e)}`);
    return null;
  }
}

/** The atlas's size in px: 2048, or 1024 on Low. */
export type AtlasPx = 1024 | 2048;
const sizeFor = (textures: GraphicsValues['textures']): AtlasPx => (textures === 'low' ? 1024 : 2048);

/** What a block shows until its image has decoded, or if it never does: a neutral wood, never black. */
const BLANK = '#8a7a66';

/** The bell rope's colour, a warm hemp brown: the whole of ROPE_CELL, which no object is given, at either size. */
export const ROPE_COLOUR = '#9a7a50';

/**
 * Every tool's colour image in one texture, and the one material that draws them. The material exists at once, with a map
 * that fills in as each JPEG decodes (the browser decodes them off the main thread); each decoded image is drawn into its
 * block and closed at once, so only the JPEG bytes (Props.images) stay. A JPEG that will not decode, a canvas that cannot
 * be had, or a draw that throws warns once and leaves its block blank. The texture is 2048 px square, 1024 on Low
 * (`textures`, the setting a player changes for texture size): graphics() rebuilds it only when that size changes, decodes
 * the images again into the new canvas, disposes the old texture, and swaps it into the same material. three keys a program
 * on whether there is a map and not on which, so the swap compiles nothing and needs no needsUpdate. A decode that lands
 * after a newer build (or after dispose) is closed and dropped. Where there is no `document` (tests, node) the texture is
 * 1 x 1 and `size` still says what it would be.
 *
 * Uploading: the texture is marked for upload when it is built and once more when the last of its build's decodes has
 * landed (drawn, failed or dropped), never once an image, so a frame that draws a tool meanwhile uploads it no more
 * than twice a build. Given the renderer (uploadWith), it is uploaded then and there, off any tool's frame: at once,
 * at once after each rebuild, and once its build's images are all in. The props have no other user, so without it
 * the first frame to draw a tool would upload the whole atlas.
 */
export class PropsAtlas implements Aware {
  readonly material: THREE.MeshStandardMaterial;
  private px: AtlasPx;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private tex: THREE.Texture;
  private gen = 0;
  private gone = false;
  private warned = false;
  /** What uploads the texture now (the renderer), once uploadWith has given it. */
  private uploader: TextureUploader | null = null;
  /** The current build's decodes not landed yet (drawn, failed or dropped). */
  private landing = 0;
  private readonly cells = new Map<PropId, readonly [number, number, number]>();
  private readonly images: ReadonlyMap<PropId, Uint8Array>;

  constructor(props: Props, textures: GraphicsValues['textures'] = 'high') {
    this.px = sizeFor(textures);
    this.images = props.images;
    for (const e of props.entries) this.cells.set(e.id, e.cell);
    this.tex = this.build();
    this.material = new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.85, metalness: 0 });
    this.decodeAll();
  }

  /** The atlas's side in px. */
  get size(): AtlasPx {
    return this.px;
  }

  /**
   * `uploader` (the renderer) uploads the texture from now on: at once (here), after each rebuild, and once each build's
   * images are in. Nothing after dispose().
   */
  uploadWith(uploader: TextureUploader): void {
    if (this.gone) return;
    this.uploader = uploader;
    this.upload();
  }

  /** The graphics values changed: the atlas follows the texture size. Nothing after dispose(). */
  graphics(v: Readonly<GraphicsValues>): void {
    const px = sizeFor(v.textures);
    if (this.gone || px === this.px) return;
    this.px = px;
    const old = this.tex;
    this.tex = this.build();
    this.material.map = this.tex;
    old.dispose();
    this.decodeAll();
    this.upload(); // the new size's blank now, off any tool's frame; its images once they are in
  }

  /** Frees the texture, the material and the canvas; a decode still pending is closed when it lands. */
  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    this.tex.dispose();
    this.material.dispose();
    if (this.canvas) this.canvas.width = 0;
    this.canvas = this.ctx = null;
  }

  /** The texture uploaded now by the renderer given (uploadWith); three uploads only what changed since. A throw warns once. */
  private upload(): void {
    if (this.gone || this.uploader === null) return;
    try {
      this.uploader.initTexture(this.tex);
    } catch (e) {
      // The texture stays marked (three records an upload only once it is done), so the first draw that binds it tries again.
      this.warnOnce('the hand tools\' atlas could not be uploaded ahead; the first frame that draws a tool uploads it', e);
    }
  }

  /** One of build `gen`'s decodes has landed: once the last has, the texture is marked, and uploaded where it can be. */
  private landed(gen: number): void {
    if (this.gone || gen !== this.gen || --this.landing > 0) return;
    this.tex.needsUpdate = true;
    this.upload();
  }

  /** One warning for the atlas's life: `what` went wrong and what follows from it. */
  private warnOnce(what: string, e: unknown): void {
    if (this.warned) return;
    this.warned = true;
    console.warn(`[shiftwall] ${what}: ${messageOf(e)}`);
  }

  /**
   * An empty texture at the current size: a canvas filled with a neutral wood and the rope's cell with the rope's colour,
   * or 1 x 1 where there is no canvas to be had.
   */
  private build(): THREE.Texture {
    this.gen++;
    this.canvas = this.ctx = null;
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = this.px;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = BLANK;
        ctx.fillRect(0, 0, this.px, this.px);
        const s = this.px / ATLAS_GRID;
        ctx.fillStyle = ROPE_COLOUR;
        ctx.fillRect(ROPE_CELL[0] * s, ROPE_CELL[1] * s, s, s);
        this.canvas = canvas;
        this.ctx = ctx;
      } else {
        this.warnOnce('the hand tools\' atlas has no 2d canvas; everything in hand shows plain wood', 'getContext returned null');
      }
    }
    const tex = this.canvas ? new THREE.CanvasTexture(this.canvas) : new THREE.DataTexture(new Uint8Array([138, 122, 102, 255]), 1, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false; // the uvs are glTF's: v = 0 is the image's top, and atlas row 0 is drawn at the top
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * Every image decoded from its JPEG bytes and drawn into the current canvas (nothing where there is none); once the
   * last has landed, the texture is marked and uploaded (landed).
   */
  private decodeAll(): void {
    this.landing = 0;
    if (!this.ctx) return;
    const gen = this.gen;
    const fail = (e: unknown): void => this.warnOnce('a hand tool\'s image could not be decoded or drawn; its block stays plain wood', e);
    if (typeof createImageBitmap !== 'function') {
      return this.warnOnce('the hand tools\' images cannot be decoded here; every block stays plain wood', 'no createImageBitmap');
    }
    this.landing = this.images.size;
    for (const [id, bytes] of this.images) {
      createImageBitmap(new Blob([bytes as BlobPart], { type: 'image/jpeg' }))
        .then((bmp) => {
          try {
            if (!this.gone && gen === this.gen) this.paint(id, bmp);
          } finally {
            bmp.close(); // drawn or not, it is not kept
          }
        })
        .catch(fail)
        .then(() => this.landed(gen));
    }
  }

  /** Use the baked UV bounds for the image too. Stretching to the whole block
   * shifts fine texture islands by up to four texels on either side. */
  private paint(id: PropId, bmp: ImageBitmap): void {
    const cell = this.cells.get(id);
    if (!cell || !this.ctx) return;
    const [col, row, span] = cell;
    const x = atlasUv(0, col, span), y = atlasUv(0, row, span);
    const side = (atlasUv(1, col, span) - x) * this.px;
    this.ctx.drawImage(bmp, x * this.px, y * this.px, side, side);
  }
}

// ---- who hears

type Listener = (p: Props, atlas: PropsAtlas) => void;
const listeners: Listener[] = [];
let loaded: { props: Props; atlas: PropsAtlas } | null = null;
let started: Promise<void> | null = null;

function call(cb: Listener, l: { props: Props; atlas: PropsAtlas }): void {
  try {
    cb(l.props, l.atlas);
  } catch (e) {
    console.error('[shiftwall] a hand-tool listener failed:', e); // one listener's fault stops no other, and not the game
  }
}

/**
 * `cb` is called once when the props are loaded and their atlas built, or at once if they already are. It costs nothing
 * per frame. Returns what takes `cb` off the list before then (a run disposed while the file is still coming, or after
 * it failed, is not kept alive by its listener); after the call it does nothing.
 */
export function onProps(cb: Listener): () => void {
  if (loaded) {
    call(cb, loaded);
    return () => {};
  }
  listeners.push(cb);
  return () => {
    const i = listeners.indexOf(cb);
    if (i >= 0) listeners.splice(i, 1);
  };
}

/**
 * Starts the load, once (a second call is the same load): the page calls it after its first frame, never at the top of the
 * module. `textures` says which size the atlas starts at, read when the file has arrived. A failed load calls nobody.
 */
export function startProps(url: string, textures: () => GraphicsValues['textures'], yieldNow: YieldNow = yieldToBrowser): Promise<void> {
  started ??= loadProps(url, yieldNow).then((props) => {
    if (!props) return;
    try {
      loaded = { props, atlas: new PropsAtlas(props, textures()) };
    } catch (e) {
      console.warn(`[shiftwall] the hand tools' atlas could not be built; the game plays on without them: ${messageOf(e)}`);
      return;
    }
    for (const cb of listeners.splice(0)) call(cb, loaded);
  });
  return started;
}

import * as THREE from 'three';
import type { Aware } from './gfx/aware';
import type { GraphicsValues } from './gfx/settings';
import { KIT_SLICE_MS, yieldToBrowser, type YieldNow } from './kitLoad';
import { ATLAS_GRID, decodePropsSteps, type PropId, type Props } from './propsFile';

// The hand tools reach the page after its first frame: the one props file (render/propsFile) fetched as it is (it is
// mostly JPEG, so the build does not gzip it), decoded in short steps with a turn for the browser each time KIT_SLICE_MS of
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
    const steps = decodePropsSteps(new Uint8Array(await res.arrayBuffer()));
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

/**
 * Every tool's colour image in one texture, and the one material that draws them. The material exists at once, with a map
 * that fills in as each JPEG decodes (the browser decodes them off the main thread); a JPEG that will not decode warns once
 * and leaves its block blank. The texture is 2048 px square, 1024 on Low (`textures`, the setting a player changes for texture
 * size): graphics() rebuilds it only when that size changes, disposes the old texture, and swaps it into the same material.
 * three keys a program on whether there is a map and not on which, so the swap compiles nothing and needs no needsUpdate.
 * Where there is no `document` (tests, node) the texture is 1 x 1 and `size` still says what it would be.
 */
export class PropsAtlas implements Aware {
  readonly material: THREE.MeshStandardMaterial;
  private px: AtlasPx;
  private canvas: HTMLCanvasElement | null = null;
  private tex: THREE.Texture;
  private readonly cells = new Map<PropId, readonly [number, number, number]>();
  private readonly bitmaps = new Map<PropId, ImageBitmap>();
  private warned = false;

  constructor(props: Props, textures: GraphicsValues['textures'] = 'high') {
    this.px = sizeFor(textures);
    for (const e of props.entries) this.cells.set(e.id, e.cell);
    this.tex = this.build();
    this.material = new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.85, metalness: 0 });
    for (const [id, bytes] of props.images) this.decode(id, bytes);
  }

  /** The atlas's side in px. */
  get size(): AtlasPx {
    return this.px;
  }

  /** The graphics values changed: the atlas follows the texture size. */
  graphics(v: Readonly<GraphicsValues>): void {
    const px = sizeFor(v.textures);
    if (px === this.px) return;
    this.px = px;
    const old = this.tex;
    this.tex = this.build();
    this.material.map = this.tex;
    old.dispose();
  }

  /** A texture at the current size, with every image that has decoded already in its block. */
  private build(): THREE.Texture {
    this.canvas = null;
    const drawn = typeof document !== 'undefined' && this.makeCanvas();
    const tex = drawn ? new THREE.CanvasTexture(this.canvas!) : new THREE.DataTexture(new Uint8Array([138, 122, 102, 255]), 1, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false; // the uvs are glTF's: v = 0 is the image's top, and atlas row 0 is drawn at the top
    tex.needsUpdate = true;
    this.tex = tex;
    if (drawn) for (const id of this.bitmaps.keys()) this.paint(id);
    return tex;
  }

  private makeCanvas(): boolean {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = this.px;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    ctx.fillStyle = BLANK;
    ctx.fillRect(0, 0, this.px, this.px);
    this.canvas = canvas;
    return true;
  }

  /** The image `id`'s JPEG decoded and drawn, when it is; a failure warns once and leaves the block blank. */
  private decode(id: PropId, bytes: Uint8Array): void {
    if (typeof document === 'undefined') return;
    const fail = (e: unknown): void => {
      if (this.warned) return;
      this.warned = true;
      console.warn(`[shiftwall] a hand tool's image could not be decoded; its block stays blank: ${messageOf(e)}`);
    };
    if (typeof createImageBitmap !== 'function') return fail('no createImageBitmap');
    createImageBitmap(new Blob([bytes as BlobPart], { type: 'image/jpeg' })).then((bmp) => {
      this.bitmaps.set(id, bmp);
      this.paint(id);
    }, fail);
  }

  /** Draws image `id` to fill its whole block of the current canvas (the uvs keep their own inset), and has the texture uploaded again. */
  private paint(id: PropId): void {
    const bmp = this.bitmaps.get(id), cell = this.cells.get(id);
    const ctx = this.canvas?.getContext('2d');
    if (!bmp || !cell || !ctx) return;
    const s = this.px / ATLAS_GRID;
    ctx.drawImage(bmp, cell[0] * s, cell[1] * s, cell[2] * s, cell[2] * s);
    this.tex.needsUpdate = true;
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

/** `cb` is called once when the props are loaded and their atlas built, or at once if they already are. It costs nothing per frame. */
export function onProps(cb: Listener): void {
  if (loaded) call(cb, loaded);
  else listeners.push(cb);
}

/**
 * Starts the load, once (a second call is the same load): the page calls it after its first frame, never at the top of the
 * module. `textures` says which size the atlas starts at, read when the file has arrived. A failed load calls nobody.
 */
export function startProps(url: string, textures: () => GraphicsValues['textures'], yieldNow: YieldNow = yieldToBrowser): Promise<void> {
  started ??= loadProps(url, yieldNow).then((props) => {
    if (!props) return;
    loaded = { props, atlas: new PropsAtlas(props, textures()) };
    for (const cb of listeners.splice(0)) call(cb, loaded);
  });
  return started;
}

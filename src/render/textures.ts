import * as THREE from 'three';
import { PAINT_FLAT, PAINT_SIZE, paintAll, type PaintName } from './gfx/painters';
import { sessionBank } from './gfx/textureBank';

/**
 * The legacy textures still worn: the grooves, the Yard's grass, a burrow's mark, the ivy and a page. The legacy stone and
 * floor are neither built nor painted: look C's sets (gfx/surfaces) dress the maze, and nothing wears them (s3 ledger 204).
 */
export interface Textures {
  grass: THREE.Texture;
  groove: THREE.Texture;
  /** A Husk burrow's mark on the floor, on a transparent ground (M10). */
  burrow: THREE.Texture;
  vine: THREE.Texture;
  paper: THREE.Texture;
}

/** Metres of surface one repeat covers; maze.ts maps its UVs with these. */
export const TEXTURE_METRES = { stone: 4, floor: 4, grass: 2, groove: 2 } as const;

/**
 * Every texture is painted procedurally into RGBA bytes (gfx/painters), so the same pixels come out in the browser
 * (as a CanvasTexture) and in Node, where there is no canvas (as a DataTexture). The page paints them from its start
 * (gfx/textureBank), so a run that starts once they are in has them at once. With no bank (Node, the dev line-up) they
 * are painted here and now. A run that starts sooner gets each texture in its stand-in colour, at its size, and the
 * pixels when they come, two textures a draw (the bank's UploadPacer): a run's start never waits on painting.
 */
export function makeTextures(): Textures {
  return {
    grass: bankTexture('grass', true),
    groove: bankTexture('groove', true),
    burrow: bankTexture('burrow', false),
    vine: bankTexture('vine', false),
    paper: bankTexture('paper', false),
  };
}

function bankTexture(name: PaintName, repeat: boolean): THREE.Texture {
  const bank = sessionBank();
  const data = bank ? bank.ready(name) : paintAll(name);
  const tex = toTexture(data, name, repeat);
  if (!data && bank) bank.whenReady(name, (painted) => bank.uploads.add((uploaded) => takePixels(tex, painted, uploaded)));
  return tex;
}

/** A texture of `name`'s size holding `data`, or (null) its stand-in colour. */
function toTexture(data: Uint8Array<ArrayBuffer> | null, name: PaintName, repeat: boolean): THREE.Texture {
  const { w, h } = PAINT_SIZE[name];
  let tex: THREE.Texture;
  if (typeof document === 'undefined') {
    tex = new THREE.DataTexture(data ?? flatBytes(PAINT_FLAT[name], w * h), w, h);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
  } else {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    if (data) ctx.putImageData(new ImageData(new Uint8ClampedArray(data.buffer), w, h), 0, 0);
    else {
      const [r, g, b, a] = PAINT_FLAT[name];
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${a / 255})`;
      ctx.fillRect(0, 0, w, h);
    }
    tex = new THREE.CanvasTexture(canvas);
  }
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * A texture that started in its stand-in colour takes its painted bytes, for the next draw that shows it to upload;
 * `uploaded` is called once that upload is done (three calls onUpdate after it uploads a texture).
 */
function takePixels(tex: THREE.Texture, data: Uint8Array<ArrayBuffer>, uploaded: () => void): void {
  if (typeof document === 'undefined') {
    (tex.image as { data: Uint8Array }).data.set(data);
  } else {
    const canvas = tex.image as HTMLCanvasElement;
    canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data.buffer), canvas.width, canvas.height), 0, 0);
  }
  tex.onUpdate = () => {
    tex.onUpdate = null;
    uploaded();
  };
  tex.needsUpdate = true;
}

/** `texels` RGBA texels of one colour. */
function flatBytes([r, g, b, a]: readonly number[], texels: number): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(texels * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = a;
  }
  return data;
}

import * as THREE from 'three';
import { paintAll } from './gfx/painters';

export interface Textures {
  stone: THREE.Texture;
  floor: THREE.Texture;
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
 * (as a CanvasTexture) and in Node, where there is no canvas (as a DataTexture).
 */
export function makeTextures(): Textures {
  return {
    stone: toTexture(paintAll('stone'), 512, 512, true),
    floor: toTexture(paintAll('floor'), 512, 512, true),
    grass: toTexture(paintAll('grass'), 256, 256, true),
    groove: toTexture(paintAll('groove'), 128, 128, true),
    burrow: toTexture(paintAll('burrow'), 256, 256, false),
    vine: toTexture(paintAll('vine'), 256, 512, false),
    paper: toTexture(paintAll('paper'), 256, 256, false),
  };
}

function toTexture(data: Uint8Array<ArrayBuffer>, w: number, h: number, repeat: boolean): THREE.Texture {
  let tex: THREE.Texture;
  if (typeof document === 'undefined') {
    tex = new THREE.DataTexture(data, w, h);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
  } else {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data.buffer), w, h), 0, 0);
    tex = new THREE.CanvasTexture(canvas);
  }
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

import * as THREE from 'three';
import { TROD_TEXELS, stampTrodden, type TreadPoint } from './pure/trodden';

// The trodden mask: the guide trail's worn path through the yard's grass (lane trodden). One R8 DataTexture for the
// session, TROD_TEXELS a side over MASK_SPAN (1.25 m a texel, 16 KB), made at the first call and never freed; it starts
// all none, so nothing is trodden. The grass binds it as `uTrod` from its build (grass.ts), always the same texture, so
// its program never changes. Its one writer is the guide trail (render/guideTrail), which calls treadPath when it lays
// its prints afresh (at most twice a second) and when it is hidden, pathless or freed (count 0): the stamp is made
// again (pure/trodden), and the texture is sent up only when its bytes change. Nothing here runs per frame, and the
// re-lay makes nothing.

interface Trodden {
  readonly texture: THREE.DataTexture;
  /** The texture's own bytes, as last sent up. */
  readonly shown: Uint8Array;
  /** The next stamp, made here before it is compared with the shown one. */
  readonly next: Uint8Array;
  /** Both, as 32-bit words, to compare them a word at a time. */
  readonly shownWords: Uint32Array;
  readonly nextWords: Uint32Array;
}

let session: Trodden | null = null;

function made(): Trodden {
  if (session !== null) return session;
  const shown = new Uint8Array(TROD_TEXELS * TROD_TEXELS), next = new Uint8Array(shown.length);
  const texture = new THREE.DataTexture(shown, TROD_TEXELS, TROD_TEXELS, THREE.RedFormat, THREE.UnsignedByteType);
  texture.name = 'trodden';
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter; // no mipmaps: the grass samples it at level 0, at each blade's foot
  texture.generateMipmaps = false;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true; // all none, sent up at its first draw (the build's warm draw), and again after a lost context
  session = { texture, shown, next, shownWords: new Uint32Array(shown.buffer), nextWords: new Uint32Array(next.buffer) };
  return session;
}

/** The session's trodden mask, the same texture for good: the grass's `uTrod`. */
export function troddenMask(): THREE.DataTexture {
  return made().texture;
}

// ---- the re-lay path
/**
 * The trail's prints now: the first `count` of `prints` tread the grass, and nothing else does (count 0 clears it). The
 * mask is sent up only when its bytes differ from the last stamp's. Returns whether they did. Makes nothing.
 */
export function treadPath(prints: ArrayLike<TreadPoint>, count: number): boolean {
  const t = made();
  stampTrodden(t.next, prints, count);
  const a = t.nextWords, b = t.shownWords;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (i === a.length) return false; // the same texels: nothing to send
  t.shown.set(t.next);
  t.texture.needsUpdate = true;
  return true;
}
// ---- end of the re-lay path

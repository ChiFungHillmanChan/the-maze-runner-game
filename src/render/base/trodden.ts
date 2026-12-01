import * as THREE from 'three';
import { TROD_TEXELS, stampTrodden, type TreadPoint } from './pure/trodden';
import { groundWear } from './pure/wear';

// The trodden mask: the yard's worn ground, where its people walk and where the guide trail runs (lane trodden). One R8
// DataTexture for the session, TROD_TEXELS a side over MASK_SPAN (0.625 m a texel, 64 KB), made at the first call and
// never freed; it starts all none, so nothing is trodden. The grass binds it as `uTrod` from its build (grass.ts), always
// the same texture, so its program never changes. It has two writers. The base's build (compose.ts) lays the yard's own
// ground (wearYard: the people's wear, and the bare ground and its verge), once a session: the base every stamp starts
// from. The yard's plane reads it too, to show the earth (ground.ts). The guide trail (render/guideTrail) calls
// treadPath when it lays its prints afresh (at most twice a second) and when it is hidden, pathless or freed (count 0):
// the stamp is made again over that base (pure/trodden), and the texture is sent up only when its bytes change. Nothing
// here runs per frame, and the re-lay makes nothing.

interface Trodden {
  readonly texture: THREE.DataTexture;
  /** The texture's own bytes, as last sent up. */
  readonly shown: Uint8Array;
  /** The next stamp, made here before it is compared with the shown one. */
  readonly next: Uint8Array;
  /** The yard's own wear, which every stamp starts from: none until wearYard lays it. */
  readonly base: Uint8Array;
  /** Both, as 32-bit words, to compare them a word at a time. */
  readonly shownWords: Uint32Array;
  readonly nextWords: Uint32Array;
}

let session: Trodden | null = null;
/** Whether the people's wear is laid in the session's base. */
let worn = false;

function made(): Trodden {
  if (session !== null) return session;
  const shown = new Uint8Array(TROD_TEXELS * TROD_TEXELS), next = new Uint8Array(shown.length), base = new Uint8Array(shown.length);
  const texture = new THREE.DataTexture(shown, TROD_TEXELS, TROD_TEXELS, THREE.RedFormat, THREE.UnsignedByteType);
  texture.name = 'trodden';
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter; // no mipmaps: the grass samples it at level 0, at each blade's foot
  texture.generateMipmaps = false;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true; // all none, sent up at its first draw (the build's warm draw), and again after a lost context
  session = { texture, shown, next, base, shownWords: new Uint32Array(shown.buffer), nextWords: new Uint32Array(next.buffer) };
  return session;
}

/** The session's trodden mask, the same texture for good: the grass's `uTrod`. */
export function troddenMask(): THREE.DataTexture {
  return made().texture;
}

let unworn: THREE.DataTexture | null = null;

/**
 * A mask of no wear, one texel, the same for the session: for a draw of the grass that must not show the yard's own
 * (Auto's load test, which has to time the same grass whenever it runs, before a base is built or after).
 */
export function unwornMask(): THREE.DataTexture {
  if (unworn !== null) return unworn;
  unworn = new THREE.DataTexture(new Uint8Array(1), 1, 1, THREE.RedFormat, THREE.UnsignedByteType);
  unworn.name = 'unworn';
  unworn.magFilter = unworn.minFilter = THREE.LinearFilter;
  unworn.generateMipmaps = false;
  unworn.colorSpace = THREE.NoColorSpace;
  unworn.needsUpdate = true;
  return unworn;
}

/**
 * Lays the yard's own ground (pure/wear's groundWear: the people's wear, the bare ground and its verge) as the mask's
 * base, once a session: the first base built does it, and a later run's finds it laid. What the trail has trodden
 * already stays over it. It reads everyone's days and the grass's share at every texel, so it is for a build, never a
 * frame.
 */
export function wearYard(): void {
  if (worn) return;
  worn = true;
  const t = made();
  groundWear(t.base);
  for (let i = 0; i < t.base.length; i++) if (t.base[i] > t.shown[i]) t.shown[i] = t.base[i];
  t.texture.needsUpdate = true;
}

// ---- the re-lay path
/**
 * The trail's prints now: the first `count` of `prints` tread the grass over the yard's own wear, and nothing else does
 * (count 0 leaves that wear alone). The mask is sent up only when its bytes differ from the last stamp's. Returns
 * whether they did. Makes nothing.
 */
export function treadPath(prints: ArrayLike<TreadPoint>, count: number): boolean {
  const t = made();
  stampTrodden(t.next, prints, count, t.base);
  const a = t.nextWords, b = t.shownWords;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (i === a.length) return false; // the same texels: nothing to send
  t.shown.set(t.next);
  t.texture.needsUpdate = true;
  return true;
}
// ---- end of the re-lay path

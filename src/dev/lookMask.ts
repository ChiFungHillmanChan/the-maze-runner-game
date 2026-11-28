import * as THREE from 'three';

// The maze look page's mask render (stage 5 Task 8, fix round 1): one extra draw of an exhibit's object alone, flat white
// on black, everything else left out by layer, so a region can be read on that object's own silhouette (regions.ts's
// maskStats), not on a rect's ellipse. The story's core crystal is read so, under its additive glow card (C4, H13).

/** The layer a mask draws: nothing the game builds is on it. */
export const MASK_LAYER = 31;

/** The object at `path` under `root`: each name looked for among the last one's descendants. Null when one is missing. */
export function maskObject(root: THREE.Object3D, path: readonly string[]): THREE.Object3D | null {
  let o: THREE.Object3D | undefined = root;
  for (const name of path) {
    o = o.getObjectByName(name);
    if (!o) return null;
  }
  return o;
}

/** The meshes a mask of `o` draws: `o` and every mesh under it. */
export function maskMeshes(o: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  o.traverse((c) => { if ((c as THREE.Mesh).isMesh) out.push(c as THREE.Mesh); });
  return out;
}

/** Puts `meshes` on MASK_LAYER as well as their own layers; returns the undo. */
export function onMaskLayer(meshes: readonly THREE.Mesh[]): () => void {
  const was = meshes.map((m) => m.layers.isEnabled(MASK_LAYER));
  for (const m of meshes) m.layers.enable(MASK_LAYER);
  return () => meshes.forEach((m, i) => { if (!was[i]) m.layers.disable(MASK_LAYER); });
}

/**
 * Mask renders the frame's size, into a target of its own (the canvas is left as drawn). Each read draws only the meshes
 * it is given, flat white on black with no fog, background or shadow update, through the camera's own projection, then
 * puts back everything it changed: the camera's layers, the scene's override material and background, the renderer's
 * target, clear colour and shadow update.
 */
export class MaskPass {
  private readonly target = new THREE.WebGLRenderTarget(1, 1);
  private readonly white = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, side: THREE.DoubleSide, toneMapped: false });
  private rgba = new Uint8Array(4);

  constructor(private readonly renderer: THREE.WebGLRenderer) {}

  /** `meshes` alone as `camera` sees them in `scene`: a w × h mask, one byte a pixel (1 in), rows top-down. */
  read(scene: THREE.Scene, camera: THREE.Camera, meshes: readonly THREE.Mesh[]): Uint8Array {
    const r = this.renderer, { width: w, height: h } = r.domElement;
    if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h);
    if (this.rgba.length !== 4 * w * h) this.rgba = new Uint8Array(4 * w * h);
    const undo = onMaskLayer(meshes);
    const layers = camera.layers.mask, override = scene.overrideMaterial, background = scene.background;
    const before = r.getRenderTarget(), clear = r.getClearColor(new THREE.Color()), alpha = r.getClearAlpha();
    const shadows = r.shadowMap.autoUpdate;
    try {
      camera.layers.set(MASK_LAYER);
      scene.overrideMaterial = this.white;
      scene.background = null;
      r.shadowMap.autoUpdate = false;
      r.setRenderTarget(this.target);
      r.setClearColor(0x000000, 1);
      r.clear();
      r.render(scene, camera);
      r.readRenderTargetPixels(this.target, 0, 0, w, h, this.rgba);
    } finally {
      camera.layers.mask = layers;
      scene.overrideMaterial = override;
      scene.background = background;
      r.shadowMap.autoUpdate = shadows;
      r.setClearColor(clear, alpha);
      r.setRenderTarget(before);
      undo();
    }
    const mask = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) if (this.rgba[4 * (y * w + x)] > 127) mask[(h - 1 - y) * w + x] = 1; // the target's rows are bottom-up
    }
    return mask;
  }

  dispose(): void {
    this.target.dispose();
    this.white.dispose();
  }
}

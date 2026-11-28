import type * as THREE from 'three';
import type { GraphicsValues } from '../render/gfx/settings';

// The types of the look page's exhibits (src/dev/exhibits/*.ts, each file's default export an Exhibit). Types alone, so
// the pure helpers in look.ts need not name three or the render layer.

/** What the page tells an exhibit as it builds: the graphics values the view is drawn at. */
export interface LookContext {
  readonly values: Readonly<GraphicsValues>;
}

export interface Exhibit {
  /** The file's name, and the prefix of its views. */
  readonly name: string;
  readonly eye: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  build(ctx: LookContext): THREE.Object3D;
  /**
   * Resolves once whatever the last build() started (a fetch, a decode) is in or has failed; the page waits for it, as
   * for the texture sets, before the exhibit's first shot. None: build() starts nothing.
   */
  settled?(): Promise<unknown>;
}

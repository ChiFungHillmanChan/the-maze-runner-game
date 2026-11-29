import type * as THREE from 'three';
import type { GraphicsValues } from '../render/gfx/settings';

// The types of the look page's exhibits (src/dev/exhibits/*.ts, each file's default export an Exhibit). Types alone, so
// the pure helpers in look.ts need not name three or the render layer.

/** What the page tells an exhibit as it builds: the graphics values the view is drawn at. */
export interface LookContext {
  readonly values: Readonly<GraphicsValues>;
}

/** A box in the world whose pixels the page measures at each shot. */
export interface LookRegion {
  readonly name: string;
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
  /**
   * Read as the ellipse inscribed in the box's rect on the screen (regions.ts's discStats), not the whole rect: a sphere's
   * disc, such as the Husk's core (C4). None: the whole rect.
   */
  readonly disc?: true;
  /**
   * Read only where the object at this path of names under the exhibit's root draws, less a 1 px rim: one extra render of
   * that object alone (lookMask.ts), its pixels read by regions.ts's maskStats, with its centre pixel at the object's
   * origin. The box still bounds the read on the screen. For a shape no box's ellipse fits: the story's core crystal (C4).
   */
  readonly mask?: readonly string[];
}

export interface Exhibit {
  /** The file's name, and the prefix of its views. */
  readonly name: string;
  readonly eye: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  /** The camera's vertical field of view, in degrees; VIEW_FOV when absent. */
  readonly fov?: number;
  /**
   * Boxes in the world the maze look page measures at each shot (src/dev/regions.ts): the SHOT line gains
   * `regions: { [name]: {mean, p10, rgb, px} | null }`, null for a region with no pixels in the frame. None: the line is as ever.
   */
  readonly regions?: readonly LookRegion[];
  build(ctx: LookContext): THREE.Object3D;
  /**
   * Resolves once whatever the last build() started (a fetch, a decode) is in or has failed; the page waits for it, as
   * for the texture sets, before the exhibit's first shot. None: build() starts nothing.
   */
  settled?(): Promise<unknown>;
}

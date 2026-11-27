import type { GraphicsValues } from './settings';

// What the frame's finish does at given graphics values: whether the scene is drawn straight to the screen or into the
// scene target for the passes to finish, and what runs there. Pure, so it runs in Node: no three.js, no DOM. The
// route follows the values chosen (the saved ones with this session's lowering), so a keep-smooth step never changes
// it and never recompiles; what runs on it follows the values drawn, so a step only turns a pass off (ruling R5).

/** 'direct': the scene is drawn to the canvas, with no passes (Low). 'passes': into the scene target, then finished. */
export type Route = 'direct' | 'passes';

export interface FinishPlan {
  route: Route;
  /** The scene target's MSAA samples: 4 with Smoothing, else 0. Always 0 on the direct route. */
  samples: 0 | 4;
  /** Soft corner shadows (GTAO) run. */
  ao: boolean;
  /** Glow & colour runs. */
  glow: boolean;
  /** The scene target is half-float; false, it is 8-bit (a device without half-float targets, R2-2). False on direct. */
  float: boolean;
}

/** Straight to the screen, with nothing to finish: what Low draws, and where a Finish starts. */
export const DIRECT_PLAN: Readonly<FinishPlan> = { route: 'direct', samples: 0, ao: false, glow: false, float: false };

/**
 * `chosen` picks the route, `v` picks what runs on it. `floatTargets`: the device can draw into half-float targets.
 * Without them the passes cannot run, and only Smoothing takes the scene target, an 8-bit one: the WebGL context is
 * never multisampled (R6), so Smoothing has no other way in (R2-2).
 */
export function finishPlan(v: Readonly<GraphicsValues>, chosen: Readonly<GraphicsValues>, floatTargets: boolean): FinishPlan {
  const samples = v.smoothing ? 4 : 0;
  if (!floatTargets) return chosen.smoothing ? { route: 'passes', samples, ao: false, glow: false, float: false } : { ...DIRECT_PLAN };
  if (!chosen.ao && !chosen.glow && !chosen.smoothing) return { ...DIRECT_PLAN };
  return { route: 'passes', samples, ao: v.ao, glow: v.glow, float: true };
}

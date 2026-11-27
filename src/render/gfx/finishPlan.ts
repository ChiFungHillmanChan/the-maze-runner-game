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
  /**
   * The scene target is half-float: always, on the passes route. A device without half-float targets draws direct
   * (R4-A2), as an 8-bit linear target would clip before the tone mapping. False on direct.
   */
  float: boolean;
}

/** Straight to the screen, with nothing to finish: what Low draws, and where a Finish starts. */
export const DIRECT_PLAN: Readonly<FinishPlan> = { route: 'direct', samples: 0, ao: false, glow: false, float: false };

/**
 * `chosen` picks the route, `v` picks what runs on it. `floatTargets`: the device can draw into half-float targets.
 * Without them it draws straight to the screen whatever the values (R4-A2): the scene target holds linear light, and
 * an 8-bit one clips at 1.0 before OutputPass tone-maps it (a sunlit white would show 0.85 to 0.93, Low 0.97 to 0.99).
 * So on such a device Smoothing has no effect: the WebGL context is never multisampled (R6).
 */
export function finishPlan(v: Readonly<GraphicsValues>, chosen: Readonly<GraphicsValues>, floatTargets: boolean): FinishPlan {
  if (!floatTargets) return { ...DIRECT_PLAN };
  const samples = v.smoothing ? 4 : 0;
  if (!chosen.ao && !chosen.glow && !chosen.smoothing) return { ...DIRECT_PLAN };
  return { route: 'passes', samples, ao: v.ao, glow: v.glow, float: true };
}

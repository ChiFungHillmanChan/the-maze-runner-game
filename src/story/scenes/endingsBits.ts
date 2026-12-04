import { CONFIG } from '../../config';
import { BASE_PROPS } from '../../core/baseLayout';
import { ROSTER_START } from '../../people/roster';
import type { At, AtRef, SceneCue } from '../scene';

// The pieces the Stay and Dev endings' scenes share (beta stage 12, endingsStay / endingsDev). Every scene is placed
// from the anchors its ending's site gives (game/lastNights siteFor: `exit` and `beyond` from the `// TODO` cell,
// `site` your room's wake spot facing out of it, `gone` and `crowd` from the roster) and from the base's own places,
// never from the player's spot: each ends in black, and the ending goes on from there. The dev speaks only as the dev
// (a `dev` cue, typed in their caption); nobody narrates.

/** A point by the exit door in the `// TODO` cell: `fwd` m out past its line (inside is minus), `right` across, `up` high. */
export const door = (fwd: number, right = 0, up?: number, turn?: number): At => ({ ref: 'exit', fwd, right, up, turn });
/** A point on the landing beyond the door: `fwd` m further out than its anchor 8 m from the door. */
export const grass = (fwd: number, right = 0, up?: number): At => ({ ref: 'beyond', fwd, right, up });
/**
 * A point in your room, from where you wake facing out of its open front (core/baseLayout ROOM_WAKE): the room runs
 * 3 m behind that (`fwd` down to -3), 2 m either side, and the bedroll lies across it by the back wall (`fwd` -2.6).
 */
export const room = (fwd: number, right = 0, up?: number, turn?: number): At => ({ ref: 'site', fwd, right, up, turn });
/** A seat of the fire's ring (twenty, every other on the outer radius, all facing the flames, 2.6 m ahead of seat 0). */
export const fire = (slot: number): AtRef => ({ place: 'campfire', slot });
/** The flames, as a camera looks at them. */
export const FLAMES: At = { ref: fire(0), fwd: 2.6, up: 0.6 };
/** A place in the cookhouse's eating arc (rows 3, 4.5, 6 m out of its door; six to a row), facing its door. */
export const arc = (slot: number): AtRef => ({ place: 'cookhouse', slot });

/** The lift's rim (people/places: its south slot, facing south) and the hatch's middle, BACK m behind it. */
export const RIM: AtRef = { place: 'cage', slot: 0 };
const HATCH = BASE_PROPS.find((p) => p.id === 'cage')!;
export const BACK = HATCH.d / 2 + 0.7;

/** The ten of the roster as the run started, in the board's order. A scene names them; its site's `gone` drops the absent. */
export const TEN = ROSTER_START;

/** From black at the start, over `over` s. */
export const fromBlack = (over = 0.8): SceneCue[] => [
  { t: 0, kind: 'fade', to: 1, over: 0 },
  { t: 0.05, kind: 'fade', to: 0, over },
];
/** To black from `t`, done by the scene's end: the black after it is a cut. */
export const toBlack = (t: number, over: number): SceneCue => ({ t, kind: 'fade', to: 1, over });
/** A line the dev types at `t` (its id `end.<ending>.<n>`, the line's index in S5), when `only` holds. */
export const dev = (t: number, id: string, text: string, only?: string): SceneCue => ({ t, kind: 'dev', id, text, ...(only ? { only } : {}) });
/** Special screen `id` put in `state` at `t` (`off` takes it down). */
export const screen = (t: number, id: string, state = 'on'): SceneCue => ({ t, kind: 'screen', id, state });

/** The shaft taken down again at `t`, once the car is up. */
export const shaftOff = (t: number): SceneCue => ({ t, kind: 'prop', id: 'shaft', state: 'off', at: { ref: 'cage' } });
/** The lift rising one last time, empty, from `t` over `over` s, filmed from the rim; its hatch opens at the top. */
export const cageRises = (t: number, over: number): SceneCue[] => [
  { t, kind: 'prop', id: 'shaft', state: 'on', at: { ref: 'cage' } },
  { t, kind: 'prop', id: 'cage', state: 'rising', over },
  { t: t + over - CONFIG.CAGE.hatch - 0.2, kind: 'prop', id: 'cage', state: 'open' },
  { t: t + 0.1, kind: 'sound', id: 'cageLift' },
];
/** Looking down into the hatch from beside the rim, `up` m over the ground. */
export const OVER_HATCH: { eye: At; look: At } = {
  eye: { ref: RIM, fwd: 1.6, right: 0.8, up: 2.4 },
  look: { ref: RIM, fwd: -BACK, up: -1.2 },
};

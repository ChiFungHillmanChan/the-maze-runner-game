import type { Sky } from '../sky';

// The grey zone's light (beta stage 09, spec §10.1): no sky, a flat grey all round, no sun (nothing out there casts a
// shadow), and the fog that same grey, so the grid floor goes on until it is the grey. It never changes with the hour:
// there is no time out here, though the maze's clock keeps running. Game applies it instead of the hour's sky while the
// eye is out there (story/grey isGray), with the sky dome hidden and the fog held at the Sky's own colour (keepSkyFog).

/** The grey: the background and the fog's colour, so whatever the fog swallows is the background exactly. */
export const GREY = 0x9a9ca1;
/** How far the fog lets you see out there (m): by then the floor's grid is gone into the grey. */
export const GREY_FOG = 140;
/** The camera's far plane out there (m): far enough for the worlds' glowing cubes, which take no fog, from the wall. */
export const GREY_FAR = 1000;

/**
 * The grey's Sky. Its sun is under the ground and dark: no sun out there, so no shadow, and the finish takes no light
 * share from it (gfx/finishPasses lightShare): no soft corner shadows (AO) round your outline, no vignette on the flat grey.
 */
export const GREY_SKY: Readonly<Sky> = Object.freeze({
  sunDir: Object.freeze({ x: 0, y: -1, z: 0 }),
  sunColor: 0xffffff,
  sunIntensity: 0,
  ambient: 1,
  fogColor: GREY,
  fogFar: GREY_FOG,
  background: GREY,
  exposure: 1,
  env: 0,
  night: 0,
  isMoon: false,
});

/** What the camera sees past the fog out there (as skyView's): the far plane, and the background, the grey. */
export const GREY_VIEW: Readonly<{ far: number; background: number }> = Object.freeze({ far: GREY_FAR, background: GREY });

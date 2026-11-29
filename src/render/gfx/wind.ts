// The wind of the base's plants: one time uniform for the session, which every wind-bent shader reads, and the GLSL that
// turns a world position and that time into a bend. No allocation per frame: the page or the game sets the time.

/** The session's wind. `uTime` is one object for good: materials hold it by reference. */
export const WIND: { readonly uTime: { value: number } } = { uTime: { value: 0 } };

/** Sets the wind's time, in seconds. */
export function setWindTime(seconds: number): void {
  WIND.uTime.value = seconds;
}

/**
 * `float windAt(vec3 worldPos)`: the mockup's flutter (-0.5 to 1.2, 0.35 on the whole) times its gust (0.5 to 1.5, sin ·
 * 0.5 + 0.5 as mockup-world.html's windGrass has it), so -0.75 to 1.8: the flutter swings a blade past upright for a
 * moment, but the gust only swells and slackens it, never turning the whole wind round. Needs `uniform float uTime`
 * (WIND.uTime) declared before it. gustAt and windAt below are its JS twins.
 */
export const WIND_GLSL = /* glsl */ `
float windAt(vec3 p) {
  float gust = sin(uTime * 0.6 + p.x * 0.05 + p.z * 0.03) * 0.5 + 0.5;
  float w = (sin(uTime * 1.7 + p.x * 0.23 + p.z * 0.15) * 0.6 + sin(uTime * 3.3 + p.x * 0.9 - p.z * 0.7) * 0.25 + 0.35) * (0.5 + gust);
  return w;
}
`;

/** The gust at (x, z) at `t` s, 0 to 1, as WIND_GLSL has it: the wind is its flutter times 0.5 + this. */
export function gustAt(x: number, z: number, t: number): number {
  return Math.sin(t * 0.6 + x * 0.05 + z * 0.03) * 0.5 + 0.5;
}

/** windAt in JS, as WIND_GLSL has it. */
export function windAt(x: number, z: number, t: number): number {
  return (Math.sin(t * 1.7 + x * 0.23 + z * 0.15) * 0.6 + Math.sin(t * 3.3 + x * 0.9 - z * 0.7) * 0.25 + 0.35) * (0.5 + gustAt(x, z, t));
}

// The wind of the base's plants: one time uniform for the session, which every wind-bent shader reads, and the GLSL that
// turns a world position and that time into a bend. No allocation per frame: the page or the game sets the time.

/** The session's wind. `uTime` is one object for good: materials hold it by reference. */
export const WIND: { readonly uTime: { value: number } } = { uTime: { value: 0 } };

/** Sets the wind's time, in seconds. */
export function setWindTime(seconds: number): void {
  WIND.uTime.value = seconds;
}

/**
 * `float windAt(vec3 worldPos)`: the mockup's gust and flutter, about -0.2 to 1.2. Needs `uniform float uTime` (WIND.uTime)
 * declared before it.
 */
export const WIND_GLSL = /* glsl */ `
float windAt(vec3 p) {
  float gust = sin(uTime * 0.6 + p.x * 0.05 + p.z * 0.03);
  float w = (sin(uTime * 1.7 + p.x * 0.23 + p.z * 0.15) * 0.6 + sin(uTime * 3.3 + p.x * 0.9 - p.z * 0.7) * 0.25 + 0.35) * (0.5 + gust);
  return w;
}
`;

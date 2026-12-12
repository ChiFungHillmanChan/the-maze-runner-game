/** The same 4 × 4 Bayer mask for the body and its separate face. A fade of k / 16
 * keeps k of every 16 pixels, spread evenly, with ordinary opaque depth writes. */
export const SCREEN_DOOR = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5] as const;

export const SCREEN_DOOR_GLSL = /* glsl */ `// The screen door's threshold at a pixel: the 4 × 4 Bayer matrix (faceLayer SCREEN_DOOR).
float faceDoor( vec2 fragCoord ) {
	const float DOOR[ 16 ] = float[ 16 ]( ${SCREEN_DOOR.map((d) => d.toFixed(1)).join(', ')} );
	ivec2 p = ivec2( fragCoord ) & 3;
	return ( DOOR[ p.x + 4 * p.y ] + 0.5 ) / 16.0;
}`;

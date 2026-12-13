// A single linear-light colour for an opaque bank of mist, whether the ray
// hits a wall or the sky. The day, held sun and full night lie outside the
// two ramps. The strength follows the same density as the camera's fog.
export const TWILIGHT_GLSL = /* glsl */ `
float twilightAmount( float density ) {
    return smoothstep( 0.018, 0.031, density ) * ( 1.0 - smoothstep( 0.045, 0.055, density ) );
}
vec3 twilightAir( vec3 base, vec3 ray, float strength ) {
    float altitude = smoothstep( 0.01, 0.56, ray.y );
    float glow = 1.0 - smoothstep( 0.0, 0.19, abs( ray.y - 0.07 ) );
    float light = dot( base, vec3( 0.2126, 0.7152, 0.0722 ) );
    vec3 sky = mix( base * vec3( 0.91, 0.84, 0.95 ), light * vec3( 0.48, 0.60, 1.10 ), altitude );
    sky += glow * base * vec3( 0.35, 0.29, 0.08 );
    return mix( base, sky, strength );
}`;

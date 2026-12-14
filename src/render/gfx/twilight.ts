// One linear-light colour for an opaque bank of mist on a wall or the sky.
// Use the density already carried by both passes. The flat grey beyond the
// maze is less dense than daylight, and night is denser than twilight.
export const TWILIGHT_GLSL = /* glsl */ `
float daylightAmount( float density ) {
    return smoothstep( 0.013, 0.015, density ) * ( 1.0 - smoothstep( 0.018, 0.031, density ) );
}
vec3 daylightAir( vec3 base, float elevation, float strength ) {
    // A shallow warm band of ground haze falls away towards cooler skylight.
    // The same world elevation on both sides of a silhouette keeps the
    // distant portion of the Yard wall continuous across the far plane.
    float ground = 1.0 - smoothstep( -0.035, 0.115, abs( elevation - 0.016 ) );
    float sky = smoothstep( 0.005, 0.36, elevation );
    float light = dot( base, vec3( 0.2126, 0.7152, 0.0722 ) );
    vec3 air = mix( base * vec3( 0.81, 0.88, 0.98 ), light * vec3( 0.46, 0.68, 0.98 ), sky );
    air += ground * base * vec3( 0.25, 0.18, 0.085 );
    return mix( base, air, strength );
}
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

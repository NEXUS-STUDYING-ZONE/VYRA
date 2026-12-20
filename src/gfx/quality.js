/* Quality tiers. "high" equals the original look of the game; lower tiers trade resolution / shadows for speed.
   Expensive post-processing (SSAO, DoF, motion blur) is deliberately not part of any tier yet. */
export const TIERS = ['ultra', 'high', 'medium', 'low'];
/* shadowExtent = half-size (m) of the area around the player covered by the sun shadow map: smaller = sharper shadows on the character.
   env = image based lighting on/off. Tiers change real cost: resolution, shadow resolution + sharpness, light count, filtering. */
export const PROFILES = {
  ultra:  { pixelRatio: 2,    shadowMap: 4096, shadowExtent: 12, shadows: true, pointLights: 4, aniso: 16, env: true },
  high:   { pixelRatio: 1.5,  shadowMap: 2048, shadowExtent: 14, shadows: true, pointLights: 4, aniso: 8,  env: true },
  medium: { pixelRatio: 1.25, shadowMap: 1024, shadowExtent: 18, shadows: true, pointLights: 3, aniso: 4,  env: true },
  low:    { pixelRatio: 1,    shadowMap: 1024, shadowExtent: 22, shadows: true, pointLights: 2, aniso: 2,  env: false },
};
export const effectivePixelRatio = (profile, dpr = window.devicePixelRatio || 1) => Math.min(dpr, profile.pixelRatio);

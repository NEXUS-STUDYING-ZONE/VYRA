/* Quality tiers. "high" equals the original look of the game; lower tiers trade resolution / shadows for speed.
   Expensive post-processing (SSAO, DoF, motion blur) is deliberately not part of any tier yet. */
export const TIERS = ['high', 'medium', 'low'];
export const PROFILES = {
  high:   { pixelRatio: 1.5,  shadowMap: 2048, shadows: true, pointLights: 4, aniso: 8 },
  medium: { pixelRatio: 1.25, shadowMap: 1024, shadows: true, pointLights: 3, aniso: 4 },
  low:    { pixelRatio: 1,    shadowMap: 1024, shadows: true, pointLights: 2, aniso: 2 },
};
export const effectivePixelRatio = (profile, dpr = window.devicePixelRatio || 1) => Math.min(dpr, profile.pixelRatio);

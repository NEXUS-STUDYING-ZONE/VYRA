/* Shared graphics state, filled in by initGraphics() before the game code is loaded. */
export const gfx = {
  renderer: null,      // current renderer (replaced after a device / context loss)
  backend: 'none',     // 'webgpu' | 'webgl2'
  caps: null,          // result of detectCapabilities()
  profile: null,       // active quality profile
  tier: 'high',        // active quality tier name
  lost: false,         // true while the GPU context is lost and being recovered
  onRendererReplaced: null,
  setTier: () => false,
  degrade: () => false,
};

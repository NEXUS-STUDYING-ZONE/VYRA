/* Device capability detection. Runs once at start-up, before any renderer is created. */
const withTimeout = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);

function probeWebGL2() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return null;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const info = {
      renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
      maxAnisotropy: (() => { const e = gl.getExtension('EXT_texture_filter_anisotropic'); return e ? gl.getParameter(e.MAX_TEXTURE_MAX_ANISOTROPY_EXT) : 1; })(),
    };
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return info;
  } catch (_) { return null; }
}

async function probeWebGPU() {
  if (!('gpu' in navigator)) return null;
  try {
    const adapter = await withTimeout(navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }), 4000);
    if (!adapter) return null;
    const info = adapter.info || {};
    return { vendor: info.vendor || '', architecture: info.architecture || '', isFallback: !!adapter.isFallbackAdapter,
             maxTextureDimension2D: adapter.limits?.maxTextureDimension2D || 0 };
  } catch (_) { return null; }
}

/** Query-string overrides for testing / support:  ?renderer=webgpu|webgl2   ?quality=low|medium|high */
export function readOverrides() {
  const q = new URLSearchParams(location.search);
  const r = q.get('renderer'), t = q.get('quality');
  return {
    renderer: ['webgpu', 'webgl2'].includes(r) ? r : null,
    quality: ['low', 'medium', 'high', 'ultra'].includes(t) ? t : null,
  };
}

/** Rough device class used to choose the starting quality tier (the frame-time governor adjusts it afterwards). */
function guessTier({ coarse, memory, cores, webgpu, webgl2 }) {
  if (!webgpu && !webgl2) return 'low';
  if (coarse && (memory <= 4 || cores <= 4)) return 'low';     // school tablets / budget phones
  if (coarse || memory <= 4 || cores <= 4) return 'medium';
  return 'high';   // 'ultra' is opt-in (?quality=ultra) until measured on real hardware
}

export async function detectCapabilities() {
  const [webgpu, webgl2] = [await probeWebGPU(), probeWebGL2()];
  const coarse = matchMedia('(pointer: coarse)').matches;
  const memory = navigator.deviceMemory || 4;       // Chromium only; 4 is a neutral default
  const cores = navigator.hardwareConcurrency || 4;
  const dpr = window.devicePixelRatio || 1;
  const ov = readOverrides();
  const tier = ov.quality || guessTier({ coarse, memory, cores, webgpu: !!webgpu, webgl2: !!webgl2 });
  return { webgpu, webgl2, coarse, memory, cores, dpr, tier, overrides: ov };
}

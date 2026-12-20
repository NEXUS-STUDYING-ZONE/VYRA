/* ?debug  -> small on-screen panel for checking a real device: backend, adapter, FPS, CPU time of render(), draw calls, GPU memory counts.
   Press "p" to toggle. It adds no cost when the query flag is absent. */
import { gfx } from './state.js';

export function installDebugPanel() {
  if (!new URLSearchParams(location.search).has('debug')) return;
  const el = document.createElement('pre');
  el.style.cssText = 'position:fixed;left:8px;bottom:8px;margin:0;padding:8px 10px;background:#000c;color:#9f9;font:11px/1.4 ui-monospace,monospace;z-index:98;pointer-events:none;border-radius:6px;direction:ltr;text-align:left';
  document.body.appendChild(el);
  let frames = 0, t0 = performance.now(), cpuSum = 0, text = '';
  const adapter = gfx.caps?.webgpu ? `${gfx.caps.webgpu.vendor} ${gfx.caps.webgpu.architecture}`.trim() : 'n/a';
  gfx.debug = {
    frame(cpuMs) {
      frames++; cpuSum += cpuMs;
      const now = performance.now();
      if (now - t0 < 1000) return;
      const i = gfx.renderer.info, fps = frames * 1000 / (now - t0);
      text = `backend ${gfx.backend}  tier ${gfx.tier}  dpr ${gfx.renderer.getPixelRatio().toFixed(2)}\n` +
        `adapter ${adapter}\nfps ${fps.toFixed(1)}  frame ${(1000 / fps).toFixed(1)}ms  render() cpu ${(cpuSum / frames).toFixed(1)}ms\n` +
        `calls ${i.render.calls}  tris ${i.render.triangles}  geo ${i.memory.geometries}  tex ${i.memory.textures}`;
      el.textContent = text; frames = 0; cpuSum = 0; t0 = now;
    },
  };
  addEventListener('keydown', e => { if (e.key === 'p') el.style.display = el.style.display === 'none' ? '' : 'none'; });
}

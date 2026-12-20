import { initGraphics } from './gfx/renderer-factory.js';
import { installDebugPanel } from './gfx/debug.js';

const loading = document.getElementById('loading');
try {
  await initGraphics();
  installDebugPanel();
  await import('virtual:vyra-game');     // the game scripts (see vite.config.js)
} catch (e) {
  console.error(e);
  if (loading) { loading.textContent = 'تعذّر تشغيل الرسوميات على هذا الجهاز (يتطلب WebGL2 أو WebGPU).'; loading.style.fontSize = '16px'; }
}

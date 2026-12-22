import { loading, withTimeout } from './loader/loading.js';
import { initGraphics } from './gfx/renderer-factory.js';
import { installDebugPanel } from './gfx/debug.js';
import './hud.js';

try {
  await initGraphics();                           // reports the "caps" and "renderer" stages itself
  installDebugPanel();
  loading.stage('code');
  loading.item('وحدة اللعبة (three.js · الفيزياء · المشهد)');
  await withTimeout(import('virtual:vyra-game'), 45000, 'تحميل ملفات اللعبة');   // see vite.config.js
  loading.complete('code');
  import('./game-fx.js').catch(e=>console.warn('[fx]',e));      /* optional: Studio skills in the game */
} catch (e) {
  console.error(e);
  const net = /dynamically imported module|Failed to fetch|مهلة/.test(e?.message || '');
  loading.fail(net ? 'تعذّر تحميل ملفات اللعبة. تحقق من الاتصال بالإنترنت ثم أعد المحاولة.'
                   : 'تعذّر تشغيل اللعبة على هذا الجهاز. يتطلب المتصفح WebGL2 أو WebGPU.', e?.message || String(e));
}

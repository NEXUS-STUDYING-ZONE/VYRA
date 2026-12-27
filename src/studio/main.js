/* VYRA Studio entry point.
   The renderer comes from the shared graphics layer (src/gfx, owned by the renderer account): WebGPU when available,
   WebGL2 otherwise, quality tier and context-loss recovery included. Studio never creates its own renderer. */
import { initGraphics } from '../gfx/renderer-factory.js';
import { Studio } from './core/studio.js';
import { ProjectManager } from './io/project.js';
import { Viewport } from './viewport/viewport.js';
import { Shell } from './ui/shell.js';
import { registerModeling } from './modeling/index.js';

const $ = id => document.getElementById(id);

function bootFail(msg, detail) {
  $('bootMsg').textContent = msg;
  if (detail) { $('bootErr').hidden = false; $('bootErr').textContent = detail; }
  $('bootRetry').hidden = false;
}

async function main() {
  const studio = new Studio();
  const project = new ProjectManager(studio);
  const shell = new Shell({ studio, project, root: $('studio') });   // creates <canvas id="c"> inside #vp

  $('bootMsg').textContent = 'Detecting graphics capabilities…';
  const g = await initGraphics();                                      // binds the shared renderer to canvas#c
  const viewport = new Viewport(studio, $('vp'));
  shell.attach(viewport);
  const edit = registerModeling({ studio, viewport, shell });

  $('studio').setAttribute('aria-busy', 'false');
  $('boot').remove();
  studio.report('info', `VYRA Studio ready · ${g.backend.toUpperCase()} · quality ${g.tier}`);
  viewport.frameAll();
  window.VYRA_STUDIO = { studio, viewport, shell, project, edit, gfx: g };   // debugging / test hook (same idea as window.VYRA in the game)
  await shell.offerRecovery();
}

main().catch(e => {
  console.error(e);
  bootFail(/WebGL|WebGPU|renderer|context|backend/i.test(e?.message || '') ? 'This device could not start the 3D renderer (WebGL2 or WebGPU is required).' : 'VYRA Studio failed to start.', e?.stack || String(e));
});

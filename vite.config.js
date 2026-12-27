import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import fs from 'node:fs';

/* The game is still written as plain scripts that share one scope (see README). This plugin joins them, in the
   original <script> order, into ONE ES module (`virtual:vyra-game`) with a modern header, so the code keeps
   its exact semantics while using the npm build of three.js. Converting each file to its own ES module is a
   later, mechanical step that this does not block. */
const GAME_FILES = ['config', 'renderer', 'textures', 'materials', 'lights', 'visual', 'arena', 'room', 'effects', 'player', 'glb', 'physics', 'loop', 'main'];
const HEADER = `
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { gfx } from '/src/gfx/state.js';
import { loading } from '/src/loader/loading.js';
let renderer = gfx.renderer;                         // replaced by gfx after a GPU device / context loss
const maxAniso = Math.min(gfx.profile.aniso, renderer.getMaxAnisotropy ? renderer.getMaxAnisotropy() : (renderer.capabilities?.getMaxAnisotropy?.() ?? 1));
gfx.onRendererReplaced = r => { renderer = r; if (typeof resize === 'function') resize(); };
`;
const VID = 'virtual:vyra-game', RID = '\0' + VID;

function vyraGame() {
  const files = GAME_FILES.map(n => resolve(import.meta.dirname, 'src/js', n + '.js'));
  return {
    name: 'vyra-game',
    resolveId: id => (id === VID ? RID : null),
    load(id) {
      if (id !== RID) return null;
      files.forEach(f => this.addWatchFile(f));
      return HEADER + files.map(f => `\n/* ---- ${f.split('/').pop()} ---- */\n` + fs.readFileSync(f, 'utf8')).join('\n');
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [vyraGame()],
  build: {
    target: 'es2022',                    // top-level await
    chunkSizeWarningLimit: 2500,
    rollupOptions: { input: { main: resolve(import.meta.dirname, 'index.html'), studio: resolve(import.meta.dirname, 'studio/index.html') } },
  },
  server: { host: true },
});

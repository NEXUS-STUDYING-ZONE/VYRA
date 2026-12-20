# VYRA - The Four Elements

Phase 1 prototype: a closed 3D sand arena with a third-person character, touch joystick and Jolt Physics collisions (Three.js r128, no build step).

Run it through any static server (assets load by relative URL), e.g. `python3 -m http.server`, then open `index.html`.

## Structure

```
index.html          page shell + script order
src/css/style.css   UI styles
src/js/
  config.js         constants, palette, shared state
  renderer.js       renderer, scene, camera, fog
  textures.js       procedural canvas texture helpers
  materials.js      floor, walls, slabs, crates, barrels, rocks
  lights.js         sun, hemisphere, point-light pool
  arena.js          layout, obstacles, torches, grace beam
  room.js           pilasters, cornice, ceiling, skylights
  effects.js        footstep dust
  player.js         player state, camera, input
  glb.js            GLB loading, procedural rig animator, swap
  physics.js        Jolt Physics (WASM) character controller
  loop.js           frame loop, camera follow, effects
  main.js           start-up + debug hook (window.VYRA)
assets/character.json  Earth Warrior (rigged GLB, base64 JSON)
editor/               character editor page (ozz layered blend, AimIK, foot IK)
ozz-combat/           C++ / Emscripten source of the ozz-animation WebAssembly runtime
```

Scripts in the arena are plain (non-module) files that share one global scope, so keep the load order in `index.html`.

## Character editor

The "تعديل الشخصية" button opens `editor/index.html`. It loads the default character, converts it to `.ozz` inside the browser, and lets you:
upload another `.glb` / `.fbx`, add clips from another file, layer an upper-body clip over a lower-body clip with a weight slider, aim the torso/head at a target ball (AimIK), pin the feet above the ground (TwoBoneIK) and apply root motion.

The editor needs `editor/ozz_combat.js` + `editor/ozz_combat.wasm`, which are built from `ozz-combat/`:

```bash
cd ozz-combat
git clone --depth 1 --recursive https://github.com/guillaumeblanc/ozz-animation third_party/ozz-animation
git clone --depth 1 https://github.com/syoyo/tinygltf third_party/tinygltf
mkdir -p third_party/ufbx
curl -L -o third_party/ufbx/ufbx.c https://raw.githubusercontent.com/ufbx/ufbx/master/ufbx.c
curl -L -o third_party/ufbx/ufbx.h https://raw.githubusercontent.com/ufbx/ufbx/master/ufbx.h
emcmake cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
emmake make -C build -j8
```

Requires Emscripten >= 3.1.50. The output is written to `editor/`. The source was written against ozz 0.15/0.16 and has not been compiled yet: fix any job-field name differences the compiler reports.

## Physics

`physics.js` loads [Jolt Physics](https://github.com/jrouwe/JoltPhysics.js) (npm `jolt-physics@1.1.2`, `wasm-compat` build with the WASM embedded) from jsDelivr. The arena colliders become static Jolt bodies and the player is a `CharacterVirtual` capsule. If loading fails there is no collision.

## Animation

The arena character is animated procedurally by `ueRig` in `glb.js` (idle, walk/run synced to ground speed, jump, crouch). The previous ozz-based walk cycle was removed in favour of the `ozz-combat` runtime used by the editor.


## Running (three.js r187 + Vite)
```
npm install
npm run dev        # http://localhost:5173  (game)   /editor/index.html (character editor)
npm run build      # -> dist/
```
Renderer: `src/gfx/` picks WebGPU when an adapter exists, otherwise WebGPURenderer's WebGL2 backend. Force with `?renderer=webgl2` / `?renderer=webgpu`, quality with `?quality=low|medium|high`.
Game scripts in `src/js/` are still joined into one module by `vite.config.js` (`virtual:vyra-game`).
Static assets live in `public/assets/`.

## Deployment (GitHub Pages)
The site must be **built** (`npm run build`); serving the repository root directly cannot work because the source uses npm imports.
`.github/workflows/pages.yml` builds and deploys `dist/` on every push to `main`. One-time setting:
Repository **Settings → Pages → Build and deployment → Source: GitHub Actions**.
Loading screen: real staged progress (caps / renderer / game code / character / physics / first frame), timeouts, WebGPU→WebGL2 fallback
and a retry button on fatal errors are implemented in the inline controller in `index.html` + `src/loader/loading.js`.

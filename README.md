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
src/rig/              humanoid joint-name mapping (used by the studio inspector and the ozz runtime)
src/ozz/              JS API of the ozz WebAssembly runtime
public/ozz/           built ozz_combat.{js,wasm} (output of ozz-combat/build.sh)
ozz-combat/           C++ / Emscripten source of the ozz-animation 0.17 runtime (see ozz-combat/README.md)
```

Scripts in the arena are plain (non-module) files that share one global scope, so keep the load order in `index.html`.

## ozz runtime

The standalone character-editor page was removed; the Studio (`studio/index.html`, `docs/STUDIO.md`) is the editing tool. The humanoid role detector
(`src/rig/joint-map.js`) is shown in the Studio inspector for skinned meshes. The ozz layered-blend / Aim IK / foot IK runtime lives in `ozz-combat/`
and is consumed through `src/ozz/ozz-api.js` (not wired into the Studio UI or the game yet).

```bash
bash ozz-combat/build.sh          # pinned ozz 0.17.0 + ufbx, Emscripten 3.1.58 -> public/ozz/ozz_combat.{js,wasm}
bash ozz-combat/build.sh --test   # + node environment, then: node ozz-combat/tests/run.mjs
```

## Physics

`physics.js` loads [Jolt Physics](https://github.com/jrouwe/JoltPhysics.js) (npm `jolt-physics@1.1.2`, `wasm-compat` build with the WASM embedded) from jsDelivr. The arena colliders become static Jolt bodies and the player is a `CharacterVirtual` capsule. If loading fails there is no collision.

## Animation

The arena character is animated procedurally by `ueRig` in `glb.js` (idle, walk/run synced to ground speed, jump, crouch). The previous ozz-based walk cycle was removed; the `ozz-combat` runtime is built separately and is not used by the game yet.


## Running (three.js r187 + Vite)
```
npm install
npm run dev        # http://localhost:5173  (game)   /studio/index.html (Studio)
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


## VYRA 3D Studio - progress log and hand-off (VFX / SFX / Skills)
Owner of this part: Account 3 (Claude sessions). The animation workspace, level/map design and the integration of everything (including VFX/SFX/skills) is delegated to a partner; **please log your progress below** (newest first, one line per push: what, where, verified how).

How to work with the FX system: `docs/INTEGRATION.md` (APIs for game / animation / levels), `docs/VFX-GUIDE.md` (authoring, UI + Python), `docs/FX.md` (feature list and an honest verified / not-verified list), `docs/SCRIPTING.md` (Python console), `tools/fx-cli.mjs` (headless CLI), `npm test` (the tests, FX core runs in Node).

Done so far (all on main): VFX v2 (modules, sub-emitters, ribbon trails, point lights, mesh particles with procedural rocks, billow dust, soft particles, curl noise, scene collision, runtime mods), SFX v2 (FM/pulse/sample layers, effects chain, 3D audio, LFO, spectrogram), Skill timeline, Python console, emitter templates.

### Partner log
- (add entries here)

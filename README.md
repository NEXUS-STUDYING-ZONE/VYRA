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
  glb.js            GLB loading, rig animator (procedural + ozz walk), swap
  physics.js        Jolt Physics (WASM) character controller
  loop.js           frame loop, camera follow, effects
  main.js           start-up + debug hook (window.VYRA)
assets/character.json  Earth Warrior (rigged GLB, base64 JSON)
assets/ozz/           skeleton.ozz + walk.ozz (converted with gltf2ozz)
src/vendor/           ozz.js + ozz.wasm (ozz-animation runtime)
tools/ozz/            C API wrapper + build script
```

Scripts are plain (non-module) files that share one global scope, so keep the load order in `index.html`.

## Character

`assets/character.json` is the Earth Warrior: a textured, rigged GLB (base64) generated from the concept art. Its bones were renamed to the UE-style names (`pelvis`, `spine_01-03`, `thigh_l`, `calf_l`, ...) so `ueRig` in `glb.js` drives the idle/walk/run/jump/crouch animation procedurally. Use the in-game "replace with GLB" button to test another rigged character.

## Physics

`physics.js` loads [Jolt Physics](https://github.com/jrouwe/JoltPhysics.js) (npm `jolt-physics@1.1.2`, `wasm-compat` build with the WASM embedded) from jsDelivr. The arena colliders become static Jolt bodies and the player is a `CharacterVirtual` capsule. If loading fails there is no collision.

## Animation (ozz-animation)

The walk cycle is sampled by the original [ozz-animation](https://github.com/guillaumeblanc/ozz-animation) C++ runtime, compiled to WebAssembly (`src/vendor/ozz.wasm`, ~250 KB) with a small C API (`tools/ozz/ozz_api.cc`) and a JS loader (`src/vendor/ozz.js`). `skeleton.ozz` / `walk.ozz` were produced by ozz's own `gltf2ozz` tool from the character GLB. `glb.js` blends the sampled pose over the procedural idle/jump/crouch layers depending on speed. If the WASM fails to load, the procedural animation is used alone.

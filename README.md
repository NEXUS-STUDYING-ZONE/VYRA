# VYRA - The Four Elements

Phase 1 prototype: a closed 3D sand arena with a third-person character, touch joystick and Rapier collisions (Three.js r128, no build step).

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
  character.js      procedural character + rig animation
  player.js         player state, camera, input
  glb.js            GLB loading, humanoid bone animator, swap
  physics.js        Rapier with built-in fallback
  loop.js           frame loop, camera follow, effects
  main.js           start-up + debug hook (window.VYRA)
assets/             default character GLBs (base64 JSON)
```

Scripts are plain (non-module) files that share one global scope, so keep the load order in `index.html`.

## Earth Warrior character

`assets/vyra_character.json` is a GLB (base64) built headlessly with Blender's `bpy` (`pip install bpy`) by `tools/build_earth_warrior.py`: baggy cargo pants, gold-trimmed sash with tabards and amber belt gem, buckled boots, bracers, armbands, curly dark hair and glowing earth-veins, all skinned to the existing humanoid rig. The script expects the base VYRA GLB at `/tmp/claude-0/vc.glb` (edit the paths at the top/bottom). `glb.js` skips the old procedural `dressVyra` accessories when the model contains `EW_Hair`.

# Renderer stabilization notes (after Phase 2 + 5)

## 1. How to verify WebGPU on a real GPU (cannot be done in the CI sandbox)
Open the built/dev game in desktop Chrome/Edge (WebGPU enabled) with `?debug`:
`http://localhost:5173/?debug`  — the panel (bottom-left, `p` toggles) must show `backend webgpu`, an adapter name,
and the scene must be visible. Then `?renderer=webgl2` must show `backend webgl2` and the same scene.
Checklist to record: scene visible, character lit, dust/beam particles visible, camera drag/zoom, joystick, DevTools console clean.
Automatic fallback: no `navigator.gpu` / no adapter / init failure -> WebGL2 backend of WebGPURenderer (covered by tests with
`navigator.gpu` absent in headless Chrome); no WebGL2 either -> the loading overlay shows an error.

## 2. What was and was not verified in the sandbox
* WebGPU: renderer + pipelines compile with no WGSL/validation errors; the real scene rendered into an offscreen target and read back
  non-black (mean ~83/255, same as WebGL2). On-screen presentation is NOT verified (headless Chrome shows a black WebGPU canvas).
* WebGL2: full functional run passes (movement, bounds, Jolt, touch, animation, resource counts stable, context-loss recovery).

## 3. The "~20 FPS" figure
It was measured on SwiftShader (software rasteriser on 2 CPU cores), so it says nothing about real GPUs. What *is* meaningful is
CPU-side cost per frame (tier `high`, 2-core sandbox): `render()` ≈ 10.5 ms with ~100 draw calls in view (≈ 4 ms without the sun
shadow pass), 660 meshes in the scene, 46 textures, ~300 geometries. Findings:
* the shadow pass is ~60 % of submission cost -> keep the shadow map tiered (already: 1024 on medium/low);
* draw calls come from many small individual meshes (rocks, crates, slabs, column pieces) -> instancing/merging by material is the
  main CPU win (Phase 4);
* point lights (up to 4 + beam light) change shader permutations, not call counts; fill cost is what matters on tablets -> pixel ratio tier.
Baseline numbers on a real device must be collected with `?debug` before any post-processing is enabled.

## 4. Ozz artifacts (owner: Ozz developer)
* `public/ozz/ozz_combat.js` (ES module, default export factory `OzzCombat`, `-sMODULARIZE=1 -sEXPORT_ES6=1`) and `public/ozz/ozz_combat.wasm`
  next to it, produced by `bash ozz-combat/build.sh` (CMake output dir `../public/ozz`). Vite serves/copies `public/` as-is (`dist/ozz/`).
* `src/ozz/ozz-api.js` imports the JS lazily (dev: `/ozz/ozz_combat.js`; build: `../ozz/ozz_combat.js` relative to `dist/assets/`).
* Until the artifacts are built and committed, `createOzz()` rejects with a module-load error — expected, not a renderer bug.
* The standalone `editor/` character-editor page was removed in favour of the Studio.

## 5. Phase 3 plan (not started; gated on baseline numbers from a real device)
1. Post-processing via TSL `PostProcessing` (WebGPURenderer only works through it): scene pass -> optional GTAO (half resolution,
   tier `high` only) -> subtle bloom (threshold high, half-res) -> output (tone mapping + sRGB moved into the pipeline).
2. Contact shadows: cheap blob/projected contact shadow under the character and props first; screen-space contact shadows only if GTAO is off.
3. Character materials: stop forcing roughness >= 0.8 and 0.75 colour darkening in `adoptGLTF`; per-material skin/cloth/metal roughness,
   normal-map strength, rim/sheen on cloth, keep original textures.
4. Tier gating: low = none, medium = bloom only, high = bloom + GTAO; governor drops them first (before resolution).

# VYRA 3D Studio

Entry: `studio/index.html` -> `src/studio/main.js`. Uses the shared renderer from `src/gfx` (`initGraphics`); no second renderer.
Needs one line in `vite.config.js` `rollupOptions.input`: `studio: resolve(import.meta.dirname, 'studio/index.html')`.

## Layout
- `core/` Emitter, command History (merge <600 ms, limit 150), commands, Studio document model
- `objects/` primitives, lights, cameras, empties, templates
- `viewport/` camera, TransformControls gizmo, picking, nav gizmo, Solid/Material/Wire
- `io/` IndexedDB projects + autosave/recovery, GLB import, GLB export with re-import verification
- `ui/` menus, outliner, inspector, dock, shell (compact/tablet layout)

## Project format
`{format:'vyra-studio', version:1, scene: Object3D.toJSON(), env, settings, animations}`; validated before every write.

## Tested (headless Chromium, WebGL2 fallback)
Boot, add primitives/light/camera, undo/redo, duplicate, group, save + reload, GLB export + verified re-import, UI screenshots at 1440 and 1024 wide.

## NOT tested / not built
Skinned-character import round trip, real touch input, gizmo drag history merge, autosave recovery flow, WebGPU backend.
Not built: mesh edit mode UI, sculpting, UV editor, modifiers, material texture UI. Workspaces: Layout, VFX, SFX, Skill (see `docs/FX.md`).

## Mesh editing core (`src/studio/mesh/`) — headless, tested (`npm test`, 28 tests)
`EditMesh` (n-gon polygon mesh, stable ids, per-corner UVs, sharp edges, custom normals) · `fromGeometry`/`toGeometry` (weld + quad merge, ear-clip triangulation, angle-based smooth normals, material groups) · `validate` (closed/manifold/winding/Euler).
Operators (`ops.js`): delete/dissolve (verts, edges, faces), extrude (faces region/individual, boundary edges), inset (region/individual, depth), bevel (edges, segments, corner patches), loop cut (N cuts, slide factor), knife/bisect plane cut, bridge edge loops, merge (center/first/last/cursor), collapse edges, remove doubles, split, duplicate, flip/recalc normals, smooth/sharp, custom normals, move/rotate/scale with pivots (median/bbox/active/cursor), proportional editing (7 falloffs, connected mode).
Selection (`selection.js`): vert/edge/face modes with conversion, invert, grow/shrink, linked, edge loop.
**Not yet wired into the viewport** (no Edit Mode UI yet). Not built: vertex bevel, loose edges/extrude vertices, edge slide, knife with freehand screen path, undo integration (use `EditMesh.clone()` snapshots via a command).

## Rig section (inspector)
For a selected skinned mesh the inspector lists the detected humanoid roles (hips, upper-body start, head, aim chain, both legs) from `src/rig/joint-map.js`
(names + hierarchy, bone order independent). The mapper is unit-tested in node (`node ozz-combat/tests/joint-map.test.mjs`); the inspector panel itself is syntax-checked only, not browser-tested.

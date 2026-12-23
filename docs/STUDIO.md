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
## Edit mode + Modeling workspace (`src/studio/modeling/`)
Tab (or the Modeling tab / shelf button) enters edit mode on the active mesh. Vertex/Edge/Face select (1/2/3), tap / Shift-tap / Alt-tap for edge loop, Box select (B), Loop Cut (Ctrl+R, hover preview, tap to cut), Knife (K, drag a line), gizmo move/rotate/scale on the selection with proportional editing (O), X-Ray (Alt+Z).
Operators (E extrude, I inset, Ctrl+B bevel, M merge, Y split, X delete, Ctrl+X dissolve, Shift+D duplicate, Shift+N recalc normals…) are undoable steps; the **Mesh** dock tab shows *Last operation* parameters (Adjust Last Operation: change a slider -> undo + re-run).
Selection overlay is a 2D canvas over the viewport (works on WebGPU and WebGL2; no point-size limits). Vertex/edge picking honours back-face and front-face occlusion unless X-Ray is on.
Modifiers (`mesh/modifiers.js`): Subdivision Surface (Catmull-Clark with sharp-edge creases, UV-aware), Mirror, Array, Solidify; reorder / enable / apply (bake). The object's geometry is always the evaluated result; the editable cage lives in `userData.vyraMesh` (project file) and is stripped from GLB export.
Skinned meshes are refused (editing would invalidate weights). Not built: vertex bevel, extrude vertices / loose edges, edge slide, sculpting, UV editor.
Browser E2E (headless Chromium): `tools/e2e/edit-mode.py` (Tab, select, extrude, undo/redo, loop cut, knife, box select, bevel via panel, modifiers, GLB export has no cage).
See `docs/STUDIO_ARCHITECTURE.md` for the extension registry (how VFX / animation / map tools plug in).

## Rig section (inspector)
For a selected skinned mesh the inspector lists the detected humanoid roles (hips, upper-body start, head, aim chain, both legs) from `src/rig/joint-map.js`
(names + hierarchy, bone order independent). The mapper is unit-tested in node (`node ozz-combat/tests/joint-map.test.mjs`); the inspector panel itself is syntax-checked only, not browser-tested.

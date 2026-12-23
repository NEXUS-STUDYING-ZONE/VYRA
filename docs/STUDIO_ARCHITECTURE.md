# VYRA Studio — architecture & extension points

Goal: one editor core that models, animates, builds effects and lays out maps — each as a plug-in over shared services, never as edits to the shell.

## Layers
1. **Document** (`core/`): `Studio` (scene root, selection, tool, settings), `History` (undoable `Command`s; merge <600 ms, limit 150), project IO (`io/`).
2. **Viewport** (`viewport/`): camera, gizmo, picking, render hooks. Extension hooks: `afterRender[]`, `onControls[]`, `modeHandler` (an active *edit mode* receives pointer/tap/context events and may own the gizmo).
3. **Domain cores** (headless, unit-tested in Node, no DOM): `mesh/` (polygon editing, modifiers), `fx/` (VFX/SFX/Skill sims). Rule: domain code never imports UI; UI calls domain functions inside Commands.
4. **Registry** (`framework/registry.js`, `studio.registry`) — how features announce themselves:

| kind | contract | used by |
|---|---|---|
| `workspace` | `{label, base?:'layout', order, onEnter(), onExit()}` | Modeling (VFX/SFX/Skill use the built-in switcher) |
| `dockTab` | `{label, order, render(body, {studio, viewport, dock})}` | Mesh panel |
| `modifier` | `{label, defaults, params[], apply(EditMesh, params)}` | Subdivision, Mirror, Array, Solidify |
| `objectType`, `importer`, `exporter`, `editTool` | reserved names for map-design objects, formats, edit-mode tools | not consumed yet |

Only workspaces that really work are registered; the UI never shows dead tabs.

## Recipes
**New edit mode (e.g. map/terrain, animation keyframes):** write a controller like `modeling/editMode.js` — set `viewport.modeHandler = controller`, draw overlays through `viewport.afterRender`, commit every change as a `Command` (`studio.execute`), register a `workspace` + `dockTab`.
**New modifier:** `registry.register('modifier', id, {...})` — pure function of `EditMesh`.
**New mesh operator:** add a pure function in `mesh/ops.js` (+ a topology test using `validate()`), then one entry in `modeling/opsTable.js`; it automatically gets undo, the Last-operation panel and the context menu.
**VFX / animation / map content** reuse the same pieces: objects live in the scene graph (`userData` for editable data, like `vyraMesh`), tools are Commands, panels are dock tabs, and heavy logic stays in a headless core with tests.

## Planned (not built)
UV editor (xatlasjs is installed for auto-unwrap), sculpting, node materials, animation workspace (timeline/graph editor on the existing Ozz runtime), map workspace (terrain patches, spawn/trigger objects via `objectType`), boolean ops (`manifold-3d` installed), BVH picking for very dense meshes (`three-mesh-bvh` installed), mesh decimation (`meshoptimizer` installed).
## Third-party licences
three (MIT), three-mesh-bvh (MIT), manifold-3d (Apache-2.0), meshoptimizer (MIT), xatlasjs (MIT). Blender itself is GPL and is only a file-exchange partner (GLB), no Blender code is copied.

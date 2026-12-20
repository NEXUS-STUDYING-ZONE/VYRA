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
Not built: mesh edit mode, sculpting, UV editor, modifiers, material texture UI, workspaces other than Layout.

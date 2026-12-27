# Integrating Studio FX (VFX / SFX / Skills) into animation, levels and the game

Everything lives in `src/studio/fx/` and is **headless** (no DOM, no Studio UI) except the three-js renderer files, so the game, the animation workspace and the level editor can all use it. Data is plain JSON saved in the project file under `fx` (`effects`, `sounds`, `skills`, `assets`, `audio`).

## Play things
```js
import { FxRuntime } from './studio/fx/runtime.js';     // Studio viewport version (needs studio + viewport)
rt.spawn(effectDoc, [x, y, z], { scale: 1.5, intensity: 2, speed: 1, rate: 1, life: 1, tint: [1, .6, .3] });  // fire-and-forget, auto-removed
playSfx(soundDoc, { volume: 1, pitch: 1, position: [x, y, z] });   // 3D when doc.spatial is on; setListener(camera) once
```
Without Studio (the game): `new FxInstance(effectDoc, mods)` (render.js) → add `.group` to the scene, call `.step(dt, camera)` every frame, `.dispose()` at the end. Headless simulation only: `new EffectSim(doc)` + `.step(dt, origin)`. Audio: `renderSfx(doc, sampleRate, audioMap)` returns PCM; `sfxWav` exports a WAV.

## Skills (timeline of VFX + SFX + events + camera shake + flash + anim clips)
`skill.js` is the document model; `SkillPlayer` lives in the Skill panel today (`ui/skillpanel.js: playClip`). For the game move its clip dispatcher out into a small class that takes `{ spawnVfx, playSfx, fireEvent, shake, flash, playAnim }` callbacks. Every VFX clip has `scale / intensity / speed / rate` params, so one effect can serve small and large hits.

## Colliders (levels)
`effectInstance.sim.colliders = [{ type:'box', c:[x,y,z], h:[hx,hy,hz], R:[9 numbers, rows = box axes in world space] }, { type:'sphere', c, r }]` in **world space**. The Studio builds them from scene meshes (`FxRuntime.collectColliders`). For a level, generate them from your collision data (static colliders once, update moving ones per frame). Emitters opt in with `collide.enabled`; the flat `ground` plane is separate and cheaper.

## Animation hooks (what the animation workspace should wire)
- `anim` clips in a Skill are currently only stored and shown; the animation system should resolve `clip.ref` and play it on the caster, then call back so VFX/SFX clips stay in sync (clip times are in seconds from skill start).
- Anim-event markers → `studio.fx` skills: use a skill's `event` clips as the named events the game listens to (e.g. `hit`, `footstep`).
- Per-bone spawn points: VFX clips have `offset` + `follow:'caster'`; extend `follow` to `{bone}` when the rig is available (spawn at the bone's world position each time, or parent the group to the bone for trails).

## Scripting / automation
Every editor action is a JSON call (`window.VYRA_API.call(method, args)` or the Python console `studio.*`); see `docs/SCRIPTING.md`. Useful for batch work: `studio.add("effect","empty")`, `add_emitter(..., template=...)`, `set`, `patch`, `validate`.

Distance LOD: effect-level `lod` (UI: Effect panel → Distance LOD): emission thins from `fadeStart`, nothing drawn beyond `cullDistance` (still simulated so timing and events stay correct). `FxRuntime.maxShots` (48) caps live one-shots, oldest dropped.

## Known gaps (as of this commit)
Game does not load skills/effects yet. No pooling of FxInstance meshes (each spawn allocates), no GPU simulation (CPU, ~a few thousand particles per effect is fine, untested beyond that), soft particles and scene collision checked on a software WebGL2 renderer only, audio never listened to on real speakers by the author. See `docs/FX.md` for the verified / not verified list and `docs/VFX-GUIDE.md` for authoring.
